/**
 * Capacidades fixas pré-definidas para unidades comerciais padronizadas
 */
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

/**
 * Unidades comerciais que representam 1:1 com a unidade base (quando sem pacote > 1)
 */
export const UNITARIOS_SIMPLES = [
  'Unidade', 'Peça', 'Peca', 'Litro', 'Metro', 'Quilo',
  'UN', 'UND', 'UNI', 'UNID', 'PC', 'PÇ', 'PCA',
  'L', 'LT', 'M', 'MT', 'KG'
];

/**
 * Lista padrão de embalagens e siglas comerciais para seletores de cotação/revisão
 */
export const TIPOS_EMBALAGEM = [
  'Unidade', 'UN', 'UND',
  'Peça', 'PC', 'PÇ',
  'Caixa', 'CX', 'CXB', 'CXC', 'CXD',
  'Pacote', 'PEC', 'PCT',
  'Saco', 'SC', 'SCA',
  'Fardo', 'FD',
  'Balde', 'BD', 'BL',
  'Galão', 'GL',
  'Tambor', 'TB',
  'Litro', 'L', 'LT',
  'Metro', 'M', 'MT',
  'Quilo', 'KG',
  'Rolo', 'RL',
  'Barra', 'BR',
  'Lata', 'Bombona', 'BB',
  'Kit', 'KT',
  'Jogo', 'JG',
  'Par', 'PAR',
  'Cento', 'Milheiro'
];

/**
 * Garante que qualquer sigla comercial vinda do PDF/Omie apareça como <option> selecionável
 * no <select>, sem mascarar como 'Unidade'.
 *
 * @param {string} [valorAtual]
 * @returns {string[]}
 */
export function obterOpcoesEmbalagem(valorAtual) {
  const atual = String(valorAtual || '').trim();
  if (atual && !TIPOS_EMBALAGEM.includes(atual)) {
    return [atual, ...TIPOS_EMBALAGEM];
  }
  return TIPOS_EMBALAGEM;
}

/**
 * Indica se um item da requisição foi ocultado na etapa de orçamento.
 *
 * @param {Object} item
 * @returns {boolean}
 */
export function isItemOcultoOrcamento(item) {
  return Boolean(item?.oculto || item?.oculto_orcamento);
}

/**
 * Retorna apenas os itens ativos (não ocultados) no orçamento.
 *
 * @param {Array} itens
 * @returns {Array}
 */
export function filtrarItensAtivosOrcamento(itens = []) {
  if (!Array.isArray(itens)) return [];
  return itens.filter((item) => !isItemOcultoOrcamento(item));
}

export function isTipoUnitarioSimples(tipo) {
  if (!tipo) return true;
  const t = String(tipo).trim().toLowerCase();
  return UNITARIOS_SIMPLES.some(u => u.toLowerCase() === t);
}

/**
 * Retorna a capacidade efetiva da embalagem (fator de conversão)
 * 
 * @param {string} tipo 
 * @param {number|string} quantidadePacote 
 * @returns {number}
 */
export function obterCapacidadeEfetiva(tipo, quantidadePacote) {
  if (tipo && CAPACIDADES_FIXAS[tipo]) {
    return CAPACIDADES_FIXAS[tipo];
  }
  const qtd = Number(quantidadePacote);
  return qtd > 0 ? qtd : 1;
}

/**
 * Deduplica uma lista de cotações para um item.
 * Garante que cada fornecedor tenha no máximo 1 cotação.
 * Se houver cotações repetidas do mesmo fornecedorId, mantém a mais completa ou a do portal.
 * 
 * @param {Array} cotacoes 
 * @returns {Array}
 */
export function deduplicarCotacoes(cotacoes) {
  if (!Array.isArray(cotacoes) || cotacoes.length === 0) return [];

  const mapa = new Map();

  for (const cot of cotacoes) {
    if (!cot) continue;
    // Chave única: fornecedorId (se não tiver, usa id do registro)
    const chave = cot.fornecedorId != null && cot.fornecedorId !== '' 
      ? String(cot.fornecedorId) 
      : (cot.id ? `id_${cot.id}` : Math.random().toString());

    if (mapa.has(chave)) {
      const anterior = mapa.get(chave);
      // Se veio do portal, prioriza sobre a digitada/sugerida
      if (cot.origem === 'portal' && anterior.origem !== 'portal') {
        mapa.set(chave, cot);
      } else if (cot.valorUnitario && !anterior.valorUnitario) {
        mapa.set(chave, cot);
      } else {
        // Mescla garantindo que propriedades novas/atualizadas sejam aproveitadas
        mapa.set(chave, { ...anterior, ...cot });
      }
    } else {
      mapa.set(chave, cot);
    }
  }

  return Array.from(mapa.values());
}

/**
 * Normaliza a configuração de desconto global de um fornecedor ({ tipo: 'percentual' | 'valor', valor: number }).
 *
 * @param {Object|number|null|undefined} entry
 * @returns {{ tipo: 'percentual' | 'valor', valor: number }}
 */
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

/**
 * Extrai os descontos efetivos de linha (% e R$) respeitando `tipoDesconto` quando definido.
 *
 * @param {Object} cot
 * @returns {{ tipoDesconto: string, descPct: number, descValor: number, descGeralPct: number }}
 */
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
 * Resolve o desconto global vigente para um fornecedor a partir de `descontos_por_fornecedor`
 * ou, em requisições legadas, do maior `cot.descontoGeral` nos itens ativos.
 *
 * @param {Object} req
 * @param {string|number} fornId
 * @returns {{ tipo: 'percentual' | 'valor', valor: number }}
 */
export function obterDescontoGlobalFornecedor(req, fornId) {
  const fornKey = String(fornId || '');
  const mapRoot = req?.descontos_por_fornecedor;
  if (mapRoot && typeof mapRoot === 'object' && Object.prototype.hasOwnProperty.call(mapRoot, fornKey)) {
    return normalizarDescontoGlobal(mapRoot[fornKey]);
  }
  let maxPct = 0;
  for (const item of filtrarItensAtivosOrcamento(req?.itens || [])) {
    const cot = deduplicarCotacoes(item?.cotacoes || []).find((c) => String(c?.fornecedorId) === fornKey);
    const pct = Math.max(0, Math.min(100, Number(cot?.descontoGeral) || 0));
    if (pct > maxPct) maxPct = pct;
  }
  return { tipo: 'percentual', valor: Number(maxPct.toFixed(4)) };
}

/**
 * Retorna a cópia da cotação ajustada pela configuração global do fornecedor em `descontos_por_fornecedor`,
 * garantindo que desconto percentual global seja aplicado 1x e desconto global fixo em R$ seja abatido apenas no nível do fornecedor.
 *
 * @param {Object} cot
 * @param {Object} descontosPorFornecedor
 * @returns {Object}
 */
function aplicarConfigGlobalNaCotacao(cot, descontosPorFornecedor) {
  if (!cot || !descontosPorFornecedor || typeof descontosPorFornecedor !== 'object') return cot;
  const fornKey = String(cot.fornecedorId || cot.fornecedor || '');
  if (!fornKey || !Object.prototype.hasOwnProperty.call(descontosPorFornecedor, fornKey)) return cot;
  const cfg = normalizarDescontoGlobal(descontosPorFornecedor[fornKey]);
  return {
    ...cot,
    descontoGeral: cfg.tipo === 'percentual' ? cfg.valor : 0
  };
}

