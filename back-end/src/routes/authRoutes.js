import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import getDb from '../config/database.js';
import { authMiddleware } from '../middlewares/authMiddleware.js';
import diretoriaService from '../services/diretoriaService.js';
import jsonDbService from '../services/jsonDbService.js';

const router = express.Router();

if (!process.env.JWT_SECRET) {
  console.warn('⚠️ [AVISO DE SEGURANÇA] JWT_SECRET não configurado no .env! Utilizando fallback de desenvolvimento.');
}
const JWT_SECRET = process.env.JWT_SECRET || 'almoxarifado_yama_secret_dev';

// Rate Limiter em memória para proteção contra ataques de força bruta no Login
const loginTentativas = new Map(); // IP -> { tentativas: number, primeiroErro: number }
const MAX_TENTATIVAS_FALHAS = 5;
const JANELA_BLOQUEIO_MS = 15 * 60 * 1000; // 15 minutos

// Limpeza automática periódica de registros expirados a cada 10 minutos
setInterval(() => {
  const agora = Date.now();
  for (const [ip, dado] of loginTentativas.entries()) {
    if (agora - dado.primeiroErro > JANELA_BLOQUEIO_MS) {
      loginTentativas.delete(ip);
    }
  }
}, 10 * 60 * 1000);

// Helper para registrar falha
const registrarFalhaLogin = (clientIp) => {
  const agora = Date.now();
  const registro = loginTentativas.get(clientIp) || { tentativas: 0, primeiroErro: agora };
  registro.tentativas += 1;
  loginTentativas.set(clientIp, registro);
};

// Login route com proteção contra força bruta
router.post('/login', async (req, res) => {
  const clientIp = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1').split(',')[0].trim();
  const agora = Date.now();
  const registroIp = loginTentativas.get(clientIp);

  // Verifica se o IP está temporariamente bloqueado por excesso de tentativas incorretas
  if (registroIp && registroIp.tentativas >= MAX_TENTATIVAS_FALHAS) {
    if (agora - registroIp.primeiroErro < JANELA_BLOQUEIO_MS) {
      const minutosRestantes = Math.ceil((JANELA_BLOQUEIO_MS - (agora - registroIp.primeiroErro)) / 60000);
      return res.status(429).json({
        message: `Muitas tentativas incorretas consecutivas. Por segurança, tente novamente em ${minutosRestantes} minuto(s).`
      });
    } else {
      loginTentativas.delete(clientIp);
    }
  }

  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ message: 'Usuário e senha são obrigatórios.' });
    }

    const db = await getDb();
    
    // Check if user exists (case-insensitive para tolerar maiúsculas/minúsculas e tolerar @ opcional)
    const cleanUsername = username.trim().replace(/^@/, '').toLowerCase();
    const user = await db.get(`SELECT * FROM usuarios WHERE LOWER(username) = ?`, [cleanUsername]);
    
    if (!user) {
      registrarFalhaLogin(clientIp);
      return res.status(401).json({ message: 'Usuário ou senha incorretos.' });
    }

    // Compare password
    const isMatch = await bcrypt.compare(password, user.senha_hash);
    if (!isMatch) {
      registrarFalhaLogin(clientIp);
      return res.status(401).json({ message: 'Usuário ou senha incorretos.' });
    }

    // Sucesso: remove o histórico de erros do IP
    loginTentativas.delete(clientIp);

    // Bloqueio de Aprovador Delegado Inativo
    const rowAprov = await db.get("SELECT dados FROM json_collections WHERE colecao = 'aprovadores_diretoria'");
    if (rowAprov && rowAprov.dados) {
      try {
        const listaAprov = JSON.parse(rowAprov.dados);
        if (Array.isArray(listaAprov)) {
          const ap = listaAprov.find(a => (a.username || '').toLowerCase().trim() === cleanUsername);
          if (ap && ap.ativo === false) {
            return res.status(403).json({
              message: 'Seu acesso de aprovador delegado está desativado pela Diretoria. Contate a administração.'
            });
          }
        }
      } catch { /* erro ignorado */ }
    }

    // Generate JWT token
    const token = jwt.sign(
      {
        id: user.id,
        nome: user.nome,
        username: user.username,
        role: user.role,
        setor: user.setor,
        codigo_omie: user.codigo_omie
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({
      message: 'Login bem-sucedido',
      token,
      user: {
        id: user.id,
        nome: user.nome,
        username: user.username,
        role: user.role,
        setor: user.setor,
        codigo_omie: user.codigo_omie
      }
    });

  } catch (error) {
    console.error('Erro no login:', error);
    res.status(500).json({ message: 'Erro interno no servidor.', error: error.message });
  }
});

