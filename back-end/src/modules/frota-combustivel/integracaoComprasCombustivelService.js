import crypto from 'crypto';
import omiePedidosService from '../../services/omiePedidosService.js';
import notificationService from '../../services/notificationService.js';
import { parseMonetaryValue } from '../../utils/currency.js';
import {
  ErroNegocio,
  SITUACAO_AGUARDANDO,
  normalizarTanque,
  executarOperacaoCombustivel
} from '../../services/estoqueCombustivelService.js';

function parseJsonSeguro(texto) {
  try { return JSON.parse(texto || '{}') || {}; } catch { return {}; }
}

export const CATALOGO_COMBUSTIVEL_OFICIAL = Object.freeze({
  PRD02931: {
    codigo: 'PRD02931',
    tipo_combustivel: 'DIESEL',
    rotulo: 'Diesel S10',
    unidade: 'L'
  },
  PRD06551: {
    codigo: 'PRD06551',
    tipo_combustivel: 'ARLA REDUX',
    rotulo: 'Arla 32',
    unidade: 'L'
  }
});

export const TANQUES_COMPRA_PERMITIDOS = Object.freeze(['P YAMAVES', 'ALMOXARIFADO']);

export function isCodigoCombustivelOficial(codigo) {
  const cod = String(codigo || '').trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(CATALOGO_COMBUSTIVEL_OFICIAL, cod);
}

export function obterEspecificacaoCombustivel(codigo) {
  const cod = String(codigo || '').trim().toUpperCase();
  return CATALOGO_COMBUSTIVEL_OFICIAL[cod] || null;
}

export function normalizarTanqueCompraPermitido(tanqueRaw) {
  const tanqueNorm = normalizarTanque(tanqueRaw);
  if (!tanqueNorm || !TANQUES_COMPRA_PERMITIDOS.includes(tanqueNorm)) {
    return null;
  }
  return tanqueNorm;
}

function isPedidoOmieValidoLocal(pedido) {
  if (!pedido || typeof pedido !== 'object') return false;
  const numStr = String(pedido.numeroPedido || '').trim().toUpperCase();
  if (!numStr || numStr.startsWith('ERRO') || numStr.startsWith('PED-')) return false;
  if (pedido.resultado_omie?.erro === true || pedido.erro === true) return false;
  const nCodPed = Number(pedido.nCodPed || 0);
  return Number.isFinite(nCodPed) && nCodPed > 0;
}

async function buscarProdutosCombustivelOficiaisDb(db) {
  const codigos = Object.keys(CATALOGO_COMBUSTIVEL_OFICIAL);
  const placeholders = codigos.map(() => '?').join(', ');
  const rows = await db.all(
    `SELECT codigo, descricao, ncm, valor_unitario, dados_json FROM produtos_omie WHERE codigo IN (${placeholders})`,
    codigos
  );
  const mapa = new Map();
  for (const r of rows || []) {
    let dj = parseJsonSeguro(r.dados_json);
    mapa.set(String(r.codigo).trim().toUpperCase(), {
      codigo: String(r.codigo).trim().toUpperCase(),
      codigo_produto: dj.codigo_produto || dj.nCodProd || null,
      descricao: r.descricao || dj.descricao || '',
      ncm: r.ncm || dj.ncm || '',
      unidade: dj.unidade || 'L',
      valor_unitario: Number(r.valor_unitario ?? dj.valor_unitario ?? 0) || 0
    });
  }
  return mapa;
}

/**
 * Valida regras anti-mistura, catálogo fechado (PRD02931 / PRD06551) e tanque permitido (P YAMAVES / ALMOXARIFADO).
 * Retorna os itens normalizados quando ehCombustivel === true.
 */
