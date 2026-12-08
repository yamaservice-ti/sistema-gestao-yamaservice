/**
 * Serviço de Integração com a API de Remessa de Produtos da Omie
 * Endpoint: https://app.omie.com.br/api/v1/produtos/remessa/
 * Métodos: IncluirRemessa, ConsultarRemessa, StatusRemessa
 * 
 * Documentação: https://developer.omie.com.br/ → Vendas e NF-e → Remessa de Produtos
 */

const OMIE_REMESSA_URL = 'https://app.omie.com.br/api/v1/produtos/remessa/';
const OMIE_REMESSA_FAT_URL = 'https://app.omie.com.br/api/v1/produtos/remessafat/';

// Delay entre chamadas para respeitar o rate limit da Omie (~4 req/s)
const RATE_LIMIT_MS = 350;

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Faz uma chamada genérica para a API de Remessa da Omie
 */
async function chamarOmieRemessa(method, params, endpoint = OMIE_REMESSA_URL) {
  const appKey = process.env.OMIE_APP_KEY;
  const appSecret = process.env.OMIE_APP_SECRET;

  if (!appKey || !appSecret) {
    console.error('[OMIE REMESSA] ❌ APP_KEY ou APP_SECRET não configurados no .env');
    return { erro: true, mensagem: 'Credenciais Omie não configuradas' };
  }

  const payload = {
    call: method,
    app_key: appKey,
    app_secret: appSecret,
    param: [params]
  };

  console.log(`[OMIE REMESSA] 📤 Chamando ${method}...`);

  try {
    await sleep(RATE_LIMIT_MS);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await response.json();

    if (data.faultstring) {
      console.error(`[OMIE REMESSA] ⚠️ Erro da Omie: ${data.faultstring} (${data.faultcode || 'sem código'})`);
      return { erro: true, faultcode: data.faultcode, mensagem: data.faultstring };
    }

    console.log(`[OMIE REMESSA] ✅ ${method} executado com sucesso!`);
    return { erro: false, dados: data };
  } catch (err) {
    console.error(`[OMIE REMESSA] ❌ Erro HTTP: ${err.message}`);
    return { erro: true, mensagem: err.message };
  }
}

/**
 * Inclui uma nova remessa de produtos na Omie.
 * 
 * @param {Object} opcoes
 * @param {string} opcoes.codigoIntegracao  - Código de integração único (ex: "REQ-1781027320895")
 * @param {number} opcoes.codigoCliente     - nCodCli: Código do cliente/destinatário na Omie
 * @param {string} opcoes.dataPrevisao      - Data no formato DD/MM/AAAA
 * @param {string} opcoes.observacao        - Observação geral da remessa
 * @param {string} opcoes.codigoCategoria   - Categoria financeira (ex: "1.01.01")
 * @param {number} opcoes.codigoProjeto     - Código do projeto na Omie (opcional)
 * @param {Array}  opcoes.produtos          - Array de itens:
 *   @param {string} produto.codigoItemIntegracao - Código integração do item (único)
 *   @param {number} produto.codigoProduto        - nCodProd: codigo_produto da Omie
 *   @param {number} produto.quantidade           - Quantidade
 *   @param {number} produto.valorUnitario        - Valor unitário
 */
