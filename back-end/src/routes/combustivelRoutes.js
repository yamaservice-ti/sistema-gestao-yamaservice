import express from 'express';
import getDb from '../config/database.js';
import { parseMonetaryValue } from '../utils/currency.js';
import { parseOdometroNumero, validarSaltoAbsurdoOdometro, normalizarIdentificadorFrota, buscarVeiculoPorPlacaNormalizada } from '../utils/odometroHelper.js';
import { normalizarCodigoGGE } from '../utils/geradorHelper.js';
import {
  ErroNegocio,
  SITUACAO_AGUARDANDO,
  normalizarTanque,
  normalizarProduto,
  executarOperacaoCombustivel,
  listarLotesDisponiveis,
  obterExtratosLotes
} from '../services/estoqueCombustivelService.js';
import { sincronizarRecebimentoCombustivelNaRequisicao } from '../modules/frota-combustivel/integracaoComprasCombustivelService.js';

const router = express.Router();

// ============================================================
// HELPERS
// ============================================================

function isoToSql(isoStr) {
  if (!isoStr) return null;
  return isoStr.slice(0, 19).replace('T', ' ');
}

function dataEmTexto(valor) {
  if (!valor) return null;
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  return String(valor).split(' ')[0];
}

function dbRowToEntrada(row) {
  if (!row) return null;
  let dados = {};
  try { dados = JSON.parse(row.dados_json || '{}'); } catch { /* ignore */ }
  return {
    id: row.id,
    requisicao_id: row.requisicao_id || dados.requisicao_id || null,
    pedido_omie_id: row.pedido_omie_id || dados.pedido_omie_id || null,
    chaveNfe: row.chave_nfe || dados.chaveNfe || null,
    fornecedor: row.fornecedor,
    tipo_combustivel: row.tipo_combustivel,
    produto: row.tipo_combustivel, // compatibilidade
    quantidade_litros: row.quantidade_litros,
    quantidade: row.quantidade_litros, // compatibilidade
    valor_total: row.valor_total,
    valorTotal: row.valor_total, // compatibilidade
    data_entrada: row.data_entrada,
    data: row.data_entrada ? String(row.data_entrada).split(' ')[0] : null, // compatibilidade
    notaFiscal: row.nota_fiscal || dados.notaFiscal || null,
    valorUn: row.valor_unitario || dados.valorUn,
    estoque: row.estoque_destino || dados.estoque,
    situacao: row.situacao || dados.situacao || dados.situacaoAuto,
    observacao: row.observacao || dados.observacao,
    ...dados,
    // Saldo persistido (fonte da verdade): sempre após o spread para nunca ser sobrescrito por dados_json
    saldo_litros: row.saldo_litros === null || row.saldo_litros === undefined ? null : Number(row.saldo_litros)
  };
}

function dbRowToAbastecimento(row) {
  if (!row) return null;
  let dados = {};
  try { dados = JSON.parse(row.dados_json || '{}'); } catch { /* ignore */ }
  const fotoValida = dados.foto || dados.fotoNota || dados.fotoVisor || dados.fotoComprovante || null;
  const placaValida = row.placa || dados.veiculo || dados.placa || null;
  const motoristaValido = row.motorista || dados.motorista || dados.requisitante || null;
  const combustivelValido = row.tipo_combustivel || dados.combustivel || dados.tipo_combustivel || null;
  const tanqueValido = row.tanque_origem || dados.fornecedor || dados.tanque_origem || null;

  const litrosCol = row.litros !== null && row.litros !== undefined && Number(row.litros) > 0 ? Number(row.litros) : null;
  const litrosDados = dados.qtde !== undefined && dados.qtde !== null && dados.qtde !== ''
    ? dados.qtde
    : (dados.litros !== undefined && dados.litros !== null && dados.litros !== '' ? dados.litros : null);
  const litrosValidos = litrosCol !== null ? litrosCol : (litrosDados ?? row.litros ?? null);

  const vLitroCol = row.valor_litro !== null && row.valor_litro !== undefined && Number(row.valor_litro) > 0 ? Number(row.valor_litro) : null;
  const vLitroDados = dados.valorUnitario !== undefined && dados.valorUnitario !== null && dados.valorUnitario !== ''
    ? dados.valorUnitario
    : (dados.valor_litro !== undefined && dados.valor_litro !== null && dados.valor_litro !== '' ? dados.valor_litro : null);
  const valorLitroValido = vLitroCol !== null ? vLitroCol : (vLitroDados ?? row.valor_litro ?? null);

  const vTotalCol = row.valor_total !== null && row.valor_total !== undefined && Number(row.valor_total) > 0 ? Number(row.valor_total) : null;
  const vTotalDados = dados.valorTotal !== undefined && dados.valorTotal !== null && dados.valorTotal !== ''
    ? dados.valorTotal
    : (dados.valor_total !== undefined && dados.valor_total !== null && dados.valor_total !== '' ? dados.valor_total : null);
  const valorTotalValido = vTotalCol !== null ? vTotalCol : (vTotalDados ?? row.valor_total ?? null);

  const kmCol = row.km_abastecimento !== null && row.km_abastecimento !== undefined && Number(row.km_abastecimento) > 0 ? Number(row.km_abastecimento) : null;
  const kmDados = dados.km !== undefined && dados.km !== null && dados.km !== ''
    ? dados.km
    : (dados.km_abastecimento !== undefined && dados.km_abastecimento !== null && dados.km_abastecimento !== '' ? dados.km_abastecimento : (dados.kmAtual ?? null));
  const kmValido = kmCol !== null ? kmCol : (kmDados ?? row.km_abastecimento ?? null);

  return {
    ...dados,
    id: row.id,
    foto: fotoValida,
    fotoNota: fotoValida,
    fotoVisor: fotoValida,
    fotoComprovante: fotoValida,
    placa: placaValida,
    veiculo: dados.veiculo || placaValida,
    modelo: row.modelo || dados.modelo,
    veiculo_id: row.veiculo_id || dados.veiculo_id,
    motorista: motoristaValido,
    requisitante: dados.requisitante || motoristaValido,
    tipo_combustivel: combustivelValido,
    combustivel: combustivelValido,
    litros: litrosValidos,
    qtde: litrosValidos,
    valor_litro: valorLitroValido,
    valorUnitario: valorLitroValido,
    valor_total: valorTotalValido,
    valorTotal: valorTotalValido,
    km_abastecimento: kmValido,
    km: kmValido,
    tanque_origem: tanqueValido,
    fornecedor: tanqueValido,
    data_hora: row.data_hora || dados.data_hora || dados.data,
    lote_origem_id: row.lote_origem_id || dados.lote_origem_id || null,
    request_id: row.request_id || dados.request_id || null
  };
}

function notificarAtualizacaoCombustivel(req, tipo, dadosExtras = {}) {
  try {
    const io = req.app?.get('io');
    if (io) {
      io.emit('combustivel_atualizado', {
        tipo,
        timestamp: Date.now(),
        ...dadosExtras
      });
    }
  } catch (err) {
    console.error('Erro ao emitir evento socket combustivel_atualizado:', err);
  }
}

// Campos calculados no front que nunca devem ser persistidos em dados_json
function removerCamposTransitorios(obj) {
  delete obj.saldoRestante;
  delete obj.historicoConsumo;
  delete obj.saldo_litros;
  return obj;
}

function responderErro(res, error, mensagemPadrao) {
  if (error instanceof ErroNegocio) {
    const payload = { message: error.message };
    if (error.alertaSalto) payload.alertaSalto = true;
    if (error.semAlteracoes) payload.semAlteracoes = true;
    return res.status(error.status).json(payload);
  }
  return res.status(500).json({ message: mensagemPadrao, error: error.message });
}

function isStatusSaidaConcluida(status) {
  const s = String(status || '').trim().toUpperCase();
  return s === 'ABASTECIDA' || s === 'CONCLUÍDO' || s === 'CONCLUIDO' || s === 'FINALIZADO';
}

// Calcula o maior KM/Horímetro real de um equipamento (excluindo opcionalmente uma saída específica)
async function calcularMaiorOdometroEquipamento(tx, identificador, saidaIdIgnorar = null) {
  if (!identificador) return { maiorVeiculo: 0, maiorGerador: 0, vRow: null, gRow: null };
  const alvoTrim = String(identificador).trim().toUpperCase();
  const alvoNorm = normalizarIdentificadorFrota(alvoTrim);
  const alvoGGE = normalizarCodigoGGE(alvoTrim);

  const vRow = await buscarVeiculoPorPlacaNormalizada(tx, alvoTrim);
  const gRow = !vRow ? await buscarGeradorPorReferencia(tx, alvoTrim) : null;

  let maiorVeiculo = 0;
  let maiorGerador = 0;

  if (vRow) {
    let vDados = {};
    try { vDados = JSON.parse(vRow.dados_json || '{}'); } catch { vDados = {}; }
    maiorVeiculo = Math.max(
      parseOdometroNumero(vDados.kmTrocaOleo) || 0,
      parseOdometroNumero(vDados.kmRevisao) || 0,
      parseOdometroNumero(vDados.kmInicial) || 0
    );
  }

  if (gRow) {
    let gDados = {};
    try { gDados = JSON.parse(gRow.dados_json || '{}'); } catch { gDados = {}; }
    maiorGerador = Math.max(
      parseOdometroNumero(gDados.horimetroUltimaRevisao) || 0,
      parseOdometroNumero(gDados.horimetroTrocaOleo) || 0,
      parseOdometroNumero(gDados.horimetroInicial) || 0
    );
  }

  // 1. Varre todas as saídas de combustível concluídas (exceto externas e a saída ignorada)
  const todasSaidas = await tx.all(`SELECT id, placa, km_abastecimento, dados_json FROM saidas_combustivel`);
  for (const s of (todasSaidas || [])) {
    if (saidaIdIgnorar && String(s.id) === String(saidaIdIgnorar)) continue;
    let d = {};
    try { d = JSON.parse(s.dados_json || '{}'); } catch { d = {}; }
    if (!isStatusSaidaConcluida(d.status)) continue;
    if (d.categoriaDestino === 'OUTROS' || d.isFrotaPropria === false) continue;

    const kmSaida = parseOdometroNumero(s.km_abastecimento || d.km || d.kmAtual);
    if (!kmSaida || kmSaida <= 0) continue;

    const veicSaida = String(s.placa || d.veiculo || d.equipamento_codigo || '').trim().toUpperCase();
    const veicSaidaNorm = normalizarIdentificadorFrota(veicSaida);
    const veicSaidaGGE = normalizarCodigoGGE(veicSaida);

    if (vRow && veicSaidaNorm && veicSaidaNorm === alvoNorm) {
      if (kmSaida > maiorVeiculo) maiorVeiculo = kmSaida;
    }

    if (gRow) {
      let gDados = {};
      try { gDados = JSON.parse(gRow.dados_json || '{}'); } catch { gDados = {}; }
      const gCodGGE = normalizarCodigoGGE(gRow.codigo || gDados.codigo);
      const matchGGE = (alvoGGE && veicSaidaGGE && alvoGGE === veicSaidaGGE) || (gCodGGE && veicSaidaGGE && gCodGGE === veicSaidaGGE);
      const matchNome = veicSaidaNorm && (
        veicSaidaNorm === normalizarIdentificadorFrota(gRow.codigo || gDados.codigo) ||
        veicSaidaNorm === normalizarIdentificadorFrota(gRow.nome) ||
        veicSaidaNorm === normalizarIdentificadorFrota(gDados.granja)
      );
      if (matchGGE || matchNome) {
        if (kmSaida > maiorGerador) maiorGerador = kmSaida;
      }
    }
  }

  // 2. Varre todas as Ordens de Serviço concluídas
  const todasOS = await tx.all(`SELECT id, situacao, centro_custo, dados_json FROM ordens_servico WHERE UPPER(situacao) IN ('CONCLUIDO', 'CONCLUÍDO', 'FINALIZADO')`);
  for (const osRow of (todasOS || [])) {
    let osDados = {};
    try { osDados = JSON.parse(osRow.dados_json || '{}'); } catch { osDados = {}; }
    if (osDados.categoriaAlvoOS === 'OUTROS' || osDados.isFrotaPropria === false) continue;

    if (vRow && alvoNorm) {
      const ccNorm = normalizarIdentificadorFrota(osRow.centro_custo || osDados.centroCusto);
      if (ccNorm === alvoNorm) {
        const kmOS = Math.max(
          parseOdometroNumero(osDados.kmFinal) || 0,
          parseOdometroNumero(osDados.horimetro) || 0,
          parseOdometroNumero(osDados.kmAtual) || 0
        );
        if (kmOS > maiorVeiculo) maiorVeiculo = kmOS;
      }
      if (Array.isArray(osDados.veiculos)) {
        for (const v of osDados.veiculos) {
          if (v && normalizarIdentificadorFrota(v.placa) === alvoNorm) {
            const kmV = Math.max(parseOdometroNumero(v.kmFinal) || 0, parseOdometroNumero(v.kmInicial) || 0);
            if (kmV > maiorVeiculo) maiorVeiculo = kmV;
          }
        }
      }
      if (Array.isArray(osDados.turnos)) {
        for (const t of osDados.turnos) {
          if (t && Array.isArray(t.veiculosNoDiario)) {
            for (const vd of t.veiculosNoDiario) {
              if (vd && normalizarIdentificadorFrota(vd.placa) === alvoNorm) {
                const kmVD = Math.max(parseOdometroNumero(vd.kmFinal) || 0, parseOdometroNumero(vd.kmInicial) || 0);
                if (kmVD > maiorVeiculo) maiorVeiculo = kmVD;
              }
            }
          }
        }
      }
    }

    if (gRow) {
      let gDados = {};
      try { gDados = JSON.parse(gRow.dados_json || '{}'); } catch { gDados = {}; }
      const gCodGGE = normalizarCodigoGGE(gRow.codigo || gDados.codigo);
      const ccRaw = String(osRow.centro_custo || osDados.centroCusto || '').trim().toUpperCase();
      const ccGGE = normalizarCodigoGGE(ccRaw);
      const ccNorm = normalizarIdentificadorFrota(ccRaw);

      const matchGer =
        (osDados.geradorId && String(osDados.geradorId) === String(gRow.id)) ||
        (gCodGGE && ccGGE && gCodGGE === ccGGE) ||
        (ccNorm && (
          ccNorm === normalizarIdentificadorFrota(gRow.codigo || gDados.codigo) ||
          ccNorm === normalizarIdentificadorFrota(gRow.nome) ||
          ccNorm === normalizarIdentificadorFrota(gDados.granja)
        ));

      if (matchGer) {
        let horOS = Math.max(
          parseOdometroNumero(osDados.horimetro) || 0,
          parseOdometroNumero(osDados.kmFinal) || 0
        );
        if (Array.isArray(osDados.veiculos)) {
          for (const v of osDados.veiculos) {
            const hV = Math.max(parseOdometroNumero(v?.kmFinal) || 0, parseOdometroNumero(v?.kmInicial) || 0);
            if (hV > horOS) horOS = hV;
          }
        }
        if (horOS > maiorGerador) maiorGerador = horOS;
      }
    }
  }

  return { maiorVeiculo, maiorGerador, vRow, gRow };
}

