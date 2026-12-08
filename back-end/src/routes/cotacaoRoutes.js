import express from 'express';
import { getJsonData, saveJsonData } from '../services/jsonDbService.js';
import getDb from '../config/database.js';
import { aplicarCotacaoExternaNaRequisicao } from '../utils/cotacaoPortalHelper.js';

const router = express.Router();

// Gera um link/token único para um fornecedor fazer a cotação
router.post('/cotacao-link', async (req, res) => {
  try {
    const { requisicaoId, fornecedorId } = req.body;
    if (!requisicaoId || !fornecedorId) return res.status(400).json({ message: 'requisicaoId e fornecedorId são obrigatórios' });

    const token = Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
    
    let tokens = await getJsonData('cotacao_tokens') || [];

    const novoToken = {
      token,
      requisicaoId,
      fornecedorId,
      status: 'ativo',
      dataCriacao: new Date().toISOString()
    };

    tokens.push(novoToken);
    await saveJsonData('cotacao_tokens', tokens);

    res.json({ token, link: `/cotacao/${token}` });
  } catch (error) {
    res.status(500).json({ message: 'Erro ao gerar link de cotação', error: error.message });
  }
});

// Fornecedor acessa os dados da requisição via token
router.get('/cotacao-externa/:token', async (req, res) => {
  try {
    const { token } = req.params;
    const tokens = await getJsonData('cotacao_tokens') || [];

    const tokenObj = tokens.find(t => t.token === token);
    if (!tokenObj) return res.status(404).json({ message: 'Link inválido ou não encontrado.' });
    if (tokenObj.status === 'expirado_desmembramento') {
      return res.status(403).json({
        message: 'Esta cotação já foi enviada para aprovação ou desmembrada para uma nova requisição. Solicite um novo link atualizado ao setor de Compras.'
      });
    }
    if (tokenObj.status !== 'ativo') return res.status(403).json({ message: 'Este link já foi utilizado ou expirou.' });

    const db = await getDb();
    let requisicao = null;
    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [tokenObj.requisicaoId]);
    if (row) {
      let dados = {};
      try { dados = JSON.parse(row.dados_json || '{}'); } catch { /* erro ignorado */ }
      requisicao = { id: row.id, ...dados };
    } else {
      const requisicoes = await getJsonData('requisicoes') || [];
      requisicao = requisicoes.find(r => r.id === tokenObj.requisicaoId);
    }
    if (!requisicao) return res.status(404).json({ message: 'Requisição não encontrada.' });
    if (
      ['AGUARDANDO_AUTORIZACAO', 'AUTORIZADO', 'AGUARDANDO_DESTRAVAMENTO'].includes(String(requisicao.status_aprovacao_diretoria || '').toUpperCase()) ||
      ['pedido_gerado', 'concluido', 'entregue', 'finalizado', 'cancelado'].includes(String(requisicao.status_compras || '').toLowerCase())
    ) {
      return res.status(403).json({
        message: 'Esta cotação já foi enviada para aprovação ou encerrada. Caso haja itens pendentes em nova cotação, solicite um novo link atualizado ao setor de Compras.'
      });
    }

    // Busca fornecedor na omie_collections
    let fornecedor = { razao_social: 'Fornecedor' };
    try {
      const db = await getDb();
      const rows = await db.all(`SELECT * FROM fornecedores_omie`);
      const f = rows.find(f => f.codigo == tokenObj.fornecedorId);
      if (f) {
        fornecedor = { ...f, codigo_cliente_omie: f.codigo };
      }
    } catch (e) { console.error('Erro ao buscar fornecedor para cotação', e); }

    const dadosPublicos = {
      requisicaoId: requisicao.id,
      fornecedorNome: fornecedor.razao_social || fornecedor.nome_fantasia,
      fornecedorId: tokenObj.fornecedorId,
      itens: (requisicao.itens || [])
        .filter(i => !i?.oculto && !i?.oculto_orcamento)
        .map(i => ({
          codigo: i.codigo,
          descricao: i.descricao,
          quantidade: i.quantidade,
          unidade: i.unidade || i.unidadeMedida || 'UN'
        }))
    };

    res.json(dadosPublicos);
  } catch (error) {
    res.status(500).json({ message: 'Erro ao carregar dados da cotação', error: error.message });
  }
});

