import React, { useState } from 'react';
import { Search, Check, X, Printer, ShoppingBag, Calendar, Building2, Users, ShieldCheck, ChevronDown, ChevronUp, FileQuestion } from 'lucide-react';
import styles from './HistoricoDiretor.module.css';
import { REJEITADO_DIRETORIA } from '../../../../utils/osStatus';
import { imprimirParecerCotacao } from '../../../../utils/impressaoParecerCotacao';
import {
  deduplicarCotacoes,
  calcularSubtotalOpcao,
  calcularResumoFornecedoresCotacao,
  calcularBreakdownCotacaoRequisicao
} from '../../../../utils/cotacoesHelper';
import CabecalhoCompactoDiretor from '../CabecalhoCompactoDiretor';
import DetalhesCotacaoDiretor from '../DetalhesCotacaoDiretor';
import {
  criarFiltroPeriodoPadrao,
  itemNoPeriodo,
  obterIntervaloPeriodo
} from '../../utils/periodoDiretoria';

const HistoricoDiretor = ({
  historico = [],
  fornecedores = [],
  isMaster = true,
  delegado = null,
  aprovadores = [],
  filtroAprovador = 'todos',
  onMudarFiltroAprovador,
  filtroPeriodo,
  onLimparPeriodo
}) => {
  const [filtroStatus, setFiltroStatus] = useState('todos'); // 'todos' | 'aprovados' | 'rejeitados'
  const [termoBusca, setTermoBusca] = useState('');
  const [historicoExpandido, setHistoricoExpandido] = useState(null);
  const periodoAtivo = filtroPeriodo || criarFiltroPeriodoPadrao();
  const intervaloAtivo = obterIntervaloPeriodo(periodoAtivo);

  const obterCotacaoVencedoraHist = (req, item) => {
    if (!item?.cotacoes || item.cotacoes.length === 0) return null;
    const cotacoesUnicas = deduplicarCotacoes(item.cotacoes);
    const mapaVenc = req?.vencedores || req?.vencedores_pre_aprovados || {};
    const vencedorId = mapaVenc[item.codigo] || mapaVenc[item.id];
    if (vencedorId) {
      const encontrada = cotacoesUnicas.find(c => String(c.id) === String(vencedorId));
      if (encontrada) return encontrada;
    }
    const comPreco = cotacoesUnicas.filter(c => Number(c.valorUnitario) > 0);
    if (comPreco.length > 0) {
      return comPreco.reduce((min, cur) =>
        calcularSubtotalOpcao(cur, item.quantidade) < calcularSubtotalOpcao(min, item.quantidade) ? cur : min
      );
    }
    return cotacoesUnicas[0];
  };

  const getNomeFornecedorHist = (item, cotVencedora = null) => {
    const alvo = cotVencedora || item;
    if (alvo?.fornecedorNome && alvo.fornecedorNome !== 'Fornecedor Vencedor') return alvo.fornecedorNome;
    if (alvo?.nome_fantasia) return alvo.nome_fantasia;
    if (alvo?.razao_social) return alvo.razao_social;
    const fId = alvo?.fornecedorId || item.fornecedorId || item.cotacoes?.[0]?.fornecedorId || item.fornecedor;
    if (fId && Array.isArray(fornecedores) && fornecedores.length > 0) {
      const f = fornecedores.find(x =>
        String(x.codigo_cliente_omie) === String(fId) ||
        String(x.id) === String(fId) ||
        String(x.codigo) === String(fId) ||
        String(x.cnpj_cpf) === String(fId)
      );
      if (f) return f.nome_fantasia || f.razao_social;
    }
    if (fId && isNaN(fId) && fId !== 'N/A') return String(fId);
    return alvo?.fornecedorNome || item.fornecedorNome || (fId ? `Fornecedor #${fId}` : 'Item da requisição');
  };

  const calcularResumoFornecedoresHist = (req) => {
    const itens = req.itens || req.itensCarrinho || [];
    if (!Array.isArray(itens) || itens.length === 0) return [];
    const mapaVenc = req?.vencedores || req?.vencedores_pre_aprovados || {};
    return calcularResumoFornecedoresCotacao(
      itens,
      mapaVenc,
      (cot, item) => getNomeFornecedorHist(item, cot),
      req?.fretes_por_fornecedor || {},
      req?.tipos_frete_por_fornecedor || {},
      req?.descontos_por_fornecedor || {}
    );
  };

  const isAprovado = (req) => {
    if (req.status === 'AUTORIZADO') return true;
    if (req.status === 'REJEITADO' || req.status === REJEITADO_DIRETORIA || req.situacao === REJEITADO_DIRETORIA) return false;
    return true;
  };

  const bateAprovador = (req) => {
    if (!isMaster || !filtroAprovador || filtroAprovador === 'todos') return true;
    const t = String(filtroAprovador).toLowerCase().trim();
    const dir = String(req.diretorAprovador || req.diretor_aprovador || '').toLowerCase();
    return dir.includes(t);
  };

  const historicoPeriodoEAprovador = historico.filter(
    (req) => itemNoPeriodo(req, periodoAtivo) && bateAprovador(req)
  );

  const countTodos = historicoPeriodoEAprovador.length;
  const countAprovados = historicoPeriodoEAprovador.filter(h => isAprovado(h)).length;
  const countRejeitados = historicoPeriodoEAprovador.filter(h => !isAprovado(h)).length;

  const historicoFiltrado = historicoPeriodoEAprovador.filter(req => {
    const aprovado = isAprovado(req);

    // Filtro Status
    if (filtroStatus === 'aprovados' && !aprovado) return false;
    if (filtroStatus === 'rejeitados' && aprovado) return false;

    // Filtro Busca
    if (termoBusca) {
      const termo = termoBusca.toLowerCase();
      const bateNome = ((req.solicitante || req.requisitante || req.comprador) || '').toLowerCase().includes(termo);
      const bateDep = ((req.departamento || req.setor) || '').toLowerCase().includes(termo);
      const bateId = ((req.codigo || req.id) || '').toString().toLowerCase().includes(termo);
      const bateDesc = (req.descricao || req.observacao || '').toLowerCase().includes(termo);
      const bateAprovadorBusca = (req.diretorAprovador || '').toLowerCase().includes(termo);
      if (!bateNome && !bateDep && !bateId && !bateDesc && !bateAprovadorBusca) return false;
    }

    return true;
  });

  const limparFiltros = () => {
    setTermoBusca('');
    setFiltroStatus('todos');
    if (onLimparPeriodo) onLimparPeriodo();
    if (onMudarFiltroAprovador && filtroAprovador !== 'todos') onMudarFiltroAprovador('todos');
  };

  return (
    <div className={styles.historicoContainer}>

      {/* BANNER DE RELATÓRIO INDIVIDUAL DO DELEGADO */}
      {!isMaster && delegado && (
        <div className={styles.bannerRelatorioDelegado}>
          <div className={styles.bannerDelegadoInfo}>
            <div className={styles.bannerDelegadoTitulo}>
              <ShieldCheck size={18} style={{ color: 'var(--cor-destaque)' }} />
              <span>Meu Relatório Individual de Deliberações</span>
            </div>
            <span className={styles.bannerDelegadoSub}>
              Aprovador: <strong>{delegado.nome}</strong> • Você está visualizando exclusivamente as suas próprias aprovações e recusas.
            </span>
          </div>
          <div className={styles.bannerDelegadoMetricas}>
            <div className={styles.bannerMetricaItem}>
              <span className={styles.bannerMetricaLabel}>Limite Mensal</span>
              <span className={styles.bannerMetricaValor}>
                {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(delegado.limite_mensal || 0)}
              </span>
            </div>
            <div className={styles.bannerMetricaItem}>
              <span className={styles.bannerMetricaLabel}>Aprovado no Mês</span>
              <span className={styles.bannerMetricaValor} style={{ color: 'var(--cor-destaque)' }}>
                {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(delegado.totalAprovadoMes || 0)}
              </span>
            </div>
            <div className={styles.bannerMetricaItem}>
              <span className={styles.bannerMetricaLabel}>Saldo Disponível</span>
              <span className={styles.bannerMetricaValor} style={{ color: 'var(--cor-sucesso)' }}>
                {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(delegado.saldoDisponivel ?? delegado.limite_mensal ?? 0)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* BARRA DE FILTROS DO HISTÓRICO */}
      <div className={styles.filtrosBox}>
        <div className={styles.buscaWrapper}>
          <Search size={18} className={styles.buscaIcon} />
          <input
            type="text"
            placeholder="Buscar por solicitante, setor, O.S., REQ #, comprador ou diretor..."
            value={termoBusca}
            onChange={(e) => setTermoBusca(e.target.value)}
            className={styles.buscaInput}
          />
          {termoBusca && (
            <button
              type="button"
              className={styles.btnClearBusca}
              onClick={() => setTermoBusca('')}
              title="Limpar busca"
            >
              <X size={16} />
            </button>
          )}
        </div>

        <div className={styles.filtrosControlesRow}>
          {/* Segmented Pills de Status */}
          <div className={styles.statusPillsNav}>
            <button
              type="button"
              className={`${styles.statusPillBtn} ${filtroStatus === 'todos' ? styles.statusPillBtnAtivo : ''}`}
              onClick={() => setFiltroStatus('todos')}
            >
              Todos
              <span className={styles.pillBadgeNum}>{countTodos}</span>
            </button>
            <button
              type="button"
              className={`${styles.statusPillBtn} ${filtroStatus === 'aprovados' ? styles.statusPillBtnAtivo : ''}`}
              onClick={() => setFiltroStatus('aprovados')}
            >
              Autorizados
              <span className={styles.pillBadgeNum}>{countAprovados}</span>
            </button>
            <button
              type="button"
              className={`${styles.statusPillBtn} ${filtroStatus === 'rejeitados' ? styles.statusPillBtnAtivo : ''}`}
              onClick={() => setFiltroStatus('rejeitados')}
            >
              Rejeitados
              <span className={styles.pillBadgeNum}>{countRejeitados}</span>
            </button>
          </div>

          {/* Resumo discreto do Período Ativo */}
          {periodoAtivo.modo !== 'todos' && (
            <div className={styles.periodoResumoWrapper}>
              <span className={styles.periodoResumoChip}>
                <Calendar size={13} style={{ color: 'var(--cor-destaque)', flexShrink: 0 }} />
                <span>Período: <strong>{intervaloAtivo.label}</strong></span>
              </span>
              {onLimparPeriodo && (
                <button
                  type="button"
                  className={styles.btnVerTodosPeriodo}
                  onClick={onLimparPeriodo}
                  title="Mostrar todo o período"
                >
                  <X size={12} /> Ver todos
                </button>
              )}
            </div>
          )}

          {/* Seletor de Aprovador para o Diretor Administrador */}
          {isMaster && aprovadores.length > 0 && (
            <div className={styles.seletorAprovadorWrapper} title="Filtrar relatório geral por aprovador específico">
              <Users size={14} style={{ color: 'var(--cor-destaque)', flexShrink: 0 }} />
              <select
                className={styles.seletorAprovadorSelect}
                value={filtroAprovador}
                onChange={(e) => onMudarFiltroAprovador ? onMudarFiltroAprovador(e.target.value) : null}
              >
                <option value="todos">Todos os Aprovadores (Relatório Geral)</option>
                {aprovadores.map(a => (
                  <option key={a.id || a.username} value={a.nome || a.username}>
                    {a.nome} (@{a.username})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {historicoFiltrado.length === 0 ? (
        <div className={styles.emptyState}>
          <div className={styles.emptyIconWrapper}>
            <FileQuestion size={32} />
          </div>
          <h3 className={styles.emptyTitle}>Nenhum registro encontrado</h3>
          <p className={styles.emptyDesc}>
            Não encontramos deliberações anteriores com os filtros e períodos selecionados.
          </p>
          {(termoBusca || filtroStatus !== 'todos' || periodoAtivo.modo !== 'todos' || (isMaster && filtroAprovador !== 'todos')) && (
            <button
              type="button"
              className={styles.btnResetFiltros}
              onClick={limparFiltros}
            >
              Redefinir Filtros de Pesquisa
            </button>
          )}
        </div>
      ) : (
        <div className={styles.cardsGrid}>
          {historicoFiltrado.map(req => {
            const aprovado = isAprovado(req);
            const isCotacao = req.tipoOrigem === 'COTACAO_COMPRAS';
            const itens = req.itens || req.itensCarrinho || [];
            const valorTotal = req.valorEstimado !== undefined && req.valorEstimado !== null && Number(req.valorEstimado) > 0
              ? Number(req.valorEstimado)
              : calcularBreakdownCotacaoRequisicao(req).totalGeral;
            const osKey = req.deliberacaoId || `${req.codigo || req.id}-${req.rodada || 1}-${req.status}`;
            const isExpandido = historicoExpandido === osKey;
            const bordaClasse = aprovado ? styles.bordaAprovado : styles.bordaRejeitado;

            const solicitanteNome = isCotacao
              ? (req.solicitante || 'Almoxarifado Central')
              : (req.solicitante || req.requisitante || 'Oficina');

            return (
              <div
                key={osKey}
                className={`${styles.histCardExecutivo} ${bordaClasse}`}
              >
                {/* CABEÇALHO COMPACTO DO CARD */}
                <CabecalhoCompactoDiretor
                  req={req}
                  isCotacao={isCotacao}
                  dataPrincipal={req.dataDeliberacao || req.dataCriacao || req.dataEnvio}
                  onClickHeader={() => setHistoricoExpandido(isExpandido ? null : osKey)}
                  statusBadge={
                    <span className={`${styles.statusPill} ${aprovado ? styles.aprovado : styles.rejeitado}`}>
                      {aprovado ? <Check size={12} /> : <X size={12} />}
                      {aprovado ? 'Autorizado' : 'Rejeitado'}
                    </span>
                  }
                  chipsAdicionais={
                    (req.totalRodadas > 1 ||
                      req.substituida_por_reabertura ||
                      req.requisicao_cancelada ||
                      (!aprovado && req.statusAtualRequisicao === 'AUTORIZADO' && !req.canceladaPeloCompras) ||
                      (!aprovado && req.statusAtualRequisicao === 'AGUARDANDO_AUTORIZACAO')) ? (
                      <>
                        {req.totalRodadas > 1 && (
                          <span className={styles.badgeRodada} title={`Deliberação da Rodada ${req.rodada} de um total de ${req.totalRodadas}`}>
                            Rodada {req.rodada}/{req.totalRodadas}
                          </span>
                        )}

                        {(req.substituida_por_reabertura || req.requisicao_cancelada) && (
                          <span className={styles.badgeSubstituida} style={req.canceladaPeloCompras ? { color: 'var(--cor-erro)', borderColor: 'var(--cor-erro)' } : undefined} title={req.requisicao_cancelada ? 'Requisição cancelada pela área de Compras após esta deliberação' : 'Autorização substituída: cotação reaberta pela área de Compras para ajustes'}>
                            {req.canceladaPeloCompras ? 'Cancelado pelo Compras' : (req.requisicao_cancelada ? 'Requisição Cancelada' : 'Substituída por Reabertura')}
                          </span>
                        )}

                        {!aprovado && req.statusAtualRequisicao === 'AUTORIZADO' && !req.canceladaPeloCompras && (
                          <span className={styles.badgeSubstituida} title="Esta cotação foi rejeitada nesta rodada, mas posteriormente renegociada e autorizada">
                            1ª Análise • Autorizada Posteriormente
                          </span>
                        )}

                        {!aprovado && req.statusAtualRequisicao === 'AGUARDANDO_AUTORIZACAO' && (
                          <span className={styles.badgeSubstituida} title="Esta cotação foi recusada nesta rodada e está sendo reavaliada em nova rodada">
                            Reenviada p/ Nova Análise
                          </span>
                        )}
                      </>
                    ) : null
                  }
                />

                {/* CORPO DO CARD */}
                <div className={styles.histCardMain}>
                  <div className={styles.histInfo}>
                    {!isCotacao && (
                      <>
                        <span className={styles.histNome}>{solicitanteNome}</span>
                        <div className={styles.histMetaRow}>
                          <span className={styles.histMetaItem}>
                            <Building2 size={13} color="#ea580c" />
                            {req.departamento || req.setor || 'GERAL'}
                          </span>
                        </div>
                      </>
                    )}

                    {req.diretorAprovador && (
                      <div className={styles.histMetaRow}>
                        <span className={styles.histMetaItem} style={{ color: aprovado ? '#15803d' : '#b91c1c' }}>
                          Deliberado por: <strong>{req.diretorAprovador}</strong>
                        </span>
                      </div>
                    )}

                    {req.canceladaPeloCompras && (
                      <div className={styles.histMotivoCompacto}>
                        <strong>Cancelado pelo Compras:</strong> "{req.motivoCancelamentoCompras}"{req.canceladoPorCompras ? ` (por ${req.canceladoPorCompras})` : ''}
                      </div>
                    )}

                    {!aprovado && req.motivoRejeicao && (
                      <div className={styles.histMotivoCompacto}>
                        <strong>Motivo da Recusa:</strong> "{req.motivoRejeicao}"
                      </div>
                    )}
                  </div>

                  <div className={styles.histValorEActionsWrapper}>
                    <div className={styles.histValorBlock}>
                      <span className={styles.histValorLabel}>
                        {isCotacao ? 'Investimento' : 'Valor Total'}
                      </span>
                      <span className={styles.histValor}>
                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valorTotal)}
                      </span>
                    </div>

                    <div className={styles.histCardActions}>
                      {isCotacao && (
                        <button
                          type="button"
                          onClick={() => imprimirParecerCotacao(req, { fornecedores })}
                          className={styles.btnPdfMini}
                          title="Visualizar Parecer Oficial em PDF"
                        >
                          <Printer size={14} />
                          <span>Parecer PDF</span>
                        </button>
                      )}

                      <button
                        type="button"
                        className={styles.btnVerDetalhes}
                        onClick={() => setHistoricoExpandido(isExpandido ? null : osKey)}
                        title="Ver detalhamento dos itens"
                      >
                        <span>{itens.length} {itens.length === 1 ? 'Item' : 'Itens'}</span>
                        {isExpandido ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </button>
                    </div>
                  </div>
                </div>

                {/* ITENS EXPANDIDOS DO HISTÓRICO */}
                {isExpandido && (() => {
                  const resumoFornHist = isCotacao ? calcularResumoFornecedoresHist(req) : [];
                  return (
                  <div className={styles.histItensArea}>
                    <div className={styles.histItensHeader}>
                      <p className={styles.histItensTitle}>Detalhamento dos Itens Solicitados</p>
                      {isCotacao && (
                        <span style={{ fontSize: '0.74rem', color: '#64748b' }}>
                          Protocolo REQ #{req.id}
                        </span>
                      )}
                    </div>

                    {isCotacao && (req.observacao_solicitante || req.observacoes || req.justificativa) && (
                      <div className={styles.parecerChefeBox} style={{ marginBottom: '10px' }}>
                        <div className={styles.parecerChefeTitle}>Justificativa da Requisição (Almoxarifado / Solicitante):</div>
                        <div className={styles.parecerBoxContent}>{req.observacao_solicitante || req.observacoes || req.justificativa}</div>
                      </div>
                    )}

                    {isCotacao && (req.observacao_envio_diretoria || (req.observacao && req.observacao !== (req.observacao_solicitante || req.observacoes || req.justificativa))) && (
                      <div className={styles.parecerCompradorBox}>
                        <div className={styles.parecerBoxTitle}>Parecer Comercial & Justificativa do Comprador:</div>
                        <div className={styles.parecerBoxContent}>{req.observacao_envio_diretoria || req.observacao}</div>
                      </div>
                    )}

                    <DetalhesCotacaoDiretor
                      req={req}
                      itens={itens}
                      isCotacao={isCotacao}
                      resumoFornecedores={resumoFornHist}
                      valorTotal={valorTotal}
                      obterCotacaoVencedora={(item) => obterCotacaoVencedoraHist(req, item)}
                      getNomeFornecedor={(cot, item) => getNomeFornecedorHist(item, cot)}
                      styles={styles}
                      totalLabel="Total"
                    />

                    {!aprovado && (req.motivoRejeicao || req.observacaoChefe) && (
                      <div className={styles.motivoRejeicaoBox}>
                        <strong>Motivo da Rejeição:</strong> {req.motivoRejeicao || req.observacaoChefe}
                      </div>
                    )}
                  </div>
                  );
                })()}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default HistoricoDiretor;

