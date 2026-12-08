export const CAPACIDADES_FIXAS = {
  'Cento': 100,
  'CENT': 100,
  'Milheiro': 1000,
  'MIL': 1000,
  'Dúzia': 12,
  'DUZ': 12,
  'Par': 2,
  'PAR': 2,
  'Container IBC': 1000,
  'IBC': 1000,
  'Tonelada': 1000,
  'TON': 1000
};

export const UNITARIOS_SIMPLES = [
  'Unidade', 'Peça', 'Peca', 'Litro', 'Metro', 'Quilo',
  'UN', 'UND', 'UNI', 'UNID', 'PC', 'PÇ', 'PCA',
  'L', 'LT', 'M', 'MT', 'KG'
];

export function isItemOcultoOrcamento(item) {
  return Boolean(item?.oculto || item?.oculto_orcamento);
}

/**
 * Particiona os itens no envio à Diretoria: mantém na mãe apenas os itens ativos e
 * gera uma requisição filha em 'em_orcamento' com os itens pendentes (oculto: true),
 * preservando metadados e cotações parciais, zerando frete e campos de aprovação/pedido.
 */
export function prepararDesmembramentoRequisicao({
  idMae,
  dadosMae = {},
  payloadItens = null,
  compradorNome = 'Comprador (Suprimentos)',
  agora = new Date().toISOString(),
  sequenciaFamilia = null,
  novoIdFilha = null
}) {
  const itensDb = Array.isArray(dadosMae.itens) ? dadosMae.itens : [];
  const mapaItensDb = new Map();
  itensDb.forEach((it) => {
    if (it?.codigo) mapaItensDb.set(`COD:${String(it.codigo)}`, it);
    if (it?.id) mapaItensDb.set(`ID:${String(it.id)}`, it);
  });

  let listaConsolidada = [];
  if (Array.isArray(payloadItens) && payloadItens.length > 0) {
    const vistos = new Set();
    listaConsolidada = payloadItens.map((itPayload) => {
      if (itPayload?.codigo) vistos.add(`COD:${String(itPayload.codigo)}`);
      if (itPayload?.id) vistos.add(`ID:${String(itPayload.id)}`);
      const existente = (itPayload?.codigo && mapaItensDb.get(`COD:${String(itPayload.codigo)}`))
        || (itPayload?.id && mapaItensDb.get(`ID:${String(itPayload.id)}`))
        || null;
      const estaOculto = isItemOcultoOrcamento(itPayload) || isItemOcultoOrcamento(existente);
      if (estaOculto && itPayload?.oculto === undefined && itPayload?.oculto_orcamento === undefined) {
        return {
          ...itPayload,
          oculto: true,
          oculto_orcamento: true,
          ...(existente?.ocultado_em ? { ocultado_em: existente.ocultado_em } : {}),
          ...(existente?.ocultado_por ? { ocultado_por: existente.ocultado_por } : {})
        };
      }
      return itPayload;
    });

    itensDb.forEach((itExist) => {
      const temCod = itExist?.codigo && vistos.has(`COD:${String(itExist.codigo)}`);
      const temId = itExist?.id && vistos.has(`ID:${String(itExist.id)}`);
      if (!temCod && !temId) {
        listaConsolidada.push(itExist);
      }
    });
  } else {
    listaConsolidada = itensDb.map((it) => ({ ...it }));
  }

  const itensAtivos = listaConsolidada.filter((it) => it && !isItemOcultoOrcamento(it));
  const itensOcultos = listaConsolidada.filter((it) => it && isItemOcultoOrcamento(it));

  if (itensOcultos.length === 0) {
    return {
      possuiDesmembramento: false,
      itensAtivos,
      itensOcultos: [],
      dadosMaeAtualizado: { ...dadosMae, itens: itensAtivos },
      requisicaoFilha: null
    };
  }

  if (itensAtivos.length === 0) {
    throw new Error('Não é possível enviar para a Diretoria porque todas as peças estão pendentes. Reexiba ao menos 1 peça.');
  }

  const idMaeStr = String(idMae);
  const raizId = String(dadosMae.requisicao_raiz_id || idMaeStr);
  const seqCalculada = Number(sequenciaFamilia) >= 2
    ? Number(sequenciaFamilia)
    : ((Array.isArray(dadosMae.desmembrada_para_ids) ? dadosMae.desmembrada_para_ids.length : 0) + 2);

  let filhaId = novoIdFilha ? String(novoIdFilha) : String(Date.now());
  if (filhaId === idMaeStr) {
    const numId = Number(filhaId);
    filhaId = Number.isFinite(numId) ? String(numId + 1) : `${filhaId}1`;
  }

  const codigoDesmembramento = `#${raizId.slice(-6)}-P${seqCalculada}`;
  const itensFilha = itensOcultos.map((it) => {
    const copia = { ...it };
    delete copia.oculto;
    delete copia.oculto_orcamento;
    delete copia.ocultado_em;
    delete copia.ocultado_por;
    return copia;
  });

  const statusBase = (dadosMae.status && !['cancelado', 'finalizado', 'concluido', 'entregue'].includes(String(dadosMae.status).toLowerCase()))
    ? dadosMae.status
    : 'pendente';

  const obsOriginal = dadosMae.observacao_solicitante || dadosMae.observacoes || dadosMae.justificativa || '';
  const textosCotacoesFilha = {};
  if (dadosMae.textosCotacoes && typeof dadosMae.textosCotacoes === 'object') {
    Object.entries(dadosMae.textosCotacoes).forEach(([k, v]) => {
      const partes = String(k).split('_');
      const fornSuffix = partes.length > 1 ? partes.slice(1).join('_') : k;
      textosCotacoesFilha[`${filhaId}_${fornSuffix}`] = v;
    });
  }

  const requisicaoFilha = {
    id: filhaId,
    dataCriacao: agora,
    status: statusBase,
    status_compras: 'em_orcamento',
    tipo: dadosMae.tipo || 'reposicao',
    origem: dadosMae.origem || 'almoxarifado',
    solicitante: dadosMae.solicitante || 'Almoxarifado',
    usuarioCriacao: dadosMae.usuarioCriacao || dadosMae.criadoPor || 'Almoxarifado',
    criadoPor: dadosMae.criadoPor || dadosMae.usuarioCriacao || 'Almoxarifado',
    departamento: dadosMae.departamento || dadosMae.centroCusto || '',
    centroCusto: dadosMae.centroCusto || dadosMae.departamento || '',
    ...(dadosMae.setor ? { setor: dadosMae.setor } : {}),
    ...(dadosMae.localEstoque ? { localEstoque: dadosMae.localEstoque } : {}),
    ...(dadosMae.entregador ? { entregador: dadosMae.entregador } : {}),
    ...(dadosMae.numeroOS ? { numeroOS: dadosMae.numeroOS } : {}),
    ...(dadosMae.nomeProjeto ? { nomeProjeto: dadosMae.nomeProjeto } : {}),
    ...(dadosMae.projetoDestino ? { projetoDestino: dadosMae.projetoDestino } : {}),
    ...(dadosMae.codigoProjetoOmie ? { codigoProjetoOmie: dadosMae.codigoProjetoOmie } : {}),
    ...(dadosMae.codigoDepartamentoOmie ? { codigoDepartamentoOmie: dadosMae.codigoDepartamentoOmie } : {}),
    ...(dadosMae.codigoVendedorOmie ? { codigoVendedorOmie: dadosMae.codigoVendedorOmie } : {}),
    ...(dadosMae.codigoClienteOmie ? { codigoClienteOmie: dadosMae.codigoClienteOmie } : {}),
    categoriaCompra: dadosMae.categoriaCompra || 'Reposição de Estoque',
    urgencia: (dadosMae.urgencia || dadosMae.prioridade || 'NORMAL').toUpperCase(),
    prioridade: (dadosMae.prioridade || dadosMae.urgencia || 'NORMAL').toUpperCase(),
    ...(dadosMae.sugestaoEntrega ? { sugestaoEntrega: dadosMae.sugestaoEntrega } : {}),
    ...(dadosMae.dataPedidoAlmoxarifado ? { dataPedidoAlmoxarifado: dadosMae.dataPedidoAlmoxarifado } : {}),
    observacao_solicitante: obsOriginal,
    observacoes: obsOriginal,
    justificativa: obsOriginal,
    fornecedores_desmarcados: Array.isArray(dadosMae.fornecedores_desmarcados)
      ? dadosMae.fornecedores_desmarcados.map((idF) => String(idF))
      : [],
    ...(Object.keys(textosCotacoesFilha).length > 0 ? { textosCotacoes: textosCotacoesFilha } : {}),
    itens: itensFilha,
    fretes_por_fornecedor: {},
    tipos_frete_por_fornecedor: {},
    descontos_por_fornecedor: {},
    vencedores_pre_aprovados: {},
    vencedores: {},
    valor_total_orcado: 0,
    valorEstimado: 0,
    observacao_envio_diretoria: '',
    status_aprovacao_diretoria: null,
    assinatura_diretoria: null,
    diretor_aprovador: null,
    data_aprovacao_diretoria: null,
    data_envio_diretoria: null,
    motivo_rejeicao_diretoria: null,
    ultima_rejeicao: null,
    solicitacao_destravamento: null,
    historico_deliberacoes: [],
    historico_aprovacoes: [],
    pedidos_omie: [],
    nota_fiscal_vinculada: null,
    mapeamento_nfe: null,
    mapeamento_concluido: false,
    divergencia: null,
    remessa_omie: null,
    requisicao_origem_id: idMaeStr,
    requisicao_raiz_id: raizId,
    numero_origem: idMaeStr.slice(-6),
    numero_raiz: raizId.slice(-6),
    sequencia_desmembramento: seqCalculada,
    codigo_desmembramento: codigoDesmembramento,
    origem_desmembramento: true,
    data_desmembramento: agora,
    historico_status: [
      {
        status: 'em_orcamento',
        data: agora,
        origem: 'desmembramento',
        requisicaoOrigemId: idMaeStr,
        codigoDesmembramento
      }
    ]
  };

  const codigosAtivosSet = new Set(
    itensAtivos.flatMap((it) => [it.codigo, it.id].filter(Boolean).map((v) => String(v)))
  );
  const vencedoresLimpos = {};
  Object.entries(dadosMae.vencedores_pre_aprovados || {}).forEach(([k, v]) => {
    if (codigosAtivosSet.has(String(k))) {
      vencedoresLimpos[k] = v;
    }
  });

  const desmembradasExistentes = Array.isArray(dadosMae.desmembrada_para_ids)
    ? [...dadosMae.desmembrada_para_ids]
    : [];
  desmembradasExistentes.push({
    id: filhaId,
    codigoCurto: filhaId.slice(-6),
    codigo_desmembramento: codigoDesmembramento,
    sequencia: seqCalculada,
    data: agora,
    qtdItens: itensFilha.length,
    itensCodigos: itensFilha.map((i) => i.codigo).filter(Boolean)
  });

  const histDesmExistente = Array.isArray(dadosMae.desmembramentos_historico)
    ? [...dadosMae.desmembramentos_historico]
    : [];
  histDesmExistente.push({
    data: agora,
    usuario: compradorNome || 'Comprador (Suprimentos)',
    filhaId,
    codigo_desmembramento: codigoDesmembramento,
    qtdItens: itensFilha.length,
    itens: itensFilha.map((i) => ({
      codigo: i.codigo,
      descricao: i.descricao,
      quantidade: i.quantidade
    }))
  });

  return {
    possuiDesmembramento: true,
    itensAtivos,
    itensOcultos,
    dadosMaeAtualizado: {
      ...dadosMae,
      itens: itensAtivos,
      vencedores_pre_aprovados: vencedoresLimpos,
      desmembrada_para_ids: desmembradasExistentes,
      desmembramentos_historico: histDesmExistente
    },
    requisicaoFilha
  };
}

