import 'dotenv/config';
import getDb from '../src/config/database.js';

async function main() {
  const db = await getDb();
  
  const row = await db.get("SELECT * FROM projetos_omie WHERE codigo = '11887428934'");
  console.log('PROJETO LO:', row);

  // Vamos pesquisar se há requisições que usaram esse código de projeto
  const reqComLO = await db.all("SELECT id, dados_json, atualizado_em FROM requisicoes WHERE dados_json LIKE '%11887428934%'");
  console.log('\nREQUISIÇÕES COM CÓDIGO DO PROJETO LO:', reqComLO.length);
  for (const r of reqComLO) {
    let d = JSON.parse(r.dados_json || '{}');
    console.log(`Req #${r.id}: numeroOS="${d.numeroOS}", codigoProjetoOmie=${d.codigoProjetoOmie}`);
  }

  process.exit(0);
}

main().catch(console.error);