async function criarRemessa(opcoes) {
  const {
    codigoIntegracao,
    codigoCliente,
    codigoVendedor,
    codigoDepartamento = null,
    nomeDepartamento = '',
    concluirAutomaticamente = true,
    dataPrevisao,
    observacao = '',
    codigoCategoria = '1.01.01',
    codigoProjeto = 0,
    numeroOS = '',
    nomeProjeto = '',
    produtos = []
  } = opcoes;

  if (!codigoCliente || codigoCliente <= 0) {
    console.error('[OMIE REMESSA] ❌ Código do cliente obrigatório e deve ser > 0');
    return { erro: true, mensagem: 'Código do cliente não informado' };
  }

  if (produtos.length === 0) {
    console.error('[OMIE REMESSA] ❌ Nenhum produto informado para a remessa');
    return { erro: true, mensagem: 'Nenhum produto informado' };
  }

  // Monta o array de produtos no formato da API
  const produtosOmie = produtos.map((p, index) => {
    const item = {
      cCodItInt: p.codigoItemIntegracao || `${codigoIntegracao}-ITEM-${index + 1}`,
      nCodProd: p.codigoProduto,
      nQtde: p.quantidade,
      nValUnit: p.valorUnitario || 0.01
    };
    if (p.codigoLocalEstoque > 0) {
      item.codigo_local_estoque = p.codigoLocalEstoque;
    }
    return item;
  });

  const valorTotalRemessa = produtos.reduce((acc, p) => acc + ((Number(p.quantidade) || 0) * (Number(p.valorUnitario) || 0)), 0);

  const paramRemessa = {
    cabec: {
      cCodIntRem: codigoIntegracao,
      nCodCli: codigoCliente,
      dPrevisao: dataPrevisao || new Date().toLocaleDateString('pt-BR')
    },
    infAdic: {
      cCodCateg: codigoCategoria,
      cConsFinal: 'S'
    },
    obs: {
      cObs: observacao || `Remessa gerada pelo Sistema Almoxarifado - ${codigoIntegracao}`
    },
    produtos: produtosOmie
  };

  // Se houver departamento informado, adicionar rateio padrão Omie
  if (codigoDepartamento) {
    paramRemessa.departamentos = [
      {
        cCodDep: String(codigoDepartamento),
        nValDep: Number(valorTotalRemessa.toFixed(2)) || 0.01,
        nPercDep: 100
      }
    ];
  }

  // Identificação clara em infAdic e obs para garantia visual e contábil na Omie
  const infoDeptoStr = nomeDepartamento || codigoDepartamento ? `Depto: ${nomeDepartamento || codigoDepartamento}` : '';
  if (infoDeptoStr) {
    paramRemessa.infAdic.cDadosAdic = paramRemessa.infAdic.cDadosAdic
      ? `${paramRemessa.infAdic.cDadosAdic} | ${infoDeptoStr}`
      : infoDeptoStr;
    if (!paramRemessa.obs.cObs.includes('Depto:')) {
      paramRemessa.obs.cObs = `${paramRemessa.obs.cObs} | ${infoDeptoStr}`;
    }
  }

  // Identificação completa da OS / Projeto em infAdic e obs para nunca chegar cortado na Omie
  const infoOSCompleta = (nomeProjeto && nomeProjeto.length >= (numeroOS || '').length ? nomeProjeto : (numeroOS || nomeProjeto || '')).trim();
  if (infoOSCompleta) {
    const osIdentificacao = `OS / Projeto: ${infoOSCompleta}`;
    paramRemessa.infAdic.cDadosAdic = paramRemessa.infAdic.cDadosAdic
      ? `${paramRemessa.infAdic.cDadosAdic} | ${osIdentificacao}`
      : osIdentificacao;
    if (!paramRemessa.obs.cObs.includes('OS:')) {
      paramRemessa.obs.cObs = `${paramRemessa.obs.cObs} | ${osIdentificacao}`;
    }
  }

  // Adiciona vendedor se informado
  if (codigoVendedor > 0) {
    paramRemessa.cabec.nCodVend = Number(codigoVendedor);
  }

  // Adiciona projeto se informado (pertence exclusivamente à tag infAdic na API de Remessas como inteiro)
  const nCodProjInt = Number(codigoProjeto);
  if (nCodProjInt > 0) {
    paramRemessa.infAdic.nCodProj = nCodProjInt;
  }

  console.log(`[OMIE REMESSA] 📋 Remessa ${codigoIntegracao}: ${produtos.length} item(ns) | Cliente: ${codigoCliente} | Depto: ${codigoDepartamento || 'N/A'} (${nomeDepartamento || 'N/A'}) | Vendedor: ${codigoVendedor || 'N/A'} | Projeto: ${codigoProjeto || 'N/A'}`);

  let resultado = await chamarOmieRemessa('IncluirRemessa', paramRemessa);

  const isRateLimit = (res) => Boolean(
    res?.erro && (
      String(res.faultcode || '').includes('MISUSE_API_PROCESS') ||
      String(res.mensagem || '').includes('MISUSE_API_PROCESS') ||
      String(res.mensagem || '').includes('consumo indevido')
    )
  );

  // Fallback de resiliência: se o schema SOAP da Omie rejeitar a tag departamentos no IncluirRemessa, retenta sem a tag (exceto se for bloqueio de rate limit)
  if (resultado.erro && !isRateLimit(resultado) && paramRemessa.departamentos && (
    (resultado.mensagem && resultado.mensagem.toLowerCase().includes('departamento'))
  )) {
    console.warn(`[OMIE REMESSA] Schema SOAP da Omie nao aceitou a tag 'departamentos' no IncluirRemessa (${resultado.mensagem}). Tentando novamente com departamento registrado em infAdic/obs...`);
    delete paramRemessa.departamentos;
    resultado = await chamarOmieRemessa('IncluirRemessa', paramRemessa);
  }

  // Idempotência avançada: se a remessa já foi criada na Omie (ex: oscilação na resposta HTTP em retry anterior),
  // recuperamos a remessa existente via cCodIntRem em vez de acusar erro para o operador
  if (resultado.erro && resultado.mensagem && (
    resultado.mensagem.toLowerCase().includes('já cadastrado') ||
    resultado.mensagem.toLowerCase().includes('já existe') ||
    resultado.mensagem.toLowerCase().includes('duplicad') ||
    resultado.mensagem.toLowerCase().includes('ccodintrem')
  )) {
    console.warn(`[OMIE REMESSA] 🔄 Remessa ${codigoIntegracao} já constava na Omie (${resultado.mensagem}). Recuperando via idempotência...`);
    try {
      const consultaExistente = await consultarRemessa(0, codigoIntegracao);
      if (!consultaExistente.erro && consultaExistente.dados) {
        const nCodEncontrado = consultaExistente.dados.nCodRem || consultaExistente.dados.cabec?.nCodRem;
        const cNumEncontrado = consultaExistente.dados.cNumeroRemessa || consultaExistente.dados.cabec?.cNumeroRemessa;
        console.log(`[OMIE REMESSA] 🎯 Remessa recuperada com sucesso por idempotência! nCodRem: ${nCodEncontrado}`);
        resultado = {
          erro: false,
          dados: {
            ...consultaExistente.dados,
            nCodRem: nCodEncontrado,
            cCodIntRem: codigoIntegracao,
            cNumeroRemessa: cNumEncontrado
          },
          idempotente: true
        };
      }
    } catch (eIdemp) {
      console.warn(`[OMIE REMESSA] Aviso ao recuperar remessa existente por cCodIntRem:`, eIdemp.message);
    }
  }

  if (!resultado.erro && resultado.dados) {
    console.log(`[OMIE REMESSA] 🎉 Remessa criada/identificada! nCodRem: ${resultado.dados.nCodRem || 'N/A'} | cCodIntRem: ${resultado.dados.cCodIntRem || codigoIntegracao}`);

    // Tenta obter o número sequencial visível no ERP (ex: 42504 / 42.504)
    if (!resultado.dados.cNumero && !resultado.dados.cNumeroRemessa && resultado.dados.nCodRem) {
      try {
        const resStatus = await statusRemessa(resultado.dados.nCodRem, resultado.dados.cCodIntRem);
        if (!resStatus.erro && resStatus.dados?.cNumeroRemessa) {
          resultado.dados.cNumeroRemessa = resStatus.dados.cNumeroRemessa;
          console.log(`[OMIE REMESSA] 🔢 Número oficial da Remessa obtido da Omie: ${resStatus.dados.cNumeroRemessa}`);
        }
      } catch (eNum) {
        // Ignora silenciosamente se a consulta imediata oscilar
      }
    }

    // Conclusão/Faturamento automático da Remessa no Omie
    if (concluirAutomaticamente && (resultado.dados.nCodRem || resultado.dados.cCodIntRem)) {
      console.log(`[OMIE REMESSA] ⏳ Disparando conclusão automática da remessa no Omie...`);
      try {
        const resultadoConclusao = await concluirRemessa(resultado.dados.nCodRem, resultado.dados.cCodIntRem);
        if (!resultadoConclusao.erro) {
          console.log(`[OMIE REMESSA] ✅ Remessa Concluída com sucesso na Omie (Faturada/Baixada)!`);
          resultado.concluida = true;
          resultado.dadosConclusao = resultadoConclusao.dados;
        } else if (resultadoConclusao.mensagem && (
          resultadoConclusao.mensagem.toLowerCase().includes('faturad') ||
          resultadoConclusao.mensagem.toLowerCase().includes('concluíd') ||
          resultadoConclusao.mensagem.toLowerCase().includes('concluid') ||
          resultadoConclusao.mensagem.toLowerCase().includes('encerrad')
        )) {
          console.log(`[OMIE REMESSA] ✅ Remessa já estava Concluída/Faturada na Omie!`);
          resultado.concluida = true;
          resultado.dadosConclusao = resultadoConclusao.dados;
        } else {
          console.warn(`[OMIE REMESSA] ⚠️ Remessa criada, mas retorno ao concluir automaticamente: ${resultadoConclusao.mensagem}`);
          resultado.concluida = false;
          resultado.mensagemConclusao = resultadoConclusao.mensagem;
        }
      } catch (errConc) {
        console.warn(`[OMIE REMESSA] ⚠️ Exceção ao concluir remessa:`, errConc.message);
        resultado.concluida = false;
      }
    } else {
      console.log(`[OMIE REMESSA] 📌 Remessa mantida como PENDENTE na Omie (para conferência e rateio por departamentos no ERP).`);
      resultado.concluida = false;
    }
  }

  return resultado;
}

