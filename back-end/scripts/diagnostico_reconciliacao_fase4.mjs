import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import getDb from '../src/config/database.js';
import { parseOdometroNumero } from '../src/utils/odometroHelper.js';

async function executarReconciliacao() {
  console.log('================================================================');
  console.log('RELATORIO DE RECONCILIACAO E AUDITORIA DETALHADA (FASE 4)');
  console.log('Modo: SOMENTE LEITURA (NENHUM UPDATE/ALTERACAO NO BANCO)');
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
    // 1. Busca todos os veículos da frota
    const rowsVeiculos = await db.all(`SELECT * FROM frota_veiculos ORDER BY placa ASC`);

    const veiculosAnomalos = [];

    for (const v of rowsVeiculos) {
      let dados = {};
      try { dados = JSON.parse(v.dados_json || '{}'); } catch { /* ignore */ }

      const kmAtual = parseOdometroNumero(dados.kmAtual);
      const kmOleo = parseOdometroNumero(dados.kmTrocaOleo);
      const kmRev = parseOdometroNumero(dados.kmRevisao);
      const intOleo = parseFloat(dados.intervaloTrocaOleo) || 0;
      const intRev = parseFloat(dados.intervaloRevisao) || 0;
      const isMaq = dados.tipoEquipamento === 'MAQUINA' || String(dados.tipoMedicao || '').toUpperCase().includes('HORA');

      // Critério de anomalia: odômetro >= 900.000, <= 1, marcos de óleo/revisão >= 900.000, ou anomalia flagrante
      const ehAnomalo = (kmAtual && kmAtual >= 900000) ||
                        (kmAtual && kmAtual <= 1) ||
                        (kmOleo && kmOleo >= 900000) ||
                        (kmRev && kmRev >= 900000) ||
                        (dados.kmAtual && String(dados.kmAtual).toUpperCase() === 'NAN');

      if (ehAnomalo) {
        veiculosAnomalos.push({
          id: v.id,
          placa: v.placa.trim().toUpperCase(),
          modelo: v.modelo || dados.modelo || '-',
          isMaq,
          kmAtualAtual: kmAtual,
          kmTrocaOleoAtual: kmOleo,
          kmRevisaoAtual: kmRev,
          intervaloTrocaOleo: intOleo,
          intervaloRevisao: intRev,
          dadosJsonRaw: dados
        });
      }
    }

    console.log(`Localizados ${veiculosAnomalos.length} veiculos identificados com anomalia para reconciliacao.\n`);

    const relatorioReconciliacao = [];

    for (const veic of veiculosAnomalos) {
      // 2. Busca histórico completo de abastecimentos (coluna + dados_json)
      const abastecimentos = await db.all(`
        SELECT 
            id,
            data_hora,
            km_abastecimento,
            dados_json
        FROM saidas_combustivel
        WHERE UPPER(TRIM(placa)) = ?
        ORDER BY data_hora DESC, id DESC
      `, [veic.placa]);

      // Extrai todos os KMs de abastecimento válidos
      const leiturasAbastecimento = [];
      for (const a of abastecimentos) {
        let dJson = {};
        try { dJson = JSON.parse(a.dados_json || '{}'); } catch { /* ignore */ }

        // Verifica na coluna nativa E dentro do dados_json (km, kmAtual, km_abastecimento)
        const kmCol = parseOdometroNumero(a.km_abastecimento);
        const kmJson = parseOdometroNumero(dJson.km || dJson.kmAtual || dJson.km_abastecimento);

        const kmValido = kmJson || kmCol;
        if (kmValido && kmValido > 10) {
          leiturasAbastecimento.push({
            data: a.data_hora ? String(a.data_hora).slice(0, 10) : '-',
            km: kmValido,
            origem: kmJson ? 'dados_json.km' : 'km_abastecimento_col'
          });
        }
      }

      // Separa leituras não infladas (< 850.000 para veículos comuns)
      const leiturasReaisAbast = leiturasAbastecimento.filter(l => l.km < 850000);
      const ultimoAbastReal = leiturasReaisAbast.length > 0 ? leiturasReaisAbast[0] : null;

      // 3. Busca histórico de O.S. (veiculos utilizados e cabecalho)
      const ordensServico = await db.all(`
        SELECT 
            os.numero_os,
            os.data_criacao,
            os.situacao,
            vu.km_inicial,
            vu.km_final,
            vu.km_total,
            os.dados_json
        FROM ordens_servico os
        LEFT JOIN os_turnos t ON t.os_id = os.id
        LEFT JOIN os_veiculos_utilizados vu ON vu.turno_id = t.id AND UPPER(TRIM(vu.placa)) = ?
        WHERE UPPER(TRIM(vu.placa)) = ? OR UPPER(TRIM(os.centro_custo)) = ?
        ORDER BY os.data_criacao DESC
      `, [veic.placa, veic.placa, veic.placa]);

      const leiturasOS = [];
      for (const o of ordensServico) {
        let dJson = {};
        try { dJson = JSON.parse(o.dados_json || '{}'); } catch { /* ignore */ }

        const kFim = parseOdometroNumero(o.km_final);
        const kIni = parseOdometroNumero(o.km_inicial);
        const kMan = parseOdometroNumero(dJson.kmManutencao);

        const kRef = kFim || kMan || kIni;
        if (kRef && kRef > 10) {
          leiturasOS.push({
            numero_os: o.numero_os,
            data: o.data_criacao ? String(o.data_criacao).slice(0, 10) : '-',
            km: kRef
          });
        }
      }

      const leiturasOSReais = leiturasOS.filter(l => l.km < 850000);
      const ultimaOSReal = leiturasOSReais.length > 0 ? leiturasOSReais[0] : null;

      // 4. Proposta de Reconciliação Cirúrgica (Campo a Campo)
      let kmAtualSugerido = null;
      let justificativaKmAtual = '';

      if (ultimoAbastReal && ultimaOSReal) {
        if (new Date(ultimoAbastReal.data) >= new Date(ultimaOSReal.data)) {
          kmAtualSugerido = ultimoAbastReal.km;
          justificativaKmAtual = `Ultimo Abastecimento (${ultimoAbastReal.data}): ${ultimoAbastReal.km.toLocaleString('pt-BR')} km [via ${ultimoAbastReal.origem}]`;
        } else {
          kmAtualSugerido = ultimaOSReal.km;
          justificativaKmAtual = `Ultima O.S. #${ultimaOSReal.numero_os} (${ultimaOSReal.data}): ${ultimaOSReal.km.toLocaleString('pt-BR')} km`;
        }
      } else if (ultimoAbastReal) {
        kmAtualSugerido = ultimoAbastReal.km;
        justificativaKmAtual = `Ultimo Abastecimento (${ultimoAbastReal.data}): ${ultimoAbastReal.km.toLocaleString('pt-BR')} km [via ${ultimoAbastReal.origem}]`;
      } else if (ultimaOSReal) {
        kmAtualSugerido = ultimaOSReal.km;
        justificativaKmAtual = `Ultima O.S. #${ultimaOSReal.numero_os} (${ultimaOSReal.data}): ${ultimaOSReal.km.toLocaleString('pt-BR')} km`;
      } else if (veic.kmAtualAtual && veic.kmAtualAtual >= 900000 && veic.kmAtualAtual < 10000000) {
        // Fallback: se não há histórico e foi 10x
        kmAtualSugerido = Math.round(veic.kmAtualAtual / 10);
        justificativaKmAtual = `Divisao por 10x do odometro congelado (sem historico de abast/OS)`;
      } else {
        kmAtualSugerido = null;
        justificativaKmAtual = `ATENCAO: Requer inspecao manual (sem historico e valor discrepante)`;
      }

      // Proposta kmTrocaOleo: se estiver inflado (>850k), divide ou alinha com último histórico
      let kmOleoSugerido = veic.kmTrocaOleoAtual;
      let statusOleo = 'MANTEM_ORIGINAL';
      if (veic.kmTrocaOleoAtual && veic.kmTrocaOleoAtual >= 850000) {
        if (veic.kmTrocaOleoAtual < 10000000) {
          kmOleoSugerido = Math.round(veic.kmTrocaOleoAtual / 10);
          statusOleo = 'CORRIGIDO_DIV_10';
        } else if (kmAtualSugerido) {
          kmOleoSugerido = Math.max(0, kmAtualSugerido - (veic.intervaloTrocaOleo || 10000));
          statusOleo = 'RECALCULADO_PELO_KM_ATUAL';
        }
      }

      // Proposta kmRevisao: se estiver inflado (>850k), divide ou alinha
      let kmRevSugerido = veic.kmRevisaoAtual;
      let statusRev = 'MANTEM_ORIGINAL';
      if (veic.kmRevisaoAtual && veic.kmRevisaoAtual >= 850000) {
        if (veic.kmRevisaoAtual < 10000000) {
          kmRevSugerido = Math.round(veic.kmRevisaoAtual / 10);
          statusRev = 'CORRIGIDO_DIV_10';
        } else if (kmAtualSugerido) {
          kmRevSugerido = Math.max(0, kmAtualSugerido - (veic.intervaloRevisao || 20000));
          statusRev = 'RECALCULADO_PELO_KM_ATUAL';
        }
      }

      relatorioReconciliacao.push({
        placa: veic.placa,
        modelo: veic.modelo,
        tipo: veic.isMaq ? 'MAQUINA' : 'VEICULO',
        kmAtualAtual: veic.kmAtualAtual || '-',
        kmAtualSugerido: kmAtualSugerido || '-',
        justificativaKmAtual,
        kmTrocaOleoAtual: veic.kmTrocaOleoAtual || '-',
        kmTrocaOleoSugerido: kmOleoSugerido || '-',
        statusOleo,
        kmRevisaoAtual: veic.kmRevisaoAtual || '-',
        kmRevisaoSugerido: kmRevSugerido || '-',
        statusRev,
        totalAbastecimentos: abastecimentos.length,
        totalOS: ordensServico.length
      });
    }

    // Exibe tabela comparativa detalhada
    console.log('--- TABELA DE RECONCILIACAO E PROPOSTA (PLACA POR PLACA) ---\n');
    console.table(relatorioReconciliacao.map(r => ({
      Placa: r.placa,
      Modelo: r.modelo,
      'KM Atual (Banco)': r.kmAtualAtual,
      'KM Atual (Sugerido)': r.kmAtualSugerido,
      'Oleo (Atual)': r.kmTrocaOleoAtual,
      'Oleo (Sugerido)': r.kmTrocaOleoSugerido,
      'Rev (Atual)': r.kmRevisaoAtual,
      'Rev (Sugerido)': r.kmRevisaoSugerido,
      'Status Metas': `${r.statusOleo} / ${r.statusRev}`
    })));

    console.log('\n--- DETALHAMENTO DAS REFERENCIAS UTILIZADAS ---');
    relatorioReconciliacao.forEach(r => {
      console.log(`[${r.placa}] ${r.modelo}:`);
      console.log(`   - KM Atual Sugerido: ${r.kmAtualSugerido} | Ref: ${r.justificativaKmAtual}`);
      console.log(`   - Oleo: ${r.kmTrocaOleoAtual} -> ${r.kmTrocaOleoSugerido} (${r.statusOleo})`);
      console.log(`   - Revisao: ${r.kmRevisaoAtual} -> ${r.kmRevisaoSugerido} (${r.statusRev})`);
      console.log(`   - Historico: ${r.totalAbastecimentos} abastecimentos, ${r.totalOS} ordens de servico.\n`);
    });

    console.log('================================================================');
    console.log('DIAGNOSTICO FASE 4 CONCLUIDO COM SUCESSO (SOMENTE LEITURA).');
    console.log('Nenhum dado foi alterado no banco de dados.');
    console.log('================================================================');

    process.exit(0);
  } catch (err) {
    console.error('[ERRO NA RECONCILIACAO]:', err);
    process.exit(1);
  }
}

executarReconciliacao();
