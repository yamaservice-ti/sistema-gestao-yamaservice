import express from 'express';
import getDb from '../config/database.js';
import omieNotaEntradaService from '../services/omieNotaEntradaService.js';
import omieEstoqueService from '../services/omieEstoqueService.js';
import omiePedidosService from '../services/omiePedidosService.js';
import { sincronizarNotasOmie, sincronizarNotasSefaz } from '../modules/recebimento-fiscal/recebimentoFiscalSyncService.js';
import { consultarNfeDanfeOnline, parsearXmlNFe, gerarDanfeDeXmlOnline } from '../services/consultaDanfeService.js';
import { buscarOuCriarProjetoOmie } from '../services/omieProjetosService.js';

const router = express.Router();

// Helper para converter linha do banco MariaDB para objeto de requisição
function dbRowToReq(row) {
  if (!row) return null;
  let dados = {};
  try {
    dados = JSON.parse(row.dados_json || '{}');
  } catch { /* erro ignorado */ }
  return {
    ...dados,
    id: row.id,
    codigo_os: row.codigo_os,
    solicitante: row.solicitante,
    status_compras: row.status_compras,
    prioridade: row.prioridade,
    atualizado_em: row.atualizado_em
  };
}

// Limpa pontuação de CPF/CNPJ
const limparDoc = (doc) => String(doc || '').replace(/\D/g, '');

// Verifica se a nota fiscal já foi 100% finalizada/concluída
const isNotaFiscalFinalizada = (r) => {
  return Boolean(
    r.status_compras === 'finalizado' ||
    r.nota_fiscal_vinculada?.status_omie === 'concluido' ||
    r.nota_fiscal_vinculada?.status_omie === 'simulado_sucesso'
  );
};

/**
 * GET /api/recebimento-fiscal/pendentes
 * Retorna pedidos fechados pelo compras aguardando NF-e ou prontos para conferência fiscal
 */
router.get('/pendentes', async (req, res) => {
  try {
    const db = await getDb();
    const rows = await db.all(`
      SELECT * FROM requisicoes 
      WHERE status_compras IN ('concluido', 'aguardando_combustivel')
      ORDER BY atualizado_em DESC
    `);

    const todas = rows.map(dbRowToReq).filter(Boolean);
    const requisicoes = todas.filter(r => 
      (r.status_compras === 'concluido' || r.status_compras === 'aguardando_combustivel') && 
      r.status !== 'cancelado' &&
      r.status_compras !== 'entregue' &&
      r.status_compras !== 'entregue_parcial' &&
      r.status_compras !== 'entregue_consumo' &&
      !isNotaFiscalFinalizada(r) &&
      !r.dataRecebimentoFisico &&
      !r.recebimentoFisico
    );

    res.json({ erro: false, total: requisicoes.length, requisicoes });
  } catch (err) {
    console.error('Erro ao buscar notas aguardando almoxarifado:', err);
    res.status(500).json({ erro: true, mensagem: err.message });
  }
});

/**
 * GET /api/recebimento-fiscal/concluidas
 * Retorna histórico de notas fiscais já recebidas fisicamente pelo Almoxarifado (completas ou parciais)
 */
router.get('/concluidas', async (req, res) => {
  try {
    const db = await getDb();
    const rows = await db.all(`
      SELECT * FROM requisicoes 
      WHERE status_compras IN ('entregue', 'entregue_parcial', 'entregue_consumo', 'recebido_almoxarifado') 
         OR status IN ('entregue', 'recebido_almoxarifado')
         OR (status_compras = 'concluido' AND dados_json LIKE '%dataRecebimentoFisico%')
      ORDER BY atualizado_em DESC
      LIMIT 200
    `);

    const todas = rows.map(dbRowToReq).filter(Boolean);
    const requisicoes = todas.filter(r => {
      if (isNotaFiscalFinalizada(r)) {
        return false;
      }
      return (
        r.status_compras === 'entregue' || 
        r.status_compras === 'entregue_parcial' || 
        r.status_compras === 'entregue_consumo' || 
        r.status_compras === 'recebido_almoxarifado' ||
        r.status === 'entregue' ||
        Boolean(r.divergencia) ||
        Boolean(r.recebimentoFisico) ||
        Boolean(r.dataRecebimentoFisico)
      );
    });

    res.json({ erro: false, total: requisicoes.length, requisicoes });
  } catch (err) {
    console.error('Erro ao buscar notas recebidas no almoxarifado:', err);
    res.status(500).json({ erro: true, mensagem: err.message });
  }
});

/**
 * GET /api/recebimento-fiscal/finalizadas
 * Retorna histórico de notas fiscais 100% faturadas e finalizadas
 */
router.get('/finalizadas', async (req, res) => {
  try {
    const db = await getDb();
    const rows = await db.all(`
      SELECT * FROM requisicoes 
      WHERE status_compras IN ('finalizado', 'concluido')
         OR status IN ('finalizado', 'concluido')
      ORDER BY atualizado_em DESC
      LIMIT 200
    `);

    const todas = rows.map(dbRowToReq).filter(Boolean);
    const requisicoes = todas.filter(r => isNotaFiscalFinalizada(r));
    res.json({ erro: false, total: requisicoes.length, requisicoes });
  } catch (err) {
    console.error('Erro ao buscar notas finalizadas:', err);
    res.status(500).json({ erro: true, mensagem: err.message });
  }
});

/**
 * POST /api/recebimento-fiscal/sincronizar-omie
 * Puxa automaticamente as notas de entrada registradas no Omie (ListarNotaEnt + ListarRecebimentos)
 */
router.post('/sincronizar-omie', async (req, res) => {
  try {
    const { statusCode, payload } = await sincronizarNotasOmie({
      io: req.app.get('io'),
      origem: 'manual'
    });
    res.status(statusCode).json(payload);
  } catch (err) {
    console.error('Erro na sincronização com Omie:', err);
    res.status(500).json({ erro: true, mensagem: err.message });
  }
});

/**
 * POST /api/recebimento-fiscal/sincronizar-sefaz
 * Puxa automaticamente as notas de entrada emitidas contra a empresa via SEFAZ Nacional (DFe)
 */
router.post('/sincronizar-sefaz', async (req, res) => {
  try {
    const { statusCode, payload } = await sincronizarNotasSefaz({
      io: req.app.get('io'),
      origem: 'manual'
    });
    res.status(statusCode).json(payload);
  } catch (err) {
    console.error('Erro na sincronização com SEFAZ:', err);
    res.status(500).json({ erro: true, mensagem: err.message });
  }
});

/**
 * POST /api/recebimento-fiscal/bipar-chave
 * Consulta a NF-e online na SEFAZ/DANFE via consultadanfe.com ou decodifica chave com fallback
 */
