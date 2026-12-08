import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import getDb from '../src/config/database.js';

async function main() {
  const args = process.argv.slice(2);
  const numeroOSParam = (args[0] || '211-0926').trim();
  const novoKmParam = args[1] ? parseFloat(args[1].replace(/\./g, '').replace(',', '.')) : 4268039;

  console.log(`[AUDITORIA KM] Iniciando ajuste para OS #${numeroOSParam} -> Novo KM: ${novoKmParam}`);

  const db = await getDb();

  // 1. Localiza a OS
  const osRow = await db.get(
    `SELECT * FROM ordens_servico WHERE UPPER(numero_os) = UPPER(?) OR id = ? LIMIT 1`,
    [numeroOSParam, numeroOSParam]
  );

  if (!osRow) {
    console.error(`[ERRO] Ordem de Serviço "${numeroOSParam}" não encontrada na tabela ordens_servico.`);
    process.exit(1);
  }

  let dadosOS = {};
  try { dadosOS = JSON.parse(osRow.dados_json || '{}'); } catch(e) { dadosOS = {}; }

  let placaEncontrada = null;

  // Atualiza no array veiculos da OS
  if (Array.isArray(dadosOS.veiculos)) {
    dadosOS.veiculos = dadosOS.veiculos.map(v => {
      placaEncontrada = placaEncontrada || v.placa;
      return {
        ...v,
        kmInicial: novoKmParam,
        kmFinal: novoKmParam,
        km: 0
      };
    });
  }

  // Atualiza no servicosExecutados (turnos)
  if (Array.isArray(dadosOS.servicosExecutados)) {
    dadosOS.servicosExecutados = dadosOS.servicosExecutados.map(s => {
      if (Array.isArray(s.veiculosUtilizados)) {
        s.veiculosUtilizados = s.veiculosUtilizados.map(v => {
          placaEncontrada = placaEncontrada || v.placa;
          return {
            ...v,
            kmInicial: novoKmParam,
            kmFinal: novoKmParam,
            km: 0
          };
        });
      }
      return s;
    });
  }

  // Atualiza no historicoCorrecoesKm da OS
  let achouNoHistoricoOS = false;
  if (Array.isArray(dadosOS.historicoCorrecoesKm)) {
    dadosOS.historicoCorrecoesKm = dadosOS.historicoCorrecoesKm.map(c => {
      if (c.codigoOS === numeroOSParam || String(c.codigoOS).toUpperCase() === numeroOSParam.toUpperCase()) {
        achouNoHistoricoOS = true;
        placaEncontrada = placaEncontrada || c.placa;
        console.log(`[OS] Atualizando registro de auditoria da OS: de ${c.kmInicialNovo}/${c.kmFinalNovo} para ${novoKmParam}`);
        return {
          ...c,
          kmInicialNovo: novoKmParam,
          kmFinalNovo: novoKmParam
        };
      }
      return c;
    });
  }

  // Se por ventura não achou no array, substitui no texto
  let jsonOSAtualizado = JSON.stringify(dadosOS);
  if (!achouNoHistoricoOS && jsonOSAtualizado.includes('4260039')) {
    jsonOSAtualizado = jsonOSAtualizado.replaceAll('4260039', String(novoKmParam));
  }

  await db.run(
    `UPDATE ordens_servico SET dados_json = ? WHERE id = ?`,
    [jsonOSAtualizado, osRow.id]
  );
  console.log(`[SUCESSO] OS #${numeroOSParam} atualizada com sucesso no banco de dados.`);

  // 2. Localiza o veículo na frota_veiculos
  let veiculoRow = null;
  if (placaEncontrada) {
    veiculoRow = await db.get(
      `SELECT * FROM frota_veiculos WHERE UPPER(placa) = UPPER(?) LIMIT 1`,
      [placaEncontrada.trim()]
    );
  }

  if (!veiculoRow) {
    veiculoRow = await db.get(
      `SELECT * FROM frota_veiculos WHERE dados_json LIKE ? OR dados_json LIKE '%4260039%' LIMIT 1`,
      [`%${numeroOSParam}%`]
    );
  }

  if (veiculoRow) {
    let dadosVeiculo = {};
    try { dadosVeiculo = JSON.parse(veiculoRow.dados_json || '{}'); } catch(e) { dadosVeiculo = {}; }

    if (Array.isArray(dadosVeiculo.historicoCorrecoesKm)) {
      dadosVeiculo.historicoCorrecoesKm = dadosVeiculo.historicoCorrecoesKm.map(c => {
        if (c.codigoOS === numeroOSParam || String(c.codigoOS).toUpperCase() === numeroOSParam.toUpperCase() || String(c.kmFinalNovo) === '4260039') {
          console.log(`[VEICULO ${veiculoRow.placa}] Atualizando auditoria na ficha do veículo: de ${c.kmInicialNovo}/${c.kmFinalNovo} para ${novoKmParam}`);
          return {
            ...c,
            kmInicialNovo: novoKmParam,
            kmFinalNovo: novoKmParam
          };
        }
        return c;
      });
    }

    // Se o kmAtual do veículo era 4260039, atualiza também para 4268039
    if (String(dadosVeiculo.kmAtual) === '4260039' || Number(dadosVeiculo.kmAtual) === 4260039) {
      console.log(`[VEICULO ${veiculoRow.placa}] Atualizando kmAtual oficial da frota de ${dadosVeiculo.kmAtual} para ${novoKmParam}`);
      dadosVeiculo.kmAtual = novoKmParam;
    }

    let jsonVeiculoAtualizado = JSON.stringify(dadosVeiculo);
    if (jsonVeiculoAtualizado.includes('4260039')) {
      jsonVeiculoAtualizado = jsonVeiculoAtualizado.replaceAll('4260039', String(novoKmParam));
    }

    await db.run(
      `UPDATE frota_veiculos SET dados_json = ? WHERE id = ?`,
      [jsonVeiculoAtualizado, veiculoRow.id]
    );
    console.log(`[SUCESSO] Veículo ${veiculoRow.placa} atualizado com sucesso no banco de dados.`);
  } else {
    // Caso geral: se houver algum outro veículo com 4260039
    const outros = await db.all(`SELECT id, placa, dados_json FROM frota_veiculos WHERE dados_json LIKE '%4260039%'`);
    for (const outro of outros) {
      const novoJson = (outro.dados_json || '').replaceAll('4260039', String(novoKmParam));
      await db.run(`UPDATE frota_veiculos SET dados_json = ? WHERE id = ?`, [novoJson, outro.id]);
      console.log(`[SUCESSO] Veículo ${outro.placa} atualizado via substituição direta.`);
    }
  }

  console.log('[CONCLUÍDO] Auditoria de KM corrigida com êxito para 4.268.039 KM.');
  process.exit(0);
}

main().catch(err => {
  console.error('[ERRO FATAL]', err);
  process.exit(1);
});