// Fornecedor envia os preços e finaliza a cotação
router.post('/cotacao-externa/:token', async (req, res) => {
  try {
    const { token } = req.params;
    const {
      cotacoes,
      tipoDescontoGeral = 'percentual',
      descontoGeral = 0,
      valorDescontoGeral = 0,
      valorFrete = 0,
      tipoFrete = '',
      condicaoPagamento = ''
    } = req.body; 

    let tokens = await getJsonData('cotacao_tokens') || [];

    const tokenIndex = tokens.findIndex(t => t.token === token);
    if (tokenIndex === -1) return res.status(404).json({ message: 'Link inválido.' });
    if (tokens[tokenIndex].status === 'expirado_desmembramento') {
      return res.status(403).json({
        message: 'Esta cotação já foi enviada para aprovação ou desmembrada para uma nova requisição. Solicite um novo link atualizado ao setor de Compras.'
      });
    }
    if (tokens[tokenIndex].status !== 'ativo') return res.status(403).json({ message: 'Este link já foi utilizado.' });

    const reqId = tokens[tokenIndex].requisicaoId;
    const fornId = tokens[tokenIndex].fornecedorId;

    const db = await getDb();

    // 1. Busca a requisição no MariaDB ou jsonDbService
    let requisicao = null;
    let isDbRow = false;
    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [reqId]);
    if (row) {
      isDbRow = true;
      let dados = {};
      try { dados = JSON.parse(row.dados_json || '{}'); } catch { /* erro ignorado */ }
      requisicao = { id: row.id, ...dados };
    } else {
      let requisicoes = await getJsonData('requisicoes') || [];
      const reqIndex = requisicoes.findIndex(r => r.id === reqId);
      if (reqIndex !== -1) requisicao = requisicoes[reqIndex];
    }

    if (requisicao) {
      if (
        ['AGUARDANDO_AUTORIZACAO', 'AUTORIZADO', 'AGUARDANDO_DESTRAVAMENTO'].includes(String(requisicao.status_aprovacao_diretoria || '').toUpperCase()) ||
        ['pedido_gerado', 'concluido', 'entregue', 'finalizado', 'cancelado'].includes(String(requisicao.status_compras || '').toLowerCase())
      ) {
        return res.status(403).json({
          message: 'Esta cotação já foi enviada para aprovação ou desmembrada para uma nova requisição. Solicite um novo link atualizado ao setor de Compras.'
        });
      }

      aplicarCotacaoExternaNaRequisicao({
        requisicao,
        fornId,
        cotacoes,
        tipoDescontoGeral,
        descontoGeral,
        valorDescontoGeral,
        valorFrete,
        tipoFrete,
        condicaoPagamento
      });

      if (isDbRow) {
        const dadosJson = JSON.stringify(requisicao);
        await db.run(`UPDATE requisicoes SET dados_json = ? WHERE id = ?`, [dadosJson, reqId]);
      } else {
        let requisicoes = await getJsonData('requisicoes') || [];
        const reqIndex = requisicoes.findIndex(r => r.id === reqId);
        if (reqIndex !== -1) {
          requisicoes[reqIndex] = requisicao;
          await saveJsonData('requisicoes', requisicoes);
        }
      }
    }

    // "Queima" o token
    tokens[tokenIndex].status = 'usado';
    tokens[tokenIndex].dataUso = new Date().toISOString();
    await saveJsonData('cotacao_tokens', tokens);

    res.json({ message: 'Cotação enviada com sucesso!' });
  } catch (error) {
    res.status(500).json({ message: 'Erro ao salvar cotação', error: error.message });
  }
});

export default router;