export function normalizarDescontoGlobal(entry) {
  if (typeof entry === 'number') {
    const val = Math.max(0, Math.min(100, Number(entry) || 0));
    return { tipo: 'percentual', valor: Number(val.toFixed(4)) };
  }
  if (!entry || typeof entry !== 'object') {
    return { tipo: 'percentual', valor: 0 };
  }
  const tipo = String(entry.tipo || '').trim().toLowerCase() === 'valor' ? 'valor' : 'percentual';
  const bruto = Math.max(0, Number(entry.valor) || 0);
  const valor = tipo === 'percentual'
    ? Number(Math.min(100, bruto).toFixed(4))
    : Number(bruto.toFixed(2));
  return { tipo, valor };
}

export function extrairDescontosLinhaCotacao(cot) {
  const tipoRaw = String(cot?.tipoDesconto || '').trim().toLowerCase();
  const descPct = tipoRaw === 'valor'
    ? 0
    : Math.max(0, Math.min(100, Number(cot?.desconto) || 0));
  const descValor = tipoRaw === 'percentual'
    ? 0
    : Math.max(0, Number(cot?.valorDesconto) || 0);
  const descGeralPct = Math.max(0, Math.min(100, Number(cot?.descontoGeral) || 0));
  const tipoResolvido = tipoRaw === 'valor' || (descValor > 0 && descPct === 0)
    ? 'valor'
    : (descPct > 0 || tipoRaw === 'percentual' ? 'percentual' : '');
  return { tipoDesconto: tipoResolvido, descPct, descValor, descGeralPct };
}

