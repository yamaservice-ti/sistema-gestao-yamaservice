import getDb from '../config/database.js';

const OMIE_PEDIDO_COMPRA_URL = 'https://app.omie.com.br/api/v1/produtos/pedidocompra/';
const OMIE_NF_CONSULTAR_URL = 'https://app.omie.com.br/api/v1/produtos/nfconsultar/';
const RATE_LIMIT_MS = 350;
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

let sincronizacaoEmAndamento = false;

async function chamarOmie(method, params) {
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

  try {
    await sleep(RATE_LIMIT_MS);
    const response = await fetch(OMIE_PEDIDO_COMPRA_URL, {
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
    return { erro: true, mensagem: err.message };
  }
}

async function chamarOmieNFConsultar(method, params) {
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

  try {
    await sleep(RATE_LIMIT_MS);
    const response = await fetch(OMIE_NF_CONSULTAR_URL, {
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
    return { erro: true, mensagem: err.message };
  }
}

/**
 * Decodifica entidades HTML/XML comuns vindas dos retornos SOAP da Omie.
 */
function decodificarEntidadesXml(str) {
  if (!str || typeof str !== 'string') return str || '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

/**
 * Sincroniza os pedidos de compra e notas fiscais de entrada da Omie para a tabela compras_historico_omie no MariaDB.
 * Roda em background ou via CLI sem bloquear o sistema.
 * @param {number} limitePaginas Número de páginas de 50 registros a sincronizar (padrão 15 = 750 registros)
 * @param {object} options Opções de execução (todasPaginasPed, todasPaginasNF, sincronizarPedidos, sincronizarNFe, logger)
 */
export async function sincronizarHistoricoComprasOmie(limitePaginas = 15, options = {}) {
  const limitePed = options.todasPaginasPed ? 99999 : (options.limitePaginasPed || limitePaginas);
  const limiteNF = options.todasPaginasNF ? 99999 : (options.limitePaginasNF || limitePaginas);
  const syncPed = options.sincronizarPedidos !== false;
  const syncNF = options.sincronizarNFe !== false;
  const log = typeof options.logger === 'function' ? options.logger : console.log;

  if (sincronizacaoEmAndamento) {
    log('[OMIE COMPRAS] Sincronização de compras já em andamento. Aguardando...');
    return { sucesso: false, mensagem: 'Sincronização já em andamento' };
  }

  sincronizacaoEmAndamento = true;
  const descPed = options.todasPaginasPed ? 'TODAS' : `${limitePed}`;
  const descNF = options.todasPaginasNF ? 'TODAS' : `${limiteNF}`;
  log(`[OMIE COMPRAS] Iniciando sincronização do histórico de compras (Pedidos: até ${descPed} pags, NF-e: até ${descNF} pags)...`);

  try {
    const db = await getDb();

    // 1. Carregar mapa de fornecedores da tabela fornecedores_omie para resolução imediata de nomes
    const rowsForn = await db.all(`SELECT codigo, razao_social, dados_json FROM fornecedores_omie`);
    const mapaFornecedores = new Map();

    for (const f of rowsForn) {
      let nome = f.razao_social || '';
      try {
        const dj = JSON.parse(f.dados_json || '{}');
        nome = dj.nome_fantasia || dj.razao_social || nome;
        if (dj.codigo_cliente_omie) mapaFornecedores.set(String(dj.codigo_cliente_omie), nome);
        if (dj.codigo_cliente) mapaFornecedores.set(String(dj.codigo_cliente), nome);
      } catch {
        // Ignora erro de JSON inválido na requisição local
      }
      if (f.codigo) mapaFornecedores.set(String(f.codigo), nome);
    }

    // 2. Carregar mapa de produtos para resolver IDs numéricos da Omie (ex: 12204450761 -> 'PRD02971')
    const rowsProd = await db.all(`SELECT codigo, dados_json FROM produtos_omie`);
    const mapaIdParaCodigo = new Map();
    for (const p of rowsProd) {
      mapaIdParaCodigo.set(String(p.codigo), p.codigo);
      try {
        const dj = JSON.parse(p.dados_json || '{}');
        const numId = dj.codigo_produto || dj.nCodProd || dj.codigo_produto_omie;
        if (numId) mapaIdParaCodigo.set(String(numId), p.codigo);
      } catch {
        // Ignora
      }
    }

    let itensPedSalvos = 0;
    let paginasPedProcessadas = 0;

    // 1. Sincroniza Pedidos de Compra Internos via PesquisarPedCompra
    if (syncPed) {
      log('[OMIE COMPRAS] Fase 1: Sincronizando Pedidos de Compra (PesquisarPedCompra)...');
      for (let pagina = 1; pagina <= limitePed; pagina++) {
        const resPesquisa = await chamarOmie('PesquisarPedCompra', {
          nPagina: pagina,
          nRegsPorPagina: 50,
          lApenasImportadoApi: 'F',
          lExibirPedidosPendentes: 'T',
          lExibirPedidosFaturados: 'T',
          lExibirPedidosRecebidos: 'T',
          lExibirPedidosEncerrados: 'T',
          lExibirPedidosRecParciais: 'T',
          lExibirPedidosFatParciais: 'T'
        });

        if (resPesquisa.erro) {
          if (resPesquisa.mensagem && resPesquisa.mensagem.includes('Não existem registros')) {
            break;
          }
          console.warn(`[OMIE COMPRAS] Aviso na página ${pagina} de pedidos:`, resPesquisa.mensagem);
          break;
        }

        const pedidos = resPesquisa.dados?.pedidos_pesquisa || [];
        if (pedidos.length === 0) break;

        const totalPagsPed = Number(resPesquisa.dados?.nTotPaginas || 0);
        paginasPedProcessadas++;

        for (const ped of pedidos) {
          const cab = ped.cabecalho_consulta || ped.cabecalho || {};
          const produtosPed = ped.produtos_consulta || ped.produtos || [];

          const codPedOmie = String(cab.nCodPed || '');
          const numPedido = String(cab.cNumero || cab.nCodPed || '');
          const dataCompra = String(cab.dIncData || cab.dDtEmissao || cab.dDtPrevisao || '');
          const fornId = String(cab.nCodFor || cab.nCodCli || cab.nCodForn || '0');
          const fornCnpj = String(cab.cCnpjCpfFor || cab.cCnpjCpf || cab.cnpj_cpf || '');

          let fornNome = decodificarEntidadesXml(mapaFornecedores.get(fornId) || cab.cRazaoSocial || cab.cNomeFantasia || cab.cContato || '');
          if (!fornNome && fornId !== '0') {
            fornNome = `Fornecedor Omie #${fornId}`;
          } else if (!fornNome) {
            fornNome = 'Fornecedor Omie';
          }

          for (let idx = 0; idx < produtosPed.length; idx++) {
            const item = produtosPed[idx];
            const codItemOmie = String(item.nCodItem || `${codPedOmie}_${idx}`).slice(0, 190);
            const rawCod = String(item.cProduto || item.cCodIntProd || item.nCodProd || '').trim();
            const codProduto = String(mapaIdParaCodigo.get(rawCod) || rawCod).trim().slice(0, 190);
            const descProduto = decodificarEntidadesXml(String(item.cDescricao || '').trim()).slice(0, 500);
            const qtde = Number(item.nQtde || 0);
            const valUnit = Number(item.nValUnit || 0);
            const valTot = Number(item.nValTot || item.nValMerc || (qtde * valUnit));
            const jsonStr = JSON.stringify({ item, cabecalho: cab });
            const numPedidoDoc = String(numPedido).slice(0, 100);
            const fornNomeDoc = String(fornNome).slice(0, 255);

            try {
              await db.run(`
                INSERT INTO compras_historico_omie (
                  codigo_item_omie, numero_pedido, codigo_pedido_omie, data_compra,
                  fornecedor_id, fornecedor_nome, fornecedor_cnpj, codigo_produto,
                  descricao_produto, quantidade, valor_unitario, valor_total, dados_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                  numero_pedido = VALUES(numero_pedido),
                  data_compra = VALUES(data_compra),
                  fornecedor_id = VALUES(fornecedor_id),
                  fornecedor_nome = VALUES(fornecedor_nome),
                  fornecedor_cnpj = VALUES(fornecedor_cnpj),
                  codigo_produto = VALUES(codigo_produto),
                  descricao_produto = VALUES(descricao_produto),
                  quantidade = VALUES(quantidade),
                  valor_unitario = VALUES(valor_unitario),
                  valor_total = VALUES(valor_total)
              `, [
                codItemOmie, numPedidoDoc, codPedOmie, dataCompra,
                fornId, fornNomeDoc, fornCnpj, codProduto,
                descProduto, qtde, valUnit, valTot, jsonStr
              ]);

              itensPedSalvos++;
            } catch (itemErr) {
              console.warn(`[OMIE COMPRAS] Aviso ao salvar item de pedido ${codItemOmie}:`, itemErr.message);
            }
          }
        }

        log(`[OMIE COMPRAS] Pedidos: Página ${pagina}${totalPagsPed ? `/${totalPagsPed}` : ''} processada (${pedidos.length} pedidos, ${itensPedSalvos} itens acumulados).`);
        if (totalPagsPed && pagina >= totalPagsPed) break;
      }
    }

    let itensNFSalvos = 0;
    let paginasNFProcessadas = 0;

    // 2. Sincroniza Notas Fiscais de Entrada de Fornecedores via ListarNF (nfconsultar) com tpNF: '0'
    if (syncNF) {
      try {
        log(`[OMIE COMPRAS] Fase 2: Sincronizando NF-e de Entrada de Fornecedores (ListarNF tpNF=0)...`);
        for (let pagNF = 1; pagNF <= limiteNF; pagNF++) {
          const resNF = await chamarOmieNFConsultar('ListarNF', {
            pagina: pagNF,
            registros_por_pagina: 50,
            tpNF: '0',
            ordem_decrescente: 'S'
          });

          if (resNF.erro) {
            if (resNF.mensagem && resNF.mensagem.includes('Não existem registros')) break;
            console.warn(`[OMIE COMPRAS] Aviso ListarNF página ${pagNF}:`, resNF.mensagem);
            break;
          }

          const totalPagsNF = Number(resNF.dados?.total_de_paginas || 0);
          const notas = resNF.dados?.nfCadastro || [];
          if (!Array.isArray(notas) || notas.length === 0) break;

          paginasNFProcessadas++;

          for (const nf of notas) {
            const ide = nf.ide || {};
            const compl = nf.compl || {};
            const dest = nf.nfDestInt || {};
            const emit = nf.nfEmitInt || {};

            const rawNumNF = String(ide.nNF || compl.nIdNF || '').trim();
            let numNF = rawNumNF;
            if (numNF.toUpperCase().startsWith('NF-E')) {
              numNF = numNF.replace(/^NF-E\s*/i, 'NF-e ');
            } else if (numNF) {
              numNF = `NF-e ${numNF}`;
            } else {
              numNF = 'NF-e S/N';
            }

            const idNF = String(compl.nIdNF || ide.nNF || rawNumNF);
            const dataCompra = String(ide.dEmi || ide.dSaiEnt || ide.dReg || '');
            const fornId = String(dest.nCodCli || emit.nCodEmp || '0');
            const fornNome = decodificarEntidadesXml(dest.cRazao || emit.cRazao || mapaFornecedores.get(fornId) || 'Fornecedor Omie');
            const fornCnpj = dest.cnpj_cpf || emit.cnpj_cpf || '';

            const itens = nf.det || [];
            for (let idx = 0; idx < itens.length; idx++) {
              const d = itens[idx];
              const prod = d.prod || {};
              const nfProdInt = d.nfProdInt || {};

              const rawCod = String(nfProdInt.cCodProdInt || prod.cProd || nfProdInt.nCodProd || '').trim();
              const codProduto = String(mapaIdParaCodigo.get(rawCod) || rawCod).trim().slice(0, 190);
              const descProduto = decodificarEntidadesXml(String(prod.xProd || '').trim()).slice(0, 500);
              const qtde = Number(prod.qCom || 0);
              const valUnit = Number(prod.vUnCom || 0);
              const valTot = Number(prod.vProd || (qtde * valUnit));
              const codItemOmie = String(`NFE_${idNF}_${nfProdInt.nCodItem || idx}`).slice(0, 190);
              const jsonStr = JSON.stringify({ tipo: 'OMIE_NFE', nf, item: d });
              const numNFDoc = String(numNF).slice(0, 100);
              const fornNomeDoc = String(fornNome).slice(0, 255);

              try {
                await db.run(`
                  INSERT INTO compras_historico_omie (
                    codigo_item_omie, numero_pedido, codigo_pedido_omie, data_compra,
                    fornecedor_id, fornecedor_nome, fornecedor_cnpj, codigo_produto,
                    descricao_produto, quantidade, valor_unitario, valor_total, dados_json
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                  ON DUPLICATE KEY UPDATE
                    numero_pedido = VALUES(numero_pedido),
                    data_compra = VALUES(data_compra),
                    fornecedor_id = VALUES(fornecedor_id),
                    fornecedor_nome = VALUES(fornecedor_nome),
                    fornecedor_cnpj = VALUES(fornecedor_cnpj),
                    codigo_produto = VALUES(codigo_produto),
                    descricao_produto = VALUES(descricao_produto),
                    quantidade = VALUES(quantidade),
                    valor_unitario = VALUES(valor_unitario),
                    valor_total = VALUES(valor_total)
                `, [
                  codItemOmie, numNFDoc, idNF, dataCompra,
                  fornId, fornNomeDoc, fornCnpj, codProduto,
                  descProduto, qtde, valUnit, valTot, jsonStr
                ]);

                itensNFSalvos++;
              } catch (itemErr) {
                console.warn(`[OMIE COMPRAS] Aviso ao salvar item de NF-e ${codItemOmie}:`, itemErr.message);
              }
            }
          }

          log(`[OMIE COMPRAS] NF-e Entrada: Página ${pagNF}${totalPagsNF ? `/${totalPagsNF}` : ''} processada (${notas.length} notas, ${itensNFSalvos} itens acumulados).`);
          if (totalPagsNF && pagNF >= totalPagsNF) break;
        }
      } catch (eNF) {
        console.warn('[OMIE COMPRAS] Aviso ao sincronizar NF-e de entrada:', eNF.message);
      }
    }

    const totalItensSalvos = itensPedSalvos + itensNFSalvos;
    const paginasProcessadas = paginasPedProcessadas + paginasNFProcessadas;
    log(`[OMIE COMPRAS] Sincronização concluída com sucesso: ${totalItensSalvos} itens salvos (${itensPedSalvos} pedidos, ${itensNFSalvos} NF-e).`);
    return {
      sucesso: true,
      totalItensSalvos,
      paginasProcessadas,
      paginasPedProcessadas,
      paginasNFProcessadas,
      itensPedSalvos,
      itensNFSalvos
    };

  } catch (error) {
    console.error('[OMIE COMPRAS] Erro ao sincronizar pedidos de compra:', error.message);
    return { sucesso: false, erro: error.message };
  } finally {
    sincronizacaoEmAndamento = false;
  }
}

/**
 * Busca o histórico real de compras de um produto na tabela MariaDB compras_historico_omie.
 * Resposta ultrarrápida (menos de 5ms).
 * Se o produto não tiver histórico de compra, oferece o valor de catálogo como fallback.
 */
export async function buscarHistoricoComprasOmie(codigoProduto, limite = 6) {
  try {
    const db = await getDb();
    const codLimpo = String(codigoProduto).trim();

    // 1. Encontrar o nCodProd e descrição cadastrada em produtos_omie
    const rowProd = await db.get(`SELECT * FROM produtos_omie WHERE codigo = ?`, [codLimpo]);
    let descProd = '';
    let precoCatalogo = null;

    if (rowProd) {
      descProd = rowProd.descricao || '';
      precoCatalogo = Number(rowProd.valor_unitario || 0);
    }

    // 2. Buscar compras anteriores na tabela local sincronizada do MariaDB
    const query = `
      SELECT * FROM compras_historico_omie
      WHERE codigo_produto = ?
         OR (descricao_produto = ? AND ? != '')
      ORDER BY id DESC
      LIMIT 100
    `;
    const rows = await db.all(query, [codLimpo, descProd, descProd]);

    const historicoAchado = [];
    const fornecedoresVistos = new Set();

    for (const r of rows) {
      const fornId = String(r.fornecedor_id || '0');
      const valUnit = Number(r.valor_unitario || 0);

      if (valUnit <= 0) continue;

      // Evita duplicar o mesmo fornecedor caso ele tenha fornecido múltiplas vezes
      const chaveFornecedor = fornId !== '0' ? fornId : r.fornecedor_nome;
      if (fornecedoresVistos.has(chaveFornecedor)) continue;
      fornecedoresVistos.add(chaveFornecedor);

      historicoAchado.push({
        id: String(r.codigo_item_omie || r.id),
        fornecedorId: fornId !== '0' ? fornId : '',
        fornecedorNome: r.fornecedor_nome || 'Fornecedor Omie',
        valorUnitario: valUnit.toFixed(2),
        previsaoDias: '',
        dataCompra: r.data_compra || '',
        numeroPedidoOmie: r.numero_pedido || '',
        isUltimaCompra: true
      });

      if (historicoAchado.length >= limite) break;
    }

    // Se encontramos histórico real de pedidos de compra, retornamos!
    if (historicoAchado.length > 0) {
      return historicoAchado;
    }

    // 3. Fallback inteligente: se não houve compras desse item mas existe preço de catálogo na Omie
    if (precoCatalogo && precoCatalogo > 0) {
      return [{
        id: `cat_${codLimpo}`,
        fornecedorId: '',
        fornecedorNome: 'Referência Catálogo Omie',
        valorUnitario: precoCatalogo.toFixed(2),
        previsaoDias: '',
        dataCompra: rowProd?.atualizado_em || '',
        numeroPedidoOmie: 'Catálogo',
        isUltimaCompra: false,
        isReferenciaOmie: true
      }];
    }

    return [];

  } catch (error) {
    console.error(`[OMIE COMPRAS] Erro ao consultar compras locais do produto ${codigoProduto}:`, error.message);
    return [];
  }
}

/**
 * Retorna o histórico completo e estatísticas de compras de um produto específico
 * integrando pedidos sincronizados da Omie e recebimentos fiscais/locais do Almoxarifado.
 */
export async function obterHistoricoCompletoComprasProduto(codigoProduto) {
  try {
    const db = await getDb();
    const codLimpo = String(codigoProduto).trim();

    // 1. Busca produto para pegar descrição e unidade
    const rowProd = await db.get(`SELECT * FROM produtos_omie WHERE codigo = ?`, [codLimpo]);
    const descProd = rowProd?.descricao || '';
    let numIdProd = null;
    try {
      const dj = JSON.parse(rowProd?.dados_json || '{}');
      numIdProd = dj.codigo_produto || dj.nCodProd || dj.codigo_produto_omie || null;
    } catch {
      // Ignora
    }

    // Mapa rápido de fornecedores para resolver nomes e CNPJs
    const rowsForn = await db.all(`SELECT codigo, razao_social, cnpj_cpf, dados_json FROM fornecedores_omie`);
    const mapaFornecedores = new Map();
    for (const f of rowsForn) {
      let nome = f.razao_social || '';
      try {
        const dj = JSON.parse(f.dados_json || '{}');
        nome = dj.nome_fantasia || dj.razao_social || nome;
        if (dj.codigo_cliente_omie) mapaFornecedores.set(String(dj.codigo_cliente_omie), { nome, cnpj: f.cnpj_cpf || dj.cnpj_cpf || '' });
        if (dj.codigo_cliente) mapaFornecedores.set(String(dj.codigo_cliente), { nome, cnpj: f.cnpj_cpf || dj.cnpj_cpf || '' });
      } catch {
        // Ignora erro
      }
      if (f.codigo) mapaFornecedores.set(String(f.codigo), { nome, cnpj: f.cnpj_cpf || '' });
    }

    // 2. Busca todos os registros na tabela compras_historico_omie
    const queryOmie = `
      SELECT * FROM compras_historico_omie
      WHERE codigo_produto = ?
         OR (? IS NOT NULL AND codigo_produto = ?)
         OR (descricao_produto = ? AND ? != '')
      ORDER BY id DESC
      LIMIT 200
    `;
    const rowsOmie = await db.all(queryOmie, [codLimpo, numIdProd, String(numIdProd || ''), descProd, descProd]);

    const compras = [];
    const chavesUnicas = new Set();

    for (const r of rowsOmie) {
      const fornId = String(r.fornecedor_id || '0');
      const valUnit = Number(r.valor_unitario || 0);
      const qtde = Number(r.quantidade || 0);
      const valTot = Number(r.valor_total || (qtde * valUnit));

      if (valUnit <= 0) continue;

      let fornNome = r.fornecedor_nome;
      let fornCnpj = r.fornecedor_cnpj;

      if ((!fornNome || fornNome === 'Fornecedor Omie' || fornNome.startsWith('Fornecedor Omie #')) && fornId && fornId !== '0') {
        const fornMap = mapaFornecedores.get(fornId);
        if (fornMap) {
          fornNome = fornMap.nome;
          if (!fornCnpj) fornCnpj = fornMap.cnpj;
        }
      }

      if ((!fornNome || fornNome === 'Fornecedor Omie' || fornNome.startsWith('Fornecedor Omie #')) && r.dados_json) {
        try {
          const dj = JSON.parse(r.dados_json);
          const cab = dj.cabecalho || {};
          const nomeCab = cab.cRazaoSocial || cab.cNomeFantasia || cab.cContato || '';
          if (nomeCab) fornNome = nomeCab;
          if (!fornCnpj) fornCnpj = cab.cCnpjCpfFor || cab.cCnpjCpf || cab.cnpj_cpf || '';
        } catch {
          // Ignora
        }
      }

      const chave = `OMIE_${r.numero_pedido}_${r.data_compra}_${r.fornecedor_id}_${valUnit}`;
      if (chavesUnicas.has(chave)) continue;
      chavesUnicas.add(chave);

      const isNFe = String(r.codigo_item_omie || '').startsWith('NFE_');
      const origem = isNFe ? 'OMIE_NFE' : 'OMIE';
      const origemLabel = isNFe ? 'Importada NF-e' : 'Pedido Omie';

      let numDoc = r.numero_pedido || r.codigo_pedido_omie || 'S/N';
      if (numDoc.toUpperCase().startsWith('NF-E NF-E')) {
        numDoc = numDoc.replace(/^NF-E\s+NF-E\s+/i, 'NF-e ');
      }

      compras.push({
        id: `omie_${r.id}`,
        origem,
        origemLabel,
        numeroDocumento: numDoc,
        dataCompra: r.data_compra || null,
        fornecedorId: fornId !== '0' ? fornId : '',
        fornecedorNome: decodificarEntidadesXml(fornNome) || 'Fornecedor Omie',
        fornecedorCnpj: fornCnpj || '',
        quantidade: qtde,
        unidade: rowProd?.unidade || 'UN',
        valorUnitario: valUnit,
        valorTotal: valTot
      });
    }

    // 3. Busca compras realizadas internamente no sistema (Almoxarifado / NF-e Entregue)
    const rowsReq = await db.all(`
      SELECT id, atualizado_em, dados_json 
      FROM requisicoes 
      ORDER BY id DESC
    `);

    for (const row of rowsReq) {
      try {
        const dados = JSON.parse(row.dados_json || '{}');
        const st = dados.status_compras || '';
        const isEntregue = st === 'entregue' || st === 'entregue_parcial' || st === 'concluido' || Boolean(dados.recebimentoFisico);
        if (!isEntregue) continue;

        const nota = dados.pedidos_omie?.find(p => p.nota_fiscal_vinculada)?.nota_fiscal_vinculada || dados.nota_fiscal_vinculada;
        const itensNota = nota?.itens || [];
        const itensReq = dados.itens || dados.pedidos_omie?.[0]?.itens || [];
        const maps = dados.mapeamento_nfe || {};

        let itemAchado = null;
        let valorUnit = null;
        let qtd = null;

        for (const i of itensNota) {
          const codNota = String(i.codigo || i.codigo_item || '').trim();
          const codMapeado = maps[codNota] || codNota;
          if (codMapeado === codLimpo || codNota === codLimpo) {
            itemAchado = i;
            valorUnit = Number(i.valorUnitario || i.valor_unitario || 0);
            qtd = Number(i.quantidade || 0);
            break;
          }
        }

        if (!itemAchado) {
          for (const i of itensReq) {
            const codItem = String(i.codigo || i.codigo_item || i.codigo_produto || '').trim();
            if (codItem === codLimpo) {
              itemAchado = i;
              const cotVenc = i.cotacoes?.find(c => c.selecionada || c.vencedora) || i.cotacoes?.[0];
              valorUnit = Number(i.valor_unitario || i.valorUnitario || cotVenc?.valorUnitario || 0);
              qtd = Number(i.quantidade || 0);
              break;
            }
          }
        }

        if (itemAchado && valorUnit && valorUnit > 0) {
          const numDoc = nota?.numero || dados.numeroOS || `REQ #${row.id}`;
          const fornNome = nota?.emitente?.nome || dados.fornecedor || 'Fornecedor Local';
          const fornCnpj = nota?.emitente?.cnpj_cpf || '';
          const dataCompra = dados.dataRecebimentoFisico || dados.recebimentoFisico?.data || nota?.dataEmissao || row.atualizado_em;

          const chave = `LOCAL_${numDoc}_${dataCompra}_${valorUnit}`;
          if (!chavesUnicas.has(chave)) {
            chavesUnicas.add(chave);
            compras.push({
              id: `local_${row.id}`,
              origem: 'ALMOXARIFADO',
              origemLabel: 'Almoxarifado / NF-e',
              numeroDocumento: numDoc,
              dataCompra,
              fornecedorId: '',
              fornecedorNome: fornNome,
              fornecedorCnpj: fornCnpj,
              quantidade: qtd || 1,
              unidade: rowProd?.unidade || 'UN',
              valorUnitario: valorUnit,
              valorTotal: Number(((qtd || 1) * valorUnit).toFixed(2))
            });
          }
        }
      } catch {
        // Ignora erro de JSON inválido na requisição local
      }
    }

    // Ordenar do mais recente para o mais antigo por data
    compras.sort((a, b) => {
      const parseDt = (d) => {
        if (!d) return 0;
        if (typeof d === 'string' && d.includes('/')) {
          const [dia, mes, ano] = d.split('/');
          return new Date(`${ano}-${mes}-${dia}`).getTime() || 0;
        }
        return new Date(d).getTime() || 0;
      };
      return parseDt(b.dataCompra) - parseDt(a.dataCompra);
    });

    // Calcular estatísticas / KPIs
    let ultimoPreco = null;
    let menorPreco = null;
    let maiorPreco = null;
    let somaPrecos = 0;
    let totalQuantidade = 0;

    if (compras.length > 0) {
      ultimoPreco = compras[0].valorUnitario;
      menorPreco = Math.min(...compras.map(c => c.valorUnitario));
      maiorPreco = Math.max(...compras.map(c => c.valorUnitario));
      somaPrecos = compras.reduce((acc, c) => acc + c.valorUnitario, 0);
      totalQuantidade = compras.reduce((acc, c) => acc + c.quantidade, 0);
    }

    const precoMedio = compras.length > 0 ? (somaPrecos / compras.length) : (rowProd?.valor_unitario || null);

    return {
      sucesso: true,
      produto: {
        codigo: codLimpo,
        descricao: descProd,
        unidade: rowProd?.unidade || 'UN',
        valorCadastrado: rowProd?.valor_unitario || null
      },
      resumo: {
        totalCompras: compras.length,
        ultimoPreco,
        menorPreco,
        maiorPreco,
        precoMedio: precoMedio ? Number(precoMedio.toFixed(2)) : null,
        totalQuantidade: Number(totalQuantidade.toFixed(2)),
        ultimaCompraData: compras[0]?.dataCompra || null,
        ultimoFornecedor: compras[0]?.fornecedorNome || null
      },
      compras
    };
  } catch (err) {
    console.error(`[OMIE COMPRAS] Erro ao obter histórico de compras do produto ${codigoProduto}:`, err.message);
    return { sucesso: false, erro: err.message, compras: [] };
  }
}

export default {
  sincronizarHistoricoComprasOmie,
  buscarHistoricoComprasOmie,
  obterHistoricoCompletoComprasProduto
};
