import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import getDb from '../src/config/database.js';

async function ajustarCupom() {
  const args = process.argv.slice(2);
  const numeroReq = args[0] || '36818';
  const novoCupom = args[1];

  if (!novoCupom) {
    console.error('Uso: node back-end/scripts/ajustar_cupom_combustivel.mjs <NUMERO_OU_ID_REQ> <NOVO_NUMERO_CUPOM>');
    console.error('Exemplo: node back-end/scripts/ajustar_cupom_combustivel.mjs 36818 1240615');
    process.exit(1);
  }

  const db = await getDb();

  console.log(`Buscando requisicao #${numeroReq} para ajuste de cupom fiscal...`);

  const rows = await db.all(
    `SELECT * FROM saidas_combustivel 
     WHERE id = ? 
        OR dados_json LIKE ? 
     LIMIT 1`,
    [numeroReq, `%"numeroRequisicao":${numeroReq}%`]
  );

  let target = rows[0];
  if (!target) {
    const fallback = await db.all(
      `SELECT * FROM saidas_combustivel WHERE dados_json LIKE ? LIMIT 1`,
      [`%${numeroReq}%`]
    );
    target = fallback[0];
  }

  if (!target) {
    console.error(`Requisicao #${numeroReq} nao encontrada em saidas_combustivel.`);
    process.exit(1);
  }

  let d = {};
  try { d = JSON.parse(target.dados_json || '{}'); } catch(e){}

  const cupomAnterior = d.cupom || 'Nenhum';

  console.log(`\nRequisicao encontrada: ID ${target.id}`);
  console.log(`Veiculo / Placa : ${target.placa || d.veiculo}`);
  console.log(`Motorista       : ${target.motorista || d.motorista}`);
  console.log(`Cupom Anterior  : ${cupomAnterior}`);
  console.log(`>>> NOVO Cupom  : ${novoCupom}`);

  d.cupom = String(novoCupom).trim();

  await db.run(
    `UPDATE saidas_combustivel 
     SET dados_json = ? 
     WHERE id = ?`,
    [JSON.stringify(d), target.id]
  );

  console.log(`\nSUCESSO: Cupom da Requisicao #${numeroReq} atualizado para "${novoCupom}" no MariaDB com exito!\n`);
  process.exit(0);
}

ajustarCupom().catch(err => {
  console.error('Erro ao ajustar cupom:', err);
  process.exit(1);
});
