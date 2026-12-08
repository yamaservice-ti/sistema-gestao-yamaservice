import express from 'express';
import jwt from 'jsonwebtoken';
import diretoriaService from '../services/diretoriaService.js';
import pushDiretoriaService from '../services/pushDiretoriaService.js';

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'almoxarifado_yama_secret_dev';

/**
 * Extrai dados do usuário chamador com compatibilidade ampla (JWT ou headers customizados ou query)
 */
const extrairUsuarioSolicitante = (req) => {
  // 1. Decodifica token Bearer se presente
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const token = authHeader.split(' ')[1];
      const decoded = jwt.verify(token, JWT_SECRET);
      if (decoded) {
        return {
          username: decoded.username || '',
          nome: decoded.nome || '',
          role: decoded.role || ''
        };
      }
    } catch { /* erro ignorado */ }
  }

  // 2. req.user
  if (req.user) {
    return {
      username: req.user.username || '',
      nome: req.user.nome || '',
      role: req.user.role || ''
    };
  }

  // 3. Headers customizados ou query params
  const userHeader = req.headers['x-usuario-logado'] || req.headers['x-usuario-username'] || req.headers['x-user'] || req.query.usuario || req.query.username;
  const roleHeader = req.headers['x-usuario-role'] || req.query.role;
  const nomeHeader = req.headers['x-usuario-nome'] || req.query.nome;

  return {
    username: userHeader ? String(userHeader).trim() : '',
    nome: nomeHeader ? String(nomeHeader).trim() : '',
    role: roleHeader ? String(roleHeader).trim() : ''
  };
};

/**
 * GET /api/diretoria/pendencias
 * Retorna as cotações e O.S. que aguardam deliberação da Diretoria
 * (Filtro por alçada e saldo se for Aprovador Delegado; visão geral se for Master)
 */
router.get('/pendencias', async (req, res) => {
  try {
    const usuario = extrairUsuarioSolicitante(req);
    const pendencias = await diretoriaService.listarPendencias(usuario);
    res.json(pendencias);
  } catch (error) {
    console.error('Erro ao listar pendências da diretoria:', error);
    res.status(500).json({ erro: error.message || 'Erro ao carregar pendências da diretoria.' });
  }
});

/**
 * GET /api/diretoria/historico
 * Retorna o histórico de deliberações
 * - Administrador: Relatório Geral de todos os aprovadores (com filtro individual opcional)
 * - Delegado: Estritamente o seu próprio relatório individual
 */
router.get('/historico', async (req, res) => {
  try {
    const usuario = extrairUsuarioSolicitante(req);
    const filtroAprovador = req.query.aprovador || req.query.filtroAprovador;
    const historico = await diretoriaService.listarHistorico(usuario, filtroAprovador);
    res.json(historico);
  } catch (error) {
    console.error('Erro ao listar histórico da diretoria:', error);
    res.status(500).json({ erro: error.message || 'Erro ao carregar histórico da diretoria.' });
  }
});

/**
 * GET /api/diretoria/aprovadores
 * Retorna a lista de aprovadores delegados com métricas de consumo do mês
 */
router.get('/aprovadores', async (req, res) => {
  try {
    const usuario = extrairUsuarioSolicitante(req);
    const resultado = await diretoriaService.listarAprovadores(usuario);
    res.json(resultado);
  } catch (error) {
    console.error('Erro ao listar aprovadores da diretoria:', error);
    res.status(500).json({ erro: error.message || 'Falha ao carregar aprovadores da diretoria.' });
  }
});

/**
 * POST /api/diretoria/aprovadores
 * Cadastra ou edita um aprovador delegado (exclusivo para Diretor Administrador)
 */
router.post('/aprovadores', async (req, res) => {
  try {
    const usuario = extrairUsuarioSolicitante(req);
    const resultado = await diretoriaService.salvarAprovadorDelegado(req.body, usuario);
    res.json(resultado);
  } catch (error) {
    console.error('Erro ao salvar aprovador da diretoria:', error);
    res.status(400).json({ erro: error.message || 'Falha ao salvar aprovador delegado.' });
  }
});

