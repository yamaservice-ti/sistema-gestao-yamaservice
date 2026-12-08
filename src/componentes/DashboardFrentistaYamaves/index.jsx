import React, { useState, useEffect, useMemo } from 'react';
import {
  Fuel, Car, Calendar, Clock, CheckCircle2,
  Sparkles, Camera, Eye, X, Droplets,
  AlertTriangle, CalendarDays, Layers, Package, Zap, Wrench, Truck, PlusCircle
} from 'lucide-react';
import styles from '../DashboardMotorista/DashboardMotorista.module.css';
import logoYama from '../../assets/YAMASERVICE.jpeg';
import BotaoSair from '../BotaoSair';
import ThemeToggle from '../ThemeToggle';
import DashboardChatBoxCombustivel from '../DashboardOS/DashboardControleCombustivel/componentes/DashboardChatBoxCombustivel';
import { useNotification } from '../../contextos/NotificationContext';
import { isCentroCustoGerador, normalizarCodigoGGE, isTratorTRA, isEquipamentoHorimetro } from '../../utils/geradorHelper';

// Helpers universais de data local
const getHojeStr = () => {
  const d = new Date();
  const ano = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
};

const getMesAtualStr = () => {
  const d = new Date();
  const ano = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  return `${ano}-${mes}`;
};

const extrairDataStr = (rawDate) => {
  if (!rawDate) return '';
  if (typeof rawDate === 'string') {
    return rawDate.slice(0, 10);
  }
  const d = new Date(rawDate);
  if (isNaN(d.getTime())) return '';
  const ano = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
};

const calcularDiasAtras = (rawDate) => {
  const str = extrairDataStr(rawDate);
  if (!str) return 0;
  const dItem = new Date(str + 'T00:00:00');
  const dHoje = new Date(getHojeStr() + 'T00:00:00');
  const diffTime = dHoje - dItem;
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
  return diffDays > 0 ? diffDays : 0;
};