/**
 * Calcula o valor total consolidado dos itens ativos (não ocultos) com vencedor
 * selecionado + descontos + impostos + fretes dos fornecedores vencedores (mesma fórmula de cotacoesHelper.js).
 */
export function calcularValorTotalOrcamentoAtivo(reqObj) {
  if (!reqObj || typeof reqObj !== 'object') return 0;
  const itens = Array.isArray(reqObj.itens) ? reqObj.itens : [];
  const vencedoresMap = reqObj.vencedores_pre_aprovados || reqObj.vencedores || {};
  const desmarcadosSet = new Set((reqObj.fornecedores_desmarcados || []).map((idF) => String(idF)));
  const fretesMap = reqObj.fretes_por_fornecedor || {};
  const descontosMap = reqObj.descontos_por_fornecedor || {};

  let totalProdutos = 0;
  let totalImpostos = 0;
  const fornecedoresVencedoresSet = new Set();
  const produtosAposDescItemPorForn = {};

  for (const item of itens) {
    if (!item || isItemOcultoOrcamento(item)) continue;
    const vencedorId = vencedoresMap?.[item.codigo] ?? vencedoresMap?.[item.id];
    if (!vencedorId) continue;
    const cot = (item.cotacoes || []).find((c) => c && String(c.id) === String(vencedorId));
    if (!cot || Number(cot.valorUnitario || 0) <= 0) continue;
    const fornId = String(cot.fornecedorId || cot.fornecedor || '');
    if (fornId && desmarcadosSet.has(fornId)) continue;

    const temConfigRoot = fornId && descontosMap && Object.prototype.hasOwnProperty.call(descontosMap, fornId);
    const cfgGlobal = temConfigRoot ? normalizarDescontoGlobal(descontosMap[fornId]) : null;
    const cotEfetiva = temConfigRoot
      ? { ...cot, descontoGeral: cfgGlobal.tipo === 'percentual' ? cfgGlobal.valor : 0 }
      : cot;

    const { descPct, descValor, descGeralPct } = extrairDescontosLinhaCotacao(cotEfetiva);
    const valorIpi = Number(cotEfetiva.valorIpi ?? cotEfetiva.valor_ipi ?? 0) || 0;
    const valorSt = Number(cotEfetiva.valorSt ?? cotEfetiva.valor_st ?? 0) || 0;
    const impostoLinha = valorIpi + valorSt;

    let subProd = 0;
    let aposDescItem = 0;
    if (Number(cotEfetiva.valorTotal) > 0 && descPct === 0 && descValor === 0 && descGeralPct === 0) {
      subProd = Math.max(0, Number(cotEfetiva.valorTotal) - impostoLinha);
      aposDescItem = subProd;
    } else {
      const tipo = cotEfetiva.tipoUnidade || 'Unidade';
      const qtdPedida = Number(item.quantidade) || 1;
      const ehUnit = isTipoUnitarioSimples(tipo);
      const cap = ehUnit ? 1 : obterCapacidadeEfetiva(tipo, cotEfetiva.quantidadePacote);
      const qtdComprar = Number(cotEfetiva.quantidadeCotada) > 0
        ? Number(cotEfetiva.quantidadeCotada)
        : (ehUnit ? qtdPedida : Math.ceil(qtdPedida / (cap > 0 ? cap : 1)));
      const baseItem = Number(cotEfetiva.valorUnitario) * qtdComprar;
      aposDescItem = Math.max(0, baseItem * (1 - descPct / 100) - descValor);
      subProd = Math.max(0, aposDescItem * (1 - descGeralPct / 100));
    }

    totalProdutos += subProd;
    totalImpostos += impostoLinha;
    if (fornId) {
      fornecedoresVencedoresSet.add(fornId);
      produtosAposDescItemPorForn[fornId] = (produtosAposDescItemPorForn[fornId] || 0) + aposDescItem;
    }
  }

  let totalFrete = 0;
  for (const fKey of fornecedoresVencedoresSet) {
    totalFrete += Math.max(0, Number(fretesMap?.[fKey] || 0) || 0);
    if (descontosMap && Object.prototype.hasOwnProperty.call(descontosMap, fKey)) {
      const dg = normalizarDescontoGlobal(descontosMap[fKey]);
      if (dg.tipo === 'valor' && dg.valor > 0) {
        const baseForn = Number((produtosAposDescItemPorForn[fKey] || 0).toFixed(2));
        const descForn = Number(Math.min(dg.valor, baseForn).toFixed(2));
        totalProdutos = Math.max(0, totalProdutos - descForn);
      }
    }
  }

  return Number((totalProdutos + totalImpostos + totalFrete).toFixed(2));
}

