import { parseMoeda } from '../../../../../utils/parseMoeda';
import { useState, useEffect, useMemo } from 'react';
import ReactDOM from 'react-dom';
import { Database, Edit, X, Search, Calendar, BarChart2, Eye, Droplet, ExternalLink, Camera } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, Legend, ResponsiveContainer, AreaChart, Area } from 'recharts';
import styles from './index.module.css';
import ModalDetalhesCombustivel from '../ModalDetalhesCombustivel';
import FormularioDescarte from '../FormularioDescarte';
import { normalizarTanque } from '../../../../../utils/normalizarTanque';

const formatarDataHora = (dataStr) => {
  if (!dataStr) return '-';
  try {
    const [dataPart, horaPart] = dataStr.includes('T') ? dataStr.split('T') : dataStr.split(' ');
    if (!dataPart) return dataStr;
    const [ano, mes, dia] = dataPart.split('-');
    if (!ano || !mes || !dia) return dataStr;
    const dma = `${dia.padStart(2, '0')}/${mes.padStart(2, '0')}/${ano}`;
    const hora = horaPart ? ` ${horaPart.substring(0, 5)}` : '';
    return `${dma}${hora}`;
  } catch {
    return dataStr;
  }
};

const isPostoExterno = (fornecedor, tanqueOrigem, estoqueFisicoKeys = []) => {
  const forn = String(fornecedor || tanqueOrigem || '').trim().toUpperCase();
  if (!forn) return false;
  if (forn.includes('ORIENTE') || forn.includes('RUA') || forn.includes('EXTERNO')) return true;
  const fornNorm = normalizarTanque(forn);
  const tanquesInternos = ['P YAMAVES', 'ALMOXARIFADO', ...estoqueFisicoKeys];
  return !tanquesInternos.some(t => t.toUpperCase() === fornNorm.toUpperCase() || fornNorm.toUpperCase().includes('RESERVATÓRIO') || fornNorm.toUpperCase().includes('COMBOIO'));
};

const filtrarDataSaida = (dataHoraStr, periodo, dataIni, dataFim) => {
  if (periodo === 'todos') return true;
  if (!dataHoraStr) return false;

  const iso = dataHoraStr.includes('T') ? dataHoraStr.split('T')[0] : dataHoraStr.split(' ')[0];
  const itemDate = new Date(iso + 'T00:00:00');
  if (isNaN(itemDate.getTime())) return false;

  const hoje = new Date();
  const hojeZero = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());

  if (periodo === 'hoje') {
    return itemDate.getTime() === hojeZero.getTime();
  }

  if (periodo === '7dias') {
    const seteDiasAtras = new Date(hojeZero);
    seteDiasAtras.setDate(seteDiasAtras.getDate() - 7);
    return itemDate >= seteDiasAtras && itemDate <= hoje;
  }

  if (periodo === 'mes_atual') {
    return itemDate.getFullYear() === hoje.getFullYear() && itemDate.getMonth() === hoje.getMonth();
  }

  if (periodo === 'mes_anterior') {
    const mesAnt = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
    return itemDate.getFullYear() === mesAnt.getFullYear() && itemDate.getMonth() === mesAnt.getMonth();
  }

  if (periodo === 'custom') {
    if (dataIni && itemDate < new Date(dataIni + 'T00:00:00')) return false;
    if (dataFim && itemDate > new Date(dataFim + 'T23:59:59')) return false;
    return true;
  }

  return true;
};

const AnimatedNumber = ({ value }) => {
  const [displayValue, setDisplayValue] = useState(Number(value) || 0);

  useEffect(() => {
    let startTimestamp = null;
    let animationFrameId;
    const duration = 1500;
    const finalValue = Number(value) || 0;

    const step = (timestamp) => {
      if (!startTimestamp) startTimestamp = timestamp;
      const progress = Math.min((timestamp - startTimestamp) / duration, 1);

      const ease = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      setDisplayValue(finalValue * ease);

      if (progress < 1) {
        animationFrameId = window.requestAnimationFrame(step);
      } else {
        setDisplayValue(finalValue);
      }
    };

    animationFrameId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(animationFrameId);
  }, [value]);

  return <>{Number(displayValue).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</>;
};

const formatMoeda = (valor) => {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valor || 0);
};

const CustomTooltipExterno = ({ active, payload, label, isAdmin }) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <div style={{ backgroundColor: 'var(--cor-fundo-cartao)', padding: '12px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '8px', boxShadow: '0 4px 6px rgba(0,0,0,0.2)', color: 'var(--cor-texto-principal)' }}>
        <p style={{ margin: '0 0 8px 0', fontWeight: 'bold', color: 'var(--cor-texto-principal)' }}>{label}</p>
        {payload.map((entry, index) => (
          entry.value > 0 && (
            <p key={index} style={{ margin: 0, color: entry.color, fontSize: '0.85rem' }}>
              {entry.name}: {Number(entry.value).toFixed(2)} L
            </p>
          )
        ))}
        <hr style={{ border: 'none', borderTop: '1px solid var(--cor-borda-cartao)', margin: '8px 0' }} />
        {isAdmin && (
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--cor-texto-secundario)' }}>Total Gasto: <strong style={{ color: 'var(--cor-texto-principal)' }}>{formatMoeda(data.GastoTotal)}</strong></p>
        )}
        <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--cor-texto-secundario)' }}>Carros Abast.: <strong style={{ color: 'var(--cor-texto-principal)' }}>{data.VeiculosCount}</strong></p>
        {isAdmin && (
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--cor-texto-secundario)' }}>Média: <strong style={{ color: 'var(--cor-texto-principal)' }}>{formatMoeda(data.MediaPorVeiculo)}/carro</strong></p>
        )}
      </div>
    );
  }
  return null;
};