const DashboardFrentistaYamaves = () => {
  const [abastecimentos, setAbastecimentos] = useState([]);
  const [loading, setLoading] = useState(true);
  const { socket } = useNotification() || {};
  const [isChatAberto, setIsChatAberto] = useState(() => {
    try {
      return !!(sessionStorage.getItem('frentista_chat_sessao') || localStorage.getItem('frentista_chat_sessao'));
    } catch {
      return false;
    }
  });

  // Filtros de Pendentes e Concluídos
  const [filtroPendentes, setFiltroPendentes] = useState('hoje'); // 'hoje', 'atrasadas', 'mes', 'todos'
  const [mesPendentes, setMesPendentes] = useState(getMesAtualStr());

  const [filtroPeriodo, setFiltroPeriodo] = useState('hoje'); // 'hoje', 'semana', 'mes', 'todos'
  const [mesConcluidos, setMesConcluidos] = useState(getMesAtualStr());
  const [fotoZoom, setFotoZoom] = useState(null);

  // Usuário Frentista Logado
  const usuario = useMemo(() => {
    try {
      const saved = localStorage.getItem('almoxarifado_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  }, []);

  const nomeFrentista = usuario?.nome || usuario?.username || 'Frentista Yamaves';

  // Buscar histórico de abastecimentos do backend
  const fetchAbastecimentos = async (silencioso = false) => {
    try {
      if (!silencioso) setLoading(true);
      const res = await fetch(`/api/combustivel?_t=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setAbastecimentos(data);
        }
      }
    } catch (err) {
      console.error('Erro ao buscar dados de abastecimento:', err);
    } finally {
      if (!silencioso) setLoading(false);
    }
  };

  useEffect(() => {
    fetchAbastecimentos();

    // Sincronização em tempo real via WebSocket
    if (socket) {
      const onAtualizado = () => fetchAbastecimentos(true);
      socket.on('combustivel_atualizado', onAtualizado);
      return () => {
        socket.off('combustivel_atualizado', onAtualizado);
      };
    }
  }, [socket]);

  // Auto-refresh ao retornar para o app (mobile) e polling leve
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchAbastecimentos(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onVisibilityChange);

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchAbastecimentos(true);
      }
    }, 12000);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onVisibilityChange);
      clearInterval(interval);
    };
  }, []);

  // Início e fim da semana corrente (Segunda a Domingo)
  const { inicioSemana, fimSemana, periodoTexto } = useMemo(() => {
    const now = new Date();
    const day = now.getDay();
    // Segunda-feira como primeiro dia da semana
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const monday = new Date(now);
    monday.setDate(now.getDate() + diffToMonday);
    monday.setHours(0, 0, 0, 0);

    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    sunday.setHours(23, 59, 59, 999);

    const formataData = (d) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    const periodo = `${formataData(monday)} a ${formataData(sunday)}`;

    return { inicioSemana: monday, fimSemana: sunday, periodoTexto: periodo };
  }, []);

  // Filtra apenas os abastecimentos internos (Posto Yamaves e Bomba Almoxarifado)
  // que foram concluídos por ESTE usuário frentista logado!
  const meusAbastecimentos = useMemo(() => {
    if (!usuario) return [];

    const usuarioId = usuario.id ? String(usuario.id).trim() : null;
    const usuarioUsername = (usuario.username || '').toLowerCase().trim();
    const usuarioNome = (usuario.nome || '').toLowerCase().trim();

    // Se for administrador ou gestor, visualiza todos os abastecimentos concluídos dos postos internos (Yamaves e Almoxarifado) para auditoria e conferência
    if (usuario.role === 'admin' || usuario.role === 'administrador') {
      return abastecimentos.filter(r => {
        const statusOk = r.status === 'CONCLUÍDO' || r.status === 'ABASTECIDA';
        if (!statusOk) return false;
        const forn = (r.fornecedor || '').toUpperCase();
        return forn.includes('YAMAVES') || forn.includes('ALMOXARIFADO');
      }).sort((a, b) => {
        const dataA = new Date(a.data || a.data_hora || 0);
        const dataB = new Date(b.data || b.data_hora || 0);
        return dataB - dataA;
      });
    }

    return abastecimentos.filter(r => {
      const statusOk = r.status === 'CONCLUÍDO' || r.status === 'ABASTECIDA';
      if (!statusOk) return false;

      // Frentista é responsável pelo Posto Yamaves e Bomba Almoxarifado
      const forn = (r.fornecedor || '').toUpperCase();
      const isPostoInterno = forn.includes('YAMAVES') || forn.includes('ALMOXARIFADO');
      if (!isPostoInterno) return false;

      // 1. Por ID de frentista / usuário
      if (usuarioId) {
        if (r.frentista_id && String(r.frentista_id).trim() === usuarioId) return true;
        if (r.usuario_id && String(r.usuario_id).trim() === usuarioId) return true;
      }

      // 2. Por username
      if (usuarioUsername) {
        if (r.frentista_username && String(r.frentista_username).toLowerCase().trim() === usuarioUsername) return true;
        if (r.usuario_username && String(r.usuario_username).toLowerCase().trim() === usuarioUsername) return true;
      }

      // 3. Por correspondência de nome ou username em preenchido_por / frentista_nome / abastecido_por
      const preenchido = (r.preenchido_por || '').toLowerCase().trim();
      const abastecidoPor = (r.abastecido_por || '').toLowerCase().trim();
      const frentistaNome = (r.frentista_nome || '').toLowerCase().trim();

      if (usuarioNome) {
        if (frentistaNome && (frentistaNome.includes(usuarioNome) || usuarioNome.includes(frentistaNome))) return true;
        if (abastecidoPor && (abastecidoPor.includes(usuarioNome) || usuarioNome.includes(abastecidoPor))) return true;
        if (preenchido && preenchido.includes(usuarioNome)) return true;
      }

      if (usuarioUsername) {
        if (frentistaNome && frentistaNome.includes(usuarioUsername)) return true;
        if (abastecidoPor && abastecidoPor.includes(usuarioUsername)) return true;
        if (preenchido && preenchido.includes(usuarioUsername)) return true;
      }

      // Não exibe requisições concluídas por outros usuários
      return false;
    }).sort((a, b) => {
      const dataA = new Date(a.data || a.data_hora || 0);
      const dataB = new Date(b.data || b.data_hora || 0);
      return dataB - dataA;
    });
  }, [abastecimentos, usuario]);

  // Abastecimentos da semana
  // Todas as requisições pendentes do Posto Interno (sem corte de data)
  const todasPendentesInternas = useMemo(() => {
    return abastecimentos.filter(r => {
      const sLower = (r.status || '').toString().trim().toLowerCase().replace(/_/g, ' ');
      const isPending = sLower.includes('em andamento') || sLower.includes('aguardando abastecimento') || sLower === 'aberta';
      if (!isPending) return false;

      const forn = (r.fornecedor || '').toUpperCase();
      const isPostoInterno = forn.includes('YAMAVES') || forn.includes('ALMOXARIFADO');
      return isPostoInterno;
    }).sort((a, b) => {
      const dataA = new Date(a.data || a.data_hora || 0);
      const dataB = new Date(b.data || b.data_hora || 0);
      return dataB - dataA;
    });
  }, [abastecimentos]);

  // Contadores rápidos para as abas da fila
  const hojeStr = getHojeStr();
  const pendentesHojeCount = useMemo(() => {
    return todasPendentesInternas.filter(r => extrairDataStr(r.data || r.data_hora) === hojeStr).length;
  }, [todasPendentesInternas, hojeStr]);

  const pendentesAtrasadasCount = useMemo(() => {
    return todasPendentesInternas.filter(r => {
      const dataStr = extrairDataStr(r.data || r.data_hora);
      return dataStr && dataStr < hojeStr;
    }).length;
  }, [todasPendentesInternas, hojeStr]);

  // Lista de pendentes filtrada de acordo com a seleção (Hoje, Atrasadas, Mês ou Todas)
  const requisicoesPendentes = useMemo(() => {
    if (filtroPendentes === 'hoje') {
      return todasPendentesInternas.filter(r => extrairDataStr(r.data || r.data_hora) === hojeStr);
    }
    if (filtroPendentes === 'atrasadas') {
      return todasPendentesInternas.filter(r => {
        const dataStr = extrairDataStr(r.data || r.data_hora);
        return dataStr && dataStr < hojeStr;
      });
    }
    if (filtroPendentes === 'mes') {
      return todasPendentesInternas.filter(r => {
        const dataStr = extrairDataStr(r.data || r.data_hora);
        return dataStr && dataStr.startsWith(mesPendentes);
      });
    }
    return todasPendentesInternas; // 'todos'
  }, [todasPendentesInternas, filtroPendentes, hojeStr, mesPendentes]);

  // Itens concluídos exibidos de acordo com o filtro selecionado (Hoje, Esta Semana, Por Mês ou Todos)
  const itensExibidos = useMemo(() => {
    if (filtroPeriodo === 'hoje') {
      return meusAbastecimentos.filter(r => extrairDataStr(r.data || r.data_hora) === hojeStr);
    }
    if (filtroPeriodo === 'semana') {
      return meusAbastecimentos.filter(r => {
        const rawDate = r.data || r.data_hora;
        if (!rawDate) return false;
        const dataItem = new Date(rawDate);
        return dataItem >= inicioSemana && dataItem <= fimSemana;
      });
    }
    if (filtroPeriodo === 'mes') {
      return meusAbastecimentos.filter(r => {
        const dataStr = extrairDataStr(r.data || r.data_hora);
        return dataStr && dataStr.startsWith(mesConcluidos);
      });
    }
    return meusAbastecimentos; // 'todos'
  }, [meusAbastecimentos, filtroPeriodo, hojeStr, inicioSemana, fimSemana, mesConcluidos]);

  // KPIs dinâmicos recalculados para o período ativo
  const totalAbastecimentosPeriodo = itensExibidos.length;
  const { litrosDieselPeriodo, litrosArlaPeriodo, totalLitrosPeriodo } = useMemo(() => {
    let diesel = 0;
    let arla = 0;
    let total = 0;

    itensExibidos.forEach(curr => {
      const lit = parseFloat(curr.qtde || curr.litros) || 0;
      total += lit;

      const comb = ((curr.combustivel || curr.tipo_combustivel || curr.produto || '') + '').toUpperCase();
      if (comb.includes('ARLA')) {
        arla += lit;
      } else {
        diesel += lit;
      }
    });

    return {
      litrosDieselPeriodo: diesel,
      litrosArlaPeriodo: arla,
      totalLitrosPeriodo: total
    };
  }, [itensExibidos]);

  // Rótulos explicativos para o card de período
  const { labelPeriodo, subLabelPeriodo } = useMemo(() => {
    if (filtroPeriodo === 'hoje') {
      const d = new Date();
      return {
        labelPeriodo: 'Hoje',
        subLabelPeriodo: `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
      };
    }
    if (filtroPeriodo === 'semana') {
      return {
        labelPeriodo: 'Semana Atual',
        subLabelPeriodo: periodoTexto
      };
    }
    if (filtroPeriodo === 'mes') {
      const partes = mesConcluidos.split('-');
      const nomeMes = new Date(parseInt(partes[0]), parseInt(partes[1]) - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
      return {
        labelPeriodo: nomeMes.charAt(0).toUpperCase() + nomeMes.slice(1),
        subLabelPeriodo: `Mês de ${partes[1]}/${partes[0]}`
      };
    }
    return {
      labelPeriodo: 'Geral / Todos',
      subLabelPeriodo: 'Todo o histórico acumulado'
    };
  }, [filtroPeriodo, periodoTexto, mesConcluidos]);

  // Estado para passar requisição inicial para o chat
  const [reqParaChat, setReqParaChat] = useState(null);

  // Se o chat estiver aberto, exibe a interface do assistente em tempo real
  if (isChatAberto) {
    return (
      <DashboardChatBoxCombustivel
        corTema="laranja"
        isFrentistaProp={true}
        requisicaoInicial={reqParaChat}
        onClose={() => {
          try {
            sessionStorage.removeItem('frentista_chat_sessao');
            localStorage.removeItem('frentista_chat_sessao');
          } catch (e) { }
          setIsChatAberto(false);
          setReqParaChat(null);
        }}
        onSucesso={() => {
          try {
            sessionStorage.removeItem('frentista_chat_sessao');
            localStorage.removeItem('frentista_chat_sessao');
          } catch (e) { }
          setIsChatAberto(false);
          setReqParaChat(null);
          fetchAbastecimentos();
        }}
      />
    );
  }

  return (
    <div className={styles.container}>
      {/* Cabeçalho do Frentista Estilo Mobile App */}
      <header className={styles.header}>
        <div className={styles.headerTop}>
          <div className={styles.brandArea}>
            <img src={logoYama} alt="Yamaservice Logo" className={styles.logoImg} />
            <div className={styles.brandTitles}>
              <span className={styles.brandName}>YAMASERVICE</span>
              <span className={styles.brandSub}>Posto Yamaves & Almoxarifado</span>
            </div>
          </div>

          <div className={styles.headerActions}>
            <ThemeToggle isCollapsed={true} />
            <BotaoSair isCollapsed={true} inline={true} />
          </div>
        </div>

        <div className={styles.userProfileCard}>
          <div className={styles.userAvatar} style={{ backgroundColor: 'rgba(255, 107, 0, 0.2)', color: 'var(--cor-destaque)' }}>
            {(nomeFrentista || 'F').charAt(0).toUpperCase()}
          </div>
          <div className={styles.userInfo}>
            <span className={styles.userGreeting}>Olá,</span>
            <span className={styles.userName}>{nomeFrentista}</span>
          </div>
          <span className={styles.driverBadge}>
            <Fuel size={13} color="var(--cor-destaque)" />
            Frentista Yamaves
          </span>
        </div>
      </header>

      {/* Conteúdo Principal */}
      <main className={styles.mainContent}>
        {/* KPIs da Semana */}
        <div className={styles.kpiGrid}>
          {/* Card 1: Quantidade de Abastecimentos */}
          <div className={styles.kpiCard}>
            <div className={styles.kpiIconWrapper} style={{ backgroundColor: 'rgba(255, 107, 0, 0.15)', color: 'var(--cor-destaque)' }}>
              <CheckCircle2 size={22} />
            </div>
            <div className={styles.kpiInfo}>
              <span className={styles.kpiLabel}>Abastecimentos</span>
              <span className={styles.kpiValue}>{totalAbastecimentosPeriodo}</span>
              <span className={styles.kpiDetail}>
                {totalLitrosPeriodo > 0 ? `${totalLitrosPeriodo.toFixed(1)} L somados` : 'no período'}
              </span>
            </div>
          </div>

          {/* Card 2: Diesel no Período */}
          <div className={styles.kpiCard}>
            <div className={styles.kpiIconWrapper} style={{ backgroundColor: 'rgba(59, 130, 246, 0.15)', color: '#3b82f6' }}>
              <Fuel size={22} />
            </div>
            <div className={styles.kpiInfo}>
              <span className={styles.kpiLabel}>Diesel</span>
              <span className={styles.kpiValue}>{litrosDieselPeriodo.toFixed(1)} L</span>
              <span className={styles.kpiDetail}>no período</span>
            </div>
          </div>

          {/* Card 3: Arla Redux no Período */}
          <div className={styles.kpiCard}>
            <div className={styles.kpiIconWrapper} style={{ backgroundColor: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b' }}>
              <Droplets size={22} />
            </div>
            <div className={styles.kpiInfo}>
              <span className={styles.kpiLabel}>Arla Redux</span>
              <span className={styles.kpiValue}>{litrosArlaPeriodo.toFixed(1)} L</span>
              <span className={styles.kpiDetail}>no período</span>
            </div>
          </div>

          {/* Card 4: Período de Referência */}
          <div className={styles.kpiCard}>
            <div className={styles.kpiIconWrapper} style={{ backgroundColor: 'rgba(255, 255, 255, 0.1)', color: 'var(--cor-texto-principal)', border: '1px solid var(--cor-borda-cartao)' }}>
              <Calendar size={22} />
            </div>
            <div className={styles.kpiInfo}>
              <span className={styles.kpiLabel}>Período Ativo</span>
              <span className={styles.kpiValue} style={{ fontSize: '0.92rem', marginTop: '4px' }}>{labelPeriodo}</span>
              <span className={styles.kpiDetail}>{subLabelPeriodo}</span>
            </div>
          </div>
        </div>

        {/* Seção: Requisições Pendentes (Aguardando Abastecimento) */}
        {todasPendentesInternas.length > 0 && (
          <div className={styles.reportSection} style={{ marginBottom: '20px', border: '1.5px solid rgba(255, 107, 0, 0.35)' }}>
            <div className={styles.reportHeader}>
              <div className={styles.reportTitle}>
                <h3 style={{ color: 'var(--cor-destaque)' }}>Fila de Abastecimento Interno</h3>
                <span className={styles.reportCountBadge} style={{ backgroundColor: 'rgba(255, 107, 0, 0.15)', color: 'var(--cor-destaque)', border: '1px solid rgba(255, 107, 0, 0.3)' }}>
                  {requisicoesPendentes.length} {requisicoesPendentes.length === 1 ? 'veículo na fila' : 'veículos na fila'}
                </span>
              </div>

              {/* Controles de Filtro das Pendentes */}
              <div className={styles.filterBtns}>
                <button
                  type="button"
                  className={`${styles.filterBtn} ${filtroPendentes === 'hoje' ? styles.filterBtnActive : ''}`}
                  onClick={() => setFiltroPendentes('hoje')}
                  title="Mostrar apenas requisições geradas hoje"
                >
                  <Calendar size={13} />
                  Hoje ({pendentesHojeCount})
                </button>

                {pendentesAtrasadasCount > 0 && (
                  <button
                    type="button"
                    className={`${styles.filterBtn} ${styles.filterBtnAlert} ${filtroPendentes === 'atrasadas' ? styles.filterBtnActive : ''}`}
                    onClick={() => setFiltroPendentes('atrasadas')}
                    title="Mostrar pendências de dias anteriores"
                  >
                    <AlertTriangle size={13} />
                    Atrasadas ({pendentesAtrasadasCount})
                  </button>
                )}

                <button
                  type="button"
                  className={`${styles.filterBtn} ${filtroPendentes === 'mes' ? styles.filterBtnActive : ''}`}
                  onClick={() => setFiltroPendentes('mes')}
                  title="Filtrar pendências por mês"
                >
                  <CalendarDays size={13} />
                  Mês
                </button>

                {filtroPendentes === 'mes' && (
                  <input
                    type="month"
                    className={styles.monthInput}
                    value={mesPendentes}
                    onChange={e => setMesPendentes(e.target.value)}
                  />
                )}

                <button
                  type="button"
                  className={`${styles.filterBtn} ${filtroPendentes === 'todos' ? styles.filterBtnActive : ''}`}
                  onClick={() => setFiltroPendentes('todos')}
                  title="Ver todas as requisições pendentes sem filtro de data"
                >
                  <Layers size={13} />
                  Ver Todas ({todasPendentesInternas.length})
                </button>
              </div>
            </div>

            {requisicoesPendentes.length === 0 ? (
              <div className={styles.emptyState} style={{ padding: '24px 16px' }}>
                <CheckCircle2 size={36} color="var(--cor-sucesso)" />
                <p style={{ marginTop: '8px' }}>
                  {filtroPendentes === 'hoje'
                    ? 'Nenhuma requisição gerada para hoje na fila.'
                    : filtroPendentes === 'atrasadas'
                    ? 'Excelente! Não há nenhuma requisição atrasada pendente.'
                    : 'Nenhuma requisição pendente encontrada para este período.'}
                </p>
                {todasPendentesInternas.length > 0 && filtroPendentes !== 'todos' && (
                  <button
                    type="button"
                    className={styles.btnIniciar}
                    style={{ padding: '8px 16px', fontSize: '0.82rem', marginTop: '8px', width: 'auto' }}
                    onClick={() => setFiltroPendentes('todos')}
                  >
                    Ver todas as {todasPendentesInternas.length} pendências gerais
                  </button>
                )}
              </div>
            ) : (
              <div className={styles.fuelList}>
                {requisicoesPendentes.map(item => {
                  const rawDate = item.data || item.data_hora;
                  const dataFormatada = rawDate
                    ? new Date(rawDate).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })
                    : '-';
                  const diasAtras = calcularDiasAtras(rawDate);

                  const isCarote = item.modalidadeEntrega === 'CAROTE' || (item.veiculo || '').toUpperCase().includes('CAROTE');
                  const isGerador = isCentroCustoGerador(item.veiculo) || isCentroCustoGerador(item.equipamento_codigo);
                  const isTrator = isTratorTRA(item.veiculo) || isTratorTRA(item.equipamento_codigo);

                  return (
                    <div key={item.id} className={styles.fuelCard} style={{ borderColor: isCarote ? 'rgba(255, 107, 0, 0.45)' : diasAtras > 0 ? 'rgba(245, 158, 11, 0.4)' : 'rgba(255, 107, 0, 0.2)' }}>
                      <div className={styles.cardTopRow}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span className={styles.plateBadge} style={{
                            backgroundColor: isCarote ? 'rgba(255, 107, 0, 0.18)' : isGerador ? 'rgba(234, 179, 8, 0.15)' : isTrator ? 'rgba(59, 130, 246, 0.15)' : 'rgba(255, 107, 0, 0.1)',
                            color: isCarote ? 'var(--cor-destaque)' : isGerador ? '#ca8a04' : isTrator ? '#2563eb' : 'var(--cor-destaque)',
                            borderColor: isCarote ? 'rgba(255, 107, 0, 0.4)' : isGerador ? 'rgba(234, 179, 8, 0.3)' : isTrator ? 'rgba(59, 130, 246, 0.3)' : 'rgba(255, 107, 0, 0.3)'
                          }}>
                            {isCarote ? (
                              <Package size={15} color="var(--cor-destaque)" />
                            ) : isGerador ? (
                              <Zap size={15} color="#ca8a04" />
                            ) : isTrator ? (
                              <Wrench size={15} color="#2563eb" />
                            ) : (
                              <Truck size={15} color="var(--cor-destaque)" />
                            )}
                            {item.veiculo || item.uConsu || item.placa || 'Sem Placa'}
                          </span>

                          {isCarote && (
                            <span style={{
                              padding: '2px 8px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(255, 107, 0, 0.15)',
                              color: 'var(--cor-destaque)',
                              fontWeight: 700,
                              fontSize: '0.72rem',
                              border: '1px solid rgba(255, 107, 0, 0.3)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}>
                              <Package size={12} /> CAROTE
                            </span>
                          )}

                          {!isCarote && isGerador && (
                            <span style={{
                              padding: '2px 8px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(234, 179, 8, 0.15)',
                              color: '#ca8a04',
                              fontWeight: 700,
                              fontSize: '0.72rem',
                              border: '1px solid rgba(234, 179, 8, 0.3)'
                            }}>
                              GERADOR GGE
                            </span>
                          )}

                          {!isCarote && isTrator && (
                            <span style={{
                              padding: '2px 8px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(59, 130, 246, 0.15)',
                              color: '#2563eb',
                              fontWeight: 700,
                              fontSize: '0.72rem',
                              border: '1px solid rgba(59, 130, 246, 0.3)'
                            }}>
                              TRATOR TRA
                            </span>
                          )}

                          {diasAtras > 0 && (
                            <span className={styles.badgeAtrasada} title="Esta requisição foi aberta em data anterior">
                              <AlertTriangle size={12} />
                              Atrasada ({diasAtras} {diasAtras === 1 ? 'dia' : 'dias'} atrás)
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <span className={styles.cardDate}>
                            <Clock size={13} /> {dataFormatada}
                          </span>
                          <span className={styles.statusConcluido} style={{ backgroundColor: 'rgba(255, 107, 0, 0.15)', color: 'var(--cor-destaque)', borderColor: 'rgba(255, 107, 0, 0.3)' }}>
                            <Clock size={12} /> Em andamento
                          </span>
                        </div>
                      </div>

                      <div className={styles.cardDetailsGrid}>
                        <div className={styles.detailItem}>
                          <span className={styles.detailLabel}>Nº Requisição</span>
                          <span className={styles.detailValue} style={{ fontWeight: 'bold' }}>#{item.numeroRequisicao}</span>
                        </div>
                        <div className={styles.detailItem}>
                          <span className={styles.detailLabel}>Requisitante</span>
                          <span className={styles.detailValue}>{item.requisitante || item.motorista || 'Não informado'}</span>
                        </div>
                        {item.granja && (
                          <div className={styles.detailItem}>
                            <span className={styles.detailLabel}>Granja / Local</span>
                            <span className={styles.detailValue} style={{ color: 'var(--cor-destaque)', fontWeight: 600 }}>{item.granja}</span>
                          </div>
                        )}
                        <div className={styles.detailItem}>
                          <span className={styles.detailLabel}>Combustível</span>
                          <span className={styles.detailValue}>{item.combustivel || item.tipo_combustivel || 'DIESEL'}</span>
                        </div>
                        <div className={styles.detailItem}>
                          <span className={styles.detailLabel}>Litros Estimados</span>
                          <span className={styles.detailValue}>{item.qtde ? `${item.qtde} L` : 'Completar'}</span>
                        </div>
                      </div>

                      <div className={styles.cardFooter} style={{ justifyContent: 'flex-end', borderTop: '1px solid rgba(255, 107, 0, 0.1)' }}>
                        <button
                          type="button"
                          className={styles.btnIniciar}
                          style={{ padding: '8px 16px', fontSize: '0.85rem', boxShadow: '0 2px 8px rgba(255, 107, 0, 0.3)' }}
                          onClick={() => {
                            setReqParaChat(item);
                            setIsChatAberto(true);
                          }}
                        >
                          {isCarote ? <Package size={16} /> : <Fuel size={16} />}
                          {isCarote ? 'Abastecer Carote' : 'Lançar Abastecimento'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Card Hero: Botão de Lançar Abastecimento quando não houver fila */}
        {todasPendentesInternas.length === 0 && (
          <div className={styles.heroCard}>
            <div className={styles.heroIcon}>
              <Fuel size={28} />
            </div>
            <div className={styles.heroText}>
              <h3>Abastecimento Interno • Posto Yamaves</h3>
              <p>
                Inicie o assistente para registrar abastecimentos da frota, tratores, geradores ou carotes nas bombas internas da empresa.
              </p>
            </div>
            <button
              type="button"
              className={styles.btnIniciar}
              onClick={() => {
                setReqParaChat(null);
                setIsChatAberto(true);
              }}
              title="Clique para lançar um abastecimento interno"
            >
              <PlusCircle size={22} />
              Lançar Abastecimento
            </button>
          </div>
        )}

        {/* Atalho caso haja fila de pendentes mas chegue um veículo avulso, trator ou carote */}
        {todasPendentesInternas.length > 0 && (
          <div className={styles.outroAbastecimentoCard}>
            <span className={styles.outroAbastecimentoTexto}>Precisa abastecer outro veículo, gerador ou carote avulso?</span>
            <button
              type="button"
              className={styles.btnIniciarOutro}
              onClick={() => {
                setReqParaChat(null);
                setIsChatAberto(true);
              }}
              title="Lançar abastecimento interno avulso"
            >
              <PlusCircle size={15} />
              Iniciar Avulso
            </button>
          </div>
        )}

        {/* Relatório de Abastecimentos Concluídos */}
        <div className={styles.reportSection}>
          <div className={styles.reportHeader}>
            <div className={styles.reportTitle}>
              <h3>Meus Abastecimentos Concluídos</h3>
              <span className={styles.reportCountBadge}>
                {itensExibidos.length} {itensExibidos.length === 1 ? 'abastecimento' : 'abastecimentos'}
              </span>
            </div>

            {/* Barra de Filtros Concluídos Touch-Friendly */}
            <div className={styles.filterBtns}>
              <button
                type="button"
                className={`${styles.filterBtn} ${filtroPeriodo === 'hoje' ? styles.filterBtnActive : ''}`}
                onClick={() => setFiltroPeriodo('hoje')}
              >
                <Calendar size={13} />
                Hoje
              </button>
              <button
                type="button"
                className={`${styles.filterBtn} ${filtroPeriodo === 'semana' ? styles.filterBtnActive : ''}`}
                onClick={() => setFiltroPeriodo('semana')}
              >
                <CalendarDays size={13} />
                Esta Semana
              </button>
              <button
                type="button"
                className={`${styles.filterBtn} ${filtroPeriodo === 'mes' ? styles.filterBtnActive : ''}`}
                onClick={() => setFiltroPeriodo('mes')}
              >
                <Clock size={13} />
                Por Mês
              </button>
              {filtroPeriodo === 'mes' && (
                <input
                  type="month"
                  className={styles.monthInput}
                  value={mesConcluidos}
                  onChange={e => setMesConcluidos(e.target.value)}
                />
              )}
              <button
                type="button"
                className={`${styles.filterBtn} ${filtroPeriodo === 'todos' ? styles.filterBtnActive : ''}`}
                onClick={() => setFiltroPeriodo('todos')}
              >
                <Layers size={13} />
                Ver Todos ({meusAbastecimentos.length})
              </button>
            </div>
          </div>

          {/* Listagem de Abastecimentos */}
          {loading ? (
            <div className={styles.emptyState}>
              <p>Carregando histórico dos seus abastecimentos...</p>
            </div>
          ) : itensExibidos.length === 0 ? (
            <div className={styles.emptyState}>
              <Fuel size={36} color="var(--cor-texto-secundario)" />
              <p className={styles.emptyTitle}>
                {filtroPeriodo === 'hoje'
                  ? 'Nenhum abastecimento interno concluído hoje.'
                  : filtroPeriodo === 'semana'
                    ? 'Nenhum abastecimento interno concluído nesta semana.'
                    : filtroPeriodo === 'mes'
                      ? 'Nenhum abastecimento interno concluído neste mês.'
                      : 'Nenhum abastecimento interno concluído por você foi encontrado.'}
              </p>

              {meusAbastecimentos.length > 0 && filtroPeriodo !== 'todos' ? (
                <div className={styles.emptyHistoryHint}>
                  <span>Você tem <strong>{meusAbastecimentos.length}</strong> {meusAbastecimentos.length === 1 ? 'abastecimento registrado' : 'abastecimentos registrados'} no histórico geral.</span>
                  <button
                    type="button"
                    className={styles.linkHistorico}
                    onClick={() => setFiltroPeriodo('todos')}
                  >
                    <Layers size={14} />
                    Ver histórico completo ({meusAbastecimentos.length})
                  </button>
                </div>
              ) : meusAbastecimentos.length === 0 ? (
                <p className={styles.emptySubtext}>
                  Seus abastecimentos concluídos no Posto Yamaves e Almoxarifado aparecerão listados aqui.
                </p>
              ) : null}
            </div>
          ) : (
            <div className={styles.fuelList}>
              {itensExibidos.map(item => {
                const rawDate = item.data || item.data_hora;
                const dataFormatada = rawDate
                  ? new Date(rawDate).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })
                  : '-';
                const foto = item.fotoVisor || item.fotoNota || item.foto || item.fotoComprovante;

                const isCarote = item.modalidadeEntrega === 'CAROTE' || (item.veiculo || '').toUpperCase().includes('CAROTE');
                const isGerador = isCentroCustoGerador(item.veiculo) || isCentroCustoGerador(item.equipamento_codigo);
                const isTrator = isTratorTRA(item.veiculo) || isTratorTRA(item.equipamento_codigo);
                const isHorimetro = isCarote || isGerador || isTrator || isEquipamentoHorimetro(item.veiculo);

                return (
                  <div key={item.id} className={styles.fuelCard}>
                    {/* Top row: Placa, Data e Status */}
                    <div className={styles.cardTopRow}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span className={styles.plateBadge} style={{
                          backgroundColor: isCarote ? 'rgba(255, 107, 0, 0.18)' : isGerador ? 'rgba(234, 179, 8, 0.15)' : isTrator ? 'rgba(59, 130, 246, 0.15)' : 'rgba(255, 107, 0, 0.1)',
                          color: isCarote ? 'var(--cor-destaque)' : isGerador ? '#ca8a04' : isTrator ? '#2563eb' : 'var(--cor-destaque)',
                          borderColor: isCarote ? 'rgba(255, 107, 0, 0.4)' : isGerador ? 'rgba(234, 179, 8, 0.3)' : isTrator ? 'rgba(59, 130, 246, 0.3)' : 'rgba(255, 107, 0, 0.3)'
                        }}>
                          {isCarote ? (
                            <Package size={15} color="var(--cor-destaque)" />
                          ) : isGerador ? (
                            <Zap size={15} color="#ca8a04" />
                          ) : isTrator ? (
                            <Wrench size={15} color="#2563eb" />
                          ) : (
                            <Truck size={15} color="var(--cor-destaque)" />
                          )}
                          {item.veiculo || item.uConsu || item.placa || 'Sem Placa'}
                        </span>

                        {isCarote && (
                          <span style={{
                            padding: '2px 8px',
                            borderRadius: '6px',
                            backgroundColor: 'rgba(255, 107, 0, 0.15)',
                            color: 'var(--cor-destaque)',
                            fontWeight: 700,
                            fontSize: '0.72rem',
                            border: '1px solid rgba(255, 107, 0, 0.3)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}>
                            <Package size={12} /> CAROTE
                          </span>
                        )}

                        {!isCarote && isGerador && (
                          <span style={{
                            padding: '2px 8px',
                            borderRadius: '6px',
                            backgroundColor: 'rgba(234, 179, 8, 0.15)',
                            color: '#ca8a04',
                            fontWeight: 700,
                            fontSize: '0.72rem',
                            border: '1px solid rgba(234, 179, 8, 0.3)'
                          }}>
                            GERADOR GGE
                          </span>
                        )}

                        {!isCarote && isTrator && (
                          <span style={{
                            padding: '2px 8px',
                            borderRadius: '6px',
                            backgroundColor: 'rgba(59, 130, 246, 0.15)',
                            color: '#2563eb',
                            fontWeight: 700,
                            fontSize: '0.72rem',
                            border: '1px solid rgba(59, 130, 246, 0.3)'
                          }}>
                            TRATOR TRA
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span className={styles.cardDate}>
                          <Clock size={13} /> {dataFormatada}
                        </span>
                        <span className={styles.statusConcluido}>
                          <CheckCircle2 size={12} /> Concluído
                        </span>
                      </div>
                    </div>

                    {/* Grid de detalhes */}
                    <div className={styles.cardDetailsGrid}>
                      <div className={styles.detailItem}>
                        <span className={styles.detailLabel}>Posto / Origem</span>
                        <span className={styles.detailValue} style={{ color: 'var(--cor-destaque)' }}>
                          {item.fornecedor || 'Posto Yamaves'}
                        </span>
                      </div>
                      <div className={styles.detailItem}>
                        <span className={styles.detailLabel}>Motorista / Requisitante</span>
                        <span className={styles.detailValue}>{item.motorista || item.requisitante || 'Não informado'}</span>
                      </div>
                      {item.granja && (
                        <div className={styles.detailItem}>
                          <span className={styles.detailLabel}>Granja / Local</span>
                          <span className={styles.detailValue} style={{ color: 'var(--cor-destaque)', fontWeight: 600 }}>{item.granja}</span>
                        </div>
                      )}
                      <div className={styles.detailItem}>
                        <span className={styles.detailLabel}>Atendido Por</span>
                        <span className={styles.detailValue} style={{ fontWeight: 600 }}>
                          {item.frentista_nome || item.preenchido_por || nomeFrentista}
                        </span>
                      </div>
                      <div className={styles.detailItem}>
                        <span className={styles.detailLabel}>Combustível</span>
                        <span className={styles.detailValue}>{item.combustivel || item.tipo_combustivel || 'DIESEL'}</span>
                      </div>
                      <div className={styles.detailItem}>
                        <span className={styles.detailLabel}>Quantidade</span>
                        <span className={styles.detailValue} style={{ color: 'var(--cor-destaque)' }}>
                          {item.qtde || item.litros ? `${item.qtde || item.litros} L` : '-'}
                        </span>
                      </div>
                      <div className={styles.detailItem}>
                        <span className={styles.detailLabel}>{isHorimetro ? 'Horímetro' : 'KM do Veículo'}</span>
                        <span className={styles.detailValue}>
                          {item.km || item.km_abastecimento ? `${item.km || item.km_abastecimento} ${isHorimetro ? 'hrs' : 'km'}` : '-'}
                        </span>
                      </div>
                    </div>

                    {/* Rodapé do Card: Cupom e Foto */}
                    <div className={styles.cardFooter}>
                      <span className={styles.cupomInfo}>
                        Comprovante / Cupom: <strong>{item.cupom || 'N/I'}</strong>
                        {item.numeroRequisicao && (
                          <span style={{ marginLeft: '8px', opacity: 0.7 }}>
                            (Req. #{item.numeroRequisicao})
                          </span>
                        )}
                      </span>

                      {foto ? (
                        <button
                          type="button"
                          className={styles.photoThumbnail}
                          onClick={() => setFotoZoom(foto)}
                          title="Clique para ver a foto do comprovante em tamanho real"
                        >
                          <img src={foto} alt="Comprovante" className={styles.thumbImg} />
                          <Camera size={13} />
                          <span>Ver Foto</span>
                        </button>
                      ) : (
                        <span style={{ fontSize: '0.75rem', color: 'var(--cor-texto-secundario)', opacity: 0.6 }}>
                          Sem foto anexada
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

      </main>

      {/* Modal de Zoom da Foto */}
      {fotoZoom && (
        <div className={styles.zoomOverlay} onClick={() => setFotoZoom(null)}>
          <button
            type="button"
            className={styles.zoomCloseBtn}
            onClick={() => setFotoZoom(null)}
          >
            <X size={24} />
          </button>
          <img src={fotoZoom} alt="Comprovante Ampliado" className={styles.zoomImg} />
        </div>
      )}
    </div>
  );
};

export default DashboardFrentistaYamaves;
