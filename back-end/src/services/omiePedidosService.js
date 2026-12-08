/**
 * Serviço de Integração com a API de Pedido de Compra da Omie
 * Endpoint: https://app.omie.com.br/api/v1/produtos/pedidocompra/
 * Documentação: https://developer.omie.com.br/ → Compras → Pedido de Compra
 */

import omieProdutosService from './omieProdutosService.js';

const OMIE_PEDIDO_COMPRA_URL = 'https://app.omie.com.br/api/v1/produtos/pedidocompra/';
const RATE_LIMIT_MS = 350;

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function chamarOmie(method, params, endpoint = OMIE_PEDIDO_COMPRA_URL, retentativas = 1) {
  const appKey = process.env.OMIE_APP_KEY;
  const appSecret = process.env.OMIE_APP_SECRET;

  if (!appKey || !appSecret) {
    console.error(`[OMIE PEDIDO DE COMPRA] ❌ APP_KEY ou APP_SECRET não configurados no .env`);
    return { erro: true, mensagem: 'Credenciais Omie não configuradas' };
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
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await response.json();

      if (data.faultstring) {
        const msg = String(data.faultstring || '').trim();
        const code = String(data.faultcode || '').trim();
        const isRedundant = /REDUNDANT|Consumo redundante/i.test(msg) || /REDUNDANT/i.test(code);
        const isBloqueioApi = /MISUSE_API_PROCESS|API bloqueada por consumo indevido/i.test(msg) || /MISUSE_API_PROCESS/i.test(code);
        const matchSegundos = msg.match(/(\d+)\s*segundos?/i);
        const segundosEspera = matchSegundos ? Number(matchSegundos[1]) : (isRedundant ? 60 : 0);

        let mensagemFormatada = msg;
        if (isRedundant) {
          mensagemFormatada = `Consumo redundante detectado pela Omie em ${method}. Aguarde cerca de ${segundosEspera || 60} segundos antes de tentar novamente. (${msg})`;
        } else if (isBloqueioApi && segundosEspera > 0) {
          mensagemFormatada = `API Omie temporariamente bloqueada por limite de requisicoes. Aguarde ${segundosEspera} segundos para tentar novamente. (${msg})`;
        }

        console.error(`[OMIE PEDIDO DE COMPRA] Erro da Omie no metodo ${method}: ${msg} (${code || 'sem codigo'})`);
        return {
          erro: true,
          faultcode: code,
          mensagem: mensagemFormatada,
          mensagemOriginal: msg,
          redundant: isRedundant,
          bloqueioApi: isBloqueioApi,
          segundosEspera
        };
      }

      return { erro: false, dados: data };
    } catch (err) {
      if (tentativa < retentativas && (err.message.includes('fetch failed') || err.message.includes('ECONNRESET') || err.message.includes('ETIMEDOUT'))) {
        await sleep(600);
        continue;
      }
      console.error(`[OMIE PEDIDO DE COMPRA] ❌ Erro HTTP em ${method}: ${err.message}`);
      return { erro: true, mensagem: err.message };
    }
  }
}

/**
 * Cria um pedido de compra na Omie
 * @param {Object} opcoes 
 * @param {number} opcoes.codigoFornecedor 
 * @param {string} opcoes.etapa (Ex: '10' - Previsão, '20' - Efetivado)
 * @param {Array} opcoes.itens - Lista de itens do pedido
 */
