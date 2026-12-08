import express from 'express';
import fs from 'fs/promises';
import path from 'path';
import omieProdutosService from '../services/omieProdutosService.js';
import omieEstoqueService from '../services/omieEstoqueService.js';
import { buscarHistoricoComprasOmie, sincronizarHistoricoComprasOmie, obterHistoricoCompletoComprasProduto } from '../services/omieComprasService.js';
import getDb from '../config/database.js';
import { obterCadastro } from '../services/cadastrosSyncService.js';
import { decodificarEntidadesHtml } from '../utils/entidadesHtml.js';
import { getProdutosDb } from '../shared/repositories/produtoRepository.js';

const router = express.Router();

// Obs: salvarProdutosDb não será mais usado diretamente aqui em massa, 
// pois a sincronização agora é via UPDATE/INSERT linha a linha no OmieProdutosService.
// Mas se precisarmos, implementamos direto na rota.

// Rota leve (apenas campos essenciais para os celulares e pesquisa)
router.get('/light', async (req, res) => {
  try {
    const db = await getDb();
    const rows = await db.all(`SELECT codigo, descricao, valor_unitario, quantidade_estoque, dados_json FROM produtos_omie`);
    
    // Retorna APENAS o estritamente necessário para os dropdowns de Técnico e Chefe
    const produtos = rows.map(r => {
      let d = {};
      try { d = JSON.parse(r.dados_json || '{}'); } catch { /* JSON invalido: mantem objeto vazio */ }
      const caracs = Array.isArray(d.caracteristicas) ? d.caracteristicas : [];
      const caracSetor = caracs.find(c => (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase() === 'SETOR');
      const setor = d.setor || caracSetor?.cConteudo || caracSetor?.conteudo || '';
      return {
        codigo: r.codigo,
        descricao: decodificarEntidadesHtml(r.descricao),
        valor_unitario: r.valor_unitario,
        quantidade_estoque: r.quantidade_estoque,
        setor
      };
    });
    res.json(produtos);
  } catch (error) {
    res.status(500).json({ message: 'Erro ao ler produtos light', error: error.message });
  }
});

// Rota para obter o último PRD cadastrado e calcular o próximo na sequência
router.get('/proximo-codigo', async (req, res) => {
  try {
    const db = await getDb();
    const info = await omieProdutosService.obterProximoCodigoPRD(db);
    res.json(info);
  } catch (error) {
    console.error('Erro ao calcular próximo código de produto:', error);
    res.json({
      ultimoCodigo: 'PRD11566',
      ultimoNumero: 11566,
      proximoCodigo: 'PRD11567',
      proximoNumero: 11567
    });
  }
});

// Rota para pegar os produtos salvos da Omie (Completa)
router.get('/', async (req, res) => {
  try {
    const db = await getDb();
    let produtos = await getProdutosDb();

    if (req.query.busca) {
      const termoBusca = req.query.busca.toLowerCase();
      produtos = produtos.filter(p => 
        (p.codigo && String(p.codigo).toLowerCase().includes(termoBusca)) || 
        (p.descricao && String(p.descricao).toLowerCase().includes(termoBusca)) ||
        (p.ean && String(p.ean).toLowerCase().includes(termoBusca)) ||
        (p.setor && String(p.setor).toLowerCase().includes(termoBusca)) ||
        (p.endereco && String(p.endereco).toLowerCase().includes(termoBusca))
      );
    }

    if (req.query.setor && req.query.setor !== 'TODOS') {
      const setorFiltro = req.query.setor.toLowerCase();
      produtos = produtos.filter(p => 
        p.setor && String(p.setor).toLowerCase() === setorFiltro
      );
    }

    // Busca requisições ativas direto do MariaDB/MySQL
    let requisicoesRows = [];
    try {
      requisicoesRows = await db.all(`SELECT id, status, status_compras, tipo, solicitante, dados_json, data_criacao FROM requisicoes`);
    } catch (e) {
      console.warn('Erro ao consultar requisicoes no banco para calculo de estoque:', e.message);
    }

    // Calcula quantidade pedida por produto para requisições ativas de compras
    // e mapeia o último recebimento físico no Almoxarifado
    const pedidaPorProduto = {};
    const infoPedidosPorProduto = {};
    const infoUltimoRecebimentoPorProduto = {};
    const todasRequisicoesPorProduto = {};

    for (const row of requisicoesRows) {
      let dados = {};
      try { dados = JSON.parse(row.dados_json || '{}'); } catch { /* JSON invalido: mantem objeto vazio */ }

      const statusCompras = row.status_compras || dados.status_compras;
      const statusGeral = row.status || dados.status;
      const tipo = row.tipo || dados.tipo;

      const isRequisicaoCompras = tipo === 'reposicao' || tipo === 'compra' || Boolean(statusCompras);
      const isBalcaoAlmoxarifado = dados.origem === 'balcao_almoxarifado' || dados.cfop === '5.949' || (tipo === 'saida' && !statusCompras);
      if (!isRequisicaoCompras || isBalcaoAlmoxarifado) {
        continue;
      }

      const itens = dados.itens || [];
      const dataCriacao = row.data_criacao || dados.dataRequisicao || dados.data;

      // 1. Se já foi entregue fisicamente no Almoxarifado, registra no último recebimento
      const isEntregue = statusCompras === 'entregue' || statusCompras === 'entregue_parcial' || statusCompras === 'entregue_consumo' || Boolean(dados.recebimentoFisico);
      if (isEntregue) {
        const dataRec = dados.dataRecebimentoFisico || dados.recebimentoFisico?.data || row.atualizado_em || dataCriacao;
        for (let idx = 0; idx < itens.length; idx++) {
          const item = itens[idx];
          if (!item) continue;
          const cod = item.codigo ? String(item.codigo).trim() : null;
          const codProd = item.codigo_produto ? String(item.codigo_produto).trim() : null;
          const itemKey = item.itemKey || (cod && cod !== 'PRD001' ? cod : `ITEM_${idx + 1}`);
          const codMapRaw = (cod && dados.mapeamento_nfe?.[cod]) || dados.mapeamento_nfe?.[itemKey] || null;
          const codMapeado = (codMapRaw && codMapRaw !== 'ignorar' && !String(codMapRaw).startsWith('NOVO:')) ? String(codMapRaw).trim() : null;
          const qtd = Number(item.quantidade) || 0;
          const recObj = {
            reqId: row.id,
            status_compras: statusCompras || 'entregue',
            dataRecebimento: dataRec,
            quantidadeRecebida: qtd,
            isParcial: statusCompras === 'entregue_parcial'
          };
          if (cod && !infoUltimoRecebimentoPorProduto[cod]) {
            infoUltimoRecebimentoPorProduto[cod] = recObj;
          }
          if (codProd && !infoUltimoRecebimentoPorProduto[codProd]) {
            infoUltimoRecebimentoPorProduto[codProd] = recObj;
          }
          if (codMapeado && !infoUltimoRecebimentoPorProduto[codMapeado]) {
            infoUltimoRecebimentoPorProduto[codMapeado] = recObj;
          }
        }
        continue;
      }

      // 2. Se já foi cancelada ou rejeitada, não conta mais
      if (
        statusCompras === 'cancelado' || 
        statusGeral === 'finalizado' || 
        statusGeral === 'cancelado' || 
        statusGeral === 'rejeitado'
      ) {
        continue;
      }

      // 3. Requisições em andamento no setor de Compras
      for (const item of itens) {
        if (!item) continue;
        const cod = item.codigo ? String(item.codigo).trim() : null;
        const codProd = item.codigo_produto ? String(item.codigo_produto).trim() : null;
        const qtd = Number(item.quantidade) || 0;
        const qtdOriginal = item.quantidade_original !== undefined ? Number(item.quantidade_original) : qtd;
        const alteradoPorCompras = Boolean(item.alterado_por_compras || (item.quantidade_original !== undefined && Number(item.quantidade_original) !== qtd));

        if (qtd > 0) {
          const infoObj = {
            reqId: row.id,
            status_compras: statusCompras || 'pendente_cotacao',
            data: dataCriacao,
            solicitante: dados.solicitante || row.solicitante || 'Almoxarifado',
            quantidade_pedida: qtdOriginal,
            quantidade_comprada: qtd,
            alterado_por_compras: alteradoPorCompras
          };
          if (cod) {
            pedidaPorProduto[cod] = (pedidaPorProduto[cod] || 0) + qtd;
            if (!infoPedidosPorProduto[cod]) infoPedidosPorProduto[cod] = infoObj;
            if (!todasRequisicoesPorProduto[cod]) todasRequisicoesPorProduto[cod] = [];
            todasRequisicoesPorProduto[cod].push(infoObj);
          }
          if (codProd && codProd !== cod) {
            pedidaPorProduto[codProd] = (pedidaPorProduto[codProd] || 0) + qtd;
            if (!infoPedidosPorProduto[codProd]) infoPedidosPorProduto[codProd] = infoObj;
            if (!todasRequisicoesPorProduto[codProd]) todasRequisicoesPorProduto[codProd] = [];
            todasRequisicoesPorProduto[codProd].push(infoObj);
          }
        }
      }
    }

    const produtosComStatus = produtos.map(p => {
      const cod = p.codigo ? String(p.codigo).trim() : '';
      const codProd = p.codigo_produto ? String(p.codigo_produto).trim() : '';
      const qtdPedida = (cod && pedidaPorProduto[cod]) || (codProd && pedidaPorProduto[codProd]) || 0;
      const pedidoInfo = (cod && infoPedidosPorProduto[cod]) || (codProd && infoPedidosPorProduto[codProd]) || null;
      const ultimoRecebimento = (cod && infoUltimoRecebimentoPorProduto[cod]) || (codProd && infoUltimoRecebimentoPorProduto[codProd]) || null;
      return {
        ...p,
        quantidade_pedida: qtdPedida,
        quantidade_original: pedidoInfo?.quantidade_pedida ?? qtdPedida,
        alterado_por_compras: Boolean(pedidoInfo?.alterado_por_compras),
        em_compra: qtdPedida > 0,
        pedido_compras_info: pedidoInfo,
        requisicoes_ativas: (cod && todasRequisicoesPorProduto[cod]) || (codProd && todasRequisicoesPorProduto[codProd]) || [],
        ultimo_recebimento_info: ultimoRecebimento
      };
    });

    res.json(produtosComStatus);
  } catch (error) {
    res.status(500).json({ message: 'Erro interno ao ler os produtos', error: error.message });
  }
});

// Helper para normalizar dataCompra no formato esperado pelo front-end (DD/MM/AAAA ou ISO)
function normalizarDataCompraSegura(val) {
  if (!val) return null;
  const str = String(val).trim();
  if (/^\d{2}\/\d{2}\/\d{4}/.test(str)) {
    return str.substring(0, 10);
  }
  return str;
}

// Helper para resolver o codigo_cliente_omie exato esperado pelo FornecedorAutocomplete
function resolverFornecedorIdCadastro(compra, rowsForn = []) {
  if (!compra) return null;
  const idOriginal = String(compra.fornecedorId || '').trim();
  const cnpjLimpo = String(compra.fornecedorCnpj || '').replace(/\D/g, '');
  const nomeLimpo = String(compra.fornecedorNome || '').trim().toUpperCase();

  if (!Array.isArray(rowsForn) || rowsForn.length === 0) {
    return idOriginal && idOriginal !== '0' ? idOriginal : null;
  }

  // 1. Match direto por codigo ou codigo_cliente_omie no dados_json
  if (idOriginal && idOriginal !== '0') {
    for (const f of rowsForn) {
      if (String(f.codigo) === idOriginal) return String(f.codigo);
      if (f.dados_json) {
        try {
          const dj = JSON.parse(f.dados_json);
          if (String(dj.codigo_cliente_omie || dj.codigo_cliente || '') === idOriginal) {
            return String(f.codigo);
          }
        } catch { /* erro ignorado */ }
      }
    }
  }

  // 2. Fallback por CNPJ/CPF
  if (cnpjLimpo && cnpjLimpo.length >= 11) {
    for (const f of rowsForn) {
      const docForn = String(f.cnpj_cpf || '').replace(/\D/g, '');
      if (docForn && docForn === cnpjLimpo) {
        return String(f.codigo);
      }
    }
  }

  // 3. Fallback por Razão Social ou Nome Fantasia
  if (nomeLimpo && nomeLimpo !== 'FORNECEDOR OMIE' && nomeLimpo !== 'FORNECEDOR LOCAL') {
    for (const f of rowsForn) {
      const razao = String(f.razao_social || '').trim().toUpperCase();
      if (razao && razao === nomeLimpo) return String(f.codigo);
      if (f.dados_json) {
        try {
          const dj = JSON.parse(f.dados_json);
          const fantasia = String(dj.nome_fantasia || '').trim().toUpperCase();
          if (fantasia && fantasia === nomeLimpo) return String(f.codigo);
        } catch { /* erro ignorado */ }
      }
    }
  }

  return idOriginal && idOriginal !== '0' ? idOriginal : null;
}

// Helper unificado: busca última compra integrando Omie + Almoxarifado com fallback seguro
async function obterUltimaCompraUnificada(codigo, rowsFornCache = null) {
  const codLimpo = String(codigo || '').trim();
  if (!codLimpo) return null;

  const db = await getDb();
  let rowsForn = rowsFornCache;
  if (!rowsForn) {
    try {
      rowsForn = await db.all(`SELECT codigo, razao_social, cnpj_cpf, dados_json FROM fornecedores_omie`);
    } catch {
      rowsForn = [];
    }
  }

  // 1. Tenta via obterHistoricoCompletoComprasProduto (Omie NF-e + Pedidos Omie + Recebimentos Locais)
  try {
    const dadosHistorico = await obterHistoricoCompletoComprasProduto(codLimpo);
    if (dadosHistorico?.sucesso && Array.isArray(dadosHistorico.compras) && dadosHistorico.compras.length > 0) {
      const c = dadosHistorico.compras[0];
      const fornIdResolvido = resolverFornecedorIdCadastro(c, rowsForn);
      const isLocal = String(c.id || '').startsWith('local_');

      return {
        requisicaoId: isLocal ? String(c.id).replace('local_', '') : null,
        numeroOS: c.numeroDocumento || null,
        dataCompra: normalizarDataCompraSegura(c.dataCompra),
        fornecedorId: fornIdResolvido,
        fornecedorNome: c.fornecedorNome || 'Fornecedor Cadastrado',
        fornecedorCnpj: c.fornecedorCnpj || null,
        valorUnitario: Number(c.valorUnitario || 0),
        quantidade: Number(c.quantidade || 1),
        chaveAcessoNfe: null,
        origem: c.origem || null,
        origemLabel: c.origemLabel || null
      };
    }
  } catch (errHist) {
    console.warn(`[ULTIMA COMPRA] Aviso ao consultar histórico unificado para ${codLimpo}:`, errHist.message);
  }

  // 2. Fallback legado direto nas requisições entregues localmente
  try {
    const rows = await db.all(`
      SELECT id, status, status_compras, atualizado_em, dados_json 
      FROM requisicoes 
      ORDER BY id DESC
    `);

    for (const row of rows) {
      let dados = {};
      try { dados = JSON.parse(row.dados_json || '{}'); } catch { /* JSON invalido: mantem objeto vazio */ }

      const statusCompras = dados.status_compras || '';
      const isEntregueOuConcluido = 
        statusCompras === 'entregue' || 
        statusCompras === 'entregue_parcial' || 
        statusCompras === 'concluido' ||
        Boolean(dados.recebimentoFisico);

      if (!isEntregueOuConcluido) continue;

      const nota = dados.pedidos_omie?.find(p => p.nota_fiscal_vinculada)?.nota_fiscal_vinculada || dados.nota_fiscal_vinculada;
      const itensNota = nota?.itens || [];
      const itensReq = dados.itens || dados.pedidos_omie?.[0]?.itens || [];
      const maps = dados.mapeamento_nfe || {};

      let itemAchado = null;
      let valorUnit = null;
      let qtdComprada = null;

      for (const i of itensNota) {
        const codNota = String(i.codigo || i.codigo_item || '').trim();
        const codMapeado = maps[codNota] || codNota;
        if (codMapeado === codLimpo || codNota === codLimpo) {
          itemAchado = i;
          valorUnit = Number(i.valorUnitario || i.valor_unitario || 0);
          qtdComprada = Number(i.quantidade || 0);
          break;
        }
      }

      if (!itemAchado) {
        for (const i of itensReq) {
          const codItem = String(i.codigo || i.codigo_item || i.codigo_produto || '').trim();
          if (codItem === codLimpo) {
            itemAchado = i;
            const cotacaoVencedora = i.cotacoes?.find(c => c.selecionada || c.vencedora) || i.cotacoes?.[0];
            valorUnit = Number(i.valor_unitario || i.valorUnitario || cotacaoVencedora?.valorUnitario || 0);
            qtdComprada = Number(i.quantidade || 0);
            break;
          }
        }
      }

      if (itemAchado && valorUnit && valorUnit > 0) {
        const fornId = dados.pedidos_omie?.[0]?.fornecedorId || 
                       itemAchado.cotacoes?.[0]?.fornecedorId || 
                       dados.itens?.[0]?.cotacoes?.[0]?.fornecedorId;

        let fornNome = nota?.emitente?.nome || dados.fornecedor || null;
        let fornCnpj = nota?.emitente?.cnpj_cpf || null;

        if (!fornNome && fornId) {
          const fornecedores = await obterCadastro('fornecedores', 'fornecedores.json');
          const f = (fornecedores || []).find(x => String(x.codigo_cliente_omie) === String(fornId));
          if (f) {
            fornNome = f.nome_fantasia || f.razao_social;
            fornCnpj = f.cnpj_cpf;
          }
        }

        const dataCompra = dados.dataRecebimentoFisico || 
                           dados.recebimentoFisico?.data || 
                           nota?.dataEmissao || 
                           row.atualizado_em || 
                           dados.dataCriacao;

        const fornIdResolvido = resolverFornecedorIdCadastro(
          { fornecedorId: fornId, fornecedorCnpj: fornCnpj, fornecedorNome: fornNome },
          rowsForn
        );

        return {
          requisicaoId: row.id,
          numeroOS: dados.numeroOS || null,
          dataCompra: normalizarDataCompraSegura(dataCompra),
          fornecedorId: fornIdResolvido || fornId || null,
          fornecedorNome: fornNome || 'Fornecedor Cadastrado',
          fornecedorCnpj: fornCnpj,
          valorUnitario: valorUnit,
          quantidade: qtdComprada,
          chaveAcessoNfe: nota?.chaveAcesso || null
        };
      }
    }
  } catch (errFallback) {
    console.warn(`[ULTIMA COMPRA] Erro no fallback local para ${codLimpo}:`, errFallback.message);
  }

  return null;
}

// Helper para decodificar entidades XML/HTML de strings retornadas pela Omie
function decodificarEntidadesXmlLocal(str) {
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
 * Helper otimizado: busca a última compra de múltiplos produtos em lote
 * executando consultas indexadas em bloco (sem varreduras redundantes N x tabela).
 */
async function obterUltimasComprasLoteOtimizado(codigos) {
  const listaBruta = Array.isArray(codigos) ? codigos : [];
  const LIMITE_MAXIMO_CODIGOS = 150;

  const codigosUnicos = Array.from(
    new Set(
      listaBruta
        .map(c => String(c || '').trim())
        .filter(Boolean)
    )
  ).slice(0, LIMITE_MAXIMO_CODIGOS);

  if (codigosUnicos.length === 0) {
    return {};
  }

  const db = await getDb();

  // 1. Carrega fornecedores_omie uma única vez para mapeamento em memória
  let rowsForn;
  try {
    rowsForn = await db.all(`SELECT codigo, razao_social, cnpj_cpf, dados_json FROM fornecedores_omie`);
  } catch (errForn) {
    console.warn('[ULTIMAS COMPRAS LOTE] Aviso ao carregar fornecedores_omie:', errForn.message);
    rowsForn = [];
  }

  const mapaFornecedores = new Map();
  for (const f of rowsForn) {
    let nome = f.razao_social || '';
    let cnpj = f.cnpj_cpf || '';
    try {
      const dj = JSON.parse(f.dados_json || '{}');
      nome = dj.nome_fantasia || dj.razao_social || nome;
      if (!cnpj) cnpj = dj.cnpj_cpf || '';
      if (dj.codigo_cliente_omie) mapaFornecedores.set(String(dj.codigo_cliente_omie), { nome, cnpj });
      if (dj.codigo_cliente) mapaFornecedores.set(String(dj.codigo_cliente), { nome, cnpj });
    } catch { /* json invalido: ignora */ }
    if (f.codigo) mapaFornecedores.set(String(f.codigo), { nome, cnpj });
  }

  // 2. Busca dados de produtos_omie para capturar códigos secundários/numIdProd
  const termosBusca = new Set();
  const mapaTermoParaCodigos = new Map();

  for (const cod of codigosUnicos) {
    termosBusca.add(cod);
    if (!mapaTermoParaCodigos.has(cod)) {
      mapaTermoParaCodigos.set(cod, new Set());
    }
    mapaTermoParaCodigos.get(cod).add(cod);
  }

  try {
    const phProd = codigosUnicos.map(() => '?').join(',');
    const rowsProd = await db.all(`
      SELECT codigo, descricao, unidade, dados_json 
      FROM produtos_omie 
      WHERE codigo IN (${phProd})
    `, codigosUnicos);

    for (const p of rowsProd) {
      const codOriginal = p.codigo;
      try {
        const dj = JSON.parse(p.dados_json || '{}');
        const numId = dj.codigo_produto || dj.nCodProd || dj.codigo_produto_omie;
        if (numId) {
          const strNumId = String(numId).trim();
          termosBusca.add(strNumId);
          if (!mapaTermoParaCodigos.has(strNumId)) {
            mapaTermoParaCodigos.set(strNumId, new Set());
          }
          mapaTermoParaCodigos.get(strNumId).add(codOriginal);
        }
      } catch { /* erro ignorado */ }
    }
  } catch (errProd) {
    console.warn('[ULTIMAS COMPRAS LOTE] Aviso ao consultar produtos_omie:', errProd.message);
  }

  // 3. Consulta compras_historico_omie em uma única query indexada
  const candidatosPorCodigo = {};
  codigosUnicos.forEach(c => { candidatosPorCodigo[c] = []; });

  try {
    const listaTermos = Array.from(termosBusca);
    const phHist = listaTermos.map(() => '?').join(',');
    const rowsHist = await db.all(`
      SELECT id, codigo_produto, fornecedor_id, fornecedor_nome, fornecedor_cnpj, 
             valor_unitario, quantidade, valor_total, numero_pedido, 
             codigo_pedido_omie, codigo_item_omie, data_compra, dados_json
      FROM compras_historico_omie
      WHERE codigo_produto IN (${phHist})
      ORDER BY id DESC
    `, listaTermos);

    for (const r of rowsHist) {
      const valUnit = Number(r.valor_unitario || 0);
      if (valUnit <= 0) continue;

      const fornId = String(r.fornecedor_id || '0');
      let fornNome = r.fornecedor_nome;
      let fornCnpj = r.fornecedor_cnpj;

      if ((!fornNome || fornNome === 'Fornecedor Omie' || fornNome.startsWith('Fornecedor Omie #')) && fornId && fornId !== '0') {
        const fn = mapaFornecedores.get(fornId);
        if (fn) {
          fornNome = fn.nome;
          if (!fornCnpj) fornCnpj = fn.cnpj;
        }
      }

      if ((!fornNome || fornNome === 'Fornecedor Omie' || fornNome.startsWith('Fornecedor Omie #')) && r.dados_json) {
        try {
          const dj = JSON.parse(r.dados_json);
          const cab = dj.cabecalho || {};
          const nomeCab = cab.cRazaoSocial || cab.cNomeFantasia || cab.cContato || '';
          if (nomeCab) fornNome = nomeCab;
          if (!fornCnpj) fornCnpj = cab.cCnpjCpfFor || cab.cCnpjCpf || cab.cnpj_cpf || '';
        } catch { /* erro ignorado */ }
      }

      const fornIdResolvido = resolverFornecedorIdCadastro(
        { fornecedorId: fornId, fornecedorCnpj: fornCnpj, fornecedorNome: fornNome },
        rowsForn
      );

      const isNFe = String(r.codigo_item_omie || '').startsWith('NFE_');
      const origem = isNFe ? 'OMIE_NFE' : 'OMIE';
      const origemLabel = isNFe ? 'Importada NF-e' : 'Pedido Omie';

      let numDoc = r.numero_pedido || r.codigo_pedido_omie || 'S/N';
      if (numDoc.toUpperCase().startsWith('NF-E NF-E')) {
        numDoc = numDoc.replace(/^NF-E\s+NF-E\s+/i, 'NF-e ');
      }

      const itemOmie = {
        requisicaoId: null,
        numeroOS: numDoc,
        dataCompra: normalizarDataCompraSegura(r.data_compra),
        fornecedorId: fornIdResolvido,
        fornecedorNome: decodificarEntidadesXmlLocal(fornNome) || 'Fornecedor Omie',
        fornecedorCnpj: fornCnpj || null,
        valorUnitario: valUnit,
        quantidade: Number(r.quantidade || 1),
        chaveAcessoNfe: null,
        origem,
        origemLabel
      };

      const codsAssociados = mapaTermoParaCodigos.get(String(r.codigo_produto).trim()) || [r.codigo_produto];
      for (const c of codsAssociados) {
        if (candidatosPorCodigo[c]) {
          candidatosPorCodigo[c].push(itemOmie);
        }
      }
    }
  } catch (errHist) {
    console.warn('[ULTIMAS COMPRAS LOTE] Aviso ao consultar compras_historico_omie:', errHist.message);
  }

  // 4. Fallback único nas requisições entregues do Almoxarifado para itens que precisam
  try {
    const codigosPrecisamChecagem = codigosUnicos.filter(c => (candidatosPorCodigo[c] || []).length === 0);
    if (codigosPrecisamChecagem.length > 0) {
      const setFaltantes = new Set(codigosPrecisamChecagem);
      const rowsReq = await db.all(`
        SELECT id, status, status_compras, atualizado_em, dados_json 
        FROM requisicoes 
        WHERE status_compras IN ('entregue', 'entregue_parcial', 'concluido')
           OR status IN ('entregue', 'entregue_parcial', 'concluido')
           OR dados_json LIKE '%"recebimentoFisico"%'
        ORDER BY id DESC
      `);

      for (const row of rowsReq) {
        let dados = {};
        try { dados = JSON.parse(row.dados_json || '{}'); } catch { continue; }

        const st = dados.status_compras || '';
        const isEntregue = st === 'entregue' || st === 'entregue_parcial' || st === 'concluido' || Boolean(dados.recebimentoFisico);
        if (!isEntregue) continue;

        const nota = dados.pedidos_omie?.find(p => p.nota_fiscal_vinculada)?.nota_fiscal_vinculada || dados.nota_fiscal_vinculada;
        const itensNota = nota?.itens || [];
        const itensReq = dados.itens || dados.pedidos_omie?.[0]?.itens || [];
        const maps = dados.mapeamento_nfe || {};

        for (const codLimpo of Array.from(setFaltantes)) {
          let itemAchado = null;
          let valorUnit = null;
          let qtdComprada = null;

          for (const i of itensNota) {
            const codNota = String(i.codigo || i.codigo_item || '').trim();
            const codMapeado = maps[codNota] || codNota;
            if (codMapeado === codLimpo || codNota === codLimpo) {
              itemAchado = i;
              valorUnit = Number(i.valorUnitario || i.valor_unitario || 0);
              qtdComprada = Number(i.quantidade || 0);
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
                qtdComprada = Number(i.quantidade || 0);
                break;
              }
            }
          }

          if (itemAchado && valorUnit && valorUnit > 0) {
            const fornId = dados.pedidos_omie?.[0]?.fornecedorId || 
                           itemAchado.cotacoes?.[0]?.fornecedorId || 
                           dados.itens?.[0]?.cotacoes?.[0]?.fornecedorId;

            let fornNome = nota?.emitente?.nome || dados.fornecedor || null;
            let fornCnpj = nota?.emitente?.cnpj_cpf || null;

            if (!fornNome && fornId) {
              const fn = mapaFornecedores.get(String(fornId));
              if (fn) {
                fornNome = fn.nome;
                fornCnpj = fn.cnpj;
              }
            }

            const dataCompra = dados.dataRecebimentoFisico || 
                               dados.recebimentoFisico?.data || 
                               nota?.dataEmissao || 
                               row.atualizado_em || 
                               dados.dataCriacao;

            const fornIdResolvido = resolverFornecedorIdCadastro(
              { fornecedorId: fornId, fornecedorCnpj: fornCnpj, fornecedorNome: fornNome },
              rowsForn
            );

            candidatosPorCodigo[codLimpo].push({
              requisicaoId: row.id,
              numeroOS: dados.numeroOS || null,
              dataCompra: normalizarDataCompraSegura(dataCompra),
              fornecedorId: fornIdResolvido || fornId || null,
              fornecedorNome: fornNome || 'Fornecedor Cadastrado',
              fornecedorCnpj: fornCnpj,
              valorUnitario: valorUnit,
              quantidade: qtdComprada || 1,
              chaveAcessoNfe: nota?.chaveAcesso || null,
              origem: 'ALMOXARIFADO',
              origemLabel: 'Entrada Almoxarifado'
            });

            setFaltantes.delete(codLimpo);
          }
        }

        if (setFaltantes.size === 0) break;
      }
    }
  } catch (errFallback) {
    console.warn('[ULTIMAS COMPRAS LOTE] Aviso no fallback local em lote:', errFallback.message);
  }

  // 5. Para cada código, seleciona a compra mais recente (por data decrescente)
  const parseDt = (d) => {
    if (!d) return 0;
    if (typeof d === 'string' && d.includes('/')) {
      const [dia, mes, ano] = d.split('/');
      return new Date(`${ano}-${mes}-${dia}`).getTime() || 0;
    }
    return new Date(d).getTime() || 0;
  };

  const ultimasCompras = {};
  for (const cod of codigosUnicos) {
    const lista = candidatosPorCodigo[cod] || [];
    if (lista.length > 0) {
      lista.sort((a, b) => parseDt(b.dataCompra) - parseDt(a.dataCompra));
      ultimasCompras[cod] = lista[0];
    }
  }

  return ultimasCompras;
}

// Rota em Lote com alto desempenho para buscar últimas compras sem sobrecarregar o MariaDB
router.post('/ultimas-compras-lote', async (req, res) => {
  try {
    const listaBruta = Array.isArray(req.body?.codigos) ? req.body.codigos : [];
    const ultimasCompras = await obterUltimasComprasLoteOtimizado(listaBruta);
    res.json({ ultimasCompras });
  } catch (error) {
    console.error('Erro ao buscar últimas compras em lote:', error);
    res.json({ ultimasCompras: {} });
  }
});

// Rota para buscar os dados reais da ÚLTIMA COMPRA de um produto (referência para Concorrência/Compras)
router.get('/:codigo/ultima-compra', async (req, res) => {
  try {
    const { codigo } = req.params;
    const ultimaCompra = await obterUltimaCompraUnificada(codigo);
    res.json({ ultimaCompra });
  } catch (error) {
    console.error('Erro ao buscar última compra:', error);
    res.status(500).json({ message: 'Erro ao buscar última compra', error: error.message, ultimaCompra: null });
  }
});

// Rota para buscar o HISTÓRICO COMPLETO de compras de um produto (Omie + Entradas Almoxarifado)
router.get('/:codigo/historico-compras', async (req, res) => {
  try {
    const { codigo } = req.params;
    const dadosHistorico = await obterHistoricoCompletoComprasProduto(codigo);
    res.json(dadosHistorico);
  } catch (error) {
    console.error('Erro ao buscar histórico completo de compras:', error);
    res.status(500).json({ sucesso: false, message: 'Erro ao buscar histórico de compras', error: error.message });
  }
});

// Rota para sincronizar pedidos de compra históricos da Omie no MariaDB
router.post('/sincronizar-compras-omie', async (req, res) => {
  try {
    const limitePaginas = Number(req.body?.limitePaginas || 15);
    // Executa em segundo plano para não bloquear a resposta HTTP
    sincronizarHistoricoComprasOmie(limitePaginas);
    res.json({ sucesso: true, mensagem: `Sincronização de compras da Omie iniciada em segundo plano (${limitePaginas} páginas).` });
  } catch (error) {
    res.status(500).json({ sucesso: false, erro: error.message });
  }
});

// Rota para buscar histórico/sugestão de preços de fornecedores para um produto
router.get('/:codigo/sugestao-precos', async (req, res) => {
  try {
    const { codigo } = req.params;

    // Ler produtos para pegar o preço base (valor_unitario)
    const produtos = await getProdutosDb();

    const produto = produtos.find(p => p.codigo === codigo);
    if (!produto) {
      return res.status(404).json({ message: 'Produto não encontrado' });
    }


    // Ler fornecedores cadastrados
    let fornecedores = await obterCadastro('fornecedores', 'fornecedores.json');
    if (!Array.isArray(fornecedores)) fornecedores = [];

    // 1. Busca todas as compras anteriores deste produto no EntradaEstoque (requisições entregues/concluídas)
    const db = await getDb();
    const rows = await db.all(`SELECT id, atualizado_em, dados_json FROM requisicoes ORDER BY id DESC`);

    const comprasReais = [];
    const fornecedoresJaAdicionados = new Set();

    for (const r of rows) {
      try {
        const dados = JSON.parse(r.dados_json || '{}');
        const st = dados.status_compras || '';
        const isEntregueOuConcluido = 
          st === 'entregue' || 
          st === 'entregue_parcial' || 
          st === 'concluido' || 
          Boolean(dados.recebimentoFisico);

        if (!isEntregueOuConcluido) continue;

        const nota = dados.pedidos_omie?.find(p => p.nota_fiscal_vinculada)?.nota_fiscal_vinculada || dados.nota_fiscal_vinculada;
        const itensNota = nota?.itens || [];
        const itensReq = dados.itens || dados.pedidos_omie?.[0]?.itens || [];
        const maps = dados.mapeamento_nfe || {};

        let itemAchado = null;
        let valorUnit = null;

        // 1º Testa na NF-e vinculada
        for (const i of itensNota) {
          const codNota = String(i.codigo || i.codigo_item || '').trim();
          const codMapeado = maps[codNota] || codNota;
          if (codMapeado === String(codigo).trim() || codNota === String(codigo).trim()) {
            itemAchado = i;
            valorUnit = Number(i.valorUnitario || i.valor_unitario || 0);
            break;
          }
        }

        // 2º Testa nos itens da requisição direta
        if (!itemAchado) {
          for (const i of itensReq) {
            const codItem = String(i.codigo || i.codigo_item || i.codigo_produto || '').trim();
            if (codItem === String(codigo).trim()) {
              itemAchado = i;
              const cotVenc = i.cotacoes?.find(c => c.selecionada || c.vencedora) || i.cotacoes?.[0];
              valorUnit = Number(i.valor_unitario || i.valorUnitario || cotVenc?.valorUnitario || 0);
              break;
            }
          }
        }

        if (itemAchado && valorUnit && valorUnit > 0) {
          const fornId = dados.pedidos_omie?.[0]?.fornecedorId || 
                         itemAchado.cotacoes?.[0]?.fornecedorId || 
                         dados.itens?.[0]?.cotacoes?.[0]?.fornecedorId;

          if (fornId && !fornecedoresJaAdicionados.has(String(fornId))) {
            fornecedoresJaAdicionados.add(String(fornId));

            const dataCompra = dados.dataRecebimentoFisico || 
                               dados.recebimentoFisico?.data || 
                               nota?.dataEmissao || 
                               r.atualizado_em || 
                               dados.dataCriacao;

            comprasReais.push({
              id: Date.now().toString() + Math.random().toString(36).substring(2, 6),
              fornecedorId: String(fornId),
              valorUnitario: Number(valorUnit).toFixed(2),
              previsaoDias: '',
              dataCompra: dataCompra || null,
              isUltimaCompra: true
            });

            // Limite de 5 a 6 fornecedores históricos mais recentes
            if (comprasReais.length >= 6) break;
          }
        }
      } catch { /* ignora falha na busca local */ }
    }

    // Se não encontrou compras suficientes no EntradaEstoque local, consulta o histórico Omie sincronizado no MariaDB
    if (comprasReais.length < 6) {
      const limiteRestante = 6 - comprasReais.length;
      const comprasOmieApi = await buscarHistoricoComprasOmie(codigo, limiteRestante);
      
      for (const c of comprasOmieApi) {
        const chaveForn = (c.fornecedorId && c.fornecedorId !== '0') ? String(c.fornecedorId) : (c.fornecedorNome || c.id);
        if (!fornecedoresJaAdicionados.has(chaveForn)) {
          fornecedoresJaAdicionados.add(chaveForn);
          comprasReais.push(c);
          if (comprasReais.length >= 6) break;
        }
      }
    }

    // Se encontramos fornecedores reais ou histórico Omie, retornamos!
    if (comprasReais.length > 0) {
      return res.json(comprasReais);
    }

    // Se o produto nunca foi comprado nem no Almoxarifado nem na Omie, retorna array vazio
    // para não inventar empresas aleatórias (o comprador escolhe os fornecedores certos)
    res.json([]);

  } catch (error) {
    res.status(500).json({ message: 'Erro ao gerar sugestão de preços', error: error.message });
  }
});

// Rota para vincular um novo código de barras a um produto existente
router.post('/:codigo/barcode', async (req, res) => {
  try {
    const { codigo } = req.params;
    const { barcode } = req.body;

    if (!barcode) {
      return res.status(400).json({ message: 'O código de barras (barcode) é obrigatório' });
    }

    let produtos = await getProdutosDb();

    const prodIndex = produtos.findIndex(p => p.codigo === codigo);
    if (prodIndex === -1) {
      return res.status(404).json({ message: 'Produto não encontrado' });
    }

    produtos[prodIndex].codigos_barras_adicionais = produtos[prodIndex].codigos_barras_adicionais || [];
    if (!produtos[prodIndex].codigos_barras_adicionais.includes(barcode)) {
      produtos[prodIndex].codigos_barras_adicionais.push(barcode);
    }
    produtos[prodIndex].ean = barcode; // Define como principal para facilitar

    const db = await getDb();
    if (db.driver === 'mysql') {
      await db.run(
        `UPDATE produtos_omie SET ean = ?, dados_json = ?, atualizado_em = NOW() WHERE codigo = ?`,
        [barcode, JSON.stringify(produtos[prodIndex]), codigo]
      );
    } else {
      await db.run(
        `UPDATE produtos_omie SET ean = ?, dados_json = ?, atualizado_em = CURRENT_TIMESTAMP WHERE codigo = ?`,
        [barcode, JSON.stringify(produtos[prodIndex]), codigo]
      );
    }

    res.json({ message: 'Código de barras vinculado com sucesso', produto: produtos[prodIndex] });
  } catch (error) {
    console.error('Erro ao vincular código de barras:', error);
    res.status(500).json({ message: 'Erro ao vincular código de barras', error: error.message });
  }
});

// Rota para upload de imagem em base64
router.post('/:codigo/imagem', async (req, res) => {
  try {
    const { codigo } = req.params;
    const { imagemBase64 } = req.body;

    if (!imagemBase64) {
      return res.status(400).json({ message: 'Imagem base64 não fornecida.' });
    }

    const base64Data = imagemBase64.replace(/^data:image\/\w+;base64,/, "");
    const extMatch = imagemBase64.match(/^data:image\/(\w+);base64,/);
    const extensao = extMatch ? extMatch[1] : 'jpg';

    const uploadsDir = path.resolve(process.cwd(), 'data', 'uploads');
    await fs.mkdir(uploadsDir, { recursive: true });

    const fileName = `${codigo}_${Date.now()}.${extensao}`;
    const filePath = path.join(uploadsDir, fileName);

    await fs.writeFile(filePath, base64Data, 'base64');

    const imageUrl = `/uploads/${fileName}`;

    let produtos = await getProdutosDb();
    const prodIndex = produtos.findIndex(p => p.codigo === req.params.codigo);
    
    if (prodIndex === -1) {
      return res.status(404).json({ message: 'Produto não encontrado no banco local' });
    }

    produtos[prodIndex].imagem_url = imageUrl;

    const db = await getDb();
    if (db.driver === 'mysql') {
      await db.run(
        `UPDATE produtos_omie SET dados_json = ?, atualizado_em = NOW() WHERE codigo = ?`,
        [JSON.stringify(produtos[prodIndex]), req.params.codigo]
      );
    } else {
      await db.run(
        `UPDATE produtos_omie SET dados_json = ?, atualizado_em = CURRENT_TIMESTAMP WHERE codigo = ?`,
        [JSON.stringify(produtos[prodIndex]), req.params.codigo]
      );
    }

    res.json({ message: 'Imagem salva com sucesso', imageUrl, produto: produtos[prodIndex] });

  } catch (error) {
    console.error('Erro ao salvar imagem:', error);
    res.status(500).json({ message: 'Erro ao salvar imagem', error: error.message });
  }
});

// Rota para editar dados de um produto (ex: EAN)
router.put('/:codigo', async (req, res) => {
  try {
    const { codigo } = req.params;
    const updates = req.body;

    let produtos = await getProdutosDb();

    const prodIndex = produtos.findIndex(p => p.codigo === codigo);
    if (prodIndex === -1) {
      return res.status(404).json({ message: 'Produto não encontrado' });
    }

    // Update keys
    Object.keys(updates).forEach(key => {
      if (key === 'endereco') {
        if (!produtos[prodIndex].caracteristicas) produtos[prodIndex].caracteristicas = [];
        const idx = produtos[prodIndex].caracteristicas.findIndex(c => {
          const n = (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase();
          return n === 'ENDEREÇO' || n === 'ENDERECO';
        });
        if (idx !== -1) {
          produtos[prodIndex].caracteristicas[idx].cNomeCaract = 'ENDEREÇO';
          produtos[prodIndex].caracteristicas[idx].cConteudo = updates[key];
          produtos[prodIndex].caracteristicas[idx].conteudo = updates[key];
        } else {
          produtos[prodIndex].caracteristicas.push({ cNomeCaract: 'ENDEREÇO', cConteudo: updates[key] });
        }
        produtos[prodIndex].endereco = updates[key]; // Salva na raiz também como fallback
      } else if (key === 'setor') {
        if (!produtos[prodIndex].caracteristicas) produtos[prodIndex].caracteristicas = [];
        const idx = produtos[prodIndex].caracteristicas.findIndex(c => {
          const n = (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase();
          return n === 'SETOR';
        });
        if (idx !== -1) {
          produtos[prodIndex].caracteristicas[idx].cNomeCaract = 'SETOR';
          produtos[prodIndex].caracteristicas[idx].cConteudo = updates[key];
          produtos[prodIndex].caracteristicas[idx].conteudo = updates[key];
        } else {
          produtos[prodIndex].caracteristicas.push({ cNomeCaract: 'SETOR', cConteudo: updates[key] });
        }
        produtos[prodIndex].setor = updates[key]; // Salva na raiz também
      } else if (key === 'caracteristicas' && Array.isArray(updates[key])) {
        produtos[prodIndex].caracteristicas = updates[key];
        const s = updates[key].find(c => (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase() === 'SETOR');
        if (s) produtos[prodIndex].setor = s.cConteudo || s.conteudo || '';
        const e = updates[key].find(c => {
          const n = (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase();
          return n === 'ENDEREÇO' || n === 'ENDERECO';
        });
        if (e) produtos[prodIndex].endereco = e.cConteudo || e.conteudo || '';
      } else {
        produtos[prodIndex][key] = updates[key];
      }
    });

    const db = await getDb();
    if (db.driver === 'mysql') {
      await db.run(
        `UPDATE produtos_omie SET dados_json = ?, atualizado_em = NOW() WHERE codigo = ?`,
        [JSON.stringify(produtos[prodIndex]), codigo]
      );
    } else {
      await db.run(
        `UPDATE produtos_omie SET dados_json = ?, atualizado_em = CURRENT_TIMESTAMP WHERE codigo = ?`,
        [JSON.stringify(produtos[prodIndex]), codigo]
      );
    }

    // Sincroniza com a Omie se houver alterações de EAN, endereço, setor ou características
    let omieId = produtos[prodIndex].codigo_produto;

    // Se não tiver codigo_produto no cache local, tenta consultar na Omie pelo código cadastral
    if (!omieId && codigo) {
      try {
        const prodRemoto = await omieProdutosService.consultarProdutoPorCodigo(codigo);
        if (prodRemoto && prodRemoto.codigo_produto) {
          omieId = prodRemoto.codigo_produto;
          produtos[prodIndex].codigo_produto = omieId;
        }
      } catch (eCons) {
        console.warn(`[PRODUTOS] Aviso ao consultar id Omie do produto ${codigo}:`, eCons.message);
      }
    }


    if (omieId) {
      try {
        // 1. Sincroniza EAN se editado
        if (updates.ean !== undefined) {
          console.log(`[PRODUTOS] 🔄 Sincronizando EAN com a Omie (Produto ${omieId}):`, produtos[prodIndex].ean);
          await omieProdutosService.alterarProdutoNaOmie(omieId, { ean: produtos[prodIndex].ean });
        }

        // 2. Sincroniza características (SETOR, ENDEREÇO, etc.) via API dedicada /api/v1/geral/prodcaract/
        if (updates.endereco !== undefined || updates.setor !== undefined || updates.caracteristicas !== undefined) {
          const listaCaracs = (produtos[prodIndex].caracteristicas || []).map(c => ({
            cNomeCaract: String(c.cNomeCaract || c.nome || c.cNomeCaracteristica || '').trim(),
            cConteudo: String(c.cConteudo !== undefined ? c.cConteudo : (c.conteudo !== undefined ? c.conteudo : '')).trim(),
            nCodCaract: c.nCodCaract || undefined
          })).filter(c => c.cNomeCaract !== '');

          console.log(`[PRODUTOS] 🔄 Sincronizando características com a Omie (Produto ${omieId}):`, JSON.stringify(listaCaracs));
          await omieProdutosService.sincronizarCaracteristicasProdutoOmie(omieId, listaCaracs);
        }
      } catch (err) {
        console.error("Erro ao sincronizar produto com a Omie:", err);
      }
    } else {
      console.warn(`[PRODUTOS] ⚠️ Produto ${codigo} não possui ID numérico Omie (codigo_produto). Sincronização remota ignorada.`);
    }

    const io = req.app.get('io');
    if (io) {
      io.emit('produtos_atualizados', { codigo });
    }

    return res.json({ message: 'Produto atualizado com sucesso', produto: produtos[prodIndex] });

  } catch (error) {
    console.error('Erro ao atualizar produto:', error);
    res.status(500).json({ message: 'Erro ao atualizar produto', error: error.message });
  }
});

// Rota para sincronizar cadastro completo do produto da Omie (características, setor, endereço, etc.)
router.post('/:codigo/sync-cadastro', async (req, res) => {
  try {
    const { codigo } = req.params;
    const prodAtualizado = await omieProdutosService.sincronizarCadastroProdutoIndividual(codigo);
    if (!prodAtualizado) {
      return res.status(404).json({ message: 'Produto não encontrado na Omie ou falha na consulta' });
    }
    return res.json({ message: 'Cadastro sincronizado com a Omie com sucesso!', produto: prodAtualizado });
  } catch (error) {
    console.error(`Erro ao sincronizar cadastro do produto ${req.params.codigo} com a Omie:`, error);
    res.status(500).json({ message: 'Erro ao comunicar com a Omie', error: error.message });
  }
});

// Rota para editar a data de validade de um lote específico
router.put('/:codigo/lotes/:numeroLote', async (req, res) => {
  try {
    const { codigo, numeroLote } = req.params;
    const { novaValidade } = req.body;

    if (!novaValidade) {
      return res.status(400).json({ message: 'A nova data de validade é obrigatória' });
    }

    let produtos = await getProdutosDb();

    const prodIndex = produtos.findIndex(p => p.codigo === codigo);
    if (prodIndex === -1) {
      return res.status(404).json({ message: 'Produto não encontrado' });
    }

    if (!produtos[prodIndex].lotes) {
      return res.status(404).json({ message: 'Produto não possui lotes cadastrados' });
    }

    const loteIndex = produtos[prodIndex].lotes.findIndex(l => l.numero === numeroLote);
    if (loteIndex === -1) {
      return res.status(404).json({ message: 'Lote não encontrado' });
    }

    // Atualiza a validade do lote
    produtos[prodIndex].lotes[loteIndex].validade = novaValidade;

    // Recalcula a validade geral (raiz)
    const lotesAtivos = produtos[prodIndex].lotes.filter(l => l.quantidade > 0);
    if (lotesAtivos.length > 0) {
      lotesAtivos.sort((a, b) => new Date(a.validade) - new Date(b.validade));
      produtos[prodIndex].data_validade = lotesAtivos[0].validade;
    }

    const db = await getDb();
    if (db.driver === 'mysql') {
      await db.run(
        `UPDATE produtos_omie SET dados_json = ?, atualizado_em = NOW() WHERE codigo = ?`,
        [JSON.stringify(produtos[prodIndex]), codigo]
      );
    } else {
      await db.run(
        `UPDATE produtos_omie SET dados_json = ?, atualizado_em = CURRENT_TIMESTAMP WHERE codigo = ?`,
        [JSON.stringify(produtos[prodIndex]), codigo]
      );
    }

    return res.json({ message: 'Validade do lote atualizada com sucesso', produto: produtos[prodIndex] });

  } catch (error) {
    console.error('Erro ao editar lote:', error);
    res.status(500).json({ message: 'Erro ao editar lote', error: error.message });
  }
});

// Rota para registrar descarte de produto (vencimento, avaria, etc)
router.post('/:codigo/descarte', async (req, res) => {
  try {
    const { codigo } = req.params;
    const { quantidade, motivo, loteNumero } = req.body;

    if (!quantidade || quantidade <= 0) {
      return res.status(400).json({ message: 'Quantidade de descarte inválida.' });
    }

    let produtos = await getProdutosDb();

    const prodIndex = produtos.findIndex(p => p.codigo === codigo);
    if (prodIndex === -1) {
      return res.status(404).json({ message: 'Produto não encontrado.' });
    }

    // Se informou lote, verifica o saldo do lote
    if (loteNumero && produtos[prodIndex].lotes) {
      const loteIndex = produtos[prodIndex].lotes.findIndex(l => l.numero === loteNumero);
      if (loteIndex === -1) {
        return res.status(404).json({ message: 'Lote não encontrado no produto.' });
      }
      if (produtos[prodIndex].lotes[loteIndex].quantidade < quantidade) {
        return res.status(400).json({ message: 'Quantidade no lote insuficiente para este descarte.' });
      }
      // Baixa do lote
      produtos[prodIndex].lotes[loteIndex].quantidade -= quantidade;
    } else {
      if (produtos[prodIndex].quantidade_estoque < quantidade) {
        return res.status(400).json({ message: 'Quantidade em estoque insuficiente para este descarte.' });
      }
    }

    // Diminui o estoque geral do produto
    produtos[prodIndex].quantidade_estoque -= quantidade;

    // Atualiza a validade raiz se necessário (recalcular o mais próximo)
    if (produtos[prodIndex].lotes) {
      const lotesAtivos = produtos[prodIndex].lotes.filter(l => l.quantidade > 0);
      if (lotesAtivos.length > 0) {
        lotesAtivos.sort((a, b) => new Date(a.validade) - new Date(b.validade));
        produtos[prodIndex].data_validade = lotesAtivos[0].validade;
      } else {
        // Se acabaram todos os lotes, pode limpar a validade raiz ou manter a ultima
        produtos[prodIndex].data_validade = null;
      }
    }

    const db = await getDb();
    if (db.driver === 'mysql') {
      await db.run(
        `UPDATE produtos_omie SET quantidade_estoque = ?, dados_json = ?, atualizado_em = NOW() WHERE codigo = ?`,
        [produtos[prodIndex].quantidade_estoque, JSON.stringify(produtos[prodIndex]), codigo]
      );
    } else {
      await db.run(
        `UPDATE produtos_omie SET quantidade_estoque = ?, dados_json = ?, atualizado_em = CURRENT_TIMESTAMP WHERE codigo = ?`,
        [produtos[prodIndex].quantidade_estoque, JSON.stringify(produtos[prodIndex]), codigo]
      );
    }

    // Registrar o descarte em um arquivo de log simples (opcional, mock)
    try {
      const descartesPath = path.resolve(process.cwd(), 'data', 'descartes.json');
      let descartes = [];
      try {
        const descData = await fs.readFile(descartesPath, 'utf-8');
        descartes = JSON.parse(descData);
      } catch { /* ignora falha nao critica */ }

      descartes.push({
        id: Date.now(),
        data: new Date().toISOString(),
        codigoProduto: codigo,
        descricaoProduto: produtos[prodIndex].descricao,
        quantidade,
        motivo
      });
      await fs.writeFile(descartesPath, JSON.stringify(descartes, null, 2), 'utf-8');
    } catch (e) {
      console.error('Falha ao gravar log de descarte:', e);
    }

    return res.json({ message: 'Descarte registrado com sucesso.', produto: produtos[prodIndex] });
  } catch (error) {
    console.error('Erro no descarte:', error);
    res.status(500).json({ message: 'Erro interno ao processar o descarte.', error: error.message });
  }
});

// ============================================================================
// ROTAS DE SINCRONIZAÇÃO DE ESTOQUE COM A OMIE & AUDITORIA
// ============================================================================

// ROTA PARA CONSULTAR HISTÓRICO GERAL DE SINCRONIZAÇÃO
router.get('/historico-sync/geral', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const historico = await omieEstoqueService.obterHistorico(null, limit);
    res.json(historico);
  } catch (error) {
    console.error('Erro ao buscar histórico geral de sincronização:', error);
    res.status(500).json({ error: error.message });
  }
});

// ROTA PARA CONSULTAR HISTÓRICO DE UM PRODUTO ESPECÍFICO
router.get('/:codigo/historico-sync', async (req, res) => {
  try {
    const { codigo } = req.params;
    const limit = parseInt(req.query.limit) || 20;
    const historico = await omieEstoqueService.obterHistorico(codigo, limit);
    res.json(historico);
  } catch (error) {
    console.error(`Erro ao buscar histórico de sincronização do produto ${req.params.codigo}:`, error);
    res.status(500).json({ error: error.message });
  }
});

// ROTA PARA SINCRONIZAR SALDO DE UM ÚNICO PRODUTO (GET e POST)
const handleSyncIndividual = async (req, res) => {
  try {
    const { codigo } = req.params;
    const usuario = req.body?.usuario || req.query?.usuario || 'Almoxarife';

    const resultado = await omieEstoqueService.consultarSaldoIndividual(codigo, usuario);

    // Também atualiza dados cadastrais e características da Omie em background
    try {
      await omieProdutosService.sincronizarCadastroProdutoIndividual(codigo);
    } catch (eCad) {
      console.warn(`[SYNC INDIVIDUAL] Aviso ao atualizar cadastro: ${eCad.message}`);
    }

    // Notifica em tempo real os clientes conectados via Socket.io
    const io = req.app.get('io');
    if (io) {
      io.emit('estoque_atualizado', {
        codigo,
        quantidade_estoque: resultado.novoSaldo,
        atualizado_em: resultado.atualizadoEm
      });
    }

    return res.json({
      message: 'Saldo atualizado da Omie com sucesso!',
      ...resultado
    });
  } catch (error) {
    console.error(`Erro ao sincronizar produto ${req.params.codigo} com a Omie:`, error);
    res.status(500).json({ message: 'Erro ao comunicar com a Omie', error: error.message });
  }
};

router.get('/:codigo/sync-estoque', handleSyncIndividual);
router.post('/:codigo/sync-estoque', handleSyncIndividual);

// ROTA PARA SINCRONIZAR TODOS (BULK / DISPARO MANUAL GERAL)
router.post('/sync-todos-estoque', async (req, res) => {
  try {
    const usuario = req.body?.usuario || 'Administrador';
    const limitePaginas = req.body?.limitePaginas || null;
    const resultado = await omieEstoqueService.sincronizarPosicaoEstoqueGeral('MANUAL_PAINEL', usuario, limitePaginas);

    const io = req.app.get('io');
    if (io) {
      io.emit('estoque_atualizado', { tipo: 'TODOS' });
    }

    return res.json(resultado);
  } catch (error) {
    console.error('Erro na sincronização em lote de estoque:', error);
    res.status(500).json({ message: 'Erro na sincronização em lote', error: error.message });
  }
});

export default router;