const EstoqueCombustivel = () => {
  const currentUser = useMemo(() => {
    try {
      const saved = localStorage.getItem('almoxarifado_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  }, []);
  const isAdmin = currentUser?.role === 'admin';

  const [entradas, setEntradas] = useState([]);
  const [saidas, setSaidas] = useState([]);
  const [extratos, setExtratos] = useState({});
  const [descarteEntradaSelecionada, setDescarteEntradaSelecionada] = useState(null);
  const [visualizandoEntrada, setVisualizandoEntrada] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [editandoSituacao, setEditandoSituacao] = useState(null);
  const [tipoRelatorio, setTipoRelatorio] = useState('entradas');
  const [mostrarGrafico, setMostrarGrafico] = useState(true);

  // Estados de Filtro
  const [searchTerm, setSearchTerm] = useState('');
  const [dataInicio, setDataInicio] = useState('');
  const [dataFim, setDataFim] = useState('');

  // Estados para Filtro Avançado de Postos Externos (Card e Tabela)
  const [periodoExterno, setPeriodoExterno] = useState('todos'); // 'todos', 'mes_atual', 'mes_anterior', '7dias', 'hoje', 'custom'
  const [postoFiltroExterno, setPostoFiltroExterno] = useState('TODOS');
  const [combustivelFiltroExterno, setCombustivelFiltroExterno] = useState('TODOS');
  const [dataInicioExterno, setDataInicioExterno] = useState('');
  const [dataFimExterno, setDataFimExterno] = useState('');
  const [fotoVisualizando, setFotoVisualizando] = useState(null);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const [resEntradas, resSaidas, resExtratos] = await Promise.all([
        fetch(`/api/combustivel/entradas`),
        fetch(`/api/combustivel`),
        fetch(`/api/combustivel/extratos-lotes`)
      ]);

      const dataEntradas = await resEntradas.json();
      const dataSaidas = await resSaidas.json();
      const dataExtratos = resExtratos.ok ? await resExtratos.json() : {};

      setEntradas(dataEntradas);
      setSaidas(dataSaidas);
      setExtratos(dataExtratos && typeof dataExtratos === 'object' ? dataExtratos : {});
    } catch (error) {
      console.error("Erro ao buscar dados de estoque:", error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleUpdateSituacaoForcada = async (id, novaSituacao) => {
    try {
      const response = await fetch(`/api/combustivel/entradas/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ situacaoForcada: novaSituacao })
      });
      if (response.ok) {
        const result = await response.json();
        setEntradas(prev => prev.map(e => e.id === id ? result.entrada : e));
        setEditandoSituacao(null);
      }
    } catch (err) {
      console.error(err);
      alert('Erro ao atualizar situação.');
    }
  };

  // Saldo e extrato de cada lote vêm do back-end (mesma alocação FIFO), garantindo que extrato e saldo sempre fechem.
  const entradasComFIFO = useMemo(() => {
    const entradasProcessadas = [...entradas].sort((a, b) => new Date(a.data) - new Date(b.data)).map(ent => {
      const aguardando = ent.situacao === 'AGUARDANDO COMBUSTIVEL';
      const saldoBanco = typeof ent.saldo_litros === 'number' ? ent.saldo_litros : null;
      return {
        ...ent,
        saldoRestante: (!aguardando && saldoBanco !== null) ? saldoBanco : (parseMoeda(ent.quantidade) || 0),
        historicoConsumo: extratos[ent.id] || [],
        situacaoAuto: aguardando ? 'AGUARDANDO COMBUSTIVEL' : 'INTEGRO'
      };
    });

    // Corrige qualquer saldo negativo residual
    entradasProcessadas.forEach(lote => {
      if (lote.saldoRestante < 0) lote.saldoRestante = 0;
    });

    // Atualizar situação baseada no saldo final
    entradasProcessadas.forEach(lote => {
      if (lote.situacaoAuto !== 'AGUARDANDO COMBUSTIVEL') {
        if (lote.saldoRestante <= 0) {
          lote.situacaoAuto = 'ESGOTADO';
        } else if (lote.saldoRestante < parseMoeda(lote.quantidade)) {
          lote.situacaoAuto = 'EM CONSUMO';
        }
      }
      if (lote.situacaoForcada) {
        lote.situacaoAuto = lote.situacaoForcada;
      }
    });

    // Retorna ordenado do mais novo para o mais antigo para a tabela
    return entradasProcessadas.sort((a, b) => new Date(b.data) - new Date(a.data));
  }, [entradas, extratos]);

  const entradasFiltradas = useMemo(() => {
    return entradasComFIFO.filter(ent => {
      let matchesSearch = true;
      let matchesData = true;

      if (searchTerm) {
        const term = searchTerm.toLowerCase();
        const nf = ent.notaFiscal ? ent.notaFiscal.toLowerCase() : '';
        const forn = ent.fornecedor ? ent.fornecedor.toLowerCase() : '';
        matchesSearch = nf.includes(term) || forn.includes(term);
      }

      if (dataInicio) {
        matchesData = matchesData && new Date(ent.data) >= new Date(dataInicio);
      }
      if (dataFim) {
        matchesData = matchesData && new Date(ent.data) <= new Date(dataFim + 'T23:59:59');
      }

      return matchesSearch && matchesData;
    });
  }, [entradasComFIFO, searchTerm, dataInicio, dataFim]);

  const listaParaExibicao = useMemo(() => {
    return entradasFiltradas.filter(ent => {
      const isTransfer = ent.notaFiscal && ent.notaFiscal.startsWith('TRANSF-');
      const isAguardando = ent.situacaoAuto === 'AGUARDANDO COMBUSTIVEL';

      if (tipoRelatorio === 'entradas') return !isTransfer && !isAguardando;
      if (tipoRelatorio === 'transferencias') return isTransfer;
      if (tipoRelatorio === 'aguardando') return isAguardando;

      return true;
    });
  }, [entradasFiltradas, tipoRelatorio]);

  // --- CÁLCULOS DE ESTOQUE FÍSICO (DINÂMICO PARA INCLUIR CAMINHÕES E SINCRONIZADO COM FIFO) ---
  const estoqueFisico = useMemo(() => {
    const controle = {};

    // Inicializa com os postos fixos para garantir que os gráficos renderizem mesmo vazios
    ['P YAMAVES', 'ALMOXARIFADO'].forEach(p => {
      controle[p] = { DIESEL: 0, GASOLINA: 0, 'ARLA REDUX': 0 };
    });

    // Soma os saldos reais de cada lote, garantindo sincronia perfeita com a tabela
    entradasComFIFO.forEach(lote => {
      const posto = normalizarTanque(lote.estoque);
      const prod = lote.produto ? lote.produto.toUpperCase() : '';

      if (posto && prod && lote.situacaoAuto !== 'AGUARDANDO COMBUSTIVEL') {
        if (!controle[posto]) controle[posto] = { DIESEL: 0, GASOLINA: 0, 'ARLA REDUX': 0 };
        if (controle[posto][prod] === undefined) controle[posto][prod] = 0;

        controle[posto][prod] += Math.max(0, lote.saldoRestante);
      }
    });

    return controle;
  }, [entradasComFIFO]);

  const postosFixosGrafico = ['P YAMAVES', 'ALMOXARIFADO', 'ORIENTE', 'POSTO DA RUA'];

  const dadosGraficoEstoqueFixos = Object.keys(estoqueFisico)
    .filter(posto => postosFixosGrafico.includes(posto.toUpperCase()))
    .map(posto => ({
      name: posto,
      DIESEL: Math.max(0, estoqueFisico[posto]?.DIESEL || 0),
      GASOLINA: Math.max(0, estoqueFisico[posto]?.GASOLINA || 0),
      'ARLA REDUX': Math.max(0, estoqueFisico[posto]?.['ARLA REDUX'] || 0),
    }));

  const dadosGraficoReservatorios = Object.keys(estoqueFisico)
    .filter(posto => posto.toUpperCase().includes('RESERVATÓRIO'))
    .map(posto => ({
      name: posto,
      DIESEL: Math.max(0, estoqueFisico[posto]?.DIESEL || 0)
    }))
    .filter(d => d.DIESEL > 0);

  const dadosGraficoEstoqueMoveis = Object.keys(estoqueFisico)
    .filter(posto => !postosFixosGrafico.includes(posto.toUpperCase()) && !posto.toUpperCase().includes('RESERVATÓRIO'))
    .map(posto => ({
      name: posto,
      DIESEL: Math.max(0, estoqueFisico[posto]?.DIESEL || 0)
    }))
    .filter(d => d.DIESEL > 0);

  // --- CÁLCULO DE SALDO TOTAL GERAL ---
  const saldoTotalGeral = useMemo(() => {
    let diesel = 0;
    let gasolina = 0;
    let arla = 0;

    Object.values(estoqueFisico).forEach(p => {
      diesel += Math.max(0, p.DIESEL || 0);
      gasolina += Math.max(0, p.GASOLINA || 0);
      arla += Math.max(0, p['ARLA REDUX'] || 0);
    });

    return { diesel, gasolina, arla };
  }, [estoqueFisico]);

  // --- FILTRO AVANÇADO E CÁLCULOS FINANCEIROS PARA POSTOS EXTERNOS ---
  const listaPostosExternosDisponiveis = useMemo(() => {
    const setPostos = new Set(['ORIENTE']);
    saidas.forEach(sai => {
      const p = sai.fornecedor || sai.tanque_origem;
      if (p && isPostoExterno(p, sai.tanque_origem, Object.keys(estoqueFisico))) {
        setPostos.add(p.toUpperCase().trim());
      }
    });
    return Array.from(setPostos).sort();
  }, [saidas, estoqueFisico]);

  const saidasExternasFiltradas = useMemo(() => {
    const estoqueKeys = Object.keys(estoqueFisico);
    return saidas.filter(sai => {
      const isConcluido = sai.status === 'CONCLUÍDO' || sai.status === 'ABASTECIDA';
      if (!isConcluido) return false;

      const posto = (sai.fornecedor || sai.tanque_origem || '').toUpperCase().trim();
      if (!isPostoExterno(posto, sai.tanque_origem, estoqueKeys)) return false;

      if (postoFiltroExterno !== 'TODOS' && posto !== postoFiltroExterno.toUpperCase().trim()) {
        return false;
      }

      if (combustivelFiltroExterno !== 'TODOS') {
        const comb = (sai.combustivel || sai.tipo_combustivel || '').toUpperCase().trim();
        if (!comb.includes(combustivelFiltroExterno.toUpperCase().trim())) return false;
      }

      const dataRef = sai.data_hora || sai.data || '';
      if (!filtrarDataSaida(dataRef, periodoExterno, dataInicioExterno, dataFimExterno)) {
        return false;
      }

      return true;
    });
  }, [saidas, estoqueFisico, postoFiltroExterno, combustivelFiltroExterno, periodoExterno, dataInicioExterno, dataFimExterno]);

  const dadosFinanceiros = useMemo(() => {
    let gastoTotal = 0;
    let volumeTotal = 0;
    const carrosAbastecidos = new Set();

    saidasExternasFiltradas.forEach(sai => {
      const valor = parseMoeda(sai.valorTotal) || 0;
      const qtde = parseMoeda(sai.qtde || sai.litros) || 0;
      gastoTotal += valor;
      volumeTotal += qtde;
      const carro = sai.veiculo || sai.placa;
      if (carro) carrosAbastecidos.add(carro);
    });

    const totalCarros = carrosAbastecidos.size;
    const mediaPorCarro = totalCarros > 0 ? gastoTotal / totalCarros : 0;
    const mediaPrecoLitro = volumeTotal > 0 ? gastoTotal / volumeTotal : 0;

    return {
      gastoTotal,
      volumeTotal,
      mediaPorCarro,
      totalCarros,
      mediaPrecoLitro,
      totalAbastecimentos: saidasExternasFiltradas.length
    };
  }, [saidasExternasFiltradas]);

  // --- CÁLCULOS DE GRÁFICO PARA CUSTOS EXTERNOS ---
  const dadosGraficoExterno = useMemo(() => {
    const postos = {};

    saidasExternasFiltradas.forEach(sai => {
      const posto = (sai.fornecedor || sai.tanque_origem || 'ORIENTE').toUpperCase().trim();
      const prod = (sai.combustivel || sai.tipo_combustivel || '').toUpperCase().trim();

      if (!postos[posto]) {
        postos[posto] = { name: posto, DIESEL: 0, GASOLINA: 0, 'ARLA REDUX': 0, GastoTotal: 0, veiculos: new Set() };
      }

      const valor = parseMoeda(sai.valorTotal) || 0;
      const qtde = parseMoeda(sai.qtde || sai.litros) || 0;

      if (prod.includes('GASOLINA')) {
        postos[posto].GASOLINA += qtde;
      } else if (prod.includes('ARLA')) {
        postos[posto]['ARLA REDUX'] += qtde;
      } else {
        postos[posto].DIESEL += qtde;
      }

      postos[posto].GastoTotal += valor;
      const carro = sai.veiculo || sai.placa;
      if (carro) postos[posto].veiculos.add(carro);
    });

    return Object.keys(postos).map(posto => {
      const data = postos[posto];
      const veiculosCount = data.veiculos.size;
      return {
        name: data.name,
        DIESEL: data.DIESEL,
        GASOLINA: data.GASOLINA,
        'ARLA REDUX': data['ARLA REDUX'],
        GastoTotal: data.GastoTotal,
        VeiculosCount: veiculosCount,
        MediaPorVeiculo: veiculosCount > 0 ? data.GastoTotal / veiculosCount : 0
      };
    }).filter(p => p.GastoTotal > 0 || p.DIESEL > 0 || p.GASOLINA > 0 || p['ARLA REDUX'] > 0);
  }, [saidasExternasFiltradas]);

  // --- LISTA DE ABASTECIMENTOS EXTERNOS FILTRADA PARA A TABELA ---
  const listaExternosFiltrada = useMemo(() => {
    return saidasExternasFiltradas.filter(sai => {
      let matchesSearch = true;
      let matchesData = true;

      if (searchTerm) {
        const term = searchTerm.toLowerCase();
        const nf = String(sai.cupom || sai.notaFiscal || sai.numeroRequisicao || '').toLowerCase();
        const forn = String(sai.fornecedor || sai.tanque_origem || '').toLowerCase();
        const veic = String(sai.veiculo || sai.placa || sai.modelo || '').toLowerCase();
        const mot = String(sai.motorista || sai.requisitante || '').toLowerCase();
        matchesSearch = nf.includes(term) || forn.includes(term) || veic.includes(term) || mot.includes(term);
      }

      if (dataInicio) {
        const d = (sai.data_hora || sai.data || '').split('T')[0];
        matchesData = matchesData && new Date(d) >= new Date(dataInicio);
      }
      if (dataFim) {
        const d = (sai.data_hora || sai.data || '').split('T')[0];
        matchesData = matchesData && new Date(d) <= new Date(dataFim + 'T23:59:59');
      }

      return matchesSearch && matchesData;
    }).sort((a, b) => {
      const dataA = new Date(a.data_hora || a.data || 0);
      const dataB = new Date(b.data_hora || b.data || 0);
      return dataB - dataA;
    });
  }, [saidasExternasFiltradas, searchTerm, dataInicio, dataFim]);

  // --- CÁLCULO DE FLUXO DE MOVIMENTAÇÃO (ÁREA) ---
  const dadosGraficoFluxo = useMemo(() => {
    const dias = {};
    const hoje = new Date();

    // Inicializar os últimos 15 dias
    for (let i = 14; i >= 0; i--) {
      const d = new Date(hoje);
      d.setDate(d.getDate() - i);
      const dataStr = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      dias[dataStr] = { date: dataStr, Entradas: 0, Saidas: 0 };
    }

    entradas.forEach(ent => {
      if (ent.situacao === 'AGUARDANDO COMBUSTIVEL') return;

      const isTransfer = ent.notaFiscal && ent.notaFiscal.toUpperCase().startsWith('TRANSF-');
      if (isTransfer) return;

      if (!ent.data) return;
      const dataObj = new Date(ent.data);
      if (isNaN(dataObj)) return;
      const dataStr = dataObj.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      if (dias[dataStr]) {
        dias[dataStr].Entradas += parseMoeda(ent.quantidade) || 0;
      }
    });

    saidas.forEach(sai => {
      if (sai.status !== 'CONCLUÍDO' && sai.status !== 'ABASTECIDA') return;

      const placa = sai.veiculo ? sai.veiculo.toUpperCase() : '';
      const isTransf = sai.numeroRequisicao && sai.numeroRequisicao.toUpperCase().startsWith('TRANSF-');
      const isInternal = isTransf || placa === 'DESCARTE' || placa.includes('RESERVATÓRIO');
      if (isInternal) return;

      if (!sai.data_hora) return;
      const dataISO = sai.data_hora.split('T')[0] || sai.data_hora.split(' ')[0];
      const dataObj = new Date(dataISO);
      if (isNaN(dataObj)) return;
      const dataStr = dataObj.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      if (dias[dataStr]) {
        dias[dataStr].Saidas += parseMoeda(sai.qtde) || 0;
      }
    });

    return Object.values(dias);
  }, [entradas, saidas]);

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div className={styles.titleContainer}>
          <h2 className={styles.title}>
            <Database size={24} className={styles.iconDatabase} />
            Controle de Estoque de Combustível
          </h2>
        </div>
        <div className={styles.gap10}>
          <button
            type="button"
            className={styles.clearFilterBtn}
            onClick={() => setMostrarGrafico(!mostrarGrafico)}
            title={mostrarGrafico ? "Ocultar Gráficos" : "Mostrar Gráficos"}
            style={{ display: 'flex', alignItems: 'center', alignSelf: 'center', marginRight: '8px' }}
          >
            <BarChart2 size={18} style={{ marginRight: '6px' }} />
            {mostrarGrafico ? "Ocultar Gráficos" : "Mostrar Gráficos"}
          </button>
        </div>
      </div>

      {isLoading ? (
        <p className={styles.loadingText}>Carregando dados...</p>
      ) : (
        <>
          {/* Resumo de Saldos Totais Gerais */}
          <div className={styles.summaryGrid}>
            <div className={`${styles.summaryCard} ${styles.summaryDiesel}`}>
              <span className={`${styles.summaryLabel} ${styles.labelDiesel}`}>Total Diesel Geral</span>
              <span className={`${styles.summaryValue} ${styles.valueDiesel}`}><AnimatedNumber value={saldoTotalGeral.diesel} /> <span className={styles.unitText}>L</span></span>
            </div>
            <div className={`${styles.summaryCard} ${styles.summaryGasolina}`}>
              <span className={`${styles.summaryLabel} ${styles.labelGasolina}`}>Total Gasolina Geral</span>
              <span className={`${styles.summaryValue} ${styles.valueGasolina}`}><AnimatedNumber value={saldoTotalGeral.gasolina} /> <span className={styles.unitText}>L</span></span>
            </div>
            <div className={`${styles.summaryCard} ${styles.summaryArla}`}>
              <span className={`${styles.summaryLabel} ${styles.labelArla}`}>Total Arla Redux Geral</span>
              <span className={`${styles.summaryValue} ${styles.valueArla}`}><AnimatedNumber value={saldoTotalGeral.arla} /> <span className={styles.unitText}>L</span></span>
            </div>
          </div>

          {mostrarGrafico && (
            <>
              {/* Defs para os Gráficos Premium */}
              <svg style={{ height: 0, width: 0, position: 'absolute' }}>
                <defs>
                  {/* Gradientes dos Tanques */}
                  <linearGradient id="gradDiesel" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.9} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={1} />
                  </linearGradient>
                  <linearGradient id="gradGasolina" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.9} />
                    <stop offset="95%" stopColor="#059669" stopOpacity={1} />
                  </linearGradient>
                  <linearGradient id="gradArla" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.9} />
                    <stop offset="95%" stopColor="#d97706" stopOpacity={1} />
                  </linearGradient>

                  {/* Gradientes do Gráfico de Área */}
                  <linearGradient id="colorEntradas" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="colorSaidas" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ef4444" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                  </linearGradient>
                </defs>
              </svg>

              <div className={styles.chartsMainGrid}>
                {/* Gráfico 1: Tanques (Estoque Fixo) */}
                <div className={styles.chartCard}>
                  <h3 className={styles.chartTitle}>Tanques Físicos (Saldos em Litros)</h3>
                  <div className={styles.chartContainer}>
                    <ResponsiveContainer width="100%" height="100%" minWidth={100} minHeight={180} initialDimension={{ width: 400, height: 180 }} debounce={50}>
                      <BarChart data={dadosGraficoEstoqueFixos} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} dy={10} />
                        <YAxis axisLine={false} tickLine={false} tickFormatter={(val) => `${Number(val).toLocaleString('pt-BR')} L`} tick={{ fontSize: 12, fill: '#64748b' }} dx={-10} />
                        <RechartsTooltip formatter={(value) => `${Number(parseMoeda(value)).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L`} cursor={{ fill: 'rgba(59, 130, 246, 0.05)' }} contentStyle={{ backgroundColor: 'var(--cor-fundo-cartao)', borderRadius: '8px', border: '1px solid var(--cor-borda-cartao)', boxShadow: '0 4px 6px rgba(0,0,0,0.5)' }} itemStyle={{ color: 'var(--cor-texto-principal)' }} />
                        <Legend
                          content={({ payload }) => {
                            const getColor = (name) => {
                              if (name === 'DIESEL') return '#3b82f6';
                              if (name === 'GASOLINA') return '#10b981';
                              if (name === 'ARLA REDUX') return '#f59e0b';
                              return '#ccc';
                            };
                            return (
                              <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', marginTop: '10px' }}>
                                {payload.map((entry, index) => (
                                  <div
                                    key={`item-${index}`}
                                    style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: getColor(entry.value), cursor: 'pointer' }}
                                    title={entry.value}
                                  />
                                ))}
                              </div>
                            );
                          }}
                        />
                        <Bar dataKey="DIESEL" fill="url(#gradDiesel)" radius={[8, 8, 0, 0]} maxBarSize={50} />
                        <Bar dataKey="GASOLINA" fill="url(#gradGasolina)" radius={[8, 8, 0, 0]} maxBarSize={50} />
                        <Bar dataKey="ARLA REDUX" fill="url(#gradArla)" radius={[8, 8, 0, 0]} maxBarSize={50} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Gráfico 2: Fluxo de Movimentação (Área) */}
                <div className={styles.chartCard}>
                  <h3 className={styles.chartTitle}>Fluxo: Entradas vs Saídas (Últimos 15 Dias)</h3>
                  <div className={styles.chartContainer}>
                    <ResponsiveContainer width="100%" height="100%" minWidth={100} minHeight={180} initialDimension={{ width: 400, height: 180 }} debounce={50}>
                      <AreaChart data={dadosGraficoFluxo} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} dy={10} />
                        <YAxis axisLine={false} tickLine={false} tickFormatter={(val) => `${Number(val).toLocaleString('pt-BR')} L`} tick={{ fontSize: 11, fill: '#64748b' }} dx={-10} />
                        <RechartsTooltip formatter={(value) => `${Number(parseMoeda(value)).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L`} contentStyle={{ backgroundColor: 'var(--cor-fundo-cartao)', borderRadius: '8px', border: '1px solid var(--cor-borda-cartao)', boxShadow: '0 4px 6px rgba(0,0,0,0.5)' }} itemStyle={{ color: 'var(--cor-texto-principal)' }} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} iconType="circle" />
                        <Area type="monotone" dataKey="Entradas" stroke="#10b981" fillOpacity={1} fill="url(#colorEntradas)" strokeWidth={3} />
                        <Area type="monotone" dataKey="Saidas" stroke="#ef4444" fillOpacity={1} fill="url(#colorSaidas)" strokeWidth={3} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <div className={styles.chartsSecondaryGrid}>
                {/* Gráfico 3: Reservatórios e Caminhões Combinados (Tanques Menores) */}
                {(dadosGraficoReservatorios.length > 0 || dadosGraficoEstoqueMoveis.length > 0) && (
                  <div className={styles.chartCard} style={{ gridColumn: 'span 2' }}>
                    <h3 className={styles.chartTitle}>Capacidade: Reservatórios & Caminhões-Tanque</h3>
                    <div className={styles.chartContainer}>
                      <ResponsiveContainer width="100%" height="100%" minWidth={100} minHeight={180} initialDimension={{ width: 400, height: 180 }} debounce={50}>
                        <BarChart data={[...dadosGraficoReservatorios, ...dadosGraficoEstoqueMoveis]} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} dy={10} />
                          <YAxis axisLine={false} tickLine={false} tickFormatter={(val) => `${Number(val).toLocaleString('pt-BR')} L`} tick={{ fontSize: 11, fill: '#64748b' }} dx={-10} />
                          <RechartsTooltip formatter={(value) => `${Number(parseMoeda(value)).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L`} cursor={{ fill: 'rgba(59, 130, 246, 0.05)' }} contentStyle={{ backgroundColor: 'var(--cor-fundo-cartao)', borderRadius: '8px', border: '1px solid var(--cor-borda-cartao)', boxShadow: '0 4px 6px rgba(0,0,0,0.5)' }} itemStyle={{ color: 'var(--cor-texto-principal)' }} />
                          <Bar dataKey="DIESEL" fill="url(#gradDiesel)" radius={[8, 8, 0, 0]} maxBarSize={40} name="Diesel (L)" />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {/* Gráfico 4: Custos Externos Modernizado */}
                <div className={styles.chartCard}>
                  <div className={styles.cardHeaderFlex}>
                    <h3 className={styles.chartTitle} style={{ margin: 0 }}>Custos em Postos Externos</h3>

                    {/* Barra de Filtros Modernos */}
                    <div className={styles.externoFilterBar}>
                      <div className={styles.filterPillGroup}>
                        <button
                          type="button"
                          className={`${styles.filterPill} ${periodoExterno === 'todos' ? styles.filterPillActive : ''}`}
                          onClick={() => setPeriodoExterno('todos')}
                          title="Exibir todo o histórico de abastecimentos externos"
                        >
                          Todos
                        </button>
                        <button
                          type="button"
                          className={`${styles.filterPill} ${periodoExterno === 'mes_atual' ? styles.filterPillActive : ''}`}
                          onClick={() => setPeriodoExterno('mes_atual')}
                          title="Abastecimentos do mês corrente"
                        >
                          Este Mês
                        </button>
                        <button
                          type="button"
                          className={`${styles.filterPill} ${periodoExterno === 'mes_anterior' ? styles.filterPillActive : ''}`}
                          onClick={() => setPeriodoExterno('mes_anterior')}
                          title="Abastecimentos do mês anterior"
                        >
                          Mês Ant.
                        </button>
                        <button
                          type="button"
                          className={`${styles.filterPill} ${periodoExterno === '7dias' ? styles.filterPillActive : ''}`}
                          onClick={() => setPeriodoExterno('7dias')}
                          title="Últimos 7 dias"
                        >
                          7 Dias
                        </button>
                        <button
                          type="button"
                          className={`${styles.filterPill} ${periodoExterno === 'hoje' ? styles.filterPillActive : ''}`}
                          onClick={() => setPeriodoExterno('hoje')}
                          title="Abastecimentos de hoje"
                        >
                          Hoje
                        </button>
                        <button
                          type="button"
                          className={`${styles.filterPill} ${periodoExterno === 'custom' ? styles.filterPillActive : ''}`}
                          onClick={() => setPeriodoExterno('custom')}
                          title="Definir intervalo de datas personalizado"
                        >
                          Datas
                        </button>
                      </div>

                      {periodoExterno === 'custom' && (
                        <div className={styles.dateRangeCompact}>
                          <input
                            type="date"
                            value={dataInicioExterno}
                            onChange={e => setDataInicioExterno(e.target.value)}
                            className={styles.dateInputCompact}
                            title="Data inicial"
                          />
                          <span>-</span>
                          <input
                            type="date"
                            value={dataFimExterno}
                            onChange={e => setDataFimExterno(e.target.value)}
                            className={styles.dateInputCompact}
                            title="Data final"
                          />
                        </div>
                      )}

                      {/* Dropdown de Posto Externo */}
                      <select
                        value={postoFiltroExterno}
                        onChange={e => setPostoFiltroExterno(e.target.value)}
                        className={styles.filterSelectSmall}
                        title="Filtrar por Posto Externo"
                      >
                        <option value="TODOS">Todos os Postos</option>
                        {listaPostosExternosDisponiveis.map(p => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>

                      {/* Dropdown de Combustível */}
                      <select
                        value={combustivelFiltroExterno}
                        onChange={e => setCombustivelFiltroExterno(e.target.value)}
                        className={styles.filterSelectSmall}
                        title="Filtrar por Tipo de Combustível"
                      >
                        <option value="TODOS">Combustíveis</option>
                        <option value="DIESEL">Diesel</option>
                        <option value="GASOLINA">Gasolina</option>
                        <option value="ARLA">Arla Redux</option>
                      </select>
                    </div>
                  </div>

                  {/* KPIs Modernos do Posto Externo */}
                  <div className={styles.resumoExternoGrid}>
                    <div className={`${styles.resumoExternoCard} ${styles.resumoCardGasto}`}>
                      <p className={styles.resumoLabel}>Gasto Total Externo</p>
                      <p className={styles.resumoValor}>{isAdmin ? formatMoeda(dadosFinanceiros.gastoTotal) : '—'}</p>
                      <p className={styles.resumoSubValor}>
                        {dadosFinanceiros.totalAbastecimentos} abastecimento{dadosFinanceiros.totalAbastecimentos !== 1 ? 's' : ''}
                      </p>
                    </div>
                    <div className={`${styles.resumoExternoCard} ${styles.resumoCardLitros}`}>
                      <p className={styles.resumoLabel}>Volume Total</p>
                      <p className={styles.resumoValor}>
                        {dadosFinanceiros.volumeTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L
                      </p>
                      <p className={styles.resumoSubValor}>Abastecido na rua</p>
                    </div>
                    <div className={`${styles.resumoExternoCard} ${styles.resumoCardVeiculos}`}>
                      <p className={styles.resumoLabel}>Veículos Atendidos</p>
                      <p className={styles.resumoValor}>{dadosFinanceiros.totalCarros}</p>
                      <p className={styles.resumoSubValor}>
                        {dadosFinanceiros.mediaPorCarro > 0 && isAdmin ? `${formatMoeda(dadosFinanceiros.mediaPorCarro)}/veíc.` : 'Veículos únicos'}
                      </p>
                    </div>
                    <div className={`${styles.resumoExternoCard} ${styles.resumoCardPrecoMedio}`}>
                      <p className={styles.resumoLabel}>Preço Médio / L</p>
                      <p className={styles.resumoValor}>
                        {dadosFinanceiros.mediaPrecoLitro > 0 && isAdmin ? `${formatMoeda(dadosFinanceiros.mediaPrecoLitro)}/L` : '—'}
                      </p>
                      <p className={styles.resumoSubValor}>Média praticada</p>
                    </div>
                  </div>

                  {/* Gráfico de Barras dos Postos Externos */}
                  <div className={styles.chartContainerExterno}>
                    {dadosGraficoExterno.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%" minWidth={100} minHeight={180} initialDimension={{ width: 400, height: 180 }} debounce={50}>
                        <BarChart data={dadosGraficoExterno} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} dy={10} />
                          <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} dx={-10} />
                          <RechartsTooltip content={<CustomTooltipExterno isAdmin={isAdmin} />} cursor={{ fill: 'rgba(139, 92, 246, 0.05)' }} />
                          <Bar dataKey="DIESEL" stackId="a" fill="#3b82f6" maxBarSize={30} radius={[0, 0, 4, 4]} />
                          <Bar dataKey="GASOLINA" stackId="a" fill="#10b981" maxBarSize={30} />
                          <Bar dataKey="ARLA REDUX" stackId="a" fill="#f59e0b" maxBarSize={30} radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <p className={styles.emptyDataText}>Nenhum gasto externo registrado para os filtros selecionados.</p>
                    )}
                  </div>

                  {/* Ação Rápida: Ver na Planilha */}
                  <div className={styles.cardFooterAction}>
                    <button
                      type="button"
                      className={styles.btnVerDetalhesPlanilha}
                      onClick={() => {
                        setTipoRelatorio('externos');
                        const el = document.getElementById('secao-planilha-estoque');
                        if (el) el.scrollIntoView({ behavior: 'smooth' });
                      }}
                    >
                      <ExternalLink size={14} />
                      Ver {saidasExternasFiltradas.length} abastecimentos detalhados na Planilha
                    </button>
                  </div>
                </div>

              </div>
            </>
          )}

          <div className={styles.tableSection} id="secao-planilha-estoque">
            <div className={styles.filterSection}>
              <div className={styles.flexCenterWrap}>
                <h3 className={`${styles.chartTitle} ${styles.filterTitle}`}>Planilha de Estoque</h3>
                <button
                  onClick={() => setTipoRelatorio('entradas')}
                  className={`${styles.btnFilter} ${tipoRelatorio === 'entradas' ? styles.btnFilterActive : styles.btnFilterInactive}`}
                >
                  Entradas
                </button>
                <button
                  onClick={() => setTipoRelatorio('aguardando')}
                  className={`${styles.btnFilter} ${tipoRelatorio === 'aguardando' ? styles.btnFilterAguardandoActive : styles.btnFilterInactive}`}
                >
                  Aguardando Combustível
                </button>
                <button
                  onClick={() => setTipoRelatorio('transferencias')}
                  className={`${styles.btnFilter} ${tipoRelatorio === 'transferencias' ? styles.btnFilterTransferActive : styles.btnFilterInactive}`}
                >
                  Transferências
                </button>
                <button
                  onClick={() => setTipoRelatorio('externos')}
                  className={`${styles.btnFilter} ${tipoRelatorio === 'externos' ? styles.btnFilterExternoActive : styles.btnFilterInactive}`}
                >
                  Postos Externos ({saidasExternasFiltradas.length})
                </button>
              </div>

              <div className={styles.flexCenterWrap}>
                <div className={styles.relativeContainer}>
                  <Search size={16} className={styles.searchIcon} />
                  <input
                    type="text"
                    placeholder={tipoRelatorio === 'externos' ? "Buscar NF, Cupom, Veículo ou Motorista..." : "Buscar NF ou Fornecedor..."}
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    className={styles.searchInput}
                  />
                </div>

                <div className={styles.dateFilterContainer}>
                  <Calendar size={16} color="#64748b" />
                  <span className={styles.dateLabel}>De:</span>
                  <input
                    type="date"
                    value={dataInicio}
                    onChange={e => setDataInicio(e.target.value)}
                    className={styles.dateInput}
                  />
                  <span className={`${styles.dateLabel} ${styles.dateLabelMargin}`}>Até:</span>
                  <input
                    type="date"
                    value={dataFim}
                    onChange={e => setDataFim(e.target.value)}
                    className={styles.dateInput}
                  />
                  {(dataInicio || dataFim || searchTerm) && (
                    <button
                      onClick={() => { setDataInicio(''); setDataFim(''); setSearchTerm(''); }}
                      className={styles.clearFilterBtn}
                      title="Limpar Filtros"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>
            <div className={styles.tableWrapper}>
              {tipoRelatorio === 'externos' ? (
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Data / Hora</th>
                      <th>Posto</th>
                      <th>Nº Req.</th>
                      <th>Veículo</th>
                      <th>Motorista</th>
                      <th>Combustível</th>
                      <th>Qtd (L)</th>
                      <th>Valor Un.</th>
                      {isAdmin && <th>Valor Total</th>}
                      <th>KM / Horímetro</th>
                      <th>Cupom Fiscal</th>
                      <th style={{ width: '60px' }}>Comprovante</th>
                    </tr>
                  </thead>
                  <tbody>
                    {listaExternosFiltrada.length > 0 ? (
                      listaExternosFiltrada.map((item, idx) => {
                        const dataHora = formatarDataHora(item.data_hora || item.data);
                        const temFoto = item.foto || item.fotoNota || item.fotoVisor || item.fotoComprovante;
                        const comb = (item.combustivel || item.tipo_combustivel || '').toUpperCase();
                        const badgeCombClasse = comb.includes('GASOLINA')
                          ? styles.badgeGasolina
                          : comb.includes('ARLA')
                            ? styles.badgeArla
                            : styles.badgeDiesel;

                        return (
                          <tr key={item.id || idx}>
                            <td>{dataHora}</td>
                            <td>
                              <span className={styles.badgePosto}>{item.fornecedor || item.tanque_origem || 'ORIENTE'}</span>
                            </td>
                            <td style={{ fontWeight: 'bold' }}>{item.numeroRequisicao || item.id}</td>
                            <td>
                              <div style={{ display: 'flex', flexDirection: 'column' }}>
                                <span style={{ fontWeight: 600 }}>{item.veiculo || item.placa || '-'}</span>
                                {item.modelo && <span style={{ fontSize: '0.7rem', color: 'var(--cor-texto-secundario)' }}>{item.modelo}</span>}
                              </div>
                            </td>
                            <td>{item.motorista || item.requisitante || '-'}</td>
                            <td>
                              <span className={badgeCombClasse}>{comb || 'DIESEL'}</span>
                            </td>
                            <td style={{ fontWeight: 600 }}>
                              {parseMoeda(item.qtde || item.litros).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L
                            </td>
                            <td>{formatMoeda(item.valorUnitario || item.valor_litro || item.valorUn)}</td>
                            {isAdmin && (
                              <td style={{ fontWeight: 'bold', color: 'var(--cor-destaque)' }}>
                                {formatMoeda(item.valorTotal || item.valor_total)}
                              </td>
                            )}
                            <td>{item.km || item.km_abastecimento ? `${item.km || item.km_abastecimento} km` : '-'}</td>
                            <td>{item.cupom || item.notaFiscal || '-'}</td>
                            <td>
                              {temFoto ? (
                                <button
                                  className={`${styles.btnAction} ${styles.actionBtn}`}
                                  onClick={() => setFotoVisualizando({
                                    ...item,
                                    fotoUrl: temFoto
                                  })}
                                  title="Ver Comprovante / Foto"
                                  style={{ color: '#0ea5e9', background: 'transparent' }}
                                >
                                  <Camera size={18} />
                                </button>
                              ) : (
                                <span style={{ color: 'var(--cor-texto-secundario)' }}>-</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={isAdmin ? "12" : "11"} className={styles.emptyTableText}>
                          Nenhum abastecimento em postos externos encontrado com os filtros aplicados.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              ) : (
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Data</th>
                      <th>Prazo Entrega</th>
                      <th>Fornecedor</th>
                      <th>Produto</th>
                      <th>Qtd (L)</th>
                      <th>Nota Fiscal</th>
                      <th>Valor Un.</th>
                      {isAdmin && <th>Valor Total</th>}
                      <th>Destino</th>
                      <th>Situação (Auto)</th>
                      <th>Saldo</th>
                      <th style={{ width: '50px' }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {listaParaExibicao.length > 0 ? (
                      listaParaExibicao.map((ent, idx) => (
                        <tr key={ent.id || idx}>
                          <td>{new Date(ent.data).toLocaleDateString('pt-BR')}</td>
                          <td>{ent.prazoEntrega ? new Date(ent.prazoEntrega + 'T12:00:00').toLocaleDateString('pt-BR') : '-'}</td>
                          <td>{ent.fornecedor}</td>
                          <td>{ent.produto}</td>
                          <td>{ent.quantidade ? parseMoeda(ent.quantidade).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}</td>
                          <td>{ent.notaFiscal || '-'}</td>
                          <td>{formatMoeda(ent.valorUn)}</td>
                          {isAdmin && <td>{formatMoeda(ent.valorTotal)}</td>}
                          <td>{ent.estoque}</td>
                          <td>
                            <span className={
                              ent.situacaoAuto === 'INTEGRO' ? styles.statusIntegro :
                                ent.situacaoAuto === 'EM CONSUMO' ? styles.statusEmConsumo :
                                  ent.situacaoAuto === 'AGUARDANDO COMBUSTIVEL' ? styles.statusAguardando :
                                    styles.statusEsgotado
                            }>
                              {ent.situacaoAuto}
                              {ent.situacaoForcada ? ' (Manual)' : ''}
                            </span>
                          </td>
                          <td style={{ fontWeight: 'bold' }}>{ent.saldoRestante.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L</td>
                          <td>
                            {ent.situacaoAuto === 'AGUARDANDO COMBUSTIVEL' ? (
                              <div style={{ display: 'flex', gap: '8px' }}>
                                <button
                                  className={`${styles.btnAction} ${styles.actionBtn}`}
                                  onClick={() => setVisualizandoEntrada(ent)}
                                  title="Ver Detalhes do Pedido (Recebimento exclusivo via Almoxarifado)"
                                  style={{ color: '#0ea5e9', background: 'transparent' }}
                                >
                                  <Eye size={18} />
                                </button>
                              </div>
                            ) : (
                              <div style={{ display: 'flex', gap: '8px' }}>
                                <button
                                  className={`${styles.btnAction} ${styles.actionBtn}`}
                                  onClick={() => setVisualizandoEntrada(ent)}
                                  title="Ver Detalhes do Combustível"
                                  style={{ color: '#0ea5e9', background: 'transparent' }}
                                >
                                  <Eye size={18} />
                                </button>
                                <button
                                  className={`${styles.btnAction} ${styles.actionBtn}`}
                                  onClick={() => setEditandoSituacao(ent)}
                                  title="Alterar Situação Manualmente"
                                  style={{ color: 'var(--cor-texto-secundario)', background: 'transparent' }}
                                >
                                  <Edit size={18} />
                                </button>
                                <button
                                  className={`${styles.btnAction} ${styles.actionBtn}`}
                                  onClick={() => setDescarteEntradaSelecionada(ent)}
                                  title="Descarte de Borra"
                                  style={{ color: 'var(--cor-erro)', background: 'transparent' }}
                                >
                                  <Droplet size={18} />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={isAdmin ? "12" : "11"} className={styles.emptyTableText}>
                          Nenhuma entrada de combustível registrada.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}

      {descarteEntradaSelecionada && ReactDOM.createPortal(
        <FormularioDescarte
          entrada={descarteEntradaSelecionada}
          onClose={() => setDescarteEntradaSelecionada(null)}
          onSuccess={() => fetchData()}
        />,
        document.body
      )}

      {visualizandoEntrada && ReactDOM.createPortal(
        <ModalDetalhesCombustivel
          entrada={visualizandoEntrada}
          onClose={() => setVisualizandoEntrada(null)}
        />,
        document.body
      )}

      {/* MODAL DE EDIÇÃO DE SITUAÇÃO */}
      {editandoSituacao && (
        <div className={styles.modalEditOverlay}>
          <div className={styles.modalEditContent}>
            <div className={styles.modalEditHeader}>
              <h3 className={styles.modalEditTitle}>Forçar Situação</h3>
              <button onClick={() => setEditandoSituacao(null)} className={styles.modalEditClose}><X size={20} /></button>
            </div>
            <p className={styles.modalEditSubtitle}>
              Altere a situação da nota fiscal manualmente. Isso ignorará o cálculo automático.
            </p>
            <div className={styles.modalEditActions}>
              <button
                onClick={() => handleUpdateSituacaoForcada(editandoSituacao.id, 'INTEGRO')}
                className={`${styles.btnForceStatus} ${styles.btnForceIntegro}`}
              >
                Marcar como ÍNTEGRO
              </button>
              <button
                onClick={() => handleUpdateSituacaoForcada(editandoSituacao.id, 'EM CONSUMO')}
                className={`${styles.btnForceStatus} ${styles.btnForceConsumo}`}
              >
                Marcar como EM CONSUMO
              </button>
              <button
                onClick={() => handleUpdateSituacaoForcada(editandoSituacao.id, 'ESGOTADO')}
                className={`${styles.btnForceStatus} ${styles.btnForceEsgotado}`}
              >
                Marcar como ESGOTADO
              </button>
              <button
                onClick={() => handleUpdateSituacaoForcada(editandoSituacao.id, '')}
                className={`${styles.btnForceStatus} ${styles.btnForceAuto}`}
              >
                Voltar para o Automático
              </button>
            </div>
          </div>
        </div>
      )}
      {/* MODAL DE VISUALIZAÇÃO DE FOTO/COMPROVANTE */}
      {fotoVisualizando && ReactDOM.createPortal(
        <div className={styles.modalOverlay} onClick={() => setFotoVisualizando(null)}>
          <div className={styles.modalFotoContent} onClick={e => e.stopPropagation()}>
            <div className={styles.modalFotoHeader}>
              <div>
                <h3 className={styles.modalFotoTitle}>Comprovante de Abastecimento</h3>
                <p className={styles.modalFotoSubtitle}>
                  Req. Nº {fotoVisualizando.numeroRequisicao || fotoVisualizando.id} • {fotoVisualizando.veiculo || fotoVisualizando.placa} • {fotoVisualizando.fornecedor || fotoVisualizando.tanque_origem || 'ORIENTE'}
                </p>
              </div>
              <button onClick={() => setFotoVisualizando(null)} className={styles.closeBtn}>
                <X size={22} />
              </button>
            </div>
            <div className={styles.modalFotoBody}>
              <img
                src={fotoVisualizando.fotoUrl}
                alt="Comprovante de Abastecimento"
                className={styles.modalFotoImg}
              />
            </div>
            <div className={styles.modalFotoFooter}>
              <span><strong>Motorista:</strong> {fotoVisualizando.motorista || fotoVisualizando.requisitante || '-'}</span>
              <span><strong>Data:</strong> {formatarDataHora(fotoVisualizando.data_hora || fotoVisualizando.data)}</span>
              <span><strong>Qtd:</strong> {parseMoeda(fotoVisualizando.qtde || fotoVisualizando.litros).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L</span>
              {isAdmin && <span><strong>Total:</strong> {formatMoeda(fotoVisualizando.valorTotal || fotoVisualizando.valor_total)}</span>}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default EstoqueCombustivel;