/**
 * Formata um texto curto para exibição do desconto aplicado em um item (`-10%` ou `-R$ 25,00`).
 *
 * @param {Object} cot
 * @returns {string}
 */
export function formatarDescontoItemTexto(cot, det = null) {
  const { descPct, descValor } = extrairDescontosLinhaCotacao(cot);
  const partes = [];
  if (descPct > 0) partes.push(`-${Number(descPct.toFixed(2))}%`);
  if (descValor > 0) {
    partes.push(`-${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(descValor)}`);
  }
  const descGeralPct = Number(det?.descontoGeralPct || 0);
  const valorDescGeral = Number(det?.valorDescontoGeral || 0);
  if (det?.descontoGeralTipo === 'valor' && valorDescGeral > 0) {
    partes.push(`Global -${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valorDescGeral)}`);
  } else if (descGeralPct > 0) {
    partes.push(`Global -${Number(descGeralPct.toFixed(2))}%`);
  }
  return partes.join(' · ');
}

/**
 * Retorna o preço unitário equivalente normalizado por unidade base,
 * considerando descontos de item (% e R$), desconto geral (%) e fator de embalagem.
 * Desconto global fixo em R$ não é diluído aqui (é abatido no nível do fornecedor).
 * Quando tipoUnidade é um unitário simples (Unidade, UN, UND, PC, PÇ, Litro, Metro, Quilo),
 * preserva o valor unitário líquido 1:1 (mesmo que haja quantidadePacote residual no JSON).
 * 
 * @param {Object} cot 
 * @param {number} [quantidadePedida]
 * @returns {number}
 */
export function obterPrecoUnitarioEquivalente(cot, quantidadePedida) {
  if (!cot || !cot.valorUnitario) return 0;
  const { descPct, descValor, descGeralPct } = extrairDescontosLinhaCotacao(cot);
  const tipo = cot.tipoUnidade || 'Unidade';
  const qtdComprar = Number(cot.quantidadeCotada) > 0
    ? Number(cot.quantidadeCotada)
    : calcularQtdEmbalagens(quantidadePedida, tipo, cot.quantidadePacote);
  const qtdEfetiva = qtdComprar > 0 ? qtdComprar : 1;

  const baseItem = Number(cot.valorUnitario) * qtdEfetiva;
  const aposDescItem = Math.max(0, baseItem * (1 - descPct / 100) - descValor);
  const valComDescItemUnit = aposDescItem / qtdEfetiva;
  const val = valComDescItemUnit * (1 - descGeralPct / 100);

  if (isTipoUnitarioSimples(tipo)) return val;

  let capacidade = obterCapacidadeEfetiva(tipo, cot.quantidadePacote);

  // Proteção para cotações onde a quantidade cotada já está na proporção 1:1 da requisição (ex: pediu 200 e cotou 200 SA c/ 1)
  if (
    capacidade <= 1 &&
    Number(cot.quantidadeCotada) > 0 &&
    Number(quantidadePedida) > 0 &&
    Number(cot.quantidadeCotada) >= Number(quantidadePedida)
  ) {
    return val;
  }

  // Se a capacidade não foi informada no pacote em embalagem não-unitária, mas temos quantidadeCotada e quantidadePedida (ex: 35L em 2 baldes -> cada balde tem 20L):
  if (
    capacidade <= 1 &&
    !Number(cot.quantidadePacote) &&
    !isTipoUnitarioSimples(tipo) &&
    Number(cot.quantidadeCotada) > 0 &&
    Number(quantidadePedida) > 0
  ) {
    capacidade = Math.round(Number(quantidadePedida) / Number(cot.quantidadeCotada));
  }

  if (capacidade > 1) {
    return val / capacidade;
  }
  return val;
}

/**
 * Calcula a quantidade de embalagens comerciais necessárias para suprir a demanda.
 * Se a cotação já possui quantidadeCotada expressa no documento (ex: 2 baldes ou 79 un parciais), respeita-a.
 * 
 * @param {number} quantidadePedida 
 * @param {string} tipo 
 * @param {number|string} quantidadePacote 
 * @param {number} [quantidadeCotada]
 * @returns {number}
 */
export function calcularQtdEmbalagens(quantidadePedida, tipo, quantidadePacote, quantidadeCotada) {
  if (Number(quantidadeCotada) > 0) {
    return Number(quantidadeCotada);
  }
  const qtd = Number(quantidadePedida) || 1;
  if (isTipoUnitarioSimples(tipo)) return qtd;

  const capacidade = obterCapacidadeEfetiva(tipo, quantidadePacote);
  return Math.ceil(qtd / (capacidade > 0 ? capacidade : 1));
}

/**
 * Calcula o subtotal de uma cotação considerando unidade/embalagem 
 * (Balde, Tambor, Bombona, Galão, Rolo, Barra, Saco, Caixa, Cento, Milheiro, etc.)
 * e descontos individuais e gerais.
 * Prioriza o valorTotal faturado no documento quando disponível e sem desconto extra.
 * 
 * @param {Object} cot 
 * @param {number} quantidadePedida 
 * @returns {number}
 */
export function calcularSubtotalOpcao(cot, quantidadePedida) {
  if (!cot || !cot.valorUnitario) return 0;
  const { descPct, descValor, descGeralPct } = extrairDescontosLinhaCotacao(cot);
  const valorIpi = Number(cot.valorIpi ?? cot.valor_ipi ?? 0) || 0;
  const valorSt = Number(cot.valorSt ?? cot.valor_st ?? 0) || 0;
  const impostoLinha = valorIpi + valorSt;

  // Se o item veio com valorTotal exato do documento e não há descontos posteriores aplicados:
  if (Number(cot.valorTotal) > 0 && descPct === 0 && descValor === 0 && descGeralPct === 0) {
    return Number(cot.valorTotal);
  }

  const tipo = cot.tipoUnidade || 'Unidade';
  const qtdComprar = Number(cot.quantidadeCotada) > 0
    ? Number(cot.quantidadeCotada)
    : calcularQtdEmbalagens(quantidadePedida, tipo, cot.quantidadePacote);

  const baseItem = Number(cot.valorUnitario) * qtdComprar;
  const aposDescItem = Math.max(0, baseItem * (1 - descPct / 100) - descValor);
  const subtotalProdutos = Math.max(0, aposDescItem * (1 - descGeralPct / 100));
  return Number((subtotalProdutos + impostoLinha).toFixed(2));
}

/**
 * Retorna os metadados consolidados de embalagem, preço unitário equivalente,
 * subtotal e atendimento parcial/divergente para exibição padronizada (Orçamentos e Diretoria).
 *
 * @param {Object} cot
 * @param {number} quantidadePedida
 * @param {string} [unidadeBase='un']
 */
