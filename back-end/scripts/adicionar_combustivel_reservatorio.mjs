import getDb from '../src/config/database.js';
import { recalcularSaldosCombustivel, normalizarTanque, normalizarProduto } from '../src/services/estoqueCombustivelService.js';

// ==============================================================================
// SCRIPT: Adicionar Combustivel Manual nos Reservatorios (Carga Inicial / Legado)
// ==============================================================================
// Finalidade:
// Permite injetar saldo de combustivel diretamente nos reservatorios/comboios
// (ex: RESERVATÓRIO 1.000 LITROS - 1, 2, 3 ou COMBOIO) proveniente de estoques
// antigos ou transferencias que nao foram lancadas antes da nova carga chegar.
//
// REGRA FUNDAMENTAL:
// - NUNCA debita do estoque do P YAMAVES nem de nenhum outro tanque atual.
// - O lote novo de 15.000 L (AUTOMIX) permanece 100% intacto no P YAMAVES.
// - Cria uma entrada integra e recalcula imediatamente o FIFO e os saldos fisicos.
// ==============================================================================

// CONFIGURACAO PADRAO (Caso nao passe por linha de comando):
const DEFAULT_RESERVATORIO = 'RESERVATÓRIO 1.000 LITROS - 1';
const DEFAULT_LITROS = 1000;
const DEFAULT_PRODUTO = 'DIESEL';
const DEFAULT_VALOR_UNITARIO = 6.35;

async function adicionarCombustivelReservatorio() {
  const args = process.argv.slice(2);

  // Leitura de argumentos via linha de comando ou variaveis padrao:
  // Exemplo de uso: node adicionar_combustivel_reservatorio.mjs "RESERVATÓRIO 1.000 LITROS - 1" 1000
  let reservatorioAlvo = args[0] || DEFAULT_RESERVATORIO;
  let litrosAlvo = parseFloat(args[1] || DEFAULT_LITROS);
  let produtoAlvo = (args[2] || DEFAULT_PRODUTO).toUpperCase();

  // Se o primeiro argumento for numerico (ex: node script.mjs 850), assume como litros
  if (!isNaN(parseFloat(args[0])) && !args[1]) {
    litrosAlvo = parseFloat(args[0]);
    reservatorioAlvo = DEFAULT_RESERVATORIO;
  }

  if (!reservatorioAlvo) {
    console.error('ERRO: Nome do reservatorio/tanque destino nao informado.');
    process.exit(1);
  }

  if (isNaN(litrosAlvo) || litrosAlvo <= 0) {
    console.error(`ERRO: Quantidade de litros invalida: ${litrosAlvo}`);
    process.exit(1);
  }

  const db = await getDb();
  const timestamp = Date.now();
  const dataHoje = new Date().toISOString().slice(0, 10);
  const idEntrada = `${timestamp}_E`;
  const valorUnitario = DEFAULT_VALOR_UNITARIO;
  const valorTotal = parseFloat((litrosAlvo * valorUnitario).toFixed(2));
  const notaFiscal = `CARGA-LEGADO-${timestamp.toString().slice(-6)}`;
  const observacao = `Carga inicial / Transferencia de estoque residual antigo para ${reservatorioAlvo} (sem debitar de P YAMAVES)`;

  console.log('===========================================================');
  console.log('INJECAO DE ESTOQUE EM RESERVATORIO (SEM DEBITO DE P YAMAVES)');
  console.log('===========================================================');
  console.log(`Destino          : ${reservatorioAlvo}`);
  console.log(`Combustivel      : ${produtoAlvo}`);
  console.log(`Volume Adicionado: ${litrosAlvo.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} L`);
  console.log(`Valor Unitario   : R$ ${valorUnitario.toFixed(2)}`);
  console.log(`Valor Total      : R$ ${valorTotal.toFixed(2)}`);
  console.log(`Data Entrada     : ${dataHoje}`);
  console.log(`Doc. Referencia  : ${notaFiscal}`);
  console.log('===========================================================');

  const objEntrada = {
    data: dataHoje,
    fornecedor: 'ESTOQUE LEGADO / P YAMAVES',
    produto: produtoAlvo,
    quantidade: litrosAlvo,
    valorUn: valorUnitario,
    valorTotal: valorTotal,
    notaFiscal: notaFiscal,
    estoque: reservatorioAlvo,
    situacaoAuto: 'INTEGRO',
    observacao: observacao
  };

  await db.run(
    `INSERT INTO entradas_combustivel (
      id, fornecedor, tipo_combustivel, quantidade_litros, valor_total,
      data_entrada, nota_fiscal, valor_unitario, estoque_destino,
      situacao, observacao, dados_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      idEntrada,
      'ESTOQUE LEGADO / P YAMAVES',
      produtoAlvo,
      litrosAlvo,
      valorTotal,
      dataHoje,
      notaFiscal,
      valorUnitario,
      reservatorioAlvo,
      'INTEGRO',
      observacao,
      JSON.stringify(objEntrada)
    ]
  );

  console.log('Entrada inserida com sucesso no banco de dados.');
  console.log('Recalculando saldos FIFO deterministico...');

  await recalcularSaldosCombustivel(db);

  // Consultar saldos atuais para conferencia
  const entradas = await db.all(
    `SELECT id, fornecedor, tipo_combustivel, quantidade_litros, saldo_litros, estoque_destino, nota_fiscal 
     FROM entradas_combustivel 
     WHERE situacao != 'AGUARDANDO COMBUSTIVEL'
     ORDER BY data_entrada ASC, id ASC`
  );

  console.log('\n--- CONFERENCIA DO ESTOQUE ATUAL ---');
  let saldoPYamavesDiesel = 0;
  let saldoReservatorioAlvo = 0;

  for (const ent of entradas) {
    const destinoNorm = normalizarTanque(ent.estoque_destino);
    const prodNorm = normalizarProduto(ent.tipo_combustivel);
    const saldo = Number(ent.saldo_litros || 0);

    if (destinoNorm === 'P YAMAVES' && prodNorm === 'DIESEL') {
      saldoPYamavesDiesel += saldo;
    }
    if (destinoNorm === normalizarTanque(reservatorioAlvo) && prodNorm === produtoAlvo) {
      saldoReservatorioAlvo += saldo;
      console.log(`> Lote Reservatorio [${ent.nota_fiscal}]: ${saldo.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} L`);
    }
  }

  console.log(`\nSaldo P YAMAVES (DIESEL)           : ${saldoPYamavesDiesel.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} L (INTACTO)`);
  console.log(`Saldo ${reservatorioAlvo} (${produtoAlvo}): ${saldoReservatorioAlvo.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} L (DISPONIVEL)`);
  console.log('===========================================================');
  console.log('Operacao concluida com sucesso!');
}

adicionarCombustivelReservatorio().catch(err => {
  console.error('Falha na execucao:', err);
  process.exit(1);
});
