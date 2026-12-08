import crypto from 'crypto';
import getDb from '../config/database.js';

const OMIE_NOTA_ENTRADA_URL = 'https://app.omie.com.br/api/v1/produtos/notaentrada/';
const OMIE_NOTA_FATURAMENTO_URL = 'https://app.omie.com.br/api/v1/produtos/notaentradafat/';
const OMIE_RECEBIMENTO_NFE_URL = 'https://app.omie.com.br/api/v1/produtos/recebimentonfe/';
const OMIE_FORMAS_PAG_URL = 'https://app.omie.com.br/api/v1/produtos/formaspagcompras/';
const OMIE_CATEGORIAS_URL = 'https://app.omie.com.br/api/v1/geral/categorias/';
const OMIE_NFE_URL = 'https://app.omie.com.br/api/v1/produtos/nfe/';
const OMIE_ETAPA_FAT_URL = 'https://app.omie.com.br/api/v1/produtos/etapafat/';
const RATE_LIMIT_MS = 350;
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
let cacheFormasPag = null;
let cacheCategorias = null;

async function chamarApiOmie(url, method, params, retentativas = 1) {
  const appKey = process.env.OMIE_APP_KEY;
  const appSecret = process.env.OMIE_APP_SECRET;

  if (!appKey || !appSecret) {
    return { erro: true, mensagem: 'Credenciais Omie não configuradas (.env)' };
  }

  const payload = {
    call: method,
    app_key: appKey,
    app_secret: appSecret,
    param: [params]
  };

  for (let tentativa = 0; tentativa <= retentativas; tentativa++) {
    try {
      await sleep(RATE_LIMIT_MS);
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await response.json();
      if (data.faultstring) {
        return { erro: true, faultcode: data.faultcode, mensagem: data.faultstring };
      }
      return { erro: false, dados: data };
    } catch (err) {
      if (tentativa < retentativas && (err.message.includes('fetch failed') || err.message.includes('ECONNRESET') || err.message.includes('ETIMEDOUT'))) {
        await sleep(600);
        continue;
      }
      return { erro: true, mensagem: err.message };
    }
  }
}

/**
 * Cadastra uma nova Nota de Entrada no Omie
 * API: /api/v1/produtos/notaentrada/ -> IncluirNotaEnt
 */