export function obterDetalhesCotacaoItem(cot, quantidadePedida, unidadeBase = 'un') {
  const qtdPedida = Number(quantidadePedida) > 0 ? Number(quantidadePedida) : 1;
  if (!cot || Number(cot.valorUnitario || 0) <= 0) {
    return {
      valorUnitarioBruto: 0,
      precoUnitarioEquivalente: 0,
      subtotal: 0,
      subtotalProdutos: 0,
      valorProdutosBruto: 0,
      subtotalAposDescItem: 0,
      valorDescontoItem: 0,
      valorDescontoGeral: 0,
      valorDescontoTotal: 0,
      descontoPct: 0,
      valorDescontoLinha: 0,
      tipoDesconto: '',
      descontoGeralPct: 0,
      valorIpi: 0,
      valorSt: 0,
      valorImposto: 0,
      tipoUnidade: 'Unidade',
      rotuloTipo: unidadeBase || 'un',
      capacidade: 1,
      qtdComprar: qtdPedida,
      qtdAtendida: qtdPedida,
      isEmbalagem: false,
      isParcial: false,
      isExcedente: false,
      temDivergenciaQtd: false,
      resumoEmbalagem: ''
    };
  }

  const valorUnitarioBruto = Number(cot.valorUnitario || 0);
  const tipo = String(cot.tipoUnidade || 'Unidade').trim();
  const ehUnitarioSimples = isTipoUnitarioSimples(tipo);
  const capacidade = ehUnitarioSimples ? 1 : obterCapacidadeEfetiva(tipo, cot.quantidadePacote);
  const cotouProporcaoDireta =
    capacidade <= 1 &&
    Number(cot.quantidadeCotada) > 0 &&
    qtdPedida > 0 &&
    Number(cot.quantidadeCotada) >= qtdPedida;

  const isEmbalagem = !ehUnitarioSimples && capacidade > 1 && !cotouProporcaoDireta;
  const qtdComprar = calcularQtdEmbalagens(qtdPedida, tipo, cot.quantidadePacote, cot.quantidadeCotada);
  const qtdAtendida = isEmbalagem ? qtdComprar * capacidade : qtdComprar;
  const precoUnitarioEquivalente = obterPrecoUnitarioEquivalente(cot, qtdPedida);
  const valorIpi = Number(cot.valorIpi ?? cot.valor_ipi ?? 0) || 0;
  const valorSt = Number(cot.valorSt ?? cot.valor_st ?? 0) || 0;
  const valorImposto = Number((valorIpi + valorSt).toFixed(2));

  const { tipoDesconto, descPct, descValor, descGeralPct } = extrairDescontosLinhaCotacao(cot);
  const possuiAlgumDesconto = descPct > 0 || descValor > 0 || descGeralPct > 0;

  let valorProdutosBruto = Number((valorUnitarioBruto * qtdComprar).toFixed(2));
  let subtotalAposDescItem = valorProdutosBruto;
  let subtotalProdutos = valorProdutosBruto;
  let valorDescontoItem = 0;
  let valorDescontoGeral = 0;
  let subtotal = calcularSubtotalOpcao(cot, qtdPedida);

  if (!possuiAlgumDesconto && Number(cot.valorTotal) > 0) {
    subtotal = Number(Number(cot.valorTotal).toFixed(2));
    subtotalProdutos = Number(Math.max(0, subtotal - valorImposto).toFixed(2));
    subtotalAposDescItem = subtotalProdutos;
    if (valorProdutosBruto <= 0) valorProdutosBruto = subtotalProdutos;
  } else {
    const baseRaw = valorUnitarioBruto * qtdComprar;
    const aposItemRaw = Math.max(0, baseRaw * (1 - descPct / 100) - descValor);
    const liquidoRaw = Math.max(0, aposItemRaw * (1 - descGeralPct / 100));
    subtotalAposDescItem = Number(aposItemRaw.toFixed(2));
    subtotalProdutos = Number(liquidoRaw.toFixed(2));
    valorDescontoItem = Number(Math.max(0, valorProdutosBruto - subtotalAposDescItem).toFixed(2));
    valorDescontoGeral = Number(Math.max(0, subtotalAposDescItem - subtotalProdutos).toFixed(2));
    subtotal = Number((subtotalProdutos + valorImposto).toFixed(2));
  }
  const valorDescontoTotal = Number((valorDescontoItem + valorDescontoGeral).toFixed(2));

  const isParcial = qtdAtendida > 0 && qtdAtendida < qtdPedida;
  const isExcedente = qtdAtendida > qtdPedida;
  const temDivergenciaQtd = qtdAtendida !== qtdPedida;

  const rotuloTipo = isEmbalagem ? tipo : (unidadeBase || 'un');
  const moedaBruta = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valorUnitarioBruto);
  const resumoEmbalagem = isEmbalagem
    ? `${qtdComprar} ${rotuloTipo} c/ ${capacidade} · ${moedaBruta}/${rotuloTipo}`
    : '';

  return {
    valorUnitarioBruto,
    precoUnitarioEquivalente,
    subtotal,
    subtotalProdutos,
    valorProdutosBruto,
    subtotalAposDescItem,
    valorDescontoItem,
    valorDescontoGeral,
    valorDescontoTotal,
    descontoPct: descPct,
    valorDescontoLinha: descValor,
    tipoDesconto,
    descontoGeralPct: descGeralPct,
    valorIpi,
    valorSt,
    valorImposto,
    tipoUnidade: tipo,
    rotuloTipo,
    capacidade,
    qtdComprar,
    qtdAtendida,
    isEmbalagem,
    isParcial,
    isExcedente,
    temDivergenciaQtd,
    resumoEmbalagem
  };
}

/**
 * Calcula os detalhes da cotação de um item considerando o desconto global do fornecedor
 * configurado em `req.descontos_por_fornecedor` (percentual ou valor fixo em R$ rateado proporcionalmente).
 *
 * @param {Object} cot
 * @param {number} quantidadePedida
 * @param {Object|null} req
 * @param {string} [unidadeBase='un']
 * @returns {Object}
 */
export function obterDetalhesCotacaoItemComDescontoGlobal(cot, quantidadePedida, req = null, unidadeBase = 'un') {
  if (!req || !cot || Number(cot.valorUnitario || 0) <= 0) {
    return obterDetalhesCotacaoItem(cot, quantidadePedida, unidadeBase);
  }
  const fornId = cot.fornecedorId || cot.fornecedor || '';
  const dg = obterDescontoGlobalFornecedor(req, fornId);
  if (!dg || dg.valor <= 0) {
    return obterDetalhesCotacaoItem(cot, quantidadePedida, unidadeBase);
  }
  if (dg.tipo === 'percentual') {
    const detPct = obterDetalhesCotacaoItem({ ...cot, descontoGeral: dg.valor }, quantidadePedida, unidadeBase);
    return {
      ...detPct,
      descontoGeralTipo: 'percentual',
      descontoGeralValor: dg.valor
    };
  }

  const detBase = obterDetalhesCotacaoItem({ ...cot, descontoGeral: 0 }, quantidadePedida, unidadeBase);
  if (detBase.subtotalAposDescItem <= 0) return detBase;

  let totalProdutosFornecedor = 0;
  for (const it of filtrarItensAtivosOrcamento(req?.itens || [])) {
    const cotForn = deduplicarCotacoes(it?.cotacoes || []).find(
      (c) => String(c?.fornecedorId || c?.fornecedor || '') === String(fornId) && Number(c?.valorUnitario || 0) > 0
    );
    if (cotForn) {
      const qtdIt = Number(it?.quantidade) > 0 ? Number(it.quantidade) : 1;
      const detIt = obterDetalhesCotacaoItem({ ...cotForn, descontoGeral: 0 }, qtdIt);
      totalProdutosFornecedor += detIt.subtotalAposDescItem;
    }
  }
  if (totalProdutosFornecedor <= 0) return detBase;

  const descontoTotalAplicavel = Math.min(dg.valor, totalProdutosFornecedor);
  const proporcao = detBase.subtotalAposDescItem / totalProdutosFornecedor;
  const valorDescontoGeral = Number((descontoTotalAplicavel * proporcao).toFixed(2));
  const subtotalProdutos = Number(Math.max(0, detBase.subtotalAposDescItem - valorDescontoGeral).toFixed(2));
  const subtotal = Number((subtotalProdutos + detBase.valorImposto).toFixed(2));
  const precoUnitarioEquivalente = detBase.qtdAtendida > 0
    ? Number((subtotalProdutos / detBase.qtdAtendida).toFixed(4))
    : detBase.precoUnitarioEquivalente;
  const valorDescontoTotal = Number((detBase.valorDescontoItem + valorDescontoGeral).toFixed(2));

  return {
    ...detBase,
    valorDescontoGeral,
    valorDescontoTotal,
    subtotalProdutos,
    subtotal,
    precoUnitarioEquivalente,
    descontoGeralTipo: 'valor',
    descontoGeralValor: dg.valor
  };
}