/**
 * Consulta os dados de uma remessa existente.
 * @param {number} nCodRem  - Código da remessa na Omie
 * @param {string} cCodIntRem - Código de integração (alternativa)
 */
async function consultarRemessa(nCodRem = 0, cCodIntRem = '') {
  await sleep(RATE_LIMIT_MS);
  const param = {};
  if (nCodRem && Number(nCodRem) > 0) param.nCodRem = Number(nCodRem);
  if (cCodIntRem && String(cCodIntRem).trim()) param.cCodIntRem = String(cCodIntRem).trim();
  return chamarOmieRemessa('ConsultarRemessa', param);
}

/**
 * Retorna o status de uma remessa (se foi faturada, cancelada, etc.)
 * @param {number} nCodRem  - Código da remessa na Omie
 * @param {string} cCodIntRem - Código de integração (alternativa)
 */
async function statusRemessa(nCodRem = 0, cCodIntRem = '') {
  await sleep(RATE_LIMIT_MS);
  const param = {};
  if (nCodRem && Number(nCodRem) > 0) param.nCodRem = Number(nCodRem);
  if (cCodIntRem && String(cCodIntRem).trim()) param.cCodIntRem = String(cCodIntRem).trim();
  return chamarOmieRemessa('StatusRemessa', param);
}