/**
 * DELETE /api/diretoria/aprovadores/:id
 * Remove ou desativa um aprovador delegado
 */
router.delete('/aprovadores/:id', async (req, res) => {
  try {
    const usuario = extrairUsuarioSolicitante(req);
    const resultado = await diretoriaService.excluirAprovadorDelegado(req.params.id, usuario);
    res.json(resultado);
  } catch (error) {
    console.error(`Erro ao excluir aprovador #${req.params.id}:`, error);
    res.status(400).json({ erro: error.message || 'Falha ao excluir aprovador delegado.' });
  }
});

/**
 * POST /api/diretoria/aprovadores/verificar-senha
 * Valida a senha/PIN de aprovação
 */
router.post('/aprovadores/verificar-senha', async (req, res) => {
  try {
    const { username, id, senhaAprovacao } = req.body;
    const resultado = await diretoriaService.verificarSenhaAprovador({ username, id, senhaAprovacao });
    res.json(resultado);
  } catch (error) {
    res.status(400).json({ erro: error.message || 'Senha de aprovação incorreta.' });
  }
});

/**
 * POST /api/diretoria/compras/:id/enviar
 * Comprador envia a cotação de compras para análise e autorização da Diretoria
 */
router.post('/compras/:id/enviar', async (req, res) => {
  try {
    const resultado = await diretoriaService.enviarCotacaoParaDiretoria(req.params.id, req.body, req.app.get('io'));
    res.json(resultado);
  } catch (error) {
    console.error(`Erro ao enviar Req #${req.params.id} à diretoria:`, error);
    res.status(400).json({ erro: error.message || 'Falha ao enviar cotação para a diretoria.' });
  }
});

/**
 * GET /api/diretoria/assinatura
 * Retorna a assinatura oficial cadastrada da Diretoria
 */
router.get('/assinatura', async (req, res) => {
  try {
    const dados = await diretoriaService.obterAssinaturaDiretoria();
    res.json(dados);
  } catch (error) {
    console.error('Erro ao obter assinatura da diretoria:', error);
    res.status(500).json({ erro: error.message || 'Falha ao obter assinatura da diretoria.' });
  }
});

/**
 * POST /api/diretoria/assinatura
 * Cadastra ou atualiza a assinatura digital oficial da Diretoria
 */
router.post('/assinatura', async (req, res) => {
  try {
    const resultado = await diretoriaService.salvarAssinaturaDiretoria(req.body);
    res.json(resultado);
  } catch (error) {
    console.error('Erro ao salvar assinatura da diretoria:', error);
    res.status(400).json({ erro: error.message || 'Falha ao salvar assinatura da diretoria.' });
  }
});

/**
 * GET /api/diretoria/contatos-whatsapp
 * Lista os contatos de WhatsApp da Diretoria/Aprovadores para envio de notificações de cotação
 */
router.get('/contatos-whatsapp', async (req, res) => {
  try {
    const contatos = await diretoriaService.listarContatosWhatsapp();
    res.json(contatos);
  } catch (error) {
    console.error('Erro ao listar contatos de WhatsApp da diretoria:', error);
    res.status(500).json({ erro: error.message || 'Falha ao listar contatos de WhatsApp.' });
  }
});

/**
 * POST /api/diretoria/contatos-whatsapp
 * Cadastra ou atualiza um contato de WhatsApp da Diretoria/Aprovador
 */
router.post('/contatos-whatsapp', async (req, res) => {
  try {
    const resultado = await diretoriaService.salvarContatoWhatsapp(req.body);
    res.json(resultado);
  } catch (error) {
    console.error('Erro ao salvar contato de WhatsApp da diretoria:', error);
    res.status(400).json({ erro: error.message || 'Falha ao salvar contato de WhatsApp.' });
  }
});

/**
 * DELETE /api/diretoria/contatos-whatsapp/:id
 * Remove um contato de WhatsApp da Diretoria/Aprovador
 */