/**
 * Calcula o resumo comparativo de fornecedores participantes de uma cotação,
 * separando claramente o valor aprovado a comprar (`totalSelecionado` e `qtdItensSelecionados`)
 * da cotação global ofertada pelo fornecedor (`totalGeral` e `qtdItensCotados`),
 * além do detalhamento explícito de produtos, impostos (IPI/ST) e frete destacado.
 *
 * @param {Array} itens - Lista de itens da requisição
 * @param {Object} [vencedoresMap={}] - Mapa { [itemCodigo/id]: cotacaoId }
 * @param {Function} [getNomeFornecedorFn] - Função opcional (cot, item) => nomeFornecedor
 * @param {Object} [fretesPorFornecedor={}] - Mapa { [fornId]: valorFrete }
 * @param {Object} [tiposFretePorFornecedor={}] - Mapa { [fornId]: 'CIF' | 'FOB' | '' }
 * @returns {Array}
 */
export function calcularResumoFornecedoresCotacao(
  itens = [],
  vencedoresMap = {},
  getNomeFornecedorFn = null,
  fretesPorFornecedor = {},
  tiposFretePorFornecedor = {},
  descontosPorFornecedor = {}
) {
  if (!Array.isArray(itens) || itens.length === 0) return [];
  const mapa = new Map();
  const descontosMap = descontosPorFornecedor && typeof descontosPorFornecedor === 'object' ? descontosPorFornecedor : {};

  const obterVencedoraItem = (item) => {
    const cotacoesUnicas = deduplicarCotacoes(item?.cotacoes || []);
    if (cotacoesUnicas.length === 0) return null;
    const vencedorId = vencedoresMap?.[item.codigo] || vencedoresMap?.[item.id];
    if (vencedorId) {
      const encontrada = cotacoesUnicas.find(c => String(c.id) === String(vencedorId));
      if (encontrada) return encontrada;
    }
    const comPreco = cotacoesUnicas.filter(c => Number(c.valorUnitario) > 0);
    if (comPreco.length > 0) {
      return comPreco.reduce((min, cur) =>
        calcularSubtotalOpcao(cur, item.quantidade) < calcularSubtotalOpcao(min, item.quantidade) ? cur : min
      );
    }
    return cotacoesUnicas[0];
  };

  itens.forEach((item) => {
    if (isItemOcultoOrcamento(item)) return;
    const cotacoes = deduplicarCotacoes(item?.cotacoes || []);
    const cotVencedora = obterVencedoraItem(item);
    const vencedorFornId = cotVencedora ? String(cotVencedora.fornecedorId || cotVencedora.fornecedor || '') : null;
    const qtdItem = Number(item?.quantidade || 1);

    cotacoes.forEach((cot) => {
      if (!cot) return;
      const fornId = String(cot.fornecedorId || cot.fornecedor || cot.codigo_fornecedor || cot.id || 'desconhecido');
      const nome = typeof getNomeFornecedorFn === 'function'
        ? getNomeFornecedorFn(cot, item)
        : (cot.fornecedorNome || cot.nome_fantasia || cot.razao_social || `Fornecedor #${fornId}`);
      const cnpj = cot.cnpj_cpf || cot.cnpj || null;
      const unitVal = Number(cot.valorUnitario || 0);
      const cotEfetiva = aplicarConfigGlobalNaCotacao(cot, descontosMap);
      const det = obterDetalhesCotacaoItem(cotEfetiva, qtdItem, item?.unidade || 'un');
      const subtotal = det.subtotal;

      if (!mapa.has(fornId)) {
        mapa.set(fornId, {
          fornId,
          nome,
          cnpj,
          totalGeral: 0,
          totalSelecionado: 0,
          totalProdutosBrutoGeral: 0,
          totalProdutosAposDescItemGeral: 0,
          totalDescontoItemGeral: 0,
          totalDescontoGeralItensGeral: 0,
          totalProdutosGeral: 0,
          totalIpiGeral: 0,
          totalStGeral: 0,
          totalImpostosGeral: 0,
          totalProdutosBrutoSelecionado: 0,
          totalProdutosAposDescItemSelecionado: 0,
          totalDescontoItemSelecionado: 0,
          totalDescontoGeralItensSelecionado: 0,
          totalProdutosSelecionado: 0,
          totalIpiSelecionado: 0,
          totalStSelecionado: 0,
          totalImpostosSelecionado: 0,
          maxDescGeralPctItem: 0,
          qtdItensCotados: 0,
          qtdItensSelecionados: 0,
          itensVencedores: 0,
          prazos: [],
          marcas: []
        });
      }

      const f = mapa.get(fornId);
      if (det.descontoGeralPct > f.maxDescGeralPctItem) {
        f.maxDescGeralPctItem = det.descontoGeralPct;
      }

      if (unitVal > 0) {
        f.totalGeral += subtotal;
        f.totalProdutosBrutoGeral += det.valorProdutosBruto;
        f.totalProdutosAposDescItemGeral += det.subtotalAposDescItem;
        f.totalDescontoItemGeral += det.valorDescontoItem;
        f.totalDescontoGeralItensGeral += det.valorDescontoGeral;
        f.totalProdutosGeral += det.subtotalProdutos;
        f.totalIpiGeral += det.valorIpi;
        f.totalStGeral += det.valorSt;
        f.totalImpostosGeral += det.valorImposto;
        f.qtdItensCotados += 1;
      }

      const ehVencedora =
        (cotVencedora && cot.id && cotVencedora.id && String(cot.id) === String(cotVencedora.id)) ||
        (vencedorFornId && vencedorFornId === fornId);

      if (ehVencedora) {
        f.itensVencedores += 1;
        f.qtdItensSelecionados += 1;
        if (unitVal > 0) {
          f.totalSelecionado += subtotal;
          f.totalProdutosBrutoSelecionado += det.valorProdutosBruto;
          f.totalProdutosAposDescItemSelecionado += det.subtotalAposDescItem;
          f.totalDescontoItemSelecionado += det.valorDescontoItem;
          f.totalDescontoGeralItensSelecionado += det.valorDescontoGeral;
          f.totalProdutosSelecionado += det.subtotalProdutos;
          f.totalIpiSelecionado += det.valorIpi;
          f.totalStSelecionado += det.valorSt;
          f.totalImpostosSelecionado += det.valorImposto;
        }
      }
      if (cot.previsaoDias && !f.prazos.includes(cot.previsaoDias)) {
        f.prazos.push(cot.previsaoDias);
      }
      if (cot.marca && !f.marcas.includes(cot.marca)) {
        f.marcas.push(cot.marca);
      }
      if (!f.cnpj && cnpj) f.cnpj = cnpj;
      if (typeof f.nome === 'string' && f.nome.startsWith('Fornecedor #') && nome && !String(nome).startsWith('Fornecedor #')) f.nome = nome;
    });
  });

  const lista = Array.from(mapa.values()).map(f => {
    const freteForn = Math.max(0, Number(fretesPorFornecedor?.[f.fornId] || 0) || 0);
    const tipoFrete = String(tiposFretePorFornecedor?.[f.fornId] || '').trim().toUpperCase();

    const temConfigRoot = Object.prototype.hasOwnProperty.call(descontosMap, f.fornId);
    const descontoGlobalConfig = temConfigRoot
      ? normalizarDescontoGlobal(descontosMap[f.fornId])
      : { tipo: 'percentual', valor: f.maxDescGeralPctItem || 0 };

    let totalProdutosGeralFinal = f.totalProdutosGeral;
    let totalDescGeralValorGeral = f.totalDescontoGeralItensGeral;
    let totalProdutosSelFinal = f.totalProdutosSelecionado;
    let totalDescGeralValorSel = f.totalDescontoGeralItensSelecionado;

    if (descontoGlobalConfig.tipo === 'valor' && descontoGlobalConfig.valor > 0) {
      if (f.qtdItensCotados > 0) {
        totalDescGeralValorGeral = Math.min(descontoGlobalConfig.valor, f.totalProdutosAposDescItemGeral);
        totalProdutosGeralFinal = Math.max(0, f.totalProdutosAposDescItemGeral - totalDescGeralValorGeral);
      }
      if (f.qtdItensSelecionados > 0) {
        totalDescGeralValorSel = Math.min(descontoGlobalConfig.valor, f.totalProdutosAposDescItemSelecionado);
        totalProdutosSelFinal = Math.max(0, f.totalProdutosAposDescItemSelecionado - totalDescGeralValorSel);
      }
    }

    const totalGeralComFrete = f.qtdItensCotados > 0
      ? Number((totalProdutosGeralFinal + f.totalImpostosGeral + freteForn).toFixed(2))
      : 0;
    const totalSelComFrete = f.qtdItensSelecionados > 0
      ? Number((totalProdutosSelFinal + f.totalImpostosSelecionado + freteForn).toFixed(2))
      : 0;

    return {
      ...f,
      frete: Number(freteForn.toFixed(2)),
      tipoFrete,
      descontoGlobalConfig,
      descontoGeral: descontoGlobalConfig.tipo === 'percentual' ? descontoGlobalConfig.valor : 0,
      valorDescontoGeralFixo: descontoGlobalConfig.tipo === 'valor' ? descontoGlobalConfig.valor : 0,
      totalProdutosGeral: Number(totalProdutosGeralFinal.toFixed(2)),
      totalDescontoGeralGeral: Number(totalDescGeralValorGeral.toFixed(2)),
      totalProdutosSelecionado: Number(totalProdutosSelFinal.toFixed(2)),
      totalDescontoGeralSelecionado: Number(totalDescGeralValorSel.toFixed(2)),
      totalGeral: totalGeralComFrete,
      totalSelecionado: totalSelComFrete
    };
  });
  if (lista.length === 0) return [];

  const menorTotalValido = lista
    .filter(f => f.totalGeral > 0)
    .reduce((min, f) => (f.totalGeral < min ? f.totalGeral : min), Infinity);

  return lista.map(f => {
    const isVencedor = f.qtdItensSelecionados > 0;
    const diffMenor = f.totalGeral > menorTotalValido && menorTotalValido > 0 ? f.totalGeral - menorTotalValido : 0;
    const percDiff = menorTotalValido > 0 ? ((diffMenor / menorTotalValido) * 100).toFixed(1) : 0;
    const totalProdutosBrutoSel = Number(f.totalProdutosBrutoSelecionado.toFixed(2));
    const totalDescontoItemSel = Number(f.totalDescontoItemSelecionado.toFixed(2));
    const totalDescontoGeralSel = Number(f.totalDescontoGeralSelecionado.toFixed(2));
    const totalDescontosSel = Number((totalDescontoItemSel + totalDescontoGeralSel).toFixed(2));
    const totalProdutosSel = Number(f.totalProdutosSelecionado.toFixed(2));
    const totalIpiSel = Number(f.totalIpiSelecionado.toFixed(2));
    const totalStSel = Number(f.totalStSelecionado.toFixed(2));
    const totalImpostosSel = Number(f.totalImpostosSelecionado.toFixed(2));

    const totalProdutosBrutoGlob = Number(f.totalProdutosBrutoGeral.toFixed(2));
    const totalDescontoItemGlob = Number(f.totalDescontoItemGeral.toFixed(2));
    const totalDescontoGeralGlob = Number(f.totalDescontoGeralGeral.toFixed(2));
    const totalDescontosGlob = Number((totalDescontoItemGlob + totalDescontoGeralGlob).toFixed(2));
    const totalProdutosGlob = Number(f.totalProdutosGeral.toFixed(2));
    const totalIpiGlob = Number(f.totalIpiGeral.toFixed(2));
    const totalStGlob = Number(f.totalStGeral.toFixed(2));
    const totalImpostosGlob = Number(f.totalImpostosGeral.toFixed(2));

    return {
      ...f,
      totalProdutosBrutoSelecionado: totalProdutosBrutoSel,
      totalDescontoItemSelecionado: totalDescontoItemSel,
      totalDescontoGeralSelecionado: totalDescontoGeralSel,
      totalDescontosSelecionado: totalDescontosSel,
      totalProdutosSelecionado: totalProdutosSel,
      totalIpiSelecionado: totalIpiSel,
      totalStSelecionado: totalStSel,
      totalImpostosSelecionado: totalImpostosSel,
      totalProdutosBrutoGeral: totalProdutosBrutoGlob,
      totalDescontoItemGeral: totalDescontoItemGlob,
      totalDescontoGeralGeral: totalDescontoGeralGlob,
      totalDescontosGeral: totalDescontosGlob,
      totalProdutosGeral: totalProdutosGlob,
      totalIpiGeral: totalIpiGlob,
      totalStGeral: totalStGlob,
      totalImpostosGeral: totalImpostosGlob,
      totalProdutosBruto: isVencedor ? totalProdutosBrutoSel : totalProdutosBrutoGlob,
      totalDescontoItem: isVencedor ? totalDescontoItemSel : totalDescontoItemGlob,
      totalDescontoGeral: isVencedor ? totalDescontoGeralSel : totalDescontoGeralGlob,
      totalDescontos: isVencedor ? totalDescontosSel : totalDescontosGlob,
      totalProdutos: isVencedor ? totalProdutosSel : totalProdutosGlob,
      totalIpi: isVencedor ? totalIpiSel : totalIpiGlob,
      totalSt: isVencedor ? totalStSel : totalStGlob,
      totalImpostos: isVencedor ? totalImpostosSel : totalImpostosGlob,
      totalGeral: Number(f.totalGeral.toFixed(2)),
      totalSelecionado: Number(f.totalSelecionado.toFixed(2)),
      isVencedor,
      diffMenor,
      percDiff
    };
  }).sort((a, b) => {
    if (b.qtdItensSelecionados !== a.qtdItensSelecionados) return b.qtdItensSelecionados - a.qtdItensSelecionados;
    return a.totalGeral - b.totalGeral;
  });
}