export async function validarRequisicaoCombustivel({ db, ehCombustivel = false, itens = [], tanqueDestino = null }) {
  const listaItens = Array.isArray(itens) ? itens : [];

  if (!ehCombustivel) {
    const itemComb = listaItens.find(it => it && isCodigoCombustivelOficial(it.codigo));
    if (itemComb) {
      throw new ErroNegocio(
        400,
        `O produto ${String(itemComb.codigo).toUpperCase()} (${itemComb.descricao || 'Combustível'}) deve ser solicitado em uma requisição exclusiva de combustível, sem misturar com peças comuns.`
      );
    }
    return listaItens;
  }

  if (listaItens.length === 0) {
    throw new ErroNegocio(400, 'Informe ao menos um combustível oficial (Diesel S10 PRD02931 ou Arla 32 PRD06551).');
  }

  const mapaOficialDb = await buscarProdutosCombustivelOficiaisDb(db);
  const itensNormalizados = [];

  for (const item of listaItens) {
    const cod = String(item?.codigo || '').trim().toUpperCase();
    const spec = obterEspecificacaoCombustivel(cod);
    if (!spec) {
      throw new ErroNegocio(
        400,
        `Requisições de combustível não permitem misturar peças comuns ou itens avulsos ("${item?.descricao || cod || 'Item sem código'}"). Permitido apenas Diesel S10 (PRD02931) e Arla 32 (PRD06551).`
      );
    }

    const prodDb = mapaOficialDb.get(cod);
    if (!prodDb) {
      throw new ErroNegocio(
        400,
        `O combustível oficial ${cod} (${spec.rotulo}) não foi encontrado na tabela produtos_omie. Execute a sincronização de produtos Omie antes de continuar.`
      );
    }

    const qtd = parseMonetaryValue(item.quantidade);
    if (!(qtd > 0)) {
      throw new ErroNegocio(400, `Informe uma quantidade em litros válida (> 0) para ${spec.rotulo} (${cod}).`);
    }

    const tanqueBruto = item.tanque_destino || item.estoque_destino || tanqueDestino;
    const tanqueNorm = normalizarTanqueCompraPermitido(tanqueBruto);
    if (!tanqueNorm) {
      throw new ErroNegocio(
        400,
        `Tanque de destino inválido para ${spec.rotulo} (${String(tanqueBruto || 'não informado')}). Apenas P YAMAVES ou ALMOXARIFADO são permitidos.`
      );
    }

    itensNormalizados.push({
      ...item,
      codigo: prodDb.codigo,
      codigo_produto: item.codigo_produto || prodDb.codigo_produto,
      descricao: item.descricao || prodDb.descricao || spec.rotulo,
      ncm: item.ncm || prodDb.ncm || '',
      unidade: 'L',
      tipo_combustivel: spec.tipo_combustivel,
      tanque_destino: tanqueNorm,
      estoque_destino: tanqueNorm,
      eh_combustivel: true,
      quantidade: qtd
    });
  }

  return itensNormalizados;
}

/**
 * Valida adição ou substituição de um item em requisição já existente, preservando isolamento anti-mistura.
 */
export async function validarItemEmRequisicaoExistente({ db, reqObj, produto, tanqueDestino = null }) {
  const ehCombReq = Boolean(reqObj?.eh_combustivel);
  const codProd = String(produto?.codigo || '').trim().toUpperCase();

  if (!ehCombReq) {
    if (isCodigoCombustivelOficial(codProd)) {
      throw new ErroNegocio(
        400,
        `Não é permitido adicionar ou substituir por combustível oficial (${codProd}) dentro de uma requisição de peças comuns.`
      );
    }
    return;
  }

  const spec = obterEspecificacaoCombustivel(codProd);
  if (!spec) {
    throw new ErroNegocio(
      400,
      `Não é permitido incluir ou substituir por peça comum/avulsa em uma requisição de combustível. Permitido apenas PRD02931 (Diesel S10) e PRD06551 (Arla 32).`
    );
  }

  const mapaOficialDb = await buscarProdutosCombustivelOficiaisDb(db);
  if (!mapaOficialDb.has(codProd)) {
    throw new ErroNegocio(400, `O combustível ${codProd} não está sincronizado em produtos_omie.`);
  }

  const tanqueBruto = produto?.tanque_destino || produto?.estoque_destino || tanqueDestino || reqObj?.tanque_destino || reqObj?.estoque_destino;
  if (tanqueBruto && !normalizarTanqueCompraPermitido(tanqueBruto)) {
    throw new ErroNegocio(400, `Tanque de destino inválido ("${tanqueBruto}"). Permitido apenas P YAMAVES ou ALMOXARIFADO.`);
  }
}

