import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Sparkles,
  Building2,
  Clock,
  FileText,
  Calendar,
  User,
  Tag,
  MessageSquare,
  Eye,
  X,
  GitBranch
} from 'lucide-react';
import styles from './CabecalhoCardRequisicao.module.css';

const formatarDataEntrega = (dataStr) => {
  if (!dataStr) return '-';
  if (typeof dataStr === 'string' && dataStr.includes('-')) {
    const apenasData = dataStr.split('T')[0];
    const partes = apenasData.split('-');
    if (partes.length === 3) {
      const [ano, mes, dia] = partes;
      return `${dia.padStart(2, '0')}/${mes.padStart(2, '0')}/${ano}`;
    }
  }
  try {
    return new Date(dataStr).toLocaleDateString('pt-BR', { timeZone: 'UTC' });
  } catch (e) {
    return '-';
  }
};

const formatarDataHora = (dataStr) => {
  if (!dataStr) return '-';
  try {
    const str = typeof dataStr === 'string' ? dataStr.replace(' ', 'T') : dataStr;
    const d = new Date(str);
    if (isNaN(d.getTime())) return '-';
    return `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  } catch (e) {
    return '-';
  }
};

const formatarNumeroOsProjeto = (valor) => {
  if (valor === null || valor === undefined) return '';
  const textoLimpo = String(valor).trim();
  if (!textoLimpo) return '';

  const matchOs = /(?:^|\b)O\.?\s*S\.?\s*#?\s*(\d+(?:-\d+)*)(?=$|[\s-])/i.exec(textoLimpo)
    || /^\s*#\s*(\d+(?:-\d+)*)(?=$|[\s-])/.exec(textoLimpo)
    || /^\s*(\d+(?:-\d+)*)(?=$|\s+-\s+)/.exec(textoLimpo);

  if (matchOs?.[1]) {
    return `#${matchOs[1]}`;
  }

  return textoLimpo;
};

export const limparNomeUsuario = (str) => {
  if (!str) return '';
  const s = String(str).trim();
  // Remove sufixo de login entre parenteses no final, ex: "DIEGO CORREIA DE SOUZA (dg)" -> "DIEGO CORREIA DE SOUZA"
  const semLogin = s.replace(/\s*\([^)]*\)\s*$/, '').trim();
  if (semLogin) return semLogin;
  return s.replace(/[()]/g, '').trim() || s;
};

