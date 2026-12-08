import React, { useState, useEffect } from 'react';
import { AlertTriangle, X, Trash2, Loader2, User } from 'lucide-react';
import styles from './ModalCancelarRequisicao.module.css';

/**
 * Modal universal para cancelamento de requisições de compras e reposição,
 * com justificativa obrigatória e gravação imutável de auditoria.
 * 
 * @param {boolean} isOpen
 * @param {Object} requisicao - Objeto da requisição selecionada
 * @param {string} origemModulo - 'Almoxarifado' | 'Compras'
 * @param {string} etapaNoMomento - Nome da etapa atual (ex: 'Fila de Requisições', 'Concorrência', 'Orçamentos')
 * @param {string} usuarioLogado - Nome do usuário ativo
 * @param {Function} onClose - Callback ao fechar modal
 * @param {Function} onSuccess - Callback após sucesso no cancelamento
 */
const ModalCancelarRequisicao = ({
  isOpen = true,
  requisicao,
  origemModulo = 'Compras',
  etapaNoMomento = 'Fila de Requisições',
  usuarioLogado,
  onClose,
  onSuccess
}) => {
  const [motivo, setMotivo] = useState('');
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState(null);

  // Fecha o modal ao pressionar a tecla Escape
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !loading) {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [loading]);

  if (isOpen === false || !requisicao) return null;

  // Resolução infalível do Nome Completo do usuário logado na sessão ativa
  let nomeCompletoUsuario = (usuarioLogado || '').trim();
  if (!nomeCompletoUsuario || nomeCompletoUsuario === 'Usuário' || nomeCompletoUsuario.toLowerCase() === 'admin') {
    try {
      const raw = localStorage.getItem('almoxarifado_user');
      if (raw) {
        const u = JSON.parse(raw);
        if (u && (u.nome || u.nomeCompleto)) {
          nomeCompletoUsuario = (u.nome || u.nomeCompleto).trim();
        }
      }
    } catch (_) { }
  }
  if (!nomeCompletoUsuario || nomeCompletoUsuario === 'Usuário') {
    nomeCompletoUsuario = 'Administrador Geral';
  }

  const motivoTrim = motivo.trim();
  const tamanhoMinimoValido = motivoTrim.length >= 5;

  const handleConfirmar = async (e) => {
    e.preventDefault();
    if (!tamanhoMinimoValido || loading) return;

    setLoading(true);
    setErro(null);

    try {
      const response = await fetch(`/api/requisicoes/${requisicao.id}/cancelar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          motivo: motivoTrim,
          canceladoPor: nomeCompletoUsuario,
          setorCancelamento: origemModulo,
          etapaNoMomento
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || 'Falha ao cancelar a requisição.');
      }

      setMotivo('');
      if (typeof onSuccess === 'function') {
        onSuccess(data.requisicao || { ...requisicao, status: 'cancelado', status_compras: 'cancelado' });
      }
      onClose();
    } catch (err) {
      console.error('Erro ao cancelar requisição:', err);
      setErro(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (loading) return;
    setMotivo('');
    setErro(null);
    onClose();
  };

  const totalItens = Array.isArray(requisicao.itens) ? requisicao.itens.length : 0;
  const numReqVisivel = String(requisicao.id || '').slice(-6);

  return (
    <div className={styles.overlay} onClick={handleClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        {/* Cabeçalho */}
        <div className={styles.header}>
          <div className={styles.headerLeft}>
            <div className={styles.iconWrapper}>
              <AlertTriangle size={22} />
            </div>
            <div>
              <h3 className={styles.titulo}>Cancelar Requisição #{numReqVisivel}</h3>
              <p className={styles.subtitulo}>
                Módulo: <strong>{origemModulo}</strong> • Etapa: <strong>{etapaNoMomento}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            className={styles.closeButton}
            onClick={handleClose}
            disabled={loading}
            title="Fechar (Esc)"
          >
            <X size={20} />
          </button>
        </div>

        {/* Corpo do Modal */}
        <form onSubmit={handleConfirmar}>
          <div className={styles.body}>
            {/* Resumo da Requisição */}
            <div className={styles.resumoCard}>
              <div className={styles.resumoLinha}>
                <span className={styles.resumoLabel}>Solicitante:</span>
                <span className={styles.resumoValor}>{requisicao.solicitante || 'Não informado'}</span>
              </div>
              <div className={styles.resumoLinha}>
                <span className={styles.resumoLabel}>Destino / Setor:</span>
                <span className={styles.resumoValor}>{requisicao.departamento || requisicao.setor || 'ALMOXARIFADO'}</span>
              </div>
              <div className={styles.resumoLinha}>
                <span className={styles.resumoLabel}>Quantidade de Materiais:</span>
                <span className={styles.resumoValor}>{totalItens} {totalItens === 1 ? 'item' : 'itens'}</span>
              </div>
              <div className={styles.resumoLinha} style={{ borderTop: '1px dashed var(--cor-borda-cartao)', paddingTop: '6px', marginTop: '4px' }}>
                <span className={styles.resumoLabel}>Responsável pelo Cancelamento:</span>
                <span className={styles.resumoValor} style={{ color: 'var(--cor-destaque)', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <User size={13} /> {nomeCompletoUsuario}
                </span>
              </div>
            </div>

            {/* Alerta de Irreversibilidade */}
            <div className={styles.alertaAtencao}>
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
              <div>
                <strong>Atenção:</strong> Esta ação cancelará o processo de cotação e compra desta requisição. O registro será gravado imutavelmente para auditoria.
              </div>
            </div>

            {/* Mensagem de Erro do Backend se houver */}
            {erro && (
              <div className={styles.alertaAtencao} style={{ background: 'rgba(239, 68, 68, 0.15)', borderColor: 'var(--cor-erro)' }}>
                <span>{erro}</span>
              </div>
            )}

            {/* Campo de Justificativa / Motivo */}
            <div className={styles.formGroup}>
              <label className={styles.label}>
                <span>Motivo do Cancelamento *</span>
                <span className={`${styles.contadorCaracteres} ${tamanhoMinimoValido ? styles.contadorValido : styles.contadorInvalido}`}>
                  {motivoTrim.length} / 5 caracteres mínimos
                </span>
              </label>
              <textarea
                autoFocus
                className={styles.textarea}
                placeholder="Ex: Peça reaproveitada de outro gerador da oficina, erro no código ou pedido duplicado..."
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                disabled={loading}
                required
              />
            </div>
          </div>

          {/* Rodapé com Ações */}
          <div className={styles.footer}>
            <button
              type="button"
              className={styles.btnCancelar}
              onClick={handleClose}
              disabled={loading}
            >
              Voltar
            </button>
            <button
              type="submit"
              className={styles.btnConfirmar}
              disabled={!tamanhoMinimoValido || loading}
            >
              {loading ? (
                <>
                  <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
                  <span>Cancelando...</span>
                </>
              ) : (
                <>
                  <Trash2 size={16} />
                  <span>Confirmar Cancelamento</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ModalCancelarRequisicao;