/**
 * Calcula o breakdown financeiro completo da requisição ou deliberação
 * (Produtos + IPI + ST + Frete por Fornecedor = Total Geral),
 * garantindo que o frete de cada fornecedor vencedor seja somado exatamente uma vez.
 *
 * @param {Object} req - Objeto da requisição/deliberação
 * @param {Object} [opcoes]
 * @param {Object} [opcoes.vencedoresMap] - Mapa explícito de vencedores { [itemCodigo/id]: cotacaoId }
 * @param {Object} [opcoes.fretesPorFornecedor] - Mapa de fretes por fornecedor
 * @param {Set<string>} [opcoes.desmarcadosSet] - IDs de fornecedores desmarcados a ignorar
 * @param {boolean} [opcoes.fallbackMenorPreco=true] - Se deve selecionar a menor cotação caso não haja vencedor explícito
 * @returns {{ totalProdutos: number, totalIpi: number, totalSt: number, totalImpostos: number, totalFrete: number, totalGeral: number, qtdItensContabilizados: number }}
 */
export function calcularBreakdownCotacaoRequisicao(req, opcoes = {}) {
  const empty = {
    totalProdutosBruto: 0,
    totalDescontoItem: 0,
    totalDescontoGeral: 0,
    totalDescontos: 0,
    totalProdutos: 0,
    totalIpi: 0,
    totalSt: 0,
    totalImpostos: 0,
    totalFrete: 0,
    totalGeral: 0,
    qtdItensContabilizados: 0
  };
  if (!req || typeof req !== 'object') return empty;

  const itens = Array.isArray(req.itens) ? req.itens : (Array.isArray(req.itensCarrinho) ? req.itensCarrinho : []);
  if (itens.length === 0) return empty;

  const vencedoresMap = opcoes.vencedoresMap || req.vencedores || req.vencedores_pre_aprovados || {};
  const fretesMap = opcoes.fretesPorFornecedor || req.fretes_por_fornecedor || {};
  const descontosMap = opcoes.descontosPorFornecedor || req.descontos_por_fornecedor || {};
  const desmarcadosSet = opcoes.desmarcadosSet instanceof Set
    ? opcoes.desmarcadosSet
    : new Set((req.fornecedores_desmarcados || []).map(idF => String(idF)));
  const fallbackMenorPreco = opcoes.fallbackMenorPreco !== undefined ? Boolean(opcoes.fallbackMenorPreco) : true;
  const isCotacaoReq = req.tipoOrigem === 'COTACAO_COMPRAS' || itens.some(i => Array.isArray(i?.cotacoes) && i.cotacoes.length > 0);

  let totalProdutosBruto = 0;
  let totalDescontoItem = 0;
  let totalDescontoGeralItens = 0;
  let totalProdutos = 0;
  let totalIpi = 0;
  let totalSt = 0;
  let qtdItensContabilizados = 0;
  const fornecedoresVencedoresSet = new Set();
  const produtosAposDescItemPorForn = {};

  for (const item of itens) {
    if (!item || isItemOcultoOrcamento(item)) continue;
    const qtdItem = Number(item.quantidade || 1);
    const cotacoesUnicas = deduplicarCotacoes(item.cotacoes || []);

    if (isCotacaoReq && cotacoesUnicas.length > 0) {
      let cotVenc = null;
      const vencedorId = vencedoresMap?.[item.codigo] ?? vencedoresMap?.[item.id];
      if (vencedorId) {
        const encontrada = cotacoesUnicas.find(c => String(c.id) === String(vencedorId));
        if (encontrada && !desmarcadosSet.has(String(encontrada.fornecedorId || encontrada.fornecedor || ''))) {
          cotVenc = encontrada;
        }
      }
      if (!cotVenc && fallbackMenorPreco) {
        const comPreco = cotacoesUnicas.filter(
          c => Number(c.valorUnitario) > 0 && !desmarcadosSet.has(String(c.fornecedorId || c.fornecedor || ''))
        );
        if (comPreco.length > 0) {
          cotVenc = comPreco.reduce((min, cur) =>
            obterPrecoUnitarioEquivalente(cur, qtdItem) < obterPrecoUnitarioEquivalente(min, qtdItem) ? cur : min
          );
        }
      }

      if (cotVenc && Number(cotVenc.valorUnitario || 0) > 0) {
        const cotEfetiva = aplicarConfigGlobalNaCotacao(cotVenc, descontosMap);
        const det = obterDetalhesCotacaoItem(cotEfetiva, qtdItem, item.unidade || 'un');
        totalProdutosBruto += det.valorProdutosBruto;
        totalDescontoItem += det.valorDescontoItem;
        totalDescontoGeralItens += det.valorDescontoGeral;
        totalProdutos += det.subtotalProdutos;
        totalIpi += det.valorIpi;
        totalSt += det.valorSt;
        qtdItensContabilizados += 1;
        const fKey = String(cotVenc.fornecedorId || cotVenc.fornecedor || '');
        if (fKey) {
          fornecedoresVencedoresSet.add(fKey);
          produtosAposDescItemPorForn[fKey] = (produtosAposDescItemPorForn[fKey] || 0) + det.subtotalAposDescItem;
        }
      }
    } else if (!isCotacaoReq) {
      const unit = Number(item.valor_unitario ?? item.valorUnitario ?? 0) || 0;
      const ipi = Math.max(0, Number(item.valorIpi ?? item.valor_ipi ?? 0) || 0);
      const st = Math.max(0, Number(item.valorSt ?? item.valor_st ?? 0) || 0);
      if (unit > 0 || ipi > 0 || st > 0) {
        const prod = qtdItem * unit;
        totalProdutosBruto += prod;
        totalProdutos += prod;
        totalIpi += ipi;
        totalSt += st;
        qtdItensContabilizados += 1;
      }
    }
  }

  let totalFrete = 0;
  let totalDescontoGeralFixo = 0;
  for (const fKey of fornecedoresVencedoresSet) {
    totalFrete += Math.max(0, Number(fretesMap?.[fKey] || 0) || 0);
    if (descontosMap && Object.prototype.hasOwnProperty.call(descontosMap, fKey)) {
      const dg = normalizarDescontoGlobal(descontosMap[fKey]);
      if (dg.tipo === 'valor' && dg.valor > 0) {
        const baseForn = Number((produtosAposDescItemPorForn[fKey] || 0).toFixed(2));
        const descForn = Number(Math.min(dg.valor, baseForn).toFixed(2));
        totalDescontoGeralFixo += descForn;
        totalProdutos = Math.max(0, totalProdutos - descForn);
      }
    }
  }

  const produtosBrutoRound = Number(totalProdutosBruto.toFixed(2));
  const descontoItemRound = Number(totalDescontoItem.toFixed(2));
  const descontoGeralRound = Number((totalDescontoGeralItens + totalDescontoGeralFixo).toFixed(2));
  const descontosRound = Number((descontoItemRound + descontoGeralRound).toFixed(2));
  const produtosRound = Number(Math.max(0, totalProdutos).toFixed(2));
  const ipiRound = Number(totalIpi.toFixed(2));
  const stRound = Number(totalSt.toFixed(2));
  const impostosRound = Number((ipiRound + stRound).toFixed(2));
  const freteRound = Number(totalFrete.toFixed(2));
  const geralRound = Number((produtosRound + impostosRound + freteRound).toFixed(2));

  return {
    totalProdutosBruto: produtosBrutoRound,
    totalDescontoItem: descontoItemRound,
    totalDescontoGeral: descontoGeralRound,
    totalDescontos: descontosRound,
    totalProdutos: produtosRound,
    totalIpi: ipiRound,
    totalSt: stRound,
    totalImpostos: impostosRound,
    totalFrete: freteRound,
    totalGeral: geralRound,
    qtdItensContabilizados
  };
}

