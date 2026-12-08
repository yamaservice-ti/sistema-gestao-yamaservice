import 'dotenv/config';
import { buscarOuCriarProjetoOmie } from '../src/services/omieProjetosService.js';
import getDb from '../src/config/database.js';

async function testar() {
  const db = await getDb();
  console.log('--- TESTANDO buscarOuCriarProjetoOmie("lote-01") ---');
  const res1 = await buscarOuCriarProjetoOmie('lote-01', db);
  console.log('Resultado para "lote-01":', res1);

  console.log('\n--- TESTANDO buscarOuCriarProjetoOmie("LOTE-01") ---');
  const res2 = await buscarOuCriarProjetoOmie('LOTE-01', db);
  console.log('Resultado para "LOTE-01":', res2);

  process.exit(0);
}
testar().catch(console.error);