/**
 * Conclui (fatura) uma remessa existente.
 * @param {number} nCodRem  - Código da remessa na Omie
 * @param {string} cCodIntRem - Código de integração (alternativa)
 */
async function concluirRemessa(nCodRem = 0, cCodIntRem = '') {
  await sleep(RATE_LIMIT_MS);
  return chamarOmieRemessa('ConcluirRemessa', {
    nCodRem: nCodRem,
    cCodIntRem: cCodIntRem
  }, OMIE_REMESSA_FAT_URL);
}

/**
 * Cancela uma remessa existente (quando ainda pendente de faturamento na Omie)
 * @param {number} nCodRem  - Código da remessa na Omie
 * @param {string} cCodIntRem - Código de integração (alternativa)
 */
async function cancelarRemessa(nCodRem = 0, cCodIntRem = '') {
  await sleep(RATE_LIMIT_MS);
  const param = {};
  if (nCodRem && Number(nCodRem) > 0) param.nCodRem = Number(nCodRem);
  if (cCodIntRem && String(cCodIntRem).trim()) param.cCodIntRem = String(cCodIntRem).trim();
  return chamarOmieRemessa('CancelarRemessa', param, OMIE_REMESSA_FAT_URL);
}

export default {
  criarRemessa,
  consultarRemessa,
  statusRemessa,
  concluirRemessa,
  cancelarRemessa
};