/**
 * Verifica se o tipo comercial corresponde a unidade simples (proporção 1:1 com a base).
 */
export function isTipoUnitarioSimples(tipo) {
  if (!tipo) return true;
  const t = String(tipo).trim().toLowerCase();
  return UNITARIOS_SIMPLES.some((u) => u.toLowerCase() === t);
}

/**
 * Resolve a capacidade efetiva da embalagem a partir do catálogo fixo ou quantidadePacote informada.
 */
export function obterCapacidadeEfetiva(tipo, quantidadePacote) {
  const tipoTrim = String(tipo || '').trim();
  if (tipoTrim) {
    if (CAPACIDADES_FIXAS[tipoTrim]) return CAPACIDADES_FIXAS[tipoTrim];
    const matchKey = Object.keys(CAPACIDADES_FIXAS).find(
      (k) => k.toLowerCase() === tipoTrim.toLowerCase()
    );
    if (matchKey) return CAPACIDADES_FIXAS[matchKey];
  }
  const qtd = Number(quantidadePacote);
  return qtd > 0 ? qtd : 1;
}

/**
 * Monta o objeto de cotação normalizado enviado pelo fornecedor no Portal Externo,
 * aplicando desconto geral apenas sobre produtos, somando IPI/ST e detectando entrega parcial
 * considerando a capacidade da embalagem (qtdAtendida < item.quantidade).
 */
