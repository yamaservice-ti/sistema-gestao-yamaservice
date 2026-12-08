import getDb from '../src/config/database.js';

async function main() {
  const db = await getDb();
  const rows = await db.all(`SELECT id, status_compras, atualizado_em, dados_json FROM requisicoes ORDER BY atualizado_em DESC LIMIT 5`);
  console.log(`Encontradas ${rows.length} requisicoes:`);
  rows.forEach(r => {
    let dj = {};
    try { dj = JSON.parse(r.dados_json || '{}'); } catch(e){}
    console.log({
      id: r.id,
      status_compras: r.status_compras,
      atualizado_em: r.atualizado_em,
      status_omie: dj.nota_fiscal_vinculada?.status_omie,
      omie_resultado: dj.nota_fiscal_vinculada?.omie_resultado,
      chaveNfe: dj.nota_fiscal_vinculada?.chaveAcesso || dj.chaveNfe
    });
  });
}

main().catch(console.error);

