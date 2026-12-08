import getDb from '../src/config/database.js';
import fs from 'fs';
import path from 'path';

const NEGRAO_FORN_ID = '687190656';

const MAPA_NEGRAO_NOVO = {
  PRD11378: {
    codigoFornecedor: '482870',
    descricaoFornecedor: 'DISCO CORTE INOX 115X1,0X22,23MM STD - BOSCH',
    marca: 'BOSCH',
    tipoUnidade: 'CXC',
    quantidadePacote: 50,
    quantidadeCotada: 16,
    valorUnitario: 67.70125,
    valorProdutos: 1083.22,
    valorIpi: 0,
    valorSt: 0,
    valorTotal: 1083.22,
    valorUnitarioEstoque: 1.354025,
    obs: 'Marca: BOSCH | Fornecido em 16 CXC c/ 50 UN (Orig: R$ 67.70/CXC)'
  },
  PRD05016: {
    codigoFornecedor: '491926',
    descricaoFornecedor: 'BROCA SDS PLUS 10X260MM - WORKER',
    marca: 'WORKER',
    tipoUnidade: 'CXB',
    quantidadePacote: 10,
    quantidadeCotada: 2,
    valorUnitario: 102.075,
    valorProdutos: 204.15,
    valorIpi: 10.62,
    valorSt: 0,
    valorTotal: 214.77,
    valorUnitarioEstoque: 10.2075,
    obs: 'Marca: WORKER | Fornecido em 2 CXB c/ 10 PC (Orig: R$ 102.08/CXB) | IPI: R$ 10.62'
  },
  PRD07695: {
    codigoFornecedor: '374172',
    descricaoFornecedor: 'MASSA CALAFETAR 350G CINZA - WORKER',
    marca: 'WORKER',
    tipoUnidade: 'CXB',
    quantidadePacote: 12,
    quantidadeCotada: 2,
    valorUnitario: 155.51,
    valorProdutos: 311.02,
    valorIpi: 0,
    valorSt: 0,
    valorTotal: 311.02,
    valorUnitarioEstoque: 12.959167,
    obs: 'Marca: WORKER | Fornecido em 2 CXB c/ 12 UN (Orig: R$ 155.51/CXB) | Prazo: 2 dias'
  },
  PRD09816: {
    codigoFornecedor: '89400',
    descricaoFornecedor: 'BARRA ROSCADA UNC POL 3/8" 1M - CISER',
    marca: 'CISER',
    tipoUnidade: 'CXB',
    quantidadePacote: 10,
    quantidadeCotada: 20,
    valorUnitario: 56.331,
    valorProdutos: 1126.62,
    valorIpi: 0,
    valorSt: 0,
    valorTotal: 1126.62,
    valorUnitarioEstoque: 5.6331,
    obs: 'Marca: CISER | Fornecido em 20 CXB c/ 10 UN (Orig: R$ 56.33/CXB)'
  },
  PRD10934: {
    codigoFornecedor: '89435',
    descricaoFornecedor: 'BARRA ROSCADA UNC POL 1/2" 1M - CISER',
    marca: 'CISER',
    tipoUnidade: 'CXB',
    quantidadePacote: 10,
    quantidadeCotada: 10,
    valorUnitario: 116.622,
    valorProdutos: 1166.22,
    valorIpi: 0,
    valorSt: 0,
    valorTotal: 1166.22,
    valorUnitarioEstoque: 11.6622,
    obs: 'Marca: CISER | Fornecido em 10 CXB c/ 10 UN (Orig: R$ 116.62/CXB)'
  },
  PRD07904: {
    codigoFornecedor: '146560',
    descricaoFornecedor: 'DOBRADICA GONZO 5/8" PINO FIXO - DE TONI',
    marca: 'DE TONI',
    tipoUnidade: 'CXD',
    quantidadePacote: 20,
    quantidadeCotada: 3,
    valorUnitario: 74.9,
    valorProdutos: 224.70,
    valorIpi: 0,
    valorSt: 0,
    valorTotal: 224.70,
    valorUnitarioEstoque: 3.745,
    obs: 'Marca: DE TONI | Fornecido em 3 CXD c/ 20 UN (Orig: R$ 74.90/CXD) | Prazo: 2 dias'
  },
  PRD06957: {
    codigoFornecedor: '403369',
    descricaoFornecedor: 'BUCHA 10 50PC NYLON PAREDE MACICA - WORKER',
    marca: 'WORKER',
    tipoUnidade: 'PEC',
    quantidadePacote: 50,
    quantidadeCotada: 4,
    valorUnitario: 9.98,
    valorProdutos: 39.92,
    valorIpi: 3.89,
    valorSt: 0,
    valorTotal: 43.81,
    valorUnitarioEstoque: 0.1996,
    obs: 'Marca: WORKER | Fornecido em 4 PEC c/ 50 UN (Orig: R$ 9.98/PEC) | Prazo: 2 dias | IPI: R$ 3.89'
  },
  PRD03166: {
    codigoFornecedor: '733920',
    descricaoFornecedor: 'JOELHO SOLDAVEL 90 GRAUS 20MM - PLASTILIT',
    marca: 'PLASTILIT',
    tipoUnidade: 'SCA',
    quantidadePacote: 50,
    quantidadeCotada: 10,
    valorUnitario: 24.923,
    valorProdutos: 249.23,
    valorIpi: 0,
    valorSt: 0,
    valorTotal: 249.23,
    valorUnitarioEstoque: 0.49846,
    obs: 'Marca: PLASTILIT | Fornecido em 10 SCA c/ 50 UN (Orig: R$ 24.92/SCA) | Prazo: 2 dias'
  }
};

