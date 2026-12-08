import getDb from '../src/config/database.js';
import { recalcularSaldosCombustivel } from '../src/services/estoqueCombustivelService.js';

async function regularizarEstoqueHistorico() {
  const db = await getDb();

  console.log('===========================================================');
  console.log('REGULARIZACAO DO ESTOQUE HISTORICO - DIESEL P YAMAVES');
  console.log('===========================================================');

  // 1. Somar todas as saidas concluidas de DIESEL no P YAMAVES anteriores a 20/11/2026
  const saidas = await db.all(`
    SELECT id, litros, data_hora, dados_json
    FROM saidas_combustivel
    WHERE (UPPER(TRIM(tanque_origem)) = 'P YAMAVES' OR UPPER(TRIM(JSON_UNQUOTE(JSON_EXTRACT(dados_json, '$.fornecedor')))) = 'P YAMAVES')
      AND (UPPER(TRIM(tipo_combustivel)) = 'DIESEL' OR UPPER(TRIM(JSON_UNQUOTE(JSON_EXTRACT(dados_json, '$.combustivel')))) = 'DIESEL')
      AND (data_hora < '2026-11-20' OR JSON_UNQUOTE(JSON_EXTRACT(dados_json, '$.data')) < '2026-11-20')
  `);

  let totalLitrosHistorico = 0;
  let qtdSaidas = 0;

  for (const s of saidas) {
    let d = {};
    try { d = JSON.parse(s.dados_json || '{}'); } catch {}
    const status = String(d.status || '').toUpperCase();
    if (status === 'ABASTECIDA' || status === 'CONCLUÍDO' || status === 'CONCLUIDO') {
      const l = Number(s.litros || d.qtde || 0);
      if (l > 0) {
        totalLitrosHistorico += l;
        qtdSaidas++;
      }
    }
  }

  totalLitrosHistorico = Math.round(totalLitrosHistorico * 100) / 100;
  console.log(`Saidas historicas de Diesel localizadas: ${qtdSaidas}`);
  console.log(`Volume total historico a ser coberto: ${totalLitrosHistorico.toLocaleString('pt-BR')} L`);

  // 2. Criar ou atualizar a Entrada de Carga Inicial / Historico no banco
  const idLoteHistorico = 'LOTE-HISTORICO-DIESEL-2026';
  const dadosLoteHistorico = {
    id: idLoteHistorico,
    fornecedor: 'CARGA INICIAL / HISTÓRICO',
    produto: 'DIESEL',
    tipo_combustivel: 'DIESEL',
    quantidade: totalLitrosHistorico,
    quantidade_litros: totalLitrosHistorico,
    valorTotal: 0,
    valor_total: 0,
    data: '2026-07-01',
    data_entrada: '2026-07-01 00:00:00',
    notaFiscal: 'HISTORICO-2026',
    valorUn: 0,
    valor_unitario: 0,
    estoque: 'P YAMAVES',
    estoque_destino: 'P YAMAVES',
    situacao: 'INTEGRO',
    observacao: 'Carga de Saldo Inicial Historico para absorver requisicoes anteriores a 23/11/2026'
  };

  await db.run('DELETE FROM entradas_combustivel WHERE id = ?', [idLoteHistorico]);

  await db.run(`
    INSERT INTO entradas_combustivel (
      id, fornecedor, tipo_combustivel, quantidade_litros, valor_total,
      data_entrada, nota_fiscal, valor_unitario, estoque_destino, situacao,
      observacao, dados_json, saldo_litros
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    idLoteHistorico,
    dadosLoteHistorico.fornecedor,
    dadosLoteHistorico.produto,
    totalLitrosHistorico,
    0,
    '2026-07-01 00:00:00',
    dadosLoteHistorico.notaFiscal,
    0,
    dadosLoteHistorico.estoque,
    'INTEGRO',
    dadosLoteHistorico.observacao,
    JSON.stringify(dadosLoteHistorico),
    totalLitrosHistorico
  ]);

  console.log('Lote Historico inserido com sucesso.');

  // 3. Executar o recalculo oficial FIFO
  console.log('\nExecutando recalculo FIFO oficial do estoque...');
  await recalcularSaldosCombustivel(db);

  // 4. Exibir situacao final dos lotes
  const lotesFinais = await db.all(`
    SELECT id, nota_fiscal, fornecedor, quantidade_litros, saldo_litros, data_entrada
    FROM entradas_combustivel
    ORDER BY data_entrada ASC
  `);

  console.log('\n===========================================================');
  console.log('SITUACAO FINAL DOS LOTES DE COMBUSTIVEL:');
  console.log('===========================================================');
  console.table(lotesFinais.map(l => ({
    ID: l.id,
    NF: l.nota_fiscal,
    Fornecedor: l.fornecedor,
    Data: String(l.data_entrada).slice(0, 10),
    'Qtd Original (L)': Number(l.quantidade_litros).toFixed(2),
    'Saldo Atual (L)': Number(l.saldo_litros).toFixed(2),
    Status: Number(l.saldo_litros) <= 0 ? 'ESGOTADO (0 L)' : 'INTEGRO / DISPONIVEL'
  })));

  process.exit(0);
}

regularizarEstoqueHistorico().catch(err => {
  console.error('Erro ao regularizar:', err);
  process.exit(1);
});