// GET /api/auth/verificar - Validação de token ativo e retorno seguro de perfil
router.get('/verificar', authMiddleware, async (req, res) => {
  res.json({
    valido: true,
    user: req.user
  });
});

// Setup admin if not exists
router.all('/setup-admin', async (req, res) => {
  try {
    const db = await getDb();
    const count = await db.get('SELECT COUNT(*) as total FROM usuarios');
    const total = count.total || count['COUNT(*)'];

    if (total > 0) {
      return res.status(400).json({ message: 'O banco já possui usuários cadastrados. Setup bloqueado.' });
    }

    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash('admin123', salt);
    const id = Date.now().toString();

    if (db.driver === 'mysql') {
      await db.run(
        `INSERT INTO usuarios (id, nome, username, senha_hash, role, setor, codigo_omie) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, 'Administrador Geral', 'admin', hash, 'admin', 'Diretoria', null]
      );
    } else {
      await db.run(
        `INSERT INTO usuarios (id, nome, username, senha_hash, role, setor, codigo_omie) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, 'Administrador Geral', 'admin', hash, 'admin', 'Diretoria', null]
      );
    }

    res.status(201).json({ message: 'Usuário admin criado com sucesso. (username: admin, senha: admin123)' });
  } catch (error) {
    console.error('Erro no setup:', error);
    res.status(500).json({ message: 'Erro ao criar admin.', error: error.message });
  }
});