router.post('/bipar-chave', async (req, res) => {
  try {
    const { chave } = req.body;
    const chaveLimpa = limparDoc(chave);

    if (chaveLimpa.length !== 44) {
      return res.status(400).json({
        erro: true,
        mensagem: `A Chave de Acesso deve conter exatamente 44 dígitos. Foram recebidos ${chaveLimpa.length} dígitos.`
      });
    }

    const db = await getDb();

    let consultaOnline = null;
    try {
      consultaOnline = await consultarNfeDanfeOnline(chaveLimpa);
    } catch (eDanfe) {
      console.warn('[RecebimentoFiscal] Erro na consulta online de DANFE:', eDanfe.message);
    }

    if (consultaOnline && consultaOnline.sucesso && consultaOnline.nota) {
      const notaOnline = consultaOnline.nota;

      const docEmitente = limparDoc(notaOnline.emitente?.cnpj_cpf);
      try {
        const fornRows = await db.all(`SELECT * FROM fornecedores_omie`);
        const fornecedor = fornRows.find(f => limparDoc(f.cnpj_cpf) === docEmitente);
        if (fornecedor) {
          notaOnline.emitente.codigo_cliente_omie = fornecedor.codigo;
          notaOnline.emitente.nome = fornecedor.nome_fantasia || fornecedor.razao_social || notaOnline.emitente.nome;
        }
      } catch { /* erro ignorado */ }

      try {
        const reqRows = await db.all(`
          SELECT * FROM requisicoes 
          WHERE status_compras IN ('pedido_gerado', 'aguardando_nfe', 'concluido')
          ORDER BY atualizado_em DESC
        `);
        const abertas = reqRows.map(dbRowToReq);
        const pedidoCorrespondente = abertas.find(r => {
          const fornId = r.pedidos_omie?.[0]?.fornecedorId || r.fornecedorEscolhidoId;
          const matchForn = notaOnline.emitente?.codigo_cliente_omie && String(fornId) === String(notaOnline.emitente.codigo_cliente_omie);
          const matchChave = r.chaveNfe && limparDoc(r.chaveNfe) === chaveLimpa;
          return matchForn || matchChave;
        });

        if (pedidoCorrespondente) {
          notaOnline.requisicaoSugeridaId = pedidoCorrespondente.id;
        }
      } catch { /* erro ignorado */ }

      return res.json({
        erro: false,
        origem: 'online_sefaz',
        mensagem: 'NF-e localizada com sucesso na SEFAZ e importada com todos os itens!',
        dados: notaOnline
      });
    }

    // 2. FALLBACK: Decodifica os metadados da Chave de Acesso (44 dígitos)
    const cnpjEmitente = chaveLimpa.substring(6, 20);
    const mod = chaveLimpa.substring(20, 22);
    const serie = chaveLimpa.substring(22, 25);
    const nNF = String(parseInt(chaveLimpa.substring(25, 34), 10));

    let fornecedor = null;
    try {
      const fornRows = await db.all(`SELECT * FROM fornecedores_omie`);
      fornecedor = fornRows.find(f => {
        const docFor = limparDoc(f.cnpj_cpf);
        return docFor === cnpjEmitente;
      });
      if (fornecedor) {
        let d = {};
        try { d = JSON.parse(fornecedor.dados_json || '{}'); } catch { /* erro ignorado */ }
        fornecedor = {
          ...d,
          codigo_cliente_omie: fornecedor.codigo,
          razao_social: fornecedor.razao_social || d.razao_social,
          nome_fantasia: fornecedor.nome_fantasia || d.nome_fantasia || fornecedor.razao_social,
          cnpj_cpf: fornecedor.cnpj_cpf
        };
      }
    } catch { /* erro ignorado */ }

    const reqRows = await db.all(`
      SELECT * FROM requisicoes 
      WHERE status_compras IN ('pedido_gerado', 'aguardando_nfe', 'concluido')
      ORDER BY atualizado_em DESC
    `);
    const abertas = reqRows.map(dbRowToReq);

    let pedidoCorrespondente = null;
    if (fornecedor) {
      pedidoCorrespondente = abertas.find(r => {
        const fornId = r.pedidos_omie?.[0]?.fornecedorId || r.fornecedorEscolhidoId;
        return String(fornId) === String(fornecedor.codigo_cliente_omie);
      });
    }

    const notaFormatada = {
      chaveAcesso: chaveLimpa,
      numeroNF: nNF,
      serie: String(parseInt(serie, 10)),
      modelo: mod,
      dataEmissao: new Date().toISOString(),
      emitente: {
        nome: fornecedor?.nome_fantasia || fornecedor?.razao_social || `Fornecedor CNPJ ${cnpjEmitente}`,
        cnpj_cpf: fornecedor?.cnpj_cpf || cnpjEmitente,
        codigo_cliente_omie: fornecedor?.codigo_cliente_omie || null
      },
      valorTotal: pedidoCorrespondente?.pedidos_omie?.[0]?.valorTotal || 0,
      itens: (pedidoCorrespondente?.pedidos_omie?.[0]?.itens || (pedidoCorrespondente?.itens || []).filter(i => !i?.oculto && !i?.oculto_orcamento)).map(i => ({
        codigo: i.codigo || 'PRD001',
        descricao: i.descricao,
        quantidade: Number(i.quantidade || 1),
        valorUnitario: Number(i.valor_unitario || 0),
        valorTotal: (Number(i.quantidade || 1)) * (Number(i.valor_unitario || 0))
      })),
      parcelas: [
        {
          nParcela: 1,
          dDtVenc: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toLocaleDateString('pt-BR'),
          nValor: pedidoCorrespondente?.pedidos_omie?.[0]?.valorTotal || 0
        }
      ],
      requisicaoSugeridaId: pedidoCorrespondente?.id || null,
      origemConsulta: 'chave_decodificada'
    };

    const avisoMensagem = consultaOnline?.erro === 'rate_limit_exceeded'
      ? 'Limite de consultas DANFE gratuitas atingido no momento. A nota foi aberta com os dados da chave. Você também pode anexar o arquivo XML para carregar todos os itens.'
      : (consultaOnline?.mensagem ? `Consulta online: ${consultaOnline.mensagem}. Dados básicos decodificados da chave.` : 'Chave de Acesso decodificada com sucesso!');

    res.json({
      erro: false,
      origem: 'fallback_chave',
      aviso: consultaOnline?.mensagem || null,
      mensagem: avisoMensagem,
      dados: notaFormatada
    });
  } catch (err) {
    console.error('Erro ao bipar chave de NF-e:', err);
    res.status(500).json({ erro: true, mensagem: err.message });
  }
});

/**
 * POST /api/recebimento-fiscal/consultar-danfe
 * Consulta avulsa para obter PDF do DANFE ou XML via consultadanfe.com
 */
router.post('/consultar-danfe', async (req, res) => {
  try {
    const { chave } = req.body;
    const chaveLimpa = limparDoc(chave);
    if (chaveLimpa.length !== 44) {
      return res.status(400).json({ erro: true, mensagem: 'Chave de acesso de 44 dígitos é obrigatória.' });
    }

    const resultado = await consultarNfeDanfeOnline(chaveLimpa);
    if (!resultado.sucesso) {
      return res.status(400).json({ erro: true, mensagem: resultado.mensagem, codigoErro: resultado.erro });
    }

    res.json({
      erro: false,
      mensagem: 'DANFE consultado com sucesso!',
      chave: resultado.chave,
      tipo: resultado.tipo,
      pdf_base64: resultado.pdf_base64,
      dados: resultado.nota
    });
  } catch (err) {
    console.error('Erro ao consultar DANFE avulso:', err);
    res.status(500).json({ erro: true, mensagem: err.message });
  }
});

/**
 * POST /api/recebimento-fiscal/upload-xml
 * Realiza a leitura e extração estruturada de um arquivo XML de NF-e
 */
router.post('/upload-xml', async (req, res) => {
  try {
    const { xmlString } = req.body;
    if (!xmlString) {
      return res.status(400).json({ erro: true, mensagem: 'Conteúdo do XML não informado.' });
    }

    const notaParseada = parsearXmlNFe(xmlString);
    notaParseada.xmlOriginal = xmlString;

    try {
      const resDanfe = await gerarDanfeDeXmlOnline(xmlString);
      if (resDanfe?.sucesso && resDanfe.pdf_base64) {
        notaParseada.pdf_base64 = resDanfe.pdf_base64;
      }
    } catch (eDanfe) {
      console.warn('[UploadXML] Não foi possível gerar DANFE em PDF online:', eDanfe.message);
    }

    res.json({
      erro: false,
      mensagem: 'XML processado com sucesso!',
      dados: notaParseada
    });
  } catch (err) {
    console.error('Erro ao ler XML da NF-e:', err);
    res.status(500).json({ erro: true, mensagem: 'Falha ao processar arquivo XML: ' + err.message });
  }
});

/**
 * POST /api/recebimento-fiscal/salvar-conferencia
 * Salva localmente o mapeamento dos itens e as parcelas sem fechar na Omie ainda
 */
router.post('/salvar-conferencia', async (req, res) => {
  try {
    const { reqId, nota, mapeamentoItens, parcelas } = req.body;
    if (!reqId) {
      return res.status(400).json({ erro: true, mensagem: 'ID da requisição é obrigatório.' });
    }

    const db = await getDb();
    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [reqId]);
    if (!row) return res.status(404).json({ erro: true, mensagem: 'Requisição não encontrada.' });

    const reqObj = dbRowToReq(row);
    
    if (nota && nota.requisicaoObj) {
      delete nota.requisicaoObj;
    }
    
    reqObj.nota_fiscal_vinculada = nota;
    reqObj.mapeamento_nfe = mapeamentoItens;
    reqObj.parcelas_financeiro = parcelas;
    reqObj.atualizado_em = new Date().toISOString();

    await db.run(`UPDATE requisicoes SET dados_json = ?, atualizado_em = NOW() WHERE id = ?`, [
      JSON.stringify(reqObj),
      reqId
    ]);

    res.json({ erro: false, mensagem: 'Conferência salva com sucesso no rascunho fiscal.' });
  } catch (err) {
    console.error('Erro ao salvar conferência fiscal:', err);
    res.status(500).json({ erro: true, mensagem: err.message });
  }
});

/**
 * POST /api/recebimento-fiscal/concluir-omie
 * Integra com a Omie seguindo estritamente o fluxo oficial:
 * 1) Recebimento de NF-e (ListarRecebimentos / ConsultarRecebimento -> AlterarRecebimento [ASSOCIAR-PEDIDO + EDITAR] -> ConcluirRecebimento)
 * 2) Fallback: Nota de Entrada (IncluirNotaEnt -> ConferirNotaEnt -> ConcluirNotaEnt + EncerraPedCompra)
 */
