import express from 'express';
import getDb from '../config/database.js';
import { parseOdometroNumero, normalizarIdentificadorFrota, buscarVeiculoPorPlacaNormalizada } from '../utils/odometroHelper.js';

const router = express.Router();

// HELPER: Sanitiza campos numéricos de odômetro/horímetro e intervalos
function sanitizarCamposOdometroVeiculo(dados = {}) {
  const copia = { ...dados };

  if (copia.kmAtual !== undefined && copia.kmAtual !== '' && copia.kmAtual !== null) {
    const parsed = parseOdometroNumero(copia.kmAtual, true);
    copia.kmAtual = parsed !== null ? parsed : 0;
  }
  if (copia.kmTrocaOleo !== undefined && copia.kmTrocaOleo !== '' && copia.kmTrocaOleo !== null) {
    const parsed = parseOdometroNumero(copia.kmTrocaOleo, true);
    copia.kmTrocaOleo = parsed !== null ? parsed : 0;
  }
  if (copia.kmRevisao !== undefined && copia.kmRevisao !== '' && copia.kmRevisao !== null) {
    const parsed = parseOdometroNumero(copia.kmRevisao, true);
    copia.kmRevisao = parsed !== null ? parsed : 0;
  }
  if (copia.intervaloTrocaOleo !== undefined && copia.intervaloTrocaOleo !== '' && copia.intervaloTrocaOleo !== null) {
    const parsed = parseOdometroNumero(copia.intervaloTrocaOleo, true);
    copia.intervaloTrocaOleo = parsed !== null ? parsed : 0;
  }
  if (copia.intervaloRevisao !== undefined && copia.intervaloRevisao !== '' && copia.intervaloRevisao !== null) {
    const parsed = parseOdometroNumero(copia.intervaloRevisao, true);
    copia.intervaloRevisao = parsed !== null ? parsed : 0;
  }

  return copia;
}

// HELPER: Monta o objeto veículo a partir das colunas + json
function dbRowToVeiculo(row) {
  if (!row) return null;
  let dados = {};
  try { dados = JSON.parse(row.dados_json || '{}'); } catch { /* ignore */ }
  const dadosSanitizados = sanitizarCamposOdometroVeiculo(dados);
  const statusResolvido = row.status || dadosSanitizados.status || 'Ativo';
  const tipoResolvido = row.tipo || dadosSanitizados.tipoEquipamento || dadosSanitizados.tipo || 'VEICULO';
  const anoResolvido = row.ano || dadosSanitizados.anoModelo || dadosSanitizados.anoFabricacao || dadosSanitizados.ano || null;
  return {
    id: row.id,
    placa: row.placa,
    modelo: row.modelo,
    tipo: tipoResolvido,
    marca: row.marca,
    ano: anoResolvido,
    ...dadosSanitizados,
    status: statusResolvido
  };
}

// GET: Retorna as configurações de todos os veículos (suporta filtro opcional ?status=Ativo)
router.get('/', async (req, res) => {
  try {
    const db = await getDb();
    const rows = await db.all(`SELECT * FROM frota_veiculos ORDER BY placa ASC`);
    let lista = rows.map(dbRowToVeiculo);

    const { status } = req.query;
    if (status) {
      const filtroUpper = String(status).trim().toUpperCase();
      lista = lista.filter(v => {
        const stVeiculo = String(v.status || 'Ativo').trim().toUpperCase();
        if (filtroUpper === 'ATIVO') return stVeiculo === 'ATIVO';
        if (filtroUpper === 'INATIVO') return stVeiculo !== 'ATIVO';
        return stVeiculo === filtroUpper;
      });
    }

    res.json(lista);
  } catch (error) {
    res.status(500).json({ message: 'Erro ao ler veículos', error: error.message });
  }
});

// POST: Cadastra ou atualiza um veículo (usa a Placa como chave principal para update)
router.post('/', async (req, res) => {
  try {
    const { placa, ...outrosCampos } = req.body;

    if (!placa) {
      return res.status(400).json({ message: 'A placa do veículo é obrigatória' });
    }

    const db = await getDb();
    const placaNorm = normalizarIdentificadorFrota(placa);
    const row = await buscarVeiculoPorPlacaNormalizada(db, placaNorm);
    const placaFinal = row ? row.placa : (placaNorm || placa.toUpperCase().trim());

    let dadosExistentes = {};
    if (row && row.dados_json) {
      try { dadosExistentes = JSON.parse(row.dados_json); } catch { dadosExistentes = {}; }
    }

    const camposSanitizados = sanitizarCamposOdometroVeiculo({ ...dadosExistentes, ...outrosCampos });
    const status = camposSanitizados.status || (row ? row.status : null) || 'Ativo';
    const tipo = camposSanitizados.tipoEquipamento || camposSanitizados.tipo || (row ? row.tipo : null) || 'VEICULO';
    const ano = camposSanitizados.anoModelo || camposSanitizados.anoFabricacao || camposSanitizados.ano || (row ? row.ano : null) || null;
    const modelo = camposSanitizados.modelo || (row ? row.modelo : null) || null;
    const marca = camposSanitizados.marca || (row ? row.marca : null) || null;

    camposSanitizados.status = status;
    camposSanitizados.tipo = tipo;
    if (ano) camposSanitizados.ano = ano;

    const veiculoId = row ? row.id : Date.now().toString();
    const dadosJson = JSON.stringify({ ...camposSanitizados, ultimaAtualizacao: new Date().toISOString() });

    if (row) {
      await db.run(
        `UPDATE frota_veiculos 
         SET modelo = ?, tipo = ?, marca = ?, ano = ?, status = ?, dados_json = ? 
         WHERE id = ?`,
        [modelo, tipo, marca, ano, status, dadosJson, row.id]
      );
    } else {
      await db.run(
        `INSERT INTO frota_veiculos (id, placa, modelo, tipo, marca, ano, status, dados_json) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [veiculoId, placaFinal, modelo, tipo, marca, ano, status, dadosJson]
      );
    }

    res.json({
      message: 'Veículo salvo com sucesso',
      veiculo: { id: veiculoId, placa: placaFinal, modelo, tipo, marca, ano, status, ...camposSanitizados }
    });

  } catch (error) {
    res.status(500).json({ message: 'Erro ao salvar veículo', error: error.message });
  }
});

// DELETE: Remove um veículo do controle de frota (com busca normalizada por placa)
router.delete('/:placa', async (req, res) => {
  try {
    const { placa } = req.params;
    const db = await getDb();
    const row = await buscarVeiculoPorPlacaNormalizada(db, placa);

    if (row) {
      await db.run(`DELETE FROM frota_veiculos WHERE id = ?`, [row.id]);
    } else {
      const placaUpper = placa.toUpperCase().trim();
      await db.run(`DELETE FROM frota_veiculos WHERE placa = ?`, [placaUpper]);
    }

    res.json({ message: 'Veículo removido com sucesso' });

  } catch (error) {
    res.status(500).json({ message: 'Erro ao remover veículo', error: error.message });
  }
});

export default router;
