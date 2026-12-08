import { parseMonetaryValue } from '../utils/currency.js';

// ============================================================
// SERVICO CENTRAL DO ESTOQUE DE COMBUSTIVEL
// Fonte unica da verdade do saldo por lote (FIFO), persistido em
// entradas_combustivel.saldo_litros e recalculado de forma deterministica
// a cada operacao que altera entradas ou saidas.
// ============================================================

export const SITUACAO_AGUARDANDO = 'AGUARDANDO COMBUSTIVEL';

export class ErroNegocio extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ------------------------------------------------------------
// Normalizacao de nomes (tanques / postos / produtos)
// So unifica apelidos conhecidos dos tanques fixos. Reservatorios e
// caminhoes mantem o nome original (em caixa alta) para nao colapsar.
// ------------------------------------------------------------
export function normalizarTanque(nome) {
  if (nome === undefined || nome === null) return '';
  const original = String(nome).replace(/\s+/g, ' ').trim().toUpperCase();
  if (!original) return '';
  const semAcento = original.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  if (/^(?:(?:POSTO|P)\.?\s)*YAMAVES$/.test(semAcento)) return 'P YAMAVES';
  if (/^(?:(?:POSTO|BOMBA)\s(?:DO\s)?)*ALMOXARIFADO$/.test(semAcento)) return 'ALMOXARIFADO';
  if (/^(?:(?:POSTO|P)\.?\s)*ORIENTE$/.test(semAcento)) return 'ORIENTE';
  return original;
}

export function normalizarProduto(produto) {
  if (produto === undefined || produto === null) return '';
  const p = String(produto).trim().toUpperCase();
  if (p.includes('DIESEL')) return 'DIESEL';
  if (p.includes('ARLA')) return 'ARLA REDUX';
  if (p.includes('GASOLINA')) return 'GASOLINA';
  return p;
}

// ------------------------------------------------------------
// Utilitarios internos
// ------------------------------------------------------------
function parseJson(texto) {
  try {
    const obj = JSON.parse(texto || '{}');
    return obj && typeof obj === 'object' ? obj : {};
  } catch (e) {
    return {};
  }
}

function paraTempo(valor) {
  if (!valor) return 0;
  if (valor instanceof Date) return valor.getTime();
  const t = new Date(String(valor).replace(' ', 'T')).getTime();
  return isNaN(t) ? 0 : t;
}

function arredondar(n) {
  return Math.round(n * 1000) / 1000;
}

function saidaConcluida(status) {
  const s = String(status || '').toUpperCase();
  return s === 'ABASTECIDA' || s === 'CONCLUÍDO' || s === 'CONCLUIDO';
}

function compararLotes(a, b) {
  if (a.tempo !== b.tempo) return a.tempo - b.tempo;
  return String(a.id).localeCompare(String(b.id), undefined, { numeric: true });
}

// ------------------------------------------------------------
// Trava de processo (serializa operacoes de estoque) + transacao SQL
// ------------------------------------------------------------
let filaOperacoes = Promise.resolve();

function comTravaCombustivel(fn) {
  const execucao = filaOperacoes.then(() => fn());
  filaOperacoes = execucao.catch(() => {});
  return execucao;
}

