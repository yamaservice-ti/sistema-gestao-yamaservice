import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import getDb from '../src/config/database.js';
import { parseOdometroNumero } from '../src/utils/odometroHelper.js';

// Parametros de execucao via CLI:
// node saneamento_odometros_fase4.mjs --commit          -> Executa e aplica o COMMIT
// node saneamento_odometros_fase4.mjs                  -> Modo DRY-RUN (simula e faz ROLLBACK)
// node saneamento_odometros_fase4.mjs --rwq-km=236605  -> Força KM do RWQ4B55 se confirmado 236k
const args = process.argv.slice(2);
const IS_COMMIT = args.includes('--commit');
const RWQ_ARG = args.find(a => a.startsWith('--rwq-km='));
const RWQ_OVERRIDE = RWQ_ARG ? parseInt(RWQ_ARG.split('=')[1], 10) : null;

async function executarSaneamentoFase4() {
  console.log('================================================================');
  console.log('SANEAMENTO TRANSACIONAL DE ODOMETROS / METAS DA FROTA (FASE 4)');
  console.log(`Modo: ${IS_COMMIT ? 'GRAVACAO DEFINITIVA (COMMIT ATIVADO)' : 'SIMULACAO SEGURA (DRY-RUN COM ROLLBACK AUTOMATICO)'}`);
  console.log('Data/Hora:', new Date().toISOString());
  console.log('================================================================\n');

  let db;
  try {
    db = await getDb();
  } catch (err) {
    console.error('[ERRO] Falha ao conectar ao banco de dados:', err.message);
    process.exit(1);
  }

  // Mapeamento mestre dos 24 veículos com anomalia
  // Metas protegidas (OSX1494, QEX0G49, QVZ0G90 rev, RWW2B08 rev, SZE3I52 rev) preservam valor original
  // Ajuste pontual solicitado: QDY4C84 = 219862
  const mapaSaneamento = [
    { placa: 'BIR3B82', refKm: 302784.4, oleoDiv10: 303992, revDiv10: 303992 },
    { placa: 'JTQ4C13', refKm: 483935.0, oleoDiv10: 483700, revDiv10: 483700 },
    { placa: 'JUM7A67', refKm: 136692.8, oleoDiv10: 136592, revDiv10: 137460 },
    { placa: 'JUQ3E45', refKm: 423330.5, oleoDiv10: 423004, revDiv10: 427337 },
    { placa: 'JUW6C34', refKm: 537469.0, oleoDiv10: 537847, revDiv10: 539296 },
    { placa: 'JVA0F21', refKm: 366113.0, oleoDiv10: 366879, revDiv10: 366879 },
    { placa: 'JVH9B56', refKm: 478494.0, oleoDiv10: 478819, revDiv10: 478819 },
    { placa: 'MVQ8122', refKm: 462074.0, oleoDiv10: 462074, revDiv10: 462074 },
    { placa: 'OFJ9E33', refKm: 224815.7, oleoDiv10: 226275, revDiv10: 226372 },
    { placa: 'OFM7C46', refKm: 356665.0, oleoDiv10: 356894, revDiv10: null },
    { placa: 'OSX1494', refKm: 381895.0, oleoDiv10: 377870, revDiv10: 377870, mantemMetas: true },
    { placa: 'QDJ8G20', refKm: 184501.0, oleoDiv10: 185992, revDiv10: 185982 },
    { placa: 'QDU6G17', refKm: 176821.5, oleoDiv10: 177652, revDiv10: 175454 },
    { placa: 'QDY4C84', refKm: 219862.0, oleoDiv10: 219762, revDiv10: 219862 },
    { placa: 'QEH5G90', refKm: 634373.0, oleoDiv10: 628927, revDiv10: 631040 },
    { placa: 'QEX0G49', refKm: 245735.0, oleoDiv10: 243845, revDiv10: 243227, mantemMetas: true },
    { placa: 'QVK1H65', refKm: 410145.5, oleoDiv10: 409541, revDiv10: 409541 },
    { placa: 'QVU6A54', refKm: 336737.7, oleoDiv10: 334810, revDiv10: 342113 },
    { placa: 'QVU6A64', refKm: 333683.5, oleoDiv10: 331935, revDiv10: 336018 },
    { placa: 'QVZ0G90', refKm: 157199.0, oleoDiv10: 157566, revDiv10: 136433, mantemRev: true },
    { placa: 'RDY6G99', refKm: 785050.5, oleoDiv10: 783192, revDiv10: 788782 },
    { placa: 'RWQ4B55', refKm: RWQ_OVERRIDE || 242176.0, oleoDiv10: RWQ_OVERRIDE || 242176, revDiv10: RWQ_OVERRIDE || 242176 },
    { placa: 'RWW2B08', refKm: 110009.0, oleoDiv10: 110379, revDiv10: 109507, mantemRev: true },
    { placa: 'SZE3I52', refKm: 307884.7, oleoDiv10: null, revDiv10: 312005, mantemRev: true }
  ];

  try {
    // INICIA TRANSACAO
    await db.run('START TRANSACTION');
    console.log('[TRANSACAO] START TRANSACTION executado com sucesso.');

    const relatorioFinal = [];

    for (const item of mapaSaneamento) {
      const vRow = await db.get('SELECT id, placa, modelo, dados_json FROM frota_veiculos WHERE UPPER(TRIM(placa)) = ?', [item.placa]);
      if (!vRow) {
        console.warn(`[AVISO] Veiculo ${item.placa} nao encontrado em frota_veiculos!`);
        continue;
      }

      let dados = {};
      try { dados = JSON.parse(vRow.dados_json || '{}'); } catch {}

      const kmAtualAntes = dados.kmAtual;
      const oleoAntes = dados.kmTrocaOleo;
      const revAntes = dados.kmRevisao;

      // Metas finais
      let oleoFinal = item.oleoDiv10;
      let revFinal = item.revDiv10;

      // Regra 3 de Ouro: Coerência mínima (kmAtual >= Math.max(kmAtualSugerido, oleoFinal, revFinal))
      const metas = [item.refKm];
      if (oleoFinal) metas.push(oleoFinal);
      if (revFinal) metas.push(revFinal);
      const kmAtualFinal = Math.round(Math.max(...metas));

      // Atualiza campos no JSON do veículo mantendo o restante intacto
      dados.kmAtual = kmAtualFinal;
      if (oleoFinal !== null && oleoFinal !== undefined) {
        dados.kmTrocaOleo = oleoFinal;
      }
      if (revFinal !== null && revFinal !== undefined) {
        dados.kmRevisao = revFinal;
      }

      const novoJson = JSON.stringify(dados);

      // UPDATE no banco
      await db.run(
        'UPDATE frota_veiculos SET dados_json = ? WHERE id = ?',
        [novoJson, vRow.id]
      );

      relatorioFinal.push({
        Placa: item.placa,
        Modelo: vRow.modelo || dados.modelo || '-',
        'KM Atual (Antes)': kmAtualAntes,
        'KM Atual (Novo)': kmAtualFinal,
        'Oleo (Antes)': oleoAntes ?? '-',
        'Oleo (Novo)': oleoFinal ?? '-',
        'Rev (Antes)': revAntes ?? '-',
        'Rev (Novo)': revFinal ?? '-',
        'Regra Aplicada': kmAtualFinal > Math.round(item.refKm) ? `Elevado p/ meta (${kmAtualFinal})` : 'Conforme Abast/OS'
      });
    }

    // 2. Correção de saidas_combustivel onde km_abastecimento estava zerado
    // Caso emblemático: QEH5G90 em 17/09 onde dados_json tem '634.373' e km_abastecimento = 0
    console.log('\n--- SANEAMENTO DE REGISTROS DE COMBUSTIVEL COM KM_ABASTECIMENTO = 0 ---');
    const abastZerados = await db.all(`
      SELECT id, placa, data_hora, km_abastecimento, dados_json
      FROM saidas_combustivel
      WHERE (km_abastecimento IS NULL OR km_abastecimento = 0)
        AND UPPER(TRIM(placa)) IN (${mapaSaneamento.map(m => `'${m.placa}'`).join(',')})
    `);

    let combustivelCorrigidos = 0;
    for (const a of abastZerados) {
      let d = {};
      try { d = JSON.parse(a.dados_json || '{}'); } catch {}
      const kmJson = parseOdometroNumero(d.km || d.kmAtual);
      if (kmJson && kmJson > 100) {
        console.log(`Corrigindo abastecimento ID ${a.id} (${a.placa}) em ${String(a.data_hora).slice(0, 10)}: km_abastecimento de ${a.km_abastecimento} -> ${kmJson}`);
        await db.run('UPDATE saidas_combustivel SET km_abastecimento = ? WHERE id = ?', [kmJson, a.id]);
        combustivelCorrigidos++;
      }
    }
    console.log(`Total de abastecimentos corrigidos: ${combustivelCorrigidos}`);

    // Exibe tabela comparativa final dos 24 veículos
    console.log('\n--- TABELA FINAL DE SANEAMENTO DA FROTA (24 VEICULOS) ---');
    console.table(relatorioFinal);

    // 3. Verificação pós-alteração (Sanity Check)
    console.log('\n--- AUDITORIA DE SANIDADE POS-EXECUCAO ---');
    const checagem = await db.all(`
      SELECT 
          placa,
          CAST(JSON_UNQUOTE(JSON_EXTRACT(dados_json, '$.kmAtual')) AS DECIMAL(15,2)) as kmAtual,
          CAST(JSON_UNQUOTE(JSON_EXTRACT(dados_json, '$.kmTrocaOleo')) AS DECIMAL(15,2)) as kmTrocaOleo,
          CAST(JSON_UNQUOTE(JSON_EXTRACT(dados_json, '$.kmRevisao')) AS DECIMAL(15,2)) as kmRevisao
      FROM frota_veiculos
      WHERE UPPER(TRIM(placa)) IN (${mapaSaneamento.map(m => `'${m.placa}'`).join(',')})
    `);

    let anomaliasRestantes = 0;
    for (const c of checagem) {
      if (c.kmAtual > 900000) {
        console.error(`[FALHA] ${c.placa} continua acima de 900.000 KM: ${c.kmAtual}`);
        anomaliasRestantes++;
      }
      if (c.kmTrocaOleo && c.kmAtual < c.kmTrocaOleo) {
        console.error(`[FALHA] ${c.placa} com kmAtual (${c.kmAtual}) menor que kmTrocaOleo (${c.kmTrocaOleo})`);
        anomaliasRestantes++;
      }
      if (c.kmRevisao && c.kmAtual < c.kmRevisao) {
        console.error(`[FALHA] ${c.placa} com kmAtual (${c.kmAtual}) menor que kmRevisao (${c.kmRevisao})`);
        anomaliasRestantes++;
      }
    }

    if (anomaliasRestantes > 0) {
      throw new Error(`Sanity check falhou com ${anomaliasRestantes} anomalias detectadas. Abortando com ROLLBACK.`);
    }

    console.log('[AUDITORIA] Todos os 24 veiculos foram validados com 100% de coerencia!');

    if (IS_COMMIT) {
      await db.run('COMMIT');
      console.log('\n================================================================');
      console.log('[SUCESSO] COMMIT EXECUTADO COM SUCESSO NO BANCO DE DADOS!');
      console.log('Todos os 24 veiculos e registros de abastecimento foram saneados.');
      console.log('================================================================');
      process.exit(0);
    } else {
      await db.run('ROLLBACK');
      console.log('\n================================================================');
      console.log('[DRY-RUN] ROLLBACK EXECUTADO COM SUCESSO. NENHUM DADO FOI ALTERADO.');
      console.log('Para aplicar definitivamente no banco de dados, execute com: --commit');
      console.log('Exemplo: node /app/back-end/scripts/saneamento_odometros_fase4.mjs --commit');
      console.log('================================================================');
      process.exit(0);
    }
  } catch (err) {
    console.error('\n[ERRO CRITICO] Ocorreu um erro durante o saneamento:', err.message);
    try {
      await db.run('ROLLBACK');
      console.log('[ROLLBACK] Transacao desfeita com seguranca. O banco permanece intacto.');
    } catch (rbErr) {
      console.error('[ERRO ROLLBACK]:', rbErr.message);
    }
    process.exit(1);
  }
}

executarSaneamentoFase4();