export function montarCotacaoPortalItem({
  item,
  precoFornecedor,
  fornId,
  tipoDescontoGeral = 'percentual',
  descontoGeral = 0,
  condicaoPagamento = '',
  index = 0,
  timestamp = Date.now(),
  dataIso = new Date().toISOString()
}) {
  const tipo = String(precoFornecedor.tipoUnidade || 'Unidade').trim() || 'Unidade';
  const ehUnitario = isTipoUnitarioSimples(tipo);
  const capacidade = ehUnitario ? 1 : obterCapacidadeEfetiva(tipo, precoFornecedor.quantidadePacote);
  const qtdPedida = Number(item?.quantidade) > 0 ? Number(item.quantidade) : 1;
  const qtdNecessaria = ehUnitario
    ? qtdPedida
    : Math.ceil(qtdPedida / (capacidade > 0 ? capacidade : 1));

  const qtdInformada =
    precoFornecedor.quantidadeCotada !== undefined && precoFornecedor.quantidadeCotada !== ''
      ? Number(precoFornecedor.quantidadeCotada)
      : 0;
  const qtdAtendidaInformada = qtdInformada > 0 ? (ehUnitario ? qtdInformada : qtdInformada * capacidade) : 0;
  const ehParcialPorCapacidade = qtdInformada > 0 && qtdAtendidaInformada < qtdPedida;
  const temQtdMenorFlag = Boolean(precoFornecedor.temQtdMenor) && qtdInformada > 0 && qtdAtendidaInformada < qtdPedida;
  const isParcial = temQtdMenorFlag || ehParcialPorCapacidade;

  const qtdCotadaNum = isParcial ? qtdInformada : '';
  const qtdEfetiva = isParcial
    ? qtdInformada
    : (Number(precoFornecedor.quantidadeEmbalagens) > 0 ? Number(precoFornecedor.quantidadeEmbalagens) : qtdNecessaria);

  const precoUnit = Math.max(0, Number(precoFornecedor.valorUnitario) || 0);
  const tipoDescRaw = String(precoFornecedor.tipoDesconto || '').trim().toLowerCase();
  const descPctItem = tipoDescRaw === 'valor'
    ? 0
    : Math.max(0, Math.min(100, Number(precoFornecedor.desconto) || 0));
  const descValItem = tipoDescRaw === 'percentual'
    ? 0
    : Math.max(0, Number(precoFornecedor.valorDesconto) || 0);
  const tipoDescontoItemFinal = descValItem > 0 ? 'valor' : (descPctItem > 0 ? 'percentual' : '');

  const descGeralPct = String(tipoDescontoGeral || '').trim().toLowerCase() === 'valor'
    ? 0
    : Math.max(0, Math.min(100, Number(descontoGeral) || 0));
  const valorIpi = Math.max(0, Number(precoFornecedor.valorIpi ?? precoFornecedor.valor_ipi ?? 0) || 0);
  const valorSt = Math.max(0, Number(precoFornecedor.valorSt ?? precoFornecedor.valor_st ?? 0) || 0);
  const valorImposto = Number((valorIpi + valorSt).toFixed(2));

  // Regra SKILL.md / calcularSubtotalOpcao: desconto por item (% / R$) e desconto geral (%) incidem apenas nos produtos, nunca sobre IPI/ST
  const baseItem = precoUnit * qtdEfetiva;
  const aposDescItem = Math.max(0, baseItem * (1 - descPctItem / 100) - descValItem);
  const subtotalProdutos = Math.max(0, aposDescItem * (1 - descGeralPct / 100));
  const subtotalCalculado = subtotalProdutos + valorIpi + valorSt;

  const codigoForn = String(precoFornecedor.codigoFornecedor || '').trim();
  const descForn = String(precoFornecedor.descricaoFornecedor || '').trim();
  const condPgto = String(precoFornecedor.condicaoPagamento || condicaoPagamento || '').trim();

  return {
    id: `${timestamp}_${index}`,
    fornecedorId: fornId,
    valorUnitario: precoFornecedor.valorUnitario,
    quantidadeCotada: qtdCotadaNum,
    quantidadeEmbalagens: qtdEfetiva,
    valorIpi: Number(valorIpi.toFixed(2)),
    valorSt: Number(valorSt.toFixed(2)),
    valorImposto,
    valorTotal: subtotalCalculado > 0 ? subtotalCalculado.toFixed(2) : '',
    previsaoDias: precoFornecedor.previsaoDias,
    marca: String(precoFornecedor.marca || '').trim(),
    ...(codigoForn ? { codigoFornecedor: codigoForn } : {}),
    ...(descForn ? { descricaoFornecedor: descForn } : {}),
    ...(condPgto ? { condicaoPagamento: condPgto } : {}),
    tipoUnidade: tipo,
    quantidadePacote: ehUnitario ? '' : (precoFornecedor.quantidadePacote || (capacidade > 1 ? capacidade : '')),
    tipoDesconto: tipoDescontoItemFinal,
    desconto: Number(descPctItem.toFixed(4)),
    valorDesconto: Number(descValItem.toFixed(2)),
    descontoGeral: Number(descGeralPct.toFixed(4)),
    origem: 'portal',
    dataCotacao: dataIso
  };
}

/**
 * Aplica as cotações e metadados globais (desconto global, frete, tipoFrete, condição de pagamento)
 * enviados pelo Portal Externo diretamente sobre o objeto de requisição.
 */
