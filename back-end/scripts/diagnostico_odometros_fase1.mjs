import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import getDb from '../src/config/database.js';

async function executarDiagnostico() {
  console.log('================================================================');
  console.log('RELATORIO DE DIAGNOSTICO - ODOMETROS E HORIMETROS (FASE 1)');
  console.log('Modo: SOMENTE LEITURA (Nenhuma alteracao sera feita no banco)');
  console.log('Data/Hora:', new Date().toISOString());
  console.log('================================================================\n');

  let db;
  try {
    db = await getDb();
  } catch (err) {
    console.error('[ERRO] Falha ao conectar no banco de dados:', err.message);
    process.exit(1);
  }

  try {
    // -------------------------------------------------------------
    // QUERY 1: Veiculos na Frota com Odometro Inflado (10x), Travado ou Anomalo
    // -------------------------------------------------------------
    console.log('--- 1. VEICULOS NA FROTA COM ANOMALIA DE ODOMETRO/HORIMETRO ---');
    const qVeiculos = `
      SELECT 
          v.id,
          v.placa,
          v.modelo,
          v.status,
          CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmAtual')) AS DECIMAL(15,2)) AS km_atual_frota,
          CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmTrocaOleo')) AS DECIMAL(15,2)) AS km_troca_oleo,
          CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmRevisao')) AS DECIMAL(15,2)) AS km_revisao,
          JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.tipoMedicao')) AS tipo_medicao,
          ult_abast.maior_km_abastecimento,
          ult_abast.data_ultimo_abastecimento,
          CASE 
              WHEN CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmAtual')) AS DECIMAL(15,2)) >= 900000 THEN 'INFLADO_10X'
              WHEN CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmAtual')) AS DECIMAL(15,2)) = 1 THEN 'TRAVADO_EM_1'
              WHEN CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmAtual')) AS DECIMAL(15,2)) IS NULL THEN 'NULO_SEM_KM'
              WHEN ult_abast.maior_km_abastecimento > 0 
                   AND CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmAtual')) AS DECIMAL(15,2)) > (ult_abast.maior_km_abastecimento * 5) THEN 'DISCREPANCIA_ABASTECIMENTO'
              ELSE 'NORMAL'
          END AS diagnostico
      FROM frota_veiculos v
      LEFT JOIN (
          SELECT 
              UPPER(TRIM(placa)) AS placa,
              MAX(km_abastecimento) AS maior_km_abastecimento,
              MAX(data_hora) AS data_ultimo_abastecimento
          FROM saidas_combustivel
          WHERE km_abastecimento IS NOT NULL AND km_abastecimento > 0
          GROUP BY UPPER(TRIM(placa))
      ) ult_abast ON UPPER(TRIM(v.placa)) = ult_abast.placa
      WHERE 
          CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmAtual')) AS DECIMAL(15,2)) >= 900000
          OR CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmTrocaOleo')) AS DECIMAL(15,2)) >= 900000
          OR CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmRevisao')) AS DECIMAL(15,2)) >= 900000
          OR CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmAtual')) AS DECIMAL(15,2)) = 1
          OR (ult_abast.maior_km_abastecimento > 0 AND CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmAtual')) AS DECIMAL(15,2)) > (ult_abast.maior_km_abastecimento * 5))
      ORDER BY km_atual_frota DESC;
    `;
    const resVeiculos = await db.all(qVeiculos);
    if (resVeiculos.length === 0) {
      console.log('Nenhum veiculo com anomalia encontrado na frota.');
    } else {
      console.table(resVeiculos.map(r => ({
        Placa: r.placa,
        Modelo: r.modelo || '-',
        'KM Frota': r.km_atual_frota,
        'KM Oleo': r.km_troca_oleo,
        'KM Revisao': r.km_revisao,
        'Ult. Abast.': r.maior_km_abastecimento || '-',
        Diagnostico: r.diagnostico
      })));
    }
    console.log(`Total de veiculos com anomalia: ${resVeiculos.length}\n`);

    // -------------------------------------------------------------
    // QUERY 2: Ordens de Servico com Odometro 10x, Inicial=Final Travado ou 1 KM
    // -------------------------------------------------------------
    console.log('--- 2. ORDENS DE SERVICO COM APONTAMENTO DE KM SUSPEITO ---');
    const qOS = `
      SELECT 
          os.numero_os,
          os.situacao,
          os.setor,
          os.tecnico,
          os.data_criacao,
          vu.placa,
          vu.km_inicial,
          vu.km_final,
          vu.km_total,
          CASE 
              WHEN vu.km_final >= 900000 OR vu.km_inicial >= 900000 THEN 'OS_KM_INFLADO_10X'
              WHEN vu.km_inicial = vu.km_final AND vu.km_final >= 100000 THEN 'OS_KM_INICIAL_IGUAL_FINAL_TRAVADO'
              WHEN vu.km_inicial = 1 OR vu.km_final = 1 THEN 'OS_KM_SALVO_COMO_1'
              ELSE 'OUTRO_PADRAO'
          END AS tipo_inconsistencia
      FROM os_veiculos_utilizados vu
      INNER JOIN os_turnos t ON vu.turno_id = t.id
      INNER JOIN ordens_servico os ON t.os_id = os.id
      WHERE 
          vu.km_final >= 900000
          OR vu.km_inicial >= 900000
          OR (vu.km_inicial = vu.km_final AND vu.km_final >= 100000)
          OR vu.km_inicial = 1 
          OR vu.km_final = 1
      ORDER BY os.data_criacao DESC;
    `;
    const resOS = await db.all(qOS);
    if (resOS.length === 0) {
      console.log('Nenhuma O.S. com apontamento de KM suspeito encontrada.');
    } else {
      console.table(resOS.map(r => ({
        'Num OS': r.numero_os,
        Situacao: r.situacao,
        Tecnico: r.tecnico || '-',
        Placa: r.placa,
        'KM Inicial': r.km_inicial,
        'KM Final': r.km_final,
        'KM Total': r.km_total,
        Inconsistencia: r.tipo_inconsistencia,
        Data: r.data_criacao ? String(r.data_criacao).slice(0, 10) : '-'
      })));
    }
    console.log(`Total de registros de O.S. suspeitos: ${resOS.length}\n`);

    // -------------------------------------------------------------
    // QUERY 2.1: Ordens de Servico com marcadores de texto no dados_json (NaN ou 6306327)
    // -------------------------------------------------------------
    console.log('--- 2.1. O.S. COM VALORES ESPECIFICOS NO JSON (6306327, 6289266, NaN) ---');
    const qOSJson = `
      SELECT 
          id,
          numero_os,
          situacao,
          setor,
          tecnico,
          data_criacao,
          JSON_UNQUOTE(JSON_EXTRACT(dados_json, '$.kmManutencao')) AS km_manutencao_json,
          JSON_UNQUOTE(JSON_EXTRACT(dados_json, '$.kmRodado')) AS km_rodado_json
      FROM ordens_servico
      WHERE 
          dados_json LIKE '%6306327%'
          OR dados_json LIKE '%6289266%'
          OR dados_json LIKE '%NaN%'
          OR CAST(JSON_UNQUOTE(JSON_EXTRACT(dados_json, '$.kmManutencao')) AS DECIMAL(15,2)) >= 900000
      ORDER BY data_criacao DESC;
    `;
    const resOSJson = await db.all(qOSJson);
    if (resOSJson.length === 0) {
      console.log('Nenhuma O.S. contendo 6306327, 6289266 ou NaN encontrada.');
    } else {
      console.table(resOSJson.map(r => ({
        'Num OS': r.numero_os,
        Situacao: r.situacao,
        Tecnico: r.tecnico || '-',
        'KM Manutencao': r.km_manutencao_json,
        'KM Rodado': r.km_rodado_json,
        Data: r.data_criacao ? String(r.data_criacao).slice(0, 10) : '-'
      })));
    }
    console.log(`Total de O.S. com marcadores especificos: ${resOSJson.length}\n`);

    // -------------------------------------------------------------
    // QUERY 3: Metas de Manutencao Comprometidas (Oleo e Revisao)
    // -------------------------------------------------------------
    console.log('--- 3. METAS DE MANUTENCAO E REVISAO PREVENTIVA COMPROMETIDAS ---');
    const qMetas = `
      SELECT 
          v.placa,
          v.modelo,
          CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmAtual')) AS DECIMAL(15,2)) AS km_atual,
          CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmTrocaOleo')) AS DECIMAL(15,2)) AS km_troca_oleo,
          CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.intervaloTrocaOleo')) AS DECIMAL(15,2)) AS intervalo_oleo,
          CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmRevisao')) AS DECIMAL(15,2)) AS km_revisao,
          CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.intervaloRevisao')) AS DECIMAL(15,2)) AS intervalo_revisao,
          CASE 
              WHEN CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmAtual')) AS DECIMAL(15,2)) - 
                   (CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmTrocaOleo')) AS DECIMAL(15,2)) + 
                    CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.intervaloTrocaOleo')) AS DECIMAL(15,2))) > 500000 
                   THEN 'OLEO_ESTOURADO_MILHOES_KM'
              WHEN CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmTrocaOleo')) AS DECIMAL(15,2)) >= 900000 THEN 'MARCO_OLEO_INFLADO_10X'
              WHEN CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmRevisao')) AS DECIMAL(15,2)) >= 900000 THEN 'MARCO_REVISAO_INFLADO_10X'
              ELSE 'CONSISTENTE'
          END AS status_meta
      FROM frota_veiculos v
      WHERE 
          CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmTrocaOleo')) AS DECIMAL(15,2)) >= 900000
          OR CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmRevisao')) AS DECIMAL(15,2)) >= 900000
          OR (
              CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.kmAtual')) AS DECIMAL(15,2)) >= 900000
              AND CAST(JSON_UNQUOTE(JSON_EXTRACT(v.dados_json, '$.intervaloTrocaOleo')) AS DECIMAL(15,2)) > 0
          );
    `;
    const resMetas = await db.all(qMetas);
    if (resMetas.length === 0) {
      console.log('Nenhuma meta de manutencao comprometida encontrada.');
    } else {
      console.table(resMetas.map(r => ({
        Placa: r.placa,
        Modelo: r.modelo || '-',
        'KM Atual': r.km_atual,
        'KM Troca Oleo': r.km_troca_oleo,
        'Intervalo Oleo': r.intervalo_oleo,
        'KM Revisao': r.km_revisao,
        'Intervalo Revisao': r.intervalo_revisao,
        'Status Meta': r.status_meta
      })));
    }
    console.log(`Total de veiculos com metas comprometidas: ${resMetas.length}\n`);

    // -------------------------------------------------------------
    // QUERY 4: Abastecimentos com Odometro Discrepante
    // -------------------------------------------------------------
    console.log('--- 4. ABASTECIMENTOS COM ODOMETRO DISCREPANTE OU INVALIDO ---');
    const qAbast = `
      SELECT 
          id,
          placa,
          motorista,
          tipo_combustivel,
          litros,
          km_abastecimento,
          data_hora,
          CASE 
              WHEN km_abastecimento >= 900000 THEN 'ABASTECIMENTO_10X_INFLADO'
              WHEN km_abastecimento = 1 THEN 'ABASTECIMENTO_KM_1'
              WHEN km_abastecimento IS NULL THEN 'ABASTECIMENTO_SEM_KM'
              WHEN dados_json LIKE '%NaN%' THEN 'DADOS_JSON_COM_NAN'
              ELSE 'OUTRO'
          END AS diagnostico_combustivel
      FROM saidas_combustivel
      WHERE 
          km_abastecimento >= 900000 
          OR km_abastecimento = 1 
          OR dados_json LIKE '%NaN%'
      ORDER BY data_hora DESC;
    `;
    const resAbast = await db.all(qAbast);
    if (resAbast.length === 0) {
      console.log('Nenhum abastecimento com odometro discrepante ou invalido encontrado.');
    } else {
      console.table(resAbast.map(r => ({
        ID: r.id,
        Placa: r.placa,
        Motorista: r.motorista || '-',
        Litros: r.litros,
        'KM Abast.': r.km_abastecimento,
        Data: r.data_hora ? String(r.data_hora).slice(0, 16) : '-',
        Diagnostico: r.diagnostico_combustivel
      })));
    }
    console.log(`Total de abastecimentos discrepantes: ${resAbast.length}\n`);

    console.log('================================================================');
    console.log('DIAGNOSTICO FASE 1 CONCLUIDO COM SUCESSO.');
    console.log('Copie a saida acima e compartilhe para prosseguirmos com a Fase 2.');
    console.log('================================================================');

    process.exit(0);
  } catch (err) {
    console.error('[ERRO NA EXECUCAO DO DIAGNOSTICO]:', err);
    process.exit(1);
  }
}

executarDiagnostico();