/**
 * Resolve a capacidade de embalagem (quantidadePacote) ao aplicar itens extraídos/revisados,
 * respeitando capacidades explícitas > 1 (ex.: 10 CXB c/ 10 = 10x10 ou parciais 2 CXB c/ 12)
 * sem sobrescrever com regex ou Math.ceil.
 *
 * @param {Object} params
 * @param {Object} params.itemReq
 * @param {Object} params.itemEncontrado
 * @param {Object|null} [params.cotExistente]
 * @returns {number}
 */
export function resolverCapacidadePacoteExtracao({ itemReq = {}, itemEncontrado = {}, cotExistente = null }) {
  const tipoExtraido = String(itemEncontrado.tipoUnidade || cotExistente?.tipoUnidade || 'Unidade').trim();
  const qtdCotadaExtraida =
    itemEncontrado.quantidadeCotada !== undefined && itemEncontrado.quantidadeCotada !== null
      ? Number(itemEncontrado.quantidadeCotada)
      : (itemEncontrado.quantidade ? Number(itemEncontrado.quantidade) : null);

  let qtdPacoteExtraido =
    itemEncontrado.quantidadePacote !== undefined && itemEncontrado.quantidadePacote !== null && Number(itemEncontrado.quantidadePacote) > 0
      ? Number(itemEncontrado.quantidadePacote)
      : (Number(cotExistente?.quantidadePacote) > 0 ? Number(cotExistente.quantidadePacote) : 1);

  const unidReqNorm = String(itemReq.unidade || 'UN').trim().toUpperCase();
  const unidadesUnitariasReq = ['UN', 'UND', 'UNID', 'UNIDADE', 'PC', 'PÇ', 'PECA', 'PEÇA', 'SA', 'SC', 'SACO', 'ROLO', 'RL', 'CX', 'CAIXA', 'FD', 'FARDO', 'BALDE', 'BD', 'LATA', 'GALAO', 'GALÃO', 'GL', 'TAMBOR', 'TB', 'BOMBONA', 'BB', 'PACOTE', 'PCT', 'PAR', 'KIT', 'JG', 'JOGO', 'BARRA', 'BR'];
  const reqEhPeso = ['KG', 'KGS', 'QUILO', 'QUILOS', 'G', 'GR', 'GRAMA', 'GRAMAS', 'TON', 'TONELADA'].includes(unidReqNorm);
  const reqEhVolume = ['L', 'LT', 'LTS', 'LITRO', 'LITROS', 'ML'].includes(unidReqNorm);
  const reqEhComprimento = ['M', 'MT', 'MTS', 'METRO', 'METROS', 'CM', 'MM'].includes(unidReqNorm);

  const descTotal = `${itemReq.descricao || ''} ${itemEncontrado.descricao || ''} ${itemEncontrado.descricaoFornecedor || ''}`;
  const matchCap = descTotal.match(/(?:BALDE|TAMBOR|BOMBONA|GALAO|GALÃO|LATA|SACO|ROLO|BARRA|CX|CAIXA|PACOTE|FARDO)?\s*(\d+(?:[.,]\d+)?)\s*(LT|LTS|L|KG|KGS|G|M|MTS|MM|CM|UN|UND|PC|PÇ|PEÇAS|PECAS)\b/i);
  if (matchCap && Number(matchCap[1].replace(',', '.')) > 1) {
    const capDesc = Number(matchCap[1].replace(',', '.'));
    const unidCap = String(matchCap[2] || '').toUpperCase();
    const capEhPeso = ['KG', 'KGS', 'G'].includes(unidCap);
    const capEhVolume = ['L', 'LT', 'LTS'].includes(unidCap);
    const capEhComprimento = ['M', 'MT', 'MTS', 'MM', 'CM'].includes(unidCap);
    const capEhUnitaria = ['UN', 'UND', 'PC', 'PÇ', 'PEÇAS', 'PECAS'].includes(unidCap);

    const unidadeCompativel =
      (capEhUnitaria && unidadesUnitariasReq.includes(unidReqNorm)) ||
      (capEhPeso && reqEhPeso) ||
      (capEhVolume && reqEhVolume) ||
      (capEhComprimento && reqEhComprimento);

    if (unidadeCompativel) {
      if (qtdPacoteExtraido <= 1 && !isTipoUnitarioSimples(tipoExtraido)) {
        qtdPacoteExtraido = capDesc;
      }
    } else if (unidadesUnitariasReq.includes(unidReqNorm) && qtdPacoteExtraido === capDesc) {
      // Evita que medida de peso/comprimento/volume do nome do produto (ex: "50KG" ou "7m") vire capacidade de pacote quando a requisição é em UN
      qtdPacoteExtraido = 1;
    }
  }

  if (qtdCotadaExtraida > 0 && Number(itemReq.quantidade) > 0 && qtdCotadaExtraida >= Number(itemReq.quantidade)) {
    // Se já cotou na proporção 1:1 da requisição (ex: pediu 200 e cotou 200), a capacidade de pacote é 1
    qtdPacoteExtraido = 1;
  }

  return qtdPacoteExtraido > 0 ? qtdPacoteExtraido : 1;
}

