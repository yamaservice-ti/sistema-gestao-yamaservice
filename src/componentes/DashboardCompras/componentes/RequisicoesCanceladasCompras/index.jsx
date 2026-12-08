import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  XCircle,
  ChevronDown,
  ChevronUp,
  Clock,
  Calendar,
  User,
  Tag,
  Sparkles,
  Building2,
  FileText,
  MessageSquare
} from 'lucide-react';
import { formatarQuantidadeComUnidade } from '../../../../utils/classificadorUnidades';
import useFiltroCompras from '../../../../hooks/useFiltroCompras';
import { limparNomeUsuario } from '../CabecalhoCardRequisicao/CabecalhoCardRequisicao';
import styles from './RequisicoesCanceladasCompras.module.css';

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
  return new Date(dataStr).toLocaleDateString('pt-BR', { timeZone: 'UTC' });
};

const formatarDataHora = (dataStr) => {
  if (!dataStr) return '-';
  try {
    const d = new Date(dataStr);
    if (isNaN(d.getTime())) return String(dataStr);
    const dataFmt = d.toLocaleDateString('pt-BR');
    const horaFmt = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return `${dataFmt} às ${horaFmt}`;
  } catch (e) {
    return String(dataStr);
  }
};

const RequisicoesCanceladasCompras = ({ filtros, onAtualizarContadores }) => {
  const [requisicoesCanceladas, setRequisicoesCanceladas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expandido, setExpandido] = useState(null);

  // Aplica os filtros de Origem e Período sobre a lista de canceladas
  const requisicoesFiltradas = useFiltroCompras(
    requisicoesCanceladas,
    filtros,
    onAtualizarContadores
  );

  useEffect(() => {
    fetchCanceladas();

    const handleFocus = () => fetchCanceladas(true);
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, []);

  const fetchCanceladas = async (isBackground = false) => {
    if (!isBackground) setLoading(true);
    try {
      const res = await fetch('/api/requisicoes');
      if (!res.ok) throw new Error('Falha ao carregar requisições');
      const data = await res.json();

      // Filtra TODAS as requisições canceladas de todas as etapas do setor de Compras
      const canceladas = (data || []).filter(req => {
        const orig = String(req.origem || '').toLowerCase();
        if (orig === 'balcao_almoxarifado' || req.cfop === '5.949') return false;
        if (req.tipo === 'saida' && !req.status_compras) return false;

        const ehCompras = (
          req.tipo === 'reposicao' ||
          req.origem === 'compras_diretoria' ||
          req.origem === 'almoxarifado' ||
          Boolean(req.status_compras)
        );

        const isCancelado = (
          String(req.status || '').toLowerCase() === 'cancelado' ||
          String(req.status_compras || '').toLowerCase() === 'cancelado'
        );

        return ehCompras && isCancelado;
      });

      // Ordena pelas mais recentemente canceladas no topo
      canceladas.sort((a, b) => {
        const dtB = new Date(b.cancelamento?.dataHora || b.cancelado_em || b.dataCancelamento || b.dataCriacao);
        const dtA = new Date(a.cancelamento?.dataHora || a.cancelado_em || a.dataCancelamento || a.dataCriacao);
        return dtB - dtA;
      });

      setRequisicoesCanceladas(canceladas);
    } catch (err) {
      console.error('Erro ao buscar requisições canceladas:', err);
    } finally {
      if (!isBackground) setLoading(false);
    }
  };

  const toggleExpand = (id) => {
    setExpandido(prev => (prev === id ? null : id));
  };

  return (
    <div className={styles.canceladasContainer}>
      {/* Cabeçalho da Seção de Auditoria */}
      <div className={styles.headerSecao}>
        <div className={styles.headerTituloWrapper}>
          <div className={styles.headerIcone}>
            <AlertTriangle size={24} />
          </div>
          <div>
            <h2>Histórico Geral de Requisições Canceladas</h2>
            <p>
              Auditoria consolidada de todas as requisições canceladas no Compras (Fila Inicial, Concorrência e Orçamentos).
            </p>
          </div>
        </div>
      </div>

      {loading ? (
        <div className={styles.loadingBox}>
          Carregando histórico de requisições canceladas...
        </div>
      ) : requisicoesFiltradas.length === 0 ? (
        <div className={styles.emptyState}>
          <AlertTriangle size={48} color="var(--cor-erro)" style={{ opacity: 0.7 }} />
          <h3>Nenhuma requisição cancelada encontrada</h3>
          <p>
            {filtros?.filtroOrigem === 'COMPRAS_DIRETORIA'
              ? 'Nenhuma requisição da Diretoria cancelada encontrada com os filtros selecionados.'
              : filtros?.filtroOrigem === 'ALMOXARIFADO'
                ? 'Nenhuma requisição do Almoxarifado cancelada encontrada com os filtros selecionados.'
                : 'Não há requisições canceladas registradas para o período e origem selecionados.'}
          </p>
        </div>
      ) : (
        <div className={styles.listaCards}>
          {requisicoesFiltradas.map((req) => {
            const isExpandido = expandido === req.id;
            const totalItens = (req.itens || []).reduce((acc, item) => acc + (Number(item.quantidade) || 0), 0);
            const valorEstimado = (req.itens || []).reduce(
              (acc, item) => acc + ((Number(item.quantidade) || 0) * (Number(item.valor_unitario) || 0)),
              0
            );

            // Resgata os dados de auditoria gravados
            const cancelamento = req.cancelamento || {};
            const canceladoPor = cancelamento.canceladoPor || req.canceladoPor || 'Administrador';
            const setorCancelamento = cancelamento.setorCancelamento || (req.origem === 'almoxarifado' ? 'Almoxarifado' : 'Compras');
            const etapaNoMomento = cancelamento.etapaNoMomento || req.status_compras || 'Fila de Requisições';
            const dataCancelamento = cancelamento.dataHora || req.cancelado_em || req.dataCancelamento || req.dataCriacao;
            const motivoCancelamento = cancelamento.motivo || req.motivo_cancelamento || req.motivoCancelamento || 'Sem justificativa informada';

            return (
              <div key={req.id} className={styles.cardCancelado}>
                {/* Cabeçalho do Card */}
                <div className={styles.cardHeader} onClick={() => toggleExpand(req.id)}>
                  <div className={styles.cardInfoContainer}>
                    {/* Linha 1: Identificação, Tags e Destino */}
                    <div className={styles.linhaPrincipal}>
                      <span className={styles.idBadge}>
                        #{String(req.id || '').slice(-6)}
                      </span>

                      {req.origem === 'compras_diretoria' ? (
                        <div className={styles.tagDiretoria} title="Criada diretamente pelo setor de Compras / Diretoria">
                          <Sparkles size={11} />
                          <span>Compras / Diretoria</span>
                        </div>
                      ) : (
                        <div className={styles.tagAlmoxarifado} title="Criada pelo Almoxarifado para reposição">
                          <Building2 size={11} />
                          <span>Almoxarifado</span>
                        </div>
                      )}

                      {(() => {
                        const urg = String(req.urgencia || req.prioridade || 'NORMAL').toUpperCase();
                        const conf = urg === 'CRITICA'
                          ? { classe: styles.tagCritica, label: 'CRÍTICA' }
                          : urg === 'URGENTE'
                            ? { classe: styles.tagUrgente, label: 'URGENTE' }
                            : { classe: styles.tagNormal, label: 'NORMAL' };
                        return (
                          <div className={conf.classe} title={`Prioridade: ${conf.label}`}>
                            <Clock size={11} />
                            <span>{conf.label}</span>
                          </div>
                        );
                      })()}

                      <span className={styles.chipMeta} title="Departamento / Destino">
                        <Building2 size={12} style={{ color: 'var(--cor-destaque)' }} />
                        <span>Depto: <strong>{req.departamento || req.centroCusto || req.localEstoque || 'Almoxarifado'}</strong></span>
                      </span>

                      {(req.projetoDestino || req.numeroOS) && (
                        <span className={styles.chipMeta} title="Ordem de Serviço ou Projeto">
                          <FileText size={12} style={{ color: '#3b82f6' }} />
                          <span>OS/Proj: <strong>{req.projetoDestino || req.numeroOS}</strong></span>
                        </span>
                      )}

                      <span className={styles.chipMeta} title="Sugestão de Entrega">
                        <Calendar size={12} style={{ color: 'var(--cor-destaque)' }} />
                        <span>Entrega: <strong>{formatarDataEntrega(req.sugestaoEntrega)}</strong></span>
                      </span>
                    </div>

                    {/* Linha 2: Solicitante, Criador, Data e Obs */}
                    <div className={styles.linhaSecundaria}>
                      <span title="Data e hora original do pedido">
                        <Calendar size={12} style={{ display: 'inline', marginRight: '4px' }} />
                        Pedido: <strong>{formatarDataHora(req.dataPedidoAlmoxarifado || req.dataRequisicao || req.dataCriacao)}</strong>
                      </span>

                      <span>•</span>

                      <span title="Pessoa que solicitou as peças">
                        <User size={12} style={{ display: 'inline', marginRight: '4px', color: 'var(--cor-destaque)' }} />
                        Solicitante: <strong>{limparNomeUsuario(req.solicitante) || req.solicitante || '-'}</strong>
                      </span>

                      <span>•</span>

                      <span title="Usuário que registrou a requisição">
                        Criado por: <strong style={{ color: '#60a5fa' }}>{limparNomeUsuario(req.usuarioCriacao || req.criadoPor) || (req.origem === 'compras_diretoria' ? 'Compras / Diretoria' : 'Almoxarifado')}</strong>
                      </span>

                      <span>•</span>

                      <span title="Categoria da compra">
                        <Tag size={12} style={{ display: 'inline', marginRight: '4px', color: 'var(--cor-destaque)' }} />
                        <strong>{req.categoriaCompra || 'Reposição'}</strong>
                      </span>

                      {(req.observacoes || req.justificativa || req.observacao) && (
                        <>
                          <span>•</span>
                          <span title={`Observação: ${req.observacoes || req.justificativa || req.observacao}`}>
                            <MessageSquare size={11} style={{ display: 'inline', marginRight: '4px' }} />
                            Obs: <em>"{req.observacoes || req.justificativa || req.observacao}"</em>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Badge de Status e Botão Expandir */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div className={styles.badgeStatusCancelada}>
                      <XCircle size={14} />
                      <span>Cancelada</span>
                    </div>
                    {isExpandido ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                  </div>
                </div>

                {/* Corpo do Card Expandido (Somente Leitura e Auditoria) */}
                {isExpandido && (
                  <div className={styles.cardBody}>
                    {/* Tarja de Auditoria Imutável */}
                    <div className={styles.auditBanner}>
                      <AlertTriangle size={22} color="var(--cor-erro)" style={{ flexShrink: 0, marginTop: '2px' }} />
                      <div style={{ flex: 1 }}>
                        <div className={styles.auditTitulo}>
                          <span>Requisição Cancelada</span>
                          <span className={styles.auditData}>
                            ({formatarDataHora(dataCancelamento)})
                          </span>
                          <span className={styles.auditEtapaBadge}>
                            Etapa no Momento: {etapaNoMomento}
                          </span>
                        </div>
                        <div className={styles.auditLinha}>
                          <strong>Cancelado por:</strong> {canceladoPor} • <strong>Setor:</strong> {setorCancelamento}
                        </div>
                        <div className={styles.auditLinha} style={{ marginTop: '6px' }}>
                          <strong>Motivo registrado:</strong> <em>"{motivoCancelamento}"</em>
                        </div>
                      </div>
                    </div>

                    {/* Tabela de Produtos */}
                    <div className={styles.itensHeader}>
                      <h4>Produtos da Requisição ({totalItens} {totalItens === 1 ? 'item' : 'itens'})</h4>
                      <div style={{ fontSize: '0.85rem', color: 'var(--cor-texto-secundario)' }}>
                        Valor Estimado: <strong style={{ color: 'var(--cor-texto-principal)' }}>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valorEstimado)}</strong>
                      </div>
                    </div>

                    <div className={styles.itensTableWrapper}>
                      <table className={styles.itensTable}>
                        <thead>
                          <tr>
                            <th className={styles.colCodigo}>Código Omie</th>
                            <th className={styles.colDescricao}>Descrição do Produto</th>
                            <th className={styles.colQtd}>Qtd Solicitada</th>
                            <th className={styles.colPreco}>Preço Unit. (Histórico)</th>
                            <th className={styles.colSituacao}>Situação</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(req.itens || []).map((item, idx) => {
                            const codStr = item.codigo ? String(item.codigo) : '';
                            return (
                              <tr key={codStr || `item_${idx}`}>
                                <td className={styles.colCodigo}>
                                  <span className={styles.badgeCodigo}>
                                    {!codStr ? 'NOVO' : codStr}
                                  </span>
                                </td>
                                <td className={styles.colDescricao}>
                                  <div>
                                    <strong>{item.descricao}</strong>
                                    {(item.observacao || item.especificacao) && (
                                      <div style={{ fontSize: '0.78rem', color: 'var(--cor-texto-secundario)', marginTop: '2px' }}>
                                        Obs: {item.observacao || item.especificacao}
                                      </div>
                                    )}
                                  </div>
                                </td>
                                <td className={styles.colQtd}>
                                  <strong>{formatarQuantidadeComUnidade(item.quantidade, item.unidade)}</strong>
                                </td>
                                <td className={styles.colPreco}>
                                  {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(item.valor_unitario || 0)}
                                </td>
                                <td className={styles.colSituacao}>
                                  <span className={styles.badgeSituacaoCancelada}>
                                    Cancelado
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default RequisicoesCanceladasCompras;

