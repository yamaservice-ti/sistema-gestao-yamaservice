import { getDb } from './back-end/src/config/database.js';

async function check() {
  const db = await getDb();
  const produtos = await db.all("SELECT codigo, descricao, dados_json FROM produtos_omie WHERE descricao LIKE '%AGUA DESTILADA%' OR descricao LIKE '%LUBRIFICANTE%' LIMIT 10");
  for (const p of produtos) {
    let d = {};
    try { d = JSON.parse(p.dados_json || '{}'); } catch (e) { }
    console.log('PRODUTO:', p.codigo, '|', p.descricao, '| nCodProd/codigo_produto:', d.codigo_produto || d.nCodProd || d.codigo_produto_integracao);
  }

  const reqs = await db.all("SELECT id, dados_json FROM requisicoes WHERE status_compras = 'pedido_gerado' LIMIT 3");
  for (const r of reqs) {
    let d = {};
    try { d = JSON.parse(r.dados_json || '{}'); } catch (e) { }
    console.log('\nREQ ID:', r.id);
    if (d.pedidos_omie) {
      for (const ped of d.pedidos_omie) {
        console.log('  PEDIDO:', ped.numeroPedido, 'forn:', ped.fornecedorId);
        for (const it of (ped.itens || [])) {
          console.log('    ITEM:', it.codigo, '| item.codigo_item:', it.codigo_item, '| it.descricao:', it.descricao, '| obs:', it.observacao);
        }
      }
    }
  }
  process.exit(0);
}
check().catch(e => { console.error(e); process.exit(1); });