function calcularValoresRateadosPedido(pedido, itensPedido) {
  const valorTotalPedido = parseMonetaryValue(pedido?.valorTotal);
  const subtotaisItens = itensPedido.map(it => {
    const q = parseMonetaryValue(it.quantidade);
    const vu = parseMonetaryValue(it.valor_unitario ?? it.valorUnitario);
    const imp = parseMonetaryValue(it.valor_imposto ?? ((Number(it.valor_ipi) || 0) + (Number(it.valor_st) || 0)));
    return Math.max(0, (q * vu) + imp);
  });
  const somaSubtotais = subtotaisItens.reduce((acc, v) => acc + v, 0);

  if (itensPedido.length === 1) {
    const litros = parseMonetaryValue(itensPedido[0].quantidade);
    const totalItem = valorTotalPedido > 0
      ? Number(valorTotalPedido.toFixed(2))
      : Number(subtotaisItens[0].toFixed(2));
    const valorUnit = litros > 0 ? Number((totalItem / litros).toFixed(4)) : 0;
    return [{ litros, valorTotal: totalItem, valorUnitario: valorUnit }];
  }

  let acumulado = 0;
  return itensPedido.map((it, idx) => {
    const litros = parseMonetaryValue(it.quantidade);
    const isUltimo = idx === itensPedido.length - 1;
    let totalItem;
    if (valorTotalPedido > 0 && somaSubtotais > 0) {
      if (isUltimo) {
        totalItem = Number(Math.max(0, valorTotalPedido - acumulado).toFixed(2));
      } else {
        totalItem = Number(((valorTotalPedido * subtotaisItens[idx]) / somaSubtotais).toFixed(2));
        acumulado += totalItem;
      }
    } else {
      totalItem = Number(subtotaisItens[idx].toFixed(2));
    }
    const valorUnit = litros > 0 ? Number((totalItem / litros).toFixed(4)) : 0;
    return { litros, valorTotal: totalItem, valorUnitario: valorUnit };
  });
}

/**
 * Despacha pedido de combustível homologado e sincronizado na Omie para o módulo de Combustível:
 * 1) Avança o(s) pedido(s) na Omie para Etapa '20' (Faturamento pelo Fornecedor), sem chamar simular-nfe;
 * 2) Cria de forma idempotente e transacional os registros em entradas_combustivel com situacao = 'AGUARDANDO COMBUSTIVEL' e nota_fiscal = NULL;
 * 3) Atualiza a requisição para status_compras = 'aguardando_combustivel'.
 */