export async function incluirNotaEntradaOmie(dadosNota) {
  const numNotaLimpo = String(dadosNota.cNumeroNota || '').trim();
  const rawIdInt = dadosNota.cCodIntNotaEnt || (dadosNota.cNumPedido ? `${dadosNota.cNumPedido}-NE` : `NE-${numNotaLimpo || Date.now()}`);
  const idInt = String(rawIdInt).slice(0, 20);

  // Estrutura complexa: cabec (estritamente conforme WSDL oficial da Omie)
  // NOTA: cNumeroNotaEnt é gerado automaticamente pela Omie e NUNCA deve ser enviado na inclusão
  const cabec = {
    cCodIntNotaEnt: idInt,
    nCodCli: Number(dadosNota.nCodFor || dadosNota.nCodCli || 0),
    dPrevisao: dadosNota.dDtEntrada || new Date().toLocaleDateString('pt-BR'),
    cGeraFinanceiro: dadosNota.gerarFinanceiro !== false ? 'S' : 'N'
  };

  // Se gera financeiro, a Omie exige estritamente cCodParc e nQtdeParc
  if (cabec.cGeraFinanceiro === 'S') {
    const qtdeParcelas = Number(dadosNota.nQtdeParc || (Array.isArray(dadosNota.parcelas) ? dadosNota.parcelas.length : 1) || 1);
    cabec.nQtdeParc = qtdeParcelas;

    if (dadosNota.cCodParc) {
      cabec.cCodParc = String(dadosNota.cCodParc);
    } else {
      const formas = await listarFormasPagComprasOmie();
      if (formas && formas.length > 0) {
        const formaComp = formas.find(f => Number(f.nQtdeParc) === qtdeParcelas) ||
                          formas.find(f => String(f.cCodigo) === '999') ||
                          formas.find(f => String(f.cCodigo) === '000') ||
                          formas[0];
        cabec.cCodParc = String(formaComp.cCodigo);
      } else {
        cabec.cCodParc = qtdeParcelas > 1 ? '999' : '000';
      }
    }
  }

  if (dadosNota.nCodVend) cabec.nCodVend = Number(dadosNota.nCodVend);

  // Resolução dinâmica e oficial da Categoria de Despesa da Omie
  let codCategoriaFinal = dadosNota.codigoCategoria || '';
  const categorias = await listarCategoriasOmie();

  if (categorias && categorias.length > 0) {
    const matchCod = categorias.find(c => c.codigo === String(codCategoriaFinal).trim());
    if (matchCod) {
      codCategoriaFinal = matchCod.codigo;
    } else {
      const termoBusca = String(dadosNota.categoriaCompra || 'CONSUMO').toUpperCase();
      const matchDesc = categorias.find(c => 
        c.totalizadora !== 'S' && (
          (c.descricao && c.descricao.toUpperCase().includes(termoBusca)) ||
          (c.descricao && termoBusca.includes(c.descricao.toUpperCase())) ||
          (c.descricao_padrao && c.descricao_padrao.toUpperCase().includes(termoBusca))
        )
      ) || categorias.find(c => 
        c.totalizadora !== 'S' && (
          (c.descricao && c.descricao.toUpperCase().includes('USO E CONSUMO')) ||
          (c.descricao && c.descricao.toUpperCase().includes('CONSUMO')) ||
          (c.descricao && c.descricao.toUpperCase().includes('MATERIAL')) ||
          (c.descricao && c.descricao.toUpperCase().includes('COMPRA'))
        )
      ) || categorias.find(c => 
        c.totalizadora !== 'S' && (c.conta_despesa === 'S' || c.codigo?.startsWith('2.'))
      );

      if (matchDesc) {
        codCategoriaFinal = matchDesc.codigo;
        console.log(`[OMIE NOTA ENTRADA] 🏷️ Categoria de despesa resolvida no Omie: ${matchDesc.codigo} - ${matchDesc.descricao}`);
      }
    }
  }

  if (!codCategoriaFinal) {
    codCategoriaFinal = '2.01.97'; // Grupo 2 (Compra de Material Para Uso e Consumo)
  }

  // Estrutura complexa: infAdic (estritamente conforme WSDL oficial da Omie)
  const infAdic = {
    cCodCateg: String(codCategoriaFinal),
    cConsFinal: 'S'
  };

  if (dadosNota.cNumPedido) infAdic.cPedido = String(dadosNota.cNumPedido);
  if (dadosNota.cContato) infAdic.cContato = String(dadosNota.cContato);
  if (dadosNota.nCodProj) infAdic.nCodProj = Number(dadosNota.nCodProj);
  if (dadosNota.nCodCC) infAdic.nCodCC = Number(dadosNota.nCodCC);
  if (dadosNota.dadosAdicionais || dadosNota.cDadosAdic) {
    infAdic.cDadosAdic = String(dadosNota.dadosAdicionais || dadosNota.cDadosAdic);
  }

  // Vinculação oficial com a NF-e do Fornecedor (chave de 44 dígitos)
  const chaveLimpa = String(dadosNota.cChaveNfe || '').replace(/\D/g, '');
  if (chaveLimpa.length === 44 || numNotaLimpo) {
    infAdic.nfRelacionada = {
      cChaveRef: chaveLimpa,
      nNFRef: numNotaLimpo,
      cSerieRef: String(dadosNota.cSerie || '1'),
      dtEmissaoRef: dadosNota.dDtEmissao || new Date().toLocaleDateString('pt-BR'),
      cnpjEmitRef: String(dadosNota.cnpjEmitente || '').replace(/\D/g, ''),
      cUfRef: String(dadosNota.ufEmitente || 'PA')
    };
  }

  // Resolução de CFOP com alinhamento interestadual e formato X.XXX
  const ufEmit = String(dadosNota.ufEmitente || 'PA').trim().toUpperCase();
  const ufDest = 'PA';

  // Estrutura complexa: produtos (estritamente conforme WSDL oficial da Omie)
  const produtos = (dadosNota.itens || []).map((item, index) => {
    let cfopFormatado = String(item.cCFOP || item.cfop || '2.556').trim();
    if (ufEmit !== ufDest && cfopFormatado.startsWith('1')) {
      cfopFormatado = '2' + cfopFormatado.slice(1);
    }
    if (/^\d{4}$/.test(cfopFormatado)) {
      cfopFormatado = cfopFormatado.replace(/(\d)(\d{3})/, '$1.$2');
    }

    const itemPayload = {
      cCodItInt: String(item.cCodItInt || `${idInt}-IT-${index + 1}`).slice(0, 20),
      nQtde: Number(item.nQtde || item.quantidade || 1),
      nValUnit: Number(item.nValUnit || item.valorUnitario || 0),
      cCFOP: cfopFormatado,
      cAcaoItem: 'I'
    };

    if (item.nCodProd) {
      itemPayload.nCodProd = Number(item.nCodProd);
    } else if (item.cCodProdInt) {
      itemPayload.cCodProdInt = String(item.cCodProdInt);
    } else if (item.cCodProd || item.codigo) {
      itemPayload.cCodProdInt = String(item.cCodProd || item.codigo);
    }

    if (item.cNCM || item.ncm) {
      itemPayload.cNCM = String(item.cNCM || item.ncm).replace(/\D/g, '');
    }

    if (item.codigo_local_estoque) {
      itemPayload.codigo_local_estoque = Number(item.codigo_local_estoque);
    }

    // Tags fiscais obrigatórias da Omie na inclusão de nota de entrada
    const trib = item.tributos || {};
    itemPayload.ICMS = {
      cSitTrib: String(trib.icms?.cst || item.cSitTribICMS || '90'),
      cOrigem: String(trib.icms?.origem || item.cOrigemICMS || '0'),
      cModBC: String(trib.icms?.modalidadeBc || '3'),
      nRedBC: Number(trib.icms?.reducaoBcPerc || 0),
      nBC: Number(trib.icms?.baseCalculo || item.vBCICMS || 0),
      nAliq: Number(trib.icms?.aliquotaPerc || item.pICMS || 0)
    };

    itemPayload.PIS = {
      cSitTribPIS: String(trib.pis?.cst || '99'),
      cTpCalcPIS: 'B',
      nBCPIS: Number(trib.pis?.baseCalculo || 0),
      nAliqPIS: Number(trib.pis?.aliquotaPerc || 0)
    };

    itemPayload.COFINS = {
      cSitTribCOFINS: String(trib.cofins?.cst || '99'),
      cTpCalcCOFINS: 'B',
      nBCCOFINS: Number(trib.cofins?.baseCalculo || 0),
      nAliqCOFINS: Number(trib.cofins?.aliquotaPerc || 0)
    };

    return itemPayload;
  });

  const param = {
    cabec,
    infAdic,
    produtos,
    obs: {
      cObs: dadosNota.observacoes || `Recebimento registrado via Sistema Almoxarifado - ${idInt}`
    }
  };

  if (dadosNota.departamentos && dadosNota.departamentos.length > 0) {
    param.departamentos = dadosNota.departamentos.map(d => ({
      cCodDepto: String(d.cCodDepto || d.cCodDep || d.codigo),
      nValor: Number(d.nValor || d.nValDep || d.valor || 0),
      nPerc: Number(d.nPerc || d.nPercDep || d.percentual || 100)
    }));
  } else if (dadosNota.nCodDep) {
    param.departamentos = [
      {
        cCodDepto: String(dadosNota.nCodDep),
        nValor: Number(dadosNota.nValorTotal || 0),
        nPerc: 100
      }
    ];
  }

  console.log('📦 [Omie] Enviando IncluirNotaEnt:', JSON.stringify(param, null, 2));
  return await chamarApiOmie(OMIE_NOTA_ENTRADA_URL, 'IncluirNotaEnt', param);
}

