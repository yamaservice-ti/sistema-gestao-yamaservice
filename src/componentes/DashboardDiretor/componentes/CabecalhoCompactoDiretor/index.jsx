import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Eye,
  Clock,
  Calendar,
  X,
  Wrench,
  RotateCcw,
  Building2,
  User,
  FileText,
  Tag,
  Sparkles,
  ShoppingBag,
  GitBranch
} from 'lucide-react';
import styles from './CabecalhoCompactoDiretor.module.css';
import { limparNomeUsuario } from '../../../DashboardCompras/componentes/CabecalhoCardRequisicao/CabecalhoCardRequisicao';
import { parseDataLocalSeguro, formatarDDMMYYYY } from '../../utils/periodoDiretoria';

const pad2 = (n) => String(n).padStart(2, '0');

const possuiHorarioExplicito = (raw) => {
  if (!raw) return false;
  if (raw instanceof Date || typeof raw === 'number') return true;
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s) || /^\d{2}\/\d{2}\/\d{4}$/.test(s)) return false;
  return true;
};

const formatarDataHoraLocal = (raw) => {
  if (!raw) return '-';
  const dt = parseDataLocalSeguro(raw);
  if (!dt) return '-';
  const dataStr = formatarDDMMYYYY(dt);
  if (!possuiHorarioExplicito(raw)) return dataStr;
  return `${dataStr} às ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
};

const formatarDataSimples = (raw) => {
  if (!raw) return '-';
  const dt = parseDataLocalSeguro(raw);
  if (!dt) return '-';
  return formatarDDMMYYYY(dt);
};

const formatarNumeroOsProjeto = (valor) => {
  if (valor === null || valor === undefined) return '';
  const textoLimpo = String(valor).trim();
  if (!textoLimpo) return '';

  // Extrai código numérico após prefixo "OS"/"O.S.", após "#", ou isolado / seguido de " - "
  const matchOs = /(?:^|\b)O\.?\s*S\.?\s*#?\s*(\d+(?:-\d+)*)(?=$|[\s-])/i.exec(textoLimpo)
    || /^\s*#\s*(\d+(?:-\d+)*)(?=$|[\s-])/.exec(textoLimpo)
    || /^\s*(\d+(?:-\d+)*)(?=$|\s+-\s+)/.exec(textoLimpo);

  if (matchOs?.[1]) {
    return `#${matchOs[1]}`;
  }

  return textoLimpo;
};

const obterConfigUrgencia = (req) => {
  const urg = req?.isEmergencia
    ? 'URGENTE'
    : String(req?.urgencia || req?.prioridade || 'NORMAL').toUpperCase();

  if (urg === 'CRITICA' || urg === 'CRÍTICA') {
    return { classe: styles.tagCritica, label: 'CRÍTICA' };
  }
  if (urg === 'URGENTE') {
    return { classe: styles.tagUrgente, label: 'URGENTE' };
  }
  return { classe: styles.tagNormal, label: 'NORMAL' };
};