async function comTransacao(db, fn) {
  const conn = await db.pool.getConnection();
  const tx = {
    async run(sql, params = []) {
      const [result] = await conn.query(sql, params);
      return result;
    },
    async all(sql, params = []) {
      const [rows] = await conn.query(sql, params);
      return rows;
    },
    async get(sql, params = []) {
      const [rows] = await conn.query(sql, params);
      return rows[0] || null;
    }
  };
  try {
    await conn.beginTransaction();
    const resultado = await fn(tx);
    await conn.commit();
    return resultado;
  } catch (err) {
    try { await conn.rollback(); } catch (e) { /* ignora */ }
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Executa uma operacao de estoque de forma atomica:
 * trava global + transacao + recalculo dos saldos antes do commit.
 * A funcao recebe `tx` (mesma API de run/all/get do db) e pode lancar ErroNegocio.
 * Retorna { resultado, deficits }.
 */
export function executarOperacaoCombustivel(db, fn) {
  return comTravaCombustivel(() =>
    comTransacao(db, async (tx) => {
      const resultado = await fn(tx);
      const { deficits } = await recalcularSaldosCombustivel(tx);
      return { resultado, deficits };
    })
  );
}

// ------------------------------------------------------------
// Recalculo FIFO persistido
// ------------------------------------------------------------

// Monta lotes e saidas concluidas a partir das linhas do banco
function prepararAlocacao(entradasRows, saidasRows) {
  const lotes = entradasRows.map(r => {
    const d = parseJson(r.dados_json);
    const situacao = r.situacao || d.situacao || d.situacaoAuto;
    const aguardando = situacao === SITUACAO_AGUARDANDO;
    const qtdBruta = (r.quantidade_litros !== null && r.quantidade_litros !== undefined) ? r.quantidade_litros : d.quantidade;
    const qtd = aguardando ? 0 : Math.max(0, parseMonetaryValue(qtdBruta));
    return {
      id: String(r.id),
      chave: `${normalizarTanque(r.estoque_destino || d.estoque)}|${normalizarProduto(r.tipo_combustivel || d.produto)}`,
      tempo: paraTempo(r.data_entrada || d.data),
      aguardando,
      saldo: qtd,
      saldoPersistido: r.saldo_litros === null || r.saldo_litros === undefined ? null : Number(r.saldo_litros)
    };
  }).sort(compararLotes);

  const vinculosParaGravar = [];
  const saidas = [];
  saidasRows.forEach(r => {
    const d = parseJson(r.dados_json);
    if (!saidaConcluida(d.status)) return;
    const litros = parseMonetaryValue(r.litros || d.qtde);
    if (litros <= 0) return;
    const loteId = r.lote_origem_id || d.lote_origem_id || null;
    if (!r.lote_origem_id && d.lote_origem_id) {
      vinculosParaGravar.push({ id: r.id, lote: String(d.lote_origem_id) });
    }
    const dataTexto = d.data_hora || r.data_hora || d.data || null;
    const numero = d.numeroRequisicao || null;
    const veiculo = d.veiculo || r.placa || '';
    let tipo = 'ABASTECIMENTO';
    if (numero && String(numero).startsWith('TRANSF-')) tipo = 'TRANSFERENCIA';
    else if (String(veiculo).toUpperCase() === 'DESCARTE') tipo = 'DESCARTE';
    saidas.push({
      id: String(r.id),
      chave: `${normalizarTanque(r.tanque_origem || d.fornecedor)}|${normalizarProduto(r.tipo_combustivel || d.combustivel)}`,
      tempo: paraTempo(dataTexto),
      dataTexto,
      numero,
      veiculo,
      tipo,
      tipoAjuste: d.tipoAjuste || null,
      litros,
      loteId: loteId ? String(loteId) : null,
      restante: litros
    });
  });
  saidas.sort(compararLotes);

  return { lotes, saidas, vinculosParaGravar };
}

// Aplica o FIFO: devolve cada fatia retirada de cada lote por saida (permite ratear uma saida em varios lotes)
function alocarSaidas(lotes, saidas) {
  const lotesPorId = new Map(lotes.map(l => [l.id, l]));
  const lotesPorChave = new Map();
  lotes.forEach(l => {
    if (!lotesPorChave.has(l.chave)) lotesPorChave.set(l.chave, []);
    lotesPorChave.get(l.chave).push(l);
  });

  const alocacoes = [];
  const deficits = [];

  // Passo 1: saidas amarradas a um lote abatem primeiro desse lote
  saidas.forEach(s => {
    if (!s.loteId) return;
    const lote = lotesPorId.get(s.loteId);
    if (!lote || lote.aguardando) return;
    const retirada = Math.min(lote.saldo, s.restante);
    if (retirada <= 0) return;
    lote.saldo -= retirada;
    s.restante -= retirada;
    alocacoes.push({ lote, saida: s, litros: retirada, automatico: false });
  });

  // Passo 2: o que sobrou (sem lote ou lote insuficiente) consome FIFO do mesmo tanque/produto
  saidas.forEach(s => {
    if (s.restante <= 0.0005) return;
    const candidatos = (lotesPorChave.get(s.chave) || []).filter(l => !l.aguardando && l.saldo > 0);
    const jaDisponiveis = candidatos.filter(l => l.tempo <= s.tempo);
    const posteriores = candidatos.filter(l => l.tempo > s.tempo);
    for (const lote of [...jaDisponiveis, ...posteriores]) {
      if (s.restante <= 0.0005) break;
      const retirada = Math.min(lote.saldo, s.restante);
      lote.saldo -= retirada;
      s.restante -= retirada;
      alocacoes.push({ lote, saida: s, litros: retirada, automatico: true });
    }
    if (s.restante > 0.0005) {
      deficits.push({ saida: s.id, chave: s.chave, litros: arredondar(s.restante) });
    }
  });

  return { alocacoes, deficits };
}

export async function recalcularSaldosCombustivel(db) {
  const entradasRows = await db.all(
    `SELECT id, tipo_combustivel, quantidade_litros, data_entrada, estoque_destino, situacao, saldo_litros, dados_json FROM entradas_combustivel`
  );
  const saidasRows = await db.all(
    `SELECT id, tipo_combustivel, litros, tanque_origem, data_hora, lote_origem_id, dados_json FROM saidas_combustivel`
  );

  const { lotes, saidas, vinculosParaGravar } = prepararAlocacao(entradasRows, saidasRows);
  const { deficits } = alocarSaidas(lotes, saidas);

  // Persistencia (somente o que mudou)
  for (const lote of lotes) {
    const novoSaldo = arredondar(Math.max(0, lote.saldo));
    if (lote.saldoPersistido === null || Math.abs(lote.saldoPersistido - novoSaldo) > 0.0005) {
      await db.run(`UPDATE entradas_combustivel SET saldo_litros = ? WHERE id = ?`, [novoSaldo, lote.id]);
    }
  }
  for (const v of vinculosParaGravar) {
    await db.run(`UPDATE saidas_combustivel SET lote_origem_id = ? WHERE id = ?`, [v.lote, v.id]);
  }

  return { deficits };
}

// ------------------------------------------------------------
// Extrato de consumo por lote (mesma alocacao do saldo: extrato e saldo nunca divergem)
// Uma saida que ultrapassa o saldo de um lote e dividida entre lotes, mantendo o mesmo numero de requisicao.
// ------------------------------------------------------------
export async function obterExtratosLotes(db) {
  const entradasRows = await db.all(
    `SELECT id, tipo_combustivel, quantidade_litros, data_entrada, estoque_destino, situacao, saldo_litros, dados_json FROM entradas_combustivel`
  );
  const saidasRows = await db.all(
    `SELECT id, tipo_combustivel, litros, tanque_origem, data_hora, lote_origem_id, dados_json FROM saidas_combustivel`
  );

  const { lotes, saidas } = prepararAlocacao(entradasRows, saidasRows);
  const { alocacoes } = alocarSaidas(lotes, saidas);

  // Quantas fatias cada saida teve (para rotular "parte 1 de 2")
  const fatiasPorSaida = new Map();
  alocacoes.forEach(a => {
    fatiasPorSaida.set(a.saida.id, (fatiasPorSaida.get(a.saida.id) || 0) + 1);
  });
  const contadorPorSaida = new Map();

  const extratos = {};
  alocacoes.forEach(a => {
    const s = a.saida;
    const parte = (contadorPorSaida.get(s.id) || 0) + 1;
    contadorPorSaida.set(s.id, parte);
    const partes = fatiasPorSaida.get(s.id);
    const litros = arredondar(a.litros);

    let descricao;
    if (s.tipo === 'TRANSFERENCIA') descricao = `Transf. p/ ${s.veiculo}`;
    else if (s.tipo === 'DESCARTE') descricao = s.tipoAjuste || 'Descarte / Ajuste';
    else descricao = `Abast. ${s.veiculo}`;
    if (a.automatico) descricao += ' (Auto)';

    if (!extratos[a.lote.id]) extratos[a.lote.id] = [];
    extratos[a.lote.id].push({
      data: s.dataTexto,
      descricao,
      req: s.numero,
      qtde: litros,
      tipo: s.tipo,
      automatico: a.automatico,
      parte,
      partes,
      totalRequisicao: arredondar(s.litros),
      parcial: partes > 1 || litros + 0.0005 < s.litros,
      _tempo: s.tempo,
      _id: s.id
    });
  });

  Object.values(extratos).forEach(lista => {
    lista.sort((x, y) => (x._tempo - y._tempo) || String(x._id).localeCompare(String(y._id), undefined, { numeric: true }));
    lista.forEach(item => { delete item._tempo; delete item._id; });
  });

  return extratos;
}

// ------------------------------------------------------------
// Consulta de lotes disponiveis (usa o saldo persistido)
// ------------------------------------------------------------
export async function listarLotesDisponiveis(db, estoque, produto) {
  const chave = `${normalizarTanque(estoque)}|${normalizarProduto(produto)}`;
  const rows = await db.all(
    `SELECT id, fornecedor, tipo_combustivel, quantidade_litros, data_entrada, nota_fiscal, valor_unitario, estoque_destino, situacao, saldo_litros, dados_json FROM entradas_combustivel`
  );

  const lotes = rows.map(r => {
    const d = parseJson(r.dados_json);
    const situacao = r.situacao || d.situacao || d.situacaoAuto;
    const dataTexto = d.data || (r.data_entrada instanceof Date
      ? r.data_entrada.toISOString().slice(0, 10)
      : String(r.data_entrada || '').split(' ')[0]);
    return {
      id: String(r.id),
      chave: `${normalizarTanque(r.estoque_destino || d.estoque)}|${normalizarProduto(r.tipo_combustivel || d.produto)}`,
      tempo: paraTempo(r.data_entrada || d.data),
      aguardando: situacao === SITUACAO_AGUARDANDO,
      situacao,
      fornecedor: r.fornecedor || d.fornecedor,
      notaFiscal: r.nota_fiscal || d.notaFiscal,
      data: dataTexto,
      quantidadeOriginal: parseMonetaryValue(r.quantidade_litros || d.quantidade),
      saldoRestante: Number(r.saldo_litros) || 0,
      valorUn: d.valorUn !== undefined ? d.valorUn : r.valor_unitario
    };
  }).filter(l => l.chave === chave).sort(compararLotes);

  const disponiveis = lotes
    .filter(l => !l.aguardando && l.saldoRestante > 0)
    .map(l => ({
      id: l.id,
      fornecedor: l.fornecedor,
      notaFiscal: l.notaFiscal,
      data: l.data,
      quantidadeOriginal: l.quantidadeOriginal,
      saldoRestante: l.saldoRestante,
      valorUn: l.valorUn,
      situacao: 'INTEGRO'
    }));

  if (disponiveis.length === 0 && lotes.length > 0) {
    // Sem saldo: devolve a ultima entrada valida apenas como preco de referencia
    const ultimaValida = [...lotes].reverse().find(l => parseFloat(l.valorUn) > 0);
    if (ultimaValida) {
      return [{
        id: ultimaValida.id,
        fornecedor: ultimaValida.fornecedor,
        notaFiscal: ultimaValida.notaFiscal,
        data: ultimaValida.data,
        quantidadeOriginal: ultimaValida.quantidadeOriginal,
        saldoRestante: 0,
        valorUn: ultimaValida.valorUn,
        situacao: ultimaValida.situacao
      }];
    }
  }

  return disponiveis;
}

