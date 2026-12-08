import React, { useState, useEffect, useMemo } from 'react';
import {
  Fuel, Car, Calendar, Clock, CheckCircle2, ChevronRight,
  Sparkles, Camera, Eye, X, PlusCircle, Award, Droplets,
  AlertTriangle, CalendarDays, Layers
} from 'lucide-react';
import styles from './DashboardMotorista.module.css';
import logoYama from '../../assets/YAMASERVICE.jpeg';
import BotaoSair from '../BotaoSair';
import ThemeToggle from '../ThemeToggle';
import DashboardChatBoxCombustivel from '../DashboardOS/DashboardControleCombustivel/componentes/DashboardChatBoxCombustivel';
import { useNotification } from '../../contextos/NotificationContext';
import { isTratorTRA } from '../../utils/geradorHelper';

// Helpers de data no fuso local (YYYY-MM-DD)
const getHojeStr = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getMesAtualStr = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
};

const extrairDataStr = (raw) => {
  if (!raw) return '';
  if (typeof raw === 'string' && raw.includes('T')) return raw.split('T')[0];
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.substring(0, 10);
  try {
    const d = new Date(raw);
    if (isNaN(d.getTime())) return '';
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  } catch {
    return '';
  }
};

const calcularDiasAtras = (rawDate) => {
  const dtStr = extrairDataStr(rawDate);
  if (!dtStr) return 0;
  const hojeStr = getHojeStr();
  if (dtStr >= hojeStr) return 0;
  const d1 = new Date(`${dtStr}T00:00:00`);
  const d2 = new Date(`${hojeStr}T00:00:00`);
  const diffTime = d2.getTime() - d1.getTime();
  return Math.max(0, Math.floor(diffTime / (1000 * 60 * 60 * 24)));
};

// Helper de normalização rigorosa de texto para comparação de nomes (remove acentos, múltiplos espaços e põe em minúsculas)
const normalizarTexto = (str) => {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
};

// Verifica com máxima precisão se uma requisição pertence a um motorista específico (evita falsos positivos com sobrenomes parciais)
const pertenceAoMotorista = (r, usuario) => {
  if (!usuario) return false;
  if (usuario.role === 'admin' || usuario.role === 'administrador') return true;

  // 1. Por código oficial da Omie (se ambos possuírem, é o identificador mestre)
  if (usuario.codigo_omie && (r.motorista_codigo_omie || r.codigo_omie)) {
    const codReq = String(r.motorista_codigo_omie || r.codigo_omie).trim();
    const codUser = String(usuario.codigo_omie).trim();
    if (codReq && codUser && codReq === codUser) {
      return true;
    }
  }

  // 2. Por ID de usuário se houver vínculo direto
  if (usuario.id && r.usuario_id && String(r.usuario_id) === String(usuario.id)) {
    return true;
  }

  // 3. Por username exato (NUNCA .includes() para evitar colisões com sobrenomes)
  if (usuario.username) {
    const uName = usuario.username.toLowerCase().trim();
    const rUser = (r.usuario_username || '').toLowerCase().trim();
    if (rUser && rUser === uName) {
      return true;
    }
  }

  // 4. Por correspondência do Nome Completo
  const nomeUsuario = normalizarTexto(usuario.nome);
  const nomeRequisitante = normalizarTexto(r.requisitante || r.motorista);

  if (nomeUsuario && nomeRequisitante) {
    // 4.1 Match exato 100%
    if (nomeUsuario === nomeRequisitante) {
      return true;
    }

    // 4.2 Se um nome for abreviação ou composto (ex: "JOSE HENRIQUE" vs "JOSE HENRIQUE SERRAO RAMOS"),
    // exige que o PRIMEIRO e o ÚLTIMO nome coincidam obrigatoriamente
    const partesUser = nomeUsuario.split(' ').filter(Boolean);
    const partesReq = nomeRequisitante.split(' ').filter(Boolean);

    if (partesUser.length >= 2 && partesReq.length >= 2) {
      const primeiroIgual = partesUser[0] === partesReq[0];
      const ultimoIgual = partesUser[partesUser.length - 1] === partesReq[partesReq.length - 1];
      if (primeiroIgual && ultimoIgual) {
        return true;
      }
    }
  }

  return false;
};

