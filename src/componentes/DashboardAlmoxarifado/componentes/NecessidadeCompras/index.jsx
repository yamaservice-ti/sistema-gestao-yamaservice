import { useState, useEffect, useMemo, useRef } from 'react';
import {
  AlertTriangle, ShoppingCart, X, PackagePlus, Box,
  Search, CheckCircle2, RefreshCw,
  PlusCircle, Tag, Trash2, Layers,
  LayoutGrid, List, Building2,
  History, ArrowUpDown, XCircle, Fuel
} from 'lucide-react';
import styles from './NecessidadeCompras.module.css';
import ModalCancelarRequisicao from '../../../ModalCancelarRequisicao';
import CardsRequisicoesAlmox from './componentes/CardsRequisicoesAlmox';
import ModalConfirmarRequisicaoAlmox from './componentes/ModalConfirmarRequisicaoAlmox';
import ModalSolicitarCombustivel from './componentes/ModalSolicitarCombustivel';
import ModalProdutoAvulsoAlmox from './componentes/ModalProdutoAvulsoAlmox';
import ModalCatalogoMercadoLivre from './componentes/ModalCatalogoMercadoLivre';
import ModalHistoricoProdutoAlmox from './componentes/ModalHistoricoProdutoAlmox';
import {
  obterBadgeInfo,
  obterRotuloUnidade,
  permiteDecimais,
  formatarQuantidadeComUnidade,
  parseQuantidadePorUnidade
} from '../../../../utils/classificadorUnidades';
import { SETORES_OMIE, normalizarSetor } from '../../../../utils/setoresOmie';
import { limparNomeUsuario } from '../../../DashboardCompras/componentes/CabecalhoCardRequisicao/CabecalhoCardRequisicao';
import { useNotification } from '../../../../contextos/NotificationContext';

const DEPARTAMENTOS_PADRAO = [
  'ALMOXARIFADO',
  'MECANICA',
  'TRANSPORTE / FROTA',
  'SERRALHEIRO',
  'ELETRICA',
  'ELETRONICA',
  'ADMINISTRATIVO',
  'DIRETORIA',
  'COMPRAS',
  'LUBRIFICACAO',
  'BORRACHARIA',
  'SERVICO GERAL',
  'PRODUCAO'
];

// Helper para identificação e separação rigorosa de origem da requisição
const detectarOrigemRequisicao = (req) => {
  if (!req) return 'ALMOXARIFADO';

  const orig = String(req.origem || '').toLowerCase();
  const origCriacao = String(req.origemCriacao || '').toLowerCase();
  const sol = String(req.solicitante || req.criadoPor || req.usuarioCriacao || '').toLowerCase();
  const cat = String(req.categoriaCompra || '').toLowerCase();
  const dep = String(req.departamento || req.centroCusto || '').toLowerCase();
  const cfop = String(req.cfop || '');
  const tipo = String(req.tipo || '').toLowerCase();

  // 1. Saídas de balcão e cupons gerados pelo NovaRequisicao (NÃO pertencem ao processo de Compras)
  if (
    orig === 'balcao_almoxarifado' ||
    orig.includes('balcao') ||
    cfop === '5.949' ||
    (tipo === 'saida' && !req.status_compras) ||
    (req.status === 'finalizado' && !req.status_compras && !req.pedidos_omie && !cat.includes('reposi'))
  ) {
    return 'BALCAO';
  }

  // 2. Requisições do fluxo Compras / Diretoria (NovaRequisicaoCompras ou geradas pela Diretoria)
  if (
    orig === 'compras_diretoria' ||
    orig === 'compras' ||
    orig === 'diretoria' ||
    origCriacao === 'compras' ||
    origCriacao === 'diretoria' ||
    cat.includes('diretoria') ||
    dep.includes('diretor') ||
    sol.includes('diretor')
  ) {
    return 'COMPRAS_DIRETORIA';
  }

  // 3. Requisições de reposição de estoque do Almoxarifado
  return 'ALMOXARIFADO';
};

const extrairSetor = (prod) => {
  if (!prod) return '-';
  const c = prod.caracteristicas || [];
  const s = c.find(x => (x.cNomeCaract || x.nome || x.cNomeCaracteristica)?.toUpperCase() === 'SETOR');
  const val = s ? (s.cConteudo !== undefined ? s.cConteudo : (s.conteudo !== undefined ? s.conteudo : '')) : (prod.setor || '');
  return val ? normalizarSetor(val) : '-';
};

const getCorSetor = (setor) => {
  const s = String(setor || '').trim().toUpperCase();
  switch (s) {
    case 'ALMOXARIFADO':
      return { bg: 'rgba(255, 107, 0, 0.12)', border: 'rgba(255, 107, 0, 0.35)', color: 'var(--cor-destaque)' };
    case 'MECANICA':
      return { bg: 'rgba(59, 130, 246, 0.12)', border: 'rgba(59, 130, 246, 0.35)', color: '#3b82f6' };
    case 'ELETRICA':
      return { bg: 'rgba(234, 179, 8, 0.12)', border: 'rgba(234, 179, 8, 0.35)', color: '#eab308' };
    case 'SERRALHEIRO':
      return { bg: 'rgba(168, 85, 247, 0.12)', border: 'rgba(168, 85, 247, 0.35)', color: '#a855f7' };
    case 'ELETRONICA':
      return { bg: 'rgba(6, 182, 212, 0.12)', border: 'rgba(6, 182, 212, 0.35)', color: '#06b6d4' };
    case 'LOGISTICA':
      return { bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.35)', color: '#10b981' };
    case 'CONSTRUCAO CIVIL':
      return { bg: 'rgba(249, 115, 22, 0.12)', border: 'rgba(249, 115, 22, 0.35)', color: '#f97316' };
    case 'METALURGICA':
      return { bg: 'rgba(236, 72, 153, 0.12)', border: 'rgba(236, 72, 153, 0.35)', color: '#ec4899' };
    case 'SLD':
      return { bg: 'rgba(99, 102, 241, 0.12)', border: 'rgba(99, 102, 241, 0.35)', color: '#6366f1' };
    default:
      return { bg: 'var(--cor-fundo-sutil)', border: 'var(--cor-borda-cartao)', color: 'var(--cor-texto-secundario)' };
  }
};