/**
 * Seleciona a melhor cotação (menor custo efetivo / preço equivalente por unidade base)
 * de um item, ignorando cotações zeradas e fornecedores desmarcados.
 *
 * @param {Object} item
 * @param {Set<string>} [desmarcadosSet]
 * @returns {Object|null}
 */
export function selecionarMenorCotacaoItem(item, desmarcadosSet = null, req = null) {
  const cotacoesValidas = deduplicarCotacoes(item?.cotacoes || []).filter(c => {
    if (Number(c.valorUnitario) <= 0) return false;
    if (desmarcadosSet && desmarcadosSet.has(String(c.fornecedorId))) return false;
    return true;
  });
  if (cotacoesValidas.length === 0) return null;

  const qtdPedida = Number(item?.quantidade) > 0 ? Number(item.quantidade) : 1;
  const calcularCusto = (c) => {
    const det = req
      ? obterDetalhesCotacaoItemComDescontoGlobal(c, qtdPedida, req)
      : obterDetalhesCotacaoItem(c, qtdPedida);
    const custoEfetivo = (det.qtdAtendida > 0 && det.qtdAtendida < qtdPedida)
      ? (det.subtotal / det.qtdAtendida) * qtdPedida
      : det.subtotal;
    return { custoEfetivo, precoEquiv: det.precoUnitarioEquivalente };
  };

  return cotacoesValidas.reduce((min, atual) => {
    const resMin = calcularCusto(min);
    const resAtual = calcularCusto(atual);
    if (Math.abs(resAtual.custoEfetivo - resMin.custoEfetivo) > 0.009) {
      return resAtual.custoEfetivo < resMin.custoEfetivo ? atual : min;
    }
    return resAtual.precoEquiv < resMin.precoEquiv ? atual : min;
  });
}