export function aplicarCotacaoExternaNaRequisicao({
  requisicao,
  fornId,
  cotacoes = {},
  tipoDescontoGeral = 'percentual',
  descontoGeral = 0,
  valorDescontoGeral = 0,
  valorFrete = 0,
  tipoFrete = '',
  condicaoPagamento = '',
  timestamp = Date.now(),
  dataIso = new Date().toISOString()
}) {
  if (!requisicao) return requisicao;
  const fornKey = String(fornId);

  const tipoDescGeralRaw = String(tipoDescontoGeral || '').trim().toLowerCase();
  const isDescGeralValor = tipoDescGeralRaw === 'valor' || (Number(valorDescontoGeral) > 0 && !(Number(descontoGeral) > 0) && tipoDescGeralRaw !== 'percentual');
  const cfgDescGeral = isDescGeralValor
    ? { tipo: 'valor', valor: Number(Math.max(0, Number(valorDescontoGeral || descontoGeral) || 0).toFixed(2)) }
    : { tipo: 'percentual', valor: Number(Math.max(0, Math.min(100, Number(descontoGeral || valorDescontoGeral) || 0)).toFixed(4)) };

  requisicao.itens = (requisicao.itens || []).map((item, idx) => {
    if (!item || isItemOcultoOrcamento(item)) return item;
    const precoFornecedor = cotacoes?.[item.codigo];
    if (!precoFornecedor) return item;

    const listaCotacoes = Array.isArray(item.cotacoes) ? [...item.cotacoes] : [];
    const cotIndex = listaCotacoes.findIndex((c) => String(c.fornecedorId) === fornKey);

    const novaCotacao = montarCotacaoPortalItem({
      item,
      precoFornecedor,
      fornId,
      tipoDescontoGeral: cfgDescGeral.tipo,
      descontoGeral: cfgDescGeral.tipo === 'percentual' ? cfgDescGeral.valor : 0,
      condicaoPagamento,
      index: idx,
      timestamp,
      dataIso
    });

    if (cotIndex !== -1) {
      const cotAnterior = listaCotacoes[cotIndex] || {};
      listaCotacoes[cotIndex] = {
        ...cotAnterior,
        ...novaCotacao,
        id: cotAnterior.id || novaCotacao.id,
        ...(cotAnterior.codigoFornecedor && !novaCotacao.codigoFornecedor ? { codigoFornecedor: cotAnterior.codigoFornecedor } : {}),
        ...(cotAnterior.descricaoFornecedor && !novaCotacao.descricaoFornecedor ? { descricaoFornecedor: cotAnterior.descricaoFornecedor } : {}),
        ...(cotAnterior.valorHistoricoReferencia !== undefined ? { valorHistoricoReferencia: cotAnterior.valorHistoricoReferencia } : {}),
        ...(cotAnterior.dataCompra !== undefined ? { dataCompra: cotAnterior.dataCompra } : {}),
        ...(cotAnterior.numeroPedidoOmie !== undefined ? { numeroPedidoOmie: cotAnterior.numeroPedidoOmie } : {}),
        ...(cotAnterior.isUltimaCompra !== undefined ? { isUltimaCompra: cotAnterior.isUltimaCompra } : {})
      };
    } else {
      listaCotacoes.push(novaCotacao);
    }

    return { ...item, cotacoes: listaCotacoes };
  });

  const descontosAtualizados = { ...(requisicao.descontos_por_fornecedor || {}) };
  if (cfgDescGeral.valor > 0) {
    descontosAtualizados[fornKey] = cfgDescGeral;
  } else {
    delete descontosAtualizados[fornKey];
  }
  requisicao.descontos_por_fornecedor = descontosAtualizados;

  const freteNum = Math.max(0, Number(valorFrete) || 0);
  const fretesAtualizados = { ...(requisicao.fretes_por_fornecedor || {}) };
  if (freteNum > 0) {
    fretesAtualizados[fornKey] = Number(freteNum.toFixed(2));
  } else {
    delete fretesAtualizados[fornKey];
  }
  requisicao.fretes_por_fornecedor = fretesAtualizados;

  const tipoFreteNorm = ['CIF', 'FOB'].includes(String(tipoFrete || '').trim().toUpperCase())
    ? String(tipoFrete).trim().toUpperCase()
    : '';
  const tiposFreteAtualizados = { ...(requisicao.tipos_frete_por_fornecedor || {}) };
  if (tipoFreteNorm) {
    tiposFreteAtualizados[fornKey] = tipoFreteNorm;
  } else {
    delete tiposFreteAtualizados[fornKey];
  }
  requisicao.tipos_frete_por_fornecedor = tiposFreteAtualizados;

  return requisicao;
}

/**
 * Aplica descontos por item (% e R$) e rateia proporcionalmente um eventual Desconto Global em R$
 * entre os itens vencedores ativos de um fornecedor, ajustando centavos residuais no item de maior
 * base para que a soma enviada à Omie (nQtde * nValUnit) feche exatamente com totalProdutosLiquido.
 *
 * @param {Array<Object>} itensBaseForn - Lista de { itemReq, cotacaoVencedora, codigo_item, codigo_produto, nCodProd, codigo, descricao, unidade, ncm, codigo_fornecedor, descricao_fornecedor, quantidade, valorUnitarioBase, isEmbalagem, pacotesNecessarios, capacidadeEfetiva, valor_ipi, valor_st, valor_imposto }
 * @param {Object} descontosPorFornecedor - Mapa reqObj.descontos_por_fornecedor
 * @param {string|number} fornecedorId
 */
