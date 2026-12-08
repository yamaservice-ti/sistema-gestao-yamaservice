import getDb from '../src/config/database.js';
import fs from 'fs';

async function corrigirRequisicao645291() {
  console.log(`\n================================================================`);
  console.log(`  CORREÇÃO COMPLETA DA REQUISIÇÃO #645291 (NEGRÃO + DFIX)`);
  console.log(`================================================================\n`);

  const db = await getDb();
  const reqRow = await db.get(
    `SELECT id, status, status_compras, dados_json FROM requisicoes WHERE id LIKE '%645291%'`
  );

  if (!reqRow) {
    console.error(`[ERRO] Requisição 645291 não encontrada no banco.`);
    process.exit(1);
  }

  console.log(`Requisição encontrada: ID ${reqRow.id}`);
  const d = typeof reqRow.dados_json === 'string' ? JSON.parse(reqRow.dados_json) : reqRow.dados_json;

  // Backup preventivo
  const backupPath = `/tmp/backup_req_645291_${Date.now()}.json`;
  try {
    fs.writeFileSync(backupPath, JSON.stringify(d, null, 2));
    console.log(`[BACKUP] Backup salvo em: ${backupPath}`);
  } catch (errBkp) {
    console.warn(`[AVISO] Não foi possível salvar em /tmp:`, errBkp.message);
  }

  // 1. Mapa oficial completo da proposta NEGRÃO (ION Sistemas - 9 itens)
  const MAPA_NEGRAO = {
    PRD11378: {
      codigoFornecedor: '482870',
      descricaoFornecedor: 'DISCO CORTE INOX 115X1,0X22,23MM STD - BOSCH',
      marca: 'BOSCH',
      obs: 'Marca: BOSCH | Fornecido em 16 CXC c/ 50 UN (Orig: R$ 68.39/CXC)'
    },
    PRD05016: {
      codigoFornecedor: '491926',
      descricaoFornecedor: 'BROCA SDS PLUS 10X260MM - WORKER',
      marca: 'WORKER',
      valorIpi: 10.72,
      valorSt: 0,
      obs: 'Marca: WORKER | Fornecido em 2 CXB c/ 10 PC (Orig: R$ 103.11/CXB) | IPI: R$ 10.72'
    },
    PRD07015: {
      codigoFornecedor: '582832',
      descricaoFornecedor: 'DISCO FLAP GRAO 80 115MM R822 EVOLUTION - NORTON',
      marca: 'NORTON',
      obs: 'Marca: NORTON | Fornecido em 10 CXB c/ 10 UN (Orig: R$ 193.40/CXB)'
    },
    PRD07695: {
      codigoFornecedor: '374172',
      descricaoFornecedor: 'MASSA CALAFETAR 350G CINZA - WORKER',
      marca: 'WORKER',
      obs: 'Marca: WORKER | Fornecido em 2 CXB c/ 12 UN (Orig: R$ 133.52/CXB) | Prazo: 2 dias'
    },
    PRD09816: {
      codigoFornecedor: '89400',
      descricaoFornecedor: 'BARRA ROSCADA UNC POL 3/8" 1M - CISER',
      marca: 'CISER',
      obs: 'Marca: CISER | Fornecido em 20 CXB c/ 10 UN (Orig: R$ 51.21/CXB)'
    },
    PRD10934: {
      codigoFornecedor: '89435',
      descricaoFornecedor: 'BARRA ROSCADA UNC POL 1/2" 1M - CISER',
      marca: 'CISER',
      obs: 'Marca: CISER | Fornecido em 10 CXB c/ 10 UN (Orig: R$ 106.02/CXB)'
    },
    PRD07904: {
      codigoFornecedor: '146560',
      descricaoFornecedor: 'DOBRADICA GONZO 5/8" PINO FIXO - DE TONI',
      marca: 'DE TONI',
      obs: 'Marca: DE TONI | Fornecido em 3 CXD c/ 20 UN (Orig: R$ 77.20/CXD) | Prazo: 2 dias'
    },
    PRD06957: {
      codigoFornecedor: '403369',
      descricaoFornecedor: 'BUCHA 10 50PC NYLON PAREDE MACICA - WORKER',
      marca: 'WORKER',
      valorIpi: 3.93,
      valorSt: 0,
      obs: 'Marca: WORKER | Fornecido em 4 PEC c/ 50 UN (Orig: R$ 10.08/PEC) | Prazo: 2 dias | IPI: R$ 3.93'
    },
    PRD03166: {
      codigoFornecedor: '733920',
      descricaoFornecedor: 'JOELHO SOLDAVEL 90 GRAUS 20MM - PLASTILIT',
      marca: 'PLASTILIT',
      obs: 'Marca: PLASTILIT | Fornecido em 10 SCA c/ 50 UN (Orig: R$ 26.50/SCA) | Prazo: 2 dias'
    }
  };

  // 2. Mapa oficial completo da proposta DFIX (9 itens)
  const MAPA_DFIX = {
    PRD11378: { codigoFornecedor: '7265', descricaoFornecedor: 'DISCO CORTE STD 115X1,0X22,23', marca: 'NORTON', obs: 'Marca: NORTON' },
    PRD05016: { codigoFornecedor: '14240', descricaoFornecedor: 'BROCA SDS PLUS 10X260MM', marca: 'FERTAK', obs: 'Marca: FERTAK' },
    PRD07015: { codigoFornecedor: '7249', descricaoFornecedor: 'DISCO FLAP ORIGINAL R822 AZUL 115X22 G80', marca: 'NORTON', obs: 'Marca: NORTON' },
    PRD07695: { codigoFornecedor: '16549', descricaoFornecedor: 'MASSA DE CALAFETAR CINZA 350G', marca: 'TEKBOND', obs: 'Marca: TEKBOND' },
    PRD09816: { codigoFornecedor: '882', descricaoFornecedor: 'BARRA ZB 3/8 UNC 1MT', marca: 'CISER', obs: 'Marca: CISER' },
    PRD10934: { codigoFornecedor: '883', descricaoFornecedor: 'BARRA ZB 1/2 UNC 1MT', marca: 'CISER', obs: 'Marca: CISER' },
    PRD07904: { codigoFornecedor: '10837', descricaoFornecedor: 'GONZO 5/8 POL', marca: 'CISER', obs: 'Marca: CISER' },
    PRD06957: { codigoFornecedor: '13176', descricaoFornecedor: 'BUCHA BRANCA N10', marca: 'DFIX', obs: 'Marca: DFIX' },
    PRD03166: { codigoFornecedor: '20307', descricaoFornecedor: 'JOELHO 90 SOLDAVEL 20MM', marca: 'AMANCO', obs: 'Marca: AMANCO' }
  };

  let totalCotacoes = 0;
  (d.itens || []).forEach(item => {
    const mNegrao = MAPA_NEGRAO[item.codigo];
    const mDfix = MAPA_DFIX[item.codigo];
    (item.cotacoes || []).forEach(cot => {
      const fId = String(cot.fornecedorId || '');
      const fNome = String(cot.fornecedorNome || '').toUpperCase();
      if ((fId === '687190656' || fNome.includes('NEGRAO')) && mNegrao) {
        cot.codigoFornecedor = mNegrao.codigoFornecedor;
        cot.descricaoFornecedor = mNegrao.descricaoFornecedor;
        cot.marca = mNegrao.marca;
        const ipiVal = Number(mNegrao.valorIpi || 0);
        const stVal = Number(mNegrao.valorSt || 0);
        cot.valorIpi = ipiVal;
        cot.valorSt = stVal;
        cot.valorImposto = Number((ipiVal + stVal).toFixed(2));
        if (ipiVal > 0 || stVal > 0) {
          const baseProd = Number(cot.valorProdutos || (Number(cot.quantidadeCotada ?? item.quantidade ?? 0) * Number(cot.valorUnitario || 0)));
          cot.valorProdutos = Number(baseProd.toFixed(2));
          cot.valorTotal = Number((baseProd + cot.valorImposto).toFixed(2));
        }
        totalCotacoes++;
      } else if ((fId === '12065899764' || fNome.includes('DFIX')) && mDfix) {
        cot.codigoFornecedor = mDfix.codigoFornecedor;
        cot.descricaoFornecedor = mDfix.descricaoFornecedor;
        cot.marca = mDfix.marca;
        cot.valorIpi = Number(cot.valorIpi || 0);
        cot.valorSt = Number(cot.valorSt || 0);
        cot.valorImposto = Number((cot.valorIpi + cot.valorSt).toFixed(2));
        totalCotacoes++;
      }
    });
  });

  let totalItensPedido = 0;
  const aplicarNoPedido = (pedido, mapa) => {
    if (!pedido || !Array.isArray(pedido.itens)) return;
    let somaProdutos = 0;
    let somaIpi = 0;
    let somaSt = 0;
    pedido.itens.forEach(pItem => {
      const m = mapa[pItem.codigo];
      if (m) {
        pItem.codigo_fornecedor = m.codigoFornecedor;
        pItem.codigoFornecedor = m.codigoFornecedor;
        pItem.descricao_fornecedor = m.descricaoFornecedor;
        pItem.descricaoFornecedor = m.descricaoFornecedor;
        pItem.observacao = m.obs;
        const ipiItem = Number(m.valorIpi || 0);
        const stItem = Number(m.valorSt || 0);
        pItem.valor_ipi = ipiItem;
        pItem.valorIpi = ipiItem;
        pItem.valor_st = stItem;
        pItem.valorSt = stItem;
        pItem.valor_imposto = Number((ipiItem + stItem).toFixed(2));
        pItem.valorImposto = pItem.valor_imposto;
        totalItensPedido++;
      }
      somaProdutos += Number(pItem.quantidade || 0) * Number(pItem.valor_unitario || 0);
      somaIpi += Number(pItem.valor_ipi || pItem.valorIpi || 0);
      somaSt += Number(pItem.valor_st || pItem.valorSt || 0);
    });
    const fretePedido = Number(pedido.valorFrete || 0);
    pedido.valorProdutos = Number(somaProdutos.toFixed(2));
    pedido.valorIpi = Number(somaIpi.toFixed(2));
    pedido.valorSt = Number(somaSt.toFixed(2));
    pedido.valorImposto = Number((somaIpi + somaSt).toFixed(2));
    pedido.valorFrete = Number(fretePedido.toFixed(2));
    pedido.valorTotal = Number((pedido.valorProdutos + pedido.valorImposto + pedido.valorFrete).toFixed(2));
  };

  const pedNegrao = (d.pedidos_omie || []).find(p => String(p.fornecedorId) === '687190656' || String(p.numeroPedido) === '1430');
  const pedDfix = (d.pedidos_omie || []).find(p => String(p.fornecedorId) === '12065899764' || String(p.numeroPedido) === '1431');
  aplicarNoPedido(pedNegrao, MAPA_NEGRAO);
  aplicarNoPedido(pedDfix, MAPA_DFIX);

  if (Array.isArray(d.pedidos_omie) && d.pedidos_omie.length > 0) {
    d.valorEstimado = Number(d.pedidos_omie.reduce((acc, p) => acc + Number(p.valorTotal || 0), 0).toFixed(2));
  }

  await db.run(`UPDATE requisicoes SET dados_json = ? WHERE id = ?`, [JSON.stringify(d), reqRow.id]);
  console.log(`SUCESSO! Req ${reqRow.id} atualizada: ${totalCotacoes} cotações e ${totalItensPedido} itens de pedido (NEGRÃO #1430 + DFIX #1431).`);
  process.exit(0);
}

corrigirRequisicao645291().catch(err => {
  console.error('[ERRO FATAL]:', err);
  process.exit(1);
});
