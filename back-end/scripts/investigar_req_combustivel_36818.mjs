import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import getDb from '../src/config/database.js';

async function investigar() {
  const db = await getDb();

  console.log('=====================================================');
  console.log('   INVESTIGACAO: REQUISICAO DE COMBUSTIVEL #36818    ');
  console.log('=====================================================\n');

  const rows = await db.all(
    `SELECT * FROM saidas_combustivel 
     WHERE id LIKE '%36818%' 
        OR placa LIKE '%QDS3I36%' 
        OR dados_json LIKE '%36818%'
     ORDER BY id DESC LIMIT 5`
  );

  console.log(`Registros encontrados: ${rows.length}\n`);

  for (const r of rows) {
    let d = {};
    try { d = JSON.parse(r.dados_json || '{}'); } catch(e){}

    console.log(`--- REGISTRO ID: ${r.id} ---`);
    console.log(`Numero Requisicao : ${d.numeroRequisicao || d.numero || r.id}`);
    console.log(`Placa / Veiculo   : ${r.placa || d.veiculo}`);
    console.log(`Motorista         : ${r.motorista || d.motorista}`);
    console.log(`Combustivel       : ${r.tipo_combustivel || d.combustivel}`);
    console.log(`Litros            : ${r.litros} (dados_json: ${d.qtde || d.litros})`);
    console.log(`Valor Litro (Col) : ${r.valor_litro} | dados_json.valorUnitario: ${d.valorUnitario} | valor_litro: ${d.valor_litro}`);
    console.log(`Valor Total (Col) : ${r.valor_total} | dados_json.valorTotal: ${d.valorTotal} | valor_total: ${d.valor_total}`);
    console.log(`KM Abastecimento  : ${r.km_abastecimento} (dados_json: ${d.km || d.kmAtual})`);
    console.log(`Tanque / Posto    : ${r.tanque_origem || d.fornecedor}`);
    console.log(`Status            : ${d.status}`);
    console.log(`Cupom Fiscal      : ${d.cupom}`);
    console.log(`Criado Por        : ${d.criado_por || d.emitente}`);
    console.log(`Preenchido Por    : ${d.preenchido_por}`);
    console.log(`Data Abastecimento: ${d.data_abastecimento} ${d.hora_abastecimento}`);
    console.log(`Data Hora ISO     : ${r.data_hora || d.data_hora}`);
    console.log(`Tem Foto?         : ${Boolean(d.foto || d.fotoNota || d.fotoVisor || d.fotoComprovante)}`);
    console.log('-----------------------------------------------------\n');
  }

  process.exit(0);
}

investigar().catch(err => {
  console.error('Erro na investigacao:', err);
  process.exit(1);
});