export function prepararItensPedidoComDescontosFornecedor(itensBaseForn = [], descontosPorFornecedor = {}, fornecedorId = '') {
  const lista = Array.isArray(itensBaseForn) ? itensBaseForn : [];
  if (lista.length === 0) {
    return {
      itens: [],
      valorProdutosBruto: 0,
      valorDescontoItem: 0,
      valorDescontoGeral: 0,
      valorDescontos: 0,
      valorProdutos: 0,
      descontoGlobalConfig: { tipo: 'percentual', valor: 0 }
    };
  }

  const fornKey = String(fornecedorId || '');
  const hasRootConfig = Boolean(
    fornKey &&
    descontosPorFornecedor &&
    typeof descontosPorFornecedor === 'object' &&
    Object.prototype.hasOwnProperty.call(descontosPorFornecedor, fornKey)
  );

  let descGlobalCfg;
  if (hasRootConfig) {
    descGlobalCfg = normalizarDescontoGlobal(descontosPorFornecedor[fornKey]);
  } else {
    let maxPct = 0;
    for (const entry of lista) {
      const pct = Math.max(0, Math.min(100, Number(entry?.cotacaoVencedora?.descontoGeral) || 0));
      if (pct > maxPct) maxPct = pct;
    }
    descGlobalCfg = { tipo: 'percentual', valor: Number(maxPct.toFixed(4)) };
  }

  // 1) Calcula base bruta e após desconto de item linha a linha
  const linhasPreparadas = lista.map((entry) => {
    const qtdComprar = Number(entry.quantidade) > 0 ? Number(entry.quantidade) : 1;
    const valorUnitBase = Number(entry.valorUnitarioBase) || 0;
    const { descPct, descValor } = extrairDescontosLinhaCotacao(entry.cotacaoVencedora);

    const baseRaw = valorUnitBase * qtdComprar;
    const aposDescItemRaw = Math.max(0, baseRaw * (1 - descPct / 100) - descValor);
    const valorProdutosBrutoLinha = Number(baseRaw.toFixed(2));
    const aposDescItemLinha = Number(aposDescItemRaw.toFixed(2));
    const valorDescItemLinha = Number(Math.max(0, valorProdutosBrutoLinha - aposDescItemLinha).toFixed(2));

    return {
      entry,
      qtdComprar,
      descPct,
      descValor,
      valorProdutosBrutoLinha,
      aposDescItemRaw,
      aposDescItemLinha,
      valorDescItemLinha
    };
  });

  const valorProdutosBrutoTotal = Number(
    linhasPreparadas.reduce((acc, l) => acc + l.valorProdutosBrutoLinha, 0).toFixed(2)
  );
  const valorDescontoItemTotal = Number(
    linhasPreparadas.reduce((acc, l) => acc + l.valorDescItemLinha, 0).toFixed(2)
  );
  const totalAposDescItem = Number(
    linhasPreparadas.reduce((acc, l) => acc + l.aposDescItemLinha, 0).toFixed(2)
  );

  // 2) Calcula e distribui desconto global (% ou rateio proporcional em R$ com ajuste de centavos)
  const descGeralPorLinha = new Array(linhasPreparadas.length).fill(0);
  const liquidoPorLinha = new Array(linhasPreparadas.length).fill(0);
  let valorDescontoGeralTotal = 0;

  if (descGlobalCfg.tipo === 'valor' && descGlobalCfg.valor > 0 && totalAposDescItem > 0) {
    valorDescontoGeralTotal = Number(Math.min(descGlobalCfg.valor, totalAposDescItem).toFixed(2));
    const descTotalCents = Math.round(valorDescontoGeralTotal * 100);
    const capsCents = linhasPreparadas.map(l => Math.round(l.aposDescItemLinha * 100));
    const rateioCents = linhasPreparadas.map((l, idx) => {
      const share = Math.floor((l.aposDescItemLinha / totalAposDescItem) * descTotalCents);
      return Math.min(capsCents[idx], Math.max(0, share));
    });

    let residualCents = descTotalCents - rateioCents.reduce((a, b) => a + b, 0);
    if (residualCents !== 0) {
      // Ordena índices por maior valor líquido para absorver centavos residuais sem negativar nenhum item
      const indicesOrdenados = linhasPreparadas
        .map((l, idx) => ({ idx, val: capsCents[idx] }))
        .sort((a, b) => b.val - a.val);

      for (const { idx } of indicesOrdenados) {
        if (residualCents === 0) break;
        if (residualCents > 0) {
          const folga = capsCents[idx] - rateioCents[idx];
          const add = Math.min(folga, residualCents);
          rateioCents[idx] += add;
          residualCents -= add;
        } else {
          const subtrair = Math.min(rateioCents[idx], Math.abs(residualCents));
          rateioCents[idx] -= subtrair;
          residualCents += subtrair;
        }
      }
    }

    for (let i = 0; i < linhasPreparadas.length; i++) {
      descGeralPorLinha[i] = Number((rateioCents[i] / 100).toFixed(2));
      liquidoPorLinha[i] = Number(Math.max(0, linhasPreparadas[i].aposDescItemLinha - descGeralPorLinha[i]).toFixed(2));
    }
  } else {
    const pctGlob = descGlobalCfg.tipo === 'percentual' ? descGlobalCfg.valor : 0;
    for (let i = 0; i < linhasPreparadas.length; i++) {
      const liqRaw = Math.max(0, linhasPreparadas[i].aposDescItemRaw * (1 - pctGlob / 100));
      const liqRound = Number(liqRaw.toFixed(2));
      liquidoPorLinha[i] = liqRound;
      descGeralPorLinha[i] = Number(Math.max(0, linhasPreparadas[i].aposDescItemLinha - liqRound).toFixed(2));
    }
    valorDescontoGeralTotal = Number(descGeralPorLinha.reduce((a, b) => a + b, 0).toFixed(2));
  }

  const valorProdutosLiquidoTotal = Number(
    Math.max(0, totalAposDescItem - valorDescontoGeralTotal).toFixed(2)
  );
  const valorDescontosTotal = Number((valorDescontoItemTotal + valorDescontoGeralTotal).toFixed(2));

  // 3) Monta os itens finais prontos para Omie + persistência em pedidos_omie
  const itensFinais = linhasPreparadas.map((linha, idx) => {
    const { entry, qtdComprar, descPct, descValor, valorDescItemLinha } = linha;
    const cot = entry.cotacaoVencedora || {};
    const itemReq = entry.itemReq || {};
    const descGeralLinha = descGeralPorLinha[idx];
    const liquidoLinha = liquidoPorLinha[idx];

    const valorUnitarioFinal = descGlobalCfg.tipo === 'percentual' && descGlobalCfg.valor > 0
      ? Number(((linha.aposDescItemRaw * (1 - descGlobalCfg.valor / 100)) / qtdComprar).toFixed(4))
      : (qtdComprar > 0 ? Number((liquidoLinha / qtdComprar).toFixed(4)) : 0);

    const obs = [];
    const marcaFinal = String(cot.marca || itemReq.marca || '').trim();
    if (marcaFinal) obs.push(`Marca: ${marcaFinal}`);
    if (entry.isEmbalagem) {
      obs.push(`Fornecido em ${entry.pacotesNecessarios} ${entry.tipo} c/ ${entry.capacidadeEfetiva} ${entry.unidade || 'UN'} (Orig: R$ ${Number(cot.valorUnitario).toFixed(2)}/${entry.tipo})`);
    } else if (Number(cot.quantidadeCotada) > 0 && Number(cot.quantidadeCotada) < Number(itemReq.quantidade)) {
      obs.push(`Atendimento parcial: ${cot.quantidadeCotada} de ${itemReq.quantidade} ${entry.unidade || 'UN'}`);
    } else if (entry.tipo && entry.tipo !== 'Unidade') {
      obs.push(`Emb: ${entry.tipo}`);
    }
    if (cot.previsaoDias) obs.push(`Prazo: ${cot.previsaoDias} dias`);
    if (descPct > 0) obs.push(`Desc. Item: ${descPct}%`);
    if (descValor > 0) obs.push(`Desc. Item: R$ ${descValor.toFixed(2)}`);
    if (descGlobalCfg.tipo === 'percentual' && descGlobalCfg.valor > 0) {
      obs.push(`Desc. Geral: ${descGlobalCfg.valor}%`);
    } else if (descGlobalCfg.tipo === 'valor' && descGeralLinha > 0) {
      obs.push(`Desc. Geral (rateio): R$ ${descGeralLinha.toFixed(2)}`);
    }
    if (entry.valor_ipi > 0) obs.push(`IPI: R$ ${Number(entry.valor_ipi).toFixed(2)}`);
    if (entry.valor_st > 0) obs.push(`ST: R$ ${Number(entry.valor_st).toFixed(2)}`);

    return {
      codigo_item: entry.codigo_item,
      codigo_produto: entry.codigo_produto,
      nCodProd: entry.nCodProd,
      codigo: entry.codigo,
      descricao: entry.descricao,
      unidade: entry.unidade,
      ncm: entry.ncm,
      codigo_fornecedor: entry.codigo_fornecedor,
      descricao_fornecedor: entry.descricao_fornecedor,
      quantidade: qtdComprar,
      valor_unitario: valorUnitarioFinal,
      valor_desconto_item: valorDescItemLinha,
      valor_desconto_geral: descGeralLinha,
      valor_desconto: Number((valorDescItemLinha + descGeralLinha).toFixed(2)),
      valor_ipi: entry.valor_ipi,
      valor_st: entry.valor_st,
      valor_imposto: entry.valor_imposto,
      observacao: obs.join(' | ')
    };
  });

  return {
    itens: itensFinais,
    valorProdutosBruto: valorProdutosBrutoTotal,
    valorDescontoItem: valorDescontoItemTotal,
    valorDescontoGeral: valorDescontoGeralTotal,
    valorDescontos: valorDescontosTotal,
    valorProdutos: valorProdutosLiquidoTotal,
    descontoGlobalConfig: descGlobalCfg
  };
}