const DashboardMotorista = () => {
  const [abastecimentos, setAbastecimentos] = useState([]);
  const [loading, setLoading] = useState(true);
  const { socket } = useNotification() || {};
  const [isChatAberto, setIsChatAberto] = useState(() => {
    try {
      return !!(sessionStorage.getItem('motorista_chat_sessao') || localStorage.getItem('motorista_chat_sessao'));
    } catch {
      return false;
    }
  });
  const [reqParaChat, setReqParaChat] = useState(null);

  // Filtros de Período para Abastecimentos Concluídos
  const [filtroPeriodo, setFiltroPeriodo] = useState('hoje'); // 'hoje', 'semana', 'mes', 'todos'
  const [mesConcluidos, setMesConcluidos] = useState(getMesAtualStr());

  // Filtros para Requisições Pendentes (Fila do Posto Oriente)
  const [filtroPendentes, setFiltroPendentes] = useState('hoje'); // 'hoje', 'atrasadas', 'mes', 'todos'
  const [mesPendentes, setMesPendentes] = useState(getMesAtualStr());

  const [fotoZoom, setFotoZoom] = useState(null);

  // Usuário Motorista Logado
  const usuario = useMemo(() => {
    try {
      const saved = localStorage.getItem('almoxarifado_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  }, []);

  const nomeMotorista = usuario?.nome || usuario?.username || 'Motorista';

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

  // Filtra as requisições Pendentes (Aguardando Abastecimento) exclusivamente do POSTO ORIENTE
  // e direcionadas com precisão ao motorista logado (ou todas se for administrador)
  const todasPendentesOriente = useMemo(() => {
    return abastecimentos.filter(r => {
      const sLower = (r.status || '').toString().trim().toLowerCase().replace(/_/g, ' ');
      const isPending = sLower.includes('em andamento') || sLower.includes('aguardando abastecimento') || sLower === 'aberta';
      if (!isPending) return false;

      // EXCLUSIVAMENTE Posto Oriente
      const forn = (r.fornecedor || '').toUpperCase();
      const isPostoOriente = forn.includes('ORIENTE');
      if (!isPostoOriente) return false;

      // Vínculo rigoroso por titularidade do motorista logado
      return pertenceAoMotorista(r, usuario);
    }).sort((a, b) => {
      const dataA = new Date(a.data || a.data_hora || 0);
      const dataB = new Date(b.data || b.data_hora || 0);
      return dataB - dataA;
    });
  }, [abastecimentos, usuario]);

  const hojeStr = getHojeStr();

  // Contadores para os botões de filtro das Pendentes
  const pendentesHojeCount = useMemo(() => {
    return todasPendentesOriente.filter(r => extrairDataStr(r.data || r.data_hora) === hojeStr).length;
  }, [todasPendentesOriente, hojeStr]);

  const pendentesAtrasadasCount = useMemo(() => {
    return todasPendentesOriente.filter(r => {
      const dt = extrairDataStr(r.data || r.data_hora);
      return dt && dt < hojeStr;
    }).length;
  }, [todasPendentesOriente, hojeStr]);

  // Requisições Pendentes filtradas para exibição
  const requisicoesPendentes = useMemo(() => {
    if (filtroPendentes === 'hoje') {
      return todasPendentesOriente.filter(r => extrairDataStr(r.data || r.data_hora) === hojeStr);
    }
    if (filtroPendentes === 'atrasadas') {
      return todasPendentesOriente.filter(r => {
        const dt = extrairDataStr(r.data || r.data_hora);
        return dt && dt < hojeStr;
      });
    }
    if (filtroPendentes === 'mes') {
      return todasPendentesOriente.filter(r => {
        const dt = extrairDataStr(r.data || r.data_hora);
        return dt && dt.startsWith(mesPendentes);
      });
    }
    return todasPendentesOriente;
  }, [todasPendentesOriente, filtroPendentes, mesPendentes, hojeStr]);

  // Filtra apenas os abastecimentos pertencentes a este motorista
  const meusAbastecimentos = useMemo(() => {
    return abastecimentos.filter(r => {
      // Considera requisições concluídas
      const statusOk = r.status === 'CONCLUÍDO' || r.status === 'ABASTECIDA';
      if (!statusOk) return false;

      // Motorista abastece exclusivamente no Posto Oriente
      const isPostoOriente = (r.fornecedor || '').toUpperCase().includes('ORIENTE');
      if (!isPostoOriente) return false;

      // Se for admin, visualiza todos os abastecimentos concluídos do Posto Oriente
      if (usuario?.role === 'admin' || usuario?.role === 'administrador') {
        return true;
      }

      // 1. Checa se pertence ao motorista por titularidade
      if (pertenceAoMotorista(r, usuario)) {
        return true;
      }

      // 2. Ou se foi apontado por este motorista (preenchido_por)
      const preenchido = normalizarTexto(r.preenchido_por);
      const nomeUsuario = normalizarTexto(usuario?.nome);
      if (preenchido && nomeUsuario) {
        if (preenchido === nomeUsuario) return true;
        const p1 = preenchido.split(' ').filter(Boolean);
        const p2 = nomeUsuario.split(' ').filter(Boolean);
        if (p1.length >= 2 && p2.length >= 2 && p1[0] === p2[0] && p1[p1.length - 1] === p2[p2.length - 1]) {
          return true;
        }
      }

      return false;
    }).sort((a, b) => {
      const dataA = new Date(a.data || a.data_hora || 0);
      const dataB = new Date(b.data || b.data_hora || 0);
      return dataB - dataA;
    });
  }, [abastecimentos, usuario]);

  // Itens exibidos no relatório de acordo com a aba selecionada (Hoje, Semana, Mês, Todos)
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
        const dt = extrairDataStr(r.data || r.data_hora);
        return dt && dt.startsWith(mesConcluidos);
      });
    }
    return meusAbastecimentos;
  }, [meusAbastecimentos, filtroPeriodo, mesConcluidos, hojeStr, inicioSemana, fimSemana]);

  // Totais do Período Selecionado
  const totalAbastecimentosPeriodo = itensExibidos.length;
  const totalLitrosPeriodo = useMemo(() => {
    return itensExibidos.reduce((acc, curr) => {
      const lit = parseFloat(curr.qtde || curr.litros) || 0;
      return acc + lit;
    }, 0);
  }, [itensExibidos]);

  const labelPeriodo = useMemo(() => {
    if (filtroPeriodo === 'hoje') return 'Hoje';
    if (filtroPeriodo === 'semana') return 'Esta Semana';
    if (filtroPeriodo === 'mes') {
      try {
        const [ano, mes] = mesConcluidos.split('-');
        const dt = new Date(parseInt(ano, 10), parseInt(mes, 10) - 1, 1);
        return dt.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
      } catch {
        return mesConcluidos;
      }
    }
    return 'Geral / Todo o Histórico';
  }, [filtroPeriodo, mesConcluidos]);

  const subLabelPeriodo = useMemo(() => {
    if (filtroPeriodo === 'hoje') return 'Dia atual';
    if (filtroPeriodo === 'semana') return periodoTexto;
    if (filtroPeriodo === 'mes') return 'Mês selecionado';
    return 'Todas as datas';
  }, [filtroPeriodo, periodoTexto]);

  // Se o chat estiver aberto, exibe a interface do chat em tempo real
  if (isChatAberto) {
    return (
      <DashboardChatBoxCombustivel
        corTema="laranja"
        isMotoristaProp={true}
        requisicaoInicial={reqParaChat}
        onClose={() => {
          try {
            sessionStorage.removeItem('motorista_chat_sessao');
            localStorage.removeItem('motorista_chat_sessao');
          } catch (e) { }
          setIsChatAberto(false);
          setReqParaChat(null);
        }}
        onSucesso={() => {
          try {
            sessionStorage.removeItem('motorista_chat_sessao');
            localStorage.removeItem('motorista_chat_sessao');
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
      {/* Cabeçalho do Motorista Estilo Mobile App */}
      <header className={styles.header}>
        <div className={styles.headerTop}>
          <div className={styles.brandArea}>
            <img src={logoYama} alt="Yamaservice Logo" className={styles.logoImg} />
            <div className={styles.brandTitles}>
              <span className={styles.brandName}>YAMASERVICE</span>
              <span className={styles.brandSub}>Posto Oriente • Frota</span>
            </div>
          </div>

          <div className={styles.headerActions}>
            <ThemeToggle isCollapsed={true} />
            <BotaoSair isCollapsed={true} inline={true} />
          </div>
        </div>

        <div className={styles.userProfileCard}>
          <div className={styles.userAvatar} style={{ backgroundColor: 'rgba(255, 107, 0, 0.2)', color: 'var(--cor-destaque)' }}>
            {(nomeMotorista || 'M').charAt(0).toUpperCase()}
          </div>
          <div className={styles.userInfo}>
            <span className={styles.userGreeting}>Olá,</span>
            <span className={styles.userName}>{nomeMotorista}</span>
          </div>
          <span className={styles.driverBadge}>
            <Car size={13} color="var(--cor-destaque)" />
            Motorista
          </span>
        </div>
      </header>

      {/* Conteúdo Principal */}
      <main className={styles.mainContent}>

        {/* KPIs Compactos: Quantidade e Volume no Período */}
        <div className={styles.kpiGrid}>
          {/* Card 1: Quantidade de Abastecimentos */}
          <div className={styles.kpiCard}>
            <div className={styles.kpiIconWrapper} style={{ backgroundColor: 'rgba(255, 107, 0, 0.15)', color: 'var(--cor-destaque)' }}>
              <Fuel size={20} />
            </div>
            <div className={styles.kpiInfo}>
              <span className={styles.kpiLabel}>Abastecimentos</span>
              <span className={styles.kpiValue}>{totalAbastecimentosPeriodo}</span>
              <span className={styles.kpiDetail}>{labelPeriodo}</span>
            </div>
          </div>

          {/* Card 2: Litros no Período */}
          <div className={styles.kpiCard}>
            <div className={styles.kpiIconWrapper} style={{ backgroundColor: 'rgba(59, 130, 246, 0.15)', color: '#3b82f6' }}>
              <Droplets size={20} />
            </div>
            <div className={styles.kpiInfo}>
              <span className={styles.kpiLabel}>Total de Litros</span>
              <span className={styles.kpiValue}>{totalLitrosPeriodo.toFixed(1)} L</span>
              <span className={styles.kpiDetail}>{subLabelPeriodo}</span>
            </div>
          </div>
        </div>

        {/* Seção: Requisições Pendentes (Aguardando Abastecimento no Posto Oriente) */}
        {todasPendentesOriente.length > 0 && (
          <div className={styles.reportSection} style={{ marginBottom: '24px', border: '1px solid rgba(255, 107, 0, 0.3)' }}>
            <div className={styles.reportHeader} style={{ flexWrap: 'wrap', gap: '10px' }}>
              <div className={styles.reportTitle}>
                <h3 style={{ color: 'var(--cor-destaque)' }}>Aguardando Abastecimento • Posto Oriente</h3>
                <span className={styles.reportCountBadge} style={{ backgroundColor: 'rgba(255, 107, 0, 0.1)', color: 'var(--cor-destaque)' }}>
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
                  title="Ver todas as requisições pendentes do Posto Oriente sem filtro de data"
                >
                  <Layers size={13} />
                  Ver Todas ({todasPendentesOriente.length})
                </button>
              </div>
            </div>

            {requisicoesPendentes.length === 0 ? (
              <div className={styles.emptyState} style={{ padding: '24px 16px' }}>
                <CheckCircle2 size={36} color="var(--cor-sucesso)" />
                <p style={{ marginTop: '8px' }}>
                  {filtroPendentes === 'hoje'
                    ? 'Nenhuma requisição gerada para hoje na fila do Posto Oriente.'
                    : filtroPendentes === 'atrasadas'
                      ? 'Excelente! Não há nenhuma requisição atrasada pendente no Posto Oriente.'
                      : 'Nenhuma requisição pendente encontrada para este período.'}
                </p>
                {todasPendentesOriente.length > 0 && filtroPendentes !== 'todos' && (
                  <button
                    type="button"
                    className={styles.btnIniciar}
                    style={{ padding: '8px 16px', fontSize: '0.82rem', marginTop: '8px', width: 'auto' }}
                    onClick={() => setFiltroPendentes('todos')}
                  >
                    Ver todas as {todasPendentesOriente.length} pendências do Posto Oriente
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

                  return (
                    <div key={item.id} className={styles.fuelCard} style={{ borderColor: diasAtras > 0 ? 'rgba(245, 158, 11, 0.4)' : 'rgba(255, 107, 0, 0.2)' }}>
                      <div className={styles.cardTopRow}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span className={styles.plateBadge} style={{ backgroundColor: 'rgba(255, 107, 0, 0.1)', color: 'var(--cor-destaque)', borderColor: 'rgba(255, 107, 0, 0.3)' }}>
                            <Car size={15} color="var(--cor-destaque)" />
                            {item.veiculo || item.uConsu || item.placa || 'Sem Placa'}
                          </span>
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
                          <span className={styles.detailLabel}>Motorista / Requisitante</span>
                          <span className={styles.detailValue}>{item.requisitante || item.motorista || 'Não informado'}</span>
                        </div>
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
                          <Fuel size={16} />
                          Abastecer no Posto Oriente
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Card Hero: Botão de Iniciar Abastecimento Manual quando não houver fila */}
        {todasPendentesOriente.length === 0 && (
          <div className={styles.heroCard}>
            <div className={styles.heroIcon}>
              <Fuel size={28} />
            </div>
            <div className={styles.heroText}>
              <h3>Abastecer no Posto Oriente</h3>
              <p>
                Inicie o assistente para registrar seu abastecimento em tempo real no <strong>Posto Oriente</strong> com foto do cupom fiscal.
              </p>
            </div>
            <button
              type="button"
              className={styles.btnIniciar}
              onClick={() => {
                setReqParaChat(null);
                setIsChatAberto(true);
              }}
              title="Clique para iniciar o assistente de abastecimento"
            >
              <PlusCircle size={22} />
              Iniciar Abastecimento
            </button>
          </div>
        )}

        {/* Atalho caso haja fila de pendentes mas o motorista precise abastecer outro veículo */}
        {todasPendentesOriente.length > 0 && (
          <div className={styles.outroAbastecimentoCard}>
            <span className={styles.outroAbastecimentoTexto}>Precisa abastecer outro veículo ou avulso?</span>
            <button
              type="button"
              className={styles.btnIniciarOutro}
              onClick={() => {
                setReqParaChat(null);
                setIsChatAberto(true);
              }}
              title="Iniciar abastecimento de outro veículo avulso"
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
                  ? 'Nenhum abastecimento concluído hoje.'
                  : filtroPeriodo === 'semana'
                    ? 'Nenhum abastecimento concluído nesta semana.'
                    : filtroPeriodo === 'mes'
                      ? 'Nenhum abastecimento concluído neste mês.'
                      : 'Nenhum abastecimento concluído por você foi encontrado.'}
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
                  Seus abastecimentos concluídos no Posto Oriente aparecerão listados aqui.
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

                return (
                  <div key={item.id} className={styles.fuelCard}>
                    {/* Top row: Placa, Data e Status */}
                    <div className={styles.cardTopRow}>
                      <span className={styles.plateBadge}>
                        <Car size={15} color="var(--cor-destaque)" />
                        {item.veiculo || item.uConsu || item.placa || 'Sem Placa'}
                      </span>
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
                        <span className={styles.detailLabel}>Posto</span>
                        <span className={styles.detailValue}>{item.fornecedor || 'Posto Conveniado'}</span>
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
                        <span className={styles.detailLabel}>{isTratorTRA(item.veiculo) ? 'Horímetro' : 'KM do Veículo'}</span>
                        <span className={styles.detailValue}>
                          {item.km || item.km_abastecimento ? `${item.km || item.km_abastecimento} ${isTratorTRA(item.veiculo) ? 'hrs' : 'km'}` : '-'}
                        </span>
                      </div>
                      {(item.valorUnitario || item.valor_litro) && (
                        <div className={styles.detailItem}>
                          <span className={styles.detailLabel}>Preço / Litro</span>
                          <span className={styles.detailValue}>
                            R$ {parseFloat(item.valorUnitario || item.valor_litro).toFixed(2)}
                          </span>
                        </div>
                      )}
                      {(item.valorTotal || item.valor_total) && (
                        <div className={styles.detailItem}>
                          <span className={styles.detailLabel}>Valor Total</span>
                          <span className={styles.detailValue} style={{ color: '#10b981', fontWeight: 600 }}>
                            R$ {parseFloat(item.valorTotal || item.valor_total).toFixed(2)}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Rodapé do Card: Cupom e Foto */}
                    <div className={styles.cardFooter}>
                      <span className={styles.cupomInfo}>
                        Cupom Fiscal: <strong>{item.cupom || 'N/I'}</strong>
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

export default DashboardMotorista;