function isNegraoCotacao(cot) {
  const fId = String(cot?.fornecedorId || '');
  const fNome = String(cot?.fornecedorNome || '').toUpperCase();
  return fId === NEGRAO_FORN_ID || fNome.includes('NEGRAO') || fNome.includes('NEGRÃO');
}

function atualizarCotacoesLista(itens) {
  let count = 0;
  if (!Array.isArray(itens)) return count;

  itens.forEach((item) => {
    const m = MAPA_NEGRAO_NOVO[item?.codigo];
    if (!m || !Array.isArray(item?.cotacoes)) return;

    item.cotacoes.forEach((cot) => {
      if (!isNegraoCotacao(cot)) return;

      cot.codigoFornecedor = m.codigoFornecedor;
      cot.descricaoFornecedor = m.descricaoFornecedor;
      cot.marca = m.marca;
      cot.tipoUnidade = m.tipoUnidade;
      cot.quantidadePacote = m.quantidadePacote;
      cot.quantidadeCotada = m.quantidadeCotada;
      cot.valorUnitario = m.valorUnitario;
      cot.valorProdutos = m.valorProdutos;
      cot.valorIpi = m.valorIpi;
      cot.valorSt = m.valorSt;
      cot.valorImposto = Number((m.valorIpi + m.valorSt).toFixed(2));
      cot.valorTotal = m.valorTotal;
      count++;
    });
  });

  return count;
}

function somarTotalVencedores(itens, vencedoresMap = {}, fretesMap = {}) {
  let somaItens = 0;
  const fornVencedores = new Set();

  (itens || []).forEach((item) => {
    const cotIdVenc = vencedoresMap?.[item.codigo];
    const cots = Array.isArray(item.cotacoes) ? item.cotacoes : [];
    const cot = cotIdVenc ? cots.find((c) => String(c.id) === String(cotIdVenc)) : null;
    if (!cot) return;

    const totalItem = Number(cot.valorTotal) || (
      (Number(cot.valorUnitario || 0) * (Number(cot.quantidadeCotada) || Number(item.quantidade) || 1)) +
      Number(cot.valorIpi || 0) +
      Number(cot.valorSt || 0)
    );
    somaItens += totalItem;
    if (cot.fornecedorId) fornVencedores.add(String(cot.fornecedorId));
  });

  const somaFrete = Array.from(fornVencedores).reduce(
    (acc, fId) => acc + Math.max(0, Number(fretesMap?.[fId] || 0)),
    0
  );

  return Number((somaItens + somaFrete).toFixed(2));
}