/**
 * Move a nota para o status "Conferido" no Omie
 * API: /api/v1/produtos/notaentradafat/ -> ConferirNotaEnt
 */
export async function conferirNotaEntradaOmie(nCodNotaEnt, cCodIntNotaEnt = '') {
  return await chamarApiOmie(OMIE_NOTA_FATURAMENTO_URL, 'ConferirNotaEnt', {
    nCodNotaEnt: Number(nCodNotaEnt || 0),
    cCodIntNotaEnt: String(cCodIntNotaEnt || '')
  });
}

/**
 * Conclui a nota no Omie (efetiva estoque e gera Contas a Pagar no Financeiro)
 * API: /api/v1/produtos/notaentradafat/ -> ConcluirNotaEnt
 */
export async function concluirNotaEntradaOmie(nCodNotaEnt, cCodIntNotaEnt = '') {
  return await chamarApiOmie(OMIE_NOTA_FATURAMENTO_URL, 'ConcluirNotaEnt', {
    nCodNotaEnt: Number(nCodNotaEnt || 0),
    cCodIntNotaEnt: String(cCodIntNotaEnt || '')
  });
}

/**
 * Cancela uma nota de entrada no Omie
 * API: /api/v1/produtos/notaentradafat/ -> CancelarNotaEnt
 */
