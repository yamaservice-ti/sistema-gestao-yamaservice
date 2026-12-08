import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import getDb from '../src/config/database.js';
import { parseOdometroNumero } from '../src/utils/odometroHelper.js';

async function investigarRWQ4B55() {
  console.log('================================================================');
  console.log('INVESTIGACAO HISTORICA: PLACA RWQ4B55 (VOLVO/VM 270 6X2R)');
  console.log('Modo: SOMENTE LEITURA (Nenhum dado sera alterado)');
  console.log('================================================================\n');

  let db;
  try {
    db = await getDb();
  } catch (err) {
    console.error('[ERRO] Falha ao conectar no banco:', err.message);
    process.exit(1);
  }

  try {
    // 1. Cadastro atual do veículo
    const vRow = await db.get(`SELECT * FROM frota_veiculos WHERE UPPER(TRIM(placa)) = 'RWQ4B55'`);
    let vDados = {};
    if (vRow) {
      try { vDados = JSON.parse(vRow.dados_json || '{}'); } catch {}
      console.log('--- 1. CADASTRO ATUAL NA FROTA ---');
      console.log(`Placa: ${vRow.placa} | Modelo: ${vRow.modelo || vDados.modelo || '-'}`);
      console.log(`kmAtual: ${vDados.kmAtual}`);
      console.log(`kmTrocaOleo: ${vDados.kmTrocaOleo}`);
      console.log(`kmRevisao: ${vDados.kmRevisao}`);
      console.log(`dados_json completo:`, JSON.stringify(vDados));
      console.log('');
    }

    // 2. Últimos 10 abastecimentos
    console.log('--- 2. ULTIMOS 10 ABASTECIMENTOS (saidas_combustivel) ---');
    const abastecimentos = await db.all(`
      SELECT 
          id,
          data_hora,
          motorista,
          litros,
          km_abastecimento,
          dados_json
      FROM saidas_combustivel
      WHERE UPPER(TRIM(placa)) = 'RWQ4B55'
      ORDER BY data_hora DESC, id DESC
      LIMIT 10
    `);

    if (abastecimentos.length === 0) {
      console.log('Nenhum abastecimento encontrado para RWQ4B55.');
    } else {
      console.table(abastecimentos.map(a => {
        let d = {};
        try { d = JSON.parse(a.dados_json || '{}'); } catch {}
        const kmJson = parseOdometroNumero(d.km || d.kmAtual || d.km_abastecimento);
        const kmCol = parseOdometroNumero(a.km_abastecimento);
        return {
          ID: a.id,
          Data: a.data_hora ? String(a.data_hora).slice(0, 16) : '-',
          Motorista: a.motorista || d.motorista || '-',
          Litros: a.litros,
          'KM Coluna': kmCol || '-',
          'KM JSON Bruto': d.km || '-',
          'KM Efetivo': kmJson || kmCol || '-'
        };
      }));
    }

    // 3. Últimas 10 Ordens de Serviço
    console.log('\n--- 3. ULTIMAS 10 ORDENS DE SERVICO (ordens_servico) ---');
    const osList = await db.all(`
      SELECT 
          os.id AS os_id,
          os.numero_os,
          os.data_criacao,
          os.situacao,
          os.tecnico,
          os.centro_custo,
          vu.km_inicial,
          vu.km_final,
          vu.km_total,
          os.dados_json
      FROM ordens_servico os
      LEFT JOIN os_turnos t ON t.os_id = os.id
      LEFT JOIN os_veiculos_utilizados vu ON vu.turno_id = t.id AND UPPER(TRIM(vu.placa)) = 'RWQ4B55'
      WHERE UPPER(TRIM(vu.placa)) = 'RWQ4B55' OR UPPER(TRIM(os.centro_custo)) = 'RWQ4B55'
      GROUP BY os.id
      ORDER BY os.data_criacao DESC
      LIMIT 10
    `);

    if (osList.length === 0) {
      console.log('Nenhuma O.S. encontrada para RWQ4B55.');
    } else {
      console.table(osList.map(o => {
        let d = {};
        try { d = JSON.parse(o.dados_json || '{}'); } catch {}
        return {
          'Num OS': o.numero_os,
          Data: o.data_criacao ? String(o.data_criacao).slice(0, 10) : '-',
          Situacao: o.situacao,
          Tecnico: o.tecnico || '-',
          'KM Ini': o.km_inicial || '-',
          'KM Fim': o.km_final || '-',
          'KM Manutencao': d.kmManutencao || '-',
          'KM Veic (JSON)': d.kmVeiculo || d.km || '-',
          'Trocou Oleo': d.trocouOleo ? 'SIM' : 'NAO',
          'Fez Revisao': d.fezRevisao ? 'SIM' : 'NAO'
        };
      }));
    }

    console.log('\n================================================================');
    console.log('FIM DA INVESTIGACAO SOMENTE LEITURA.');
    console.log('================================================================');
    process.exit(0);
  } catch (err) {
    console.error('[ERRO NA INVESTIGACAO]:', err);
    process.exit(1);
  }
}

investigarRWQ4B55();