export async function despacharRequisicaoCombustivel({ db, reqId, io = null }) {
  const rowPre = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [reqId]);
  if (!rowPre) {
    throw new ErroNegocio(404, 'Requisição não encontrada.');
  }

  let reqPre = parseJsonSeguro(rowPre.dados_json);
  reqPre.id = rowPre.id;
  reqPre.status = rowPre.status || reqPre.status;
  reqPre.status_compras = rowPre.status_compras || reqPre.status_compras;

  if (String(reqPre.status || '').toLowerCase() === 'cancelado' || String(reqPre.status_compras || '').toLowerCase() === 'cancelado') {
    throw new ErroNegocio(409, 'Requisição cancelada não pode ser despachada.');
  }
  if (reqPre.eh_combustivel !== true) {
    throw new ErroNegocio(400, 'Esta rota aceita exclusivamente requisições marcadas como combustível (eh_combustivel = true).');
  }

  const pedidos = Array.isArray(reqPre.pedidos_omie) ? reqPre.pedidos_omie : [];
  if (pedidos.length === 0) {
    throw new ErroNegocio(400, 'Não é possível despachar: esta requisição não possui pedidos gerados na Omie.');
  }

  const invalidos = pedidos.filter(p => !isPedidoOmieValidoLocal(p));
  if (invalidos.length > 0) {
    throw new ErroNegocio(
      400,
      `Sincronização Omie pendente: todos os pedidos precisam de código válido na Omie antes de despachar para recebimento de combustível (${invalidos.map(p => p.numeroPedido || 'Sem código').join(', ')}).`
    );
  }

  await validarRequisicaoCombustivel({
    db,
    ehCombustivel: true,
    itens: reqPre.itens || [],
    tanqueDestino: reqPre.tanque_destino || reqPre.estoque_destino
  });

  // Carrega nomes de fornecedores antes de chamar Omie/transação
  const fornecedoresRows = await db.all(`SELECT codigo, razao_social, dados_json FROM fornecedores_omie`);
  const mapaFornecedores = new Map();
  for (const f of fornecedoresRows || []) {
    let df = parseJsonSeguro(f.dados_json);
    mapaFornecedores.set(String(f.codigo), df.nome_fantasia || f.razao_social || df.razao_social || 'FORNECEDOR');
  }

  // Passo externo: tenta avançar etapa na Omie para '20' (não-bloqueante caso a Omie rejeite cEtapa em cabecalho_alterar)
  for (const pedido of pedidos) {
    const idOmieParaAlterar = Number(pedido.nCodPed || 0);
    if (!idOmieParaAlterar) continue;
    try {
      const resultOmie = await omiePedidosService.alterarEtapaPedido(idOmieParaAlterar, '20');
      if (resultOmie?.erro) {
        console.warn(
          `[COMBUSTIVEL] Aviso não-bloqueante ao tentar avançar pedido ${pedido.numeroPedido} (ID Omie: ${idOmieParaAlterar}) para Etapa 20: ${resultOmie.mensagem || resultOmie.faultcode}`
        );
      }
    } catch (errOmie) {
      console.warn(
        `[COMBUSTIVEL] Aviso não-bloqueante ao tentar avançar pedido ${pedido.numeroPedido} (ID Omie: ${idOmieParaAlterar}) para Etapa 20:`,
        errOmie.message
      );
    }
  }

  const { resultado } = await executarOperacaoCombustivel(db, async (tx) => {
    const rowLock = await tx.get(`SELECT * FROM requisicoes WHERE id = ? FOR UPDATE`, [reqId]);
    if (!rowLock) throw new ErroNegocio(404, 'Requisição não encontrada.');

    let reqObj = parseJsonSeguro(rowLock.dados_json);
    reqObj.id = rowLock.id;
    reqObj.status = rowLock.status || reqObj.status;
    reqObj.status_compras = rowLock.status_compras || reqObj.status_compras;

    if (String(reqObj.status || '').toLowerCase() === 'cancelado' || String(reqObj.status_compras || '').toLowerCase() === 'cancelado') {
      throw new ErroNegocio(409, 'Requisição cancelada não pode ser despachada.');
    }

    const existentesRows = await tx.all(
      `SELECT id, pedido_omie_id, dados_json FROM entradas_combustivel WHERE requisicao_id = ?`,
      [String(reqId)]
    );

    const mapaExistentes = new Map();
    for (const rEx of existentesRows || []) {
      let djEx = parseJsonSeguro(rEx.dados_json);
      const chaveEx = djEx.chave_idempotencia || `${reqId}::${rEx.pedido_omie_id || ''}::${djEx.item_index ?? 0}::${djEx.codigo_produto_prd || ''}`;
      mapaExistentes.set(chaveEx, { id: rEx.id, ...djEx });
    }

    const entradasGeradas = [];
    const dataPedidoIso = reqObj.dataCriacao
      ? String(reqObj.dataCriacao).slice(0, 10)
      : (rowLock.data_criacao instanceof Date ? rowLock.data_criacao.toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10));

    for (const pedido of (reqObj.pedidos_omie || [])) {
      const pedidoOmieId = String(pedido.nCodPed || pedido.numeroPedido);
      const fornNome = mapaFornecedores.get(String(pedido.fornecedorId)) || pedido.fornecedorNome || 'FORNECEDOR';
      const itensPedido = Array.isArray(pedido.itens) && pedido.itens.length > 0
        ? pedido.itens
        : (reqObj.itens || []);
      const valoresRateados = calcularValoresRateadosPedido(pedido, itensPedido);

      for (let idx = 0; idx < itensPedido.length; idx++) {
        const itemPed = itensPedido[idx];
        const codPrd = String(itemPed.codigo || itemPed.codigo_item || '').trim().toUpperCase();
        const spec = obterEspecificacaoCombustivel(codPrd);
        if (!spec) {
          throw new ErroNegocio(400, `Item inválido "${itemPed.descricao || codPrd}" para despacho de combustível.`);
        }

        const itemReqCorresp = (reqObj.itens || []).find(ir =>
          String(ir.codigo || '').trim().toUpperCase() === codPrd
        ) || reqObj.itens?.[idx] || {};

        const tanqueDestino = normalizarTanqueCompraPermitido(
          itemReqCorresp.tanque_destino || itemReqCorresp.estoque_destino || reqObj.tanque_destino || reqObj.estoque_destino
        );
        if (!tanqueDestino) {
          throw new ErroNegocio(400, `Tanque de destino inválido para ${spec.rotulo}. Permitido apenas P YAMAVES ou ALMOXARIFADO.`);
        }

        const chaveIdempotencia = `${reqId}::${pedidoOmieId}::${idx}::${codPrd}`;
        if (mapaExistentes.has(chaveIdempotencia)) {
          entradasGeradas.push(mapaExistentes.get(chaveIdempotencia));
          continue;
        }

        const { litros, valorTotal, valorUnitario } = valoresRateados[idx];
        const entryId = crypto.randomUUID();

        const dadosEntrada = {
          id: entryId,
          requisicao_id: String(reqId),
          pedido_omie_id: pedidoOmieId,
          numero_pedido_omie: String(pedido.numeroPedido || ''),
          fornecedorId: pedido.fornecedorId || null,
          item_index: idx,
          codigo_produto_prd: codPrd,
          chave_idempotencia: chaveIdempotencia,
          data: dataPedidoIso,
          dataPedido: dataPedidoIso,
          prazoEntrega: reqObj.sugestaoEntrega || '',
          fornecedor: String(fornNome).toUpperCase(),
          produto: spec.tipo_combustivel,
          tipo_combustivel: spec.tipo_combustivel,
          quantidade: litros,
          quantidadeNf: litros,
          valorUn: valorUnitario,
          valorTotal: valorTotal.toFixed(2),
          notaFiscal: null,
          estoque: tanqueDestino,
          situacao: SITUACAO_AGUARDANDO,
          observacao: reqObj.observacao_solicitante || reqObj.observacoes || `Req. #${String(reqId).slice(-6)} / Pedido Omie ${pedido.numeroPedido || pedidoOmieId}`
        };

        await tx.run(
          `INSERT INTO entradas_combustivel (
             id, requisicao_id, pedido_omie_id, chave_nfe,
             fornecedor, tipo_combustivel, quantidade_litros, valor_total,
             data_entrada, nota_fiscal, valor_unitario, estoque_destino,
             situacao, observacao, dados_json
           ) VALUES (?, ?, ?, NULL, ?, ?, 0, ?, ?, NULL, ?, ?, ?, ?, ?)`,
          [
            entryId,
            String(reqId),
            pedidoOmieId,
            dadosEntrada.fornecedor,
            spec.tipo_combustivel,
            valorTotal,
            `${dataPedidoIso} 00:00:00`,
            valorUnitario,
            tanqueDestino,
            SITUACAO_AGUARDANDO,
            dadosEntrada.observacao,
            JSON.stringify(dadosEntrada)
          ]
        );

        entradasGeradas.push(dadosEntrada);
      }
    }

    reqObj.status_compras = 'aguardando_combustivel';
    reqObj.entradas_combustivel_ids = entradasGeradas.map(e => e.id);
    reqObj.historico_status = reqObj.historico_status || [];
    if (!reqObj.historico_status.some(h => h.status === 'aguardando_combustivel')) {
      reqObj.historico_status.push({ status: 'aguardando_combustivel', data: new Date().toISOString() });
    }

    await tx.run(
      `UPDATE requisicoes SET status_compras = ?, atualizado_em = NOW(), dados_json = ? WHERE id = ?`,
      ['aguardando_combustivel', JSON.stringify(reqObj), String(reqId)]
    );

    return { requisicao: reqObj, entradas: entradasGeradas };
  });

  if (io) {
    io.emit('combustivel_atualizado', {
      tipo: 'despacho_compras',
      requisicao_id: String(reqId),
      timestamp: Date.now()
    });
    io.emit('requisicoes_atualizadas');
    io.emit('produtos_atualizados');
    io.emit('recebimento_fiscal_atualizado');
    notificationService.notificarMudancaStatus(io, {
      tipo: 'requisicao',
      id: resultado.requisicao.id,
      novoStatus: 'aguardando_combustivel',
      mensagem: `Pedido de combustível #${String(reqId).slice(-6)} despachado para recebimento no Almoxarifado.`
    });
  }

  return resultado;
}