export async function cancelarNotaEntradaOmie(nCodNotaEnt, cCodIntNotaEnt = '') {
  return await chamarApiOmie(OMIE_NOTA_FATURAMENTO_URL, 'CancelarNotaEnt', {
    nCodNotaEnt: Number(nCodNotaEnt || 0),
    cCodIntNotaEnt: String(cCodIntNotaEnt || '')
  });
}

/**
 * Duplica uma nota de entrada no Omie
 * API: /api/v1/produtos/notaentradafat/ -> DuplicarNotaEnt
 */
export async function duplicarNotaEntradaOmie(nCodNotaEnt, cCodIntNotaEnt = '') {
  return await chamarApiOmie(OMIE_NOTA_FATURAMENTO_URL, 'DuplicarNotaEnt', {
    nCodNotaEnt: Number(nCodNotaEnt || 0),
    cCodIntNotaEnt: String(cCodIntNotaEnt || '')
  });
}

/**
 * Consulta uma nota de entrada existente no Omie
 * API: /api/v1/produtos/notaentrada/ -> ConsultarNotaEnt
 */
export async function consultarNotaEntradaOmie({ nCodNotaEnt, cCodIntNotaEnt, cChaveNfe }) {
  const param = {};
  if (nCodNotaEnt) param.nCodNotaEnt = Number(nCodNotaEnt);
  if (cCodIntNotaEnt) param.cCodIntNotaEnt = String(cCodIntNotaEnt);
  if (cChaveNfe) param.cChaveNfe = String(cChaveNfe).replace(/\D/g, '');

  return await chamarApiOmie(OMIE_NOTA_ENTRADA_URL, 'ConsultarNotaEnt', param);
}

/**
 * Lista as notas de entrada cadastradas no Omie
 * API: /api/v1/produtos/notaentrada/ -> ListarNotaEnt
 */
export async function listarNotasEntradaOmie(pagina = 1, registrosPorPagina = 50) {
  return await chamarApiOmie(OMIE_NOTA_ENTRADA_URL, 'ListarNotaEnt', {
    nPagina: pagina,
    nRegistrosPorPagina: registrosPorPagina
  });
}

/**
 * Consulta uma NF-e no módulo de Recebimento de NF-e da Omie (SEFAZ DFe)
 * API: /api/v1/produtos/recebimentonfe/ -> ConsultarRecebimento
 */
export async function consultarRecebimentoNFeOmie(chaveNfe, nIdReceb = 0) {
  const param = {};
  if (nIdReceb && Number(nIdReceb) > 0) {
    param.nIdReceb = Number(nIdReceb);
  } else if (chaveNfe) {
    param.cChaveNfe = String(chaveNfe).replace(/\D/g, '');
  }
  return await chamarApiOmie(OMIE_RECEBIMENTO_NFE_URL, 'ConsultarRecebimento', param);
}