router.delete('/contatos-whatsapp/:id', async (req, res) => {
  try {
    const resultado = await diretoriaService.excluirContatoWhatsapp(req.params.id);
    res.json(resultado);
  } catch (error) {
    console.error('Erro ao excluir contato de WhatsApp da diretoria:', error);
    res.status(400).json({ erro: error.message || 'Falha ao excluir contato de WhatsApp.' });
  }
});

/**
 * POST /api/diretoria/compras/:id/autorizar
 * Diretoria aprova ou rejeita a cotação de compras
 */
router.post('/compras/:id/autorizar', async (req, res) => {
  try {
    const usuario = extrairUsuarioSolicitante(req);
    const { acao, motivo, diretorNome, assinatura, senhaAprovacao, usuarioLogado } = req.body;
    const usuarioFinal = usuarioLogado || usuario;
    const resultado = await diretoriaService.deliberarCotacao(req.params.id, {
      io: req.app.get('io'),
      acao,
      motivo,
      diretorNome,
      assinatura,
      senhaAprovacao,
      usuarioLogado: usuarioFinal
    });
    res.json(resultado);
  } catch (error) {
    console.error(`Erro ao deliberar Req #${req.params.id}:`, error);
    res.status(400).json({ erro: error.message || 'Falha ao processar deliberação da diretoria.' });
  }
});

/**
 * POST /api/diretoria/os/:codigo/autorizar
 * Diretoria aprova ou rejeita O.S. com alçada > 5k
 */
router.post('/os/:codigo/autorizar', async (req, res) => {
  try {
    const usuario = extrairUsuarioSolicitante(req);
    const { acao, motivo, diretorNome, senhaAprovacao, usuarioLogado } = req.body;
    const usuarioFinal = usuarioLogado || usuario;
    const resultado = await diretoriaService.deliberarOS(req.params.codigo, {
      acao,
      motivo,
      diretorNome,
      senhaAprovacao,
      usuarioLogado: usuarioFinal
    });
    res.json(resultado);
  } catch (error) {
    console.error(`Erro ao deliberar O.S. #${req.params.codigo}:`, error);
    res.status(400).json({ erro: error.message || 'Falha ao processar deliberação da O.S.' });
  }
});

/**
 * POST /api/diretoria/compras/:id/deliberar-destravamento
 * Diretoria autoriza ou nega a alteração solicitada pelo Compras em cotação já homologada
 */
router.post('/compras/:id/deliberar-destravamento', async (req, res) => {
  try {
    const usuario = extrairUsuarioSolicitante(req);
    const { decisao, diretor, observacao, usuarioLogado } = req.body || {};
    const resultado = await diretoriaService.deliberarDestravamento(
      req.params.id,
      { decisao, diretor, observacao, usuarioLogado: usuarioLogado || usuario },
      req.app.get('io')
    );
    res.json(resultado);
  } catch (error) {
    console.error(`Erro ao deliberar destravamento da Req #${req.params.id}:`, error);
    res.status(400).json({ erro: error.message || 'Falha ao processar a solicitação de alteração.' });
  }
});

/**
 * Web Push (celular) da Diretoria
 */
router.get('/push/vapid-public-key', async (req, res) => {
  try {
    res.json({ publicKey: await pushDiretoriaService.obterChavePublica() });
  } catch (error) {
    console.error('Erro ao obter chave VAPID:', error);
    res.status(500).json({ erro: error.message || 'Falha ao obter chave pública de notificações.' });
  }
});

router.post('/push/subscribe', async (req, res) => {
  try {
    const usuario = extrairUsuarioSolicitante(req);
    const resultado = await pushDiretoriaService.inscrever(req.body?.subscription, req.body?.usuario || usuario.username || usuario.nome);
    res.json(resultado);
  } catch (error) {
    res.status(400).json({ erro: error.message || 'Falha ao registrar notificações neste aparelho.' });
  }
});

router.post('/push/unsubscribe', async (req, res) => {
  try {
    res.json(await pushDiretoriaService.cancelar(req.body?.endpoint));
  } catch (error) {
    res.status(400).json({ erro: error.message || 'Falha ao desativar notificações neste aparelho.' });
  }
});

export default router;