async function criarPedidoCompra(opcoes) {
  const { codigoFornecedor, etapa = "10", itens = [] } = opcoes;

  console.log(`[OMIE PEDIDO DE COMPRA] 🛒 Gerando pedido para o fornecedor ${codigoFornecedor} com ${itens.length} itens...`);

  let dDtPrevisao = '';
  if (opcoes.dataPrevisao) {
    const [ano, mes, dia] = opcoes.dataPrevisao.split('-');
    dDtPrevisao = `${dia}/${mes}/${ano}`;
  }

  const produtosIncluir = [];

  for (let index = 0; index < itens.length; index++) {
    const item = itens[index];
    let nCodProd = Number(item.nCodProd || item.codigo_produto || (/^\d+$/.test(String(item.codigo_item || '')) ? item.codigo_item : 0)) || null;
    let cProduto = String(item.codigo || item.codigo_item || '').trim();

    // Se ja foi garantido na rota chamadora com nCodProd numerico valido e codigo PRD valido, evita nova consulta
    const jaGarantido = Boolean(nCodProd && nCodProd > 0 && cProduto && cProduto.toUpperCase().startsWith('PRD'));

    if (!jaGarantido) {
      try {
        const garantido = await omieProdutosService.garantirProdutoOmie(item);
        if (!garantido || garantido.erro || !garantido.nCodProd) {
          const msgFalha = garantido?.mensagem || `Nao foi possivel cadastrar ou validar o produto "${item.descricao || cProduto}" na Omie.`;
          console.error(`[OMIE PEDIDO DE COMPRA] Abortando IncluirPedCompra (Fail-Fast): ${msgFalha}`);
          return {
            erro: true,
            faultcode: garantido?.faultcode || 'PRODUTO_NAO_CADASTRADO_OMIE',
            mensagem: msgFalha,
            redundant: Boolean(garantido?.redundant),
            bloqueioApi: Boolean(garantido?.bloqueioApi),
            segundosEspera: garantido?.segundosEspera || 0
          };
        }
        nCodProd = Number(garantido.nCodProd);
        item.codigo_item = nCodProd;
        item.codigo_produto = nCodProd;
        if (garantido.cProduto) {
          cProduto = garantido.cProduto;
          item.codigo = garantido.cProduto;
        }
      } catch (errProd) {
        console.error(`[OMIE PEDIDO DE COMPRA] Excecao ao garantir produto "${cProduto}" na Omie: ${errProd.message}`);
        return {
          erro: true,
          faultcode: 'EXCECAO_GARANTIR_PRODUTO',
          mensagem: `Erro ao validar produto "${item.descricao || cProduto}" na Omie: ${errProd.message}`
        };
      }
    }

    if (!nCodProd || !Number.isFinite(Number(nCodProd)) || Number(nCodProd) <= 0) {
      return {
        erro: true,
        faultcode: 'PRODUTO_SEM_ID_OMIE',
        mensagem: `O item "${item.descricao || cProduto}" nao possui ID de produto valido na Omie. Pedido abortado para evitar erro 105.`
      };
    }

    const itemPayload = {
      cCodIntItem: `I-${Date.now().toString().slice(-8)}-${index}`,
      cDescricao: String(item.descricao || cProduto).trim(),
      nQtde: Number(item.quantidade) || 1,
      nValUnit: Number(item.valor_unitario) || 0,
      cObs: item.observacao || '',
      nCodProd: Number(nCodProd)
    };

    if (cProduto) {
      itemPayload.cProduto = cProduto;
      itemPayload.cCodIntProd = cProduto;
    }

    produtosIncluir.push(itemPayload);
  }

  const param = {
    cabecalho_incluir: {
      nCodFor: Number(codigoFornecedor),
      cCodIntPed: `P-${Date.now().toString().slice(-8)}`,
      cNumPedido: opcoes.numeroPedido || `COMPRA-${Date.now().toString().slice(-6)}`,
      cObs: opcoes.observacaoCabecalho || '',
      dDtPrevisao: dDtPrevisao || undefined
    },
    produtos_incluir: produtosIncluir
  };

  return chamarOmie('IncluirPedCompra', param);
}

/**
 * Altera a etapa de um pedido de compra na Omie
 * @param {number} nCodPed - ID interno do pedido na Omie
 * @param {string} etapa - Nova etapa (Ex: '20' - Faturamento pelo Fornecedor)
 */
async function alterarEtapaPedido(nCodPed, etapa) {
  console.log(`[OMIE PEDIDO DE COMPRA] 🔄 Alterando etapa do pedido ${nCodPed} para ${etapa}...`);
  
  const param = {
    cabecalho_alterar: {
      nCodPed: Number(nCodPed),
      cEtapa: etapa
    }
  };

  return chamarOmie('AlteraPedCompra', param);
}

/**
 * Consulta um pedido de compra na Omie pelo nCodPed, cCodIntPed ou cNumero
 * @param {Object} params - { nCodPed, cCodIntPed, cNumero }
 */
async function consultarPedidoCompraOmie(params = {}) {
  const payload = {};
  if (params.nCodPed) payload.nCodPed = Number(params.nCodPed);
  if (params.cCodIntPed) payload.cCodIntPed = String(params.cCodIntPed);
  if (params.cNumero) payload.cNumero = String(params.cNumero).replace(/\D/g, '');
  return chamarOmie('ConsultarPedCompra', payload);
}

/**
 * Pesquisa pedidos de compra na Omie
 */