/**
 * Altera os dados de uma NF-e no Recebimento de NF-e da Omie
 * API: /api/v1/produtos/recebimentonfe/ -> AlterarRecebimento
 * Sanitiza para enviar apenas nIdReceb OU cChaveNfe (evita erro SOAP 202)
 */
export async function alterarRecebimentoNFeOmie(dados = {}) {
  const param = { ...dados };
  if (param.ide) {
    param.ide = { ...param.ide };
    if (param.ide.nIdReceb && Number(param.ide.nIdReceb) > 0) {
      delete param.ide.cChaveNfe;
      param.ide.nIdReceb = Number(param.ide.nIdReceb);
    } else if (param.ide.cChaveNfe) {
      delete param.ide.nIdReceb;
      param.ide.cChaveNfe = String(param.ide.cChaveNfe).replace(/\D/g, '');
    }
    delete param.nIdReceb;
    delete param.cChaveNfe;
  } else if (param.nIdReceb && Number(param.nIdReceb) > 0) {
    param.ide = { nIdReceb: Number(param.nIdReceb) };
    delete param.nIdReceb;
    delete param.cChaveNfe;
  } else if (param.cChaveNfe) {
    param.ide = { cChaveNfe: String(param.cChaveNfe).replace(/\D/g, '') };
    delete param.nIdReceb;
    delete param.cChaveNfe;
  }
  return await chamarApiOmie(OMIE_RECEBIMENTO_NFE_URL, 'AlterarRecebimento', param);
}

/**
 * Altera a etapa de um recebimento de NF-e na Omie
 * API: /api/v1/produtos/recebimentonfe/ -> AlterarEtapaRecebimento
 * IMPORTANTE: Preencher apenas nIdReceb OU cChaveNfe.
 */
export async function alterarEtapaRecebimentoNFeOmie(chaveNfe, nIdReceb = 0, etapa = '80') {
  const param = { cEtapa: String(etapa) };
  if (nIdReceb && Number(nIdReceb) > 0) {
    param.nIdReceb = Number(nIdReceb);
  } else if (chaveNfe) {
    param.cChaveNfe = String(chaveNfe).replace(/\D/g, '');
  }
  return await chamarApiOmie(OMIE_RECEBIMENTO_NFE_URL, 'AlterarEtapaRecebimento', param);
}

/**
 * Conclui o Recebimento de uma NF-e no Omie
 * API: /api/v1/produtos/recebimentonfe/ -> ConcluirRecebimento / AlterarEtapaRecebimento
 * Chama ConcluirRecebimento primeiro (que registra o recebimento oficial, baixa o pedido de compra e processa estoque/financeiro).
 */
export async function concluirRecebimentoNFeOmie(chaveNfe, nIdReceb = 0, etapa = '80') {
  const param = { cEtapa: String(etapa) };
  if (nIdReceb && Number(nIdReceb) > 0) {
    param.nIdReceb = Number(nIdReceb);
  } else if (chaveNfe) {
    param.cChaveNfe = String(chaveNfe).replace(/\D/g, '');
  }

  // 1. Chama ConcluirRecebimento primeiro (efetiva a entrada da NF-e, baixa o Pedido de Compra e define cRecebido = 'S')
  const resConcluir = await chamarApiOmie(OMIE_RECEBIMENTO_NFE_URL, 'ConcluirRecebimento', param);
  if (!resConcluir.erro || (resConcluir.mensagem && resConcluir.mensagem.toLowerCase().includes('conclu'))) {
    // 2. Garante que a etapa na esteira esteja avançada para 80 (Conferido)
    await chamarApiOmie(OMIE_RECEBIMENTO_NFE_URL, 'AlterarEtapaRecebimento', param).catch(() => {});
    return { erro: false, dados: resConcluir.dados || { cDescStatus: 'Recebimento concluído com sucesso' } };
  }

  // 3. Fallback caso ConcluirRecebimento retorne aviso mas permita avanço de etapa
  const resEtapa = await chamarApiOmie(OMIE_RECEBIMENTO_NFE_URL, 'AlterarEtapaRecebimento', param);
  if (!resEtapa.erro) {
    return resEtapa;
  }

  return resConcluir;
}