/**
 * Retroalimenta a requisição original quando o Almoxarifado confirma a carga em PUT /api/combustivel/entradas/:id.
 * Deve ser executada DENTRO da mesma transação SQL (tx) de atualização de entradas_combustivel.
 */
export async function sincronizarRecebimentoCombustivelNaRequisicao(tx, entradaRow, dadosAtualizados = {}) {
  const reqId = entradaRow?.requisicao_id || dadosAtualizados?.requisicao_id;
  if (!reqId) {
    return { requisicaoAtualizada: false };
  }

  const rowReq = await tx.get(`SELECT * FROM requisicoes WHERE id = ? FOR UPDATE`, [String(reqId)]);
  if (!rowReq) {
    return { requisicaoAtualizada: false };
  }

  let reqObj = parseJsonSeguro(rowReq.dados_json);

  const entradasDaReq = await tx.all(
    `SELECT * FROM entradas_combustivel WHERE requisicao_id = ?`,
    [String(reqId)]
  );

  const todasRecebidas = entradasDaReq.length > 0 && entradasDaReq.every(e => {
    const st = String(e.situacao || '').trim().toUpperCase();
    return st !== '' && st !== SITUACAO_AGUARDANDO;
  });

  const notaFiscalAtual = String(
    dadosAtualizados.notaFiscal || dadosAtualizados.nota_fiscal || entradaRow.nota_fiscal || ''
  ).trim();
  const chaveNfeLimpa = String(
    dadosAtualizados.chaveNfe || dadosAtualizados.chave_nfe || entradaRow.chave_nfe || ''
  ).replace(/\D/g, '');

  if (notaFiscalAtual) {
    reqObj.numeroNF = notaFiscalAtual;
    reqObj.nota_fiscal = notaFiscalAtual;
    reqObj.nota_fiscal_vinculada = {
      ...(reqObj.nota_fiscal_vinculada || {}),
      numero: notaFiscalAtual,
      numeroNF: notaFiscalAtual
    };
  }

  if (chaveNfeLimpa.length === 44) {
    reqObj.chaveNfe = chaveNfeLimpa;
    reqObj.nota_fiscal_vinculada = {
      ...(reqObj.nota_fiscal_vinculada || {}),
      chaveAcesso: chaveNfeLimpa
    };
  }

  if (Array.isArray(reqObj.pedidos_omie) && (notaFiscalAtual || chaveNfeLimpa.length === 44)) {
    const pedidoOmieIdAlvo = String(entradaRow.pedido_omie_id || dadosAtualizados.pedido_omie_id || '');
    reqObj.pedidos_omie = reqObj.pedidos_omie.map(p => {
      const idPed = String(p.nCodPed || p.numeroPedido || '');
      if (pedidoOmieIdAlvo && idPed && idPed !== pedidoOmieIdAlvo && reqObj.pedidos_omie.length > 1) {
        return p;
      }
      return {
        ...p,
        nota_fiscal_vinculada: {
          ...(p.nota_fiscal_vinculada || {}),
          ...(notaFiscalAtual ? { numero: notaFiscalAtual, numeroNF: notaFiscalAtual } : {}),
          ...(chaveNfeLimpa.length === 44 ? { chaveAcesso: chaveNfeLimpa } : {})
        }
      };
    });
  }

  const itensRecebidosMap = {};
  const cargasResumo = [];
  for (const ent of entradasDaReq) {
    let djEnt = parseJsonSeguro(ent.dados_json);
    const codPrd = djEnt.codigo_produto_prd || (String(ent.tipo_combustivel || '').toUpperCase().includes('ARLA') ? 'PRD06551' : 'PRD02931');
    const qtdConfirmada = parseMonetaryValue(ent.quantidade_litros ?? djEnt.quantidade);
    const stEnt = String(ent.situacao || '').trim().toUpperCase();
    if (stEnt && stEnt !== SITUACAO_AGUARDANDO) {
      itensRecebidosMap[codPrd] = Number(((itensRecebidosMap[codPrd] || 0) + qtdConfirmada).toFixed(3));
    }

    const conf = djEnt.conferencia || {};
    cargasResumo.push({
      entradaId: ent.id,
      codigo: codPrd,
      produto: ent.tipo_combustivel || djEnt.produto,
      estoque: ent.estoque_destino || djEnt.estoque,
      notaFiscal: ent.nota_fiscal || djEnt.notaFiscal || null,
      chaveNfe: ent.chave_nfe || djEnt.chaveNfe || null,
      quantidadeNf: parseMonetaryValue(djEnt.quantidadeNf ?? djEnt.quantidade),
      quantidadeRecebida: qtdConfirmada,
      diferencaLitros: conf.diferencaLitros !== undefined ? Number(conf.diferencaLitros) : 0,
      valorQuebra: conf.valorQuebra !== undefined ? Number(conf.valorQuebra) : 0,
      dataChegada: conf.dataChegada || (ent.data_entrada ? String(ent.data_entrada).slice(0, 10) : null),
      conferencia: Object.keys(conf).length > 0 ? conf : null
    });
  }

  const agoraIso = new Date().toISOString();
  reqObj.recebimentoFisico = {
    ...(reqObj.recebimentoFisico || {}),
    tipo: 'combustivel',
    data: agoraIso,
    isParcial: !todasRecebidas,
    numeroNF: notaFiscalAtual || reqObj.numeroNF || '',
    chaveNfe: (chaveNfeLimpa.length === 44 ? chaveNfeLimpa : reqObj.chaveNfe) || '',
    itensRecebidos: itensRecebidosMap,
    cargas: cargasResumo
  };

  if (todasRecebidas) {
    reqObj.temConferenciaFisica = true;
    reqObj.dataRecebimentoFisico = agoraIso;
    reqObj.status_compras = 'entregue';
    reqObj.historico_status = reqObj.historico_status || [];
    reqObj.historico_status.push({
      status: 'entregue',
      acao: 'recebimento_combustivel',
      notaFiscal: notaFiscalAtual || null,
      data: agoraIso
    });
  }

  const novoStatusCompras = reqObj.status_compras || rowReq.status_compras;
  await tx.run(
    `UPDATE requisicoes SET status_compras = ?, atualizado_em = NOW(), dados_json = ? WHERE id = ?`,
    [novoStatusCompras, JSON.stringify(reqObj), String(reqId)]
  );

  return {
    requisicaoAtualizada: true,
    reqId: String(reqId),
    todasRecebidas,
    novoStatusCompras
  };
}
