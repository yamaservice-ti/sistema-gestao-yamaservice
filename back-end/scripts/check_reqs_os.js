import 'dotenv/config';
import getDb from '../src/config/database.js';

async function main() {
  const db = await getDb();
  const rows = await db.all("SELECT id, dados_json, atualizado_em FROM requisicoes ORDER BY id DESC LIMIT 20");
  for (const r of rows) {
    const d = JSON.parse(r.dados_json || '{}');
    if (d.numeroOS || d.codigoProjetoOmie) {
      console.log(`ID: ${r.id} | numeroOS: "${d.numeroOS}" | codigoProjetoOmie: ${d.codigoProjetoOmie} | obs: "${d.observacao}"`);
    }
  }
  process.exit(0);
}
main().catch(console.error);