/**
 * Detecta e normaliza a marca do produto a partir dos metadados da cotação e requisição
 * 
 * @param {Object} cot - Cotação do fornecedor
 * @param {Object} item - Item original da requisição
 * @returns {string}
 */
export function detectarMarca(cot, item) {
  // 1. Se a cotação já tem marca válida
  if (cot?.marca && cot.marca.trim() !== '' && cot.marca.trim() !== '-' && !/^(null|nulo|não informada|nao informada|n\/i)$/i.test(cot.marca.trim())) {
    return cot.marca.trim().toUpperCase();
  }

  // 2. Extrai marca da descrição da cotação do fornecedor (prioritária sobre o almoxarifado)
  const descForn = String(cot?.descricaoFornecedor || cot?.descricao_fornecedor || '').trim();
  if (descForn) {
    // Detecta padrão comum de sufixo no orçamento (ex: "DISCO CORTE INOX 115X1,0X22,23MM STD - BOSCH" -> "BOSCH")
    const matchSufixo = descForn.match(/[-–—/]\s*([A-Za-z0-9&.\s]{2,20})$/i);
    if (matchSufixo) {
      const possivelMarca = matchSufixo[1].trim().toUpperCase();
      if (!/^\d+(\.\d+)?\s*(M|MT|MTS|MM|CM|KG|KGS|G|GR|L|LT|LTS|V|W|HZ|UN|UND|PC|PÇ)$/i.test(possivelMarca) && possivelMarca.length >= 2) {
        return possivelMarca;
      }
    }
  }

  // 3. Se NÃO houver descricaoFornecedor, permite fallback na marca cadastrada do item da requisição
  if (!descForn && item?.marca && item.marca.trim() !== '' && item.marca.trim() !== '-' && !/^(null|nulo|não informada|nao informada|n\/i)$/i.test(item.marca.trim())) {
    return item.marca.trim().toUpperCase();
  }

  // 4. Quando descricaoFornecedor está preenchida, busca marcas conhecidas APENAS nela
  // (nunca na descrição do Almoxarifado, evitando herdar a marca pedida ex.: NORTON em cotação BOSCH/genérica).
  const textoParaBuscar = descForn
    ? descForn.toUpperCase()
    : `${cot?.descricao || ''} ${item?.descricao || ''}`.toUpperCase();

  const marcasConhecidas = [
    // Ferramentas, Suprimentos, Ferragens, Construção e Elétrica
    'BOSCH', 'NORTON', 'CISER', 'WORKER', 'DE TONI', 'DE-TONI', 'PLASTILIT', 'STARRETT',
    'TRAMONTINA', 'FERTAK', 'TEKBOND', 'IRWIN', 'TECHFIX', 'AMANCO', 'TIGRE', 'VONDER',
    'GEDORE', 'BELGO', 'GERDAU', 'CORFIO', 'SIL', 'STECK', 'SCHNEIDER', 'LORENZETTI',
    'DURIN', 'KRONA', 'FORTLEV', 'DEWALT', 'MAKITA', 'STANLEY', 'CARBORUNDUM', 'LOCTITE',
    'SIKA', 'QUARTZOLIT', 'VEDACIT', 'ARALDITE', 'ALBRATRON', 'WALSYWA', 'ANCORA',
    'JOMARCA', 'HARD', 'FEY', 'BELENUS', 'REXON', 'SOUZA DIAS',
    // Automotivo, Filtros, Peças Pesadas e Máquinas
    'MANN-FILTER', 'MANN FILTER', 'MANN', 'TECFIL', 'MAHLE', 'FRAM', 'WEG',
    'DONALDSON', 'VALEO', 'DELPHI', 'COFAP', 'SKF', 'NAKATA', 'FRAS-LE', 'FRASLE',
    'LONAFLEX', 'SACHS', 'LUK', 'GATES', 'CONTINENTAL', 'DAYCO', 'URBA', 'VOX',
    'MOBIL', 'LUBRAX', 'IPIRANGA', 'SHELL', 'CASTROL', 'WURTH', '3M', 'PARKER',
    'FLEETGUARD', 'HENGST', 'TURBO', 'SABO', 'TARANTO', 'SPAAL', 'BROSOL', 'SCHADEK',
    'ZM', 'MARILIA', 'KOSTAL', 'DORMAN', 'TIMKEN', 'NSK', 'FAG', 'INA', 'MONROE',
    'KYB', 'TRW', 'VARGA', 'FREMAX', 'HIPPER FREIOS', 'CINPAL', 'MWM', 'CUMMINS',
    'SCANIA', 'VOLVO', 'MERCEDES', 'IVECO', 'FORD', 'VOLKSWAGEN', 'VW', 'TOYOTA',
    'FIAT', 'GM', 'CHEVROLET', 'HONDA', 'HYUNDAI', 'RENAULT', 'NISSAN', 'JACTO',
    'STARA', 'JOHN DEERE', 'CASE', 'NEW HOLLAND', 'MASSEY FERGUSON', 'VALTRA'
  ];

  for (const m of marcasConhecidas) {
    const regex = new RegExp(`\\b${m.replace('-', '[- ]?')}\\b`, 'i');
    if (regex.test(textoParaBuscar)) {
      if (m === 'FRASLE') return 'FRAS-LE';
      if (m === 'DE-TONI') return 'DE TONI';
      return m;
    }
  }

  // 5. Códigos específicos de filtros e peças comuns
  if (/\bW\s?68\/?80\b/i.test(textoParaBuscar) || /\bWK\s?940\/?7\b/i.test(textoParaBuscar) || /\bC\s?24\s?024\b/i.test(textoParaBuscar)) {
    return 'MANN';
  }
  if (/\bPSL\s?[0-9]+/i.test(textoParaBuscar) || /\bPSC\s?[0-9]+/i.test(textoParaBuscar)) {
    return 'TECFIL';
  }

  return '-';
}

export default {
  CAPACIDADES_FIXAS,
  UNITARIOS_SIMPLES,
  TIPOS_EMBALAGEM,
  obterOpcoesEmbalagem,
  isItemOcultoOrcamento,
  filtrarItensAtivosOrcamento,
  isTipoUnitarioSimples,
  obterCapacidadeEfetiva,
  deduplicarCotacoes,
  normalizarDescontoGlobal,
  extrairDescontosLinhaCotacao,
  obterDescontoGlobalFornecedor,
  formatarDescontoItemTexto,
  obterPrecoUnitarioEquivalente,
  calcularQtdEmbalagens,
  calcularSubtotalOpcao,
  obterDetalhesCotacaoItem,
  calcularResumoFornecedoresCotacao,
  calcularBreakdownCotacaoRequisicao,
  resolverCapacidadePacoteExtracao,
  selecionarMenorCotacaoItem,
  detectarMarca
};

