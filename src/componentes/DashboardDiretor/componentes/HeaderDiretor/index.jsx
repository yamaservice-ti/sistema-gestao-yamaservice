import React from 'react';
import { Clock, CalendarCheck, CalendarX, DollarSign, ShieldAlert, Award, ChevronLeft, ChevronRight, Calendar } from 'lucide-react';
import styles from './HeaderDiretor.module.css';
import LogoYama from '../../../../assets/YAMASERVICE.jpeg';
import UserInfo from '../../../UserInfo';
import ThemeToggle from '../../../ThemeToggle';
import BotaoSair from '../../../BotaoSair';
import {
  criarFiltroPeriodoPadrao,
  hojeYYYYMMDDLocal,
  obterIntervaloPeriodo,
  obterLabelCardAprovado
} from '../../utils/periodoDiretoria';

const OPCOES_PERIODO = [
  { id: 'todos', label: 'Todos' },
  { id: 'hoje', label: 'Hoje' },
  { id: 'semana', label: 'Semana' },
  { id: 'mes', label: 'Mês' },
  { id: 'dia', label: 'Dia' }
];

const HeaderDiretor = ({
  acoesExtras = null, 
  isMaster = true,
  delegadoInfo = null,
  qtdAguardando = 0, 
  qtdAprovados = 0, 
  qtdRejeitados = 0, 
  totalAprovadoMes = 0,
  totalAprovadoPeriodo,
  filtroPeriodo,
  onMudarFiltroPeriodo
}) => {
  const isDelegado = !isMaster && delegadoInfo;
  const periodoAtual = filtroPeriodo || criarFiltroPeriodoPadrao();
  const modoAtual = periodoAtual.modo || 'todos';
  const intervaloPeriodo = obterIntervaloPeriodo(periodoAtual);
  const valorAprovadoExibido = totalAprovadoPeriodo !== undefined ? totalAprovadoPeriodo : totalAprovadoMes;

  const atualizarPeriodo = (patch) => {
    if (!onMudarFiltroPeriodo) return;
    onMudarFiltroPeriodo((prev) => {
      const base = prev || criarFiltroPeriodoPadrao();
      return typeof patch === 'function' ? patch(base) : { ...base, ...patch };
    });
  };

  const selecionarModo = (novoModo) => {
    atualizarPeriodo((prev) => ({
      ...prev,
      modo: novoModo,
      ...(novoModo === 'semana' && prev.modo !== 'semana' ? { offsetSemana: 0 } : {}),
      ...(novoModo === 'mes' && prev.modo !== 'mes' ? { offsetMes: 0 } : {}),
      ...(novoModo === 'dia' && !prev.dataEspecifica ? { dataEspecifica: hojeYYYYMMDDLocal() } : {})
    }));
  };

  const navegarPeriodo = (delta) => {
    if (modoAtual === 'semana') {
      atualizarPeriodo((prev) => ({
        ...prev,
        offsetSemana: (Number(prev.offsetSemana) || 0) + delta
      }));
    } else if (modoAtual === 'mes') {
      atualizarPeriodo((prev) => ({
        ...prev,
        offsetMes: (Number(prev.offsetMes) || 0) + delta
      }));
    }
  };

  return (
    <header className={styles.headerExecutive}>
      {/* TOPO: LOGO, TÍTULO E USUÁRIO */}
      <div className={styles.topBar}>
        <div className={styles.brandArea}>
          <div className={styles.logoWrapper}>
            <img src={LogoYama} alt="Kazunori Yamaguchi / Yamaservice" className={styles.logoImg} />
          </div>
          <div className={styles.titleArea}>
            <div className={styles.badgeAlcada}>
              <Award size={13} />
              <span>
                {isDelegado 
                  ? `ALÇADA DE APROVAÇÃO (PISO: ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(delegadoInfo.valor_minimo || 5000)})`
                  : 'ALÇADA EXECUTIVA (> R$ 5.000,00)'}
              </span>
            </div>
            <h1 className={styles.pageTitle}>
              {isDelegado ? `Mesa de Aprovação • ${delegadoInfo.nome}` : 'Mesa da Diretoria'}
            </h1>
            <p className={styles.pageSubtitle}>
              {isDelegado 
                ? `Alçada Executiva Autorizada • Deliberações sob seu crédito e limite configurados`
                : 'Painel Oficial de Homologação de Cotações, Pedidos & Ordens de Serviço'}
            </p>
          </div>
        </div>

        <div className={styles.userWrapper}>
          <UserInfo inline={true} />
          <div className={styles.userActions}>
            {acoesExtras}
            <div className={styles.themeToggleBox} title="Alternar Modo Escuro / Claro">
              <ThemeToggle isCollapsed={true} />
            </div>
            <BotaoSair variant="executive" />
          </div>
        </div>
      </div>

      {/* BARRA COMPACTA DE FILTRO DE PERÍODO */}
      <div className={styles.periodoFilterBar}>
        <div className={styles.periodoPillsRow} role="tablist" aria-label="Filtro de período">
          {OPCOES_PERIODO.map((op) => (
            <button
              key={op.id}
              type="button"
              role="tab"
              aria-selected={modoAtual === op.id}
              className={`${styles.periodoPillBtn} ${modoAtual === op.id ? styles.periodoPillBtnAtivo : ''}`}
              onClick={() => selecionarModo(op.id)}
            >
              {op.label}
            </button>
          ))}
        </div>

        {(modoAtual === 'semana' || modoAtual === 'mes') && (
          <div className={styles.periodoNavRow}>
            <button
              type="button"
              className={styles.periodoNavBtn}
              onClick={() => navegarPeriodo(-1)}
              aria-label={modoAtual === 'semana' ? 'Semana anterior' : 'Mês anterior'}
              title={modoAtual === 'semana' ? 'Semana anterior' : 'Mês anterior'}
            >
              <ChevronLeft size={18} />
            </button>
            <span className={styles.periodoNavLabel}>{intervaloPeriodo.label}</span>
            <button
              type="button"
              className={styles.periodoNavBtn}
              onClick={() => navegarPeriodo(1)}
              aria-label={modoAtual === 'semana' ? 'Próxima semana' : 'Próximo mês'}
              title={modoAtual === 'semana' ? 'Próxima semana' : 'Próximo mês'}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        )}

        {modoAtual === 'dia' && (
          <div className={styles.periodoDiaWrapper}>
            <Calendar size={16} className={styles.periodoDiaIcon} />
            <input
              type="date"
              className={styles.periodoDateInput}
              value={periodoAtual.dataEspecifica || hojeYYYYMMDDLocal()}
              onChange={(e) => atualizarPeriodo({ modo: 'dia', dataEspecifica: e.target.value || hojeYYYYMMDDLocal() })}
              aria-label="Selecionar dia específico"
            />
          </div>
        )}
      </div>

      {/* GRID DE CARDS DE MÉTRICAS */}
      <div className={styles.statsGrid}>
        
        {/* CARD 1: TOTAL APROVADO OU LIMITE MENSAL */}
        <div className={`${styles.statCard} ${styles.statGreen}`}>
          <div className={styles.statHeader}>
            <span className={styles.statLabel}>
              {isDelegado ? 'Limite Mensal' : obterLabelCardAprovado(modoAtual)}
            </span>
            <div className={`${styles.statIcon} ${styles.iconGreen}`}>
              <DollarSign size={15} />
            </div>
          </div>
          <div className={styles.statValueGreen}>
            {isDelegado
              ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(delegadoInfo.limite_mensal || 0)
              : new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(valorAprovadoExibido || 0)}
          </div>
          <span className={styles.statFootnote}>
            {isDelegado
              ? 'Crédito sob sua alçada'
              : (modoAtual === 'todos' ? 'Investimento liberado' : intervaloPeriodo.label)}
          </span>
        </div>

        {/* CARD 2: AGUARDANDO DELIBERAÇÃO OU CONSUMIDO NO MÊS */}
        {isDelegado ? (
          <div className={`${styles.statCard} ${styles.statOrange}`}>
            <div className={styles.statHeader}>
              <span className={styles.statLabel}>Aprovado no Mês</span>
              <div className={`${styles.statIcon} ${styles.iconOrange}`}>
                <DollarSign size={15} />
              </div>
            </div>
            <div className={styles.statValueOrange}>
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(delegadoInfo.totalAprovadoMes ?? delegadoInfo.gasto_mes_atual ?? 0)}
            </div>
            <span className={styles.statFootnote}>Consumido no ciclo atual</span>
          </div>
        ) : (
          <div className={`${styles.statCard} ${styles.statOrange}`}>
            <div className={styles.statHeader}>
              <span className={styles.statLabel}>Aguardando</span>
              <div className={`${styles.statIcon} ${styles.iconOrange}`}>
                <Clock size={15} />
              </div>
            </div>
            <div className={styles.statValueOrange}>
              {qtdAguardando || 0}
            </div>
            <span className={styles.statFootnote}>
              {qtdAguardando === 1 ? '1 pendência' : `${qtdAguardando} pendências`}
            </span>
          </div>
        )}

        {/* CARD 3: SALDO DISPONÍVEL (DELEGADO) OU AUTORIZADOS (MASTER) */}
        {isDelegado ? (
          <div className={`${styles.statCard} ${styles.statEmerald}`}>
            <div className={styles.statHeader}>
              <span className={styles.statLabel}>Saldo Disponível</span>
              <div className={`${styles.statIcon} ${styles.iconEmerald}`}>
                <ShieldAlert size={15} />
              </div>
            </div>
            <div className={styles.statValueEmerald}>
              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(delegadoInfo.saldoDisponivel ?? delegadoInfo.saldo_restante ?? delegadoInfo.limite_mensal ?? 0)}
            </div>
            <span className={styles.statFootnote}>Disponível para aprovar</span>
          </div>
        ) : (
          <div className={`${styles.statCard} ${styles.statEmerald}`}>
            <div className={styles.statHeader}>
              <span className={styles.statLabel}>Autorizados</span>
              <div className={`${styles.statIcon} ${styles.iconEmerald}`}>
                <CalendarCheck size={15} />
              </div>
            </div>
            <div className={styles.statValueEmerald}>
              {qtdAprovados || 0}
            </div>
            <span className={styles.statFootnote}>Homologados</span>
          </div>
        )}

        {/* CARD 4: PENDÊNCIAS NA FAIXA (DELEGADO) OU REJEITADOS (MASTER) */}
        {isDelegado ? (
          <div className={`${styles.statCard} ${styles.statRose}`}>
            <div className={styles.statHeader}>
              <span className={styles.statLabel}>Na sua Alçada</span>
              <div className={`${styles.statIcon} ${styles.iconRose}`}>
                <Clock size={15} />
              </div>
            </div>
            <div className={styles.statValueRose}>
              {qtdAguardando || 0}
            </div>
            <span className={styles.statFootnote}>
              {qtdAguardando === 1 ? '1 pendência' : `${qtdAguardando} pendências`}
            </span>
          </div>
        ) : (
          <div className={`${styles.statCard} ${styles.statRose}`}>
            <div className={styles.statHeader}>
              <span className={styles.statLabel}>Rejeitados</span>
              <div className={`${styles.statIcon} ${styles.iconRose}`}>
                <CalendarX size={15} />
              </div>
            </div>
            <div className={styles.statValueRose}>
              {qtdRejeitados || 0}
            </div>
            <span className={styles.statFootnote}>Recusados</span>
          </div>
        )}

      </div>
    </header>
  );
};

export default HeaderDiretor;