// POST /api/auth/gerar-link-redefinicao - Gera link seguro, temporário (24h) e de uso único
router.post('/gerar-link-redefinicao', async (req, res) => {
  try {
    const { userId, username } = req.body;
    if (!userId && !username) {
      return res.status(400).json({ message: 'Identificador do usuário é obrigatório.' });
    }

    const db = await getDb();
    let user = null;
    if (userId) {
      user = await db.get('SELECT id, nome, username, role FROM usuarios WHERE id = ?', [userId]);
    }
    if (!user && username) {
      user = await db.get('SELECT id, nome, username, role FROM usuarios WHERE LOWER(username) = ?', [String(username).toLowerCase().trim()]);
    }

    if (!user) {
      return res.status(404).json({ message: 'Usuário não encontrado.' });
    }

    // Identificador exclusivo do token (garante uso único e invalidação do link anterior)
    const tokenId = `rst_${Date.now()}_${Math.random().toString(36).substring(2, 10)}`;

    const tokenReset = jwt.sign(
      {
        userId: user.id,
        username: user.username,
        nome: user.nome,
        tokenId,
        tipo: 'redefinicao_senha'
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    // Registra este tokenId como o único ativo e autorizado para o usuário
    let tokensAtivos = (await jsonDbService.getJsonData('tokens_redefinicao_ativos')) || {};
    tokensAtivos[user.id] = {
      tokenId,
      criadoEm: new Date().toISOString()
    };
    await jsonDbService.saveJsonData('tokens_redefinicao_ativos', tokensAtivos);

    res.json({
      sucesso: true,
      token: tokenReset,
      nome: user.nome,
      username: user.username,
      link: `/redefinir-senha?token=${tokenReset}`,
      expiraEm: '24 horas'
    });
  } catch (error) {
    console.error('Erro ao gerar link de senha:', error);
    res.status(500).json({ message: 'Erro ao gerar link de redefinição.', error: error.message });
  }
});

// GET /api/auth/validar-token-redefinicao - Valida se o link temporário ainda é válido e não foi queimado
router.get('/validar-token-redefinicao', async (req, res) => {
  try {
    const { token } = req.query;
    if (!token) {
      return res.status(400).json({ valido: false, message: 'Token de redefinição não fornecido.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch {
      return res.status(400).json({
        valido: false,
        message: 'Este link expirou ou é inválido. Solicite um novo link ao Administrador ou à Diretoria.'
      });
    }

    if (decoded.tipo !== 'redefinicao_senha' || !decoded.tokenId) {
      return res.status(400).json({ valido: false, message: 'Token inválido para esta operação.' });
    }

    // Trava de uso único e substituição: valida se este tokenId ainda é o ativo para o usuário
    const tokensAtivos = (await jsonDbService.getJsonData('tokens_redefinicao_ativos')) || {};
    const tokenRegistro = tokensAtivos[decoded.userId];

    if (!tokenRegistro || tokenRegistro.tokenId !== decoded.tokenId) {
      return res.status(400).json({
        valido: false,
        message: 'Este link já foi utilizado ou foi substituído por um novo. Solicite um novo link ao Administrador ou à Diretoria.'
      });
    }

    const db = await getDb();
    const user = await db.get('SELECT id, nome, username FROM usuarios WHERE id = ? OR LOWER(username) = ?', [decoded.userId, String(decoded.username).toLowerCase().trim()]);
    if (!user) {
      return res.status(404).json({ valido: false, message: 'Usuário não encontrado ou já excluído.' });
    }

    res.json({
      valido: true,
      nome: user.nome,
      username: user.username
    });
  } catch (error) {
    res.status(500).json({ valido: false, message: 'Erro ao validar link.', error: error.message });
  }
});

// POST /api/auth/redefinir-senha-link - Salva a nova senha e queima imediatamente o token para impedir reutilização
router.post('/redefinir-senha-link', async (req, res) => {
  try {
    const { token, novaSenha } = req.body;
    if (!token || !novaSenha) {
      return res.status(400).json({ message: 'Token e nova senha são obrigatórios.' });
    }

    if (String(novaSenha).trim().length < 3) {
      return res.status(400).json({ message: 'A senha deve conter no mínimo 3 caracteres.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch {
      return res.status(400).json({ message: 'Este link expirou ou é inválido. Solicite um novo link.' });
    }

    if (decoded.tipo !== 'redefinicao_senha' || !decoded.tokenId) {
      return res.status(400).json({ message: 'Token inválido para esta operação.' });
    }

    // Trava de uso único: valida se este token ainda está ativo antes de alterar a senha
    let tokensAtivos = (await jsonDbService.getJsonData('tokens_redefinicao_ativos')) || {};
    const tokenRegistro = tokensAtivos[decoded.userId];

    if (!tokenRegistro || tokenRegistro.tokenId !== decoded.tokenId) {
      return res.status(400).json({
        message: 'Este link já foi utilizado e não é mais válido. Se precisar trocar a senha novamente, solicite um novo link ao Administrador ou à Diretoria.'
      });
    }

    const db = await getDb();
    const user = await db.get('SELECT id, nome, username FROM usuarios WHERE id = ? OR LOWER(username) = ?', [decoded.userId, String(decoded.username).toLowerCase().trim()]);
    if (!user) {
      return res.status(404).json({ message: 'Usuário não encontrado.' });
    }

    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(String(novaSenha).trim(), salt);

    await db.run('UPDATE usuarios SET senha_hash = ? WHERE id = ?', [hash, user.id]);

    // Sincroniza a senha de aprovação se o usuário for aprovador delegado da diretoria
    try {
      await diretoriaService.sincronizarSenhaAprovador(user.username, novaSenha);
    } catch { /* erro ignorado */ }

    // QUEIMA IMEDIATA DO TOKEN: Remove dos tokens ativos para que JAMAIS possa ser reutilizado
    delete tokensAtivos[user.id];
    delete tokensAtivos[decoded.userId];
    await jsonDbService.saveJsonData('tokens_redefinicao_ativos', tokensAtivos);
    console.log(`[AUTH] 🔒 Link de redefinição do usuário ${user.username} queimado com sucesso após uso único.`);

    res.json({
      sucesso: true,
      message: 'Senha definida com sucesso! Agora você já pode fazer login no sistema.'
    });
  } catch (error) {
    console.error('Erro ao redefinir senha por link:', error);
    res.status(500).json({ message: 'Erro ao redefinir senha.', error: error.message });
  }
});

export default router;