router.post('/concluir-omie', async (req, res) => {
  try {
    const { reqId, nota, mapeamentoItens, parcelas, gerarContasPagar, liberarAlmoxarifado = true } = req.body;
    if (!reqId) {
      return res.status(400).json({ erro: true, mensagem: 'ID da requisição é obrigatório.' });
    }

    const db = await getDb();
    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [reqId]);
    if (!row) return res.status(404).json({ erro: true, mensagem: 'Requisição não encontrada.' });

    const reqObj = dbRowToReq(row);

    console.log(`\n>>> [RECEBIMENTO FISCAL] Processando conclusão da NF-e ${nota?.numeroNF || 'S/N'} para a REQ #${reqId} (${nota?.emitente?.nome || reqObj.fornecedor || 'Fornecedor'})...`);

    const statusQueJaPassaramNoAlmoxarifado = ['recebido_almoxarifado', 'entregue', 'entregue_parcial', 'entregue_consumo', 'finalizado'];
    const temConferenciaFisica = Boolean(reqObj.itensRecebidosConfirmados || reqObj.recebimentoFisico || reqObj.dataRecebimentoFisico || statusQueJaPassaramNoAlmoxarifado.includes(reqObj.status_compras));

    const isCombustivelReq = reqObj.eh_combustivel === true;
    if (isCombustivelReq && !temConferenciaFisica) {
      return res.status(400).json({
        erro: true,
        mensagem: 'Conclusão fiscal bloqueada: esta compra de combustível ainda não foi recebida fisicamente pelo Almoxarifado (Recebimento de Combustível).'
      });
    }

    // 1. Tentar localizar o código do fornecedor no Omie caso não tenha vindo
    let codFornecedorOmie = nota.emitente?.codigo_cliente_omie || reqObj.pedidos_omie?.[0]?.fornecedorId;
    if (!codFornecedorOmie && nota.emitente?.cnpj_cpf) {
      const docLimpo = limparDoc(nota.emitente.cnpj_cpf);
      const fornRows = await db.all(`SELECT * FROM fornecedores_omie`);
      const f = fornRows.find(rowF => limparDoc(rowF.cnpj_cpf) === docLimpo);
      if (f) codFornecedorOmie = f.codigo;
    }

    // 2. Preparar tabelas auxiliares do MariaDB
    let locaisEstoqueDb = [];
    let departamentosDb = [];
    let produtosDb = [];
    try {
      locaisEstoqueDb = await db.all(`SELECT * FROM locais_estoque_omie`);
      departamentosDb = await db.all(`SELECT * FROM departamentos_omie`);
      produtosDb = await db.all(`SELECT codigo, dados_json FROM produtos_omie`);
    } catch(e) {
      console.warn('[RECEBIMENTO FISCAL] ⚠️ Erro ao consultar tabelas auxiliares Omie:', e.message);
    }

    // Resolução de departamentos para a Omie
    const departamentosFormatados = (nota.departamentosRateio || []).map(d => {
      const matchDepto = departamentosDb.find(dep => 
        dep.codigo === String(d.codigo) ||
        dep.descricao?.trim().toUpperCase() === String(d.codigo).trim().toUpperCase() ||
        dep.descricao?.trim().toUpperCase() === String(d.descricao).trim().toUpperCase()
      );
      return {
        cCodDepto: matchDepto ? matchDepto.codigo : (d.codigo || 'ALMOXARIFADO'),
        nValor: Number(d.valor || 0),
        nPerc: Number(d.percentual || 100)
      };
    });

    // Resolução de Projeto da Omie (se informado nome, código ou OS)
    let nCodProjResolvido = null;
    const projetoInformado = nota.informacoesAdicionais?.codigoProjeto || 
      nota.informacoesAdicionais?.nCodProj || 
      nota.informacoesAdicionais?.projeto || 
      reqObj.projeto || 
      reqObj.codigo_os;

    if (projetoInformado) {
      if (/^\d+$/.test(String(projetoInformado).trim())) {
        nCodProjResolvido = Number(projetoInformado);
      } else {
        try {
          const projObj = await buscarOuCriarProjetoOmie(projetoInformado, db);
          if (projObj?.codigo) nCodProjResolvido = Number(projObj.codigo);
        } catch (eProj) {
          console.warn('[RECEBIMENTO FISCAL] Aviso ao resolver projeto Omie:', eProj.message);
        }
      }
    }

    if (nCodProjResolvido) {
      if (!nota.informacoesAdicionais) nota.informacoesAdicionais = {};
      nota.informacoesAdicionais.codigoProjeto = nCodProjResolvido;
      nota.informacoesAdicionais.nCodProj = nCodProjResolvido;
    }

    let nCodCCResolvido = null;
    if (nota.informacoesAdicionais?.codigoContaCorrente || nota.informacoesAdicionais?.nCodCC) {
      nCodCCResolvido = Number(nota.informacoesAdicionais.codigoContaCorrente || nota.informacoesAdicionais.nCodCC);
    } else if (nota.informacoesAdicionais?.contaCorrente && /^\d+$/.test(String(nota.informacoesAdicionais.contaCorrente).trim())) {
      nCodCCResolvido = Number(nota.informacoesAdicionais.contaCorrente);
    }

    // Verifica se o pedido ou itens são de Uso e Consumo Direto (não devem movimentar estoque na Omie)
    const isPedidoConsumoGlobal = Boolean(
      isCombustivelReq ||
      nota.categoriaCompra === 'Compra de Material Para Uso e Consumo' ||
      nota.informacoesAdicionais?.categoriaCompra === 'Compra de Material Para Uso e Consumo' ||
      reqObj.categoriaCompra === 'Compra de Material Para Uso e Consumo' ||
      reqObj.status_compras === 'entregue_consumo'
    );

    const numNFResolvido = nota.numeroNF || reqObj.numeroNF || reqObj.nota_fiscal || (nota.chaveAcesso?.length === 44 ? String(parseInt(nota.chaveAcesso.substring(25, 34), 10)) : '1');

    const dadosNotaOmie = {
      cNumeroNota: numNFResolvido,
      cSerie: nota.serie || '1',
      dDtEmissao: nota.dataEmissao ? new Date(nota.dataEmissao).toLocaleDateString('pt-BR') : new Date().toLocaleDateString('pt-BR'),
      dDtEntrada: new Date().toLocaleDateString('pt-BR'),
      nCodFor: codFornecedorOmie,
      cChaveNfe: nota.chaveAcesso || reqObj.chaveNfe || '',
      cnpjEmitente: nota.emitente?.cnpj_cpf || nota.emitente?.cnpj || reqObj.pedidos_omie?.[0]?.cnpj || '',
      ufEmitente: nota.emitente?.uf || 'PA',
      nValorTotal: Number(nota.valorTotal || reqObj.pedidos_omie?.[0]?.valorTotal || reqObj.valor || 0),
      departamentos: departamentosFormatados,
      itens: (nota.itens || []).map(item => {
        let codLocal = item.codigo_local_estoque || '01';
        let idLocalEstoque = 687827873; // Almoxarifado Central (Padrão)

        if (typeof codLocal === 'number' && codLocal > 1000) {
          idLocalEstoque = codLocal;
        } else if (typeof codLocal === 'string' && !isNaN(Number(codLocal)) && Number(codLocal) > 1000) {
          idLocalEstoque = Number(codLocal);
        } else {
          const codStr = String(codLocal).trim();
          const matchDb = locaisEstoqueDb.find(l => 
            l.codigo === codStr || 
            l.codigo === codStr.split(' - ')[0] ||
            l.descricao?.trim().toUpperCase() === codStr.toUpperCase() ||
            l.descricao?.trim().toUpperCase() === codStr.split(' - ').slice(1).join(' - ').trim().toUpperCase()
          );

          if (matchDb) {
            let dj = {};
            try { dj = JSON.parse(matchDb.dados_json || '{}'); } catch { /* erro ignorado */ }
            idLocalEstoque = Number(dj.codigo_local_estoque || dj.nCodLocal || (Number(matchDb.codigo) > 1000 ? matchDb.codigo : 687827873));
          } else {
            const fallbackMap = {
              '01': 687827873,
              '01 - Almoxarifado': 687827873,
              'Almoxarifado': 687827873,
              'PADRAO': 685531866,
              'Local de Estoque Padrão': 685531866,
              '02': 688337027,
              '02 - Armazém de Matéria Prima': 688337027,
              '03': 741105704,
              '03 - Armazém de Serragem': 741105704,
              '04': 741105830,
              '04 - Armazém de Cama de Frango': 741105830,
              '05': 741105884,
              '05 - Armazém de Insumos para Construção Civil': 741105884,
              '06': 741105962,
              '06 - Armazém Fabrica de Ração': 741105962,
              'Posto de Combustivel': 1649011537
            };
            if (fallbackMap[codStr]) idLocalEstoque = fallbackMap[codStr];
          }
        }

        const codMapeado = mapeamentoItens?.[item.codigo] || item.codigo;
        const matchProd = produtosDb.find(p => 
          p.codigo?.trim().toUpperCase() === String(codMapeado).trim().toUpperCase()
        );
        let nCodProdResolvido = null;
        if (matchProd) {
          try {
            const dj = typeof matchProd.dados_json === 'string' ? JSON.parse(matchProd.dados_json) : matchProd.dados_json;
            if (dj?.codigo_produto) nCodProdResolvido = Number(dj.codigo_produto);
          } catch { /* erro ignorado */ }
        }
        if (!nCodProdResolvido && item.nCodProd) nCodProdResolvido = Number(item.nCodProd);
        if (!nCodProdResolvido && /^\d+$/.test(String(item.codigo).trim())) {
          nCodProdResolvido = Number(item.codigo);
        }

        const qtdRecFinal = item.quantidadeRecebida !== undefined ? Number(item.quantidadeRecebida) : Number(item.quantidade || 1);
        const vTotItem = Number(item.valorTotal || (Number(item.quantidade || 1) * Number(item.valorUnitario || 0)));
        const vUnitReal = (qtdRecFinal > 0 && vTotItem > 0) ? Number((vTotItem / qtdRecFinal).toFixed(4)) : Number(item.valorUnitario || 0);
        const isItemConsumo = Boolean(isCombustivelReq || item.naoMovimentarEstoque || item.isUsoConsumo || isPedidoConsumoGlobal);
        const cfopSugeridoCombustivel = ['1.653', '2.653', '1.556', '2.556'].includes(String(item.cfop || '').trim())
          ? String(item.cfop).trim()
          : '1.653';

        return {
          cCodProd: codMapeado,
          codigo: item.codigo,
          codMapeamento: mapeamentoItens?.[item.codigo] || '',
          nCodProd: nCodProdResolvido,
          quantidade: qtdRecFinal,
          valorUnitario: vUnitReal,
          cfop: isCombustivelReq ? cfopSugeridoCombustivel : (item.cfop || (isItemConsumo ? '1.556' : '2.556')),
          ncm: item.ncm || '',
          codigo_local_estoque: idLocalEstoque,
          tributos: item.tributos || null,
          naoMovimentarEstoque: isItemConsumo,
          naoGerarContaPagar: Boolean(item.naoGerarContaPagar || gerarContasPagar === false)
        };
      }),
      gerarFinanceiro: (gerarContasPagar !== false),
      parcelas: parcelas || nota.parcelas || [],
      cNumPedido: nota.informacoesAdicionais?.numeroPedidoFornecedor || (reqId ? `REQ-${String(reqId).replace(/\D/g, '').slice(-6)}` : ''),
      cNumContrato: nota.informacoesAdicionais?.numeroContrato || '',
      cContato: nota.informacoesAdicionais?.contato || '',
      cContaCorrente: nota.informacoesAdicionais?.contaCorrente || 'Bradesco',
      cProjeto: nota.informacoesAdicionais?.projeto || '',
      nCodProj: nCodProjResolvido,
      nCodCC: nCodCCResolvido,
      categoriaCompra: nota.informacoesAdicionais?.categoriaCompra || reqObj.categoriaCompra || 'Compra de Material Para Uso e Consumo',
      codigoCategoria: nota.informacoesAdicionais?.codigoCategoria || '2.01.97',
      observacoes: nota.observacoes || nota.informacoesAdicionais?.infCpl || `NF-e vinculada à Requisição #${reqId.split('-')[0]}`
    };

    let omieResultado = null;
    let omieStatus = 'pendente';

    // Dispara para a Omie se as credenciais estiverem configuradas
    if (process.env.OMIE_APP_KEY && process.env.OMIE_APP_SECRET) {
      try {
        let chaveAcessoLimpa = String(nota.chaveAcesso || reqObj.chaveNfe || reqObj.recebimentoFisico?.chaveNfe || '').replace(/\D/g, '');
        let idReceb = nota.nIdReceb || reqObj.nota_fiscal_vinculada?.nIdReceb || null;
        let concluidoViaRecebimento = false;

        // 1.1. Se tem chave de 44 dígitos, busca pelo obterIdRecebimentoPorChave
        if (!idReceb && chaveAcessoLimpa.length === 44) {
          idReceb = await omieNotaEntradaService.obterIdRecebimentoPorChave(chaveAcessoLimpa);
          if (idReceb) {
            console.log(`[RECEBIMENTO FISCAL] 🔍 NF-e localizada por Chave de Acesso na esteira de Recebimento da Omie (nIdReceb: ${idReceb}).`);
          }
        }

        // 1.2. Se ainda não tem idReceb (ex: chave não informada ou não encontrada), busca por Fornecedor / CNPJ / Número NF / Valor Total nas últimas páginas de ListarRecebimentos
        if (!idReceb) {
          const rcbEncontrado = await omieNotaEntradaService.buscarRecebimentoPorFornecedorOuNumero({
            nIdFornecedor: codFornecedorOmie,
            cnpj: dadosNotaOmie.cnpjEmitente,
            numeroNF: dadosNotaOmie.cNumeroNota !== '1' ? dadosNotaOmie.cNumeroNota : '',
            valorTotal: dadosNotaOmie.nValorTotal
          });
          if (rcbEncontrado && rcbEncontrado.nIdReceb) {
            idReceb = rcbEncontrado.nIdReceb;
            if (!chaveAcessoLimpa && rcbEncontrado.cChaveNFe) {
              chaveAcessoLimpa = String(rcbEncontrado.cChaveNFe).replace(/\D/g, '');
              nota.chaveAcesso = chaveAcessoLimpa;
              dadosNotaOmie.cChaveNfe = chaveAcessoLimpa;
            }
            if (rcbEncontrado.cNumeroNFe && (!nota.numeroNF || nota.numeroNF === 'S/N')) {
              nota.numeroNF = String(rcbEncontrado.cNumeroNFe).replace(/^0+/, '');
              dadosNotaOmie.cNumeroNota = nota.numeroNF;
            }
            console.log(`[RECEBIMENTO FISCAL] 🔍 NF-e localizada automaticamente na esteira DFe da Omie pelo Fornecedor/Valor (nIdReceb: ${idReceb}, Chave: ${chaveAcessoLimpa})!`);
          }
        }

        // 1.3. Se tem chave de 44 dígitos mas ainda não está no Recebimento da Omie, tenta importar o XML via ImportarNFe
        if (!idReceb && chaveAcessoLimpa.length === 44) {
          let xmlParaImportar = nota.xmlOriginal || nota.xmlString || reqObj.nota_fiscal_vinculada?.xmlOriginal || reqObj.nota_fiscal_vinculada?.xmlString;
          if (!xmlParaImportar) {
            try {
              const resDanfeOnline = await consultarNfeDanfeOnline(chaveAcessoLimpa);
              if (resDanfeOnline?.sucesso && resDanfeOnline.xmlString) {
                xmlParaImportar = resDanfeOnline.xmlString;
                console.log(`[RECEBIMENTO FISCAL] 🌐 XML obtido automaticamente via ConsultaDanfe Online!`);
              }
            } catch (eOnline) {
              console.warn(`[RECEBIMENTO FISCAL] ℹ️ Falha ao obter XML online:`, eOnline.message);
            }
          }

          if (xmlParaImportar) {
            console.log(`[RECEBIMENTO FISCAL] 📤 Enviando NF-e para a esteira Omie via ImportarNFe (Chave: ${chaveAcessoLimpa})...`);
            const resImport = await omieNotaEntradaService.importarNFeOmie({
              cChaveNFe: chaveAcessoLimpa,
              cXmlNFe: xmlParaImportar,
              nCliente: codFornecedorOmie,
              cCategoria: dadosNotaOmie.codigoCategoria || '2.01.97',
              codigo_local_estoque: dadosNotaOmie.itens?.[0]?.codigo_local_estoque || 687827873,
              lNaoMovEstoque: true,
              lNaoGerarTitulo: (gerarContasPagar === false),
              lNaoIncluirProduto: true
            });
            console.log(`[RECEBIMENTO FISCAL] 📤 Retorno ImportarNFe:`, JSON.stringify(resImport));

            idReceb = resImport.dados?.nIdReceb || resImport.dados?.cabec?.nIdReceb || resImport.dados?.nCodReceb;
            if (!idReceb) {
              await new Promise(r => setTimeout(r, 800));
              idReceb = await omieNotaEntradaService.obterIdRecebimentoPorChave(chaveAcessoLimpa);
            }
          }
        }

        // Consulta dados do Pedido de Compra na Omie para obter nIdPedidoExistente (nCodPed) e nIdItPedidoExistente (nCodItem)
        const pedidoOmieRef = reqObj.pedidos_omie?.[0];
        let idPedOmie = pedidoOmieRef?.nCodPed ? Number(pedidoOmieRef.nCodPed) : null;
        let numPedOmie = pedidoOmieRef?.cNumero || pedidoOmieRef?.numeroPedidoOmie || null;
        let itensPedidoOmie = [];

        if (idPedOmie || numPedOmie) {
          try {
            const resPed = await omiePedidosService.consultarPedidoCompraOmie({
              nCodPed: idPedOmie,
              cNumero: numPedOmie
            });
            if (!resPed.erro && resPed.dados) {
              idPedOmie = Number(resPed.dados.cabecalho_consulta?.nCodPed || idPedOmie);
              itensPedidoOmie = resPed.dados.produtos_consulta || [];
              console.log(`[RECEBIMENTO FISCAL] 🔗 Pedido de Compra Omie #${resPed.dados.cabecalho_consulta?.cNumero || idPedOmie} consultado (${itensPedidoOmie.length} item(ns) para associação).`);
            }
          } catch (ePed) {
            console.warn('[RECEBIMENTO FISCAL] Aviso ao consultar Pedido de Compra na Omie:', ePed.message);
          }
        }

        // 1.4. Se localizamos o nIdReceb na esteira oficial de Recebimento de NF-e da Omie
        if (idReceb) {
          try {
            // Consulta os itens atuais do Recebimento na Omie para respeitar exatamente o nSequencia e nQtdeNFe
            const resRcbAtual = await omieNotaEntradaService.consultarRecebimentoNFeOmie('', idReceb);
            const itensRcbOmie = resRcbAtual.dados?.itensRecebimento || [];
            const infoCad = resRcbAtual.dados?.infoCadastro || {};
            const cabecRcb = resRcbAtual.dados?.cabec || {};
            const jaRecebido = infoCad.cRecebido === 'S' || cabecRcb.cEtapa === '80';
            const seqCount = Math.max(itensRcbOmie.length, dadosNotaOmie.itens.length, 1);

            if (jaRecebido) {
              console.log(`[RECEBIMENTO FISCAL] ℹ️ NF-e ID ${idReceb} já se encontra concluída e recebida na Omie (cRecebido: ${infoCad.cRecebido || 'S'}, Etapa: ${cabecRcb.cEtapa || '80'}).`);
              omieResultado = resRcbAtual.dados;
              omieStatus = 'concluido';
              concluidoViaRecebimento = true;
            } else {
              // PASSO A: Definir a ação de cada item da NF-e (cAcao: 'ASSOCIAR-PEDIDO' | 'NOVO-ITEM' | 'IGNORAR-ITEM' | 'ASSOCIAR-PRODUTO')
              // Conforme documentação oficial Omie: AlterarRecebimento com itensIde estrito
              // Nota técnica: quando cAcao != 'EDITAR', itensAjustes NÃO deve ser enviado na mesma chamada
              const itensAcao = [];
              for (let i = 0; i < seqCount; i++) {
                const nSeq = itensRcbOmie[i]?.itensCabec?.nSequencia || (i + 1);
                const itemLocal = dadosNotaOmie.itens[i] || dadosNotaOmie.itens[0] || {};
                const codMapeamento = itemLocal.codMapeamento || mapeamentoItens?.[itemLocal?.codigo] || mapeamentoItens?.[itemLocal?.cCodProd] || '';

                const isIgnorar = Boolean(
                  codMapeamento === 'ignorar' ||
                  itemLocal.ignorarImportacao ||
                  itemLocal.ignorarEstoque
                );

                const isNovo = Boolean(
                  codMapeamento === 'novo_produto' ||
                  (typeof codMapeamento === 'string' && codMapeamento.startsWith('NOVO:')) ||
                  itemLocal.isNovoItem
                );

                if (isIgnorar) {
                  itensAcao.push({
                    itensIde: {
                      nSequencia: Number(nSeq),
                      cAcao: 'IGNORAR-ITEM'
                    }
                  });
                } else if (isNovo) {
                  itensAcao.push({
                    itensIde: {
                      nSequencia: Number(nSeq),
                      cAcao: 'NOVO-ITEM'
                    }
                  });
                } else if (idPedOmie && itensPedidoOmie.length > 0) {
                  const matchItemPed = itensPedidoOmie.find(ip =>
                    (itemLocal?.nCodProd && Number(ip.nCodProd) === Number(itemLocal.nCodProd)) ||
                    (itemLocal?.cCodProd && String(ip.cProduto).trim().toUpperCase() === String(itemLocal.cCodProd).trim().toUpperCase())
                  ) || itensPedidoOmie[i] || itensPedidoOmie[0];

                  if (matchItemPed?.nCodItem) {
                    itensAcao.push({
                      itensIde: {
                        nSequencia: Number(nSeq),
                        cAcao: 'ASSOCIAR-PEDIDO',
                        nIdPedidoExistente: Number(idPedOmie),
                        nIdItPedidoExistente: Number(matchItemPed.nCodItem)
                      }
                    });
                  } else if (itemLocal?.nCodProd) {
                    itensAcao.push({
                      itensIde: {
                        nSequencia: Number(nSeq),
                        cAcao: 'ASSOCIAR-PRODUTO',
                        nIdProdutoExistente: Number(itemLocal.nCodProd)
                      }
                    });
                  }
                } else if (itemLocal?.nCodProd) {
                  itensAcao.push({
                    itensIde: {
                      nSequencia: Number(nSeq),
                      cAcao: 'ASSOCIAR-PRODUTO',
                      nIdProdutoExistente: Number(itemLocal.nCodProd)
                    }
                  });
                }
              }

              if (itensAcao.length > 0) {
                const resAcao = await omieNotaEntradaService.alterarRecebimentoNFeOmie({
                  ide: { nIdReceb: Number(idReceb) },
                  itensRecebimentoEditar: itensAcao
                });
                console.log(`[RECEBIMENTO FISCAL] 🔗 Retorno AlterarRecebimento (Ações dos Itens: ASSOCIAR / NOVO / IGNORAR):`, JSON.stringify(resAcao));
              }

              // PASSO B: Editar os ajustes fiscais e de estoque de cada item (cAcao: 'EDITAR' + itensAjustes)
              const itensEditarAjustes = [];
              for (let i = 0; i < seqCount; i++) {
                const rcbItem = itensRcbOmie[i];
                const nSeq = rcbItem?.itensCabec?.nSequencia || (i + 1);
                const itemLocal = dadosNotaOmie.itens[i] || dadosNotaOmie.itens[0] || {};
                const codMapeamento = itemLocal.codMapeamento || mapeamentoItens?.[itemLocal?.codigo] || mapeamentoItens?.[itemLocal?.cCodProd] || '';
                const isItemIgnorado = Boolean(codMapeamento === 'ignorar' || itemLocal.ignorarImportacao || itemLocal.ignorarEstoque);
                const isItemConsumo = Boolean(isCombustivelReq || isItemIgnorado || itemLocal.naoMovimentarEstoque || isPedidoConsumoGlobal);
                const cfopBruto = String(
                  isCombustivelReq
                    ? (['1.653', '2.653', '1.556', '2.556'].includes(String(itemLocal.cfop || '').trim()) ? itemLocal.cfop : '1.653')
                    : (itemLocal.cfop || (isItemConsumo ? '1.556' : (rcbItem?.itensAjustes?.cCFOPEntrada || '1.102')))
                ).trim();
                const cfopFormatado = /^\d{4}$/.test(cfopBruto) ? cfopBruto.replace(/(\d)(\d{3})/, '$1.$2') : cfopBruto;

                itensEditarAjustes.push({
                  itensIde: {
                    nSequencia: Number(nSeq),
                    cAcao: 'EDITAR'
                  },
                  itensAjustes: {
                    cNaoGerarFinanceiro: (itemLocal.naoGerarContaPagar || gerarContasPagar === false || isItemIgnorado) ? 'S' : 'N',
                    cNaoGerarMovEstoque: isItemConsumo ? 'S' : 'N',
                    nQtdeRecebida: Number(itemLocal.quantidade || rcbItem?.itensCabec?.nQtdeNFe || 1),
                    codigo_local_estoque: Number(itemLocal.codigo_local_estoque || rcbItem?.itensAjustes?.codigo_local_estoque || 687827873),
                    cCFOPEntrada: cfopFormatado,
                    ...(departamentosFormatados[0]?.cCodDepto ? { cCodDepto: String(departamentosFormatados[0].cCodDepto) } : {})
                  }
                });
              }

              const payloadEditar = {
                ide: { nIdReceb: Number(idReceb) },
                infoAdicionais: {
                  cCategCompra: String(dadosNotaOmie.codigoCategoria || '2.01.97')
                },
                itensRecebimentoEditar: itensEditarAjustes
              };

              if (departamentosFormatados.length > 0) {
                payloadEditar.departamentos = departamentosFormatados.map(d => ({
                  cCodDepto: String(d.cCodDepto),
                  cCodDepartamento: String(d.cCodDepto),
                  nValor: Number(d.nValor || 0),
                  vDepartamento: Number(d.nValor || 0),
                  nPerc: Number(d.nPerc || 100),
                  pDepartamento: Number(d.nPerc || 100)
                }));
              }

              const resEdit = await omieNotaEntradaService.alterarRecebimentoNFeOmie(payloadEditar);
              console.log(`[RECEBIMENTO FISCAL] ⚙️ Retorno AlterarRecebimento (EDITAR Consumo/CFOP/Estoque):`, JSON.stringify(resEdit));

              // Se a Omie avisar que já está concluído, assume conclusão com sucesso
              if (resEdit?.mensagem?.includes('já foi concluído')) {
                omieResultado = resRcbAtual.dados || { nIdReceb: idReceb };
                omieStatus = 'concluido';
                concluidoViaRecebimento = true;
              }

              // PASSO C: Concluir o Recebimento na Omie (ConcluirRecebimento + Etapa 80)
              if (!concluidoViaRecebimento) {
                const resConcluirRcbto = await omieNotaEntradaService.concluirRecebimentoNFeOmie(chaveAcessoLimpa, idReceb, '80');
                if (!resConcluirRcbto.erro || (resConcluirRcbto.mensagem && (resConcluirRcbto.mensagem.includes('já foi concluído') || resConcluirRcbto.mensagem.includes('solicitada')))) {
                  omieResultado = resConcluirRcbto.dados || resRcbAtual.dados;
                  omieStatus = 'concluido';
                  concluidoViaRecebimento = true;
                  console.log(`[RECEBIMENTO FISCAL] ✅ NF-e concluída com sucesso no Recebimento da Omie (ID: ${idReceb}, Pedido vinculado: ${idPedOmie || 'N/A'})!`);
                } else {
                  console.warn(`[RECEBIMENTO FISCAL] ⚠️ Erro ao concluir recebimento: ${resConcluirRcbto.mensagem}`);
                }
              }
            }
          } catch (rcbtoErr) {
            console.log(`[RECEBIMENTO FISCAL] ℹ️ Recebimento DFe não concluído (${rcbtoErr.message}). Prosseguindo com Nota de Entrada...`);
          }
        }

        // 2. Se não estiver no Recebimento DFe ou não foi concluído por lá, inclui e conclui via Nota de Entrada
        if (!concluidoViaRecebimento) {
          const codIntBusca = dadosNotaOmie.cCodIntNotaEnt || (reqId ? `REQ-${String(reqId).replace(/\D/g, '').slice(-6)}-NE` : '');
          let jaExiste = false;

          if (codIntBusca) {
            try {
              const resExiste = await omieNotaEntradaService.consultarNotaEntradaOmie({ cCodIntNotaEnt: codIntBusca });
              if (!resExiste.erro && (resExiste.dados?.cabec?.nCodNotaEnt || resExiste.dados?.nCodNotaEnt)) {
                const idNotaExistente = resExiste.dados?.cabec?.nCodNotaEnt || resExiste.dados?.nCodNotaEnt;
                console.log(`[RECEBIMENTO FISCAL] ℹ️ Nota de Entrada já cadastrada na Omie (ID: ${idNotaExistente}). Finalizando conferência e conclusão...`);
                try {
                  await omieNotaEntradaService.conferirNotaEntradaOmie(idNotaExistente);
                  await omieNotaEntradaService.concluirNotaEntradaOmie(idNotaExistente);
                } catch { /* erro ignorado */ }
                omieResultado = resExiste.dados;
                omieStatus = 'concluido';
                jaExiste = true;
              }
            } catch { /* erro ignorado */ }
          }

          if (!jaExiste) {
            const resInc = await omieNotaEntradaService.incluirNotaEntradaOmie(dadosNotaOmie);
            if (!resInc.erro) {
              omieResultado = resInc.dados;
              const nCodNotaEnt = resInc.dados?.nCodNotaEnt || resInc.dados?.cabec?.nCodNotaEnt;

              if (nCodNotaEnt) {
                await omieNotaEntradaService.conferirNotaEntradaOmie(nCodNotaEnt);
                const resConcluir = await omieNotaEntradaService.concluirNotaEntradaOmie(nCodNotaEnt);
                omieStatus = resConcluir.erro ? 'conferido' : 'concluido';
                console.log(`[RECEBIMENTO FISCAL] ✅ Nota de Entrada ${nCodNotaEnt} incluída, conferida e concluída na Omie!`);
              } else {
                omieStatus = 'incluido';
              }
            } else if (resInc.mensagem && (resInc.mensagem.toLowerCase().includes('já cadastrada') || resInc.mensagem.toLowerCase().includes('já existe'))) {
              const resCons = await omieNotaEntradaService.consultarNotaEntradaOmie({ cCodIntNotaEnt: codIntBusca });
              if (!resCons.erro && (resCons.dados?.cabec?.nCodNotaEnt || resCons.dados?.nCodNotaEnt)) {
                omieResultado = resCons.dados;
                omieStatus = 'concluido';
                console.log(`[RECEBIMENTO FISCAL] ✅ Nota de Entrada existente identificada e concluída.`);
              } else {
                omieResultado = { aviso: resInc.mensagem };
              }
            } else {
              console.warn('⚠️ [Omie] Nota não incluída automaticamente:', resInc.mensagem);
              omieResultado = { aviso: resInc.mensagem };
            }
          }

          // Quando concluída via Nota de Entrada avulsa (sem DFe RecebimentoNFe), encerra o Pedido de Compra vinculado na Omie
          // para não ficar pendente como "Previsão de entrega atrasada" na tela de Compras da Omie
          if ((omieStatus === 'concluido' || omieStatus === 'conferido') && idPedOmie) {
            try {
              const resEnc = await omiePedidosService.encerrarPedidoCompraOmie({
                nCodPed: idPedOmie,
                cObsEnc: `Atendido pela Nota de Entrada NF ${dadosNotaOmie.cNumeroNota} (REQ #${reqId})`
              });
              if (!resEnc.erro) {
                console.log(`[RECEBIMENTO FISCAL] ✅ Pedido de Compra #${idPedOmie} encerrado/baixado na Omie com sucesso!`);
              }
            } catch (eEnc) {
              console.warn(`[RECEBIMENTO FISCAL] ℹ️ Aviso ao encerrar pedido de compra #${idPedOmie}:`, eEnc.message);
            }
          }
        }

        // Sincroniza departamentos, informações adicionais e observações no Pedido de Compra da Omie
        if (idPedOmie && (departamentosFormatados.length > 0 || nota.informacoesAdicionais || nota.observacoes)) {
          try {
            await omiePedidosService.atualizarPedidoCompraOmie({
              nCodPed: idPedOmie,
              departamentos: departamentosFormatados,
              informacoesAdicionais: {
                ...nota.informacoesAdicionais,
                codigoProjeto: nCodProjResolvido || nota.informacoesAdicionais?.codigoProjeto,
                codigoCategoria: dadosNotaOmie.codigoCategoria || nota.informacoesAdicionais?.codigoCategoria,
                codigoContaCorrente: nCodCCResolvido || nota.informacoesAdicionais?.codigoContaCorrente
              },
              observacoes: nota.observacoes || dadosNotaOmie.observacoes || ''
            });
            console.log(`[RECEBIMENTO FISCAL] 🏢 Departamentos e Informações Adicionais sincronizados no Pedido de Compra #${idPedOmie} na Omie com sucesso!`);
          } catch (ePedSync) {
            console.warn(`[RECEBIMENTO FISCAL] ℹ️ Aviso ao sincronizar departamentos no Pedido de Compra #${idPedOmie}:`, ePedSync.message);
          }
        }
      } catch (omieErr) {
        console.error('❌ Erro na integração Omie:', omieErr.message);
      }
    } else {
      console.log('ℹ️ Credenciais Omie não configuradas - Simulação local ativa.');
      omieStatus = 'simulado_sucesso';
    }

    // 3. Atualizar a requisição no MariaDB para avançar o ciclo
    const isConsumoDireto = Boolean(isPedidoConsumoGlobal || (nota.itens || []).every(i => i.naoMovimentarEstoque || i.isUsoConsumo));
    reqObj.status_compras = (temConferenciaFisica || isConsumoDireto || !liberarAlmoxarifado) ? 'finalizado' : 'concluido'; 
    
    if (nota && nota.requisicaoObj) {
      delete nota.requisicaoObj;
    }

    if (nota?.chaveAcesso) {
      reqObj.chaveNfe = nota.chaveAcesso;
    }
    if (nota?.numeroNF) {
      reqObj.numeroNF = nota.numeroNF;
      reqObj.nota_fiscal = nota.numeroNF;
    }

    reqObj.nota_fiscal_vinculada = {
      ...nota,
      status_omie: omieStatus,
      omie_resultado: omieResultado
    };
    reqObj.mapeamento_nfe = mapeamentoItens;
    reqObj.mapeamento_concluido = true;
    reqObj.parcelas_financeiro = parcelas;
    reqObj.atualizado_em = new Date().toISOString();

    if (reqObj.pedidos_omie && reqObj.pedidos_omie.length > 0) {
      reqObj.pedidos_omie = reqObj.pedidos_omie.map(p => ({
        ...p,
        nota_fiscal_vinculada: reqObj.nota_fiscal_vinculada
      }));
    }

    await db.run(`UPDATE requisicoes SET status_compras = ?, dados_json = ?, atualizado_em = NOW() WHERE id = ?`, [
      reqObj.status_compras,
      JSON.stringify(reqObj),
      reqId
    ]);

    // 4. EFEITO CASCATA: Sincronização Imediata do Estoque Real no Omie (apenas para itens que movimentam estoque)
    const produtosSincronizadosCascata = [];
    const codigosParaSync = new Set();

    for (const item of (nota.itens || [])) {
      const codMapeado = mapeamentoItens?.[item.codigo] || item.codigo;
      const isConsumo = Boolean(isCombustivelReq || item.isUsoConsumo || item.naoMovimentarEstoque || isPedidoConsumoGlobal);

      if (
        codMapeado && 
        codMapeado !== 'ignorar' && 
        !String(codMapeado).startsWith('NOVO-') && 
        !String(codMapeado).startsWith('NOVO:')
      ) {
        if (!isConsumo) {
          const qtdRec = Number(item.quantidadeRecebida !== undefined ? item.quantidadeRecebida : (item.quantidade || 1));
          const vTot = Number(item.valorTotal || (Number(item.quantidade || 1) * Number(item.valorUnitario || 0)));
          const vUnitReal = (qtdRec > 0 && vTot > 0) ? Number((vTot / qtdRec).toFixed(4)) : Number(item.valorUnitario || 0);
          const atualizarCusto = item.tributos?.custo?.atualizarCustoEstoque !== false;

          if (atualizarCusto && vUnitReal > 0) {
            try {
              await db.run(
                `UPDATE produtos_omie SET valor_unitario = ?, atualizado_em = NOW() WHERE codigo = ?`,
                [vUnitReal, codMapeado]
              );
              console.log(`[RECEBIMENTO FISCAL] 💲 Preço/Custo unitário de ${codMapeado} atualizado para R$ ${vUnitReal} no MariaDB.`);
            } catch (eCust) {
              console.warn(`[RECEBIMENTO FISCAL] Aviso ao atualizar custo de ${codMapeado}:`, eCust.message);
            }
          }
          codigosParaSync.add(codMapeado);
        }
      }
    }

    if (codigosParaSync.size > 0) {
      console.log(`[RECEBIMENTO FISCAL] 🌊 Iniciando Efeito Cascata de Estoque para ${codigosParaSync.size} produto(s)...`);
      for (const codProd of codigosParaSync) {
        try {
          const resSync = await omieEstoqueService.consultarSaldoIndividual(
            codProd,
            `Recebimento Fiscal (NF-e ${nota.numeroNF || 'S/N'})`
          );
          if (resSync && resSync.sucesso) {
            produtosSincronizadosCascata.push({
              codigo: codProd,
              descricao: resSync.descricao,
              saldoAnterior: resSync.saldoAnterior,
              novoSaldo: resSync.novoSaldo,
              diferenca: resSync.diferenca,
              locais: resSync.locais
            });
          }
        } catch (errSync) {
          console.warn(`[RECEBIMENTO FISCAL] Aviso ao sincronizar ${codProd} na cascata:`, errSync.message);
        }
      }
      console.log(`[RECEBIMENTO FISCAL] ✅ Efeito Cascata concluído: ${produtosSincronizadosCascata.length} produto(s) alinhados.`);
    }

    // Cria ordem de recebimento físico para o almoxarifado somente se NÃO tiver sido recebido ainda, foi solicitado, NÃO é consumo direto e NÃO é combustível
    if (liberarAlmoxarifado && !temConferenciaFisica && !isConsumoDireto && !isCombustivelReq) {
      try {
        const { getJsonData, saveJsonData } = await import('../services/jsonDbService.js');
        let pendentes = await getJsonData('pedidos_pendentes') || [];
        pendentes = pendentes.filter(p => String(p.requisicaoOrigemId) !== String(reqId) && p.id !== `REC-${reqId}`);
        
        const itensParaReceber = (nota.itens || []).map(item => {
          const loc = item.codigo_local_estoque || item.localEstoque || '01';
          const qtdRec = Number(item.quantidadeRecebida !== undefined ? item.quantidadeRecebida : (item.quantidade || 1));
          const vTotal = Number(item.valorTotal || (Number(item.quantidade || 1) * Number(item.valorUnitario || 0)));
          const vUnitReal = (qtdRec > 0 && vTotal > 0) ? Number((vTotal / qtdRec).toFixed(4)) : Number(item.valorUnitario || 0);
          const isConsumo = Boolean(item.isUsoConsumo || item.naoMovimentarEstoque || isPedidoConsumoGlobal);

          return {
            codigo: mapeamentoItens?.[item.codigo] || item.codigo,
            codigoNfeOriginal: item.codigo,
            descricao: item.descricao || 'Item do Pedido',
            quantidadeEsperada: qtdRec,
            quantidadeRecebida: 0,
            valorUnitario: vUnitReal,
            codigo_local_estoque: loc,
            localEstoque: loc,
            isUsoConsumo: isConsumo,
            ignorarEstoque: Boolean(item.naoMovimentarEstoque || isConsumo)
          };
        }).filter(i => i.codigo !== 'ignorar');

        if (itensParaReceber.length > 0) {
          const localEstoquePadrao = itensParaReceber[0]?.codigo_local_estoque || '01';
          const isPedidoConsumo = Boolean(
            isPedidoConsumoGlobal ||
            itensParaReceber.every(it => it.isUsoConsumo)
          );

          pendentes.push({
            id: `REC-${reqId}`,
            requisicaoOrigemId: reqId,
            fornecedor: nota.emitente?.nome || reqObj.fornecedor || reqObj.solicitante,
            dataEmissao: new Date().toISOString(),
            status: 'Aguardando Recebimento',
            numeroNfe: nota.numeroNF || nota.chaveAcesso?.substring(25, 34) || reqObj.nota_fiscal || '',
            numeroNF: nota.numeroNF || nota.chaveAcesso?.substring(25, 34) || reqObj.nota_fiscal || '',
            chaveNfe: nota.chaveAcesso || reqObj.chaveNfe || '',
            valorTotal: Number(nota.valorTotal || reqObj.valor || 0),
            codigo_local_estoque: localEstoquePadrao,
            localEstoque: localEstoquePadrao,
            solicitante: reqObj.solicitante || '',
            departamento: reqObj.departamento || '',
            isUsoConsumo: isPedidoConsumo,
            categoriaCompra: reqObj.categoriaCompra || nota.categoriaCompra || '',
            itens: itensParaReceber
          });
          await saveJsonData('pedidos_pendentes', pendentes);
        }
      } catch (errPed) {
        console.warn('Erro ao despachar pedido pendente no fiscal:', errPed.message);
      }
    }

    // Dispara eventos via WebSocket em tempo real para todos os clientes
    const io = req.app.get('io');
    if (io) {
      io.emit('nota_fiscal_recebida', { reqId, nota: reqObj.nota_fiscal_vinculada });
      io.emit('pedidos_pendentes_atualizados');
      io.emit('recebimento_fiscal_atualizado');

      if (produtosSincronizadosCascata.length > 0) {
        io.emit('estoque_atualizado', {
          tipo: 'RECEBIMENTO_FISCAL_CASCATA',
          produtos: produtosSincronizadosCascata
        });
      }

      if (liberarAlmoxarifado && !temConferenciaFisica && !isCombustivelReq) {
        io.emit('novo_pedido_recebimento', {
          id: `REC-${reqId}`,
          fornecedor: nota.emitente?.nome || reqObj.fornecedor || reqObj.solicitante,
          mensagem: 'Nova mercadoria despachada para o Almoxarifado!'
        });
      }
    }

    // Relatório estruturado no terminal do back-end
    const divisor = '='.repeat(70);
    const subDivisor = '-'.repeat(70);
    const valorTotalFormatado = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(nota.valorTotal || 0));

    console.log('\n' + divisor);
    console.log('       [RECEBIMENTO FISCAL CONCLUÍDO COM SUCESSO]');
    console.log(subDivisor);
    console.log(`Requisição:      REQ #${reqId} (${reqObj.solicitante || 'Não informado'})`);
    console.log(`Nota Fiscal:     NF-e ${nota.numeroNF || 'S/N'} (Série: ${nota.serie || '1'})`);
    console.log(`Chave de Acesso: ${nota.chaveAcesso || 'Não informada'}`);
    console.log(`Fornecedor:      ${nota.emitente?.nome || reqObj.fornecedor || 'Não identificado'} (CNPJ: ${nota.emitente?.cnpj_cpf || 'S/N'})`);
    console.log(`Valor Total:     ${valorTotalFormatado}`);
    console.log(`Status Omie:     ${omieStatus.toUpperCase()}${omieResultado?.nCodNotaEnt ? ` (ID NotaEnt: ${omieResultado.nCodNotaEnt})` : ''}${omieResultado?.nIdReceb ? ` (ID Receb: ${omieResultado.nIdReceb})` : ''}`);
    console.log(`Almoxarifado:    ${temConferenciaFisica ? 'Já conferido fisicamente pelo Almoxarifado' : (liberarAlmoxarifado ? `Liberado para Doca / Bipagem (ID: REC-${reqId})` : 'Não liberado')}`);
    console.log(`Financeiro:      ${gerarContasPagar !== false ? `${(parcelas || nota.parcelas || []).length} parcela(s) registrada(s)` : 'Sem geração de contas a pagar'}`);
    console.log(subDivisor);
    console.log(`Itens Processados (${(nota.itens || []).length} item(ns)):`);
    (nota.itens || []).forEach((it, idx) => {
      const codAssoc = mapeamentoItens?.[it.codigo] || it.codigo;
      const qtdFinal = it.quantidadeRecebida !== undefined ? it.quantidadeRecebida : (it.quantidade || 0);
      const vUn = Number(it.valorUnitario || 0).toFixed(2);
      const loc = it.codigo_local_estoque || it.localEstoque || '01';
      console.log(`  ${idx + 1}. [${it.codigo} -> ${codAssoc}] ${it.descricao || 'Item'}`);
      console.log(`     Qtd: ${qtdFinal} ${it.unidade || 'UN'} | R$ ${vUn} un | Local: ${loc} | CFOP: ${it.cfop || '1556'}`);
    });
    if (produtosSincronizadosCascata.length > 0) {
      console.log(subDivisor);
      console.log(`Efeito Cascata no Estoque (${produtosSincronizadosCascata.length} produtos atualizados):`);
      produtosSincronizadosCascata.forEach(p => {
        const dif = p.diferenca !== undefined ? (p.diferenca >= 0 ? `+${p.diferenca}` : p.diferenca) : '0';
        console.log(`  - [${p.codigo}] ${p.descricao || ''}: Saldo ${p.saldoAnterior ?? 0} -> ${p.novoSaldo} (${dif})`);
      });
    }
    console.log(subDivisor);
    console.log(`Data/Hora:       ${new Date().toLocaleString('pt-BR')}`);
    console.log(divisor + '\n');

    const mensagemFinal = produtosSincronizadosCascata.length > 0
      ? `Recebimento Fiscal concluído com sucesso! Nota fiscal integrada com a Omie e estoque de ${produtosSincronizadosCascata.length} produto(s) atualizado em cascata.`
      : 'Recebimento Fiscal concluído com sucesso! Nota fiscal integrada e pedido baixado na Omie.';

    res.json({
      erro: false,
      mensagem: mensagemFinal,
      statusOmie: omieStatus,
      requisicao: reqObj,
      produtosSincronizados: produtosSincronizadosCascata
    });
  } catch (err) {
    console.error(`\n[RECEBIMENTO FISCAL ERRO] Falha ao concluir recebimento fiscal da REQ #${req.body?.reqId}:`, err);
    res.status(500).json({ erro: true, mensagem: err.message });
  }
});