// Recalcula e persiste o kmAtual (frota_veiculos) ou horimetroAtual (frota_geradores)
async function recalcularEPersistirOdometroEquipamento(tx, identificador) {
  if (!identificador) return;
  const { maiorVeiculo, maiorGerador, vRow, gRow } = await calcularMaiorOdometroEquipamento(tx, identificador, null);

  if (vRow) {
    let vDados = {};
    try { vDados = JSON.parse(vRow.dados_json || '{}'); } catch { vDados = {}; }
    const statusVeic = String(vRow.status || vDados.status || 'Ativo').trim().toUpperCase();
    if (statusVeic === 'ATIVO' && maiorVeiculo > 0) {
      vDados.kmAtual = maiorVeiculo;
      await tx.run(`UPDATE frota_veiculos SET dados_json = ? WHERE id = ?`, [JSON.stringify(vDados), vRow.id]);
    }
  }

  if (gRow) {
    let gDados = {};
    try { gDados = JSON.parse(gRow.dados_json || '{}'); } catch { gDados = {}; }
    const statusGer = String(gRow.status || gDados.status || 'Ativo').trim().toUpperCase();
    if (statusGer === 'ATIVO' && maiorGerador > 0) {
      gDados.horimetroAtual = maiorGerador;
      await tx.run(`UPDATE frota_geradores SET dados_json = ? WHERE id = ?`, [JSON.stringify(gDados), gRow.id]);
    }
  }
}

// Primeiro lote com saldo no tanque/produto (congela o vínculo da saída ao lote)
async function primeiroLoteComSaldo(tx, tanque, produto) {
  if (!tanque || !produto) return null;
  const lotes = await listarLotesDisponiveis(tx, tanque, produto);
  const lote = lotes.find(l => l.saldoRestante > 0);
  return lote ? lote.id : null;
}

// Busca gerador por nome, código GGE normalizado ou granja (suporta GGE-001 vs GGE001)
async function buscarGeradorPorReferencia(conn, ref) {
  if (!ref) return null;
  const refTrim = String(ref).trim();
  const refNorm = normalizarIdentificadorFrota(refTrim);
  const codGGE = normalizarCodigoGGE(refTrim);
  let gRow = await conn.get(
    `SELECT * FROM frota_geradores
     WHERE UPPER(nome) = UPPER(?)
        OR UPPER(codigo) = UPPER(?)
        OR (? IS NOT NULL AND UPPER(codigo) = UPPER(?))
        OR UPPER(JSON_UNQUOTE(JSON_EXTRACT(dados_json, '$.granja'))) = UPPER(?)`,
    [refTrim, refTrim, codGGE, codGGE, refTrim]
  );
  if (!gRow && refNorm) {
    const todos = await conn.all(`SELECT * FROM frota_geradores`);
    gRow = (todos || []).find(g => {
      let d = {};
      try { d = JSON.parse(g.dados_json || '{}'); } catch { d = {}; }
      const gCodGGE = normalizarCodigoGGE(g.codigo || d.codigo);
      if (codGGE && gCodGGE && codGGE === gCodGGE) return true;
      return (
        normalizarIdentificadorFrota(g.codigo || d.codigo) === refNorm ||
        normalizarIdentificadorFrota(g.nome) === refNorm ||
        normalizarIdentificadorFrota(d.granja) === refNorm
      );
    }) || null;
  }
  return gRow || null;
}

// Busca a saída por id ou, como fallback, por numeroRequisicao (guardado em dados_json)
async function buscarSaida(tx, id) {
  let row = await tx.get(`SELECT * FROM saidas_combustivel WHERE id = ? FOR UPDATE`, [id]);
  if (!row) {
    const rows = await tx.all(`SELECT * FROM saidas_combustivel`);
    row = rows.find(r => {
      try {
        const d = JSON.parse(r.dados_json || '{}');
        return String(d.numeroRequisicao).trim() === String(id).trim() || String(r.id).trim() === String(id).trim();
      } catch { return false; }
    });
  }
  return row || null;
}

// Valida se o numeroRequisicao já está em uso por outra requisição não cancelada
async function validarUnicidadeNumeroRequisicao(conn, numeroRequisicao, excluirId = null) {
  const numLimpo = String(numeroRequisicao || '').trim();
  if (!numLimpo) {
    throw new ErroNegocio(400, 'O número da requisição é obrigatório.');
  }

  const matches = await conn.all(
    `SELECT id, dados_json FROM saidas_combustivel
     WHERE JSON_VALID(dados_json)
       AND TRIM(JSON_UNQUOTE(JSON_EXTRACT(dados_json, '$.numeroRequisicao'))) = ?`,
    [numLimpo]
  );

  for (const r of (matches || [])) {
    if (excluirId && String(r.id) === String(excluirId)) continue;
    let d = {};
    try { d = JSON.parse(r.dados_json || '{}'); } catch { d = {}; }
    const st = String(d.status || '').trim().toUpperCase();
    if (st === 'CANCELADA' || st === 'CANCELADO') continue;
    throw new ErroNegocio(400, `Já existe outra requisição ativa com o número #${numLimpo}. Escolha um número diferente.`);
  }

  return numLimpo;
}

// Extrai data (YYYY-MM-DD), hora (HH:mm) e ISO completo a partir dos campos de abastecimento
function extrairDataHoraPartes(dados = {}, dataHoraSql = null) {
  const rawData = String(dados.data_abastecimento || '').trim();
  const rawHora = String(dados.hora_abastecimento || '').trim();
  const rawFull = String(dados.data_hora || dados.data_hora_abastecimento || dataHoraSql || '').trim();

  let dataPart = rawData ? rawData.split('T')[0].split(' ')[0] : '';
  let horaPart = rawHora ? rawHora.substring(0, 5) : '';

  if ((!dataPart || !horaPart) && rawFull) {
    const [dP, tP] = rawFull.includes('T') ? rawFull.split('T') : rawFull.split(' ');
    if (!dataPart && dP) dataPart = dP.trim();
    if (!horaPart && tP) horaPart = tP.trim().substring(0, 5);
  }

  const iso = dataPart
    ? `${dataPart}T${horaPart || '12:00'}:00`
    : (rawFull || '');

  return { dataPart, horaPart, iso };
}

// ============================================================
// ROTAS
// ============================================================

// Listar lotes disponíveis para uma requisição (FIFO Híbrido - usa o saldo persistido)
router.get('/lotes-disponiveis', async (req, res) => {
  try {
    const { estoque, produto } = req.query;
    if (!estoque || !produto) return res.status(400).json({ message: 'estoque e produto são obrigatórios' });

    const db = await getDb();
    const lotes = await listarLotesDisponiveis(db, estoque, produto);
    res.json(lotes);
  } catch (error) {
    res.status(500).json({ message: 'Erro ao buscar lotes disponíveis', error: error.message });
  }
});


// Listar todas as requisições de combustível (saidas_combustivel)
router.get('/', async (req, res) => {
  try {
    const db = await getDb();
    const rows = await db.all(`SELECT * FROM saidas_combustivel ORDER BY id DESC`);
    res.json(rows.map(dbRowToAbastecimento));
  } catch (error) {
    res.status(500).json({ message: 'Erro ao ler dados de combustível', error: error.message });
  }
});

// Buscar uma única requisição/abastecimento por ID ou numeroRequisicao (sincronização leve em segundo plano)
router.get('/item/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const db = await getDb();
    let row = await db.get(`SELECT * FROM saidas_combustivel WHERE id = ?`, [id]);
    if (!row) {
      const rows = await db.all(`SELECT * FROM saidas_combustivel ORDER BY id DESC`);
      row = rows.find(r => {
        try {
          const d = JSON.parse(r.dados_json || '{}');
          return String(d.numeroRequisicao).trim() === String(id).trim() || String(r.id).trim() === String(id).trim();
        } catch { return false; }
      }) || null;
    }
    if (!row) return res.status(404).json({ message: 'Requisição não encontrada' });
    res.json(dbRowToAbastecimento(row));
  } catch (error) {
    res.status(500).json({ message: 'Erro ao buscar requisição de combustível', error: error.message });
  }
});

// Listar todas as entradas de combustível
router.get('/entradas', async (req, res) => {
  try {
    const db = await getDb();
    const rows = await db.all(`SELECT * FROM entradas_combustivel`);
    res.json(rows.map(dbRowToEntrada));
  } catch (error) {
    res.status(500).json({ message: 'Erro ao ler dados de entradas', error: error.message });
  }
});

// Extrato de consumo de cada lote (mapa loteId -> movimentações), com rateio de requisições entre lotes
router.get('/extratos-lotes', async (req, res) => {
  try {
    const db = await getDb();
    const extratos = await obterExtratosLotes(db);
    res.json(extratos);
  } catch (error) {
    res.status(500).json({ message: 'Erro ao montar extratos dos lotes', error: error.message });
  }
});