/**
 * Lista recebimentos de NF-e cadastrados no Omie
 * API: /api/v1/produtos/recebimentonfe/ -> ListarRecebimentos
 */
export async function listarRecebimentosNFeOmie(filtros = {}) {
  const param = {
    nPagina: Number(filtros.nPagina || filtros.pagina || 1),
    nRegistrosPorPagina: Number(filtros.nRegistrosPorPagina || filtros.registrosPorPagina || 50)
  };
  if (filtros.dDtRecebDe) param.dDtRecebDe = filtros.dDtRecebDe;
  if (filtros.dDtRecebAte) param.dDtRecebAte = filtros.dDtRecebAte;
  if (filtros.cEtapa) param.cEtapa = String(filtros.cEtapa);
  return await chamarApiOmie(OMIE_RECEBIMENTO_NFE_URL, 'ListarRecebimentos', param);
}

/**
 * Busca o nIdReceb de uma NF-e através da consulta direta ou nas últimas páginas da listagem
 */
export async function obterIdRecebimentoPorChave(chaveNfe) {
  const chaveLimpa = String(chaveNfe || '').replace(/\D/g, '');
  if (!chaveLimpa) return null;

  try {
    // 1. Consulta direta pelo endpoint oficial com a chave da NF-e
    const resCons = await consultarRecebimentoNFeOmie(chaveLimpa);
    if (!resCons.erro && (resCons.dados?.cabec?.nIdReceb || resCons.dados?.nIdReceb)) {
      return resCons.dados?.cabec?.nIdReceb || resCons.dados?.nIdReceb;
    }

    // 2. Busca nas últimas páginas de ListarRecebimentos (Omie ordena do mais antigo para o mais recente)
    const resPag1 = await listarRecebimentosNFeOmie({ nPagina: 1, nRegistrosPorPagina: 50 });
    if (!resPag1.erro && resPag1.dados) {
      const totalPaginas = Number(resPag1.dados.nTotalPaginas || 1);
      const paginasParaChecar = [totalPaginas];
      if (totalPaginas > 1) paginasParaChecar.push(totalPaginas - 1);
      if (totalPaginas > 2) paginasParaChecar.push(1);

      for (const pag of paginasParaChecar) {
        const res = pag === 1 ? resPag1 : await listarRecebimentosNFeOmie({ nPagina: pag, nRegistrosPorPagina: 50 });
        const lista = res.dados?.recebimentos || res.dados?.recebimentos_cadastro || res.dados?.cadastros || [];
        const item = lista.find(r => {
          const c1 = String(r.cChaveNFe || r.cChaveNfe || r.cabec?.cChaveNFe || r.cabec?.cChaveNfe || r.ide?.cChaveNFe || '').replace(/\D/g, '');
          return c1 === chaveLimpa;
        });
        if (item) {
          return item.cabec?.nIdReceb || item.nIdReceb || item.ide?.nIdReceb || null;
        }
      }
    }
  } catch (e) {
    console.warn('[OMIE RECEBIMENTO] ⚠️ Erro ao buscar recebimento por chave:', e.message);
  }
  return null;
}

/**
 * Busca um recebimento de NF-e recente na Omie pelo fornecedor, CNPJ, número da NF ou valor total
 * Útil quando a NF-e já caiu na esteira SEFAZ DFe da Omie mas o usuário ainda não informou os 44 dígitos.
 */