const CabecalhoCompactoDiretor = ({
  req,
  isCotacao = true,
  ehDestravamento = false,
  dataPrincipal = null,
  statusBadge = null,
  chipsAdicionais = null,
  onClickHeader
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

  const urgConfig = obterConfigUrgencia(req);
  const identificadorOS = req.codigo || req.id || 'O.S.';
  const codigoExibicao = isCotacao
    ? `#${String(req.id || req.codigo || '').slice(-6)}`
    : `#${identificadorOS}`;

  const dataHeaderRaw = dataPrincipal || req.dataDeliberacao || req.dataEnvio || req.dataCriacao;
  const dataHeaderTexto = formatarDataHoraLocal(dataHeaderRaw);

  // Dados detalhados para o Modal do Olho
  const isComprasDiretoria = req.origem === 'compras_diretoria';
  const origemLabel = isComprasDiretoria ? 'Compras / Diretoria' : 'Almoxarifado';
  const criadorLimpo = limparNomeUsuario(req.usuarioCriacao || req.criadoPor);
  const solicitanteLimpo = limparNomeUsuario(req.solicitante || req.requisitante);
  const criadorFormatado = criadorLimpo || (isComprasDiretoria ? 'Compras / Diretoria' : 'Almoxarifado');
  const departamentoLabel = req.departamento || req.centroCusto || req.setor || req.localEstoque || (isCotacao ? 'Almoxarifado' : 'GERAL');

  const osProjetoBruto = (() => {
    if (req.projetoDestino && req.projetoDestino !== 'Estoque Central') return req.projetoDestino;
    if (req.numeroOS && req.numeroOS !== 'Estoque Central') return req.numeroOS;
    if (req.projeto && req.projeto !== 'Estoque Central') return req.projeto;
    return null;
  })();
  const osProjeto = formatarNumeroOsProjeto(osProjetoBruto);

  const dataEntregaRaw = req.sugestaoEntrega || req.previsaoEntrega || req.dataNecessidade || req.prazo || req.dataEntrega;
  const dataPedidoRaw = req.dataPedidoAlmoxarifado || req.dataRequisicao || req.dataCriacao || req.data || req.created_at || req.data_criacao;
  const dataEnvioRaw = req.dataEnvio || req.data_envio_diretoria;
  const categoriaLabel = req.categoriaCompra || (isComprasDiretoria ? 'Compra de Material Para Uso e Consumo' : 'Reposição de Estoque');

  const abrirModal = (e) => {
    e.stopPropagation();
    setModalAberto(true);
  };

  return (
    <>
      <div
        className={`${styles.headerCompacto} ${onClickHeader ? styles.headerClicavel : ''}`}
        onClick={onClickHeader}
      >
        <div className={styles.headerPrincipal}>
          <div className={styles.badgesLinha}>
            {!isCotacao && (
              <span className={styles.tipoOSBadge}>
                <Wrench size={11} />
                <span>ORDEM DE SERVIÇO</span>
              </span>
            )}

            <span className={`${styles.idBadge} ${!isCotacao ? styles.idBadgeOS : ''}`}>
              {codigoExibicao}
            </span>

            {isCotacao && req.codigo_desmembramento && (
              <span
                className={styles.tagDesmembramento}
                title={`Continuação desmembrada da requisição #${req.numero_origem || String(req.requisicao_origem_id || '').slice(-6)}`}
              >
                <GitBranch size={11} />
                <span>Cont. {req.codigo_desmembramento}</span>
              </span>
            )}

            {isCotacao && Array.isArray(req.desmembrada_para_ids) && req.desmembrada_para_ids.length > 0 && (
              <span
                className={styles.tagDesmembradaMae}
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

            <span className={`${styles.urgenciaBadge} ${urgConfig.classe}`}>
              <Clock size={11} />
              <span>{urgConfig.label}</span>
            </span>

            {ehDestravamento && (
              <span className={styles.tagDestravamento}>
                <RotateCcw size={11} />
                <span>Destravamento</span>
              </span>
            )}

            {statusBadge && <div className={styles.statusSlot}>{statusBadge}</div>}
          </div>

          <span className={styles.dataHoraTexto} title="Data e hora">
            <Calendar size={12} />
            <span>{dataHeaderTexto === '-' ? 'Hoje' : dataHeaderTexto}</span>
          </span>
        </div>

        <button
          type="button"
          className={styles.btnOlho}
          onClick={abrirModal}
          title="Ver detalhes do cabeçalho"
          aria-label="Ver detalhes do cabeçalho"
        >
          <Eye size={18} />
        </button>
      </div>

      {modalAberto && typeof document !== 'undefined' && createPortal(
        <div
          className={styles.modalOverlay}
          onClick={() => setModalAberto(false)}
          role="dialog"
          aria-modal="true"
          aria-label={`Detalhes do cabeçalho ${codigoExibicao}`}
        >
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h3 className={styles.modalTitulo}>
                <Eye size={18} style={{ color: 'var(--cor-destaque)', flexShrink: 0 }} />
                <span>
                  {isCotacao ? `Detalhes da Requisição ${codigoExibicao}` : `Detalhes da O.S. ${codigoExibicao}`}
                </span>
              </h3>
              <button
                type="button"
                className={styles.btnFecharX}
                onClick={() => setModalAberto(false)}
                title="Fechar detalhes"
                aria-label="Fechar detalhes"
              >
                <X size={18} />
              </button>
            </div>

            <div className={styles.modalBody}>
              {isCotacao ? (
                <div className={styles.detalhesGrid}>
                  <div className={styles.detalheItem}>
                    <span className={styles.detalheLabel}>
                      <Sparkles size={12} /> Origem
                    </span>
                    <span className={styles.detalheValor}>{origemLabel}</span>
                  </div>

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
                    <span className={styles.detalheValor}>{osProjeto || 'Não vinculado'}</span>
                  </div>

                  <div className={styles.detalheItem}>
                    <span className={styles.detalheLabel}>
                      <Calendar size={12} /> Previsão de Entrega
                    </span>
                    <span className={styles.detalheValor}>{formatarDataSimples(dataEntregaRaw)}</span>
                  </div>

                  <div className={styles.detalheItem}>
                    <span className={styles.detalheLabel}>
                      <ShoppingBag size={12} /> Comprador
                    </span>
                    <span className={styles.detalheValor}>{req.comprador || 'Suprimentos'}</span>
                  </div>

                  <div className={styles.detalheItem}>
                    <span className={styles.detalheLabel}>
                      <Tag size={12} /> Categoria
                    </span>
                    <span className={styles.detalheValor}>{categoriaLabel}</span>
                  </div>

                  <div className={styles.detalheItem}>
                    <span className={styles.detalheLabel}>
                      <Calendar size={12} /> {isComprasDiretoria ? 'Pedido Compras' : 'Pedido Almoxarifado'}
                    </span>
                    <span className={styles.detalheValor}>{formatarDataHoraLocal(dataPedidoRaw)}</span>
                  </div>

                  <div className={styles.detalheItem}>
                    <span className={styles.detalheLabel}>
                      <Calendar size={12} /> Data de Envio
                    </span>
                    <span className={styles.detalheValor}>{formatarDataHoraLocal(dataEnvioRaw)}</span>
                  </div>

                  {req.dataDeliberacao && (
                    <div className={`${styles.detalheItem} ${styles.detalheItemFull}`}>
                      <span className={styles.detalheLabel}>
                        <Calendar size={12} /> Data da Deliberação
                      </span>
                      <span className={styles.detalheValor}>{formatarDataHoraLocal(req.dataDeliberacao)}</span>
                    </div>
                  )}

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
                </div>
              ) : (
                <div className={styles.detalhesGrid}>
                  <div className={styles.detalheItem}>
                    <span className={styles.detalheLabel}>
                      <User size={12} /> Solicitante
                    </span>
                    <span className={styles.detalheValor}>{solicitanteLimpo || 'Oficina'}</span>
                  </div>

                  <div className={styles.detalheItem}>
                    <span className={styles.detalheLabel}>
                      <Building2 size={12} /> Departamento / Setor
                    </span>
                    <span className={styles.detalheValor}>{departamentoLabel}</span>
                  </div>

                  {req.centroCusto && (
                    <div className={styles.detalheItem}>
                      <span className={styles.detalheLabel}>
                        <FileText size={12} /> Centro de Custo
                      </span>
                      <span className={styles.detalheValor}>{req.centroCusto}</span>
                    </div>
                  )}

                  {req.tecnico && (
                    <div className={styles.detalheItem}>
                      <span className={styles.detalheLabel}>
                        <Wrench size={12} /> Técnico
                      </span>
                      <span className={styles.detalheValor}>{req.tecnico}</span>
                    </div>
                  )}

                  <div className={styles.detalheItem}>
                    <span className={styles.detalheLabel}>
                      <Calendar size={12} /> Data de Criação
                    </span>
                    <span className={styles.detalheValor}>{formatarDataHoraLocal(req.dataCriacao || req.dataEnvio)}</span>
                  </div>

                  {req.prazo && (
                    <div className={styles.detalheItem}>
                      <span className={styles.detalheLabel}>
                        <Calendar size={12} /> Prazo
                      </span>
                      <span className={styles.detalheValor}>{formatarDataSimples(req.prazo)}</span>
                    </div>
                  )}

                  {req.dataDeliberacao && (
                    <div className={styles.detalheItem}>
                      <span className={styles.detalheLabel}>
                        <Calendar size={12} /> Data da Deliberação
                      </span>
                      <span className={styles.detalheValor}>{formatarDataHoraLocal(req.dataDeliberacao)}</span>
                    </div>
                  )}

                  {req.diretorAprovador && (
                    <div className={styles.detalheItem}>
                      <span className={styles.detalheLabel}>
                        <User size={12} /> Deliberado por
                      </span>
                      <span className={styles.detalheValor}>{req.diretorAprovador}</span>
                    </div>
                  )}

                  {req.descricao && (
                    <div className={`${styles.detalheItem} ${styles.detalheItemFull}`}>
                      <span className={styles.detalheLabel}>
                        <FileText size={12} /> Descrição / Serviço
                      </span>
                      <span className={styles.detalheValor}>{req.descricao}</span>
                    </div>
                  )}
                </div>
              )}

              {chipsAdicionais && (
                <div className={styles.chipsExtrasBox}>
                  <span className={styles.detalheLabel}>Histórico e Marcadores</span>
                  <div className={styles.chipsExtrasLista}>{chipsAdicionais}</div>
                </div>
              )}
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

export default CabecalhoCompactoDiretor;
