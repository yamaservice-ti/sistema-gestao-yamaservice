import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import getDb from '../src/config/database.js';

async function corrigir() {
  const args = process.argv.slice(2);
  const numeroReq = args[0] || '36818';
  const valorLitroParam = args[1] ? parseFloat(args[1].replace(',', '.')) : null;

  if (!valorLitroParam || isNaN(valorLitroParam) || valorLitroParam <= 0) {
    console.error('Uso: node back-end/scripts/corrigir_valor_req_combustivel.mjs <NUMERO_OU_ID_REQ> <VALOR_POR_LITRO>');
    console.error('Exemplo: node back-end/scripts/corrigir_valor_req_combustivel.mjs 36818 5.89');
    process.exit(1);
  }

  const db = await getDb();

  console.log(`Buscando requisicao #${numeroReq} para ajuste de valor...`);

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

  const litros = parseFloat(d.qtde || d.litros || target.litros) || 0;
  const valorLitro = valorLitroParam;
  const valorTotal = parseFloat((litros * valorLitro).toFixed(2));

  console.log(`\nRequisicao encontrada: ID ${target.id}`);
  console.log(`Placa: ${target.placa || d.veiculo} | Litros: ${litros} L`);
  console.log(`Valor Litro Anterior : ${target.valor_litro || d.valorUnitario || 0}`);
  console.log(`Valor Total Anterior : ${target.valor_total || d.valorTotal || 0}`);
  console.log(`>>> NOVO Valor Litro : R$ ${valorLitro.toFixed(2)}`);
  console.log(`>>> NOVO Valor Total : R$ ${valorTotal.toFixed(2)} (${litros} L x R$ ${valorLitro.toFixed(2)})`);

  d.valorUnitario = valorLitro;
  d.valor_litro = valorLitro;
  d.valorTotal = valorTotal;
  d.valor_total = valorTotal;

  await db.run(
    `UPDATE saidas_combustivel 
     SET valor_litro = ?, valor_total = ?, dados_json = ? 
     WHERE id = ?`,
    [valorLitro, valorTotal, JSON.stringify(d), target.id]
  );

  console.log(`\nSUCESSO: Requisicao ID ${target.id} atualizada com exito no MariaDB!\n`);
  process.exit(0);
}

corrigir().catch(err => {
  console.error('Erro ao corrigir:', err);
  process.exit(1);
});