async function atualizarNegraoReq645291() {
  console.log('\n================================================================');
  console.log('  ATUALIZAÇÃO NEGRÃO - REQUISIÇÃO #645291 (COMPRAS + DIRETORIA)');
  console.log('================================================================\n');

  const db = await getDb();
  const reqRow = await db.get(
    `SELECT id, status, status_compras, dados_json FROM requisicoes WHERE id LIKE '%645291%'`
  );

  if (!reqRow) {
    console.error('[ERRO] Requisição #645291 não encontrada no MariaDB.');
    process.exit(1);
  }

  const d = typeof reqRow.dados_json === 'string' ? JSON.parse(reqRow.dados_json) : reqRow.dados_json;

  // Backup preventivo
  const bkpDir = fs.existsSync('/app/data') ? '/app/data' : '/tmp';
  const backupPath = path.join(bkpDir, `backup_req_645291_${Date.now()}.json`);
  fs.writeFileSync(backupPath, JSON.stringify(d, null, 2));
  console.log(`[BACKUP] Snapshot anterior salvo em: ${backupPath}`);

  // 1. Atualiza cotações ativas na requisição
  const qtdCotAtivas = atualizarCotacoesLista(d.itens);

  // 2. Atualiza snapshot(s) aprovado(s) na Diretoria (historico_deliberacoes)
  let qtdDelibs = 0;
  let qtdCotDelibs = 0;
  if (Array.isArray(d.historico_deliberacoes)) {
    d.historico_deliberacoes.forEach((delib) => {
      if (delib && (delib.status === 'AUTORIZADO' || delib.acao === 'aprovar')) {
        qtdCotDelibs += atualizarCotacoesLista(delib.itens);
        const totalDelib = somarTotalVencedores(
          delib.itens || d.itens,
          delib.vencedores || d.vencedores_pre_aprovados || d.vencedores,
          delib.fretes_por_fornecedor || d.fretes_por_fornecedor
        );
        if (totalDelib > 0) delib.valorEstimado = totalDelib;
        qtdDelibs++;
      }
    });
  }

  // 3. Atualiza Pedido NEGRÃO Nº 1430 em pedidos_omie (@compras)
  let qtdItensPedido = 0;
  const pedNegrao = (d.pedidos_omie || []).find(
    (p) => String(p.fornecedorId) === NEGRAO_FORN_ID || String(p.numeroPedido) === '1430'
  );

  if (pedNegrao && Array.isArray(pedNegrao.itens)) {
    let somaProdutos = 0;
    let somaIpi = 0;
    let somaSt = 0;

    pedNegrao.itens.forEach((pItem) => {
      const m = MAPA_NEGRAO_NOVO[pItem.codigo];
      if (m) {
        pItem.codigo_fornecedor = m.codigoFornecedor;
        pItem.codigoFornecedor = m.codigoFornecedor;
        pItem.descricao_fornecedor = m.descricaoFornecedor;
        pItem.descricaoFornecedor = m.descricaoFornecedor;
        pItem.marca = m.marca;
        pItem.valor_unitario = m.valorUnitarioEstoque;
        pItem.valor_ipi = m.valorIpi;
        pItem.valorIpi = m.valorIpi;
        pItem.valor_st = m.valorSt;
        pItem.valorSt = m.valorSt;
        pItem.valor_imposto = Number((m.valorIpi + m.valorSt).toFixed(2));
        pItem.valorImposto = pItem.valor_imposto;
        pItem.observacao = m.obs;
        somaProdutos += m.valorProdutos;
        somaIpi += m.valorIpi;
        somaSt += m.valorSt;
        qtdItensPedido++;
      } else {
        somaProdutos += Number(pItem.quantidade || 0) * Number(pItem.valor_unitario || 0);
        somaIpi += Number(pItem.valor_ipi ?? pItem.valorIpi ?? 0);
        somaSt += Number(pItem.valor_st ?? pItem.valorSt ?? 0);
      }
    });

    const fretePed = Number(pedNegrao.valorFrete || 0);
    pedNegrao.valorProdutos = Number(somaProdutos.toFixed(2));
    pedNegrao.valorIpi = Number(somaIpi.toFixed(2));
    pedNegrao.valorSt = Number(somaSt.toFixed(2));
    pedNegrao.valorImposto = Number((somaIpi + somaSt).toFixed(2));
    pedNegrao.valorFrete = Number(fretePed.toFixed(2));
    pedNegrao.valorTotal = Number((pedNegrao.valorProdutos + pedNegrao.valorImposto + pedNegrao.valorFrete).toFixed(2));
  }

  // 4. Recalcula totais consolidados da requisição
  const totalVencedoresAtual = somarTotalVencedores(
    d.itens,
    d.vencedores_pre_aprovados || d.vencedores,
    d.fretes_por_fornecedor
  );
  if (totalVencedoresAtual > 0) {
    d.valor_total_orcado = totalVencedoresAtual;
  }

  if (Array.isArray(d.pedidos_omie) && d.pedidos_omie.length > 0) {
    d.valorEstimado = Number(
      d.pedidos_omie.reduce((acc, p) => acc + Number(p.valorTotal || 0), 0).toFixed(2)
    );
  } else if (totalVencedoresAtual > 0) {
    d.valorEstimado = totalVencedoresAtual;
  }

  await db.run(`UPDATE requisicoes SET dados_json = ? WHERE id = ?`, [JSON.stringify(d), reqRow.id]);

  console.log(`[OK] Requisição ${reqRow.id} atualizada no MariaDB!`);
  console.log(`  - Cotações NEGRÃO atualizadas (itens atuais): ${qtdCotAtivas}`);
  console.log(`  - Deliberações da Diretoria atualizadas: ${qtdDelibs} (${qtdCotDelibs} cotações no snapshot)`);
  console.log(`  - Itens do Pedido NEGRÃO #1430 atualizados: ${qtdItensPedido}`);
  if (pedNegrao) {
    console.log(`  - Pedido #1430: Produtos=R$ ${pedNegrao.valorProdutos.toFixed(2)} | IPI=R$ ${pedNegrao.valorIpi.toFixed(2)} | Total=R$ ${pedNegrao.valorTotal.toFixed(2)}`);
  }
  console.log(`  - Total Geral Req #645291: R$ ${Number(d.valorEstimado || 0).toFixed(2)}\n`);
  process.exit(0);
}

atualizarNegraoReq645291().catch((err) => {
  console.error('[ERRO FATAL]:', err);
  process.exit(1);
});
