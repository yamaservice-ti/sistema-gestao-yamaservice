import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import getDb from '../src/config/database.js';

async function corrigirRequisicaoCasmape() {
  console.log('Iniciando correcao da requisicao CASMAPE / NF 54821 (#330072)...');
  const db = await getDb();

  const rows = await db.all(
    "SELECT id, solicitante, status_compras, dados_json FROM requisicoes WHERE id LIKE '%330072%' OR dados_json LIKE '%330072%' OR dados_json LIKE '%54821%'"
  );

  if (rows.length === 0) {
    console.log('Nenhuma requisicao encontrada com o identificador #330072 ou NF 54821.');
    process.exit(0);
  }

  for (const row of rows) {
    let dados = {};
    try { dados = JSON.parse(row.dados_json || '{}'); } catch (e) {}

    console.log(`Requisicao ID ${row.id}: Status anterior = "${row.status_compras}"`);

    // Limpa a divergencia indevida
    dados.divergencia = null;
    dados.status_compras = 'entregue';

    const novoJson = JSON.stringify(dados);

    if (db.driver === 'mysql') {
      await db.run(
        `UPDATE requisicoes SET status_compras = 'entregue', dados_json = ?, atualizado_em = NOW() WHERE id = ?`,
        [novoJson, row.id]
      );
    } else {
      await db.run(
        `UPDATE requisicoes SET status_compras = 'entregue', dados_json = ?, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`,
        [novoJson, row.id]
      );
    }

    console.log(`OK - Requisicao ${row.id} corrigida com sucesso para "entregue" e divergencia removida!`);
  }

  console.log('Concluido com sucesso!');
  process.exit(0);
}

corrigirRequisicaoCasmape().catch(err => {
  console.error('Erro na correcao:', err);
  process.exit(1);
});

