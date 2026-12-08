import 'dotenv/config';
import getDb from '../src/config/database.js';

async function main() {
  const db = await getDb();
  const p1 = await db.get("SELECT * FROM projetos_omie WHERE codigo = '12202208260'");
  const p2 = await db.get("SELECT * FROM projetos_omie WHERE codigo = '12202207609'");
  const p3 = await db.get("SELECT * FROM projetos_omie WHERE codigo = '12202209658'");
  console.log('Projeto 12202208260:', p1);
  console.log('Projeto 12202207609:', p2);
  console.log('Projeto 12202209658:', p3);
  process.exit(0);
}
main().catch(console.error);