export async function buscarRecebimentoPorFornecedorOuNumero({ nIdFornecedor, cnpj, numeroNF, valorTotal }) {
  try {
    const resPag1 = await listarRecebimentosNFeOmie({ nPagina: 1, nRegistrosPorPagina: 50 });
    if (resPag1.erro || !resPag1.dados) return null;

    const totalPaginas = Number(resPag1.dados.nTotalPaginas || 1);
    const paginasParaChecar = [totalPaginas];
    if (totalPaginas > 1) paginasParaChecar.push(totalPaginas - 1);

    const cnpjLimpo = String(cnpj || '').replace(/\D/g, '');
    const numNfLimpo = String(numeroNF || '').replace(/\D/g, '').replace(/^0+/, '');
    const valAlvo = Number(valorTotal || 0);

    for (const pag of paginasParaChecar) {
      const res = pag === 1 ? resPag1 : await listarRecebimentosNFeOmie({ nPagina: pag, nRegistrosPorPagina: 50 });
      const lista = (res.dados?.recebimentos || []).slice().reverse();

      for (const r of lista) {
        const cab = r.cabec || {};
        const cnpjCab = String(cab.cCNPJ_CPF || '').replace(/\D/g, '');
        const numCab = String(cab.cNumeroNFe || '').replace(/\D/g, '').replace(/^0+/, '');
        const valCab = Number(cab.nValorNFe || 0);
        const idForCab = Number(cab.nIdFornecedor || 0);

        const mesmoFornecedor = (nIdFornecedor && idForCab === Number(nIdFornecedor)) ||
                                (cnpjLimpo && cnpjLimpo.length >= 11 && cnpjCab === cnpjLimpo);

        if (!mesmoFornecedor) continue;

        if (numNfLimpo && numCab && numNfLimpo === numCab) {
          return {
            nIdReceb: cab.nIdReceb,
            cChaveNFe: cab.cChaveNFe || cab.cChaveNfe,
            cNumeroNFe: cab.cNumeroNFe,
            cSerieNFe: cab.cSerieNFe,
            nValorNFe: valCab,
            cabec: cab
          };
        }

        if (valAlvo > 0 && Math.abs(valCab - valAlvo) < 0.05) {
          return {
            nIdReceb: cab.nIdReceb,
            cChaveNFe: cab.cChaveNFe || cab.cChaveNfe,
            cNumeroNFe: cab.cNumeroNFe,
            cSerieNFe: cab.cSerieNFe,
            nValorNFe: valCab,
            cabec: cab
          };
        }
      }
    }
  } catch (e) {
    console.warn('[OMIE RECEBIMENTO] ⚠️ Erro ao buscar recebimento por fornecedor/número:', e.message);
  }
  return null;
}

/**
 * Reverte o recebimento de uma NF-e na Omie
 * API: /api/v1/produtos/recebimentonfe/ -> ReverterRecebimento
 */
export async function reverterRecebimentoNFeOmie(chaveNfe, nIdReceb = 0, etapa = '00') {
  const param = { cEtapa: String(etapa) };
  if (nIdReceb && Number(nIdReceb) > 0) {
    param.nIdReceb = Number(nIdReceb);
  } else if (chaveNfe) {
    param.cChaveNfe = String(chaveNfe).replace(/\D/g, '');
  }
  return await chamarApiOmie(OMIE_RECEBIMENTO_NFE_URL, 'ReverterRecebimento', param);
}

/**
 * Lista as formas de pagamento de compras cadastradas no Omie
 * API: /api/v1/produtos/formaspagcompras/ -> ListarFormasPagCompras
 */
export async function listarFormasPagComprasOmie() {
  if (cacheFormasPag && cacheFormasPag.length > 0) return cacheFormasPag;
  try {
    const res = await chamarApiOmie(OMIE_FORMAS_PAG_URL, 'ListarFormasPagCompras', {
      pagina: 1,
      registros_por_pagina: 50
    });
    if (!res.erro && res.dados?.cadastros) {
      cacheFormasPag = res.dados.cadastros;
      return cacheFormasPag;
    }
  } catch (e) {
    console.warn('[OMIE FORMAS PAG] ⚠️ Não foi possível listar formas de pagamento:', e.message);
  }
  return [];
}

/**
 * Lista as categorias cadastradas no Omie (plano de contas) com paginação completa
 * API: /api/v1/geral/categorias/ -> ListarCategorias
 */
