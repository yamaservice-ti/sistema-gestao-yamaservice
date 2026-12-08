import React from 'react';
import {
  Filter,
  Sparkles,
  Building2,
  Calendar,
  X,
  Clock,
  RotateCcw,
  CheckCircle2,
  XCircle
} from 'lucide-react';
import styles from './BarraFiltrosCompras.module.css';

const ROTULOS_ETAPAS = {
  requisicoes: 'Fila de Requisições',
  concorrencia: 'Concorrência',
  orcamentos: 'Orçamentos',
  compras: 'Compras / Pedidos',
  entrada: 'Entrada no Estoque',
  arquivocotacoes: 'Arquivo de Cotações'
};

const BarraFiltrosCompras = ({
  filtroStatus = 'ATIVAS',
  setFiltroStatus,
  filtroOrigem = 'TODOS',
  setFiltroOrigem,
  filtroPeriodo = 'TODAS',
  setFiltroPeriodo,
  dataInicio = '',
  setDataInicio,
  dataFim = '',
  setDataFim,
  contadores = { total: 0, diretoria: 0, almoxarifado: 0, canceladas: 0, ativas: 0 },
  onLimparFiltros,
  etapaAtual = ''
}) => {
  const rotuloEtapa = filtroStatus === 'CANCELADAS'
    ? 'Histórico de Canceladas'
    : (ROTULOS_ETAPAS[etapaAtual] || 'Etapa Atual');

  // Verifica se há algum filtro não padrão aplicado
  const temFiltroAtivo =
    filtroStatus !== 'ATIVAS' ||
    filtroOrigem !== 'TODOS' ||
    filtroPeriodo !== 'TODAS' ||
    Boolean(dataInicio) ||
    Boolean(dataFim);

  const handleMudarPeriodo = (novoPeriodo) => {
    setFiltroPeriodo(novoPeriodo);
    // Se o usuário seleciona um período rápido pré-definido, limpa datas manuais
    if (novoPeriodo !== 'PERSONALIZADO') {
      if (setDataInicio) setDataInicio('');
      if (setDataFim) setDataFim('');
    }
  };

  const handleDataManualChange = (campo, valor) => {
    if (campo === 'inicio' && setDataInicio) {
      setDataInicio(valor);
    }
    if (campo === 'fim' && setDataFim) {
      setDataFim(valor);
    }
    setFiltroPeriodo('PERSONALIZADO');
  };

  return (
    <div className={styles.barraContainer}>
      <div className={styles.barraHeader}>
        <div className={styles.headerTitleWrapper}>
          <span className={styles.headerIcon}>
            <Filter size={18} />
          </span>
          <span className={styles.headerTitulo}>Filtrar Requisições & Cotações</span>
          <span className={styles.badgeEtapa}>{rotuloEtapa}</span>
        </div>

        {temFiltroAtivo && (
          <button
            type="button"
            className={styles.btnLimpar}
            onClick={onLimparFiltros}
            title="Redefinir todos os filtros para o padrão"
          >
            <RotateCcw size={13} />
            <span>Limpar Filtros</span>
          </button>
        )}
      </div>

      <div className={styles.filtrosLinha}>
        {/* 1. Grupo Filtro de Status (Ativas vs Canceladas) */}
        <div className={styles.grupoFiltro}>
          <span className={styles.labelFiltro}>Status:</span>
          <div className={styles.botoesGrupo}>
            <button
              type="button"
              className={`${styles.btnFiltro} ${filtroStatus === 'ATIVAS' ? `${styles.btnFiltroAtivo} ${styles.btnAtivasAtivo}` : ''}`}
              onClick={() => setFiltroStatus && setFiltroStatus('ATIVAS')}
              title="Exibir apenas requisições ativas na fila"
            >
              <CheckCircle2 size={14} />
              <span>Ativas</span>
              <span className={styles.badgeContador}>{contadores?.ativas ?? contadores?.total ?? 0}</span>
            </button>

            <button
              type="button"
              className={`${styles.btnFiltro} ${filtroStatus === 'CANCELADAS' ? `${styles.btnFiltroAtivo} ${styles.btnCanceladasAtivo}` : ''}`}
              onClick={() => setFiltroStatus && setFiltroStatus('CANCELADAS')}
              title="Exibir histórico de requisições canceladas"
            >
              <XCircle size={14} />
              <span>Canceladas</span>
              <span className={styles.badgeContador}>{contadores?.canceladas || 0}</span>
            </button>
          </div>
        </div>

        {/* 2. Grupo Filtro de Origem */}
        <div className={styles.grupoFiltro}>
          <span className={styles.labelFiltro}>Origem:</span>
          <div className={styles.botoesGrupo}>
            <button
              type="button"
              className={`${styles.btnFiltro} ${filtroOrigem === 'TODOS' ? styles.btnFiltroAtivo : ''}`}
              onClick={() => setFiltroOrigem('TODOS')}
              title="Todas as origens"
            >
              <span>Todas</span>
              <span className={styles.badgeContador}>{contadores?.total || 0}</span>
            </button>

            <button
              type="button"
              className={`${styles.btnFiltro} ${filtroOrigem === 'COMPRAS_DIRETORIA' ? `${styles.btnFiltroAtivo} ${styles.btnDiretoriaAtivo}` : ''}`}
              onClick={() => setFiltroOrigem('COMPRAS_DIRETORIA')}
            >
              <Sparkles size={14} />
              <span>Compras / Diretoria</span>
              <span className={styles.badgeContador}>{contadores?.diretoria || 0}</span>
            </button>

            <button
              type="button"
              className={`${styles.btnFiltro} ${filtroOrigem === 'ALMOXARIFADO' ? `${styles.btnFiltroAtivo} ${styles.btnAlmoxAtivo}` : ''}`}
              onClick={() => setFiltroOrigem('ALMOXARIFADO')}
            >
              <Building2 size={14} />
              <span>Almoxarifado</span>
              <span className={styles.badgeContador}>{contadores?.almoxarifado || 0}</span>
            </button>
          </div>
        </div>

        {/* 3. Grupo Filtro por Data / Período */}
        <div className={styles.grupoFiltro}>
          <span className={styles.labelFiltro}>Período:</span>
          <div className={styles.botoesGrupo}>
            <button
              type="button"
              className={`${styles.btnFiltro} ${filtroPeriodo === 'TODAS' && !dataInicio && !dataFim ? styles.btnFiltroAtivo : ''}`}
              onClick={() => handleMudarPeriodo('TODAS')}
              title="Todas as datas"
            >
              Todas
            </button>

            <button
              type="button"
              className={`${styles.btnFiltro} ${styles.btnSemanaDestaque} ${filtroPeriodo === 'SEMANA' ? `${styles.btnFiltroAtivo} ${styles.btnSemanaAtivo}` : ''}`}
              onClick={() => handleMudarPeriodo('SEMANA')}
              title="Requisições criadas nesta semana (Segunda a Domingo)"
            >
              <Calendar size={13} />
              <span>Semana</span>
            </button>

            <button
              type="button"
              className={`${styles.btnFiltro} ${filtroPeriodo === 'HOJE' ? styles.btnFiltroAtivo : ''}`}
              onClick={() => handleMudarPeriodo('HOJE')}
              title="Requisições de hoje"
            >
              <Clock size={13} />
              <span>Hoje</span>
            </button>

            <button
              type="button"
              className={`${styles.btnFiltro} ${filtroPeriodo === 'MES' ? styles.btnFiltroAtivo : ''}`}
              onClick={() => handleMudarPeriodo('MES')}
              title="Requisições deste mês"
            >
              <span>Mês</span>
            </button>
          </div>

          {/* Seletor Manual Compacto de Datas */}
          <div className={`${styles.seletorDatasManual} ${(dataInicio || dataFim) ? styles.seletorDatasAtivo : ''}`}>
            <Calendar size={12} className={styles.iconeCalendarioManual} />
            <input
              type="date"
              className={styles.inputData}
              value={dataInicio}
              onChange={(e) => handleDataManualChange('inicio', e.target.value)}
              title="Data inicial"
              aria-label="Data inicial"
            />
            <span className={styles.separadorDatas}>até</span>
            <input
              type="date"
              className={styles.inputData}
              value={dataFim}
              onChange={(e) => handleDataManualChange('fim', e.target.value)}
              title="Data final"
              aria-label="Data final"
            />
            {(dataInicio || dataFim) && (
              <button
                type="button"
                className={styles.btnLimparData}
                onClick={() => handleMudarPeriodo('TODAS')}
                title="Limpar período de datas"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default BarraFiltrosCompras;