// Criar nova Entrada de Combustível
router.post('/entradas', async (req, res) => {
  try {
    const db = await getDb();
    const id = Date.now().toString();
    const corpo = removerCamposTransitorios({ ...req.body });
    if (corpo.estoque) corpo.estoque = normalizarTanque(corpo.estoque);

    const produtoFinal = normalizarProduto(corpo.produto || corpo.tipo_combustivel || 'DIESEL');
    corpo.produto = produtoFinal;
    corpo.tipo_combustivel = produtoFinal;

    const notaFiscalRaw = corpo.notaFiscal !== undefined ? corpo.notaFiscal : corpo.nota_fiscal;
    const notaFiscalFinal = notaFiscalRaw ? String(notaFiscalRaw).trim() : null;
    corpo.notaFiscal = notaFiscalFinal;

    const chaveNfeDigitos = String(corpo.chaveNfe || corpo.chave_nfe || '').replace(/\D/g, '');
    const chaveNfeFinal = chaveNfeDigitos.length === 44 ? chaveNfeDigitos : null;
    if (chaveNfeFinal) corpo.chaveNfe = chaveNfeFinal;

    // Tanto Diesel quanto Arla Redux passam a nascer como AGUARDANDO COMBUSTIVEL até conferência do Almoxarifado
    const situacao = (corpo.forcarEntradaDireta === true && corpo.situacao)
      ? corpo.situacao
      : SITUACAO_AGUARDANDO;
    corpo.situacao = situacao;
    corpo.situacaoAuto = situacao;

    const qtdPedido = parseMonetaryValue(corpo.quantidadeNf ?? corpo.quantidade);
    if (qtdPedido > 0) {
      corpo.quantidadeNf = qtdPedido;
      corpo.quantidade = qtdPedido;
    }
    const qtdLitrosParaEstoque = situacao === SITUACAO_AGUARDANDO ? 0 : qtdPedido;
    const dadosJson = JSON.stringify(corpo);

    await executarOperacaoCombustivel(db, async (tx) => {
      await tx.run(
        `INSERT INTO entradas_combustivel (
           id, requisicao_id, pedido_omie_id, chave_nfe,
           fornecedor, tipo_combustivel, quantidade_litros, valor_total,
           data_entrada, nota_fiscal, valor_unitario, estoque_destino,
           situacao, observacao, dados_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          corpo.requisicao_id ? String(corpo.requisicao_id) : null,
          corpo.pedido_omie_id ? String(corpo.pedido_omie_id) : null,
          chaveNfeFinal,
          corpo.fornecedor || null,
          produtoFinal,
          qtdLitrosParaEstoque,
          parseMonetaryValue(corpo.valorTotal),
          isoToSql(corpo.data || new Date().toISOString()),
          notaFiscalFinal,
          parseMonetaryValue(corpo.valorUn),
          corpo.estoque || null,
          situacao,
          corpo.observacao || null,
          dadosJson
        ]
      );
    });

    notificarAtualizacaoCombustivel(req, 'entrada');

    const criada = await db.get(`SELECT * FROM entradas_combustivel WHERE id = ?`, [id]);
    res.status(201).json({ message: 'Entrada cadastrada com sucesso', entrada: dbRowToEntrada(criada) });
  } catch (error) {
    responderErro(res, error, 'Erro ao salvar entrada');
  }
});

// Atualizar Entrada de Estoque
router.put('/entradas/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const db = await getDb();

    const { resultado: syncReqInfo } = await executarOperacaoCombustivel(db, async (tx) => {
      const row = await tx.get(`SELECT * FROM entradas_combustivel WHERE id = ? FOR UPDATE`, [id]);
      if (!row) throw new ErroNegocio(404, 'Entrada não encontrada');

      let dados = {};
      try { dados = JSON.parse(row.dados_json || '{}'); } catch { /* erro ignorado */ }
      const dataPedidoOriginal = dados.data || dataEmTexto(row.data_entrada);

      dados = { ...dados, ...removerCamposTransitorios({ ...req.body }) };
      if (dados.estoque) dados.estoque = normalizarTanque(dados.estoque);

      const produtoFinal = normalizarProduto(dados.produto || dados.tipo_combustivel || row.tipo_combustivel || 'DIESEL');
      dados.produto = produtoFinal;
      dados.tipo_combustivel = produtoFinal;

      const situacaoFinal = dados.situacao || row.situacao;
      const estavaAguardando = String(row.situacao || '').trim().toUpperCase() === SITUACAO_AGUARDANDO;
      const situacaoFinalUpper = String(situacaoFinal || '').trim().toUpperCase();
      const estaConfirmando =
        (estavaAguardando && situacaoFinalUpper !== SITUACAO_AGUARDANDO) ||
        (req.body.confirmarRecebimento === true && situacaoFinalUpper !== SITUACAO_AGUARDANDO);

      const notaFiscalFinal = dados.notaFiscal !== undefined
        ? String(dados.notaFiscal || '').trim()
        : (dados.nota_fiscal !== undefined ? String(dados.nota_fiscal || '').trim() : String(row.nota_fiscal || '').trim());

      const chaveNfeRaw = dados.chaveNfe !== undefined
        ? String(dados.chaveNfe || '')
        : (dados.chave_nfe !== undefined ? String(dados.chave_nfe || '') : String(row.chave_nfe || ''));
      const chaveNfeDigitos = chaveNfeRaw.replace(/\D/g, '');
      if (chaveNfeDigitos.length > 0 && chaveNfeDigitos.length !== 44) {
        throw new ErroNegocio(400, `A Chave de Acesso da NF-e deve conter exatamente 44 dígitos (recebidos ${chaveNfeDigitos.length}).`);
      }
      const chaveNfeFinal = chaveNfeDigitos.length === 44 ? chaveNfeDigitos : (row.chave_nfe || null);

      if (estaConfirmando) {
        if (!notaFiscalFinal) {
          throw new ErroNegocio(400, 'O número da Nota Fiscal é obrigatório para confirmar o recebimento do combustível.');
        }
        dados.notaFiscal = notaFiscalFinal;
        dados.nota_fiscal = notaFiscalFinal;
        if (chaveNfeFinal) dados.chaveNfe = chaveNfeFinal;

        // Recebimento físico: a data contábil do lote passa a ser a data real de chegada do caminhão
        // (o lote só pode abastecer a partir de então). A data do pedido fica preservada.
        if (dados.conferencia?.dataChegada) {
          dados.dataPedido = dados.dataPedido || dataPedidoOriginal;
          dados.data = dados.conferencia.dataChegada;
        }
      }

      let qtdConfirmada = parseMonetaryValue(dados.quantidade ?? row.quantidade_litros);
      if (estaConfirmando && produtoFinal !== 'DIESEL') {
        if (!(qtdConfirmada > 0)) {
          qtdConfirmada = parseMonetaryValue(dados.quantidadeNf);
        }
        if (!(qtdConfirmada > 0)) {
          throw new ErroNegocio(400, 'Informe a quantidade em litros confirmada para concluir o recebimento.');
        }
        dados.quantidade = qtdConfirmada;
      }

      const qtdLitrosParaEstoque = situacaoFinalUpper === SITUACAO_AGUARDANDO
        ? 0
        : (qtdConfirmada || row.quantidade_litros);

      await tx.run(
        `UPDATE entradas_combustivel SET 
          fornecedor = ?, tipo_combustivel = ?, quantidade_litros = ?, valor_total = ?, data_entrada = ?,
          nota_fiscal = ?, chave_nfe = ?, valor_unitario = ?, estoque_destino = ?, situacao = ?, observacao = ?, dados_json = ?
         WHERE id = ?`,
        [
          dados.fornecedor || row.fornecedor,
          produtoFinal,
          qtdLitrosParaEstoque,
          dados.valorTotal || dados.valor_total || row.valor_total,
          isoToSql(dados.data || row.data_entrada),
          notaFiscalFinal || null,
          chaveNfeFinal || null,
          dados.valorUn || row.valor_unitario,
          dados.estoque || row.estoque_destino,
          situacaoFinal,
          dados.observacao || row.observacao,
          JSON.stringify(dados),
          id
        ]
      );

      if (estaConfirmando && (row.requisicao_id || dados.requisicao_id)) {
        const rowAtualizadaTx = {
          ...row,
          tipo_combustivel: produtoFinal,
          quantidade_litros: qtdLitrosParaEstoque,
          nota_fiscal: notaFiscalFinal || null,
          chave_nfe: chaveNfeFinal || null,
          estoque_destino: dados.estoque || row.estoque_destino,
          situacao: situacaoFinal
        };
        return sincronizarRecebimentoCombustivelNaRequisicao(tx, rowAtualizadaTx, dados);
      }

      return { requisicaoAtualizada: false };
    });

    notificarAtualizacaoCombustivel(req, 'entrada_atualizada');
    if (syncReqInfo?.requisicaoAtualizada) {
      try {
        const io = req.app?.get('io');
        if (io) {
          io.emit('requisicoes_atualizadas');
          io.emit('produtos_atualizados');
          io.emit('recebimento_fiscal_atualizado');
        }
      } catch (errIo) {
        console.warn('Erro ao emitir eventos de sincronização da requisição de combustível:', errIo.message);
      }
    }

    const atualizada = await db.get(`SELECT * FROM entradas_combustivel WHERE id = ?`, [id]);
    res.json({ message: 'Entrada atualizada', entrada: dbRowToEntrada(atualizada), requisicaoAtualizada: Boolean(syncReqInfo?.requisicaoAtualizada) });
  } catch (error) {
    responderErro(res, error, 'Erro ao atualizar entrada');
  }
});

// Transferência de Combustível (Origem -> Destino) - atômica: saída e entrada ou nada
router.post('/transferencia', async (req, res) => {
  try {
    const { data, produto, observacao, lote_origem_id, valorUn = 0 } = req.body;
    const origem = normalizarTanque(req.body.origem);
    const destino = normalizarTanque(req.body.destino);
    const quantidade = parseMonetaryValue(req.body.quantidade);

    if (!origem || !destino) return res.status(400).json({ message: 'Origem e destino são obrigatórios' });
    if (origem === destino) return res.status(400).json({ message: 'A origem e o destino não podem ser os mesmos' });
    if (!(quantidade > 0)) return res.status(400).json({ message: 'Quantidade inválida' });
    if (!produto) return res.status(400).json({ message: 'Produto é obrigatório' });

    const timestamp = Date.now();
    const idSaida = `${timestamp}_S`;
    const idEntrada = `${timestamp}_E`;
    const valorUnNum = parseMonetaryValue(valorUn);
    const valorTransferencia = (quantidade * valorUnNum).toFixed(2);
    const db = await getDb();

    const { resultado, deficits } = await executarOperacaoCombustivel(db, async (tx) => {
      // Congela o lote de origem (o escolhido pelo operador ou o primeiro com saldo)
      const loteFinal = lote_origem_id || await primeiroLoteComSaldo(tx, origem, produto);

      // 1. Saída na origem
      const objSaida = {
        numeroRequisicao: `TRANSF-${timestamp}`,
        data: data,
        fornecedor: origem,
        combustivel: produto,
        qtde: quantidade,
        veiculo: destino,
        status: 'CONCLUÍDO',
        observacao: observacao || `Transferência para ${destino}`,
        valorUnitario: valorUnNum.toFixed(2),
        valorTotal: valorTransferencia,
        lote_origem_id: loteFinal || null
      };

      await tx.run(
        `INSERT INTO saidas_combustivel (id, placa, tipo_combustivel, litros, valor_total, tanque_origem, data_hora, lote_origem_id, dados_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [idSaida, destino, produto, quantidade, valorTransferencia, origem, data, loteFinal || null, JSON.stringify(objSaida)]
      );

      // 2. Entrada no destino
      const objEntrada = {
        data: data,
        fornecedor: origem,
        produto: produto,
        quantidade: quantidade,
        valorUn: valorUnNum,
        valorTotal: parseFloat(valorTransferencia),
        notaFiscal: `TRANSF-${timestamp}`,
        estoque: destino,
        situacaoAuto: 'INTEGRO',
        observacao: observacao || `Transferência de ${origem}`
      };

      await tx.run(
        `INSERT INTO entradas_combustivel (id, fornecedor, tipo_combustivel, quantidade_litros, valor_total, data_entrada, nota_fiscal, valor_unitario, estoque_destino, situacao, observacao, dados_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          idEntrada,
          origem,
          produto,
          quantidade,
          objEntrada.valorTotal,
          isoToSql(data),
          objEntrada.notaFiscal,
          objEntrada.valorUn,
          objEntrada.estoque,
          objEntrada.situacaoAuto,
          objEntrada.observacao,
          JSON.stringify(objEntrada)
        ]
      );

      return { objSaida, objEntrada };
    });

    notificarAtualizacaoCombustivel(req, 'transferencia');

    const alertaSaldo = deficits.find(d => d.saida === idSaida) || null;
    res.status(201).json({
      message: 'Transferência realizada',
      saida: { id: idSaida, ...resultado.objSaida },
      entrada: { id: idEntrada, ...resultado.objEntrada },
      alertaSaldo
    });
  } catch (error) {
    responderErro(res, error, 'Erro ao registrar transferência');
  }
});

// Registrar Descarte de Borra / Limpeza / Aferição (amarrado ao lote selecionado)
router.post('/descarte', async (req, res) => {
  try {
    const { data, produto, observacao, tipoAjuste, lote_origem_id } = req.body;
    const origem = normalizarTanque(req.body.origem);
    const quantidade = parseMonetaryValue(req.body.quantidade);

    if (!origem) return res.status(400).json({ message: 'Origem é obrigatória' });
    if (!produto) return res.status(400).json({ message: 'Produto é obrigatório' });
    if (!(quantidade > 0)) return res.status(400).json({ message: 'Quantidade inválida' });

    const db = await getDb();
    const id = `${Date.now()}_D`;

    const { resultado, deficits } = await executarOperacaoCombustivel(db, async (tx) => {
      const loteFinal = lote_origem_id || await primeiroLoteComSaldo(tx, origem, produto);

      const objSaida = {
        numeroRequisicao: `DESCARTE-${Date.now()}`,
        data: data,
        fornecedor: origem,
        combustivel: produto,
        qtde: quantidade,
        veiculo: 'DESCARTE',
        status: 'CONCLUÍDO',
        observacao: observacao || 'Descarte de Borra / Limpeza',
        tipoAjuste: tipoAjuste || null,
        lote_origem_id: loteFinal || null
      };

      await tx.run(
        `INSERT INTO saidas_combustivel (id, placa, tipo_combustivel, litros, valor_total, tanque_origem, data_hora, lote_origem_id, dados_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          'DESCARTE',
          produto,
          quantidade,
          0,
          origem,
          data,
          loteFinal || null,
          JSON.stringify(objSaida)
        ]
      );

      return objSaida;
    });

    notificarAtualizacaoCombustivel(req, 'descarte');

    const alertaSaldo = deficits.find(d => d.saida === id) || null;
    res.status(201).json({ message: 'Descarte registrado com sucesso', saida: { id, ...resultado }, alertaSaldo });
  } catch (error) {
    responderErro(res, error, 'Erro ao registrar descarte');
  }
});

// Trava em memória para evitar criação duplicada simultânea (duplo clique / retry)
const travaIdempotenciaRequisicao = new Map();
const JANELA_IDEMPOTENCIA_MS = 30000;
let filaCriacaoRequisicao = Promise.resolve();
let ultimoTimestampIdRequisicao = 0;

function comTravaCriacaoRequisicao(fn) {
  const execucao = filaCriacaoRequisicao.then(() => fn());
  filaCriacaoRequisicao = execucao.catch(() => {});
  return execucao;
}

function extrairTimestampSeguroRegistro(row, dados) {
  const idStr = String(row?.id || '').split('_')[0];
  if (/^\d{13}$/.test(idStr)) {
    return Number(idStr);
  }
  const rawDt = dados?.data_criacao || row?.data_hora || dados?.data || '';
  if (rawDt) {
    const t = new Date(String(rawDt).replace(' ', 'T')).getTime();
    if (Number.isFinite(t) && t > 0) return t;
  }
  return 0;
}

function isErroChaveDuplicada(error) {
  if (!error) return false;
  return (
    error.code === 'ER_DUP_ENTRY' ||
    error.errno === 1062 ||
    String(error.message || '').includes('Duplicate entry') ||
    String(error.message || '').includes('UNIQUE constraint failed')
  );
}

// Criar nova Requisição de combustível (Abastecimento Pendente)
router.post('/requisicao', async (req, res) => {
  const agoraMs = Date.now();
  const requestIdInformado = String(req.body?.request_id || req.body?.requestId || '').trim() || null;
  let numReqInformado = String(req.body?.numeroRequisicao || '').trim();
  const veicInformado = String(req.body?.veiculo || '').trim().toUpperCase();
  const motInformado = String(req.body?.motorista || req.body?.requisitante || '').trim().toUpperCase();
  const fornInformado = normalizarTanque(req.body?.fornecedor || '');
  const combInformado = String(req.body?.combustivel || '').trim().toUpperCase();

  // Limpa chaves expiradas do mapa
  for (const [k, info] of travaIdempotenciaRequisicao.entries()) {
    if (agoraMs - info.timestamp > JANELA_IDEMPOTENCIA_MS) {
      travaIdempotenciaRequisicao.delete(k);
    }
  }

  const chaveCombo = `${numReqInformado}|${veicInformado}|${motInformado}|${fornInformado}|${combInformado}`;
  const travaReqId = requestIdInformado ? travaIdempotenciaRequisicao.get(`REQID:${requestIdInformado}`) : null;
  const travaCombo = travaIdempotenciaRequisicao.get(`COMBO:${chaveCombo}`);
  const travaExistente = travaReqId || travaCombo;

  if (travaExistente && (agoraMs - travaExistente.timestamp <= JANELA_IDEMPOTENCIA_MS)) {
    if (travaExistente.requisicao) {
      return res.status(200).json({
        message: 'Requisição já registrada (duplicidade evitada)',
        requisicao: travaExistente.requisicao,
        duplicadaIgnorada: true
      });
    }
    return res.status(409).json({ message: 'Uma requisição idêntica já está sendo processada. Aguarde um instante.' });
  }

  const marcadorProcessando = { timestamp: agoraMs, requisicao: null };
  if (requestIdInformado) travaIdempotenciaRequisicao.set(`REQID:${requestIdInformado}`, marcadorProcessando);
  travaIdempotenciaRequisicao.set(`COMBO:${chaveCombo}`, marcadorProcessando);

  try {
    const outcome = await comTravaCriacaoRequisicao(async () => {
      const db = await getDb();

      // 1. Verificação direta e indexada por request_id (imune a ORDER BY / LIMIT em VARCHAR)
      if (requestIdInformado) {
        const porRequestId = await db.get(
          `SELECT * FROM saidas_combustivel WHERE request_id = ? LIMIT 1`,
          [requestIdInformado]
        );
        if (porRequestId) {
          return {
            status: 200,
            body: {
              message: 'Requisição já registrada (duplicidade evitada)',
              requisicao: dbRowToAbastecimento(porRequestId),
              duplicadaIgnorada: true
            }
          };
        }
      }

      // 2. Verificação direta de numeroRequisicao ativo no banco (sem LIMIT 30 cego em VARCHAR)
      if (numReqInformado) {
        const comMesmoNumero = await db.all(
          `SELECT * FROM saidas_combustivel
           WHERE JSON_VALID(dados_json)
             AND JSON_UNQUOTE(JSON_EXTRACT(dados_json, '$.numeroRequisicao')) = ?
           ORDER BY data_hora DESC`,
          [numReqInformado]
        );

        let existeMesmoNumeroOutroAlvo = false;
        for (const r of (comMesmoNumero || [])) {
          let d = {};
          try { d = JSON.parse(r.dados_json || '{}'); } catch { d = {}; }
          const st = String(d.status || '').trim().toUpperCase();
          if (st === 'CANCELADA' || st === 'CANCELADO') continue;

          const mesmoAlvo =
            String(d.veiculo || r.placa || '').trim().toUpperCase() === veicInformado &&
            String(d.motorista || d.requisitante || r.motorista || '').trim().toUpperCase() === motInformado &&
            normalizarTanque(d.fornecedor || r.tanque_origem || '') === fornInformado;

          if (mesmoAlvo) {
            return {
              status: 200,
              body: {
                message: 'Requisição já registrada (duplicidade evitada)',
                requisicao: dbRowToAbastecimento(r),
                duplicadaIgnorada: true
              }
            };
          }

          existeMesmoNumeroOutroAlvo = true;
        }

        // Dois usuários concorrentes pegaram o mesmo sequencial no front para veículos/motoristas distintos:
        // avança automaticamente para o próximo número livre no servidor para evitar conflito silencioso.
        if (existeMesmoNumeroOutroAlvo) {
          const todasNumRows = await db.all(
            `SELECT JSON_UNQUOTE(JSON_EXTRACT(dados_json, '$.numeroRequisicao')) AS num_req
             FROM saidas_combustivel
             WHERE JSON_VALID(dados_json)`
          );
          let maiorNum = 0;
          for (const nr of (todasNumRows || [])) {
            const parsed = parseInt(String(nr?.num_req || '').trim(), 10);
            if (!Number.isNaN(parsed) && parsed > maiorNum) maiorNum = parsed;
          }
          numReqInformado = String(maiorNum + 1);
        }
      }

      // 3. Fallback contra duplo clique/retry sem request_id ou com número reavançado dentro de JANELA_IDEMPOTENCIA_MS (30s):
      // Consulta filtrando diretamente por placa e motorista ordenados por data_hora DESC (sem depender de id VARCHAR).
      if (veicInformado || motInformado) {
        const recentesAlvo = await db.all(
          `SELECT * FROM saidas_combustivel
           WHERE (? = '' OR UPPER(COALESCE(placa, '')) = ?)
             AND (? = '' OR UPPER(COALESCE(motorista, '')) = ?)
           ORDER BY data_hora DESC
           LIMIT 25`,
          [veicInformado, veicInformado, motInformado, motInformado]
        );
        for (const r of (recentesAlvo || [])) {
          let d = {};
          try { d = JSON.parse(r.dados_json || '{}'); } catch { d = {}; }
          const st = String(d.status || '').trim().toUpperCase();
          if (st === 'CANCELADA' || st === 'CANCELADO') continue;
          if (normalizarTanque(d.fornecedor || r.tanque_origem || '') !== fornInformado) continue;
          if (combInformado && String(d.combustivel || r.tipo_combustivel || '').trim().toUpperCase() !== combInformado) continue;

          const tsRegistro = extrairTimestampSeguroRegistro(r, d);
          if (tsRegistro > 0 && Math.abs(Date.now() - tsRegistro) <= JANELA_IDEMPOTENCIA_MS) {
            return {
              status: 200,
              body: {
                message: 'Requisição já registrada (duplicidade evitada)',
                requisicao: dbRowToAbastecimento(r),
                duplicadaIgnorada: true
              }
            };
          }
        }
      }

      const agoraInsert = Date.now();
      ultimoTimestampIdRequisicao = Math.max(agoraInsert, ultimoTimestampIdRequisicao + 1);
      const id = String(ultimoTimestampIdRequisicao);

      const reqObj = { status: 'EM ANDAMENTO', ...req.body };
      if (numReqInformado) reqObj.numeroRequisicao = numReqInformado;
      if (requestIdInformado) reqObj.request_id = requestIdInformado;
      if (reqObj.fornecedor) reqObj.fornecedor = normalizarTanque(reqObj.fornecedor);
      const novoKm = parseOdometroNumero(reqObj.km);
      reqObj.km = novoKm;
      const isDestinoExternoReq = reqObj.categoriaDestino === 'OUTROS' || reqObj.isFrotaPropria === false;

      // === Trava Anti-Retrocesso e Salto Absurdo de KM (Requisição) - apenas para equipamentos Ativos da frota ===
      if (!isDestinoExternoReq && novoKm && novoKm > 0 && reqObj.veiculo) {
        const placaRef = reqObj.veiculo.trim().toUpperCase();
        const vRow = await buscarVeiculoPorPlacaNormalizada(db, placaRef);
        if (vRow) {
          let vDados = {};
          try { vDados = JSON.parse(vRow.dados_json || '{}'); } catch { /* erro ignorado */ }
          const statusVeic = String(vRow.status || vDados.status || 'Ativo').trim().toUpperCase();
          if (statusVeic === 'ATIVO') {
            const kmAtualBd = parseOdometroNumero(vDados.kmAtual) || 0;
            const isMaqFrota = vDados.tipoEquipamento === 'MAQUINA' || String(vDados.tipoMedicao || '').toUpperCase().includes('HORA') || normalizarIdentificadorFrota(vRow.placa).startsWith('TRA');

            const checkSalto = validarSaltoAbsurdoOdometro(novoKm, kmAtualBd, isMaqFrota);
            if (checkSalto.bloqueado && !reqObj.confirmarSalto) {
              return { status: 400, body: { message: checkSalto.mensagem, alertaSalto: true }, liberarTrava: true };
            }

            if (kmAtualBd > 0 && novoKm < kmAtualBd) {
              console.log(`[COMBUSTIVEL] Lançamento retroativo de KM na requisição para ${placaRef} (Informado: ${novoKm}, Atual Frota: ${kmAtualBd}). KM da frota preservado.`);
            }
          }
        } else {
          const gRow = await buscarGeradorPorReferencia(db, placaRef);
          if (gRow) {
            let gDados = {};
            try { gDados = JSON.parse(gRow.dados_json || '{}'); } catch { /* erro ignorado */ }
            const statusGer = String(gRow.status || gDados.status || 'Ativo').trim().toUpperCase();
            if (statusGer === 'ATIVO') {
              const hAtualBd = parseOdometroNumero(gDados.horimetroAtual) || 0;

              const checkSalto = validarSaltoAbsurdoOdometro(novoKm, hAtualBd, true);
              if (checkSalto.bloqueado && !reqObj.confirmarSalto) {
                return { status: 400, body: { message: checkSalto.mensagem, alertaSalto: true }, liberarTrava: true };
              }

              if (hAtualBd > 0 && novoKm < hAtualBd) {
                console.log(`[COMBUSTIVEL] Lançamento retroativo de Horímetro na requisição para ${placaRef} (Informado: ${novoKm}, Atual Gerador: ${hAtualBd}). Horímetro preservado.`);
              }
            }
          }
        }
      }

      const dadosJson = JSON.stringify(reqObj);

      try {
        await db.run(
          `INSERT INTO saidas_combustivel (id, placa, motorista, tipo_combustivel, litros, valor_litro, valor_total, km_abastecimento, tanque_origem, data_hora, lote_origem_id, request_id, dados_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            reqObj.veiculo || null,
            reqObj.motorista || reqObj.requisitante || null,
            reqObj.combustivel || null,
            parseMonetaryValue(reqObj.qtde),
            parseMonetaryValue(reqObj.valorUnitario || reqObj.valor_litro),
            parseMonetaryValue(reqObj.valorTotal),
            novoKm,
            reqObj.fornecedor || null,
            reqObj.data || null,
            reqObj.lote_origem_id || null,
            requestIdInformado,
            dadosJson
          ]
        );
      } catch (insertErr) {
        if (requestIdInformado && isErroChaveDuplicada(insertErr)) {
          const jaGravado = await db.get(
            `SELECT * FROM saidas_combustivel WHERE request_id = ? LIMIT 1`,
            [requestIdInformado]
          );
          if (jaGravado) {
            return {
              status: 200,
              body: {
                message: 'Requisição já registrada (duplicidade evitada)',
                requisicao: dbRowToAbastecimento(jaGravado),
                duplicadaIgnorada: true
              }
            };
          }
        }
        throw insertErr;
      }

      // === Automação Frota (KM) ao abrir requisição se informado e equipamento estiver Ativo ===
      if (!isDestinoExternoReq && novoKm && novoKm > 0 && reqObj.veiculo) {
        const placaRef = reqObj.veiculo.trim().toUpperCase();
        const vRow = await buscarVeiculoPorPlacaNormalizada(db, placaRef);
        if (vRow) {
          let vDados = {};
          try { vDados = JSON.parse(vRow.dados_json || '{}'); } catch { /* erro ignorado */ }
          const statusVeic = String(vRow.status || vDados.status || 'Ativo').trim().toUpperCase();
          if (statusVeic === 'ATIVO' && novoKm > (parseOdometroNumero(vDados.kmAtual) || 0)) {
            vDados.kmAtual = novoKm;
            await db.run(`UPDATE frota_veiculos SET dados_json = ? WHERE id = ?`, [JSON.stringify(vDados), vRow.id]);
          }
        }

        // === Automação Geradores (Horímetro) ===
        const gRow = await buscarGeradorPorReferencia(db, reqObj.veiculo);
        if (gRow) {
          let gDados = {};
          try { gDados = JSON.parse(gRow.dados_json || '{}'); } catch { /* erro ignorado */ }
          const statusGer = String(gRow.status || gDados.status || 'Ativo').trim().toUpperCase();
          if (statusGer === 'ATIVO' && novoKm > (parseOdometroNumero(gDados.horimetroAtual) || 0)) {
            gDados.horimetroAtual = novoKm;
            await db.run(`UPDATE frota_geradores SET dados_json = ? WHERE id = ?`, [JSON.stringify(gDados), gRow.id]);
          }
        }
      }

      const reqCriada = { id, ...reqObj };
      notificarAtualizacaoCombustivel(req, 'nova_requisicao', {
        id,
        numeroRequisicao: reqObj.numeroRequisicao,
        veiculo: reqObj.veiculo,
        fornecedor: reqObj.fornecedor
      });

      return {
        status: 201,
        body: { message: 'Requisição cadastrada', requisicao: reqCriada }
      };
    });

    if (outcome.liberarTrava) {
      if (requestIdInformado) travaIdempotenciaRequisicao.delete(`REQID:${requestIdInformado}`);
      travaIdempotenciaRequisicao.delete(`COMBO:${chaveCombo}`);
    } else if (outcome.body?.requisicao) {
      marcadorProcessando.requisicao = outcome.body.requisicao;
    }

    return res.status(outcome.status).json(outcome.body);
  } catch (error) {
    if (requestIdInformado) travaIdempotenciaRequisicao.delete(`REQID:${requestIdInformado}`);
    travaIdempotenciaRequisicao.delete(`COMBO:${chaveCombo}`);
    res.status(500).json({ message: 'Erro ao salvar requisição', error: error.message });
  }
});

// Atualizar Requisição em Aberto (Alterar Número, Motorista, Veículo, Fornecedor, Data/Hora, etc.)
router.put('/requisicao/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const db = await getDb();

    let row = await db.get(`SELECT * FROM saidas_combustivel WHERE id = ?`, [id]);
    if (!row) {
      const rows = await db.all(`SELECT * FROM saidas_combustivel`);
      row = rows.find(r => {
        try {
          const d = JSON.parse(r.dados_json || '{}');
          return String(d.numeroRequisicao).trim() === String(id).trim() || String(r.id).trim() === String(id).trim();
        } catch { return false; }
      });
    }

    if (!row) return res.status(404).json({ message: 'Requisição não encontrada' });

    let dados = {};
    try { dados = JSON.parse(row.dados_json || '{}'); } catch { /* erro ignorado */ }

    const statusAtual = (dados.status || '').toUpperCase().trim();
    if (statusAtual === 'ABASTECIDA' || statusAtual === 'CONCLUÍDO' || statusAtual === 'CONCLUIDO' || statusAtual === 'CANCELADA' || statusAtual === 'CANCELADO') {
      return res.status(400).json({
        message: 'TRAVA DE SEGURANÇA: Esta requisição já foi finalizada ou cancelada e não pode mais ser editada por esta rota.'
      });
    }

    const {
      numeroRequisicao,
      requisitante,
      motorista,
      veiculo,
      placa,
      fornecedor,
      combustivel,
      granja,
      observacao,
      emitente,
      categoriaDestino,
      isFrotaPropria,
      lote_origem_id,
      data,
      hora,
      data_hora,
      atualizado_por
    } = req.body;

    let novoNumeroRequisicao = dados.numeroRequisicao;
    if (numeroRequisicao !== undefined) {
      novoNumeroRequisicao = await validarUnicidadeNumeroRequisicao(db, numeroRequisicao, row.id);
    }

    const novoRequisitante = requisitante !== undefined || motorista !== undefined
      ? String(requisitante ?? motorista ?? '').trim().replace(/\s+/g, ' ').toUpperCase()
      : (dados.requisitante || dados.motorista || row.motorista || '');
    if (!novoRequisitante) {
      return res.status(400).json({ message: 'O nome do motorista/requisitante não pode ficar vazio.' });
    }

    const novoVeiculoRaw = veiculo !== undefined || placa !== undefined
      ? String(veiculo ?? placa ?? '').trim().toUpperCase()
      : String(dados.veiculo || row.placa || '').trim().toUpperCase();
    const novoFornecedor = fornecedor ? normalizarTanque(fornecedor) : dados.fornecedor;
    const novoCombustivel = combustivel ? String(combustivel).trim().toUpperCase() : dados.combustivel;
    const novaGranja = granja !== undefined ? (String(granja || '').trim() || null) : (dados.granja ?? null);
    const novaObservacao = observacao !== undefined ? String(observacao || '').trim() : (dados.observacao || '');
    const novoEmitente = emitente !== undefined ? String(emitente || '').trim() : dados.emitente;
    const novaCategoriaDestino = categoriaDestino !== undefined ? categoriaDestino : dados.categoriaDestino;
    const novoIsFrotaPropria = isFrotaPropria !== undefined
      ? Boolean(isFrotaPropria)
      : (novaCategoriaDestino ? novaCategoriaDestino !== 'OUTROS' : dados.isFrotaPropria);
    const novoLoteOrigem = (novoFornecedor || '').includes('ORIENTE')
      ? null
      : (lote_origem_id !== undefined ? (lote_origem_id || null) : (dados.lote_origem_id || null));

    const novaData = data !== undefined ? String(data || '').trim() : dados.data;
    let novaHora = hora !== undefined ? String(hora || '').trim() : dados.hora;
    if (data !== undefined && hora === undefined && novaData && (novaData.includes('T') || novaData.includes(' '))) {
      const partes = novaData.includes('T') ? novaData.split('T') : novaData.split(' ');
      if (partes[1]) novaHora = partes[1].substring(0, 5);
    }

    let novaDataHoraSql = row.data_hora || null;
    if (data_hora !== undefined && data_hora) {
      novaDataHoraSql = String(data_hora).trim();
    } else if (data !== undefined || hora !== undefined) {
      if (novaData && (novaData.includes('T') || novaData.includes(' '))) {
        novaDataHoraSql = novaData;
      } else if (novaData) {
        novaDataHoraSql = novaHora ? `${novaData}T${novaHora}:00` : novaData;
      }
    }

    dados = {
      ...dados,
      ...req.body,
      numeroRequisicao: novoNumeroRequisicao,
      requisitante: novoRequisitante,
      motorista: novoRequisitante,
      veiculo: novoVeiculoRaw,
      placa: novoVeiculoRaw,
      fornecedor: novoFornecedor,
      tanque_origem: novoFornecedor,
      combustivel: novoCombustivel,
      tipo_combustivel: novoCombustivel,
      granja: novaGranja,
      observacao: novaObservacao,
      emitente: novoEmitente,
      categoriaDestino: novaCategoriaDestino,
      isFrotaPropria: novoIsFrotaPropria,
      lote_origem_id: novoLoteOrigem,
      data: novaData,
      ...(novaHora ? { hora: novaHora } : {}),
      ...(novaDataHoraSql ? { data_hora: novaDataHoraSql } : {}),
      atualizado_por: atualizado_por || dados.atualizado_por || 'Sistema',
      data_atualizacao: new Date().toISOString()
    };

    await db.run(
      `UPDATE saidas_combustivel SET 
         placa = ?, motorista = ?, tipo_combustivel = ?, tanque_origem = ?, data_hora = ?, lote_origem_id = ?, dados_json = ?
       WHERE id = ?`,
      [
        novoVeiculoRaw || null,
        novoRequisitante || null,
        novoCombustivel || null,
        novoFornecedor || null,
        novaDataHoraSql,
        novoLoteOrigem || null,
        JSON.stringify(dados),
        row.id
      ]
    );

    notificarAtualizacaoCombustivel(req, 'requisicao_atualizada', {
      id: row.id,
      numeroRequisicao: dados.numeroRequisicao,
      requisitante: novoRequisitante,
      veiculo: novoVeiculoRaw,
      fornecedor: novoFornecedor
    });

    res.json({
      message: 'Requisição atualizada com sucesso',
      requisicao: { id: row.id, ...dados }
    });
  } catch (error) {
    responderErro(res, error, 'Erro ao atualizar requisição');
  }
});

// Anexar Foto do Comprovante / Visor da Bomba na Requisição
router.patch('/requisicao/:id/foto', async (req, res) => {
  try {
    const { id } = req.params;
    const { foto, fotoNota, fotoVisor, fotoComprovante } = req.body;
    const img = foto || fotoNota || fotoVisor || fotoComprovante;
    if (!img) return res.status(400).json({ message: 'Foto é obrigatória' });

    const db = await getDb();
    let row = await db.get(`SELECT * FROM saidas_combustivel WHERE id = ?`, [id]);
    if (!row) {
      const rows = await db.all(`SELECT * FROM saidas_combustivel`);
      row = rows.find(r => {
        try {
          const d = JSON.parse(r.dados_json || '{}');
          return String(d.numeroRequisicao).trim() === String(id).trim() || String(r.id).trim() === String(id).trim();
        } catch { return false; }
      });
    }

    if (!row) return res.status(404).json({ message: 'Requisição não encontrada' });

    let dados = {};
    try { dados = JSON.parse(row.dados_json || '{}'); } catch { /* erro ignorado */ }

    dados.foto = img;
    dados.fotoNota = img;
    dados.fotoVisor = img;
    dados.fotoComprovante = img;

    await db.run(`UPDATE saidas_combustivel SET dados_json = ? WHERE id = ?`, [JSON.stringify(dados), row.id]);

    notificarAtualizacaoCombustivel(req, 'foto', { id: row.id, numeroRequisicao: dados.numeroRequisicao });

    res.json({ message: 'Foto anexada à requisição com sucesso', foto: img, requisicao: { id: row.id, ...dados } });
  } catch (error) {
    res.status(500).json({ message: 'Erro ao anexar foto', error: error.message });
  }
});

// Registrar Abastecimento (Finaliza Requisição) - atômico, congela o lote de origem e recalcula o saldo
router.put('/abastecimento/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const db = await getDb();

    const { resultado, deficits } = await executarOperacaoCombustivel(db, async (tx) => {
      // Busca pela requisição
      const row = await buscarSaida(tx, id);
      if (!row) throw new ErroNegocio(404, 'Requisição não encontrada');

      let dados = {};
      try { dados = JSON.parse(row.dados_json || '{}'); } catch { /* erro ignorado */ }

      if (dados.status === 'ABASTECIDA') {
        throw new ErroNegocio(400, 'Esta requisição já foi abastecida');
      }

      // Preserva foto prévia caso o payload chegue sem foto ou com campo vazio
      const fotoExistente = dados.foto || dados.fotoNota || dados.fotoVisor || dados.fotoComprovante || null;
      const fotoRecebida = req.body.foto || req.body.fotoNota || req.body.fotoVisor || req.body.fotoComprovante || null;
      const fotoFinal = fotoRecebida || fotoExistente;

      const agora = new Date();
      const ano = agora.getFullYear();
      const mes = String(agora.getMonth() + 1).padStart(2, '0');
      const dia = String(agora.getDate()).padStart(2, '0');
      const dataAtual = `${ano}-${mes}-${dia}`;
      const horaAtual = `${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}`;
      const dataHoraISO = req.body.data_hora || req.body.data_hora_abastecimento || `${dataAtual}T${horaAtual}:00`;

      dados = {
        ...dados,
        ...req.body,
        data_abastecimento: req.body.data_abastecimento || dataAtual,
        hora_abastecimento: req.body.hora_abastecimento || horaAtual,
        data_hora: dataHoraISO,
        data_hora_abastecimento: dataHoraISO,
        status: 'ABASTECIDA'
      };
      if (fotoFinal) {
        dados.foto = fotoFinal;
        dados.fotoNota = fotoFinal;
        dados.fotoVisor = fotoFinal;
        dados.fotoComprovante = fotoFinal;
      }
      const novoKm = parseOdometroNumero(req.body.km || req.body.kmAtual || req.body.km_abastecimento);
      if (novoKm !== null) {
        dados.km = novoKm;
        dados.kmAtual = novoKm;
        dados.km_abastecimento = novoKm;
      }
      if (dados.ultimoKm !== undefined) {
        const uParsed = parseOdometroNumero(dados.ultimoKm);
        dados.ultimoKm = uParsed !== null ? uParsed : null;
      }
      if (dados.media !== undefined) {
        const mNum = parseFloat(dados.media);
        dados.media = (!isNaN(mNum) && isFinite(mNum)) ? mNum : null;
      }

      const isDestinoExternoAbast = dados.categoriaDestino === 'OUTROS' || dados.isFrotaPropria === false;

      // === Trava Anti-Retrocesso e Salto Absurdo de KM (Abastecimento) - apenas equipamentos Ativos da frota ===
      if (!isDestinoExternoAbast && novoKm && novoKm > 0 && dados.veiculo) {
        const placaRef = dados.veiculo.trim().toUpperCase();
        const vRow = await buscarVeiculoPorPlacaNormalizada(tx, placaRef);
        if (vRow) {
          let vDados = {};
          try { vDados = JSON.parse(vRow.dados_json || '{}'); } catch { /* erro ignorado */ }
          const statusVeic = String(vRow.status || vDados.status || 'Ativo').trim().toUpperCase();
          if (statusVeic === 'ATIVO') {
            const kmAtualBd = parseOdometroNumero(vDados.kmAtual) || 0;
            const isMaqFrota = vDados.tipoEquipamento === 'MAQUINA' || String(vDados.tipoMedicao || '').toUpperCase().includes('HORA') || normalizarIdentificadorFrota(vRow.placa).startsWith('TRA');

            const checkSalto = validarSaltoAbsurdoOdometro(novoKm, kmAtualBd, isMaqFrota);
            if (checkSalto.bloqueado && !req.body.confirmarSalto && !dados.confirmarSalto) {
              throw new ErroNegocio(400, checkSalto.mensagem);
            }

            if (kmAtualBd > 0 && novoKm < kmAtualBd) {
              console.log(`[COMBUSTIVEL] Abastecimento retroativo para ${placaRef} (Informado: ${novoKm}, Atual Frota: ${kmAtualBd}). KM da frota preservado.`);
            }
          }
        } else {
          const gRow = await buscarGeradorPorReferencia(tx, placaRef);
          if (gRow) {
            let gDados = {};
            try { gDados = JSON.parse(gRow.dados_json || '{}'); } catch { /* erro ignorado */ }
            const statusGer = String(gRow.status || gDados.status || 'Ativo').trim().toUpperCase();
            if (statusGer === 'ATIVO') {
              const hAtualBd = parseOdometroNumero(gDados.horimetroAtual) || 0;

              const checkSalto = validarSaltoAbsurdoOdometro(novoKm, hAtualBd, true);
              if (checkSalto.bloqueado && !req.body.confirmarSalto && !dados.confirmarSalto) {
                throw new ErroNegocio(400, checkSalto.mensagem);
              }

              if (hAtualBd > 0 && novoKm < hAtualBd) {
                console.log(`[COMBUSTIVEL] Abastecimento retroativo para gerador ${placaRef} (Informado: ${novoKm}, Atual: ${hAtualBd}). Horímetro preservado.`);
              }
            }
          }
        }
      }

      const tanqueFinal = req.body.fornecedor || req.body.tanque_origem || row.tanque_origem || dados.fornecedor || null;
      const produtoFinal = req.body.combustivel || req.body.tipo_combustivel || row.tipo_combustivel || dados.combustivel || null;
      const tanqueNormalizado = normalizarTanque(tanqueFinal);
      const isTanqueInterno = Boolean(tanqueNormalizado && !tanqueNormalizado.includes('ORIENTE'));

      // Congela o vínculo com o lote: abastecimentos futuros/ajustes de notas não reescrevem o histórico.
      // Posto externo (Oriente) não possui lotes próprios.
      if (!dados.lote_origem_id && !row.lote_origem_id) {
        if (isTanqueInterno) {
          dados.lote_origem_id = await primeiroLoteComSaldo(tx, tanqueNormalizado, produtoFinal);
        }
      } else if (!dados.lote_origem_id && row.lote_origem_id) {
        dados.lote_origem_id = row.lote_origem_id;
      }

      const litrosFinal = parseMonetaryValue(req.body.qtde ?? req.body.litros ?? row.litros ?? dados.qtde ?? dados.litros);
      let valorUnitFinal = parseMonetaryValue(req.body.valorUnitario ?? req.body.valor_litro ?? row.valor_litro ?? dados.valorUnitario ?? dados.valor_litro);
      let valorTotalFinal = parseMonetaryValue(req.body.valorTotal ?? req.body.valor_total ?? row.valor_total ?? dados.valorTotal ?? dados.valor_total);

      // Se for tanque interno com lote_origem_id e valorUnitario vier nulo/zerado, calcula a partir do lote
      if (isTanqueInterno && !(valorUnitFinal > 0)) {
        let custoLote = 0;
        const loteIdAlvo = dados.lote_origem_id || row.lote_origem_id || null;
        if (loteIdAlvo) {
          const loteRow = await tx.get(`SELECT valor_unitario, dados_json FROM entradas_combustivel WHERE id = ?`, [String(loteIdAlvo)]);
          if (loteRow) {
            let lDados = {};
            try { lDados = JSON.parse(loteRow.dados_json || '{}'); } catch { lDados = {}; }
            custoLote = parseMonetaryValue(lDados.valorUn ?? loteRow.valor_unitario);
          }
        }
        if (!(custoLote > 0) && tanqueNormalizado && produtoFinal) {
          const lotesDisp = await listarLotesDisponiveis(tx, tanqueNormalizado, produtoFinal);
          const loteComPreco = (lotesDisp || []).find(l => parseMonetaryValue(l.valorUn) > 0);
          if (loteComPreco) {
            custoLote = parseMonetaryValue(loteComPreco.valorUn);
            if (!dados.lote_origem_id && loteComPreco.id) {
              dados.lote_origem_id = loteComPreco.id;
            }
          }
        }
        if (custoLote > 0) {
          valorUnitFinal = custoLote;
        }
      }

      if (litrosFinal > 0 && valorUnitFinal > 0 && !(valorTotalFinal > 0)) {
        valorTotalFinal = Number((litrosFinal * valorUnitFinal).toFixed(2));
      }

      const kmFinalPersistencia = novoKm !== null ? novoKm : parseOdometroNumero(row.km_abastecimento ?? dados.km);
      dados.qtde = litrosFinal;
      dados.litros = litrosFinal;
      dados.valorUnitario = valorUnitFinal > 0 ? valorUnitFinal : null;
      dados.valor_litro = valorUnitFinal > 0 ? valorUnitFinal : null;
      dados.valorTotal = valorTotalFinal > 0 ? valorTotalFinal.toFixed(2) : null;
      dados.valor_total = valorTotalFinal > 0 ? valorTotalFinal.toFixed(2) : null;
      if (kmFinalPersistencia !== null) {
        dados.km = kmFinalPersistencia;
        dados.kmAtual = kmFinalPersistencia;
        dados.km_abastecimento = kmFinalPersistencia;
      }
      if (tanqueFinal) {
        dados.fornecedor = tanqueFinal;
        dados.tanque_origem = tanqueFinal;
      }
      if (produtoFinal) {
        dados.combustivel = produtoFinal;
        dados.tipo_combustivel = produtoFinal;
      }

      await tx.run(
        `UPDATE saidas_combustivel SET 
           placa = ?, motorista = ?, tipo_combustivel = ?, litros = ?, valor_litro = ?, valor_total = ?, km_abastecimento = ?, tanque_origem = ?, data_hora = ?, lote_origem_id = ?, dados_json = ?
         WHERE id = ?`,
        [
          dados.veiculo || row.placa,
          dados.motorista || row.motorista,
          produtoFinal,
          litrosFinal,
          valorUnitFinal,
          valorTotalFinal,
          kmFinalPersistencia,
          tanqueFinal,
          dataHoraISO,
          dados.lote_origem_id || row.lote_origem_id || null,
          JSON.stringify(dados),
          row.id
        ]
      );

      // === Automação Frota (KM) - exclusiva para equipamentos Ativos da frota ===
      if (!isDestinoExternoAbast && novoKm && novoKm > 0 && dados.veiculo) {
        const placaRef = dados.veiculo.trim().toUpperCase();
        const vRow = await buscarVeiculoPorPlacaNormalizada(tx, placaRef);
        if (vRow) {
          let vDados = {};
          try { vDados = JSON.parse(vRow.dados_json || '{}'); } catch { /* erro ignorado */ }
          const statusVeic = String(vRow.status || vDados.status || 'Ativo').trim().toUpperCase();
          if (statusVeic === 'ATIVO' && novoKm > (parseOdometroNumero(vDados.kmAtual) || 0)) {
            vDados.kmAtual = novoKm;
            await tx.run(`UPDATE frota_veiculos SET dados_json = ? WHERE id = ?`, [JSON.stringify(vDados), vRow.id]);
          }
        }
      }

      // === Automação Geradores (Horímetro) ===
      if (!isDestinoExternoAbast && novoKm && novoKm > 0 && dados.veiculo) {
        const gRow = await buscarGeradorPorReferencia(tx, dados.veiculo);
        if (gRow) {
          let gDados = {};
          try { gDados = JSON.parse(gRow.dados_json || '{}'); } catch { /* erro ignorado */ }
          const statusGer = String(gRow.status || gDados.status || 'Ativo').trim().toUpperCase();
          if (statusGer === 'ATIVO' && novoKm > (parseOdometroNumero(gDados.horimetroAtual) || 0)) {
            gDados.horimetroAtual = novoKm;
            await tx.run(`UPDATE frota_geradores SET dados_json = ? WHERE id = ?`, [JSON.stringify(gDados), gRow.id]);
          }
        }
      }

      return { rowId: row.id, dados };
    });

    notificarAtualizacaoCombustivel(req, 'abastecimento_concluido', {
      id: resultado.rowId,
      numeroRequisicao: resultado.dados.numeroRequisicao,
      status: 'ABASTECIDA',
      veiculo: resultado.dados.veiculo
    });

    const alertaSaldo = deficits.find(d => d.saida === String(resultado.rowId)) || null;
    res.json({ message: 'Abastecimento registrado', requisicao: { id: resultado.rowId, ...resultado.dados }, alertaSaldo });
  } catch (error) {
    responderErro(res, error, 'Erro ao registrar abastecimento');
  }
});

// Desbloquear e Editar Abastecimento Concluído (com Auditoria Diff, Recálculo FIFO de Estoque e Recálculo de Odômetro)
router.put('/editar-concluido/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const motivoLimpo = String(req.body.motivoEdicao || req.body.motivo || '').trim();
    if (!motivoLimpo) {
      return res.status(400).json({ message: 'O motivo da alteração é obrigatório para desbloquear e editar um abastecimento concluído.' });
    }

    const usuarioEditor = String(req.body.usuarioEditor || req.body.atualizado_por || 'Administrador').trim();
    const db = await getDb();

    const { resultado, deficits } = await executarOperacaoCombustivel(db, async (tx) => {
      const row = await buscarSaida(tx, id);
      if (!row) throw new ErroNegocio(404, 'Requisição de abastecimento não encontrada.');

      let dadosAntigos = {};
      try { dadosAntigos = JSON.parse(row.dados_json || '{}'); } catch { dadosAntigos = {}; }

      if (!isStatusSaidaConcluida(dadosAntigos.status)) {
        throw new ErroNegocio(400, 'Esta requisição não está concluída. Utilize a edição padrão de requisição em aberto.');
      }

      // Valores anteriores normalizados para comparação de Diff
      const numReqAntes = String(dadosAntigos.numeroRequisicao || '').trim();
      const motoristaAntes = String(dadosAntigos.motorista || dadosAntigos.requisitante || row.motorista || '').trim();
      const veiculoAntes = String(dadosAntigos.veiculo || row.placa || '').trim().toUpperCase();
      const granjaAntes = String(dadosAntigos.granja || '').trim();
      const fornecedorAntes = normalizarTanque(dadosAntigos.fornecedor || row.tanque_origem || '');
      const combustivelAntes = String(dadosAntigos.combustivel || row.tipo_combustivel || '').trim().toUpperCase();
      const cupomAntes = String(dadosAntigos.cupom || '').trim();
      const kmAntes = parseOdometroNumero(dadosAntigos.km !== undefined ? dadosAntigos.km : row.km_abastecimento) || 0;
      const qtdeAntes = parseMonetaryValue(dadosAntigos.qtde !== undefined ? dadosAntigos.qtde : row.litros) || 0;
      const valorUnitAntes = parseMonetaryValue(
        dadosAntigos.valorUnitario !== undefined ? dadosAntigos.valorUnitario : (dadosAntigos.valor_litro !== undefined ? dadosAntigos.valor_litro : row.valor_litro)
      ) || 0;
      const valorTotalAntes = parseMonetaryValue(
        dadosAntigos.valorTotal !== undefined ? dadosAntigos.valorTotal : (dadosAntigos.valor_total !== undefined ? dadosAntigos.valor_total : row.valor_total)
      ) || 0;
      const obsAntes = String(dadosAntigos.observacao || '').trim();
      const dtAntes = extrairDataHoraPartes(dadosAntigos, row.data_hora);

      // Novos valores propostos (mantém o anterior se não enviado)
      let numReqDepois = numReqAntes;
      if (req.body.numeroRequisicao !== undefined) {
        const numProposto = String(req.body.numeroRequisicao || '').trim();
        if (!numProposto) {
          throw new ErroNegocio(400, 'O número da requisição não pode ficar vazio.');
        }
        if (numProposto !== numReqAntes) {
          numReqDepois = await validarUnicidadeNumeroRequisicao(tx, numProposto, row.id);
        } else {
          numReqDepois = numProposto;
        }
      }

      const motoristaDepois = (req.body.motorista !== undefined || req.body.requisitante !== undefined)
        ? String(req.body.motorista ?? req.body.requisitante ?? '').trim().replace(/\s+/g, ' ').toUpperCase()
        : motoristaAntes;
      const veiculoDepois = (req.body.veiculo !== undefined || req.body.placa !== undefined)
        ? String(req.body.veiculo ?? req.body.placa ?? '').trim().toUpperCase()
        : veiculoAntes;
      const granjaDepois = req.body.granja !== undefined
        ? String(req.body.granja || '').trim()
        : granjaAntes;
      const fornecedorDepois = (req.body.fornecedor !== undefined || req.body.tanque_origem !== undefined)
        ? normalizarTanque(req.body.fornecedor ?? req.body.tanque_origem ?? '')
        : fornecedorAntes;
      const combustivelDepois = (req.body.combustivel !== undefined || req.body.tipo_combustivel !== undefined)
        ? String(req.body.combustivel ?? req.body.tipo_combustivel ?? '').trim().toUpperCase()
        : combustivelAntes;
      const cupomDepois = req.body.cupom !== undefined
        ? String(req.body.cupom || '').trim().toUpperCase()
        : cupomAntes;
      const kmDepois = (req.body.km !== undefined || req.body.kmAtual !== undefined || req.body.km_abastecimento !== undefined)
        ? (parseOdometroNumero(req.body.km ?? req.body.kmAtual ?? req.body.km_abastecimento) || 0)
        : kmAntes;
      const qtdeDepois = (req.body.qtde !== undefined || req.body.litros !== undefined)
        ? (parseMonetaryValue(req.body.qtde ?? req.body.litros) || 0)
        : qtdeAntes;
      const valorUnitDepois = (req.body.valorUnitario !== undefined || req.body.valor_litro !== undefined)
        ? (parseMonetaryValue(req.body.valorUnitario ?? req.body.valor_litro) || 0)
        : valorUnitAntes;

      let valorTotalDepois = valorTotalAntes;
      const mudouQtdeOuUnit = Math.abs(qtdeDepois - qtdeAntes) > 0.001 || Math.abs(valorUnitDepois - valorUnitAntes) > 0.0001;
      if (mudouQtdeOuUnit && qtdeDepois > 0 && valorUnitDepois > 0) {
        valorTotalDepois = Number((qtdeDepois * valorUnitDepois).toFixed(2));
      } else if (req.body.valorTotal !== undefined || req.body.valor_total !== undefined) {
        valorTotalDepois = parseMonetaryValue(req.body.valorTotal ?? req.body.valor_total) || 0;
      }

      const obsDepois = req.body.observacao !== undefined
        ? String(req.body.observacao || '').trim()
        : obsAntes;

      // Data / Hora do Abastecimento
      let dataAbastDepois = dtAntes.dataPart;
      let horaAbastDepois = dtAntes.horaPart;
      let dataHoraDepois = dtAntes.iso || row.data_hora || null;

      if (req.body.data_abastecimento !== undefined) {
        dataAbastDepois = String(req.body.data_abastecimento || '').trim().split('T')[0].split(' ')[0];
      }
      if (req.body.hora_abastecimento !== undefined) {
        horaAbastDepois = String(req.body.hora_abastecimento || '').trim().substring(0, 5);
      }
      if (req.body.data_hora !== undefined && req.body.data_hora) {
        const rawDH = String(req.body.data_hora).trim();
        const [dP, tP] = rawDH.includes('T') ? rawDH.split('T') : rawDH.split(' ');
        if (req.body.data_abastecimento === undefined && dP) dataAbastDepois = dP.trim();
        if (req.body.hora_abastecimento === undefined && tP) horaAbastDepois = tP.trim().substring(0, 5);
        dataHoraDepois = rawDH;
      } else if (req.body.data_abastecimento !== undefined || req.body.hora_abastecimento !== undefined) {
        if (dataAbastDepois) {
          dataHoraDepois = `${dataAbastDepois}T${horaAbastDepois || '12:00'}:00`;
        }
      }

      if (!motoristaDepois) throw new ErroNegocio(400, 'O nome do motorista/requisitante não pode ficar vazio.');
      if (!veiculoDepois) throw new ErroNegocio(400, 'O veículo/destino não pode ficar vazio.');
      if (!(qtdeDepois > 0)) throw new ErroNegocio(400, 'A quantidade de litros abastecida deve ser maior que zero.');

      // Construção do Diff (Antes -> Depois)
      const alteracoes = [];
      if (numReqAntes !== numReqDepois) {
        alteracoes.push({ campo: 'numeroRequisicao', rotulo: 'Nº da Requisição', de: numReqAntes || '-', para: numReqDepois || '-' });
      }
      if (motoristaAntes.toUpperCase() !== motoristaDepois.toUpperCase()) {
        alteracoes.push({ campo: 'motorista', rotulo: 'Motorista / Requisitante', de: motoristaAntes || '-', para: motoristaDepois || '-' });
      }
      if (veiculoAntes !== veiculoDepois) {
        alteracoes.push({ campo: 'veiculo', rotulo: 'Veículo / Equipamento', de: veiculoAntes || '-', para: veiculoDepois || '-' });
      }
      if (granjaAntes.toUpperCase() !== granjaDepois.toUpperCase()) {
        alteracoes.push({ campo: 'granja', rotulo: 'Granja / Local', de: granjaAntes || '-', para: granjaDepois || '-' });
      }
      if (fornecedorAntes !== fornecedorDepois) {
        alteracoes.push({ campo: 'fornecedor', rotulo: 'Fornecedor / Tanque', de: fornecedorAntes || '-', para: fornecedorDepois || '-' });
      }
      if (combustivelAntes !== combustivelDepois) {
        alteracoes.push({ campo: 'combustivel', rotulo: 'Combustível', de: combustivelAntes || '-', para: combustivelDepois || '-' });
      }
      if (cupomAntes.toUpperCase() !== cupomDepois.toUpperCase()) {
        alteracoes.push({ campo: 'cupom', rotulo: 'Cupom Fiscal', de: cupomAntes || '-', para: cupomDepois || '-' });
      }
      if (dtAntes.dataPart !== dataAbastDepois || dtAntes.horaPart !== horaAbastDepois) {
        const formatarDtBr = (d, h) => {
          if (!d) return '-';
          const p = d.split('-');
          const dFmt = p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : d;
          return h ? `${dFmt} às ${h}` : dFmt;
        };
        alteracoes.push({
          campo: 'data_abastecimento',
          rotulo: 'Data / Hora do Abastecimento',
          de: formatarDtBr(dtAntes.dataPart, dtAntes.horaPart),
          para: formatarDtBr(dataAbastDepois, horaAbastDepois)
        });
      }
      if (kmAntes !== kmDepois) {
        alteracoes.push({ campo: 'km', rotulo: 'KM / Horímetro', de: String(kmAntes), para: String(kmDepois) });
      }
      if (Math.abs(qtdeAntes - qtdeDepois) > 0.001) {
        alteracoes.push({ campo: 'qtde', rotulo: 'Litros Abastecidos', de: `${qtdeAntes.toFixed(2)} L`, para: `${qtdeDepois.toFixed(2)} L` });
      }
      if (Math.abs(valorUnitAntes - valorUnitDepois) > 0.0001) {
        alteracoes.push({ campo: 'valorUnitario', rotulo: 'Valor Unitário (R$/L)', de: `R$ ${valorUnitAntes.toFixed(2)}`, para: `R$ ${valorUnitDepois.toFixed(2)}` });
      }
      if (Math.abs(valorTotalAntes - valorTotalDepois) > 0.005) {
        alteracoes.push({ campo: 'valorTotal', rotulo: 'Valor Total (R$)', de: `R$ ${valorTotalAntes.toFixed(2)}`, para: `R$ ${valorTotalDepois.toFixed(2)}` });
      }
      if (obsAntes !== obsDepois) {
        alteracoes.push({ campo: 'observacao', rotulo: 'Observação', de: obsAntes || '-', para: obsDepois || '-' });
      }

      if (alteracoes.length === 0) {
        const errSemAlt = new ErroNegocio(400, 'Nenhuma alteração foi detectada nos campos da requisição.');
        errSemAlt.semAlteracoes = true;
        throw errSemAlt;
      }

      const categoriaDestinoFinal = req.body.categoriaDestino !== undefined ? req.body.categoriaDestino : dadosAntigos.categoriaDestino;
      const isFrotaPropriaFinal = req.body.isFrotaPropria !== undefined ? req.body.isFrotaPropria : dadosAntigos.isFrotaPropria;
      const isDestinoExterno = categoriaDestinoFinal === 'OUTROS' || isFrotaPropriaFinal === false;

      // Validação de Salto Absurdo no KM/Horímetro (comparando com a base do equipamento sem esta saída)
      const mudouKmOuVeiculo = kmDepois !== kmAntes || normalizarIdentificadorFrota(veiculoDepois) !== normalizarIdentificadorFrota(veiculoAntes);
      if (!isDestinoExterno && kmDepois > 0 && mudouKmOuVeiculo) {
        const { maiorVeiculo, maiorGerador, vRow, gRow } = await calcularMaiorOdometroEquipamento(tx, veiculoDepois, row.id);
        if (vRow) {
          let vDados = {};
          try { vDados = JSON.parse(vRow.dados_json || '{}'); } catch { vDados = {}; }
          const statusVeic = String(vRow.status || vDados.status || 'Ativo').trim().toUpperCase();
          if (statusVeic === 'ATIVO') {
            const isMaqFrota = vDados.tipoEquipamento === 'MAQUINA' || String(vDados.tipoMedicao || '').toUpperCase().includes('HORA') || normalizarIdentificadorFrota(vRow.placa).startsWith('TRA');
            const checkSalto = validarSaltoAbsurdoOdometro(kmDepois, maiorVeiculo, isMaqFrota);
            if (checkSalto.bloqueado && !req.body.confirmarSalto) {
              const errSalto = new ErroNegocio(400, checkSalto.mensagem);
              errSalto.alertaSalto = true;
              throw errSalto;
            }
          }
        } else if (gRow) {
          let gDados = {};
          try { gDados = JSON.parse(gRow.dados_json || '{}'); } catch { gDados = {}; }
          const statusGer = String(gRow.status || gDados.status || 'Ativo').trim().toUpperCase();
          if (statusGer === 'ATIVO') {
            const checkSalto = validarSaltoAbsurdoOdometro(kmDepois, maiorGerador, true);
            if (checkSalto.bloqueado && !req.body.confirmarSalto) {
              const errSalto = new ErroNegocio(400, checkSalto.mensagem);
              errSalto.alertaSalto = true;
              throw errSalto;
            }
          }
        }
      }

      // Resolução do lote_origem_id caso o tanque ou produto mude
      let loteFinal = dadosAntigos.lote_origem_id || row.lote_origem_id || null;
      if (fornecedorDepois.includes('ORIENTE')) {
        loteFinal = null;
      } else if (req.body.lote_origem_id !== undefined && req.body.lote_origem_id !== '') {
        loteFinal = req.body.lote_origem_id;
      } else if (fornecedorDepois !== fornecedorAntes || combustivelDepois !== combustivelAntes || !loteFinal) {
        loteFinal = await primeiroLoteComSaldo(tx, fornecedorDepois, combustivelDepois);
      }

      // Se o motorista mudou manualmente sem código Omie explícito, limpa vínculo antigo
      const mudouMotorista = motoristaAntes.toUpperCase() !== motoristaDepois.toUpperCase();
      const codigoOmieFinal = req.body.motorista_codigo_omie !== undefined
        ? req.body.motorista_codigo_omie
        : (mudouMotorista ? null : (dadosAntigos.motorista_codigo_omie || null));
      const cpfOmieFinal = req.body.motorista_cpf !== undefined
        ? req.body.motorista_cpf
        : (mudouMotorista ? null : (dadosAntigos.motorista_cpf || null));

      const historicoAnterior = Array.isArray(dadosAntigos.historicoAlteracoes) ? dadosAntigos.historicoAlteracoes : [];
      const novoRegistroHistorico = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        data: new Date().toISOString(),
        usuario: usuarioEditor,
        usuario_id: req.body.usuarioEditorId || null,
        motivo: motivoLimpo,
        alteracoes
      };

      const dadosAtualizados = {
        ...dadosAntigos,
        numeroRequisicao: numReqDepois,
        requisitante: motoristaDepois,
        motorista: motoristaDepois,
        motorista_codigo_omie: codigoOmieFinal,
        motorista_cpf: cpfOmieFinal,
        veiculo: veiculoDepois,
        placa: veiculoDepois,
        granja: granjaDepois || null,
        fornecedor: fornecedorDepois,
        tanque_origem: fornecedorDepois,
        combustivel: combustivelDepois,
        tipo_combustivel: combustivelDepois,
        cupom: cupomDepois,
        data_abastecimento: dataAbastDepois || dadosAntigos.data_abastecimento,
        hora_abastecimento: horaAbastDepois || dadosAntigos.hora_abastecimento,
        ...(dataHoraDepois ? {
          data_hora: dataHoraDepois,
          data_hora_abastecimento: dataHoraDepois
        } : {}),
        km: kmDepois,
        kmAtual: kmDepois,
        km_abastecimento: kmDepois,
        qtde: qtdeDepois,
        litros: qtdeDepois,
        valorUnitario: valorUnitDepois > 0 ? valorUnitDepois.toFixed(2) : '',
        valor_litro: valorUnitDepois > 0 ? valorUnitDepois.toFixed(2) : '',
        valorTotal: valorTotalDepois > 0 ? valorTotalDepois.toFixed(2) : '',
        valor_total: valorTotalDepois > 0 ? valorTotalDepois.toFixed(2) : '',
        observacao: obsDepois,
        categoriaDestino: categoriaDestinoFinal,
        isFrotaPropria: isFrotaPropriaFinal,
        lote_origem_id: loteFinal,
        atualizado_por: usuarioEditor,
        data_atualizacao: novoRegistroHistorico.data,
        historicoAlteracoes: [...historicoAnterior, novoRegistroHistorico]
      };

      await tx.run(
        `UPDATE saidas_combustivel SET
           placa = ?, motorista = ?, tipo_combustivel = ?, litros = ?, valor_litro = ?, valor_total = ?,
           km_abastecimento = ?, tanque_origem = ?, data_hora = ?, lote_origem_id = ?, dados_json = ?
         WHERE id = ?`,
        [
          veiculoDepois,
          motoristaDepois,
          combustivelDepois,
          qtdeDepois,
          valorUnitDepois,
          valorTotalDepois,
          kmDepois,
          fornecedorDepois,
          dataHoraDepois,
          loteFinal,
          JSON.stringify(dadosAtualizados),
          row.id
        ]
      );

      // Recalcula o odômetro real do veículo/gerador atual (e do anterior, se a placa foi trocada ou marcada como Outros)
      const eraDestinoExterno = dadosAntigos.categoriaDestino === 'OUTROS' || dadosAntigos.isFrotaPropria === false;
      if (!isDestinoExterno && veiculoDepois) {
        await recalcularEPersistirOdometroEquipamento(tx, veiculoDepois);
      }
      if (veiculoAntes && (
        normalizarIdentificadorFrota(veiculoAntes) !== normalizarIdentificadorFrota(veiculoDepois) ||
        (!eraDestinoExterno && isDestinoExterno)
      )) {
        await recalcularEPersistirOdometroEquipamento(tx, veiculoAntes);
      }

      return { rowId: row.id, dados: dadosAtualizados, registroHistorico: novoRegistroHistorico };
    });

    notificarAtualizacaoCombustivel(req, 'abastecimento_editado', {
      id: resultado.rowId,
      numeroRequisicao: resultado.dados.numeroRequisicao,
      veiculo: resultado.dados.veiculo,
      usuario: usuarioEditor
    });

    const alertaSaldo = deficits.find(d => d.saida === String(resultado.rowId)) || null;
    res.json({
      message: 'Abastecimento atualizado e auditado com sucesso',
      requisicao: { id: resultado.rowId, ...resultado.dados },
      registroHistorico: resultado.registroHistorico,
      alertaSaldo
    });
  } catch (error) {
    responderErro(res, error, 'Erro ao editar abastecimento concluído');
  }
});

// Cancelar Requisição de Combustível (suporta Pendentes e Concluídas com justificativa obrigatória, estorno FIFO e recálculo de KM)
router.put('/cancelar/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const motivoLimpo = String(req.body?.motivoCancelamento || req.body?.motivo || '').trim();
    if (!motivoLimpo) {
      return res.status(400).json({ message: 'A justificativa / motivo do cancelamento é obrigatória.' });
    }

    const usuarioCancelamento = String(
      req.body?.usuarioCancelamento || req.body?.usuarioEditor || req.body?.cancelado_por || 'Usuário'
    ).trim();
    const usuarioCancelamentoId = req.body?.usuarioCancelamentoId || req.body?.usuarioEditorId || null;
    const db = await getDb();

    const { resultado, deficits } = await executarOperacaoCombustivel(db, async (tx) => {
      const row = await buscarSaida(tx, id);
      if (!row) throw new ErroNegocio(404, 'Requisição não encontrada');

      let dados = {};
      try { dados = JSON.parse(row.dados_json || '{}'); } catch { dados = {}; }

      const statusAntes = String(dados.status || 'EM ANDAMENTO').trim().toUpperCase();
      if (statusAntes === 'CANCELADA' || statusAntes === 'CANCELADO') {
        throw new ErroNegocio(400, 'Esta requisição já foi cancelada anteriormente.');
      }

      const estavaConcluida = isStatusSaidaConcluida(statusAntes);
      const placaAntes = String(dados.veiculo || row.placa || '').trim().toUpperCase();
      const isDestinoExterno = dados.categoriaDestino === 'OUTROS' || dados.isFrotaPropria === false;
      const qtdeEstornada = parseMonetaryValue(dados.qtde !== undefined ? dados.qtde : row.litros) || 0;
      const kmAnterior = parseOdometroNumero(dados.km !== undefined ? dados.km : row.km_abastecimento) || 0;
      const dataCancelamentoISO = new Date().toISOString();

      const alteracoes = [
        { campo: 'status', rotulo: 'Status da Requisição', de: statusAntes, para: 'CANCELADA' }
      ];
      if (estavaConcluida && qtdeEstornada > 0) {
        alteracoes.push({
          campo: 'qtde',
          rotulo: 'Estorno de Estoque (FIFO)',
          de: `${qtdeEstornada.toFixed(2)} L`,
          para: 'Estornado para o estoque'
        });
      }
      if (estavaConcluida && kmAnterior > 0) {
        alteracoes.push({
          campo: 'km',
          rotulo: 'KM / Horímetro',
          de: String(kmAnterior),
          para: isDestinoExterno ? 'Desconsiderado (Cancelado)' : 'Recalculado na frota'
        });
      }

      const historicoAnterior = Array.isArray(dados.historicoAlteracoes) ? dados.historicoAlteracoes : [];
      const novoRegistroHistorico = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        tipoAcao: 'CANCELAMENTO',
        data: dataCancelamentoISO,
        usuario: usuarioCancelamento,
        usuario_id: usuarioCancelamentoId,
        motivo: motivoLimpo,
        alteracoes
      };

      const dadosAtualizados = {
        ...dados,
        status: 'CANCELADA',
        statusAnteriorCancelamento: statusAntes,
        cancelado_de_concluida: estavaConcluida,
        motivoCancelamento: motivoLimpo,
        dataCancelamento: dataCancelamentoISO,
        cancelado_por: usuarioCancelamento,
        cancelado_por_id: usuarioCancelamentoId,
        lote_origem_id: null,
        atualizado_por: usuarioCancelamento,
        data_atualizacao: dataCancelamentoISO,
        historicoAlteracoes: [...historicoAnterior, novoRegistroHistorico]
      };

      await tx.run(
        `UPDATE saidas_combustivel SET lote_origem_id = NULL, dados_json = ? WHERE id = ?`,
        [JSON.stringify(dadosAtualizados), row.id]
      );

      // Se estava concluída e pertencia à frota, recalcula o maior odômetro/horímetro válido restante
      if (estavaConcluida && !isDestinoExterno && placaAntes) {
        await recalcularEPersistirOdometroEquipamento(tx, placaAntes);
      }

      return { rowId: row.id, dados: dadosAtualizados, registroHistorico: novoRegistroHistorico, estavaConcluida };
    });

    notificarAtualizacaoCombustivel(req, 'requisicao_cancelada', {
      id: resultado.rowId,
      numeroRequisicao: resultado.dados.numeroRequisicao,
      status: 'CANCELADA',
      cancelado_de_concluida: resultado.estavaConcluida,
      usuario: usuarioCancelamento
    });

    const alertaSaldo = deficits.find(d => d.saida === String(resultado.rowId)) || null;
    res.json({
      message: resultado.estavaConcluida
        ? 'Abastecimento cancelado, litros estornados ao estoque e odômetro recalculado com sucesso.'
        : 'Requisição cancelada com sucesso.',
      requisicao: { id: resultado.rowId, ...resultado.dados },
      registroHistorico: resultado.registroHistorico,
      alertaSaldo
    });
  } catch (error) {
    responderErro(res, error, 'Erro ao cancelar requisição');
  }
});

export default router;