const formatarDataHora = (dataStr) => {
  if (!dataStr) return '-';
  try {
    const d = new Date(dataStr);
    if (isNaN(d.getTime())) return dataStr;
    return `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  } catch {
    return dataStr;
  }
};

const extrairEndereco = (prod) => {
  if (!prod) return '-';
  const c = prod.caracteristicas || [];
  const end = c.find(x => {
    const n = (x.cNomeCaract || x.nome || '').toUpperCase();
    return n === 'ENDEREÇO' || n === 'ENDERECO' || n === 'LOCALIZAÇÃO' || n === 'LOCALIZACAO';
  });
  if (end) return end.cConteudo || end.conteudo || '-';

  const corredor = c.find(x => (x.cNomeCaract || x.nome)?.toUpperCase() === 'CORREDOR');
  const prateleira = c.find(x => (x.cNomeCaract || x.nome)?.toUpperCase() === 'PRATELEIRA');
  if (corredor || prateleira) {
    const cVal = corredor?.cConteudo || corredor?.conteudo || '-';
    const pVal = prateleira?.cConteudo || prateleira?.conteudo || '-';
    return `Corr: ${cVal} / Prat: ${pVal}`;
  }

  return prod.endereco || prod.localizacao || '-';
};

const extrairMarca = (prod) => {
  if (!prod) return '-';
  const c = prod.caracteristicas || [];
  const m = c.find(x => (x.cNomeCaract || x.nome)?.toUpperCase() === 'MARCA');
  if (m) return m.cConteudo || m.conteudo || '-';
  return prod.marca || '-';
};

const formatarDescricaoLimpa = (texto) => {
  if (!texto) return '';
  return String(texto)
    .replace(/&quot;/gi, '"')
    .replace(/&#34;/g, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
};

const obterStatusCompraConfig = (statusCompras) => {
  switch (statusCompras) {
    case 'pendente_cotacao':
    case 'em_concorrencia':
      return {
        label: 'Aguardando Cotação',
        corDot: '#eab308', // 🟡 Amarelo
        corBorda: 'rgba(234, 179, 8, 0.4)',
        corBg: 'rgba(234, 179, 8, 0.12)'
      };
    case 'em_orcamento':
    case 'aguardando_aprovacao':
      return {
        label: 'Em Orçamento',
        corDot: '#f97316', // 🟠 Laranja
        corBorda: 'rgba(249, 115, 22, 0.4)',
        corBg: 'rgba(249, 115, 22, 0.12)'
      };
    case 'pedido_gerado':
      return {
        label: 'Pedido Feito (Omie)',
        corDot: '#3b82f6', // 🔵 Azul
        corBorda: 'rgba(59, 130, 246, 0.4)',
        corBg: 'rgba(59, 130, 246, 0.12)'
      };
    case 'aguardando_combustivel':
      return {
        label: 'Aguardando Descarga no Pátio',
        corDot: '#a855f7',
        corBorda: 'rgba(168, 85, 247, 0.4)',
        corBg: 'rgba(168, 85, 247, 0.12)'
      };
    case 'aguardando_nfe':
    case 'concluido':
      return {
        label: 'Aguardando NF-e / Entrada',
        corDot: '#a855f7', // 🟣 Roxo
        corBorda: 'rgba(168, 85, 247, 0.4)',
        corBg: 'rgba(168, 85, 247, 0.12)'
      };
    case 'entregue':
    case 'entregue_consumo':
      return {
        label: statusCompras === 'entregue_consumo' ? 'Entregue (Uso e Consumo)' : 'Entregue no Almoxarifado',
        corDot: '#10b981', // 🟢 Verde
        corBorda: 'rgba(16, 185, 129, 0.4)',
        corBg: 'rgba(16, 185, 129, 0.12)'
      };
    case 'entregue_parcial':
      return {
        label: 'Entregue Parcial',
        corDot: '#f59e0b', // 🟠 Âmbar
        corBorda: 'rgba(245, 158, 11, 0.4)',
        corBg: 'rgba(245, 158, 11, 0.12)'
      };
    case 'cancelado':
      return {
        label: 'Cancelada',
        corDot: '#ef4444', // 🔴 Vermelho
        corBorda: 'rgba(239, 68, 68, 0.4)',
        corBg: 'rgba(239, 68, 68, 0.12)'
      };
    default:
      return {
        label: 'Aguardando Cotação',
        corDot: '#eab308',
        corBorda: 'rgba(234, 179, 8, 0.4)',
        corBg: 'rgba(234, 179, 8, 0.12)'
      };
  }
};

const NecessidadeCompras = ({ produtos, onUpdate }) => {
  const { socket } = useNotification() || {};
  const [selecionados, setSelecionados] = useState([]);
  const [modalAvulso, setModalAvulso] = useState(false);
  const [itemAvulsoEditando, setItemAvulsoEditando] = useState(null);
  const [modalCatalogo, setModalCatalogo] = useState(false);
  const [modalConfirmacao, setModalConfirmacao] = useState(false);
  const [modalCombustivel, setModalCombustivel] = useState(false);
  const [modalCancelarReq, setModalCancelarReq] = useState({ aberto: false, requisicao: null });
  const [reqEditandoItensId, setReqEditandoItensId] = useState(null);
  const [salvandoAdicaoEdicao, setSalvandoAdicaoEdicao] = useState(false);
  const salvandoAdicaoReqRef = useRef(false);
  const [projetos, setProjetos] = useState([]);
  const [osList, setOsList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [mensagem, setMensagem] = useState(null);

  // Estados do Modal de Adicionar do Catálogo Estilo Mercado Livre (Keyboard-First)
  const [termoBuscaCatalogo, setTermoBuscaCatalogo] = useState('');
  const [indiceFocado, setIndiceFocado] = useState(0);
  const [quantidadesPorCodigo, setQuantidadesPorCodigo] = useState({});
  const [gavetaCarrinhoAberta, setGavetaCarrinhoAberta] = useState(false);
  const [feedbackItemAdicionado, setFeedbackItemAdicionado] = useState(null);
  const buscaCatalogoInputRef = useRef(null);
  const qtdInputsRefs = useRef({});
  const cardRefs = useRef({});
  const feedbackTimeoutRef = useRef(null);

  // Controle de abas, filtros e setor
  const [filtroAba, setFiltroAba] = useState('pendentes'); // 'pendentes' | 'pedidos' | 'recebidos' | 'todos'
  const [busca, setBusca] = useState('');
  const [filtroSetor, setFiltroSetor] = useState('TODOS');
  const [ordenacao, setOrdenacao] = useState('urgencia'); // 'urgencia' | 'menor_estoque' | 'nome' | 'codigo'
  const [produtoHistoricoSelecionado, setProdutoHistoricoSelecionado] = useState(null);
  const [departamento, setDepartamento] = useState('ALMOXARIFADO');
  const [departamentosList, setDepartamentosList] = useState(DEPARTAMENTOS_PADRAO);

  // Requisições criadas no sistema (visão em Cards)
  const [requisicoesList, setRequisicoesList] = useState([]);
  const [loadingRequisicoes, setLoadingRequisicoes] = useState(false);
  const [modoVisualizacaoPedidos, setModoVisualizacaoPedidos] = useState('cards'); // 'cards' | 'tabela'
  const [cardsExpandidos, setCardsExpandidos] = useState({});

  const toggleCardExpandido = (id) => {
    setCardsExpandidos(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const fetchRequisicoes = async (silent = false) => {
    try {
      if (!silent) setLoadingRequisicoes(true);
      const res = await fetch('/api/requisicoes');
      if (res.ok) {
        const data = await res.json();
        setRequisicoesList(Array.isArray(data) ? data : []);
      }
    } catch (err) {
      console.error('Erro ao buscar requisições:', err);
    } finally {
      if (!silent) setLoadingRequisicoes(false);
    }
  };

  const reqEditandoItens = useMemo(() => {
    if (!reqEditandoItensId) return null;
    return (requisicoesList || []).find(r => String(r.id) === String(reqEditandoItensId)) || null;
  }, [requisicoesList, reqEditandoItensId]);

  // Itens finais que vão para o modal de confirmação
  const [itensConfirmacao, setItensConfirmacao] = useState([]);

  const [formAvulso, setFormAvulso] = useState({
    descricao: '',
    quantidade: 1,
    unidade: 'UN',
    setor: '',
    especificacao: ''
  });

  const [projetoGlobal, setProjetoGlobal] = useState('');
  const [sugestaoEntrega, setSugestaoEntrega] = useState('');
  const [categoriaCompra, setCategoriaCompra] = useState('Reposição de Estoque');

  // Campos compartilhados com o fluxo de compras (apenas nome completo, sem login)
  const usuarioLogadoPadrao = (() => {
    try {
      const u = JSON.parse(localStorage.getItem('almoxarifado_user') || '{}');
      const nome = (u.nome || u.name || '').trim();
      const login = (u.username || u.usuario || u.login || '').trim();
      return nome || login || 'Almoxarifado';
    } catch {
      return 'Almoxarifado';
    }
  })();

  const [solicitante, setSolicitante] = useState('');
  const [erroSolicitante, setErroSolicitante] = useState(false);
  const [erroSugestaoEntrega, setErroSugestaoEntrega] = useState(false);
  const solicitanteInputRef = useRef(null);
  const sugestaoEntregaInputRef = useRef(null);
  const hojeStr = useMemo(() => new Date().toISOString().split('T')[0], []);
  const [urgencia, setUrgencia] = useState('NORMAL');
  const [justificativa, setJustificativa] = useState('');
  const [colaboradoresList, setColaboradoresList] = useState([]);

  // Filtra itens abaixo do estoque mínimo
  const produtosAbaixoMinimo = (produtos || []).filter(p =>
    Number(p.estoque_minimo || 0) > 0 && Number(p.quantidade_estoque || 0) <= Number(p.estoque_minimo || 0)
  );

  // Divide entre itens pendentes e com pedido em andamento
  const produtosPendentes = produtosAbaixoMinimo.filter(p => (Number(p.quantidade_pedida) || 0) === 0 && !p.em_compra);
  const produtosJaPedidos = (produtos || []).filter(p => (Number(p.quantidade_pedida) || 0) > 0 || Boolean(p.em_compra));

  // Todos os itens gerenciados pelo painel: abaixo do mínimo OU com compra ativa
  const todosEmAlerta = (produtos || []).filter(p =>
    (Number(p.estoque_minimo || 0) > 0 && Number(p.quantidade_estoque || 0) <= Number(p.estoque_minimo || 0)) ||
    (Number(p.quantidade_pedida) || 0) > 0 ||
    Boolean(p.em_compra)
  );

  // No painel do Almoxarifado (NecessidadeCompras), exibe SOMENTE requisições criadas pelo Almoxarifado!
  // Requisições criadas pelo Compras / Diretoria (NovaRequisicaoCompras) são tratadas no setor de Compras.
  const requisicoesCompras = useMemo(() => {
    return (requisicoesList || []).filter(r => {
      // 1. Descarta categoricamente qualquer saída de balcão do NovaRequisicao
      // 2. Descarta requisições criadas pelo Compras / Diretoria (pertencem ao Compras)
      const origemDetectada = detectarOrigemRequisicao(r);
      if (origemDetectada !== 'ALMOXARIFADO') {
        return false;
      }

      const tipo = String(r.tipo || '').toLowerCase();
      if (tipo === 'saida' && !r.status_compras) {
        return false;
      }

      // 2. Garante que seja pertencente ao fluxo de compras ou reposição
      const cat = String(r.categoriaCompra || '').toLowerCase();
      const orig = String(r.origem || '').toLowerCase();
      const temStatusCompras = Boolean(r.status_compras);
      const ehReposicao = tipo === 'reposicao' || cat.includes('reposi');
      const ehOrigemValida = orig === 'almoxarifado' || orig === 'almoxarifado_reposicao';

      return temStatusCompras || ehReposicao || ehOrigemValida;
    });
  }, [requisicoesList]);

  // Separação das requisições do Almoxarifado entre 'Em Processo', 'Recebidos no Estoque' e 'Canceladas'
  const requisicoesEmProcesso = useMemo(() => {
    return requisicoesCompras.filter(r => {
      const st = String(r.status_compras || r.status || '').toLowerCase();
      const temRecebimentoFisico = Boolean(r.dataRecebimentoFisico || r.recebimentoFisico);
      return !st.includes('cancel') && !temRecebimentoFisico && !st.includes('recebid') && !st.includes('entregu');
    });
  }, [requisicoesCompras]);

  const requisicoesRecebidas = useMemo(() => {
    return (requisicoesList || []).filter(r => {
      const origemDetectada = detectarOrigemRequisicao(r);
      if (!['ALMOXARIFADO', 'COMPRAS_DIRETORIA', 'COMPRAS', 'DIRETORIA'].includes(origemDetectada)) {
        return false;
      }
      const tipo = String(r.tipo || '').toLowerCase();
      if (tipo === 'saida' && !r.status_compras) {
        return false;
      }
      const st = String(r.status_compras || r.status || '').toLowerCase();
      const temRecebimentoFisico = Boolean(r.dataRecebimentoFisico || r.recebimentoFisico);
      return !st.includes('cancel') && (
        temRecebimentoFisico ||
        st === 'entregue' ||
        st === 'entregue_parcial' ||
        st === 'entregue_consumo' ||
        st === 'recebido_almoxarifado'
      );
    });
  }, [requisicoesList]);

  const produtosRecebidos = useMemo(() => {
    const mapaProdutos = new Map();
    (produtos || []).forEach(p => {
      const cod = String(p.codigo || '').trim().toUpperCase();
      if (cod) mapaProdutos.set(cod, p);
    });

    const lista = [];
    requisicoesRecebidas.forEach(r => {
      const st = String(r.status_compras || r.status || '').toLowerCase();
      const dataRec = r.dataRecebimentoFisico || r.recebimentoFisico?.data || r.atualizado_em || r.data;
      const isParcial = st === 'entregue_parcial' || Boolean(r.recebimentoFisico?.isParcial);
      const reqNum = r.numero || String(r.id || '').slice(-6);

      (r.itens || []).forEach((it, idx) => {
        const cod = String(it.codigo || '').trim().toUpperCase();
        const prodCatalogo = (cod && mapaProdutos.get(cod)) || (produtos || []).find(
          p => String(p.descricao || '').trim().toLowerCase() === String(it.descricao || '').trim().toLowerCase()
        ) || {};

        lista.push({
          ...prodCatalogo,
          ...it,
          id: `${r.id}-${cod || idx}`,
          codigo: it.codigo || prodCatalogo.codigo || '-',
          descricao: it.descricao || prodCatalogo.descricao || '-',
          quantidade_estoque: prodCatalogo.quantidade_estoque ?? 0,
          estoque_minimo: prodCatalogo.estoque_minimo ?? 0,
          ultimo_recebimento_info: {
            dataRecebimento: dataRec,
            isParcial,
            reqId: reqNum
          }
        });
      });
    });

    return lista;
  }, [requisicoesRecebidas, produtos]);

  const requisicoesCanceladas = useMemo(() => {
    return requisicoesCompras.filter(r => {
      const st = String(r.status_compras || r.status || '').toLowerCase();
      return st.includes('cancel');
    });
  }, [requisicoesCompras]);

  const totalMateriaisEmProcesso = useMemo(() => {
    return requisicoesEmProcesso.reduce((acc, r) => acc + (r.itens?.length || 0), 0);
  }, [requisicoesEmProcesso]);

  const totalMateriaisRecebidos = useMemo(() => {
    return requisicoesRecebidas.reduce((acc, r) => acc + (r.itens?.length || 0), 0);
  }, [requisicoesRecebidas]);

  // Materiais das requisições canceladas para visualização em tabela de auditoria
  const produtosCancelados = useMemo(() => {
    const lista = [];
    requisicoesCanceladas.forEach(req => {
      const dataCanc = req.data_cancelamento || req.atualizado_em || req.dataHora;
      const motivoCanc = req.motivo_cancelamento || req.motivo || 'Cancelado pelo Almoxarifado / Compras';
      const canceladoPor = req.cancelado_por || req.atualizadoPor || req.solicitante || 'Almoxarifado';

      (req.itens || []).forEach((item, idx) => {
        const codLimpo = String(item.codigo || '').trim().toLowerCase();
        const prodOriginal = (produtos || []).find(p => String(p.codigo || '').trim().toLowerCase() === codLimpo);

        lista.push({
          ...(prodOriginal || {}),
          ...item,
          uniqueKey: `canc_${req.id}_${item.codigo || idx}`,
          codigo: item.codigo || prodOriginal?.codigo || '-',
          descricao: item.descricao || prodOriginal?.descricao || 'Produto sem descrição',
          unidade: item.unidade || prodOriginal?.unidade || 'UN',
          quantidade_estoque: prodOriginal?.quantidade_estoque ?? item.quantidade_estoque ?? 0,
          estoque_minimo: prodOriginal?.estoque_minimo ?? item.estoque_minimo ?? 0,
          quantidade_cancelada: item.quantidade || item.quantidade_pedida || 0,
          is_cancelado: true,
          req_cancelada_id: req.id,
          motivo_cancelamento: motivoCanc,
          cancelado_por: canceladoPor,
          data_cancelamento: dataCanc,
          solicitante_original: req.solicitante || 'Almoxarifado',
          setor: item.setor || req.setor || req.departamento || prodOriginal?.setor || '-'
        });
      });
    });
    return lista;
  }, [requisicoesCanceladas, produtos]);

  // Itens exibidos de acordo com a aba, termo de busca e setor
  const listaBase = useMemo(() => {
    if (filtroAba === 'pendentes') return produtosPendentes;
    if (filtroAba === 'pedidos') return produtosJaPedidos;
    if (filtroAba === 'recebidos') return produtosRecebidos;
    if (filtroAba === 'canceladas') return produtosCancelados;
    return produtosPendentes;
  }, [filtroAba, produtosPendentes, produtosJaPedidos, produtosRecebidos, produtosCancelados]);

  // Contadores dinâmicos para os Chips de Setor
  const contagemPorSetor = useMemo(() => {
    const mapa = { TODOS: listaBase.length, OUTROS: 0 };
    SETORES_OMIE.forEach(s => {
      mapa[s] = 0;
    });

    listaBase.forEach(p => {
      const s = String(extrairSetor(p) || '').trim().toUpperCase();
      if (SETORES_OMIE.includes(s)) {
        mapa[s] = (mapa[s] || 0) + 1;
      } else {
        mapa.OUTROS = (mapa.OUTROS || 0) + 1;
      }
    });

    return mapa;
  }, [listaBase]);

  const produtosExibidos = useMemo(() => {
    let filtrados = listaBase.filter(p => {
      // 1. Filtro por Busca
      if (busca.trim()) {
        const termo = busca.toLowerCase();
        const cod = String(p.codigo || '').toLowerCase();
        const desc = String(p.descricao || '').toLowerCase();
        const setor = String(extrairSetor(p) || '').toLowerCase();
        if (!cod.includes(termo) && !desc.includes(termo) && !setor.includes(termo)) {
          return false;
        }
      }

      // 2. Filtro por Setor (Chips Industriais)
      if (filtroSetor !== 'TODOS') {
        const s = String(extrairSetor(p) || '').trim().toUpperCase();
        if (filtroSetor === 'OUTROS') {
          if (SETORES_OMIE.includes(s)) return false;
        } else if (s !== filtroSetor) {
          return false;
        }
      }

      return true;
    });

    // 3. Ordenação Inteligente
    return [...filtrados].sort((a, b) => {
      if (ordenacao === 'urgencia') {
        const defA = Number(a.estoque_minimo || 0) - Number(a.quantidade_estoque || 0);
        const defB = Number(b.estoque_minimo || 0) - Number(b.quantidade_estoque || 0);
        return defB - defA;
      }
      if (ordenacao === 'menor_estoque') {
        return Number(a.quantidade_estoque || 0) - Number(b.quantidade_estoque || 0);
      }
      if (ordenacao === 'nome') {
        return String(a.descricao || '').localeCompare(String(b.descricao || ''));
      }
      if (ordenacao === 'codigo') {
        return String(a.codigo || '').localeCompare(String(b.codigo || ''));
      }
      return 0;
    });
  }, [listaBase, busca, filtroSetor, ordenacao]);

  // Determina a lista base de requisições de acordo com a etapa ativa (Em Processo vs Recebidos)
  const requisicoesAtivasPorAba = useMemo(() => {
    if (filtroAba === 'canceladas') return requisicoesCanceladas;
    if (filtroAba === 'recebidos') return requisicoesRecebidas;
    if (filtroAba === 'pedidos') return requisicoesEmProcesso;
    return requisicoesCompras;
  }, [filtroAba, requisicoesCanceladas, requisicoesRecebidas, requisicoesEmProcesso, requisicoesCompras]);

  // Filtro de requisições por busca e setor (exclusivas do Almoxarifado)
  const requisicoesComprasFiltradas = useMemo(() => {
    return requisicoesAtivasPorAba.filter(req => {
      // 1. Busca textual
      if (busca.trim()) {
        const termo = busca.toLowerCase();
        const idStr = String(req.id || '').toLowerCase();
        const solStr = String(req.solicitante || req.criadoPor || '').toLowerCase();
        const projStr = String(req.projetoDestino || req.numeroOS || '').toLowerCase();
        const obsStr = String(req.observacoes || '').toLowerCase();
        const temItem = Array.isArray(req.itens) && req.itens.some(i =>
          String(i.codigo || '').toLowerCase().includes(termo) ||
          String(i.descricao || '').toLowerCase().includes(termo)
        );
        if (!idStr.includes(termo) && !solStr.includes(termo) && !projStr.includes(termo) && !obsStr.includes(termo) && !temItem) {
          return false;
        }
      }

      // 2. Filtro por Setor
      if (filtroSetor !== 'TODOS') {
        const setorReq = String(req.setor || req.departamento || '').trim().toUpperCase();
        const temItemSetor = Array.isArray(req.itens) && req.itens.some(i => {
          const s = String(i.setor || (i.caracteristicas ? extrairSetor(i) : '') || '').trim().toUpperCase();
          return s === filtroSetor;
        });
        if (setorReq !== filtroSetor && !temItemSetor) {
          return false;
        }
      }

      return true;
    });
  }, [requisicoesAtivasPorAba, busca, filtroSetor]);

  // Catálogo de produtos filtrados no modal Mercado Livre (com prioridade para itens críticos quando busca vazia)
  const produtosCatalogoFiltrados = useMemo(() => {
    const termo = termoBuscaCatalogo.toLowerCase().trim();
    if (!termo) {
      const criticos = (produtos || []).filter(p =>
        Number(p.estoque_minimo || 0) > 0 && Number(p.quantidade_estoque || 0) <= Number(p.estoque_minimo || 0)
      );
      if (criticos.length > 0) return criticos.slice(0, 30);
      return (produtos || []).slice(0, 30);
    }
    return (produtos || []).filter(p => {
      const cod = String(p.codigo || '').toLowerCase();
      const desc = String(p.descricao || '').toLowerCase();
      const ean = String(p.ean || '').toLowerCase();
      const setor = (extrairSetor(p) || '').toLowerCase();
      const end = (extrairEndereco(p) || '').toLowerCase();
      return cod.includes(termo) || desc.includes(termo) || ean.includes(termo) || setor.includes(termo) || end.includes(termo);
    }).slice(0, 50);
  }, [produtos, termoBuscaCatalogo]);

  useEffect(() => {
    const fetchProjetos = async () => {
      try {
        const res = await fetch('/api/projetos');
        if (res.ok) setProjetos(await res.json());
      } catch (err) {
        console.error('Erro ao buscar projetos:', err);
      }
    };

    const fetchOs = async () => {
      try {
        const res = await fetch('/api/os');
        if (res.ok) setOsList(await res.json());
      } catch (err) {
        console.error('Erro ao buscar OS:', err);
      }
    };

    const fetchColaboradores = async () => {
      try {
        const res = await fetch('/api/fornecedores');
        if (res.ok) {
          const dados = await res.json();
          if (Array.isArray(dados)) {
            const listaMapeada = dados
              .map(f => ({
                codigo: f.codigo || f.codigo_cliente_omie || '',
                nome: (f.razao_social || f.nome_fantasia || '').trim(),
                fantasia: (f.nome_fantasia || '').trim()
              }))
              .filter(f => f.nome.length > 0)
              .sort((a, b) => a.nome.localeCompare(b.nome));
            setColaboradoresList(listaMapeada);
          }
        }
      } catch (err) {
        console.warn('Erro ao carregar colaboradores no Almoxarifado:', err);
      }
    };

    const fetchDepartamentos = async () => {
      try {
        const res = await fetch('/api/departamentos');
        if (res.ok) {
          const dados = await res.json();
          if (Array.isArray(dados) && dados.length > 0) {
            const nomesDeps = dados
              .map(d => (d.descricao || d.nome || '').trim().toUpperCase())
              .filter(Boolean);
            const unificados = Array.from(new Set([...DEPARTAMENTOS_PADRAO, ...nomesDeps]));
            setDepartamentosList(unificados);
          }
        }
      } catch (err) {
        console.warn('Erro ao carregar departamentos no Almoxarifado:', err);
      }
    };

    fetchProjetos();
    fetchOs();
    fetchRequisicoes();
    fetchColaboradores();
    fetchDepartamentos();
  }, []);

  useEffect(() => {
    if (!socket) return undefined;
    let timer = null;
    const aoAtualizar = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        fetchRequisicoes(true);
      }, 300);
    };
    socket.on('requisicoes_atualizadas', aoAtualizar);
    return () => {
      clearTimeout(timer);
      socket.off('requisicoes_atualizadas', aoAtualizar);
    };
  }, [socket]);

  useEffect(() => {
    if (!reqEditandoItensId || !reqEditandoItens) return;
    const bloqueada =
      reqEditandoItens.status === 'cancelado' ||
      (reqEditandoItens.status_compras && reqEditandoItens.status_compras !== 'pendente_cotacao');
    if (bloqueada) {
      setModalCatalogo(false);
      setModalAvulso(false);
      setReqEditandoItensId(null);
      setMensagem({
        tipo: 'erro',
        texto: `A REQ #${String(reqEditandoItens.id).slice(-6)} avançou para cotação/concorrência ou foi cancelada e não permite mais edição.`
      });
    }
  }, [reqEditandoItensId, reqEditandoItens]);

  const handleToggleSelectAll = (e) => {
    if (e.target.checked) {
      // Por padrão seleciona os itens da lista exibida
      // Se na aba 'todos', prioriza os pendentes para não gerar duplicidade acidental
      const itensSelecionaveis = produtosExibidos.filter(p =>
        (filtroAba === 'pedidos' || filtroAba === 'canceladas') ? true : (Number(p.quantidade_pedida) || 0) === 0
      );
      setSelecionados(itensSelecionaveis.map(p => p.codigo));
    } else {
      setSelecionados([]);
    }
  };

  const handleToggleSelect = (codigo) => {
    if (selecionados.includes(codigo)) {
      setSelecionados(selecionados.filter(c => c !== codigo));
    } else {
      setSelecionados([...selecionados, codigo]);
    }
  };

  const abrirModalConfirmacao = () => {
    const mapa = new Map();
    [...produtosExibidos, ...todosEmAlerta].forEach(p => {
      if (p && p.codigo && !mapa.has(p.codigo)) mapa.set(p.codigo, p);
    });

    const itens = selecionados
      .map(cod => mapa.get(cod))
      .filter(Boolean)
      .map(p => {
        const estoqueAtual = Number(p.quantidade_estoque || 0);
        const estoqueMin = Number(p.estoque_minimo || 0);
        const qtdSugerida = p.is_cancelado ? (Number(p.quantidade_cancelada) || 1) : Math.max(1, estoqueMin - estoqueAtual);
        const s = extrairSetor(p);
        return {
          idLocal: Date.now() + Math.random(),
          tipo: 'reposicao',
          codigo: p.codigo,
          descricao: p.descricao,
          valor_unitario: p.valor_unitario || 0,
          quantidade: qtdSugerida,
          unidade: p.unidade || 'UN',
          setor: s !== '-' ? s : ''
        };
      });

    setDepartamento('ALMOXARIFADO');
    setSolicitante('');
    setErroSolicitante(false);
      setErroSugestaoEntrega(false);
    setErroSugestaoEntrega(false);
    setItensConfirmacao(itens);
    setModalConfirmacao(true);
  };

  const pedirItemIndividual = (prod) => {
    const estoqueAtual = Number(prod.quantidade_estoque || 0);
    const estoqueMin = Number(prod.estoque_minimo || 0);
    const qtdSugerida = Math.max(1, estoqueMin - estoqueAtual);
    const s = extrairSetor(prod);
    setDepartamento('ALMOXARIFADO');
    setSolicitante('');
    setErroSolicitante(false);
    setItensConfirmacao([{
      idLocal: Date.now() + Math.random(),
      tipo: 'reposicao',
      codigo: prod.codigo,
      descricao: prod.descricao,
      valor_unitario: prod.valor_unitario || 0,
      quantidade: qtdSugerida,
      unidade: prod.unidade || 'UN',
      setor: s !== '-' ? s : ''
    }]);
    setModalConfirmacao(true);
  };

  const aplicarRequisicaoAtualizadaLocal = (reqAtualizada) => {
    if (!reqAtualizada?.id) return;
    setRequisicoesList(prev => prev.map(r => (String(r.id) === String(reqAtualizada.id) ? reqAtualizada : r)));
    if (onUpdate) onUpdate();
  };

  const tratarErroEdicaoRequisicao = async (status, message, exibirAlert = true) => {
    const texto = message || 'Não foi possível atualizar os itens da requisição.';
    setMensagem({ tipo: 'erro', texto });
    if (exibirAlert) {
      alert(texto);
    }
    await fetchRequisicoes(true);
    if (onUpdate) onUpdate();
    if (status === 409 && !String(texto).toLowerCase().includes('já está incluído')) {
      setModalCatalogo(false);
      setModalAvulso(false);
      setReqEditandoItensId(null);
    }
  };

  const verificarItemDuplicadoNaRequisicao = (req, { codigo, descricao, isAvulso }) => {
    const lista = Array.isArray(req?.itens) ? req.itens : [];
    const codUpper = String(codigo || '').trim().toUpperCase();
    const descUpper = String(descricao || '').trim().toUpperCase();
    const ehGenericoOuAvulso = Boolean(isAvulso) ||
      !codUpper ||
      codUpper === 'NOVO' ||
      codUpper.startsWith('NOVO-') ||
      codUpper.startsWith('AVULSO') ||
      codUpper === 'S/COD';

    return lista.some(it => {
      if (!ehGenericoOuAvulso) {
        return String(it?.codigo || '').trim().toUpperCase() === codUpper;
      }
      return Boolean(descUpper) && String(it?.descricao || '').trim().toUpperCase() === descUpper;
    });
  };

  const abrirModalAdicionarEstoqueRequisicao = (req) => {
    setReqEditandoItensId(req.id);
    setTermoBuscaCatalogo('');
    setIndiceFocado(0);
    setGavetaCarrinhoAberta(false);
    setFeedbackItemAdicionado(null);
    setModalCatalogo(true);
    setTimeout(() => buscaCatalogoInputRef.current?.focus(), 80);
  };

  const abrirModalAdicionarAvulsoRequisicao = (req) => {
    setReqEditandoItensId(req.id);
    setItemAvulsoEditando(null);
    setFormAvulso({ descricao: '', quantidade: 1, unidade: 'UN', setor: '', especificacao: '' });
    setModalAvulso(true);
  };

  const handleAlterarQuantidadeItemRequisicao = async (reqId, { codigo, descricao, quantidade }) => {
    try {
      const response = await fetch(`/api/requisicoes/${reqId}/alterar-quantidade-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codigo,
          descricao,
          quantidade,
          usuario: usuarioLogadoPadrao,
          setorOrigem: 'Almoxarifado'
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        await tratarErroEdicaoRequisicao(response.status, data.message || 'Falha ao alterar quantidade do item.');
        return false;
      }

      if (data.requisicao) {
        aplicarRequisicaoAtualizadaLocal(data.requisicao);
      } else {
        await fetchRequisicoes(true);
        if (onUpdate) onUpdate();
      }
      setMensagem({
        tipo: 'sucesso',
        texto: `Quantidade atualizada na REQ #${String(reqId).slice(-6)}.`
      });
      setTimeout(() => setMensagem(null), 5000);
      return true;
    } catch (err) {
      console.error('Erro ao alterar quantidade do item:', err);
      alert('Erro de conexão ao alterar a quantidade do item.');
      return false;
    }
  };

  const handleRemoverItemRequisicao = async (reqId, item) => {
    try {
      const response = await fetch(`/api/requisicoes/${reqId}/remover-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codigo: item.codigo,
          descricao: item.descricao,
          usuario: usuarioLogadoPadrao,
          setorOrigem: 'Almoxarifado'
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        await tratarErroEdicaoRequisicao(response.status, data.message || 'Falha ao remover item da requisição.');
        return false;
      }

      if (data.requisicao) {
        aplicarRequisicaoAtualizadaLocal(data.requisicao);
      } else {
        await fetchRequisicoes(true);
        if (onUpdate) onUpdate();
      }
      setMensagem({
        tipo: 'sucesso',
        texto: `Item "${formatarDescricaoLimpa(item.descricao)}" removido da REQ #${String(reqId).slice(-6)}.`
      });
      setTimeout(() => setMensagem(null), 5000);
      return true;
    } catch (err) {
      console.error('Erro ao remover item da requisição:', err);
      alert('Erro de conexão ao remover item da requisição.');
      return false;
    }
  };

  const abrirModalNovoAvulso = () => {
    setReqEditandoItensId(null);
    setItemAvulsoEditando(null);
    setFormAvulso({ descricao: '', quantidade: 1, unidade: 'UN', setor: '', especificacao: '' });
    setModalAvulso(true);
  };

  const handleEditarAvulso = (item) => {
    setItemAvulsoEditando(item.idLocal);
    setFormAvulso({
      descricao: item.descricao || '',
      quantidade: item.quantidade || 1,
      unidade: item.unidade || 'UN',
      setor: item.setor || '',
      especificacao: item.especificacao || item.observacao || ''
    });
    setModalAvulso(true);
  };

  const fecharModalAvulso = () => {
    setModalAvulso(false);
    setItemAvulsoEditando(null);
    setReqEditandoItensId(null);
    setFormAvulso({ descricao: '', quantidade: 1, unidade: 'UN', setor: '', especificacao: '' });
  };

  const handleSalvarAvulso = async () => {
    if (!formAvulso.descricao.trim()) return;

    const unidadeAvulso = formAvulso.unidade || 'UN';
    const qtdAvulso = parseQuantidadePorUnidade(formAvulso.quantidade, unidadeAvulso);
    if (!Number.isFinite(qtdAvulso) || qtdAvulso <= 0) {
      alert('Informe uma quantidade válida maior que zero.');
      return;
    }
    if (!permiteDecimais(unidadeAvulso) && !Number.isInteger(qtdAvulso)) {
      alert(`Itens com unidade "${obterRotuloUnidade(unidadeAvulso)}" exigem quantidade inteira. Para informar milhar (ex: 8.500), digite 8500 ou 8.500 com os 3 dígitos.`);
      return;
    }

    const setorDef = formAvulso.setor || (filtroSetor !== 'TODOS' && filtroSetor !== 'OUTROS' ? filtroSetor : '');
    const especTexto = formAvulso.especificacao ? formAvulso.especificacao.trim() : '';

    // Modo edição de requisição já enviada (pendente_cotacao)
    if (reqEditandoItens) {
      const descFinal = formAvulso.descricao.trim().toUpperCase();
      if (verificarItemDuplicadoNaRequisicao(reqEditandoItens, { descricao: descFinal, isAvulso: true })) {
        alert('Já existe um item com esta descrição nesta requisição. Edite a quantidade diretamente no card.');
        return;
      }
      if (salvandoAdicaoReqRef.current) return;
      salvandoAdicaoReqRef.current = true;
      setSalvandoAdicaoEdicao(true);
      try {
        const produtoAvulso = {
          codigo: 'NOVO',
          isAvulso: true,
          isItemNovo: true,
          aguardaPrdEntrada: true,
          descricao: descFinal,
          quantidade: qtdAvulso,
          valor_unitario: 0,
          unidade: unidadeAvulso,
          setor: setorDef || '-',
          especificacao: especTexto,
          observacao: especTexto
        };
        const response = await fetch(`/api/requisicoes/${reqEditandoItens.id}/adicionar-item`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            produto: produtoAvulso,
            quantidade: qtdAvulso,
            usuario: usuarioLogadoPadrao,
            setorOrigem: 'Almoxarifado'
          })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          await tratarErroEdicaoRequisicao(response.status, data.message || 'Falha ao adicionar produto novo à requisição.');
          return;
        }
        if (data.requisicao) {
          aplicarRequisicaoAtualizadaLocal(data.requisicao);
        } else {
          await fetchRequisicoes(true);
          if (onUpdate) onUpdate();
        }
        setMensagem({
          tipo: 'sucesso',
          texto: `Produto "${descFinal}" adicionado à REQ #${String(reqEditandoItens.id).slice(-6)}.`
        });
        setTimeout(() => setMensagem(null), 5000);
        fecharModalAvulso();
      } catch (err) {
        console.error('Erro ao adicionar produto avulso na requisição:', err);
        alert('Erro de conexão ao adicionar produto novo à requisição.');
      } finally {
        salvandoAdicaoReqRef.current = false;
        setSalvandoAdicaoEdicao(false);
      }
      return;
    }

    if (itemAvulsoEditando) {
      setItensConfirmacao(prev => prev.map(it => {
        if (it.idLocal === itemAvulsoEditando) {
          return {
            ...it,
            descricao: formAvulso.descricao.trim().toUpperCase(),
            quantidade: qtdAvulso,
            unidade: unidadeAvulso,
            setor: setorDef,
            especificacao: especTexto,
            observacao: especTexto
          };
        }
        return it;
      }));
    } else {
      const codigoAvulsoUnico = `NOVO-${Math.floor(1000 + Math.random() * 9000)}`;
      const novoAvulso = {
        idLocal: Date.now() + Math.random(),
        id: codigoAvulsoUnico,
        tipo: 'avulso',
        codigo: codigoAvulsoUnico,
        isAvulso: true,
        descricao: formAvulso.descricao.trim().toUpperCase(),
        quantidade: qtdAvulso,
        valor_unitario: 0,
        unidade: unidadeAvulso,
        setor: setorDef,
        especificacao: especTexto,
        observacao: especTexto
      };
      setItensConfirmacao(prev => [...prev, novoAvulso]);
    }

    if (!modalConfirmacao) {
      setModalConfirmacao(true);
    }

    fecharModalAvulso();
  };

  const obterQuantidadeInput = (prod) => {
    if (!prod) return 1;
    if (quantidadesPorCodigo[prod.codigo] !== undefined) {
      return quantidadesPorCodigo[prod.codigo];
    }
    const estAtual = Number(prod.quantidade_estoque || 0);
    const estMin = Number(prod.estoque_minimo || 0);
    const sugerida = estMin > estAtual ? Math.max(1, estMin - estAtual) : 1;
    return sugerida;
  };

  const handleAlterarQtdInput = (codigo, valor) => {
    setQuantidadesPorCodigo(prev => ({
      ...prev,
      [codigo]: valor
    }));
  };

  const handleIncrementarQtd = (prod, delta) => {
    if (!prod) return;
    const atual = parseQuantidadePorUnidade(obterQuantidadeInput(prod), prod.unidade) || 1;
    const novo = Math.max(1, atual + delta);
    handleAlterarQtdInput(prod.codigo, novo);
  };

  const scrollParaItem = (idx) => {
    const el = cardRefs.current[idx];
    if (el) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  };

  const focarQtdItem = (codigo) => {
    setTimeout(() => {
      const el = qtdInputsRefs.current[codigo];
      if (el) {
        el.focus();
        el.select();
      }
    }, 40);
  };

  const handleAdicionarItemAoPedido = async (prod, customQtd = null) => {
    if (!prod) return;
    const unidadeProd = prod.unidade || 'UN';
    const qtdNum = parseQuantidadePorUnidade(
      customQtd !== null ? customQtd : obterQuantidadeInput(prod),
      unidadeProd
    );
    if (!Number.isFinite(qtdNum) || qtdNum <= 0) {
      alert('Informe uma quantidade válida maior que zero.');
      return;
    }
    if (!permiteDecimais(unidadeProd) && !Number.isInteger(qtdNum)) {
      alert(`Itens com unidade "${obterRotuloUnidade(unidadeProd)}" exigem quantidade inteira. Para informar milhar (ex: 8.500), digite 8500 ou 8.500 com os 3 dígitos.`);
      return;
    }

    const s = extrairSetor(prod);

    // Modo edição de requisição já enviada (pendente_cotacao)
    if (reqEditandoItens) {
      if (verificarItemDuplicadoNaRequisicao(reqEditandoItens, { codigo: prod.codigo, descricao: prod.descricao, isAvulso: false })) {
        alert('Este produto já está incluído nesta requisição. Edite a quantidade diretamente no card.');
        return;
      }
      if (salvandoAdicaoReqRef.current) return;
      salvandoAdicaoReqRef.current = true;
      setSalvandoAdicaoEdicao(true);
      try {
        const response = await fetch(`/api/requisicoes/${reqEditandoItens.id}/adicionar-item`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            produto: {
              codigo: prod.codigo,
              descricao: prod.descricao,
              valor_unitario: prod.valor_unitario || 0,
              unidade: unidadeProd,
              setor: s !== '-' ? s : '-',
              isAvulso: false
            },
            quantidade: qtdNum,
            usuario: usuarioLogadoPadrao,
            setorOrigem: 'Almoxarifado'
          })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          await tratarErroEdicaoRequisicao(response.status, data.message || 'Falha ao adicionar produto à requisição.');
          return;
        }
        if (data.requisicao) {
          aplicarRequisicaoAtualizadaLocal(data.requisicao);
        } else {
          await fetchRequisicoes(true);
          if (onUpdate) onUpdate();
        }
        setFeedbackItemAdicionado({
          codigo: prod.codigo,
          descricao: prod.descricao,
          quantidade: qtdNum,
          unidade: unidadeProd
        });
        if (feedbackTimeoutRef.current) clearTimeout(feedbackTimeoutRef.current);
        feedbackTimeoutRef.current = setTimeout(() => {
          setFeedbackItemAdicionado(null);
        }, 3500);
        setTimeout(() => {
          if (buscaCatalogoInputRef.current) {
            buscaCatalogoInputRef.current.focus();
            buscaCatalogoInputRef.current.select();
          }
        }, 60);
      } catch (err) {
        console.error('Erro ao adicionar produto na requisição:', err);
        alert('Erro de conexão ao adicionar produto à requisição.');
      } finally {
        salvandoAdicaoReqRef.current = false;
        setSalvandoAdicaoEdicao(false);
      }
      return;
    }

    const novoItem = {
      idLocal: Date.now() + Math.random(),
      tipo: 'reposicao',
      codigo: prod.codigo,
      descricao: prod.descricao,
      valor_unitario: prod.valor_unitario || 0,
      quantidade: qtdNum,
      unidade: unidadeProd,
      setor: s !== '-' ? s : '',
      isAvulso: false
    };

    setItensConfirmacao(prev => {
      const idx = prev.findIndex(item => item.codigo === novoItem.codigo && item.tipo !== 'avulso');
      if (idx >= 0) {
        const atualizados = [...prev];
        const qtdExistente = parseQuantidadePorUnidade(atualizados[idx].quantidade, unidadeProd) || 0;
        atualizados[idx] = {
          ...atualizados[idx],
          quantidade: qtdExistente + qtdNum
        };
        return atualizados;
      }
      return [...prev, novoItem];
    });

    setFeedbackItemAdicionado({
      codigo: prod.codigo,
      descricao: prod.descricao,
      quantidade: qtdNum,
      unidade: prod.unidade || 'UN'
    });

    if (feedbackTimeoutRef.current) clearTimeout(feedbackTimeoutRef.current);
    feedbackTimeoutRef.current = setTimeout(() => {
      setFeedbackItemAdicionado(null);
    }, 3500);

    setTimeout(() => {
      if (buscaCatalogoInputRef.current) {
        buscaCatalogoInputRef.current.focus();
        buscaCatalogoInputRef.current.select();
      }
    }, 60);
  };

  const handleKeyDownBuscaCatalogo = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndiceFocado(prev => {
        const next = Math.min(prev + 1, produtosCatalogoFiltrados.length - 1);
        scrollParaItem(next);
        return next;
      });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndiceFocado(prev => {
        const next = Math.max(prev - 1, 0);
        scrollParaItem(next);
        return next;
      });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const termo = termoBuscaCatalogo.trim().toLowerCase();
      const exato = produtosCatalogoFiltrados.find(p =>
        (p.codigo || '').toLowerCase() === termo ||
        (p.ean || '').toLowerCase() === termo
      );
      if (exato) {
        focarQtdItem(exato.codigo);
        return;
      }
      if (produtosCatalogoFiltrados.length > 0) {
        const ativo = produtosCatalogoFiltrados[indiceFocado] || produtosCatalogoFiltrados[0];
        if (ativo) {
          focarQtdItem(ativo.codigo);
        }
      }
    } else if (e.key === 'Tab' && produtosCatalogoFiltrados.length > 0) {
      e.preventDefault();
      const ativo = produtosCatalogoFiltrados[indiceFocado] || produtosCatalogoFiltrados[0];
      if (ativo) {
        focarQtdItem(ativo.codigo);
      }
    } else if (e.key === 'Escape') {
      setModalCatalogo(false);
    }
  };

  const handleKeyDownQtdItem = (e, prod) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAdicionarItemAoPedido(prod);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      buscaCatalogoInputRef.current?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      handleIncrementarQtd(prod, 1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      handleIncrementarQtd(prod, -1);
    }
  };

  const handleAvancarParaConfirmacao = () => {
    if (itensConfirmacao.length === 0) return;
    setErroSolicitante(false);
    setModalCatalogo(false);
    setGavetaCarrinhoAberta(false);
    setFeedbackItemAdicionado(null);
    setModalConfirmacao(true);
  };

  const handleRemoverItemConfirmacao = (idLocal) => {
    setItensConfirmacao(prev => prev.filter(i => i.idLocal !== idLocal));
  };

  const extrairHistoricoProduto = (prod) => {
    if (!prod || !prod.codigo) return [];
    const codProd = String(prod.codigo || '').trim().toLowerCase();
    const historico = [];

    (requisicoesList || []).forEach(req => {
      const itens = Array.isArray(req.itens) ? req.itens : [];
      const itemCorrespondente = itens.find(i => String(i.codigo || '').trim().toLowerCase() === codProd);

      if (itemCorrespondente) {
        historico.push({
          reqId: req.id,
          data: req.dataRequisicao || req.criadoEm || req.data || null,
          solicitante: req.solicitante || req.criadoPor || 'Almoxarifado',
          status: req.status_compras || req.status || 'PENDENTE',
          quantidade: itemCorrespondente.quantidade || itemCorrespondente.quantidade_pedida || 1,
          unidade: itemCorrespondente.unidade || prod.unidade || 'UN',
          pedidosOmie: req.pedidos_omie || [],
          numeroOS: req.numeroOS || req.projetoDestino || '-',
          departamento: req.departamento || req.setor || '-',
          observacoes: req.observacoes || req.justificativa || itemCorrespondente.observacao || '',
          cancelamento: req.cancelamento || (String(req.status || '').toLowerCase().includes('cancel') ? {
            dataHora: req.cancelado_em || req.dataCancelamento,
            canceladoPor: req.canceladoPor || req.solicitante,
            motivo: req.motivo_cancelamento || req.motivoCancelamento
          } : null)
        });
      }
    });

    historico.sort((a, b) => {
      const dataA = new Date(a.data).getTime() || 0;
      const dataB = new Date(b.data).getTime() || 0;
      return dataB - dataA;
    });

    return historico;
  };

  const handleEnviarNecessidade = async () => {
    if (itensConfirmacao.length === 0) return;

    let hasError = false;

    if (!solicitante || !solicitante.trim()) {
      setErroSolicitante(true);
      hasError = true;
    }

    if (!sugestaoEntrega || !sugestaoEntrega.trim()) {
      setErroSugestaoEntrega(true);
      hasError = true;
    }

    if (hasError) {
      if (!solicitante || !solicitante.trim()) {
        solicitanteInputRef.current?.focus();
      } else if (!sugestaoEntrega || !sugestaoEntrega.trim()) {
        sugestaoEntregaInputRef.current?.focus();
      }
      return;
    }

    // Validação e normalização segura das quantidades antes do envio (evita "8,500" -> 8.5)
    const itensNormalizados = [];
    for (const item of itensConfirmacao) {
      const unidadeItem = item.unidade || 'UN';
      const qtdParsed = parseQuantidadePorUnidade(item.quantidade, unidadeItem);
      if (!Number.isFinite(qtdParsed) || qtdParsed <= 0) {
        alert(`Informe uma quantidade válida maior que zero para o item "${item.descricao}".`);
        return;
      }
      if (!permiteDecimais(unidadeItem) && !Number.isInteger(qtdParsed)) {
        alert(`O item "${item.descricao}" (${obterRotuloUnidade(unidadeItem)}) exige quantidade inteira. Para informar milhar (ex: 8.500), digite 8500 ou 8.500 com os 3 dígitos.`);
        return;
      }
      itensNormalizados.push({
        ...item,
        quantidade: qtdParsed,
        unidade: unidadeItem
      });
    }

    setLoading(true);
    setMensagem(null);

    const agoraIso = new Date().toISOString();
    const nomeUsuario = usuarioLogadoPadrao;

    const requisicaoData = {
      tipo: 'reposicao',
      origem: 'almoxarifado',
      origemCriacao: 'almoxarifado',
      status_compras: 'pendente_cotacao',
      dataRequisicao: agoraIso,
      dataPedidoAlmoxarifado: agoraIso,
      sugestaoEntrega: sugestaoEntrega,
      projetoDestino: projetoGlobal,
      categoriaCompra: categoriaCompra || 'Reposição de Estoque',
      departamento: departamento.trim() || 'ALMOXARIFADO',
      centroCusto: departamento.trim() || 'ALMOXARIFADO',
      setor: departamento.trim() || 'ALMOXARIFADO',
      solicitante: solicitante.trim(),
      criadoPor: nomeUsuario,
      usuarioCriacao: nomeUsuario,
      urgencia: urgencia || 'NORMAL',
      prioridade: urgencia || 'NORMAL',
      observacoes: justificativa.trim() || undefined,
      justificativa: justificativa.trim() || undefined,
      itens: itensNormalizados.map(item => ({
        codigo: item.codigo,
        descricao: item.descricao,
        quantidade: item.quantidade,
        quantidade_original: item.quantidade,
        valor_unitario: item.valor_unitario || 0,
        unidade: item.unidade || 'UN',
        setor: item.setor || '-',
        isAvulso: item.tipo === 'avulso' || item.isAvulso === true,
        especificacao: (item.especificacao || item.observacao || '').trim(),
        observacao: (item.observacao || item.especificacao || '').trim()
      }))
    };

    try {
      const response = await fetch('/api/requisicoes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requisicaoData)
      });

      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error(errBody.message || 'Erro ao enviar necessidade de compras');
      }

      const dataRes = await response.json();
      const numReq = dataRes?.requisicao?.id ? `#${dataRes.requisicao.id}` : '';

      setMensagem({
        tipo: 'sucesso',
        texto: `Requisição ${numReq} enviada para o Compras com sucesso! O pedido agora está organizado em Card para acompanhamento.`
      });
      setSelecionados([]);
      setItensConfirmacao([]);
      setModalConfirmacao(false);
      setJustificativa('');
      setSolicitante('');
      setUrgencia('NORMAL');
      setDepartamento('ALMOXARIFADO');
      setErroSolicitante(false);

      // Atualiza requisições locais e produtos globais
      await fetchRequisicoes();
      if (onUpdate) onUpdate();

      // Muda para aba 'pedidos' com visualização em Cards ativada e o card aberto
      setFiltroAba('pedidos');
      setModoVisualizacaoPedidos('cards');
      if (dataRes?.requisicao?.id) {
        setCardsExpandidos({ [dataRes.requisicao.id]: true });
      }

      setTimeout(() => setMensagem(null), 7000);
    } catch (err) {
      setMensagem({ tipo: 'erro', texto: err.message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.container}>
      {/* Top Header */}
      <div className={styles.header}>
        <div className={styles.headerIcon}>
          <ShoppingCart size={32} />
        </div>
        <div className={styles.headerText}>
          <h1>Necessidade de Compras</h1>
          <p>Controle de reposição de estoque crítico e envio de pedidos de compras.</p>
        </div>
      </div>

      {mensagem && (
        <div style={{
          padding: '14px 18px',
          borderRadius: '10px',
          background: mensagem.tipo === 'sucesso' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
          color: mensagem.tipo === 'sucesso' ? 'var(--cor-sucesso)' : 'var(--cor-erro)',
          border: `1px solid ${mensagem.tipo === 'sucesso' ? 'var(--cor-sucesso)' : 'var(--cor-erro)'}`,
          fontWeight: 600,
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          boxShadow: '0 2px 8px rgba(0,0,0,0.1)'
        }}>
          {mensagem.texto}
        </div>
      )}

      {/* Métricas Resumidas Interativas - Cockpit Industrial de Reposição */}
      <div className={styles.metricasGrid}>
        {/* 1. AGUARDANDO SOLICITAÇÃO (CRÍTICO) */}
        <div
          className={`${styles.metricaCard} ${filtroAba === 'pendentes' ? styles.metricaCardAtivo : ''}`}
          onClick={() => {
            setFiltroAba('pendentes');
            setModoVisualizacaoPedidos('tabela');
          }}
          role="button"
          tabIndex={0}
          title="Materiais abaixo do estoque mínimo que ainda não possuem pedido de compra criado"
        >
          {filtroAba === 'pendentes' && (
            <div className={styles.metricaCardBarraAtiva} style={{ backgroundColor: 'var(--cor-erro)' }} />
          )}
          <div className={styles.metricaCardTopo}>
            <div className={styles.metricaIconeWrapper} style={{ background: 'rgba(239, 68, 68, 0.12)', color: 'var(--cor-erro)' }}>
              <AlertTriangle size={17} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
              <span className={styles.metricaCardTag} style={{ background: 'rgba(239, 68, 68, 0.12)', color: 'var(--cor-erro)' }}>
                Ação Imediata
              </span>
              {filtroAba === 'pendentes' && (
                <span className={styles.metricaCardAtivoBadge}>
                  Visualizando
                </span>
              )}
            </div>
          </div>

          <div className={styles.metricaCorpo}>
            <div className={styles.metricaValorRow}>
              <span className={styles.metricaNumeroGrande} style={{ color: 'var(--cor-erro)' }}>
                {produtosPendentes.length}
              </span>
              <span className={styles.metricaUnidadeLabel}>materiais</span>
            </div>
            <div className={styles.metricaTituloPrincipal}>Aguardando Pedido (Crítico)</div>
            <p className={styles.metricaSubDescricao}>
              Peças críticas com estoque mínimo atingido sem requisição ativa
            </p>
          </div>

          <div className={styles.metricaRodapeStatus}>
            <span style={{ color: 'var(--cor-erro)', fontWeight: 600 }}>● Requer geração de requisição</span>
            <span style={{ color: 'var(--cor-texto-secundario)' }}>Fase 1</span>
          </div>
        </div>

        {/* 2. EM PROCESSO DE COMPRA */}
        <div
          className={`${styles.metricaCard} ${filtroAba === 'pedidos' ? styles.metricaCardAtivo : ''}`}
          onClick={() => {
            setFiltroAba('pedidos');
            setModoVisualizacaoPedidos('cards');
          }}
          role="button"
          tabIndex={0}
          title="Requisições solicitadas pelo Almoxarifado em fase de cotação ou com pedido Omie gerado"
        >
          {filtroAba === 'pedidos' && (
            <div className={styles.metricaCardBarraAtiva} style={{ backgroundColor: 'var(--cor-destaque)' }} />
          )}
          <div className={styles.metricaCardTopo}>
            <div className={styles.metricaIconeWrapper} style={{ background: 'rgba(255, 107, 0, 0.12)', color: 'var(--cor-destaque)' }}>
              <ShoppingCart size={17} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
              <span className={styles.metricaCardTag} style={{ background: 'rgba(255, 107, 0, 0.12)', color: 'var(--cor-destaque)' }}>
                No Compras
              </span>
              {filtroAba === 'pedidos' && (
                <span className={styles.metricaCardAtivoBadge}>
                  Visualizando
                </span>
              )}
            </div>
          </div>

          <div className={styles.metricaCorpo}>
            <div className={styles.metricaValorRow}>
              <span className={styles.metricaNumeroGrande} style={{ color: 'var(--cor-destaque)' }}>
                {requisicoesEmProcesso.length}
              </span>
              <span className={styles.metricaUnidadeLabel}>
                {requisicoesEmProcesso.length === 1 ? 'requisição' : 'requisições'}
              </span>
            </div>
            <div className={styles.metricaTituloPrincipal}>Em Processo de Compra</div>
            <p className={styles.metricaSubDescricao}>
              Peças solicitadas pelo Almoxarifado em cotação ou com pedido Omie emitido
            </p>
          </div>

          <div className={styles.metricaRodapeStatus}>
            <span style={{ color: 'var(--cor-destaque)', fontWeight: 600 }}>
              ● {totalMateriaisEmProcesso || produtosJaPedidos.length} {(totalMateriaisEmProcesso || produtosJaPedidos.length) === 1 ? 'material ativo' : 'materiais ativos'}
            </span>
            <span style={{ color: 'var(--cor-texto-secundario)' }}>Fase 2</span>
          </div>
        </div>

        {/* 3. RECEBIDOS NO ESTOQUE */}
        <div
          className={`${styles.metricaCard} ${filtroAba === 'recebidos' ? styles.metricaCardAtivo : ''}`}
          onClick={() => {
            setFiltroAba('recebidos');
            setModoVisualizacaoPedidos('cards');
          }}
          role="button"
          tabIndex={0}
          title="Requisições com materiais recebidos e conferidos recentemente pelo Almoxarifado"
        >
          {filtroAba === 'recebidos' && (
            <div className={styles.metricaCardBarraAtiva} style={{ backgroundColor: 'var(--cor-sucesso)' }} />
          )}
          <div className={styles.metricaCardTopo}>
            <div className={styles.metricaIconeWrapper} style={{ background: 'rgba(16, 185, 129, 0.12)', color: 'var(--cor-sucesso)' }}>
              <CheckCircle2 size={17} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
              <span className={styles.metricaCardTag} style={{ background: 'rgba(16, 185, 129, 0.12)', color: 'var(--cor-sucesso)' }}>
                Entregue
              </span>
              {filtroAba === 'recebidos' && (
                <span className={styles.metricaCardAtivoBadge}>
                  Visualizando
                </span>
              )}
            </div>
          </div>

          <div className={styles.metricaCorpo}>
            <div className={styles.metricaValorRow}>
              <span className={styles.metricaNumeroGrande} style={{ color: 'var(--cor-sucesso)' }}>
                {requisicoesRecebidas.length}
              </span>
              <span className={styles.metricaUnidadeLabel}>
                {requisicoesRecebidas.length === 1 ? 'requisição' : 'requisições'}
              </span>
            </div>
            <div className={styles.metricaTituloPrincipal}>Recebidos no Estoque</div>
            <p className={styles.metricaSubDescricao}>
              Materiais recebidos recentemente de fornecedores com entrada e conferência concluídas
            </p>
          </div>

          <div className={styles.metricaRodapeStatus}>
            <span style={{ color: 'var(--cor-sucesso)', fontWeight: 600 }}>
              ● {totalMateriaisRecebidos || produtosRecebidos.length} {(totalMateriaisRecebidos || produtosRecebidos.length) === 1 ? 'material abastecido' : 'materiais abastecidos'}
            </span>
            <span style={{ color: 'var(--cor-texto-secundario)' }}>Fase 3</span>
          </div>
        </div>

        {/* 4. REQUISIÇÕES CANCELADAS */}
        <div
          className={`${styles.metricaCard} ${filtroAba === 'canceladas' ? styles.metricaCardAtivo : ''}`}
          onClick={() => {
            setFiltroAba('canceladas');
            setModoVisualizacaoPedidos('cards');
          }}
          role="button"
          tabIndex={0}
          title="Requisições canceladas pelo Almoxarifado ou Compras com registro de auditoria e motivo"
        >
          {filtroAba === 'canceladas' && (
            <div className={styles.metricaCardBarraAtiva} style={{ backgroundColor: 'var(--cor-erro)' }} />
          )}
          <div className={styles.metricaCardTopo}>
            <div className={styles.metricaIconeWrapper} style={{ background: 'rgba(239, 68, 68, 0.12)', color: 'var(--cor-erro)' }}>
              <XCircle size={17} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
              <span className={styles.metricaCardTag} style={{ background: 'rgba(239, 68, 68, 0.12)', color: 'var(--cor-erro)' }}>
                Canceladas
              </span>
              {filtroAba === 'canceladas' && (
                <span className={styles.metricaCardAtivoBadge}>
                  Visualizando
                </span>
              )}
            </div>
          </div>

          <div className={styles.metricaCorpo}>
            <div className={styles.metricaValorRow}>
              <span className={styles.metricaNumeroGrande} style={{ color: 'var(--cor-erro)' }}>
                {requisicoesCanceladas.length}
              </span>
              <span className={styles.metricaUnidadeLabel}>
                {requisicoesCanceladas.length === 1 ? 'requisição' : 'requisições'}
              </span>
            </div>
            <div className={styles.metricaTituloPrincipal}>Requisições Canceladas</div>
            <p className={styles.metricaSubDescricao}>
              Histórico completo de pedidos cancelados com motivo e auditoria registrada
            </p>
          </div>

          <div className={styles.metricaRodapeStatus}>
            <span style={{ color: 'var(--cor-erro)', fontWeight: 600 }}>● Auditoria e Justificativas</span>
            <span style={{ color: 'var(--cor-texto-secundario)' }}>Arquivo</span>
          </div>
        </div>

      </div>

      {/* Seção Principal */}
      <div className={styles.section}>
        <div className={styles.actionBar}>
          <div className={styles.actionBarText}>
            <h3><AlertTriangle size={15} /> Ação de Reposição de Estoque</h3>
            <p>Selecione produtos críticos ou adicione qualquer item do estoque para solicitar reposição ao setor de Compras.</p>
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              className={styles.btnCatalogoTopo}
              onClick={() => {
                setReqEditandoItensId(null);
                setModalCatalogo(true);
                setTermoBuscaCatalogo('');
                setIndiceFocado(0);
                setGavetaCarrinhoAberta(false);
                setTimeout(() => buscaCatalogoInputRef.current?.focus(), 80);
              }}
              title="Buscar qualquer produto existente no cadastro e pedir reposição mesmo acima do estoque mínimo"
            >
              <PlusCircle size={13} />
              + Adicionar Produto do Estoque
            </button>

            <button className={styles.btnAvulsoTopo} onClick={abrirModalNovoAvulso}>
              <PackagePlus size={13} />
              Solicitar Produto Novo
            </button>

            <button
              className={styles.btnAvulsoTopo}
              onClick={() => setModalCombustivel(true)}
              title="Solicitar Diesel S10 ou Arla 32 para os tanques P YAMAVES / ALMOXARIFADO"
            >
              <Fuel size={13} />
              Solicitar Combustível
            </button>

            <button
              className={styles.btnGerarReq}
              onClick={abrirModalConfirmacao}
              disabled={selecionados.length === 0}
            >
              <ShoppingCart size={13} />
              {selecionados.length > 0 ? `Gerar Requisição (${selecionados.length})` : 'Gerar Requisição'}
            </button>
          </div>
        </div>

        {/* Abas de Navegação e Filtros */}
        <div className={styles.tabsFiltro}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1, flexWrap: 'wrap' }}>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '3px 8px',
              borderRadius: '6px',
              background: 'var(--cor-fundo-secundario)',
              border: '1px solid var(--cor-borda-cartao)',
              fontSize: '0.74rem'
            }}>
              <span style={{ color: 'var(--cor-texto-secundario)' }}>Etapa Selecionada:</span>
              <strong style={{
                color: filtroAba === 'pendentes' ? 'var(--cor-erro)' :
                  filtroAba === 'pedidos' ? 'var(--cor-destaque)' :
                    filtroAba === 'recebidos' ? 'var(--cor-sucesso)' :
                      filtroAba === 'canceladas' ? 'var(--cor-erro)' : '#3b82f6',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px'
              }}>
                {filtroAba === 'pendentes' && <><AlertTriangle size={12} color="var(--cor-erro)" /> Aguardando Pedido (Crítico)</>}
                {filtroAba === 'pedidos' && <><ShoppingCart size={12} color="var(--cor-destaque)" /> Em Processo de Compra</>}
                {filtroAba === 'recebidos' && <><CheckCircle2 size={12} color="var(--cor-sucesso)" /> Recebidos no Estoque</>}
                {filtroAba === 'canceladas' && <><XCircle size={12} color="var(--cor-erro)" /> Requisições Canceladas (Auditoria)</>}
              </strong>
              <span style={{
                background: 'var(--cor-fundo-cartao)',
                padding: '1px 6px',
                borderRadius: '10px',
                fontSize: '0.68rem',
                fontWeight: 800,
                border: '1px solid var(--cor-borda-cartao)',
                color: 'var(--cor-texto-principal)'
              }}>
                {(filtroAba === 'pedidos' || filtroAba === 'recebidos' || filtroAba === 'canceladas') && modoVisualizacaoPedidos === 'cards'
                  ? `${requisicoesComprasFiltradas.length} ${requisicoesComprasFiltradas.length === 1 ? 'requisição' : 'requisições'}`
                  : `${produtosExibidos.length} ${produtosExibidos.length === 1 ? 'material' : 'materiais'}`}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            {/* Ordenação Inteligente */}
            <div className={styles.filtroSetorWrapper}>
              <ArrowUpDown size={12} color="var(--cor-destaque)" />
              <span>Ordenar:</span>
              <select
                className={styles.filtroSetorSelect}
                value={ordenacao}
                onChange={(e) => setOrdenacao(e.target.value)}
                title="Critério de ordenação da lista de materiais"
              >
                <option value="urgencia">Maior Déficit / Urgência</option>
                <option value="menor_estoque">Menor Estoque Físico</option>
                <option value="nome">Nome / Descrição (A-Z)</option>
                <option value="codigo">Código do Material (A-Z)</option>
              </select>
            </div>

            {/* Barra de Busca rápida */}
            <div className={styles.searchBarContainer}>
              <Search size={13} color="var(--cor-texto-secundario)" />
              <input
                type="text"
                placeholder="Buscar código, peça ou setor..."
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
              {busca && (
                <button
                  onClick={() => setBusca('')}
                  style={{ background: 'transparent', border: 'none', color: 'var(--cor-texto-secundario)', cursor: 'pointer', padding: 0 }}
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Chips de Setor Industriais com Contadores em Tempo Real */}
        <div className={styles.setoresChipsContainer}>
          <div className={styles.setoresChipsLabel}>
            <Layers size={12} color="var(--cor-destaque)" />
            <span>Setor:</span>
          </div>
          <div className={styles.setoresChipsScroll}>
            <button
              type="button"
              className={`${styles.chipSetor} ${filtroSetor === 'TODOS' ? styles.chipSetorAtivo : ''}`}
              onClick={() => setFiltroSetor('TODOS')}
            >
              <span>Todos os Setores</span>
              <span className={styles.chipSetorBadge}>{contagemPorSetor.TODOS || 0}</span>
            </button>

            {SETORES_OMIE.map(setor => {
              const qtd = contagemPorSetor[setor] || 0;
              const isAtivo = filtroSetor === setor;
              return (
                <button
                  key={setor}
                  type="button"
                  className={`${styles.chipSetor} ${isAtivo ? styles.chipSetorAtivo : ''}`}
                  onClick={() => setFiltroSetor(setor)}
                >
                  <span>{setor}</span>
                  <span className={styles.chipSetorBadge}>{qtd}</span>
                </button>
              );
            })}

            {contagemPorSetor.OUTROS > 0 && (
              <button
                type="button"
                className={`${styles.chipSetor} ${filtroSetor === 'OUTROS' ? styles.chipSetorAtivo : ''}`}
                onClick={() => setFiltroSetor('OUTROS')}
              >
                <span>Outros</span>
                <span className={styles.chipSetorBadge}>{contagemPorSetor.OUTROS}</span>
              </button>
            )}
          </div>
        </div>

        {/* Sub-barra de alternância nas abas de pedidos, recebidos e canceladas (Cards vs Tabela) */}
        {(filtroAba === 'pedidos' || filtroAba === 'recebidos' || filtroAba === 'canceladas') && (
          <div className={styles.viewToggleBar}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '0.74rem', color: 'var(--cor-texto-secundario)', fontWeight: 600 }}>Visualização:</span>
              <div className={styles.viewToggleContainer}>
                {filtroAba === 'recebidos' ? (
                  <>
                    <button
                      type="button"
                      className={`${styles.viewToggleBtn} ${modoVisualizacaoPedidos === 'cards' ? styles.viewToggleBtnActive : ''}`}
                      onClick={() => setModoVisualizacaoPedidos('cards')}
                      title="Exibir recebimentos agrupados por Requisição em Cards"
                    >
                      <LayoutGrid size={12} />
                      Cards de Recebimento ({requisicoesRecebidas.length})
                    </button>
                    <button
                      type="button"
                      className={`${styles.viewToggleBtn} ${modoVisualizacaoPedidos === 'tabela' ? styles.viewToggleBtnActive : ''}`}
                      onClick={() => setModoVisualizacaoPedidos('tabela')}
                      title="Exibir apenas as peças recebidas fisicamente no RecebimentoProdutos"
                    >
                      <List size={12} />
                      Lista de Peças Recebidas ({produtosExibidos.length})
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className={`${styles.viewToggleBtn} ${modoVisualizacaoPedidos === 'cards' && filtroAba === 'pedidos' ? styles.viewToggleBtnActive : ''}`}
                      onClick={() => { setFiltroAba('pedidos'); setModoVisualizacaoPedidos('cards'); }}
                      title="Exibir pedidos agrupados por Requisição em Cards"
                    >
                      <LayoutGrid size={12} />
                      Em Processo ({requisicoesEmProcesso.length})
                    </button>
                    <button
                      type="button"
                      className={`${styles.viewToggleBtn} ${modoVisualizacaoPedidos === 'cards' && filtroAba === 'canceladas' ? styles.viewToggleBtnActive : ''}`}
                      onClick={() => { setFiltroAba('canceladas'); setModoVisualizacaoPedidos('cards'); }}
                      style={filtroAba === 'canceladas' && modoVisualizacaoPedidos === 'cards' ? { color: 'var(--cor-erro)', borderColor: 'var(--cor-erro)' } : {}}
                      title="Exibir requisições canceladas com histórico e justificativa"
                    >
                      <XCircle size={12} color={filtroAba === 'canceladas' && modoVisualizacaoPedidos === 'cards' ? 'var(--cor-erro)' : 'currentColor'} />
                      Canceladas ({requisicoesCanceladas.length})
                    </button>
                    <button
                      type="button"
                      className={`${styles.viewToggleBtn} ${modoVisualizacaoPedidos === 'tabela' ? styles.viewToggleBtnActive : ''}`}
                      onClick={() => setModoVisualizacaoPedidos('tabela')}
                      title={filtroAba === 'canceladas' ? 'Exibir materiais das requisições canceladas em tabela' : 'Exibir materiais soltos linha por linha em tabela'}
                    >
                      <List size={12} />
                      {filtroAba === 'canceladas'
                        ? `Lista de Peças Canceladas (${produtosExibidos.length})`
                        : `Lista de Peças (${produtosExibidos.length})`}
                    </button>
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              className={styles.btnAtualizarReqs}
              onClick={() => { fetchRequisicoes(); if (onUpdate) onUpdate(); }}
              title="Atualizar dados de cotações e pedidos da Omie"
            >
              <RefreshCw size={11} />
              <span>{loadingRequisicoes ? 'Atualizando...' : 'Atualizar Requisições'}</span>
            </button>
          </div>
        )}

        {/* Indicador de Origem na tela do Almoxarifado */}
        {(filtroAba === 'pedidos' || filtroAba === 'recebidos' || filtroAba === 'canceladas') && modoVisualizacaoPedidos === 'cards' && (
          <div className={styles.origemFiltroBar}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--cor-texto-principal)', fontSize: '0.72rem' }}>
              <Building2 size={13} color={filtroAba === 'recebidos' ? 'var(--cor-sucesso)' : filtroAba === 'canceladas' ? 'var(--cor-erro)' : 'var(--cor-destaque)'} />
              <span>
                Exibindo <strong>{requisicoesComprasFiltradas.length}</strong> {requisicoesComprasFiltradas.length === 1 ? 'requisição' : 'requisições'}
                {filtroAba === 'recebidos'
                  ? ' recebidas e conferidas no estoque (Almoxarifado e Compras)'
                  : filtroAba === 'canceladas'
                    ? ' canceladas com registro de auditoria criadas pelo Almoxarifado'
                    : ' em andamento no Compras criadas pelo Almoxarifado'}
              </span>
            </div>
          </div>
        )}

        {/* VISÃO EM CARDS (QUANDO EM PEDIDOS OU RECEBIDOS OU CANCELADAS E MODO CARDS) */}
        {(filtroAba === 'pedidos' || filtroAba === 'recebidos' || filtroAba === 'canceladas') && modoVisualizacaoPedidos === 'cards' ? (
          <CardsRequisicoesAlmox
            requisicoes={requisicoesComprasFiltradas}
            filtroAba={filtroAba}
            filtroSetor={filtroSetor}
            produtos={produtos}
            cardsExpandidos={cardsExpandidos}
            toggleCardExpandido={toggleCardExpandido}
            onCancelarRequisicao={(req) => setModalCancelarReq({ aberto: true, requisicao: req })}
            onAbrirAdicionarEstoque={abrirModalAdicionarEstoqueRequisicao}
            onAbrirAdicionarAvulso={abrirModalAdicionarAvulsoRequisicao}
            onAlterarQuantidadeItem={handleAlterarQuantidadeItemRequisicao}
            onRemoverItem={handleRemoverItemRequisicao}
            onVerHistorico={(prodRef) => setProdutoHistoricoSelecionado(prodRef)}
            extrairSetor={extrairSetor}
            getCorSetor={getCorSetor}
            obterStatusCompraConfig={obterStatusCompraConfig}
            formatarDataHora={formatarDataHora}
            limparNomeUsuario={limparNomeUsuario}
            formatarDescricaoLimpa={formatarDescricaoLimpa}
            styles={styles}
          />
        ) : (
          /* VISÃO EM TABELA DE PRODUTOS */
          produtosExibidos.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '1.25rem 0.5rem', color: 'var(--cor-texto-secundario)' }}>
              <CheckCircle2 size={24} color="var(--cor-sucesso)" style={{ marginBottom: '4px', opacity: 0.8 }} />
              <p style={{ margin: 0, fontWeight: 600, fontSize: '0.78rem' }}>
                {filtroAba === 'pendentes' && 'Nenhum produto com reposição pendente! Todos os itens em alerta já possuem pedido criado ou estão no estoque.'}
                {filtroAba === 'pedidos' && 'Nenhum pedido ativo para o setor de Compras no momento.'}
                {filtroAba === 'recebidos' && 'Nenhum histórico recente de produtos recebidos no estoque.'}
                {filtroAba === 'canceladas' && 'Nenhuma peça de requisição cancelada encontrada no histórico.'}
                {filtroAba === 'todos' && 'Nenhum produto abaixo do estoque mínimo cadastrado.'}
              </p>
            </div>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.checkboxCell}>
                    <input
                      type="checkbox"
                      onChange={handleToggleSelectAll}
                      checked={selecionados.length > 0 && selecionados.length === produtosExibidos.filter(p => (filtroAba === 'pedidos' || filtroAba === 'canceladas') ? true : (Number(p.quantidade_pedida) || 0) === 0).length}
                    />
                  </th>
                  <th>Código</th>
                  <th>Descrição do Produto</th>
                  <th>Setor</th>
                  <th style={{ textAlign: 'center' }}>Estoque Atual</th>
                  <th style={{ textAlign: 'center' }}>Mínimo</th>
                  <th style={{ textAlign: 'center' }}>{filtroAba === 'canceladas' ? 'Qtd Cancelada' : 'Falta p/ Mínimo'}</th>
                  <th>Situação no Compras</th>
                  <th style={{ textAlign: 'center' }}>Ação</th>
                </tr>
              </thead>
              <tbody>
                {produtosExibidos.map(prod => {
                  const isSelected = selecionados.includes(prod.codigo);
                  const qtdEstoque = Number(prod.quantidade_estoque || 0);
                  const estoqueMin = Number(prod.estoque_minimo || 0);
                  const qtdPedida = Number(prod.quantidade_pedida || 0);
                  const emCompra = qtdPedida > 0 || Boolean(prod.em_compra);
                  const falta = prod.is_cancelado
                    ? (Number(prod.quantidade_cancelada) || 1)
                    : estoqueMin > 0
                      ? Math.max(1, estoqueMin - qtdEstoque)
                      : (qtdPedida > 0 ? qtdPedida : 1);
                  const setorProd = extrairSetor(prod);
                  const corSetor = getCorSetor(setorProd);

                  return (
                    <tr
                      key={prod.uniqueKey || prod.codigo_produto || prod.codigo}
                      className={isSelected ? styles.selected : ''}
                      onClick={() => handleToggleSelect(prod.codigo)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td className={styles.checkboxCell} onClick={e => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelect(prod.codigo)}
                        />
                      </td>
                      <td>
                        <span className={styles.productCode}>
                          <Box size={11} style={{ opacity: 0.7 }} /> {prod.codigo || '-'}
                        </span>
                      </td>
                      <td>
                        <span className={styles.productTitle}>
                          {prod.descricao || 'Produto sem nome'}
                        </span>
                      </td>
                      <td>
                        {setorProd && setorProd !== '-' ? (
                          <span
                            className={styles.setorBadge}
                            style={{
                              background: corSetor.bg,
                              border: `1px solid ${corSetor.border}`,
                              color: corSetor.color
                            }}
                          >
                            <Tag size={10} />
                            {setorProd}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--cor-texto-secundario)', fontSize: '0.72rem' }}>-</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {(() => {
                          const pct = estoqueMin > 0 ? Math.min(100, Math.max(0, Math.round((qtdEstoque / estoqueMin) * 100))) : (qtdEstoque > 0 ? 100 : 0);
                          const corBarra = qtdEstoque <= 0 ? 'var(--cor-erro)' : pct < 50 ? '#f59e0b' : 'var(--cor-sucesso)';
                          return (
                            <div className={styles.gaugeContainer} title={`Estoque Físico: ${qtdEstoque} / Mínimo: ${estoqueMin} (${pct}%)`}>
                              <div className={styles.gaugeValores}>
                                <strong style={{ color: qtdEstoque <= 0 ? 'var(--cor-erro)' : 'var(--cor-texto-principal)' }}>
                                  {qtdEstoque} {prod.unidade || 'UN'}
                                </strong>
                              </div>
                              {estoqueMin > 0 && (
                                <div className={styles.gaugeBarTrack}>
                                  <div
                                    className={styles.gaugeBarProgress}
                                    style={{
                                      width: `${pct}%`,
                                      backgroundColor: corBarra
                                    }}
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span style={{
                          color: estoqueMin > 0 ? 'var(--cor-erro)' : 'var(--cor-texto-secundario)',
                          backgroundColor: estoqueMin > 0 ? 'rgba(239, 68, 68, 0.1)' : 'var(--cor-fundo-sutil)',
                          padding: '2px 6px',
                          borderRadius: '4px',
                          fontWeight: 'bold',
                          fontSize: '0.74rem'
                        }}>
                          {estoqueMin} {prod.unidade || 'UN'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span
                          className={styles.sugeridoCell}
                          style={prod.is_cancelado ? { color: 'var(--cor-erro)', backgroundColor: 'rgba(239, 68, 68, 0.1)' } : {}}
                        >
                          {prod.is_cancelado ? `${prod.quantidade_cancelada} ${prod.unidade || 'UN'}` : `+${falta} ${prod.unidade || 'UN'}`}
                        </span>
                      </td>
                      <td>
                        <div className={styles.statusComprasContainer}>
                          {prod.is_cancelado ? (
                            <>
                              <span
                                className={styles.badgeCancelado}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  backgroundColor: 'rgba(239, 68, 68, 0.12)',
                                  border: '1px solid rgba(239, 68, 68, 0.35)',
                                  color: 'var(--cor-erro)',
                                  borderRadius: '4px',
                                  padding: '2px 6px',
                                  fontSize: '0.7rem',
                                  fontWeight: 700
                                }}
                                title={`Requisição #${prod.req_cancelada_id} cancelada • Solicitante original: ${prod.solicitante_original} • Cancelado por: ${prod.cancelado_por} • Motivo: ${prod.motivo_cancelamento}`}
                              >
                                <XCircle size={11} color="var(--cor-erro)" />
                                <span>Req #{String(prod.req_cancelada_id).slice(-6)} Cancelada ({prod.quantidade_cancelada} {prod.unidade || 'UN'})</span>
                              </span>
                              <span className={styles.statusEtapaSub} style={{ color: 'var(--cor-texto-secundario)', fontSize: '0.66rem' }}>
                                Por {limparNomeUsuario(prod.cancelado_por)} • {prod.motivo_cancelamento}
                              </span>
                            </>
                          ) : emCompra ? (() => {
                            const statusConf =  obterStatusCompraConfig(prod.pedido_compras_info?.status_compras);
                            const reqId = prod.pedido_compras_info?.reqId;
                            const solicitante = prod.pedido_compras_info?.solicitante;
                            const qtdOrig = prod.pedido_compras_info?.quantidade_pedida ?? prod.quantidade_original;
                            const qtdAtual = qtdPedida;
                            const foiAlterado = Boolean(prod.alterado_por_compras || (qtdOrig && Number(qtdOrig) !== qtdAtual));

                            const codProdLimpo = String(prod.codigo || '').trim().toLowerCase();
                            const reqsAtivas = Array.isArray(prod.requisicoes_ativas) && prod.requisicoes_ativas.length > 0
                              ? prod.requisicoes_ativas
                              : (requisicoesList || []).filter(r => {
                                  const st = String(r.status_compras || r.status || '').toLowerCase();
                                  const isAtiva = !st.includes('cancel') && !st.includes('recebid') && !st.includes('entregu');
                                  if (!isAtiva) return false;
                                  return (r.itens || []).some(i => String(i.codigo || '').trim().toLowerCase() === codProdLimpo);
                                }).map(r => ({
                                  reqId: r.id,
                                  status_compras: r.status_compras || 'pendente_cotacao',
                                  solicitante: r.solicitante || 'Almoxarifado',
                                  quantidade: (r.itens || []).find(i => String(i.codigo || '').trim().toLowerCase() === codProdLimpo)?.quantidade || 0
                                }));

                            const temMultiplasReqs = reqsAtivas.length > 1;

                            const tooltipTexto = foiAlterado
                              ? `Qtd Pedida pelo Almox: ${qtdOrig} ${prod.unidade || 'UN'} | Em Compra: ${qtdAtual} ${prod.unidade || 'UN'} (Ajustado no Compras) • ${statusConf.label}${reqId ? ` (Req #${reqId})` : ''}${solicitante ? ` • Solicitado por: ${solicitante}` : ''}`
                              : `${qtdPedida} ${prod.unidade || 'UN'} • ${statusConf.label}${reqId ? ` (Req #${reqId})` : ''}${solicitante ? ` • Solicitado por: ${solicitante}` : ''}`;

                            return (
                              <>
                                <span
                                  className={styles.badgeEmCompra}
                                  title={tooltipTexto}
                                  style={{
                                    borderColor: statusConf.corBorda,
                                    backgroundColor: statusConf.corBg,
                                    color: 'var(--cor-texto-principal)'
                                  }}
                                >
                                  <span
                                    title={tooltipTexto}
                                    style={{
                                      display: 'inline-block',
                                      width: '6px',
                                      height: '6px',
                                      borderRadius: '50%',
                                      backgroundColor: statusConf.corDot,
                                      boxShadow: `0 0 0 2px ${statusConf.corBorda}`,
                                      flexShrink: 0
                                    }}
                                  />
                                  <ShoppingCart size={11} />
                                  {foiAlterado ? (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                      <span style={{ textDecoration: 'line-through', opacity: 0.65, fontSize: '0.72rem' }} title={`Pedido pelo Almoxarifado: ${qtdOrig} ${prod.unidade || 'UN'}`}>
                                        {qtdOrig}
                                      </span>
                                      <span style={{ fontSize: '0.7rem', opacity: 0.8 }}>➔</span>
                                      <strong>{qtdAtual} {prod.unidade || 'UN'}</strong>
                                    </span>
                                  ) : (
                                    <span>{qtdPedida} {prod.unidade || 'UN'}</span>
                                  )}
                                </span>

                                {temMultiplasReqs && (
                                  <span
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '3px',
                                      backgroundColor: 'rgba(59, 130, 246, 0.12)',
                                      border: '1px solid rgba(59, 130, 246, 0.35)',
                                      color: '#3b82f6',
                                      borderRadius: '4px',
                                      padding: '1px 5px',
                                      fontSize: '0.66rem',
                                      fontWeight: 700,
                                      marginTop: '2px',
                                      cursor: 'pointer'
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setProdutoHistoricoSelecionado(prod);
                                    }}
                                    title={`Item presente em ${reqsAtivas.length} requisições ativas simultâneas: ${reqsAtivas.map(r => `#${r.reqId} (${r.quantidade} un por ${r.solicitante || 'Almox'})`).join(' • ')}`}
                                  >
                                    <Layers size={9} />
                                    {reqsAtivas.length} Requisições em Aberto ({reqsAtivas.map(r => `#${String(r.reqId).slice(-6)}`).join(', ')})
                                  </span>
                                )}

                                <span className={styles.statusEtapaSub} style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                  <span style={{ width: '5px', height: '5px', borderRadius: '50%', backgroundColor: statusConf.corDot, display: 'inline-block' }} />
                                  {statusConf.label}
                                  {temMultiplasReqs ? ' • Múltiplas REQs ativas' : reqId ? ` • Req #${reqId}` : ''}
                                  {foiAlterado && (
                                    <span style={{ color: 'var(--cor-destaque)', fontWeight: '600', marginLeft: '2px' }} title={`Pedido: ${qtdOrig} ${prod.unidade || 'UN'} | Comprador ajustou para: ${qtdAtual} ${prod.unidade || 'UN'}`}>
                                      (Qtd Ajustada)
                                    </span>
                                  )}
                                </span>
                              </>
                            );
                          })() : prod.ultimo_recebimento_info ? (
                            <>
                              <span
                                className={styles.badgeRecebidoEstoque}
                                title={`Recebido no Almoxarifado em ${new Date(prod.ultimo_recebimento_info.dataRecebimento).toLocaleDateString('pt-BR')}`}
                              >
                                <CheckCircle2 size={11} />
                                Recebido no Estoque {prod.ultimo_recebimento_info.isParcial ? '(Parcial)' : ''}
                              </span>
                              <span className={styles.statusEtapaSub}>
                                Entregue em {new Date(prod.ultimo_recebimento_info.dataRecebimento).toLocaleDateString('pt-BR')}
                                {prod.ultimo_recebimento_info.reqId && ` • Req #${prod.ultimo_recebimento_info.reqId}`}
                              </span>
                            </>
                          ) : (
                            <span className={styles.badgePendente}>
                              <AlertTriangle size={11} />
                              Aguardando Solicitação
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ textAlign: 'center' }} onClick={e => e.stopPropagation()}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                          <button
                            className={styles.btnPedirItem}
                            onClick={() => pedirItemIndividual(prod)}
                            title={prod.is_cancelado ? 'Solicitar este material novamente em uma nova requisição' : emCompra ? 'Solicitar reposição adicional deste item' : 'Solicitar este item imediatamente'}
                          >
                            {prod.is_cancelado ? '+ Pedir Novamente' : emCompra ? '+ Pedir Mais' : '+ Pedir'}
                          </button>
                          <button
                            type="button"
                            className={styles.btnHistoricoItem}
                            onClick={() => setProdutoHistoricoSelecionado(prod)}
                            title="Ver histórico e auditoria de compras desta peça"
                          >
                            <History size={11} />
                            <span>Histórico</span>
                          </button>
                          {emCompra && prod.pedido_compras_info?.reqId && (() => {
                            const reqAssoc = requisicoesList.find(r => String(r.id) === String(prod.pedido_compras_info.reqId));
                            const podeItemCancelar = reqAssoc && (!reqAssoc.status_compras || reqAssoc.status_compras === 'pendente_cotacao') && reqAssoc.status !== 'cancelado';
                            if (!podeItemCancelar) return null;
                            return (
                            <button
                              type="button"
                              onClick={() => setModalCancelarReq({ aberto: true, requisicao: reqAssoc })}
                              title="Cancelar solicitação de compra deste item"
                              style={{
                                background: 'rgba(239, 68, 68, 0.1)',
                                border: '1px solid rgba(239, 68, 68, 0.3)',
                                color: 'var(--cor-erro)',
                                padding: '3px 6px',
                                borderRadius: '5px',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '0.7rem',
                                transition: 'all 0.2s'
                              }}
                            >
                              <Trash2 size={11} />
                            </button>
                            );
                          })()}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )
        )}
      </div>

      {/* Modal de Solicitação de Combustível (fluxo exclusivo) */}
      <ModalSolicitarCombustivel
        isOpen={modalCombustivel}
        onClose={() => setModalCombustivel(false)}
        usuarioLogadoPadrao={usuarioLogadoPadrao}
        colaboradoresList={colaboradoresList}
        styles={styles}
        onSucesso={async (reqCriada) => {
          setModalCombustivel(false);
          setMensagem({
            tipo: 'sucesso',
            texto: `Solicitação de combustível ${reqCriada?.id ? `#${String(reqCriada.id).slice(-6)} ` : ''}enviada para o Compras com sucesso!`
          });
          await fetchRequisicoes();
          if (onUpdate) onUpdate();
          setFiltroAba('pedidos');
          setModoVisualizacaoPedidos('cards');
          if (reqCriada?.id) setCardsExpandidos({ [reqCriada.id]: true });
          setTimeout(() => setMensagem(null), 7000);
        }}
      />

      {/* Modal de Confirmação para Compras */}
      <ModalConfirmarRequisicaoAlmox
        isOpen={modalConfirmacao}
        onClose={() => setModalConfirmacao(false)}
        usuarioLogadoPadrao={usuarioLogadoPadrao}
        solicitante={solicitante}
        setSolicitante={setSolicitante}
        erroSolicitante={erroSolicitante}
        setErroSolicitante={setErroSolicitante}
        solicitanteInputRef={solicitanteInputRef}
        colaboradoresList={colaboradoresList}
        urgencia={urgencia}
        setUrgencia={setUrgencia}
        departamento={departamento}
        setDepartamento={setDepartamento}
        departamentosList={departamentosList}
        sugestaoEntrega={sugestaoEntrega}
        setSugestaoEntrega={setSugestaoEntrega}
        erroSugestaoEntrega={erroSugestaoEntrega}
        setErroSugestaoEntrega={setErroSugestaoEntrega}
        sugestaoEntregaInputRef={sugestaoEntregaInputRef}
        hojeStr={hojeStr}
        categoriaCompra={categoriaCompra}
        setCategoriaCompra={setCategoriaCompra}
        projetoGlobal={projetoGlobal}
        setProjetoGlobal={setProjetoGlobal}
        osList={osList}
        projetos={projetos}
        justificativa={justificativa}
        setJustificativa={setJustificativa}
        itensConfirmacao={itensConfirmacao}
        setItensConfirmacao={setItensConfirmacao}
        abrirModalCatalogo={() => {
          setReqEditandoItensId(null);
          setModalCatalogo(true);
          setTermoBuscaCatalogo('');
          setIndiceFocado(0);
          setGavetaCarrinhoAberta(false);
          setTimeout(() => buscaCatalogoInputRef.current?.focus(), 80);
        }}
        abrirModalNovoAvulso={abrirModalNovoAvulso}
        handleEditarAvulso={handleEditarAvulso}
        handleEnviarNecessidade={handleEnviarNecessidade}
        loading={loading}
        getCorSetor={getCorSetor}
        styles={styles}
      />

      {/* Modal de Solicitação de Novo Produto (Avulso) */}
      <ModalProdutoAvulsoAlmox
        isOpen={modalAvulso}
        onClose={fecharModalAvulso}
        itemAvulsoEditando={itemAvulsoEditando}
        formAvulso={formAvulso}
        setFormAvulso={setFormAvulso}
        handleSalvarAvulso={handleSalvarAvulso}
        SETORES_OMIE={SETORES_OMIE}
        styles={styles}
      />

      {/* Modal de Catálogo Rápido Mercado Livre */}
      <ModalCatalogoMercadoLivre
        isOpen={modalCatalogo}
        onClose={() => {
          setModalCatalogo(false);
          setReqEditandoItensId(null);
          setGavetaCarrinhoAberta(false);
        }}
        requisicaoEmEdicao={reqEditandoItens}
        salvandoAdicaoEdicao={salvandoAdicaoEdicao}
        buscaCatalogoInputRef={buscaCatalogoInputRef}
        cardRefs={cardRefs}
        qtdInputsRefs={qtdInputsRefs}
        termoBuscaCatalogo={termoBuscaCatalogo}
        setTermoBuscaCatalogo={setTermoBuscaCatalogo}
        indiceFocado={indiceFocado}
        setIndiceFocado={setIndiceFocado}
        produtosCatalogoFiltrados={produtosCatalogoFiltrados}
        feedbackItemAdicionado={feedbackItemAdicionado}
        setFeedbackItemAdicionado={setFeedbackItemAdicionado}
        itensConfirmacao={itensConfirmacao}
        gavetaCarrinhoAberta={gavetaCarrinhoAberta}
        setGavetaCarrinhoAberta={setGavetaCarrinhoAberta}
        handleKeyDownBuscaCatalogo={handleKeyDownBuscaCatalogo}
        handleKeyDownQtdItem={handleKeyDownQtdItem}
        handleIncrementarQtd={handleIncrementarQtd}
        handleAlterarQtdInput={handleAlterarQtdInput}
        handleAdicionarItemAoPedido={handleAdicionarItemAoPedido}
        handleRemoverItemConfirmacao={handleRemoverItemConfirmacao}
        handleAvancarParaConfirmacao={handleAvancarParaConfirmacao}
        focarQtdItem={focarQtdItem}
        obterBadgeInfo={obterBadgeInfo}
        obterQuantidadeInput={obterQuantidadeInput}
        permiteDecimais={permiteDecimais}
        formatarQuantidadeComUnidade={formatarQuantidadeComUnidade}
        extrairEndereco={extrairEndereco}
        extrairMarca={extrairMarca}
        extrairSetor={extrairSetor}
        getCorSetor={getCorSetor}
        formatarDescricaoLimpa={formatarDescricaoLimpa}
        styles={styles}
      />

      {/* Modal de Cancelamento de Requisição */}
      {modalCancelarReq.aberto && (
        <ModalCancelarRequisicao
          isOpen={modalCancelarReq.aberto}
          requisicao={modalCancelarReq.requisicao}
          origemModulo="Almoxarifado"
          etapaNoMomento="Necessidade de Compras"
          onClose={() => setModalCancelarReq({ aberto: false, requisicao: null })}
          onSuccess={() => {
            setModalCancelarReq({ aberto: false, requisicao: null });
            fetchRequisicoes();
            if (onUpdate) onUpdate();
          }}
        />
      )}

      {/* Modal de Histórico e Auditoria da Peça */}
      <ModalHistoricoProdutoAlmox
        produto={produtoHistoricoSelecionado}
        onClose={() => setProdutoHistoricoSelecionado(null)}
        extrairHistoricoProduto={extrairHistoricoProduto}
        extrairSetor={extrairSetor}
        getCorSetor={getCorSetor}
        obterStatusCompraConfig={obterStatusCompraConfig}
        formatarDataHora={formatarDataHora}
        styles={styles}
      />
    </div>
  );
};

export default NecessidadeCompras;