const CabecalhoCardRequisicao = ({
  req,
  chipsAdicionais,
  badgeExtra,
  acoesDireita,
  onClickHeader,
  className,
  ocultarObs = false
}) => {
  const [modalAberto, setModalAberto] = useState(false);

  useEffect(() => {
    if (!modalAberto) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setModalAberto(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modalAberto]);

  if (!req) return null;

  const isComprasDiretoria = req.origem === 'compras_diretoria';
  const urg = String(req.urgencia || req.prioridade || 'NORMAL').toUpperCase();
  const urgConfig = (urg === 'CRITICA' || urg === 'CRÍTICA')
    ? { classe: styles.tagCritica, label: 'CRÍTICA' }
    : urg === 'URGENTE'
      ? { classe: styles.tagUrgente, label: 'URGENTE' }
      : { classe: styles.tagNormal, label: 'NORMAL' };

  const criadorBruto = req.usuarioCriacao || req.criadoPor;
  const criadorLimpo = limparNomeUsuario(criadorBruto);
  const solicitanteLimpo = limparNomeUsuario(req.solicitante);
  const criadorFormatado = criadorLimpo || (isComprasDiretoria ? 'Compras / Diretoria' : 'Almoxarifado');

  const observacaoTexto = req.observacao_solicitante || req.observacoes || req.justificativa || req.obs || (req.observacao && req.observacao !== req.observacao_envio_diretoria ? req.observacao : '') || req.motivo;
  const osProjetoBruto = (() => {
    if (req.projetoDestino && req.projetoDestino !== 'Estoque Central') return req.projetoDestino;
    if (req.numeroOS && req.numeroOS !== 'Estoque Central') return req.numeroOS;
    if (req.projeto && req.projeto !== 'Estoque Central') return req.projeto;
    return null;
  })();
  const osProjetoFormatado = formatarNumeroOsProjeto(osProjetoBruto);

  const departamentoLabel = req.departamento || req.centroCusto || req.setor || req.localEstoque || 'Almoxarifado';
  const dataEntregaValor = req.sugestaoEntrega || req.previsaoEntrega || req.dataNecessidade || req.prazo || req.dataEntrega;
  const dataPedidoValor = req.dataPedidoAlmoxarifado || req.dataRequisicao || req.dataCriacao || req.data || req.created_at || req.data_criacao;
  const codigoCurto = `#${String(req.id).slice(-6)}`;

  const renderBotaoOlho = () => (
    <button
      type="button"
      className={styles.btnOlhoDetalhes}
      onClick={(e) => {
        e.stopPropagation();
        setModalAberto(true);
      }}
      title="Ver detalhes do cabeçalho"
      aria-label="Ver detalhes do cabeçalho"
    >
      <Eye size={16} />
    </button>
  );

  return (
    <>
      <div className={`${styles.reqHeader} ${className || ''}`} onClick={onClickHeader}>
        <div className={styles.reqInfoContainer}>
          {/* Linha Principal: Identificação, Origem, Prioridade e Status/Chips */}
          <div className={styles.reqRowPrincipal}>
            <div className={styles.reqMobileTopLine}>
              <span className={styles.reqIdBadge}>
                {codigoCurto}
              </span>

              {req.codigo_desmembramento && (
                <span
                  className={styles.reqTagDesmembramento}
                  title={`Continuação desmembrada da requisição #${req.numero_origem || String(req.requisicao_origem_id || '').slice(-6)}`}
                >
                  <GitBranch size={11} />
                  <span>Cont. {req.codigo_desmembramento}</span>
                </span>
              )}

              {Array.isArray(req.desmembrada_para_ids) && req.desmembrada_para_ids.length > 0 && (
                <span
                  className={styles.reqTagDesmembradaMae}
                  title={`Requisição desmembrada para: ${req.desmembrada_para_ids.map(d => `${d.codigo_desmembramento || ''} (#${d.codigoCurto || String(d.id).slice(-6)})`).join(', ')}`}
                >
                  <GitBranch size={11} />
                  <span>
                    {req.desmembrada_para_ids.length === 1
                      ? `Desmembrada → #${req.desmembrada_para_ids[0].codigoCurto || String(req.desmembrada_para_ids[0].id).slice(-6)}`
                      : `${req.desmembrada_para_ids.length} desmembramentos`}
                  </span>
                </span>
              )}

              <div className={styles.reqActionsMobile}>
                {badgeExtra}
                {renderBotaoOlho()}
                {acoesDireita}
              </div>
            </div>

            {isComprasDiretoria ? (
              <div className={styles.reqTagDiretoria} title="Criada diretamente pelo setor de Compras / Diretoria">
                <Sparkles size={11} />
                <span>Compras / Diretoria</span>
              </div>
            ) : (
              <div className={styles.reqTagAlmoxarifado} title="Criada pelo Almoxarifado para reposição">
                <Building2 size={11} />
                <span>Almoxarifado</span>
              </div>
            )}

            <div className={`${styles.reqTagUrgencia} ${urgConfig.classe}`} title={`Prioridade: ${urgConfig.label}`}>
              <Clock size={11} />
              <span>{urgConfig.label}</span>
            </div>

            {req.eh_combustivel === true && (
              <div
                className={styles.reqTagUrgencia}
                style={{ color: 'var(--cor-destaque)', border: '1px solid var(--cor-destaque)', background: 'var(--cor-fundo-sutil)', fontWeight: 700 }}
                title="Requisição exclusiva de combustível"
              >
                <span>Combustível • Tanque: {req.tanque_destino || req.itens?.[0]?.tanque_destino || '-'}</span>
              </div>
            )}

            {chipsAdicionais}
          </div>

          {/* Linha de Observação dedicada e legível */}
          {!ocultarObs && observacaoTexto && (
            <div className={styles.reqObsWrapper}>
              <span className={styles.reqObservacaoBox} title={`Justificativa / Observação do Solicitante: ${observacaoTexto}`}>
                <MessageSquare size={12} style={{ flexShrink: 0, color: 'var(--cor-destaque)' }} />
                <span>Obs: <em>"{observacaoTexto}"</em></span>
              </span>
            </div>
          )}
        </div>

        <div className={styles.reqActions}>
          {badgeExtra}
          {renderBotaoOlho()}
          {acoesDireita}
        </div>
      </div>

      {modalAberto && typeof document !== 'undefined' && createPortal(
        <div
          className={styles.modalOverlay}
          onClick={() => setModalAberto(false)}
          role="dialog"
          aria-modal="true"
          aria-label={`Detalhes da requisição ${codigoCurto}`}
        >
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h3 className={styles.modalTitle}>
                <Eye size={17} style={{ color: 'var(--cor-destaque)', flexShrink: 0 }} />
                <span>Detalhes da Requisição {codigoCurto}</span>
              </h3>
              <button
                type="button"
                className={styles.modalCloseBtn}
                onClick={() => setModalAberto(false)}
                title="Fechar detalhes"
                aria-label="Fechar detalhes"
              >
                <X size={18} />
              </button>
            </div>

            <div className={styles.modalBody}>
              <div className={styles.detalhesGrid}>
                <div className={styles.detalheItem}>
                  <span className={styles.detalheLabel}>
                    <Building2 size={12} /> Departamento
                  </span>
                  <span className={styles.detalheValor}>{departamentoLabel}</span>
                </div>

                <div className={styles.detalheItem}>
                  <span className={styles.detalheLabel}>
                    <FileText size={12} /> OS / Projeto
                  </span>
                  <span className={styles.detalheValor}>{osProjetoFormatado || 'Não vinculado'}</span>
                </div>

                <div className={styles.detalheItem}>
                  <span className={styles.detalheLabel}>
                    <Calendar size={12} /> Previsão de Entrega
                  </span>
                  <span className={styles.detalheValor}>{formatarDataEntrega(dataEntregaValor)}</span>
                </div>

                <div className={styles.detalheItem}>
                  <span className={styles.detalheLabel}>
                    <Calendar size={12} /> {isComprasDiretoria ? 'Pedido Compras' : 'Pedido Almoxarifado'}
                  </span>
                  <span className={styles.detalheValor}>{formatarDataHora(dataPedidoValor)}</span>
                </div>

                <div className={styles.detalheItem}>
                  <span className={styles.detalheLabel}>
                    <User size={12} /> {isComprasDiretoria ? 'Solicitante / Diretor' : 'Solicitante'}
                  </span>
                  <span className={styles.detalheValor}>{solicitanteLimpo || req.solicitante || '-'}</span>
                </div>

                <div className={styles.detalheItem}>
                  <span className={styles.detalheLabel}>
                    <User size={12} /> Criado por
                  </span>
                  <span className={styles.detalheValor}>{criadorFormatado}</span>
                </div>

                {req.categoriaCompra && (
                  <div className={`${styles.detalheItem} ${styles.detalheItemFull}`}>
                    <span className={styles.detalheLabel}>
                      <Tag size={12} /> Categoria
                    </span>
                    <span className={styles.detalheValor}>{req.categoriaCompra}</span>
                  </div>
                )}

                {!ocultarObs && observacaoTexto && (
                  <div className={`${styles.detalheItem} ${styles.detalheItemFull}`}>
                    <span className={styles.detalheLabel}>
                      <MessageSquare size={12} /> Observação
                    </span>
                    <span className={styles.detalheValor}>{observacaoTexto}</span>
                  </div>
                )}
              </div>
            </div>

            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.btnFecharModal}
                onClick={() => setModalAberto(false)}
              >
                Fechar
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};

export default CabecalhoCardRequisicao;