async function pesquisarPedidosCompraOmie(filtros = {}) {
  const payload = {
    nPagina: Number(filtros.nPagina || 1),
    nRegsPorPagina: Number(filtros.nRegsPorPagina || 50),
    lApenasImportadoApi: 'N',
    lExibirPedidosPendentes: filtros.lExibirPedidosPendentes || 'S',
    lExibirPedidosFaturados: filtros.lExibirPedidosFaturados || 'S',
    lExibirPedidosRecebidos: filtros.lExibirPedidosRecebidos || 'S',
    lExibirPedidosCancelados: 'N',
    lExibirPedidosEncerrados: 'N'
  };
  if (filtros.dDataInicial) payload.dDataInicial = filtros.dDataInicial;
  if (filtros.dDataFinal) payload.dDataFinal = filtros.dDataFinal;
  if (filtros.cNumeroInicial) payload.cNumeroInicial = String(filtros.cNumeroInicial);
  if (filtros.cNumeroFinal) payload.cNumeroFinal = String(filtros.cNumeroFinal);
  return chamarOmie('PesquisarPedCompra', payload);
}

/**
 * Encerra um pedido de compra na Omie quando a entrada foi concluída via Nota de Entrada avulsa
 * Motivo padrão: 5708986979 ("Fornecedor emitiu um documento diferente de uma NF-e")
 */
async function encerrarPedidoCompraOmie({ nCodPed, cCodIntPed, nIdMotivoEnc = 5708986979, cObsEnc = 'Recebimento e conferência concluídos via Sistema Almoxarifado' }) {
  const payload = {
    nIdMotivoEnc: Number(nIdMotivoEnc),
    cObsEnc: String(cObsEnc)
  };
  if (nCodPed) payload.nCodPed = Number(nCodPed);
  if (cCodIntPed) payload.cCodIntPed = String(cCodIntPed);
  return chamarOmie('EncerraPedCompra', payload);
}

/**
 * Atualiza departamentos (rateio de custos), informações adicionais e observações no Pedido de Compra na Omie
 * Utiliza a operação oficial UpsertPedCompra com cabecalho_upsert e departamentos_upsert
 */
async function atualizarPedidoCompraOmie(opcoes = {}) {
  const { nCodPed, cCodIntPed, departamentos = [], informacoesAdicionais = {}, observacoes = '' } = opcoes;
  if (!nCodPed && !cCodIntPed) {
    return { erro: true, mensagem: 'nCodPed ou cCodIntPed é obrigatório para atualizar o pedido de compra' };
  }

  const cabecalho_upsert = {};
  if (nCodPed) cabecalho_upsert.nCodPed = Number(nCodPed);
  if (cCodIntPed) cabecalho_upsert.cCodIntPed = String(cCodIntPed);
  if (observacoes) cabecalho_upsert.cObs = String(observacoes);
  if (informacoesAdicionais.contato) cabecalho_upsert.cContato = String(informacoesAdicionais.contato);
  if (informacoesAdicionais.numeroContrato) cabecalho_upsert.cContrato = String(informacoesAdicionais.numeroContrato);
  if (informacoesAdicionais.numeroPedidoFornecedor) cabecalho_upsert.cNumPedido = String(informacoesAdicionais.numeroPedidoFornecedor);
  if (informacoesAdicionais.codigoProjeto || informacoesAdicionais.nCodProj || informacoesAdicionais.projeto) {
    const codProj = informacoesAdicionais.codigoProjeto || informacoesAdicionais.nCodProj || informacoesAdicionais.projeto;
    if (Number(codProj) > 0) cabecalho_upsert.nCodProj = Number(codProj);
  }
  if (informacoesAdicionais.codigoContaCorrente || informacoesAdicionais.nCodCC || informacoesAdicionais.contaCorrente) {
    const codCC = informacoesAdicionais.codigoContaCorrente || informacoesAdicionais.nCodCC || informacoesAdicionais.contaCorrente;
    if (Number(codCC) > 0) cabecalho_upsert.nCodCC = Number(codCC);
  }
  if (informacoesAdicionais.codigoCategoria || informacoesAdicionais.cCodCateg) {
    cabecalho_upsert.cCodCateg = String(informacoesAdicionais.codigoCategoria || informacoesAdicionais.cCodCateg);
  }

  const param = { cabecalho_upsert };

  if (Array.isArray(departamentos) && departamentos.length > 0) {
    param.departamentos_upsert = departamentos.map(d => ({
      cCodDepto: String(d.cCodDepto || d.codigo || d.cCodDepartamento),
      nPerc: Number(d.nPerc || d.percentual || d.pDepartamento || 100)
    }));
  }

  console.log(`[OMIE PEDIDO DE COMPRA] 🏢 Atualizando Departamentos e Informações Adicionais no Pedido de Compra #${nCodPed || cCodIntPed}...`);
  return chamarOmie('UpsertPedCompra', param);
}

export default {
  criarPedidoCompra,
  alterarEtapaPedido,
  consultarPedidoCompraOmie,
  pesquisarPedidosCompraOmie,
  encerrarPedidoCompraOmie,
  atualizarPedidoCompraOmie
};