export async function listarCategoriasOmie() {
  if (cacheCategorias && cacheCategorias.length > 0) return cacheCategorias;
  try {
    let pagina = 1;
    let totalPaginas = 1;
    const todasCategorias = [];

    while (pagina <= totalPaginas && pagina <= 8) {
      const res = await chamarApiOmie(OMIE_CATEGORIAS_URL, 'ListarCategorias', {
        pagina,
        registros_por_pagina: 100,
        filtrar_apenas_ativo: 'S'
      });
      if (res.erro || !res.dados?.categoria_cadastro) break;
      totalPaginas = res.dados.total_de_paginas || 1;
      todasCategorias.push(...res.dados.categoria_cadastro);
      pagina++;
    }

    if (todasCategorias.length > 0) {
      cacheCategorias = todasCategorias;
      return cacheCategorias;
    }
  } catch (e) {
    console.warn('[OMIE CATEGORIAS] ⚠️ Falha ao listar categorias:', e.message);
  }
  return [];
}

/**
 * Importa o XML de uma NF-e para a esteira de Recebimento de NF-e da Omie
 * API: /api/v1/produtos/nfe/ -> ImportarNFe
 */
export async function importarNFeOmie(dados) {
  let xmlLimpo = String(dados.cXmlNFe || '').trim();
  
  if (xmlLimpo) {
    xmlLimpo = xmlLimpo.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!xmlLimpo.includes('&lt;') && xmlLimpo.includes('<')) {
      xmlLimpo = xmlLimpo
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
    }
  }

  const chaveLimpa = String(dados.cChaveNFe || '').replace(/\D/g, '');
  const md5Hash = dados.cMd5NFe || (xmlLimpo 
    ? crypto.createHash('md5').update(xmlLimpo).digest('hex') 
    : crypto.createHash('md5').update(chaveLimpa || 'NFE').digest('hex'));

  const payload = {
    cAppNome: dados.cAppNome || 'GeradorNFe',
    cAppVersao: dados.cAppVersao || '1.01.02',
    cAppId: dados.cAppId || 'NFe01',
    cChaveNFe: chaveLimpa,
    cXmlNFe: xmlLimpo,
    cMd5NFe: md5Hash,
    cOperacao: dados.cOperacao || '11',
    cOrigem: 'API',
    nCliente: Number(dados.nCliente || dados.nCodCli || dados.nCodFor || 0),
    cCategoria: dados.cCategoria || '2.01.97',
    nContaCorrente: Number(dados.nContaCorrente || 0),
    codigo_local_estoque: Number(dados.codigo_local_estoque || 687827873),
    lNaoMovEstoque: dados.lNaoMovEstoque !== false,
    lNaoGerarTitulo: dados.lNaoGerarTitulo === true,
    lNaoIncluirCliente: false,
    lNaoIncluirProduto: true
  };

  return await chamarApiOmie(OMIE_NFE_URL, 'ImportarNFe', payload);
}

/**
 * Consulta as etapas de faturamento disponíveis para o recebimento
 * API: /api/v1/produtos/etapafat/ -> ListarEtapasFaturamento
 */
export async function listarEtapasFaturamentoOmie() {
  try {
    return await chamarApiOmie(OMIE_ETAPA_FAT_URL, 'ListarEtapasFaturamento', {
      pagina: 1,
      registros_por_pagina: 50
    });
  } catch (e) {
    console.warn('[OMIE ETAPAS] ⚠️ Erro ao listar etapas de faturamento:', e.message);
    return { erro: true, mensagem: e.message };
  }
}

export default {
  incluirNotaEntradaOmie,
  conferirNotaEntradaOmie,
  concluirNotaEntradaOmie,
  cancelarNotaEntradaOmie,
  duplicarNotaEntradaOmie,
  consultarNotaEntradaOmie,
  listarNotasEntradaOmie,
  consultarRecebimentoNFeOmie,
  alterarRecebimentoNFeOmie,
  alterarEtapaRecebimentoNFeOmie,
  concluirRecebimentoNFeOmie,
  listarRecebimentosNFeOmie,
  reverterRecebimentoNFeOmie,
  listarFormasPagComprasOmie,
  listarCategoriasOmie,
  importarNFeOmie,
  obterIdRecebimentoPorChave,
  buscarRecebimentoPorFornecedorOuNumero,
  listarEtapasFaturamentoOmie
};
