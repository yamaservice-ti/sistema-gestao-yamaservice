import React, { useState, useEffect, useRef } from 'react';
import { Bell, Check, X, RotateCcw, Smartphone, FileText } from 'lucide-react';
import { useNotification } from '../../../../contextos/NotificationContext';
import styles from './PainelNotificacoesDiretor.module.css';

const INTERVALO_POLLING_MS = 15000;

const detectarSuportePush = () =>
  typeof window !== 'undefined' &&
  window.isSecureContext &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window;

const urlBase64ToUint8Array = (base64String) => {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const saida = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) saida[i] = raw.charCodeAt(i);
  return saida;
};

const tocarAlerta = () => {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const ganho = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    ganho.gain.setValueAtTime(0.0001, ctx.currentTime);
    ganho.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.02);
    ganho.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5);
    osc.connect(ganho);
    ganho.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
    setTimeout(() => ctx.close().catch(() => {}), 700);
  } catch (_) {
    // Audio bloqueado pelo navegador até a primeira interação do usuário
  }
};

const formatarMoeda = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0);
const chavePendencia = (p) => `${p.id || p.codigo}|${p.tipoPendencia || ''}|${p.dataEnvio || ''}`;

const PainelNotificacoesDiretor = ({ pendencias = [], carregado = false, onAcao, onAtualizar, onAbrirPendentes, usuarioNome = '' }) => {
  const notif = useNotification();
  const socket = notif?.socket;
  const [aberto, setAberto] = useState(false);
  const [toast, setToast] = useState(null);
  const [pushEstado, setPushEstado] = useState('verificando');
  const [pushMsg, setPushMsg] = useState('');
  const conhecidasRef = useRef(null);
  const onAtualizarRef = useRef(onAtualizar);

  useEffect(() => {
    onAtualizarRef.current = onAtualizar;
  }, [onAtualizar]);

  // Atualização em tempo real: Socket.io + polling de segurança + retorno de foco
  useEffect(() => {
    const atualizar = () => {
      if (onAtualizarRef.current) onAtualizarRef.current(true);
    };
    const timer = setInterval(atualizar, INTERVALO_POLLING_MS);
    const aoVisivel = () => {
      if (document.visibilityState === 'visible') atualizar();
    };
    window.addEventListener('focus', atualizar);
    document.addEventListener('visibilitychange', aoVisivel);
    if (socket) socket.on('diretoria_atualizada', atualizar);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', atualizar);
      document.removeEventListener('visibilitychange', aoVisivel);
      if (socket) socket.off('diretoria_atualizada', atualizar);
    };
  }, [socket]);

  // Detecta novas pendências (alerta sonoro + toast flutuante)
  useEffect(() => {
    if (!carregado) return undefined;
    const atuais = new Set(pendencias.map(chavePendencia));
    if (conhecidasRef.current === null) {
      conhecidasRef.current = atuais;
      return undefined;
    }
    const novas = pendencias.filter((p) => !conhecidasRef.current.has(chavePendencia(p)));
    conhecidasRef.current = atuais;
    if (novas.length === 0) return undefined;

    tocarAlerta();
    const primeira = novas[0];
    const ehAlteracao = primeira.tipoPendencia === 'SOLICITACAO_DESTRAVAMENTO';
    setToast(
      novas.length > 1
        ? `${novas.length} novas pendências aguardando sua deliberação`
        : (ehAlteracao
          ? `Solicitação de alteração: Req. #${String(primeira.codigo || primeira.id).split('-')[0]}`
          : `Nova aprovação pendente: #${String(primeira.codigo || primeira.id).split('-')[0]}`)
    );
    const t = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(t);
  }, [pendencias, carregado]);

  // Estado inicial do Web Push neste aparelho
  useEffect(() => {
    if (!detectarSuportePush()) {
      setPushEstado('indisponivel');
      return;
    }
    if (Notification.permission === 'denied') {
      setPushEstado('negado');
      return;
    }
    navigator.serviceWorker.getRegistration('/sw.js')
      .then((reg) => {
        if (reg && typeof reg.update === 'function') reg.update().catch(() => {});
        return reg ? reg.pushManager.getSubscription() : null;
      })
      .then((sub) => setPushEstado(sub && Notification.permission === 'granted' ? 'ativo' : 'inativo'))
      .catch(() => setPushEstado('inativo'));
  }, []);

  const ativarPush = async () => {
    setPushMsg('');
    try {
      if (!detectarSuportePush()) {
        setPushEstado('indisponivel');
        return;
      }
      const permissao = await Notification.requestPermission();
      if (permissao !== 'granted') {
        setPushEstado(permissao === 'denied' ? 'negado' : 'inativo');
        return;
      }
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const resChave = await fetch('/api/diretoria/push/vapid-public-key');
      const { publicKey } = await resChave.json();
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey)
        });
      }
      const resSub = await fetch('/api/diretoria/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON(), usuario: usuarioNome })
      });
      if (!resSub.ok) throw new Error('Falha ao registrar este aparelho.');
      setPushEstado('ativo');
      setPushMsg('Notificações ativadas neste aparelho.');
    } catch (err) {
      setPushMsg(err.message || 'Não foi possível ativar as notificações.');
    }
  };

  const desativarPush = async () => {
    setPushMsg('');
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        await fetch('/api/diretoria/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint })
        });
        await sub.unsubscribe();
      }
      setPushEstado('inativo');
    } catch (err) {
      setPushMsg(err.message || 'Não foi possível desativar as notificações.');
    }
  };

  const alteracoes = pendencias.filter((p) => p.tipoPendencia === 'SOLICITACAO_DESTRAVAMENTO');
  const aprovacoes = pendencias.filter((p) => p.tipoPendencia !== 'SOLICITACAO_DESTRAVAMENTO');

  const renderItem = (p, ehAlteracao) => {
    const idAcao = p.id || p.codigo;
    const idCurto = String(p.codigo || p.id).split('-')[0];
    return (
      <div key={chavePendencia(p)} className={styles.item}>
        <div className={styles.itemTopo}>
          <span className={styles.itemTitulo}>
            {ehAlteracao ? <RotateCcw size={13} /> : <FileText size={13} />}
            #{idCurto}
          </span>
          <span className={styles.itemValor}>{formatarMoeda(p.valorEstimado)}</span>
        </div>
        <div className={styles.itemMeta}>
          {p.tipoOrigem === 'ORDEM_SERVICO' ? 'Ordem de Serviço' : `Comprador: ${p.comprador || 'Suprimentos'}`}
        </div>
        {ehAlteracao && p.motivoSolicitacaoDestravamento && (
          <div className={styles.itemMotivo}>Motivo: {p.motivoSolicitacaoDestravamento}</div>
        )}
        <div className={styles.itemAcoes}>
          <button type="button" className={styles.btnAbrir} onClick={() => { setAberto(false); if (onAbrirPendentes) onAbrirPendentes(); }}>
            Abrir
          </button>
          <button
            type="button"
            className={styles.btnNegar}
            onClick={() => onAcao(idAcao, ehAlteracao ? 'negar_destravamento' : 'rejeitar', p.tipoOrigem)}
          >
            <X size={13} /> {ehAlteracao ? 'Negar Alteração' : 'Recusar'}
          </button>
          <button
            type="button"
            className={styles.btnAutorizar}
            onClick={() => onAcao(idAcao, ehAlteracao ? 'autorizar_destravamento' : 'aprovar', p.tipoOrigem)}
          >
            <Check size={13} /> {ehAlteracao ? 'Autorizar Alteração' : 'Autorizar'}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className={styles.wrapper}>
      <button type="button" className={styles.btnSino} onClick={() => setAberto(!aberto)} title="Notificações da Diretoria">
        <Bell size={20} />
        {pendencias.length > 0 && <span className={styles.badge}>{pendencias.length > 9 ? '9+' : pendencias.length}</span>}
      </button>

      {toast && (
        <div className={styles.toast} role="status">
          <span>{toast}</span>
          <button type="button" className={styles.toastFechar} onClick={() => setToast(null)} title="Fechar">
            <X size={14} />
          </button>
        </div>
      )}

      {aberto && (
        <div className={styles.painel}>
          <div className={styles.painelHeader}>
            <strong>Notificações da Diretoria</strong>
            <button type="button" className={styles.toastFechar} onClick={() => setAberto(false)} title="Fechar">
              <X size={16} />
            </button>
          </div>

          <div className={styles.painelCorpo}>
            {pendencias.length === 0 && <div className={styles.vazio}>Nenhuma pendência no momento.</div>}

            {alteracoes.length > 0 && (
              <>
                <div className={styles.secao}>Solicitações de Alteração ({alteracoes.length})</div>
                {alteracoes.map((p) => renderItem(p, true))}
              </>
            )}

            {aprovacoes.length > 0 && (
              <>
                <div className={styles.secao}>Aprovações de Orçamento e O.S. ({aprovacoes.length})</div>
                {aprovacoes.map((p) => renderItem(p, false))}
              </>
            )}
          </div>

          <div className={styles.painelRodape}>
            {pushEstado === 'ativo' && (
              <button type="button" className={styles.btnPush} onClick={desativarPush}>
                <Smartphone size={14} /> Desativar notificações neste aparelho
              </button>
            )}
            {pushEstado === 'inativo' && (
              <button type="button" className={styles.btnPush} onClick={ativarPush}>
                <Smartphone size={14} /> Ativar notificações no celular
              </button>
            )}
            {pushEstado === 'negado' && (
              <span className={styles.pushAviso}>Notificações bloqueadas no navegador. Libere nas configurações do site.</span>
            )}
            {pushEstado === 'indisponivel' && (
              <span className={styles.pushAviso}>
                Notificações fora do navegador exigem HTTPS. No iPhone, use Compartilhar, Adicionar à Tela de Início e abra pelo ícone.
              </span>
            )}
            {pushMsg && <span className={styles.pushAviso}>{pushMsg}</span>}
          </div>
        </div>
      )}
    </div>
  );
};

export default PainelNotificacoesDiretor;