/**
 * POST /api/recebimento-fiscal/atualizar-chave
 * Permite salvar/vincular a chave de acesso da NF-e e número da nota
 * diretamente na tela de Recebimento Fiscal enquanto estiver "Aguardando Almoxarifado"
 */
router.post('/atualizar-chave', async (req, res) => {
  try {
    const { reqId, chaveNfe, numeroNF } = req.body;
    if (!reqId) {
      return res.status(400).json({ erro: true, mensagem: 'ID da requisição é obrigatório' });
    }

    const db = await getDb();
    const rowReq = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [reqId]);
    if (!rowReq) {
      return res.status(404).json({ erro: true, mensagem: 'Requisição não encontrada' });
    }

    let dados = {};
    try { dados = JSON.parse(rowReq.dados_json || '{}'); } catch { /* erro ignorado */ }

    const chaveLimpa = String(chaveNfe || '').replace(/\D/g, '');
    let numCalculado = String(numeroNF || '').trim();

    if (chaveLimpa.length === 44 && !numCalculado) {
      numCalculado = String(parseInt(chaveLimpa.substring(25, 34), 10) || chaveLimpa.substring(25, 34));
    }

    if (chaveLimpa) {
      dados.chaveNfe = chaveLimpa;
      if (!dados.nota_fiscal_vinculada) dados.nota_fiscal_vinculada = {};
      dados.nota_fiscal_vinculada.chaveAcesso = chaveLimpa;
    }
    if (numCalculado) {
      dados.nota_fiscal = numCalculado;
      dados.numeroNF = numCalculado;
      if (!dados.nota_fiscal_vinculada) dados.nota_fiscal_vinculada = {};
      dados.nota_fiscal_vinculada.numero = numCalculado;
      dados.nota_fiscal_vinculada.numeroNF = numCalculado;
    }

    if (Array.isArray(dados.pedidos_omie)) {
      dados.pedidos_omie = dados.pedidos_omie.map(p => ({
        ...p,
        nota_fiscal_vinculada: {
          ...(p.nota_fiscal_vinculada || {}),
          ...(chaveLimpa ? { chaveAcesso: chaveLimpa } : {}),
          ...(numCalculado ? { numero: numCalculado, numeroNF: numCalculado } : {})
        }
      }));
    }

    const dadosJson = JSON.stringify(dados);
    if (db.driver === 'mysql') {
      await db.run(`UPDATE requisicoes SET dados_json = ?, atualizado_em = NOW() WHERE id = ?`, [dadosJson, reqId]);
    } else {
      await db.run(`UPDATE requisicoes SET dados_json = ?, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`, [dadosJson, reqId]);
    }

    // Atualiza em pedidos_pendentes (para o Almoxarifado ver na hora)
    try {
      const { getJsonData, saveJsonData } = await import('../services/jsonDbService.js');
      let pedidos = await getJsonData('pedidos_pendentes') || [];
      let alterou = false;
      pedidos = pedidos.map(p => {
        if (String(p.requisicaoOrigemId) === String(reqId) || p.id === `REC-${reqId}`) {
          alterou = true;
          return {
            ...p,
            chaveNfe: chaveLimpa || p.chaveNfe,
            numeroNF: numCalculado || p.numeroNF || p.numeroNfe,
            numeroNfe: numCalculado || p.numeroNfe || p.numeroNF
          };
        }
        return p;
      });
      if (alterou) {
        await saveJsonData('pedidos_pendentes', pedidos);
      }
    } catch(errPed) {
      console.warn('Erro ao sincronizar pedidos_pendentes:', errPed.message);
    }

    const io = req.app.get('io');
    if (io) {
      io.emit('pedidos_pendentes_atualizados');
      io.emit('recebimento_fiscal_atualizado');
      io.emit('requisicao_atualizada', { id: reqId });
    }

    res.json({
      erro: false,
      mensagem: 'Chave da NF-e vinculada com sucesso!',
      chaveNfe: chaveLimpa,
      numeroNF: numCalculado
    });
  } catch (err) {
    console.error('Erro ao atualizar chave da NF-e:', err);
    res.status(500).json({ erro: true, mensagem: err.message });
  }
});

export default router;
