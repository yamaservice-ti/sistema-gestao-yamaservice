import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import getDb from '../src/config/database.js';

async function investigar() {
  const db = await getDb();

  console.log('--- 1. CONSULTANDO OS PRODUTOS CITADOS NO BANCO LOCAL ---');
  const rows = await db.all(
    "SELECT codigo, descricao, quantidade_estoque, dados_json FROM produtos_omie WHERE codigo IN ('PRD01195', 'PRD01196', 'PRD01201', 'PRD01209', 'PRD01211', 'PRD01235')"
  );

  for (const r of rows) {
    let d = {};
    try { d = JSON.parse(r.dados_json || '{}'); } catch (e) {}
    console.log(`Codigo: ${r.codigo}`);
    console.log(`  Descricao: ${r.descricao}`);
    console.log(`  Coluna quantidade_estoque: ${r.quantidade_estoque}`);
    console.log(`  dados_json.quantidade_estoque: ${d.quantidade_estoque}`);
    console.log(`  dados_json.saldo: ${d.saldo}`);
    console.log(`  dados_json.estoque: ${d.estoque}`);
    console.log(`  dados_json.estoque_fisico: ${d.estoque_fisico}`);
    console.log(`  dados_json.fisico: ${d.fisico}`);
    console.log(`  dados_json.lotes: ${Array.isArray(d.lotes) ? d.lotes.length : 0}`);
  }

  console.log('\n--- 2. ESTATISTICAS GERAIS DE ESTOQUE NO BANCO LOCAL ---');
  const total = await db.get("SELECT COUNT(*) as count FROM produtos_omie");
  const comEstoque = await db.get("SELECT COUNT(*) as count FROM produtos_omie WHERE quantidade_estoque > 0");
  const zerados = await db.get("SELECT COUNT(*) as count FROM produtos_omie WHERE quantidade_estoque = 0 OR quantidade_estoque IS NULL");
  console.log(`Total de produtos: ${total.count}`);
  console.log(`Com estoque > 0: ${comEstoque.count}`);
  console.log(`Zerados ou nulos: ${zerados.count}`);

  const exemplosComEstoque = await db.all("SELECT codigo, descricao, quantidade_estoque FROM produtos_omie WHERE quantidade_estoque > 0 LIMIT 5");
  console.log('\nExemplos com estoque > 0 no banco local:');
  exemplosComEstoque.forEach(e => console.log(`  ${e.codigo}: ${e.quantidade_estoque} - ${e.descricao}`));

  process.exit(0);
}

investigar().catch(err => {
  console.error(err);
  process.exit(1);
});

