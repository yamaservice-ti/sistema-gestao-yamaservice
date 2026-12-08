import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Search, Fuel, Layers, Clock, CheckCircle2, XCircle, DollarSign, Droplet, UserCheck, Camera, Edit2, Filter, ChevronDown, X, RotateCcw } from 'lucide-react';
import styles from './index.module.css';
import { parseMoeda } from '../../../../../utils/parseMoeda';
import { normalizarTanque } from '../../../../../utils/normalizarTanque';
import { AGUARDANDO_ABASTECIMENTO, ABASTECIDA, CANCELADA } from '../../../../../utils/combustivelStatus';
import { isCentroCustoGerador } from '../../../../../utils/geradorHelper';

const TabelaCombustivel = ({ requisicoes = [], onRowClick, onEditarRequisicao }) => {
  const currentUser = React.useMemo(() => {
    try {
      const saved = localStorage.getItem('almoxarifado_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  }, []);
  const isAdmin = currentUser?.role === 'admin';

  const [termoBusca, setTermoBusca] = useState('');
  const [dataInicioBusca, setDataInicioBusca] = useState('');
  const [dataFimBusca, setDataFimBusca] = useState('');
  const [tipoSaidaFilter, setTipoSaidaFilter] = useState('TODOS'); // TODOS, FROTA, GERADORES, DESCARTES
  const [situacaoFiltro, setSituacaoFiltro] = useState(''); // Estado para filtro dos KPIs clicáveis

  // Estado do filtro multi-select de fornecedores
  const [fornecedoresSelecionados, setFornecedoresSelecionados] = useState([]);
  const [popoverAberto, setPopoverAberto] = useState(false);
  const [buscaFornecedor, setBuscaFornecedor] = useState('');
  const popoverRef = useRef(null);

  // Helpers de status
  const isAguardando = (status) => {
    const sLower = (status || '').toString().trim().toLowerCase().replace(/_/g, ' ');
    return sLower.includes('em andamento') || sLower.includes('aguardando abastecimento');
  };

  const isConcluido = (status) => {
    if (!status) return false;
    const s = status.toUpperCase();
    return s === 'ABASTECIDA' || s === 'CONCLUÍDO' || s === 'CONCLUIDO' || s === 'FINALIZADO';
  };

  const isCancelado = (status) => {
    if (!status) return false;
    const s = status.toUpperCase();
    return s === 'CANCELADA' || s === 'CANCELADO';
  };

  // Helper para renderizar badges de status
  const renderStatusBadge = (status) => {
    let classe = styles.badgeNeutral;
    let label = status;

    if (isAguardando(status)) {
      classe = styles.badgeInfo;
      label = 'AGUARDANDO';
    }
    else if (isConcluido(status)) {
      classe = styles.badgeSuccess;
      label = 'ABASTECIDO';
    }
    else if (isCancelado(status)) {
      classe = styles.badgeDanger;
      label = 'CANCELADO';
    }
    
    return <span className={`${styles.badge} ${classe}`}>{label}</span>;
  };

  // Identifica se o abastecimento foi concluído pelo Motorista ou Frentista (App/Chat)
  const isConcluidoPorMotoristaOuFrentista = (req) => {
    if (!req) return false;
    const statusConcluido = isConcluido(req.status);
    if (!statusConcluido) return false;

    // Se foi expressamente preenchido manual pelo escritório/almoxarifado, não exibe o boneco
    if (req.origem_abastecimento === 'MANUAL') return false;

    // 1. Pelo tipo do usuário que concluiu
    if (req.usuario_tipo === 'motorista' || req.usuario_tipo === 'frentista') {
      return true;
    }
    // 2. Pela origem gravada
    if (req.origem_abastecimento === 'MOTORISTA' || req.origem_abastecimento === 'FRENTISTA' || req.origem_abastecimento === 'CHAT') {
      return true;
    }
    // 3. Pelo campo preenchido_por contendo 'Motorista' ou 'Frentista'
    const preenchido = (req.preenchido_por || '').toUpperCase();
    if (preenchido.includes('MOTORISTA') || preenchido.includes('FRENTISTA')) {
      return true;
    }
    return false;
  };

  // Fechar popover com clique fora ou tecla Escape
  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === 'Escape') setPopoverAberto(false);
    };
    const handleClickOutside = (e) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target)) {
        setPopoverAberto(false);
      }
    };
    if (popoverAberto) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKey);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [popoverAberto]);

  // Extrai nome canonico normalizado do fornecedor/origem
  const extrairFornecedorCanonico = (req) => {
    const raw = req?.fornecedor || req?.tanque_origem;
    const norm = normalizarTanque(raw);
    return norm || 'NAO INFORMADO';
  };

  // Base contextual filtrada por tipo de saida, termo de busca e intervalo de datas (sem o filtro de fornecedor)
  const baseContextual = useMemo(() => {
    const lista = Array.isArray(requisicoes) ? requisicoes : [];
    return lista.filter(req => {
      if (!req) return false;
      let matchTermo = true;
      let matchData = true;
      let matchTipo = true;

      const isGerador = isCentroCustoGerador(req.veiculo) || req.tipo === 'granja' || Boolean(req.granja);
      const isTransfer = Boolean(req.numeroRequisicao && String(req.numeroRequisicao).startsWith('TRANSF-'));

      if (tipoSaidaFilter === 'DESCARTES') {
        matchTipo = req.veiculo === 'DESCARTE';
      } else if (tipoSaidaFilter === 'TRANSFERENCIAS') {
        matchTipo = isTransfer;
      } else if (tipoSaidaFilter === 'FROTA') {
        matchTipo = req.veiculo !== 'DESCARTE' && !isTransfer && !isGerador;
      } else if (tipoSaidaFilter === 'GERADORES') {
        matchTipo = isGerador && !isTransfer;
      }

      if (termoBusca) {
        const termo = termoBusca.toLowerCase().trim();
        matchTermo = 
          (req.numeroRequisicao && String(req.numeroRequisicao).toLowerCase().includes(termo)) ||
          (req.requisitante && String(req.requisitante).toLowerCase().includes(termo)) ||
          (req.motorista && String(req.motorista).toLowerCase().includes(termo)) ||
          (req.veiculo && String(req.veiculo).toLowerCase().includes(termo)) ||
          (req.placa && String(req.placa).toLowerCase().includes(termo)) ||
          (req.uConsu && String(req.uConsu).toLowerCase().includes(termo)) ||
          (req.granja && String(req.granja).toLowerCase().includes(termo)) ||
          (req.fornecedor && String(req.fornecedor).toLowerCase().includes(termo)) ||
          (req.tanque_origem && String(req.tanque_origem).toLowerCase().includes(termo)) ||
          (req.cupom && String(req.cupom).toLowerCase().includes(termo)) ||
          (req.combustivel && String(req.combustivel).toLowerCase().includes(termo)) ||
          (req.tipo_combustivel && String(req.tipo_combustivel).toLowerCase().includes(termo)) ||
          (req.mes && String(req.mes).toLowerCase().includes(termo));
      }

      if (dataInicioBusca || dataFimBusca) {
        const dataReq = req.data ? String(req.data).split('T')[0].split(' ')[0] : '';
        if (!dataReq) {
          matchData = false;
        } else {
          if (dataInicioBusca && dataReq < dataInicioBusca) matchData = false;
          if (dataFimBusca && dataReq > dataFimBusca) matchData = false;
        }
      }

      return matchTermo && matchData && matchTipo;
    });
  }, [requisicoes, tipoSaidaFilter, termoBusca, dataInicioBusca, dataFimBusca]);

  // Opcoes de fornecedores com contadores contextuais no periodo e filtros ativos
  const opcoesFornecedor = useMemo(() => {
    const contadores = new Map();
    for (const req of baseContextual) {
      const nome = extrairFornecedorCanonico(req);
      contadores.set(nome, (contadores.get(nome) || 0) + 1);
    }

    // Conjunto de todos os fornecedores (historico geral + fornecedores atualmente marcados)
    const todosFornecedores = new Set(fornecedoresSelecionados);
    for (const req of requisicoes) {
      todosFornecedores.add(extrairFornecedorCanonico(req));
    }

    const lista = Array.from(todosFornecedores).map(nome => ({
      nome,
      total: contadores.get(nome) || 0
    }));

    // Ordenacao: primeiro os que tem lancamentos no contexto atual, depois ordem alfabetica
    lista.sort((a, b) => {
      if ((b.total > 0) !== (a.total > 0)) {
        return b.total > 0 ? 1 : -1;
      }
      return a.nome.localeCompare(b.nome, 'pt-BR');
    });

    return lista;
  }, [baseContextual, requisicoes, fornecedoresSelecionados]);

  // Opcoes de fornecedores filtradas pela busca interna do popover
  const opcoesFornecedorFiltradas = useMemo(() => {
    if (!buscaFornecedor.trim()) return opcoesFornecedor;
    const termo = buscaFornecedor.toLowerCase().trim();
    return opcoesFornecedor.filter(op => op.nome.toLowerCase().includes(termo));
  }, [opcoesFornecedor, buscaFornecedor]);

  // Alterna a selecao de um fornecedor
  const handleToggleFornecedor = (nome) => {
    setFornecedoresSelecionados(prev =>
      prev.includes(nome) ? prev.filter(f => f !== nome) : [...prev, nome]
    );
  };

  // Seleciona todos os itens visiveis no popover (respeitando busca interna)
  const handleSelecionarTodosVisiveis = () => {
    const nomesVisiveis = opcoesFornecedorFiltradas.map(op => op.nome);
    setFornecedoresSelecionados(prev => {
      const uniao = new Set([...prev, ...nomesVisiveis]);
      return Array.from(uniao);
    });
  };

  // Limpa fornecedores selecionados (ou apenas os visiveis se busca interna estiver ativa)
  const handleLimparFornecedores = () => {
    if (buscaFornecedor.trim()) {
      const nomesVisiveis = new Set(opcoesFornecedorFiltradas.map(op => op.nome));
      setFornecedoresSelecionados(prev => prev.filter(nome => !nomesVisiveis.has(nome)));
    } else {
      setFornecedoresSelecionados([]);
    }
  };

  // Limpa todos os filtros ativos da tabela
  const handleResetFiltrosGerais = () => {
    setTermoBusca('');
    setDataInicioBusca('');
    setDataFimBusca('');
    setFornecedoresSelecionados([]);
    setSituacaoFiltro('');
  };

  // Filtro Principal aplicando selecao de fornecedores sobre a base contextual
  const listaFiltrada = useMemo(() => {
    if (fornecedoresSelecionados.length === 0) return baseContextual;
    return baseContextual.filter(req => {
      const forn = extrairFornecedorCanonico(req);
      return fornecedoresSelecionados.includes(forn);
    });
  }, [baseContextual, fornecedoresSelecionados]);

  // Helper para converter data/hora em timestamp seguro para ordenacao
  const extrairTimestamp = (req) => {
    const rawData = (req.status === ABASTECIDA) && (req.data_hora || req.data_abastecimento)
      ? (req.data_hora || (req.data_abastecimento ? `${req.data_abastecimento}T${req.hora_abastecimento || '12:00'}` : ''))
      : (req.data || req.data_hora);
    if (!rawData) return 0;
    const rawStr = String(rawData);
    const d = new Date(rawStr.includes(' ') ? rawStr.replace(' ', 'T') : rawStr);
    const time = d.getTime();
    if (!isNaN(time)) return time;
    return 0;
  };

  // Filtro Secundario (Baseado no clique dos KPIs) + Ordenacao Cronologica (Mais recente no topo)
  const listaParaExibicao = useMemo(() => {
    return listaFiltrada
      .filter(req => {
        if (!situacaoFiltro) return true;
        if (situacaoFiltro === AGUARDANDO_ABASTECIMENTO) return isAguardando(req.status);
        if (situacaoFiltro === ABASTECIDA) return isConcluido(req.status);
        if (situacaoFiltro === CANCELADA) return isCancelado(req.status);
        return true;
      })
      .sort((a, b) => {
        // 1º Criterio: Data/Hora decrescente (mais recente primeiro)
        const timeA = extrairTimestamp(a);
        const timeB = extrairTimestamp(b);
        if (timeA !== timeB) {
          return timeB - timeA;
        }
        // 2º Criterio: Numero da requisicao decrescente
        const numA = parseInt(a.numeroRequisicao) || 0;
        const numB = parseInt(b.numeroRequisicao) || 0;
        if (numA !== numB) {
          return numB - numA;
        }
        // 3º Criterio: ID decrescente
        return String(b.id || '').localeCompare(String(a.id || ''));
      });
  }, [listaFiltrada, situacaoFiltro]);

  // Calculos de KPI baseados na lista filtrada (cancelados nunca somam em volume ou custo)
  const totalReq = listaFiltrada.length;
  const emAndamentoCount = useMemo(() => listaFiltrada.filter(req => isAguardando(req.status)).length, [listaFiltrada]);
  const concluidoCount = useMemo(() => listaFiltrada.filter(req => isConcluido(req.status)).length, [listaFiltrada]);
  const canceladoCount = useMemo(() => listaFiltrada.filter(req => isCancelado(req.status)).length, [listaFiltrada]);
  const volumeTotal = useMemo(() => listaFiltrada.reduce((acc, req) => {
    if (isCancelado(req.status)) return acc;
    return acc + (parseMoeda(req.qtde ?? req.litros) || 0);
  }, 0), [listaFiltrada]);
  const custoTotal = useMemo(() => listaFiltrada.reduce((acc, req) => {
    if (isCancelado(req.status)) return acc;
    return acc + (parseMoeda(req.valorTotal || req.valor_total) || 0);
  }, 0), [listaFiltrada]);

  return (
    <div className={`${styles.card} ${styles.animateFadeIn}`} style={{ animationDelay: '0.1s' }}>
      
      {/* Cabeçalho Padronizado */}
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: '24px' }}>
        <Fuel size={24} style={{ marginRight: '8px', color: 'var(--cor-destaque)' }} />
        <h2 style={{ margin: 0, padding: 0, fontSize: '1.125rem', fontWeight: 600, color: 'var(--cor-texto-principal)' }}>Saída de Combustível</h2>
      </div>

      {/* Cards KPI */}
      <div className={styles.kpiGrid}>
        <div 
          className={`${styles.kpiCard} ${situacaoFiltro === '' ? styles.kpiCardActive : ''}`} 
          style={{ cursor: 'pointer' }}
          onClick={() => setSituacaoFiltro('')}
          title="Clique para ver todos os lançamentos"
        >
          <div className={styles.kpiIconBox} style={{ backgroundColor: 'rgba(255, 107, 0, 0.1)', color: 'var(--cor-destaque)' }}>
            <Layers size={22} />
          </div>
          <div className={styles.kpiInfo}>
            <span className={styles.kpiValue}>{totalReq}</span>
            <span className={styles.kpiLabel}>Total Lançamentos</span>
          </div>
        </div>

        <div 
          className={`${styles.kpiCard} ${situacaoFiltro === AGUARDANDO_ABASTECIMENTO ? styles.kpiCardActiveNeutral : ''}`}
          style={{ cursor: 'pointer' }}
          onClick={() => setSituacaoFiltro(situacaoFiltro === AGUARDANDO_ABASTECIMENTO ? '' : AGUARDANDO_ABASTECIMENTO)}
          title="Clique para filtrar apenas os Em Andamento"
        >
          <div className={styles.kpiIconBox} style={{ backgroundColor: 'rgba(59, 130, 246, 0.1)', color: '#3b82f6' }}>
            <Clock size={22} />
          </div>
          <div className={styles.kpiInfo}>
            <span className={styles.kpiValue}>{emAndamentoCount}</span>
            <span className={styles.kpiLabel}>Em Andamento</span>
          </div>
        </div>

        <div 
          className={`${styles.kpiCard} ${situacaoFiltro === ABASTECIDA ? styles.kpiCardActiveSuccess : ''}`}
          style={{ cursor: 'pointer' }}
          onClick={() => setSituacaoFiltro(situacaoFiltro === ABASTECIDA ? '' : ABASTECIDA)}
          title="Clique para filtrar apenas os Concluídos"
        >
          <div className={styles.kpiIconBox} style={{ backgroundColor: 'rgba(16, 185, 129, 0.1)', color: '#10b981' }}>
            <CheckCircle2 size={22} />
          </div>
          <div className={styles.kpiInfo}>
            <span className={styles.kpiValue}>{concluidoCount}</span>
            <span className={styles.kpiLabel}>Concluídos</span>
          </div>
        </div>

        <div 
          className={`${styles.kpiCard} ${situacaoFiltro === CANCELADA ? styles.kpiCardActiveDanger : ''}`}
          style={{ cursor: 'pointer' }}
          onClick={() => setSituacaoFiltro(situacaoFiltro === CANCELADA ? '' : CANCELADA)}
          title="Clique para filtrar apenas os Cancelados"
        >
          <div className={styles.kpiIconBox} style={{ backgroundColor: 'rgba(239, 68, 68, 0.1)', color: '#ef4444' }}>
            <XCircle size={22} />
          </div>
          <div className={styles.kpiInfo}>
            <span className={styles.kpiValue}>{canceladoCount}</span>
            <span className={styles.kpiLabel}>Cancelados</span>
          </div>
        </div>

        <div className={styles.kpiCard} style={{ borderColor: 'var(--cor-destaque)', backgroundColor: 'rgba(255, 107, 0, 0.05)', cursor: 'default' }}>
          <div className={styles.kpiIconBox} style={{ backgroundColor: 'var(--cor-destaque)', color: '#fff' }}>
            <Droplet size={22} />
          </div>
          <div className={styles.kpiInfo}>
            <span className={styles.kpiValue} style={{ color: 'var(--cor-destaque)' }}>
              {volumeTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L
            </span>
            <span className={styles.kpiLabel}>Volume Total (L)</span>
          </div>
        </div>

        {isAdmin && (
          <div className={styles.kpiCard} style={{ borderColor: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.05)', cursor: 'default' }}>
            <div className={styles.kpiIconBox} style={{ backgroundColor: '#10b981', color: '#fff' }}>
              <DollarSign size={22} />
            </div>
            <div className={styles.kpiInfo}>
              <span className={styles.kpiValue} style={{ color: '#10b981' }}>
                {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(custoTotal)}
              </span>
              <span className={styles.kpiLabel}>Custo Total</span>
            </div>
          </div>
        )}
      </div>

      {/* Barra de Pesquisa */}
      <div className={styles.searchBar}>
        <div className={styles.searchGroup}>
          <label className={styles.searchLabel}>Buscar por Nº Req, Motorista, Veículo ou Mês</label>
          <div style={{ position: 'relative' }}>
            <Search size={16} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--cor-texto-secundario)' }} />
            <input 
              type="text" 
              className={styles.searchInput} 
              style={{ width: '100%', paddingLeft: '32px' }}
              placeholder="Digite sua busca..." 
              value={termoBusca}
              onChange={e => setTermoBusca(e.target.value)}
            />
          </div>
        </div>
        <div className={`${styles.searchGroup} ${styles.searchGroupDate}`}>
          <label className={styles.searchLabel}>Data Inicial</label>
          <input 
            type="date" 
            className={styles.searchInput} 
            value={dataInicioBusca}
            onChange={e => setDataInicioBusca(e.target.value)}
          />
        </div>
        <div className={`${styles.searchGroup} ${styles.searchGroupDate}`}>
          <label className={styles.searchLabel}>Data Final</label>
          <input 
            type="date" 
            className={styles.searchInput} 
            value={dataFimBusca}
            onChange={e => setDataFimBusca(e.target.value)}
          />
        </div>

        {/* Filtro Moderno de Fornecedores / Postos com Popover Multi-select */}
        <div className={styles.searchGroupFornecedor} ref={popoverRef}>
          <label className={styles.searchLabel}>Fornecedor / Origem</label>
          <button
            type="button"
            className={`${styles.popoverTrigger} ${fornecedoresSelecionados.length > 0 ? styles.popoverTriggerActive : ''}`}
            onClick={() => setPopoverAberto(prev => !prev)}
            title="Filtrar por fornecedor ou posto de abastecimento"
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden' }}>
              <Filter size={14} style={{ flexShrink: 0 }} />
              <span style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                {fornecedoresSelecionados.length === 0
                  ? 'Todos os Fornecedores'
                  : fornecedoresSelecionados.length === 1
                  ? fornecedoresSelecionados[0]
                  : `${fornecedoresSelecionados.length} selecionados`}
              </span>
            </div>
            <ChevronDown size={14} style={{ transform: popoverAberto ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s', flexShrink: 0 }} />
          </button>

          {popoverAberto && (
            <div className={styles.popoverContainer}>
              <div className={styles.popoverSearchBox}>
                <Search size={13} style={{ color: 'var(--cor-texto-secundario)', flexShrink: 0 }} />
                <input
                  type="text"
                  className={styles.popoverSearchInput}
                  placeholder="Buscar fornecedor..."
                  value={buscaFornecedor}
                  onChange={e => setBuscaFornecedor(e.target.value)}
                  autoFocus
                />
              </div>

              <div className={styles.popoverActions}>
                <button
                  type="button"
                  className={styles.popoverActionBtn}
                  onClick={handleSelecionarTodosVisiveis}
                >
                  Selecionar Todos
                </button>
                <button
                  type="button"
                  className={styles.popoverActionBtn}
                  onClick={handleLimparFornecedores}
                >
                  Limpar
                </button>
              </div>

              <div className={styles.popoverList}>
                {opcoesFornecedorFiltradas.length === 0 ? (
                  <div className={styles.popoverEmpty}>Nenhum fornecedor encontrado</div>
                ) : (
                  opcoesFornecedorFiltradas.map(({ nome, total }) => {
                    const selecionado = fornecedoresSelecionados.includes(nome);
                    return (
                      <label key={nome} className={styles.popoverItem}>
                        <input
                          type="checkbox"
                          checked={selecionado}
                          onChange={() => handleToggleFornecedor(nome)}
                          className={styles.popoverCheckbox}
                        />
                        <span className={styles.popoverItemNome} title={nome}>{nome}</span>
                        <span className={`${styles.popoverItemCount} ${total > 0 ? styles.popoverItemCountActive : ''}`}>
                          {total}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Botao Limpar Filtros Gerais se houver filtro ativo */}
        {(termoBusca || dataInicioBusca || dataFimBusca || fornecedoresSelecionados.length > 0 || situacaoFiltro) && (
          <div className={styles.searchGroupAction}>
            <button
              type="button"
              className={styles.btnLimparGeral}
              onClick={handleResetFiltrosGerais}
              title="Limpar todos os filtros aplicados"
            >
              <RotateCcw size={14} />
              Limpar Filtros
            </button>
          </div>
        )}

        {/* Chips de Fornecedores Selecionados */}
        {fornecedoresSelecionados.length > 0 && (
          <div className={styles.chipsContainer}>
            <span className={styles.chipsLabel}>Fornecedores Filtrados:</span>
            <div className={styles.chipsList}>
              {fornecedoresSelecionados.map(nome => (
                <span key={nome} className={styles.chip}>
                  {nome}
                  <button
                    type="button"
                    onClick={() => handleToggleFornecedor(nome)}
                    className={styles.chipRemoveBtn}
                    title={`Remover filtro ${nome}`}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={() => setFornecedoresSelecionados([])}
                className={styles.chipClearAll}
              >
                Limpar seleção
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Botões de Filtro de Tipo de Saída */}
      <div style={{ display: 'flex', gap: '10px', padding: '0 20px', marginBottom: '20px' }}>
        <button
          onClick={() => setTipoSaidaFilter('TODOS')}
          style={{
            padding: '8px 16px',
            borderRadius: '20px',
            border: 'none',
            cursor: 'pointer',
            backgroundColor: tipoSaidaFilter === 'TODOS' ? 'var(--cor-destaque)' : 'var(--cor-fundo-sutil)',
            color: tipoSaidaFilter === 'TODOS' ? '#fff' : 'var(--cor-texto-principal)',
            fontWeight: tipoSaidaFilter === 'TODOS' ? 'bold' : 'normal'
          }}
        >
          Todas as Saídas
        </button>
        <button
          onClick={() => setTipoSaidaFilter('FROTA')}
          style={{
            padding: '8px 16px',
            borderRadius: '20px',
            border: 'none',
            cursor: 'pointer',
            backgroundColor: tipoSaidaFilter === 'FROTA' ? '#10b981' : 'var(--cor-fundo-sutil)',
            color: tipoSaidaFilter === 'FROTA' ? '#fff' : 'var(--cor-texto-principal)',
            fontWeight: tipoSaidaFilter === 'FROTA' ? 'bold' : 'normal'
          }}
        >
          Veículos / Frota
        </button>
        <button
          onClick={() => setTipoSaidaFilter('GERADORES')}
          style={{
            padding: '8px 16px',
            borderRadius: '20px',
            border: 'none',
            cursor: 'pointer',
            backgroundColor: tipoSaidaFilter === 'GERADORES' ? '#eab308' : 'var(--cor-fundo-sutil)',
            color: tipoSaidaFilter === 'GERADORES' ? '#fff' : 'var(--cor-texto-principal)',
            fontWeight: tipoSaidaFilter === 'GERADORES' ? 'bold' : 'normal'
          }}
        >
          Geradores / Granjas
        </button>
        <button
          onClick={() => setTipoSaidaFilter('TRANSFERENCIAS')}
          style={{
            padding: '8px 16px',
            borderRadius: '20px',
            border: 'none',
            cursor: 'pointer',
            backgroundColor: tipoSaidaFilter === 'TRANSFERENCIAS' ? '#8b5cf6' : 'var(--cor-fundo-sutil)',
            color: tipoSaidaFilter === 'TRANSFERENCIAS' ? '#fff' : 'var(--cor-texto-principal)',
            fontWeight: tipoSaidaFilter === 'TRANSFERENCIAS' ? 'bold' : 'normal'
          }}
        >
          Transferências
        </button>
        <button
          onClick={() => setTipoSaidaFilter('DESCARTES')}
          style={{
            padding: '8px 16px',
            borderRadius: '20px',
            border: 'none',
            cursor: 'pointer',
            backgroundColor: tipoSaidaFilter === 'DESCARTES' ? 'var(--cor-erro)' : 'var(--cor-fundo-sutil)',
            color: tipoSaidaFilter === 'DESCARTES' ? '#fff' : 'var(--cor-texto-principal)',
            fontWeight: tipoSaidaFilter === 'DESCARTES' ? 'bold' : 'normal'
          }}
        >
          Relatório de Descartes (Borra)
        </button>
      </div>
      
      <div className={styles.tableContainer}>
        {listaParaExibicao.length === 0 ? (
          <div className={styles.emptyState}>
            Nenhuma requisição de combustível encontrada com esses filtros.
          </div>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Nº REQ.</th>
                <th>STATUS</th>
                <th>DATA / HORA</th>
                <th>{tipoSaidaFilter === 'TRANSFERENCIAS' || tipoSaidaFilter === 'DESCARTES' ? 'RESPONSÁVEL' : 'MOTORISTA'}</th>
                <th>
                  {tipoSaidaFilter === 'GERADORES' ? 'GRANJA / GERADOR' : 
                   tipoSaidaFilter === 'TRANSFERENCIAS' ? 'DESTINO' : 
                   tipoSaidaFilter === 'DESCARTES' ? 'ORIGEM' : 
                   tipoSaidaFilter === 'FROTA' ? 'VEÍCULO' :
                   'VEÍCULO / GRANJAS'}
                </th>
                <th>{tipoSaidaFilter === 'TRANSFERENCIAS' ? 'ORIGEM' : 'FORNECEDOR'}</th>
                <th>COMBUSTÍVEL</th>
                <th>{tipoSaidaFilter === 'TRANSFERENCIAS' || tipoSaidaFilter === 'DESCARTES' ? 'OBSERVAÇÃO' : 'CUPOM'}</th>
                <th>{tipoSaidaFilter === 'TRANSFERENCIAS' || tipoSaidaFilter === 'DESCARTES' ? '-' : 'KM / HOR.'}</th>
                <th>LITROS</th>
                {isAdmin && <th>VALOR TOTAL</th>}
              </tr>
            </thead>
            <tbody>
              {listaParaExibicao.map((req, index) => {
                // Identificação de status e datas de Abertura vs Abastecimento
                const isFinalizado = isConcluido(req.status);
                const isCanceladoRow = isCancelado(req.status);

                // 1. Data/Hora de Abertura da Requisição
                let dmaAbertura = '';
                let horaAbertura = req.hora ? String(req.hora).substring(0, 5) : '';
                let ymdAbertura = '';
                if (req.data) {
                  const dataStr = String(req.data);
                  const [dPart, tPart] = dataStr.includes('T') ? dataStr.split('T') : dataStr.split(' ');
                  if (dPart && dPart.includes('-')) {
                    const [ano, mes, dia] = dPart.split('-');
                    ymdAbertura = `${ano}-${mes.padStart(2, '0')}-${dia.padStart(2, '0')}`;
                    dmaAbertura = `${dia.padStart(2, '0')}/${mes.padStart(2, '0')}/${ano}`;
                  } else {
                    dmaAbertura = dPart;
                  }
                  if (!horaAbertura && tPart) horaAbertura = tPart.substring(0, 5);
                }
                const dataHoraAberturaStr = dmaAbertura 
                  ? `${dmaAbertura}${horaAbertura ? ` ${horaAbertura}` : ''}`
                  : '-';

                // 2. Data/Hora do Abastecimento Concluído
                let dmaAbast = '';
                let horaAbast = req.hora_abastecimento ? String(req.hora_abastecimento).substring(0, 5) : '';
                let ymdAbast = '';
                const rawAbast = req.data_abastecimento || (isFinalizado ? (req.data_hora || req.data_hora_abastecimento) : '');
                if (rawAbast) {
                  const abastStr = String(rawAbast);
                  const [dPart, tPart] = abastStr.includes('T') ? abastStr.split('T') : abastStr.split(' ');
                  if (dPart && dPart.includes('-')) {
                    const [ano, mes, dia] = dPart.split('-');
                    ymdAbast = `${ano}-${mes.padStart(2, '0')}-${dia.padStart(2, '0')}`;
                    dmaAbast = `${dia.padStart(2, '0')}/${mes.padStart(2, '0')}/${ano}`;
                  } else {
                    dmaAbast = dPart;
                  }
                  if (!horaAbast && tPart) horaAbast = tPart.substring(0, 5);
                }
                const dataHoraAbastStr = dmaAbast 
                  ? `${dmaAbast}${horaAbast ? ` ${horaAbast}` : ''}`
                  : dataHoraAberturaStr;

                // Só exibe linha secundária "Aberta em:" se o dia de abertura for estritamente diferente do dia abastecido
                const diasDiferentes = ymdAbertura && ymdAbast && ymdAbertura !== ymdAbast;
                
                return (
                  <tr 
                    key={req.id ? `req-${req.id}` : (req.numeroRequisicao ? `nr-${req.numeroRequisicao}-${index}` : `idx-${index}`)} 
                    onClick={() => onRowClick && onRowClick(req)}
                    className={styles.tableRow}
                    title={(req.status === AGUARDANDO_ABASTECIMENTO) ? "Clique para lançar o abastecimento" : "Clique para ver detalhes"}
                  >
                    <td style={{ fontWeight: 'bold' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'nowrap' }}>
                        <span>{req.numeroRequisicao}</span>
                        {isConcluidoPorMotoristaOuFrentista(req) && (
                          <span 
                            className={styles.badgeColaborador} 
                            title={req.preenchido_por ? `Apontamento realizado por: ${req.preenchido_por}` : 'Apontamento realizado pelo Motorista / Frentista'}
                          >
                            <UserCheck size={11} />
                          </span>
                        )}
                        {(req.fotoNota || req.fotoVisor || req.foto || req.fotoComprovante) && (
                          <span 
                            className={styles.badgeFoto} 
                            title="Comprovante / Foto do visor anexada"
                          >
                            <Camera size={11} />
                          </span>
                        )}
                        {Array.isArray(req.historicoAlteracoes) && req.historicoAlteracoes.length > 0 && (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px',
                              padding: '1px 6px',
                              borderRadius: '4px',
                              fontSize: '0.64rem',
                              fontWeight: 700,
                              backgroundColor: 'rgba(245, 158, 11, 0.14)',
                              color: '#f59e0b',
                              border: '1px solid rgba(245, 158, 11, 0.35)',
                              whiteSpace: 'nowrap'
                            }}
                            title={`Editado após conclusão (${req.historicoAlteracoes.length}x) - Última por: ${req.historicoAlteracoes[req.historicoAlteracoes.length - 1]?.usuario || 'Admin'}`}
                          >
                            Editado{req.historicoAlteracoes.length > 1 ? ` (${req.historicoAlteracoes.length})` : ''}
                          </span>
                        )}
                      </div>
                      {req.numeroRequisicao && String(req.numeroRequisicao).startsWith('TRANSF-') && (
                        <span style={{ display: 'block', fontSize: '0.7rem', color: '#8b5cf6', marginTop: '4px' }}>TRANSFERÊNCIA</span>
                      )}
                    </td>
                    <td>{renderStatusBadge(req.status)}</td>
                    <td>
                      {isFinalizado ? (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '2px' }}>
                            <span style={{
                              fontSize: '0.62rem',
                              fontWeight: 700,
                              textTransform: 'uppercase',
                              color: 'var(--cor-sucesso, #10b981)',
                              backgroundColor: 'rgba(16, 185, 129, 0.12)',
                              padding: '1px 5px',
                              borderRadius: '4px',
                              letterSpacing: '0.3px',
                              display: 'inline-block'
                            }}>
                              Abastecido
                            </span>
                          </div>
                          <div style={{ fontWeight: 600, fontSize: '0.82rem', color: 'var(--cor-texto-principal)' }}>
                            {dataHoraAbastStr}
                          </div>
                          {diasDiferentes && dmaAbertura && (
                            <div 
                              style={{ fontSize: '0.68rem', color: 'var(--cor-texto-secundario)', marginTop: '2px' }}
                              title={`Requisição aberta em: ${dataHoraAberturaStr}`}
                            >
                              Aberta: {dmaAbertura}
                            </div>
                          )}
                        </div>
                      ) : isCanceladoRow ? (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '2px' }}>
                            <span style={{
                              fontSize: '0.62rem',
                              fontWeight: 700,
                              textTransform: 'uppercase',
                              color: 'var(--cor-erro, #ef4444)',
                              backgroundColor: 'rgba(239, 68, 68, 0.12)',
                              padding: '1px 5px',
                              borderRadius: '4px',
                              letterSpacing: '0.3px',
                              display: 'inline-block'
                            }}>
                              Cancelado
                            </span>
                          </div>
                          <div style={{ fontSize: '0.82rem', color: 'var(--cor-texto-secundario)' }}>
                            {dataHoraAberturaStr}
                          </div>
                        </div>
                      ) : (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '2px' }}>
                            <span style={{
                              fontSize: '0.62rem',
                              fontWeight: 700,
                              textTransform: 'uppercase',
                              color: '#3b82f6',
                              backgroundColor: 'rgba(59, 130, 246, 0.12)',
                              padding: '1px 5px',
                              borderRadius: '4px',
                              letterSpacing: '0.3px',
                              display: 'inline-block'
                            }}>
                              Aberto
                            </span>
                          </div>
                          <div style={{ fontWeight: 500, fontSize: '0.82rem', color: 'var(--cor-texto-principal)' }}>
                            {dataHoraAberturaStr}
                          </div>
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                        <span>{req.requisitante || req.motorista || '-'}</span>
                        {isAguardando(req.status) && onEditarRequisicao && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditarRequisicao(req);
                            }}
                            style={{
                              background: 'none',
                              border: 'none',
                              cursor: 'pointer',
                              padding: '2px 6px',
                              color: 'var(--cor-destaque)',
                              borderRadius: '4px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px',
                              fontSize: '0.72rem',
                              fontWeight: 600,
                              backgroundColor: 'rgba(255, 107, 0, 0.1)',
                              flexShrink: 0
                            }}
                            title="Editar requisição (Nº, motorista, veículo, posto, combustível, observação ou cancelar)"
                          >
                            <Edit2 size={11} />
                            Editar
                          </button>
                        )}
                      </div>
                    </td>
                    <td>{req.veiculo || req.placa || req.uConsu}</td>
                    <td>{req.fornecedor || req.tanque_origem || '-'}</td>
                    <td>{req.combustivel || req.tipo_combustivel || '-'}</td>
                    
                    {/* Colunas preenchidas apenas se tiver abastecimento */}
                    <td>
                      {(tipoSaidaFilter === 'TRANSFERENCIAS' || tipoSaidaFilter === 'DESCARTES') ? (
                        req.observacao || '-'
                      ) : (
                        <span>{req.cupom || '-'}</span>
                      )}
                    </td>
                    <td>{(tipoSaidaFilter === 'TRANSFERENCIAS' || tipoSaidaFilter === 'DESCARTES') ? '-' : ((req.km ?? req.km_abastecimento) || '-')}</td>
                    <td style={isCanceladoRow ? { textDecoration: 'line-through', opacity: 0.65 } : undefined}>
                      {(req.qtde ?? req.litros) ? `${parseFloat(req.qtde ?? req.litros).toFixed(2)} L` : '-'}
                    </td>
                    {isAdmin && (
                      <td style={{
                        fontWeight: 'bold',
                        color: isCanceladoRow ? 'var(--cor-texto-secundario)' : ((req.valorTotal || req.valor_total) ? 'var(--cor-destaque)' : 'inherit'),
                        ...(isCanceladoRow ? { textDecoration: 'line-through', opacity: 0.65 } : {})
                      }}>
                        {(req.valorTotal || req.valor_total) ? `R$ ${parseFloat(req.valorTotal || req.valor_total).toFixed(2)}` : '-'}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

export default TabelaCombustivel;
