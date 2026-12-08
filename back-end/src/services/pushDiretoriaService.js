import * as webpush from 'web-push';
import getDb from '../config/database.js';

/**
 * Serviço de Web Push (VAPID) exclusivo da Diretoria.
 * - Chaves VAPID: lidas do .env (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY) ou geradas uma única vez
 *   e persistidas no MariaDB (json_collections -> vapid_keys_diretoria), para não invalidar inscrições no restart.
 * - Inscrições: json_collections -> push_subscriptions_diretoria.
 */
const COLECAO_CHAVES = 'vapid_keys_diretoria';
const COLECAO_INSCRICOES = 'push_subscriptions_diretoria';

let _configuracaoPromise = null;

async function lerColecao(db, colecao, padrao) {
  try {
    const row = await db.get('SELECT dados FROM json_collections WHERE colecao = ?', [colecao]);
    if (row && row.dados) return JSON.parse(row.dados);
  } catch (e) {
    console.warn(`[PUSH] Aviso ao ler ${colecao}:`, e.message);
  }
  return padrao;
}

async function salvarColecao(db, colecao, valor) {
  await db.run(
    `INSERT INTO json_collections (colecao, dados, atualizado_em)
     VALUES (?, ?, NOW())
     ON DUPLICATE KEY UPDATE dados = VALUES(dados), atualizado_em = NOW()`,
    [colecao, JSON.stringify(valor)]
  );
}

async function configurar() {
  const db = await getDb();
  let publicKey = process.env.VAPID_PUBLIC_KEY;
  let privateKey = process.env.VAPID_PRIVATE_KEY;

  if (!publicKey || !privateKey) {
    const salvas = await lerColecao(db, COLECAO_CHAVES, null);
    if (salvas?.publicKey && salvas?.privateKey) {
      publicKey = salvas.publicKey;
      privateKey = salvas.privateKey;
    } else {
      const geradas = webpush.generateVAPIDKeys();
      publicKey = geradas.publicKey;
      privateKey = geradas.privateKey;
      await salvarColecao(db, COLECAO_CHAVES, { publicKey, privateKey, criadoEm: new Date().toISOString() });
      console.log('[PUSH] Novo par de chaves VAPID gerado e persistido no banco.');
    }
  }

  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:diretoria@yamaservice.local', publicKey, privateKey);
  return { publicKey };
}

function garantirConfiguracao() {
  if (!_configuracaoPromise) {
    _configuracaoPromise = configurar().catch((err) => {
      _configuracaoPromise = null;
      throw err;
    });
  }
  return _configuracaoPromise;
}

const pushDiretoriaService = {
  async obterChavePublica() {
    const { publicKey } = await garantirConfiguracao();
    return publicKey;
  },

  async inscrever(subscription, usuario = '') {
    if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
      throw new Error('Inscrição de notificação inválida.');
    }
    const db = await getDb();
    const lista = await lerColecao(db, COLECAO_INSCRICOES, []);
    const restantes = (Array.isArray(lista) ? lista : []).filter((s) => s.endpoint !== subscription.endpoint);
    restantes.push({
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
      usuario: String(usuario || ''),
      criadoEm: new Date().toISOString()
    });
    await salvarColecao(db, COLECAO_INSCRICOES, restantes);
    return { sucesso: true, total: restantes.length };
  },

  async cancelar(endpoint) {
    if (!endpoint) return { sucesso: true };
    const db = await getDb();
    const lista = await lerColecao(db, COLECAO_INSCRICOES, []);
    const restantes = (Array.isArray(lista) ? lista : []).filter((s) => s.endpoint !== endpoint);
    await salvarColecao(db, COLECAO_INSCRICOES, restantes);
    return { sucesso: true, total: restantes.length };
  },

  /**
   * Envia o Web Push para todas as inscrições da Diretoria; remove silenciosamente as expiradas (404/410).
   */
  async enviarParaTodos({ title, body, tag, url = '/' }) {
    await garantirConfiguracao();
    const db = await getDb();
    const lista = await lerColecao(db, COLECAO_INSCRICOES, []);
    if (!Array.isArray(lista) || lista.length === 0) return { enviados: 0 };

    const payload = JSON.stringify({ title, body, tag, url });
    const expirados = new Set();
    let enviados = 0;

    await Promise.all(lista.map(async (sub) => {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload);
        enviados += 1;
      } catch (err) {
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          expirados.add(sub.endpoint);
        } else {
          console.warn('[PUSH] Falha ao enviar notificação:', err?.statusCode || err?.message);
        }
      }
    }));

    if (expirados.size > 0) {
      const atuais = await lerColecao(db, COLECAO_INSCRICOES, []);
      await salvarColecao(db, COLECAO_INSCRICOES, (atuais || []).filter((s) => !expirados.has(s.endpoint)));
    }
    return { enviados };
  }
};

export default pushDiretoriaService;
