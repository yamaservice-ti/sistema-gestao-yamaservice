import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Scale, ChevronDown, ChevronUp, Plus, Trash2, Building, DollarSign, Zap, X, History, ShoppingCart, Loader2, CheckCircle2, LayoutGrid, Table, HelpCircle, Pencil, AlertTriangle, Check } from 'lucide-react';
import { deduplicarCotacoes } from '../../../../utils/cotacoesHelper';
import {
  formatarQuantidadeComUnidade,
  permiteDecimais,
  obterRotuloUnidade,
  parseQuantidadePorUnidade,
  sanitizarTextoQuantidade
} from '../../../../utils/classificadorUnidades';
import ModalSubstituicao from '../ModalSubstituicao';
import ModalAdicionarProduto from '../ModalAdicionarProduto';
import ModalCancelarRequisicao from '../../../ModalCancelarRequisicao';
import CabecalhoCardRequisicao from '../CabecalhoCardRequisicao/CabecalhoCardRequisicao';
import HistoricoComprasProdutos from '../HistoricoComprasProdutos';
import useFiltroCompras from '../../../../hooks/useFiltroCompras';
import { useNotification } from '../../../../contextos/NotificationContext';
import styles from './Concorrencia.module.css';

const obterNomeUsuarioLogado = () => {
  try {
    const raw = localStorage.getItem('almoxarifado_user');
    if (raw) {
      const u = JSON.parse(raw);
      const nome = (u?.nome || u?.nomeCompleto || '').trim();
      if (nome) return nome;
    }
  } catch {
    // ignore
  }
  return 'Compras';
};

const normalizarRequisicoesConcorrencia = (dataReq) => {
  return (Array.isArray(dataReq) ? dataReq : [])
    .filter(req => req.status_compras === 'em_concorrencia')
    .map(req => {
      const contagemCodigos = {};
      (req.itens || []).forEach(it => {
        const c = String(it?.codigo || '').trim().toUpperCase();
        contagemCodigos[c] = (contagemCodigos[c] || 0) + 1;
      });
      return {
        ...req,
        itens: (req.itens || []).map((item, idx) => {
          const codigoReal = item?.codigo ?? '';
          let codFinal = String(codigoReal).trim();
          const codUpper = codFinal.toUpperCase();
          if (!codFinal || (contagemCodigos[codUpper] > 1 && (codUpper === 'NOVO' || codUpper.startsWith('NOVO') || codUpper === 'S/COD'))) {
            codFinal = `NOVO-${idx + 1}`;
          }
          return {
            ...item,
            codigoOriginal: codigoReal,
            codigo: codFinal
          };
        })
      };
    });
};

// Helper robusto para formatar datas (suporta DD/MM/AAAA da Omie, ISO e objetos Date sem Invalid Date)
const formatarDataSegura = (val) => {
  if (!val) return '';
  const str = String(val).trim();
  if (/^\d{2}\/\d{2}\/\d{4}/.test(str)) {
    return str.substring(0, 10);
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    const partes = str.substring(0, 10).split('-');
    if (partes.length === 3) return `${partes[2]}/${partes[1]}/${partes[0]}`;
  }
  try {
    const d = new Date(val);
    if (isNaN(d.getTime())) return str;
    return d.toLocaleDateString('pt-BR');
  } catch {
    return str;
  }
};

// Componente de Busca/Filtro de Fornecedores por digitação (Nome ou CNPJ/CPF) com botão + para novo
const FornecedorAutocomplete = ({ fornecedores, valorSelecionado, nomeInicial = '', onChange, onOpenModal }) => {
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    if (valorSelecionado) {
      const f = (fornecedores || []).find(x => String(x.codigo_cliente_omie || x.id || x.codigo) === String(valorSelecionado));
      if (f) {
        setBusca(f.nome_fantasia || f.razao_social);
      } else if (nomeInicial) {
        setBusca(nomeInicial);
      }
    } else if (nomeInicial) {
      setBusca(nomeInicial);
    } else {
      setBusca('');
    }
  }, [valorSelecionado, nomeInicial, fornecedores]);

  const filtrados = (fornecedores || []).filter(f => {
    if (!busca) return true;
    const termo = busca.toLowerCase();
    const localStr = `${f.cidade || ''} ${f.estado || ''} ${f.bairro || ''}`.toLowerCase();
    return (
      f.nome_fantasia?.toLowerCase().includes(termo) ||
      f.razao_social?.toLowerCase().includes(termo) ||
      f.cnpj_cpf?.includes(termo) ||
      localStr.includes(termo)
    );
  }).slice(0, 40);

  return (
    <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center', gap: '4px' }}>
      <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
        <div style={{ position: 'absolute', top: '50%', transform: 'translateY(-50%)', left: '8px', color: 'var(--cor-texto-secundario)', pointerEvents: 'none', display: 'flex', alignItems: 'center' }}>
          <Building size={14} />
        </div>
        <input
          type="text"
          value={busca}
          onChange={(e) => {
            setBusca(e.target.value);
            setAberto(true);
            if (!e.target.value) {
              onChange('');
            }
          }}
          onFocus={() => setAberto(true)}
          onBlur={() => setTimeout(() => setAberto(false), 250)}
          placeholder="Buscar Fornecedor (Nome, CNPJ/CPF ou Cidade/UF)..."
          style={{
            width: '100%',
            padding: '7px 8px 7px 28px',
            border: '1px solid var(--cor-borda-cartao)',
            borderRadius: '6px',
            fontSize: '0.85rem',
            outline: 'none',
            background: 'var(--cor-fundo-cartao)',
            color: 'var(--cor-texto-principal)'
          }}
        />
        {aberto && (
          <div style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            minWidth: '260px',
            background: 'var(--cor-fundo-cartao)',
            border: '1px solid var(--cor-borda-cartao)',
            borderRadius: '6px',
            zIndex: 999,
            maxHeight: '220px',
            overflowY: 'auto',
            boxShadow: '0 8px 16px rgba(0,0,0,0.15)'
          }}>
            {filtrados.length > 0 ? filtrados.map(f => {
              const localFormatado = [f.cidade, f.estado].filter(Boolean).join(' - ');
              const temRazaoDiferente = f.razao_social && f.nome_fantasia && f.razao_social.trim().toUpperCase() !== f.nome_fantasia.trim().toUpperCase();
              const detalheEndereco = [f.bairro, f.endereco].filter(Boolean).join(' • ');
              return (
                <div
                  key={f.codigo_cliente_omie}
                  style={{ padding: '9px 11px', cursor: 'pointer', borderBottom: '1px solid var(--cor-borda-cartao)' }}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onChange(f.codigo_cliente_omie || f.id || f.codigo, f.nome_fantasia || f.razao_social);
                    setBusca(f.nome_fantasia || f.razao_social);
                    setAberto(false);
                  }}
                  onMouseOver={(e) => e.currentTarget.style.background = 'var(--cor-fundo-sutil)'}
                  onMouseOut={(e) => e.currentTarget.style.background = 'transparent'}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--cor-texto-principal)' }}>
                      {f.nome_fantasia || f.razao_social}
                    </div>
                    {localFormatado && (
                      <span style={{
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: '4px',
                        backgroundColor: 'rgba(255, 107, 0, 0.12)',
                        color: 'var(--cor-destaque)',
                        whiteSpace: 'nowrap',
                        flexShrink: 0
                      }}>
                        {localFormatado}
                      </span>
                    )}
                  </div>
                  {temRazaoDiferente && (
                    <div style={{ fontSize: '0.75rem', color: 'var(--cor-texto-secundario)', marginTop: '2px' }}>
                      Razão Social: {f.razao_social}
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginTop: '3px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.75rem', color: 'var(--cor-texto-secundario)', fontFamily: 'monospace' }}>
                      {f.cnpj_cpf ? `CNPJ/CPF: ${f.cnpj_cpf}` : 'Sem documento'}
                    </span>
                    {detalheEndereco && (
                      <span style={{ fontSize: '0.72rem', color: 'var(--cor-texto-secundario)' }}>
                        {detalheEndereco}
                      </span>
                    )}
                  </div>
                </div>
              );
            }) : (
              <div style={{ padding: '8px 10px', fontSize: '0.8rem', color: 'var(--cor-texto-secundario)' }}>
                Nenhum fornecedor encontrado. Clique em + ao lado para cadastrar.
              </div>
            )}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onOpenModal}
        title="Cadastrar novo fornecedor (Mercado Livre / Balcão / CNPJ)"
        style={{
          background: 'var(--cor-fundo-secundario)',
          border: '1px solid var(--cor-borda-cartao)',
          borderRadius: '6px',
          padding: '7px 9px',
          cursor: 'pointer',
          color: 'var(--cor-destaque)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0
        }}
      >
        <Plus size={16} />
      </button>
    </div>
  );
};

const Concorrencia = ({ setView, filtros, onAtualizarContadores }) => {
  const notificacao = useNotification();
  const socket = notificacao?.socket;
  const addToast = notificacao?.addToast;

  const notify = (mensagem, tipo = 'info') => {
    if (typeof addToast === 'function') {
      addToast(mensagem, tipo);
    } else {
      console.log(`[Concorrência][${tipo}]`, mensagem);
    }
  };

  const [requisicoes, setRequisicoes] = useState([]);
  const [fornecedores, setFornecedores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expandido, setExpandido] = useState(null);

  const requisicoesFiltradas = useFiltroCompras(requisicoes, filtros, onAtualizarContadores);

  // Modal de Substituição
  const [itemParaSubstituir, setItemParaSubstituir] = useState(null);
  const [modalCancelarReq, setModalCancelarReq] = useState({ aberto: false, requisicao: null });
  const [reqIdParaSubstituir, setReqIdParaSubstituir] = useState(null);

  // Modal de Adicionar Produto na Concorrência
  const [modalAdicionarAberto, setModalAdicionarAberto] = useState(false);
  const [reqIdParaAdicionar, setReqIdParaAdicionar] = useState(null);
  const [salvandoAdicaoItem, setSalvandoAdicaoItem] = useState(false);
  const salvandoAdicaoRef = useRef(false);

  // Mini-Modal de Edição de Quantidade
  const [modalEditarQtd, setModalEditarQtd] = useState({
    aberto: false,
    reqId: null,
    item: null,
    valor: '',
    erro: '',
    salvando: false
  });

  // Modal de Confirmação de Exclusão de Peça
  const [modalExcluirItem, setModalExcluirItem] = useState({
    aberto: false,
    reqId: null,
    item: null,
    qtdCotacoesDigitadas: 0,
    erro: '',
    excluindo: false
  });

  // States para Cadastro Rápido de Fornecedor (Mercado Livre / Balcão)
  const [modalFornecedorAberto, setModalFornecedorAberto] = useState(false);
  const [novoForn, setNovoForn] = useState({
    razao_social: '', nome_fantasia: '', cnpj_cpf: '',
    email: '', cep: '', endereco: '', bairro: '', cidade: '', estado: ''
  });
  const [salvandoFornecedor, setSalvandoFornecedor] = useState(false);
  const [contextoNovoFornecedor, setContextoNovoFornecedor] = useState(null); // { reqId, codigoItem, cotacaoId }

  // Estado temporário das cotações sendo digitadas
  // Formato: { reqId: { itemCodigo: [ { fornecedorId, valorUnitario, previsaoDias } ] } }
  const [cotacoesTemp, setCotacoesTemp] = useState({});

  // Estado para armazenar os dados da última compra de cada produto cotado { [codigoProduto]: ultimaCompraObj }
  const [ultimasCompras, setUltimasCompras] = useState({});
  const [carregandoHistorico, setCarregandoHistorico] = useState(false);

  // Estado para abrir o modal de histórico completo de compras { reqId, item }
  const [modalHistoricoContexto, setModalHistoricoContexto] = useState(null);

  // Estado para controlar quais botões de auto-cotar estão carregando { [chave]: true }
  const [loadingAutoCotar, setLoadingAutoCotar] = useState({});

  // Estado para controlar auto-cotação coletiva em lote por requisição { [reqId]: boolean }
  const [loadingAutoCotarTodos, setLoadingAutoCotarTodos] = useState({});

  // Estado para o modal de adicionar fornecedor a todos os itens { aberto, reqId, fornecedorId }
  const [modalLoteFornecedor, setModalLoteFornecedor] = useState({ aberto: false, reqId: null, fornecedorId: '' });

  // Estado para o modal de confirmação de itens sem fornecedor na Omie
  const [modalSemFornecedor, setModalSemFornecedor] = useState({
    aberto: false,
    reqId: null,
    origem: null, // 'individual' | 'coletivo'
    codigoItem: null,
    itensPendentes: [],
    dadosParaAplicar: null
  });

  // Estado para o modal de confirmação inteligente ao finalizar cotações com preços do histórico
  const [modalConfirmarHistorico, setModalConfirmarHistorico] = useState({
    aberto: false,
    reqId: null,
    cotacoesReq: null,
    itensComHistorico: []
  });

  // Modo de visualização dos itens: 'tabela' (compacta) ou 'cards' (detalhada)
  const [modoVisao, setModoVisao] = useState(() => {
    try {
      return localStorage.getItem('concorrencia_modo_visao') || 'tabela';
    } catch {
      return 'tabela';
    }
  });

  const handleMudarVisao = (novoModo) => {
    setModoVisao(novoModo);
    try {
      localStorage.setItem('concorrencia_modo_visao', novoModo);
    } catch {
      // localStorage indisponivel: preferencia nao persistida
    }
  };

  useEffect(() => {
    fetchDados();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!socket) return undefined;
    let timer = null;
    const aoAtualizar = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        fetchDados(true);
      }, 350);
    };
    socket.on('requisicoes_atualizadas', aoAtualizar);
    return () => {
      clearTimeout(timer);
      socket.off('requisicoes_atualizadas', aoAtualizar);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket]);

  useEffect(() => {
    if (!modalEditarQtd.aberto && !modalExcluirItem.aberto) return undefined;
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (modalEditarQtd.aberto && !modalEditarQtd.salvando) {
        setModalEditarQtd({ aberto: false, reqId: null, item: null, valor: '', erro: '', salvando: false });
      }
      if (modalExcluirItem.aberto && !modalExcluirItem.excluindo) {
        setModalExcluirItem({ aberto: false, reqId: null, item: null, qtdCotacoesDigitadas: 0, erro: '', excluindo: false });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalEditarQtd.aberto, modalEditarQtd.salvando, modalExcluirItem.aberto, modalExcluirItem.excluindo]);

  const fetchDados = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      // 1. Busca Requisições e Fornecedores em paralelo para máxima agilidade
      const [resReq, resForn] = await Promise.all([
        fetch('/api/requisicoes'),
        fetch('/api/fornecedores')
      ]);

      let emConcorrencia = [];
      if (resReq.ok) {
        const dataReq = await resReq.json();
        emConcorrencia = normalizarRequisicoesConcorrencia(dataReq);
        // Atualiza apenas requisicoes, preservando cotacoesTemp já digitadas em tela
        setRequisicoes(emConcorrencia);
      }

      if (resForn.ok) {
        const dataForn = await resForn.json();
        setFornecedores(Array.isArray(dataForn) ? dataForn : []);
      }

      // Desbloqueia a interface imediatamente para o usuário interagir
      if (!silent) setLoading(false);

      // 2. Busca histórico de últimas compras em segundo plano (não-bloqueante)
      carregarUltimasComprasAssincrono(emConcorrencia);
    } catch (error) {
      console.error('Erro ao carregar dados da concorrência:', error);
      if (!silent) setLoading(false);
    }
  };

  // ----- Adicionar Produto, Editar Quantidade e Excluir Peça na Concorrência -----
  const abrirModalAdicionarProduto = (reqId) => {
    if (salvandoAdicaoRef.current || salvandoAdicaoItem) return;
    setReqIdParaAdicionar(reqId);
    setModalAdicionarAberto(true);
  };

  const handleAdicionarProdutoConcorrencia = async (produto, quantidade) => {
    if (!reqIdParaAdicionar || salvandoAdicaoRef.current) return;
    salvandoAdicaoRef.current = true;
    setSalvandoAdicaoItem(true);
    try {
      const response = await fetch(`/api/requisicoes/${reqIdParaAdicionar}/adicionar-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          produto,
          quantidade,
          usuario: obterNomeUsuarioLogado(),
          setorOrigem: 'Compras'
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || 'Falha ao adicionar produto na requisição.');
      }

      setModalAdicionarAberto(false);
      await fetchDados(true);
      if (typeof onAtualizarContadores === 'function') onAtualizarContadores();
      notify(`Produto "${produto?.descricao || produto?.codigo || 'Item'}" adicionado com sucesso.`, 'success');
    } catch (error) {
      console.error('Erro ao adicionar produto na Concorrência:', error);
      notify(error.message || 'Não foi possível adicionar o produto.', 'error');
    } finally {
      salvandoAdicaoRef.current = false;
      setSalvandoAdicaoItem(false);
    }
  };

  const abrirModalEditarQtd = (reqId, item) => {
    setModalEditarQtd({
      aberto: true,
      reqId,
      item,
      valor: item?.quantidade !== undefined && item?.quantidade !== null ? String(item.quantidade) : '',
      erro: '',
      salvando: false
    });
  };

  const fecharModalEditarQtd = () => {
    if (modalEditarQtd.salvando) return;
    setModalEditarQtd({ aberto: false, reqId: null, item: null, valor: '', erro: '', salvando: false });
  };

  const handleSalvarEditarQtd = async () => {
    if (!modalEditarQtd.aberto || modalEditarQtd.salvando) return;
    const { reqId, item, valor } = modalEditarQtd;
    const unidadeItem = item?.unidade || 'UN';
    const novaQtd = parseQuantidadePorUnidade(valor, unidadeItem);

    if (isNaN(novaQtd) || novaQtd <= 0) {
      setModalEditarQtd(prev => ({ ...prev, erro: 'Informe uma quantidade válida maior que zero.' }));
      return;
    }

    if (!permiteDecimais(unidadeItem) && !Number.isInteger(novaQtd)) {
      setModalEditarQtd(prev => ({
        ...prev,
        erro: `Itens com unidade "${obterRotuloUnidade(unidadeItem)}" aceitam apenas quantidades inteiras.`
      }));
      return;
    }

    setModalEditarQtd(prev => ({ ...prev, salvando: true, erro: '' }));
    try {
      const response = await fetch(`/api/requisicoes/${reqId}/alterar-quantidade-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codigo: item.codigoOriginal || item.codigo,
          descricao: item.descricao,
          quantidade: novaQtd,
          usuario: obterNomeUsuarioLogado(),
          setorOrigem: 'Compras'
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || 'Falha ao atualizar quantidade do item.');
      }

      setRequisicoes(prev => prev.map(req => {
        if (req.id !== reqId) return req;
        return {
          ...req,
          itens: (req.itens || []).map(it => {
            if (it.codigo !== item.codigo) return it;
            const qtdOrig = it.quantidade_original !== undefined && it.quantidade_original !== null
              ? it.quantidade_original
              : it.quantidade;
            return {
              ...it,
              quantidade: novaQtd,
              quantidade_original: qtdOrig,
              alterado_por_compras: true
            };
          })
        };
      }));

      setModalEditarQtd({ aberto: false, reqId: null, item: null, valor: '', erro: '', salvando: false });
      await fetchDados(true);
      notify('Quantidade do item atualizada com sucesso.', 'success');
    } catch (error) {
      console.error('Erro ao alterar quantidade na Concorrência:', error);
      setModalEditarQtd(prev => ({
        ...prev,
        salvando: false,
        erro: error.message || 'Não foi possível alterar a quantidade.'
      }));
    }
  };

  const abrirModalExcluirItem = (req, item) => {
    if (!req || (req.itens?.length || 0) <= 1) return;
    const cotacoesDigitadas = Array.isArray(cotacoesTemp[req.id]?.[item.codigo])
      ? cotacoesTemp[req.id][item.codigo].length
      : 0;
    setModalExcluirItem({
      aberto: true,
      reqId: req.id,
      item,
      qtdCotacoesDigitadas: cotacoesDigitadas,
      erro: '',
      excluindo: false
    });
  };

  const fecharModalExcluirItem = () => {
    if (modalExcluirItem.excluindo) return;
    setModalExcluirItem({ aberto: false, reqId: null, item: null, qtdCotacoesDigitadas: 0, erro: '', excluindo: false });
  };

  const handleConfirmarExcluirItem = async () => {
    if (!modalExcluirItem.aberto || modalExcluirItem.excluindo) return;
    const { reqId, item } = modalExcluirItem;

    setModalExcluirItem(prev => ({ ...prev, excluindo: true, erro: '' }));
    try {
      const response = await fetch(`/api/requisicoes/${reqId}/remover-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codigo: item.codigoOriginal || item.codigo,
          descricao: item.descricao,
          usuario: obterNomeUsuarioLogado(),
          setorOrigem: 'Compras'
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || 'Falha ao remover peça da requisição.');
      }

      setCotacoesTemp(prev => {
        if (!prev[reqId] || prev[reqId][item.codigo] === undefined) return prev;
        const copiaReq = { ...prev[reqId] };
        delete copiaReq[item.codigo];
        return {
          ...prev,
          [reqId]: copiaReq
        };
      });

      setModalExcluirItem({ aberto: false, reqId: null, item: null, qtdCotacoesDigitadas: 0, erro: '', excluindo: false });
      await fetchDados(true);
      if (typeof onAtualizarContadores === 'function') onAtualizarContadores();
      notify(`Peça "${item.descricao || item.codigo}" excluída da requisição.`, 'success');
    } catch (error) {
      console.error('Erro ao excluir peça na Concorrência:', error);
      setModalExcluirItem(prev => ({
        ...prev,
        excluindo: false,
        erro: error.message || 'Não foi possível excluir a peça.'
      }));
    }
  };

  const renderBadgeQtdEditavel = (reqId, item, mostrarSolicitadas = false) => {
    const foiAlterado =
      item.quantidade_original !== undefined &&
      item.quantidade_original !== null &&
      Number(item.quantidade_original) !== Number(item.quantidade);

    return (
      <div className={styles.qtdWrapperCol}>
        <button
          type="button"
          className={styles.qtdBadgeClicavel}
          onClick={() => abrirModalEditarQtd(reqId, item)}
          title="Editar quantidade"
        >
          <span>
            {formatarQuantidadeComUnidade(item.quantidade, item.unidade)}
            {mostrarSolicitadas ? ' solicitadas' : ''}
          </span>
          <Pencil size={12} className={styles.qtdPencilIcon} />
        </button>
        {foiAlterado && (
          <span
            className={styles.badgeQtdOriginal}
            title={`Almoxarifado pediu ${formatarQuantidadeComUnidade(item.quantidade_original, item.unidade)} inicialmente`}
          >
            Pedida: {formatarQuantidadeComUnidade(item.quantidade_original, item.unidade)}
          </span>
        )}
      </div>
    );
  };

  const carregarUltimasComprasAssincrono = async (listaRequisicoes) => {
    try {
      const codigosUnicos = new Set();
      (listaRequisicoes || []).forEach(req => {
        (req.itens || []).forEach(item => {
          if (item.codigo) codigosUnicos.add(item.codigo);
        });
      });

      if (codigosUnicos.size === 0) return;

      setCarregandoHistorico(true);
      const listaCodigos = Array.from(codigosUnicos);
      let carregadoViaLote = false;

      try {
        const resLote = await fetch('/api/produtos/ultimas-compras-lote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ codigos: listaCodigos })
        });
        if (resLote.ok) {
          const dadosLote = await resLote.json();
          if (dadosLote && dadosLote.ultimasCompras && typeof dadosLote.ultimasCompras === 'object') {
            setUltimasCompras(dadosLote.ultimasCompras);
            carregadoViaLote = true;
          }
        }
      } catch (errLote) {
        console.warn('Aviso ao buscar últimas compras em lote, usando fallback individual:', errLote);
      }

      if (!carregadoViaLote) {
        const mapaUltimas = {};
        const TAMANHO_BLOCO = 4;
        for (let i = 0; i < listaCodigos.length; i += TAMANHO_BLOCO) {
          const bloco = listaCodigos.slice(i, i + TAMANHO_BLOCO);
          const resultadosBloco = await Promise.all(
            bloco.map(async (cod) => {
              try {
                const r = await fetch(`/api/produtos/${encodeURIComponent(cod)}/ultima-compra`);
                if (r.ok) {
                  const d = await r.json();
                  return { codigo: cod, ultimaCompra: d.ultimaCompra };
                }
              } catch (e) {
                console.warn(`Erro ao buscar última compra do item ${cod}:`, e);
              }
              return { codigo: cod, ultimaCompra: null };
            })
          );
          resultadosBloco.forEach(item => {
            if (item && item.ultimaCompra) {
              mapaUltimas[item.codigo] = item.ultimaCompra;
            }
          });
        }
        setUltimasCompras(mapaUltimas);
      }
    } catch (err) {
      console.warn('Erro ao carregar últimas compras em segundo plano:', err);
    } finally {
      setCarregandoHistorico(false);
    }
  };

  const toggleExpand = (id) => {
    setExpandido(expandido === id ? null : id);
  };

  // Preenche a cotação reaproveitando a Última Compra (ou uma compra selecionada no histórico)
  const reaproveitarUltimaCompra = (reqId, codigoItem, ultima) => {
    if (!ultima) return;

    // Resolve o fornecedorId compatível com FornecedorAutocomplete (por ID, CNPJ ou Nome)
    let fornIdResolvido = ultima.fornecedorId ? String(ultima.fornecedorId).trim() : '';
    let fornNomeResolvido = ultima.fornecedorNome ? String(ultima.fornecedorNome).trim() : '';

    if (Array.isArray(fornecedores) && fornecedores.length > 0) {
      const matchId = fornIdResolvido && fornIdResolvido !== '0'
        ? fornecedores.find(f => String(f.codigo_cliente_omie || f.id || f.codigo) === fornIdResolvido)
        : null;

      if (matchId) {
        fornIdResolvido = String(matchId.codigo_cliente_omie || matchId.id || matchId.codigo);
        fornNomeResolvido = matchId.nome_fantasia || matchId.razao_social || fornNomeResolvido;
      } else {
        const cnpjAlvo = String(ultima.fornecedorCnpj || '').replace(/\D/g, '');
        const nomeAlvo = fornNomeResolvido.toUpperCase();

        const matchFallback = fornecedores.find(f => {
          const docForn = String(f.cnpj_cpf || '').replace(/\D/g, '');
          if (cnpjAlvo && cnpjAlvo.length >= 11 && docForn === cnpjAlvo) return true;
          if (nomeAlvo && nomeAlvo !== 'FORNECEDOR OMIE' && nomeAlvo !== 'FORNECEDOR CADASTRADO') {
            const razao = String(f.razao_social || '').trim().toUpperCase();
            const fantasia = String(f.nome_fantasia || '').trim().toUpperCase();
            if (razao === nomeAlvo || fantasia === nomeAlvo) return true;
          }
          return false;
        });

        if (matchFallback) {
          fornIdResolvido = String(matchFallback.codigo_cliente_omie || matchFallback.id || matchFallback.codigo);
          fornNomeResolvido = matchFallback.nome_fantasia || matchFallback.razao_social || fornNomeResolvido;
        }
      }
    }

    setCotacoesTemp(prev => {
      const reqState = { ...(prev[reqId] || {}) };
      let arrayAtual = reqState[codigoItem];

      if (arrayAtual === undefined) {
        const req = requisicoes.find(r => r.id === reqId);
        const item = req?.itens?.find(i => i.codigo === codigoItem);
        arrayAtual = item?.cotacoes ? deduplicarCotacoes(item.cotacoes) : [];
      }

      // Evita duplicar se esse fornecedor já estiver na lista
      const fornecedorJaPresente = arrayAtual.some(c =>
        (fornIdResolvido && String(c.fornecedorId) === String(fornIdResolvido)) ||
        (!fornIdResolvido && fornNomeResolvido && c.fornecedorNome && String(c.fornecedorNome).trim().toUpperCase() === fornNomeResolvido.toUpperCase())
      );

      let novoArray;
      const valorFormatado = Number(ultima.valorUnitario || 0).toFixed(2);

      if (fornecedorJaPresente) {
        // Atualiza a linha existente com o valor unitário da compra selecionada
        novoArray = arrayAtual.map(c => {
          const mesmoId = fornIdResolvido && String(c.fornecedorId) === String(fornIdResolvido);
          const mesmoNome = !fornIdResolvido && fornNomeResolvido && c.fornecedorNome && String(c.fornecedorNome).trim().toUpperCase() === fornNomeResolvido.toUpperCase();
          if (mesmoId || mesmoNome) {
            return {
              ...c,
              fornecedorId: fornIdResolvido || c.fornecedorId || '',
              fornecedorNome: fornNomeResolvido || c.fornecedorNome || '',
              valorUnitario: valorFormatado,
              dataCompra: ultima.dataCompra || c.dataCompra || null,
              isUltimaCompra: true
            };
          }
          return c;
        });
      } else {
        novoArray = [
          ...arrayAtual,
          {
            id: Date.now().toString() + Math.random().toString(36).substring(2, 6),
            fornecedorId: fornIdResolvido || '',
            fornecedorNome: fornNomeResolvido || '',
            valorUnitario: valorFormatado,
            previsaoDias: ultima.previsaoDias || '',
            dataCompra: ultima.dataCompra || null,
            isUltimaCompra: true
          }
        ];
      }

      return {
        ...prev,
        [reqId]: {
          ...reqState,
          [codigoItem]: novoArray
        }
      };
    });
  };

  // ----- Manipulação de Cotações Temporárias -----
  const getCotacoesItem = (reqId, codigoItem) => {
    // Retorna as cotações temporárias se existirem, ou as já salvas deduplicadas
    if (cotacoesTemp[reqId] && cotacoesTemp[reqId][codigoItem] !== undefined) {
      return cotacoesTemp[reqId][codigoItem];
    }
    const req = requisicoes.find(r => r.id === reqId);
    const item = req?.itens?.find(i => i.codigo === codigoItem);
    return deduplicarCotacoes(item?.cotacoes || []);
  };

  const addCotacao = (reqId, codigoItem) => {
    setCotacoesTemp(prev => {
      const reqState = { ...(prev[reqId] || {}) };
      let arrayAtual = reqState[codigoItem];

      // Se ainda não estava no estado temporário, traz as existentes deduplicadas
      if (arrayAtual === undefined) {
        const req = requisicoes.find(r => r.id === reqId);
        const item = req?.itens?.find(i => i.codigo === codigoItem);
        arrayAtual = item?.cotacoes ? deduplicarCotacoes(item.cotacoes) : [];
      }

      return {
        ...prev,
        [reqId]: {
          ...reqState,
          [codigoItem]: [
            ...arrayAtual,
            {
              id: Date.now().toString() + Math.random().toString(36).substring(2, 6),
              fornecedorId: '',
              valorUnitario: '',
              previsaoDias: ''
            }
          ]
        }
      };
    });
  };

  const ehSugestaoSemFornecedor = (c) => (
    !c.fornecedorId ||
    c.fornecedorId === '0' ||
    c.fornecedorNome === 'Fornecedor Omie' ||
    c.isReferenciaOmie ||
    c.fornecedorNome === 'Referência Catálogo Omie'
  );

  const confirmarModalSemFornecedor = (carregarValoresReferencia) => {
    const { reqId, origem, codigoItem, dadosParaAplicar } = modalSemFornecedor;
    if (!reqId || !dadosParaAplicar) {
      setModalSemFornecedor({ aberto: false, reqId: null, origem: null, codigoItem: null, itensPendentes: [], dadosParaAplicar: null });
      return;
    }

    setCotacoesTemp(prev => {
      const novoEstado = { ...prev };
      if (!novoEstado[reqId]) novoEstado[reqId] = {};

      if (origem === 'individual') {
        const { comFornecedor, semFornecedor } = dadosParaAplicar;
        let finalCotacoes = [...comFornecedor];
        if (carregarValoresReferencia) {
          const formatadas = semFornecedor.map(s => ({
            id: s.id || (Date.now().toString() + Math.random().toString(36).substring(2, 6)),
            fornecedorId: '',
            fornecedorNome: '',
            valorUnitario: s.valorUnitario,
            previsaoDias: '',
            dataCompra: s.dataCompra || '',
            numeroPedidoOmie: s.numeroPedidoOmie || '',
            isUltimaCompra: false,
            isReferenciaOmie: true
          }));
          finalCotacoes = [...finalCotacoes, ...formatadas];
        }
        novoEstado[reqId][codigoItem] = finalCotacoes;
      } else {
        // Coletivo
        const { resultados } = dadosParaAplicar;
        resultados.forEach(({ codigo, sugestoes }) => {
          const comForn = sugestoes.filter(c => !ehSugestaoSemFornecedor(c));
          const semForn = sugestoes.filter(c => ehSugestaoSemFornecedor(c));

          let finalItens = [...comForn];
          if (carregarValoresReferencia && semForn.length > 0) {
            const formatadas = semForn.map(s => ({
              id: s.id || (Date.now().toString() + Math.random().toString(36).substring(2, 6)),
              fornecedorId: '',
              fornecedorNome: '',
              valorUnitario: s.valorUnitario,
              previsaoDias: '',
              dataCompra: s.dataCompra || '',
              numeroPedidoOmie: s.numeroPedidoOmie || '',
              isUltimaCompra: false,
              isReferenciaOmie: true
            }));
            finalItens = [...finalItens, ...formatadas];
          }

          if (finalItens.length > 0) {
            novoEstado[reqId][codigo] = finalItens;
          }
        });
      }

      return novoEstado;
    });

    setModalSemFornecedor({ aberto: false, reqId: null, origem: null, codigoItem: null, itensPendentes: [], dadosParaAplicar: null });
  };

  const autoCotar = async (reqId, codigoItem) => {
    const chave = `${reqId}_${codigoItem}`;
    if (loadingAutoCotar[chave]) return;

    setLoadingAutoCotar(prev => ({ ...prev, [chave]: true }));
    try {
      const response = await fetch(`/api/produtos/${codigoItem}/sugestao-precos`);
      if (!response.ok) throw new Error('Falha ao buscar sugestão de preços');
      const sugestoes = await response.json();

      if (!sugestoes || sugestoes.length === 0) {
        alert('Nenhum pedido de compra anterior foi encontrado na Omie ou no Almoxarifado para este produto.\n\nUse o botão "+ Adicionar Fornecedor" para cotar manualmente.');
        return;
      }

      const comFornecedor = sugestoes.filter(c => !ehSugestaoSemFornecedor(c));
      const semFornecedor = sugestoes.filter(c => ehSugestaoSemFornecedor(c));

      // Se houver sugestão sem fornecedor, abre o modal de confirmação
      if (semFornecedor.length > 0) {
        const req = requisicoes.find(r => r.id === reqId);
        const item = req?.itens?.find(i => i.codigo === codigoItem);
        setModalSemFornecedor({
          aberto: true,
          reqId,
          origem: 'individual',
          codigoItem,
          itensPendentes: semFornecedor.map(s => ({
            codigo: codigoItem,
            descricao: item?.descricao || codigoItem,
            valorUnitario: s.valorUnitario,
            origemTexto: s.isReferenciaOmie ? 'Preço Base do Catálogo Omie' : `Pedido Omie #${s.numeroPedidoOmie || ''} (Fornecedor não informado)`
          })),
          dadosParaAplicar: {
            comFornecedor,
            semFornecedor
          }
        });
        return;
      }

      // Se todas tiverem fornecedor real identificado, aplica diretamente
      setCotacoesTemp(prev => {
        const novoEstado = { ...prev };
        if (!novoEstado[reqId]) novoEstado[reqId] = {};
        novoEstado[reqId][codigoItem] = comFornecedor;
        return novoEstado;
      });

    } catch (error) {
      console.error('Erro na auto-cotação:', error);
      alert('Erro ao buscar histórico de compras da Omie.');
    } finally {
      setLoadingAutoCotar(prev => ({ ...prev, [chave]: false }));
    }
  };

  // Auto-cotar todos os itens da requisição simultaneamente na Omie
  const autoCotarTodos = async (reqId) => {
    const req = requisicoes.find(r => r.id === reqId);
    if (!req || !req.itens || req.itens.length === 0) return;

    if (loadingAutoCotarTodos[reqId]) return;

    setLoadingAutoCotarTodos(prev => ({ ...prev, [reqId]: true }));
    try {
      const promessas = req.itens.map(async (item) => {
        try {
          const response = await fetch(`/api/produtos/${encodeURIComponent(item.codigo)}/sugestao-precos`);
          if (response.ok) {
            const sugestoes = await response.json();
            return { codigo: item.codigo, sugestoes: Array.isArray(sugestoes) ? sugestoes : [] };
          }
        } catch (err) {
          console.warn(`Erro ao auto-cotar item ${item.codigo}:`, err);
        }
        return { codigo: item.codigo, sugestoes: [] };
      });

      const resultados = await Promise.all(promessas);

      const pendentesSemFornecedor = [];
      resultados.forEach(({ codigo, sugestoes }) => {
        const itemObj = req.itens?.find(i => i.codigo === codigo);
        const sems = sugestoes.filter(c => ehSugestaoSemFornecedor(c));
        sems.forEach(s => {
          pendentesSemFornecedor.push({
            codigo,
            descricao: itemObj?.descricao || codigo,
            valorUnitario: s.valorUnitario,
            origemTexto: s.isReferenciaOmie ? 'Preço Base do Catálogo Omie' : `Pedido Omie #${s.numeroPedidoOmie || ''} (Fornecedor não informado)`
          });
        });
      });

      // Se houver algum item sem fornecedor identificado, abre o modal de confirmação
      if (pendentesSemFornecedor.length > 0) {
        setModalSemFornecedor({
          aberto: true,
          reqId,
          origem: 'coletivo',
          codigoItem: null,
          itensPendentes: pendentesSemFornecedor,
          dadosParaAplicar: {
            resultados
          }
        });
        return;
      }

      // Se todos os itens tiverem fornecedor real, aplica diretamente
      let totalCotados = 0;
      setCotacoesTemp(prev => {
        const novoEstado = { ...prev };
        if (!novoEstado[reqId]) novoEstado[reqId] = {};

        resultados.forEach(({ codigo, sugestoes }) => {
          if (sugestoes && sugestoes.length > 0) {
            novoEstado[reqId][codigo] = sugestoes;
            totalCotados++;
          }
        });

        return novoEstado;
      });

      if (totalCotados > 0) {
        alert(`Auto-cotação concluída! Fornecedores históricos da Omie preenchidos em ${totalCotados} de ${req.itens.length} produto(s).`);
      } else {
        alert('Nenhum pedido de compra anterior foi encontrado na Omie para os itens desta requisição.\n\nUse o botão "Adicionar Fornecedor para Todos os Itens" para cotar manualmente.');
      }
    } catch (error) {
      console.error('Erro na auto-cotação coletiva:', error);
      alert('Erro ao buscar histórico de compras da Omie para todos os itens.');
    } finally {
      setLoadingAutoCotarTodos(prev => ({ ...prev, [reqId]: false }));
    }
  };

  // Adicionar fornecedor em todas as peças da requisição de uma só vez
  const adicionarFornecedorTodos = (reqId, fornecedorId) => {
    if (!fornecedorId) {
      alert('Selecione um fornecedor para adicionar a todas as peças.');
      return;
    }

    const req = requisicoes.find(r => r.id === reqId);
    if (!req || !req.itens || req.itens.length === 0) return;

    let totalAdicionados = 0;

    setCotacoesTemp(prev => {
      const novoEstado = { ...prev };
      if (!novoEstado[reqId]) novoEstado[reqId] = {};

      req.itens.forEach(item => {
        let arrayAtual = novoEstado[reqId][item.codigo];
        if (arrayAtual === undefined) {
          arrayAtual = item.cotacoes ? deduplicarCotacoes(item.cotacoes) : [];
        }

        const jaExiste = arrayAtual.some(c => String(c.fornecedorId) === String(fornecedorId));
        if (!jaExiste) {
          novoEstado[reqId][item.codigo] = [
            ...arrayAtual,
            {
              id: Date.now().toString() + Math.random().toString(36).substring(2, 6),
              fornecedorId: String(fornecedorId),
              valorUnitario: '',
              previsaoDias: ''
            }
          ];
          totalAdicionados++;
        }
      });

      return novoEstado;
    });

    const fObj = fornecedores.find(f => String(f.codigo_cliente_omie) === String(fornecedorId));
    const fNome = fObj ? (fObj.nome_fantasia || fObj.razao_social) : 'Fornecedor';

    if (totalAdicionados > 0) {
      alert(`Fornecedor "${fNome}" adicionado com sucesso em ${totalAdicionados} peça(s) da requisição!`);
    } else {
      alert(`O fornecedor "${fNome}" já estava presente em todas as peças da requisição.`);
    }
  };

  const removeCotacao = (reqId, codigoItem, cotacaoId) => {
    setCotacoesTemp(prev => {
      const reqState = prev[reqId] || {};
      let itemState = reqState[codigoItem];
      if (itemState === undefined) {
        const req = requisicoes.find(r => r.id === reqId);
        const item = req?.itens?.find(i => i.codigo === codigoItem);
        itemState = item?.cotacoes ? deduplicarCotacoes(item.cotacoes) : [];
      }
      return {
        ...prev,
        [reqId]: {
          ...reqState,
          [codigoItem]: itemState.filter(c => c.id !== cotacaoId)
        }
      };
    });
  };

  const updateCotacao = (reqId, codigoItem, cotacaoId, campo, valor, extraNome = null) => {
    setCotacoesTemp(prev => {
      const reqState = prev[reqId] || {};
      let itemState = reqState[codigoItem];
      if (itemState === undefined) {
        const req = requisicoes.find(r => r.id === reqId);
        const item = req?.itens?.find(i => i.codigo === codigoItem);
        itemState = item?.cotacoes ? deduplicarCotacoes(item.cotacoes) : [];
      }

      if (campo === 'fornecedorId' && valor) {
        const jaExiste = itemState.some(c => c.id !== cotacaoId && String(c.fornecedorId) === String(valor));
        if (jaExiste) {
          alert('Este fornecedor já possui uma cotação neste produto.');
          return prev;
        }
      }

      return {
        ...prev,
        [reqId]: {
          ...reqState,
          [codigoItem]: itemState.map(c => {
            if (c.id !== cotacaoId) return c;
            const updated = { ...c, [campo]: valor };
            if (campo === 'valorUnitario') {
              updated.isUltimaCompra = false;
              updated.isReferenciaOmie = false;
            }
            if (campo === 'fornecedorId') {
              if (extraNome) {
                updated.fornecedorNome = extraNome;
              } else {
                const f = (fornecedores || []).find(x => String(x.codigo_cliente_omie || x.id || x.codigo) === String(valor));
                if (f) updated.fornecedorNome = f.nome_fantasia || f.razao_social;
              }
            }
            return updated;
          })
        }
      };
    });
  };

  const executarEnvioParaOrcamentos = async (reqId, cotacoesReqBase, modoEnvio = 'manter_precos') => {
    try {
      const cotacoesFinal = {};
      Object.keys(cotacoesReqBase || {}).forEach(codigoItem => {
        const lista = Array.isArray(cotacoesReqBase[codigoItem]) ? cotacoesReqBase[codigoItem] : [];
        cotacoesFinal[codigoItem] = lista.map(c => {
          const ehHistoricoAntigo = (c.isUltimaCompra === true || c.isReferenciaOmie === true) && Number(c.valorUnitario) > 0;
          if (!ehHistoricoAntigo) return c;

          if (modoEnvio === 'como_referencia') {
            return {
              ...c,
              valorHistoricoReferencia: Number(c.valorUnitario),
              valorUnitario: ''
            };
          }

          return {
            ...c,
            valorHistoricoReferencia: c.valorHistoricoReferencia !== undefined
              ? c.valorHistoricoReferencia
              : Number(c.valorUnitario)
          };
        });
      });

      const payloadCotacoes = {
        cotacoes: cotacoesFinal
      };

      await fetch(`/api/requisicoes/${reqId}/salvar-cotacoes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadCotacoes)
      });

      const resAvancar = await fetch(`/api/requisicoes/${reqId}/avancar-etapa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ novoStatus: 'em_orcamento' })
      });

      if (!resAvancar.ok) throw new Error('Falha ao enviar para Orçamentos');

      setModalConfirmarHistorico({ aberto: false, reqId: null, cotacoesReq: null, itensComHistorico: [] });
      setView('orcamentos');
    } catch (error) {
      console.error('Erro ao finalizar cotação:', error);
      alert('Erro ao enviar para orçamentos.');
    }
  };

  const salvarCotacoesFinalizar = async (reqId) => {
    try {
      const cotacoesReq = { ...(cotacoesTemp[reqId] || {}) };

      const req = requisicoes.find(r => r.id === reqId);
      req?.itens?.forEach(item => {
        if (!cotacoesReq[item.codigo] && item.cotacoes) {
          cotacoesReq[item.codigo] = deduplicarCotacoes(item.cotacoes).filter(c => c.fornecedorId);
        } else if (cotacoesReq[item.codigo]) {
          cotacoesReq[item.codigo] = deduplicarCotacoes(cotacoesReq[item.codigo]).filter(c => c.fornecedorId);
        }
      });

      // Verifica se existe alguma cotação na requisição que ainda esteja marcada como histórico antigo
      const itensComHistorico = [];
      req?.itens?.forEach(item => {
        const lista = cotacoesReq[item.codigo] || [];
        lista.forEach(c => {
          if ((c.isUltimaCompra === true || c.isReferenciaOmie === true) && Number(c.valorUnitario) > 0) {
            const fornObj = (fornecedores || []).find(
              f => String(f.codigo_cliente_omie || f.id || f.codigo) === String(c.fornecedorId)
            );
            const fornNome = c.fornecedorNome || (fornObj ? (fornObj.nome_fantasia || fornObj.razao_social) : `Fornecedor #${c.fornecedorId}`);
            itensComHistorico.push({
              codigo: item.codigo,
              descricao: item.descricao,
              fornecedorNome: fornNome,
              valorUnitario: Number(c.valorUnitario),
              dataCompra: c.dataCompra || null
            });
          }
        });
      });

      if (itensComHistorico.length > 0) {
        setModalConfirmarHistorico({
          aberto: true,
          reqId,
          cotacoesReq,
          itensComHistorico
        });
        return;
      }

      await executarEnvioParaOrcamentos(reqId, cotacoesReq, 'manter_precos');
    } catch (error) {
      console.error('Erro ao preparar finalização da cotação:', error);
      alert('Erro ao enviar para orçamentos.');
    }
  };

  const salvarNovoFornecedor = async () => {
    if (!novoForn.razao_social || !novoForn.cnpj_cpf) {
      alert('Razão Social / Nome e CNPJ/CPF são obrigatórios');
      return;
    }

    setSalvandoFornecedor(true);
    try {
      const res = await fetch('/api/fornecedores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(novoForn)
      });
      if (!res.ok) throw new Error('Erro ao salvar fornecedor');
      const fornecedorCriado = await res.json();

      setFornecedores(prev => [...prev, fornecedorCriado]);

      if (contextoNovoFornecedor && contextoNovoFornecedor.cotacaoId) {
        const { reqId, codigoItem, cotacaoId } = contextoNovoFornecedor;
        updateCotacao(reqId, codigoItem, cotacaoId, 'fornecedorId', fornecedorCriado.codigo_cliente_omie);
      } else if (contextoNovoFornecedor && contextoNovoFornecedor.isLote) {
        adicionarFornecedorTodos(contextoNovoFornecedor.reqId, fornecedorCriado.codigo_cliente_omie);
        setModalLoteFornecedor(prev => ({ ...prev, fornecedorId: fornecedorCriado.codigo_cliente_omie }));
      } else if (contextoNovoFornecedor) {
        const { reqId, codigoItem } = contextoNovoFornecedor;
        addCotacao(reqId, codigoItem);
      }

      setModalFornecedorAberto(false);
      setNovoForn({ razao_social: '', nome_fantasia: '', cnpj_cpf: '' });
      setContextoNovoFornecedor(null);
    } catch (err) {
      alert('Erro: ' + err.message);
    } finally {
      setSalvandoFornecedor(false);
    }
  };

  // ----- Substituição -----
  const abrirModalSubstituicao = (e, reqId, item) => {
    e.stopPropagation();
    setReqIdParaSubstituir(reqId);
    setItemParaSubstituir(item);
  };

  const handleSubstituicao = async (produtoSubstituto, motivo) => {
    try {
      const payload = {
        codigoOriginal: itemParaSubstituir.codigo,
        produtoSubstituto,
        motivo
      };

      const response = await fetch(`/api/requisicoes/${reqIdParaSubstituir}/substituir-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!response.ok) throw new Error('Falha ao registrar substituição');
      await fetchDados();
    } catch (error) {
      console.error('Erro na substituição:', error);
      alert('Ocorreu um erro ao registrar a substituição.');
    }
  };

  if (loading) return <div className={styles.loading}>Carregando concorrências...</div>;

  if (requisicoesFiltradas.length === 0) {
    return (
      <div className={styles.container}>
        <header className={styles.header}>
          <div className={styles.headerTitle}>
            <div className={styles.iconHighlight}>
              <Scale size={28} />
            </div>
            <div>
              <h2>Concorrência e Cotações</h2>
              <p>Compare as ofertas dos fornecedores</p>
            </div>
          </div>
        </header>
        <div className={styles.empty}>
          <Scale size={48} color="var(--cor-borda-cartao)" />
          <h3>Nenhuma requisição encontrada</h3>
          <p>
            {requisicoes.length === 0
              ? 'As requisições iniciadas na Fila aparecerão aqui.'
              : 'Nenhuma requisição em concorrência corresponde aos filtros de origem ou data selecionados.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.headerTitle}>
          <div className={styles.iconHighlight}>
            <Scale size={28} />
          </div>
          <div>
            <h2>Concorrência e Cotações</h2>
            <p>Selecione uma requisição e preencha os orçamentos recebidos</p>
          </div>
        </div>
      </header>

      <div className={styles.lista}>
        {requisicoesFiltradas.map((req) => {
          const isExpanded = expandido === req.id;

          return (
            <div key={req.id} className={`${styles.card} ${isExpanded ? styles.expanded : ''}`}>
              <CabecalhoCardRequisicao
                req={req}
                onClickHeader={() => toggleExpand(req.id)}
                badgeExtra={
                  <span style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px 9px',
                    borderRadius: '12px',
                    fontSize: '0.74rem',
                    fontWeight: '700',
                    background: 'rgba(59, 130, 246, 0.12)',
                    color: '#3b82f6',
                    border: '1px solid rgba(59, 130, 246, 0.3)'
                  }}>
                    <Scale size={12} /> Em Cotação
                  </span>
                }
                acoesDireita={isExpanded ? <ChevronUp size={22} style={{ color: 'var(--cor-texto-secundario)' }} /> : <ChevronDown size={22} style={{ color: 'var(--cor-texto-secundario)' }} />}
              />

              {isExpanded && (
                <div className={styles.cardBody}>
                  {/* Barra de Ações em Massa / Coletiva para Todos os Itens */}
                  <div className={styles.loteBar}>
                    <div className={styles.loteBarInfo}>
                      <div className={styles.loteBarTitle}>
                        <Zap size={18} color="var(--cor-destaque)" fill="var(--cor-destaque)" />
                        <span>Ações em Massa para Todos os Itens</span>
                      </div>
                      <span className={styles.loteBarSub}>
                        Agilize o processo aplicando cotações e fornecedores em todos os {req.itens?.length || 0} produtos de uma só vez
                      </span>
                    </div>

                    <div className={styles.loteBarActions}>
                      {req.eh_combustivel !== true && (
                      <button
                        type="button"
                        className={styles.btnLoteAddProduto}
                        onClick={() => abrirModalAdicionarProduto(req.id)}
                        disabled={salvandoAdicaoItem}
                        title="Adicionar novo produto (do estoque ou fora do estoque) nesta requisição"
                      >
                        {salvandoAdicaoItem && reqIdParaAdicionar === req.id ? (
                          <>
                            <Loader2 size={16} className={styles.spinner} style={{ animation: 'spin 1s linear infinite' }} />
                            <span>Adicionando...</span>
                          </>
                        ) : (
                          <>
                            <Plus size={16} />
                            <span>Adicionar Produto</span>
                          </>
                        )}
                      </button>
                      )}

                      <button
                        type="button"
                        className={styles.btnLoteAutoCotar}
                        onClick={() => autoCotarTodos(req.id)}
                        disabled={Boolean(loadingAutoCotarTodos[req.id])}
                        title="Buscar histórico de compras de todas as peças na Omie simultaneamente"
                      >
                        {loadingAutoCotarTodos[req.id] ? (
                          <>
                            <Loader2 size={16} className={styles.spinner} style={{ animation: 'spin 1s linear infinite' }} />
                            <span>Buscando Omie ({req.itens?.length || 0} peças)...</span>
                          </>
                        ) : (
                          <>
                            <Zap size={16} fill="currentColor" />
                            <span>Auto-Cotar Todos os Itens (Omie)</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        className={styles.btnLoteAddFornecedor}
                        onClick={() => {
                          setModalLoteFornecedor({ aberto: true, reqId: req.id, fornecedorId: '' });
                        }}
                        title="Escolher um fornecedor e inseri-lo de uma só vez em todas as peças"
                      >
                        <Building size={16} />
                        <span>Adicionar Fornecedor para Todos os Itens</span>
                      </button>
                    </div>
                  </div>

                  {/* Alternador de Modo de Exibição */}
                  <div className={styles.viewToggleBar}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--cor-texto-principal)' }}>
                        Exibição dos Itens:
                      </span>
                    </div>
                    <div className={styles.viewToggleGroup}>
                      <button
                        type="button"
                        className={`${styles.btnToggleVisao} ${modoVisao === 'tabela' ? styles.btnToggleVisaoAtivo : ''}`}
                        onClick={() => handleMudarVisao('tabela')}
                        title="Visualizar em Tabela Compacta (ideal para muitos itens)"
                      >
                        <Table size={15} />
                        <span>Tabela Compacta</span>
                      </button>
                      <button
                        type="button"
                        className={`${styles.btnToggleVisao} ${modoVisao === 'cards' ? styles.btnToggleVisaoAtivo : ''}`}
                        onClick={() => handleMudarVisao('cards')}
                        title="Visualizar em Cards Detalhados"
                      >
                        <LayoutGrid size={15} />
                        <span>Cards Detalhados</span>
                      </button>
                    </div>
                  </div>

                  {modoVisao === 'tabela' ? (
                    /* Visão em Tabela Compacta (Ideia B) */
                    <div className={styles.tabelaCompactaCard}>
                      <div className={styles.tabelaCompactaWrapper}>
                        <table className={styles.tabelaCompacta}>
                          <thead>
                            <tr>
                              <th style={{ width: '25%' }}>Produto / Solicitação</th>
                              <th style={{ width: '10%', textAlign: 'center' }}>Qtd</th>
                              <th style={{ width: '15%' }}>Ref. Última Compra</th>
                              <th style={{ width: '50%' }}>Fornecedores na Disputa (Cotações)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {req.itens?.map((item) => {
                              const cotacoes = getCotacoesItem(req.id, item.codigo);
                              const ultima = ultimasCompras[item.codigo];

                              return (
                                <tr key={item.codigo}>
                                  {/* Coluna 1: Produto */}
                                  <td>
                                    <div className={styles.colItemCompacto}>
                                      <div className={styles.colItemTopo}>
                                        <span className={styles.badgeCodigo}>{item.codigo}</span>
                                        {item.substituicao && (
                                          <span className={styles.badgeSubstituto} title={item.substituicao.motivo}>
                                            SUBSTITUIU {item.substituicao.codigoOriginal}
                                          </span>
                                        )}
                                      </div>
                                      <p className={styles.itemDescricaoCompacta}>{item.descricao}</p>
                                        {(item.observacao || item.especificacao) && (
                                          <div style={{ fontSize: '0.75rem', color: 'var(--cor-texto-secundario)', fontStyle: 'italic', marginTop: '2px' }}>
                                            Obs: {item.observacao || item.especificacao}
                                          </div>
                                        )}
                                      <div className={styles.colItemRodape}>
                                        {req.eh_combustivel !== true && (
                                        <button
                                          type="button"
                                          className={styles.btnSubstituirCompacto}
                                          onClick={(e) => abrirModalSubstituicao(e, req.id, item)}
                                        >
                                          Substituir Peça
                                        </button>
                                        )}
                                        <button
                                          type="button"
                                          className={styles.btnExcluirPecaCompacto}
                                          onClick={() => abrirModalExcluirItem(req, item)}
                                          disabled={(req.itens?.length || 0) <= 1}
                                          title={(req.itens?.length || 0) <= 1
                                            ? 'A requisição precisa ter pelo menos 1 item.'
                                            : 'Excluir esta peça da requisição'}
                                        >
                                          <Trash2 size={12} />
                                          <span>Excluir Peça</span>
                                        </button>
                                      </div>
                                    </div>
                                  </td>

                                  {/* Coluna 2: Quantidade */}
                                  <td style={{ textAlign: 'center', fontWeight: 'bold' }}>
                                    {renderBadgeQtdEditavel(req.id, item, false)}
                                  </td>

                                  {/* Coluna 3: Ref. Última Compra */}
                                  <td>
                                    {ultima ? (
                                      <div className={styles.refUltimaCompraWrapper}>
                                        <div className={styles.refUltimaCompraCompacta}>
                                          <History size={13} style={{ flexShrink: 0 }} />
                                          <div style={{ flex: 1, minWidth: 0 }}>
                                            <strong style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                              {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(ultima.valorUnitario)}
                                            </strong>
                                            <div style={{ fontSize: '0.72rem', color: 'var(--cor-texto-secundario)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                              {ultima.fornecedorNome}
                                            </div>
                                          </div>
                                          <button
                                            type="button"
                                            className={styles.btnUsarUltimaCompraMini}
                                            onClick={() => reaproveitarUltimaCompra(req.id, item.codigo, ultima)}
                                            title="Usar fornecedor e valor histórico"
                                          >
                                            <ShoppingCart size={11} /> Usar
                                          </button>
                                        </div>
                                        <button
                                          type="button"
                                          className={styles.btnVerHistoricoDiscreto}
                                          onClick={() => setModalHistoricoContexto({ reqId: req.id, item })}
                                          title="Ver histórico completo de compras deste produto"
                                        >
                                          <History size={11} /> Ver Histórico
                                        </button>
                                      </div>
                                    ) : (
                                      <div className={styles.refUltimaCompraWrapper}>
                                        <span style={{ fontSize: '0.78rem', color: 'var(--cor-texto-secundario)' }}>
                                          {carregandoHistorico ? 'Buscando...' : 'Sem histórico'}
                                        </span>
                                        <button
                                          type="button"
                                          className={styles.btnVerHistoricoDiscreto}
                                          onClick={() => setModalHistoricoContexto({ reqId: req.id, item })}
                                          title="Consultar ou sincronizar histórico de compras deste produto"
                                        >
                                          <History size={11} /> Ver Histórico
                                        </button>
                                      </div>
                                    )}
                                  </td>

                                  {/* Coluna 4: Cotações */}
                                  <td className={styles.colCotacoesTd}>
                                    {cotacoes.length === 0 ? (
                                      <div className={styles.cotacoesVazioCompacto}>
                                        <span>Nenhuma cotação lançada para este item.</span>
                                        <div className={styles.acoesItemCompacto}>
                                          <button
                                            type="button"
                                            className={styles.btnAddCotacaoMini}
                                            onClick={() => addCotacao(req.id, item.codigo)}
                                            title="Adicionar fornecedor para este item"
                                          >
                                            <Plus size={11} /> Adicionar Fornecedor
                                          </button>
                                          <button
                                            type="button"
                                            className={styles.btnAutoCotarMini}
                                            onClick={() => autoCotar(req.id, item.codigo)}
                                            title="Buscar histórico deste item na Omie"
                                            disabled={loadingAutoCotar[`${req.id}_${item.codigo}`]}
                                          >
                                            <Zap size={11} /> {loadingAutoCotar[`${req.id}_${item.codigo}`] ? 'Buscando...' : 'Auto-Cotar'}
                                          </button>
                                        </div>
                                      </div>
                                    ) : (
                                      <div className={styles.cotacoesListaCompacta}>
                                        {cotacoes.map((cot, index) => (
                                          <div key={cot.id || index} className={styles.cotacaoLinhaCompacta}>
                                            <div className={styles.cotacaoFornecedorCol}>
                                              <FornecedorAutocomplete
                                                fornecedores={fornecedores}
                                                valorSelecionado={cot.fornecedorId}
                                                nomeInicial={cot.fornecedorNome}
                                                onChange={(novoId, novoNome) => updateCotacao(req.id, item.codigo, cot.id, 'fornecedorId', novoId, novoNome)}
                                                onOpenModal={() => {
                                                  setContextoNovoFornecedor({ reqId: req.id, codigoItem: item.codigo, cotacaoId: cot.id });
                                                  setModalFornecedorAberto(true);
                                                }}
                                              />
                                              {cot.isReferenciaOmie && (
                                                <div style={{ marginTop: '3px', fontSize: '0.72rem', color: 'var(--cor-destaque)', display: 'flex', alignItems: 'center', gap: '3px', fontWeight: '600' }}>
                                                  <History size={11} />
                                                  <span>Preço Base do Catálogo Omie</span>
                                                </div>
                                              )}
                                              {(cot.isUltimaCompra && !cot.isReferenciaOmie) && (
                                                <div style={{ marginTop: '3px', fontSize: '0.72rem', color: 'var(--cor-sucesso)', display: 'flex', alignItems: 'center', gap: '3px', fontWeight: '600' }}>
                                                  <History size={11} />
                                                  <span>Última Compra ({formatarDataSegura(cot.dataCompra)})</span>
                                                </div>
                                              )}
                                            </div>
                                            <div className={styles.cotacaoPrecoCol}>
                                              <div className={styles.inputPrecoWrapper}>
                                                <DollarSign size={13} />
                                                <input
                                                  type="number"
                                                  placeholder="0.00"
                                                  step="0.01"
                                                  value={cot.valorUnitario}
                                                  onChange={(e) => updateCotacao(req.id, item.codigo, cot.id, 'valorUnitario', e.target.value)}
                                                  title="Preço Unitário"
                                                />
                                              </div>
                                              {cot.tipoUnidade && cot.tipoUnidade !== 'Unidade' && (
                                                <div style={{ fontSize: '0.68rem', color: 'var(--cor-destaque)', whiteSpace: 'nowrap', marginTop: '2px', fontWeight: '600' }}>
                                                  {cot.tipoUnidade} ({cot.quantidadePacote || 1} {item.unidade || 'UN'})
                                                </div>
                                              )}
                                            </div>
                                            <div className={styles.cotacaoPrazoCol}>
                                              <input
                                                type="number"
                                                placeholder="Dias"
                                                value={cot.previsaoDias}
                                                onChange={(e) => updateCotacao(req.id, item.codigo, cot.id, 'previsaoDias', e.target.value)}
                                                title="Prazo de entrega em dias"
                                              />
                                            </div>
                                            <button
                                              type="button"
                                              className={styles.btnRemoverCompacto}
                                              onClick={() => removeCotacao(req.id, item.codigo, cot.id)}
                                              title="Remover este fornecedor deste item"
                                            >
                                              <Trash2 size={13} />
                                            </button>
                                          </div>
                                        ))}
                                        <div className={styles.acoesItemCompacto}>
                                          <button
                                            type="button"
                                            className={styles.btnAddCotacaoMini}
                                            onClick={() => addCotacao(req.id, item.codigo)}
                                            title="Adicionar outro fornecedor para este item"
                                          >
                                            <Plus size={11} /> Adicionar Fornecedor
                                          </button>
                                          <button
                                            type="button"
                                            className={styles.btnAutoCotarMini}
                                            onClick={() => autoCotar(req.id, item.codigo)}
                                            title="Recarregar histórico da Omie para este item"
                                            disabled={loadingAutoCotar[`${req.id}_${item.codigo}`]}
                                          >
                                            <Zap size={11} /> {loadingAutoCotar[`${req.id}_${item.codigo}`] ? 'Buscando...' : 'Auto-Cotar'}
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    /* Visão Detalhada em Cards */
                    req.itens?.map((item) => {
                      const cotacoes = getCotacoesItem(req.id, item.codigo);

                      return (
                        <div key={item.codigo} className={styles.itemSection}>
                          <div className={styles.itemHeader}>
                            <div className={styles.itemInfoMain}>
                              <span className={styles.badgeCodigo}>{item.codigo}</span>
                              <h4>{item.descricao}</h4>
                              {(item.observacao || item.especificacao) && (
                                <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--cor-texto-secundario)', fontStyle: 'italic' }}>
                                  Obs: {item.observacao || item.especificacao}
                                </p>
                              )}
                              {item.substituicao && <span className={styles.badgeSubstituto} title={item.substituicao.motivo}>SUBSTITUIU {item.substituicao.codigoOriginal}</span>}
                            </div>

                            <div className={styles.itemAcoesTop}>
                              {renderBadgeQtdEditavel(req.id, item, true)}
                              <div className={styles.itemAcoesTopBotoes}>
                                <button
                                  type="button"
                                  className={styles.btnVerHistoricoCard}
                                  onClick={() => setModalHistoricoContexto({ reqId: req.id, item })}
                                  title="Ver histórico completo de compras deste produto"
                                >
                                  <History size={13} />
                                  <span>Ver Histórico</span>
                                </button>
                                {req.eh_combustivel !== true && (
                                <button
                                  type="button"
                                  className={styles.btnAcaoPequeno}
                                  onClick={(e) => abrirModalSubstituicao(e, req.id, item)}
                                >
                                  Substituir Peça
                                </button>
                                )}
                                <button
                                  type="button"
                                  className={styles.btnExcluirPecaCard}
                                  onClick={() => abrirModalExcluirItem(req, item)}
                                  disabled={(req.itens?.length || 0) <= 1}
                                  title={(req.itens?.length || 0) <= 1
                                    ? 'A requisição precisa ter pelo menos 1 item.'
                                    : 'Excluir esta peça da requisição'}
                                >
                                  <Trash2 size={13} />
                                  <span>Excluir Peça</span>
                                </button>
                              </div>
                            </div>
                          </div>

                          {/* Card Referência: Exibido APENAS quando o produto já tem entrada/compra registrada no sistema */}
                          {ultimasCompras[item.codigo] && (
                            <div className={styles.ultimaCompraCard}>
                              <div className={styles.ultimaCompraInfo}>
                                <span className={styles.ultimaCompraTag}>
                                  <History size={13} />
                                  Última Compra
                                </span>
                                <span>
                                  <strong>
                                    {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(ultimasCompras[item.codigo].valorUnitario)}
                                  </strong>{' '}
                                  <span style={{ color: 'var(--cor-texto-secundario)' }}>
                                    ({ultimasCompras[item.codigo].fornecedorNome}
                                    {ultimasCompras[item.codigo].dataCompra ? ` • ${formatarDataSegura(ultimasCompras[item.codigo].dataCompra)}` : ''})
                                  </span>
                                </span>
                              </div>

                              <button
                                type="button"
                                className={styles.btnUsarUltimaCompra}
                                onClick={() => reaproveitarUltimaCompra(req.id, item.codigo, ultimasCompras[item.codigo])}
                                title="Preencher este fornecedor e valor na tabela de cotação"
                              >
                                <ShoppingCart size={14} />
                                Usar Último Fornecedor
                              </button>
                            </div>
                          )}

                          <div className={styles.cotacoesArea}>
                            {cotacoes.length === 0 ? (
                              <p className={styles.semCotacao}>Nenhuma cotação lançada para este item.</p>
                            ) : (
                              <table className={styles.tabelaCotacoes}>
                                <thead>
                                  <tr>
                                    <th>Fornecedor (Omie)</th>
                                    <th width="150">Preço Unitário (R$)</th>
                                    <th width="120">Entrega (Dias)</th>
                                    <th width="50"></th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {cotacoes.map((cot, index) => (
                                    <tr key={cot.id || index}>
                                      <td style={{ minWidth: '240px' }}>
                                        <FornecedorAutocomplete
                                          fornecedores={fornecedores}
                                          valorSelecionado={cot.fornecedorId}
                                          nomeInicial={cot.fornecedorNome}
                                          onChange={(novoId, novoNome) => updateCotacao(req.id, item.codigo, cot.id, 'fornecedorId', novoId, novoNome)}
                                          onOpenModal={() => {
                                            setContextoNovoFornecedor({ reqId: req.id, codigoItem: item.codigo, cotacaoId: cot.id });
                                            setModalFornecedorAberto(true);
                                          }}
                                        />
                                        {cot.isReferenciaOmie && (
                                          <div style={{ marginTop: '4px', fontSize: '0.75rem', color: 'var(--cor-destaque)', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: '600' }}>
                                            <History size={12} />
                                            <span>Preço Base do Catálogo Omie</span>
                                          </div>
                                        )}
                                        {(cot.isUltimaCompra || (ultimasCompras[item.codigo]?.fornecedorId && String(cot.fornecedorId) === String(ultimasCompras[item.codigo]?.fornecedorId))) && (
                                          <div style={{ marginTop: '4px', fontSize: '0.75rem', color: 'var(--cor-sucesso)', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: '600' }}>
                                            <History size={12} />
                                            <span>Fornecedor da Última Compra</span>
                                            {(cot.dataCompra || ultimasCompras[item.codigo]?.dataCompra) && (
                                              <span style={{ color: 'var(--cor-texto-secundario)', fontWeight: 'normal' }}>
                                                ({formatarDataSegura(cot.dataCompra || ultimasCompras[item.codigo]?.dataCompra)})
                                              </span>
                                            )}
                                          </div>
                                        )}
                                      </td>
                                      <td>
                                        <div className={styles.inputIconWrapper}>
                                          <DollarSign size={16} />
                                          <input
                                            type="number"
                                            placeholder="0.00"
                                            step="0.01"
                                            value={cot.valorUnitario}
                                            onChange={(e) => updateCotacao(req.id, item.codigo, cot.id, 'valorUnitario', e.target.value)}
                                          />
                                        </div>
                                        {cot.tipoUnidade && cot.tipoUnidade !== 'Unidade' && (
                                          <div style={{ fontSize: '0.72rem', color: 'var(--cor-destaque)', marginTop: '4px', fontWeight: '600' }}>
                                            {cot.tipoUnidade} ({cot.quantidadePacote || 1} {item.unidade || 'UN'})
                                          </div>
                                        )}
                                      </td>
                                      <td>
                                        <input
                                          type="number"
                                          placeholder="Ex: 5"
                                          value={cot.previsaoDias}
                                          onChange={(e) => updateCotacao(req.id, item.codigo, cot.id, 'previsaoDias', e.target.value)}
                                        />
                                      </td>
                                      <td>
                                        <button className={styles.btnRemover} onClick={() => removeCotacao(req.id, item.codigo, cot.id)}>
                                          <Trash2 size={16} />
                                        </button>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}

                  <div className={styles.cardFooter}>
                    <button
                      type="button"
                      className={styles.btnCancelarConcorrencia}
                      onClick={() => setModalCancelarReq({ aberto: true, requisicao: req })}
                      title="Cancelar requisição de compra com justificativa obrigatória"
                    >
                      Cancelar Requisição
                    </button>
                    <button
                      className={styles.btnFinalizar}
                      onClick={() => salvarCotacoesFinalizar(req.id)}
                    >
                      Finalizar Cotações e Enviar para Orçamentos
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Modal para Adicionar Fornecedor em Todas as Peças da Requisição */}
      {modalLoteFornecedor.aberto && (() => {
        const reqLote = requisicoes.find(r => r.id === modalLoteFornecedor.reqId);
        const qtdItens = reqLote?.itens?.length || 0;

        return (
          <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(3px)', zIndex: 9998, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ background: 'var(--cor-fundo-cartao)', padding: '24px', borderRadius: '12px', width: '560px', maxWidth: '95%', boxShadow: '0 20px 30px rgba(0,0,0,0.25)', border: '1px solid var(--cor-borda-cartao)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                <h3 style={{ margin: 0, fontSize: '1.2rem', color: 'var(--cor-texto-principal)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Building size={20} color="var(--cor-destaque)" />
                  Adicionar Fornecedor em Todas as Peças
                </h3>
                <button
                  onClick={() => setModalLoteFornecedor({ aberto: false, reqId: null, fornecedorId: '' })}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--cor-texto-secundario)' }}
                >
                  <X size={22} />
                </button>
              </div>

              <div style={{ backgroundColor: 'var(--cor-fundo-secundario)', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--cor-borda-cartao)', marginBottom: '16px' }}>
                <span style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--cor-destaque)' }}>
                  Requisição #{reqLote?.id?.slice(-6)} • {qtdItens} produto(s)
                </span>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.8rem', color: 'var(--cor-texto-secundario)', lineHeight: '1.4' }}>
                  O fornecedor selecionado abaixo será inserido simultaneamente em todas as peças desta requisição, poupando o lançamento manual item por item.
                </p>
              </div>

              <div style={{ marginBottom: '22px' }}>
                <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.88rem', fontWeight: 600, color: 'var(--cor-texto-principal)' }}>
                  Selecione o Fornecedor (Omie ou Cadastrado):
                </label>
                <FornecedorAutocomplete
                  fornecedores={fornecedores}
                  valorSelecionado={modalLoteFornecedor.fornecedorId}
                  onChange={(novoId) => setModalLoteFornecedor(prev => ({ ...prev, fornecedorId: novoId }))}
                  onOpenModal={() => {
                    setContextoNovoFornecedor({ reqId: modalLoteFornecedor.reqId, isLote: true });
                    setModalFornecedorAberto(true);
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setModalLoteFornecedor({ aberto: false, reqId: null, fornecedorId: '' })}
                  style={{
                    padding: '9px 16px',
                    background: 'var(--cor-fundo-secundario)',
                    border: '1px solid var(--cor-borda-cartao)',
                    borderRadius: '6px',
                    color: 'var(--cor-texto-secundario)',
                    fontSize: '0.9rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    adicionarFornecedorTodos(modalLoteFornecedor.reqId, modalLoteFornecedor.fornecedorId);
                    setModalLoteFornecedor({ aberto: false, reqId: null, fornecedorId: '' });
                  }}
                  disabled={!modalLoteFornecedor.fornecedorId}
                  style={{
                    padding: '9px 18px',
                    background: modalLoteFornecedor.fornecedorId ? 'var(--cor-destaque)' : 'var(--cor-fundo-secundario)',
                    color: modalLoteFornecedor.fornecedorId ? 'var(--cor-texto-inverso)' : 'var(--cor-texto-secundario)',
                    border: 'none',
                    borderRadius: '6px',
                    fontSize: '0.9rem',
                    fontWeight: 600,
                    cursor: modalLoteFornecedor.fornecedorId ? 'pointer' : 'not-allowed',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    transition: 'all 0.2s'
                  }}
                >
                  <Plus size={16} />
                  Inserir em Todas as {qtdItens} Peças
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      <ModalSubstituicao
        isOpen={!!itemParaSubstituir}
        onClose={() => setItemParaSubstituir(null)}
        itemOriginal={itemParaSubstituir}
        onConfirm={handleSubstituicao}
      />

      {/* Modal de Cadastro Rápido de Fornecedor (Mercado Livre / Balcão / CNPJ) */}
      {modalFornecedorAberto && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.6)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: 'var(--cor-fundo-cartao)', padding: '24px', borderRadius: '12px', width: '700px', maxWidth: '95%', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)', border: '1px solid var(--cor-borda-cartao)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h3 style={{ margin: 0, fontSize: '1.25rem', color: 'var(--cor-texto-principal)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Building size={20} color="var(--cor-destaque)" /> Novo Fornecedor (Concorrência)
              </h3>
              <button onClick={() => setModalFornecedorAberto(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--cor-texto-secundario)' }}>
                <X size={24} />
              </button>
            </div>

            <div style={{ marginBottom: '15px' }}>
              <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.9rem', fontWeight: '500', color: 'var(--cor-texto-principal)' }}>Razão Social / Nome do Vendedor *</label>
              <input
                type="text"
                value={novoForn.razao_social}
                onChange={e => setNovoForn({ ...novoForn, razao_social: e.target.value })}
                placeholder="Ex: MERCADO LIVRE - AUTO PECAS LTDA"
                style={{ width: '100%', padding: '10px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)', outline: 'none' }}
              />
            </div>

            <div style={{ marginBottom: '15px' }}>
              <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.9rem', fontWeight: '500', color: 'var(--cor-texto-principal)' }}>Nome Fantasia (Opcional)</label>
              <input
                type="text"
                value={novoForn.nome_fantasia}
                onChange={e => setNovoForn({ ...novoForn, nome_fantasia: e.target.value })}
                placeholder="Ex: Mercado Livre"
                style={{ width: '100%', padding: '10px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)', outline: 'none' }}
              />
            </div>

            <div style={{ marginBottom: '15px' }}>
              <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.9rem', fontWeight: '500', color: 'var(--cor-texto-principal)' }}>CNPJ ou CPF *</label>
              <input
                type="text"
                value={novoForn.cnpj_cpf}
                onChange={e => setNovoForn({ ...novoForn, cnpj_cpf: e.target.value })}
                placeholder="Somente números ou com pontuação"
                style={{ width: '100%', padding: '10px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)', outline: 'none' }}
              />
            </div>

            <div style={{ display: 'flex', gap: '10px', marginBottom: '15px' }}>
              <div style={{ flex: 1 }}>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.9rem', fontWeight: '500', color: 'var(--cor-texto-principal)' }}>E-mail</label>
                <input type="email" value={novoForn.email} onChange={e => setNovoForn({ ...novoForn, email: e.target.value })} placeholder="vendas@empresa.com" style={{ width: '100%', padding: '10px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)', outline: 'none' }} />
              </div>
              <div style={{ width: '120px' }}>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.9rem', fontWeight: '500', color: 'var(--cor-texto-principal)' }}>CEP</label>
                <input type="text" value={novoForn.cep} onChange={e => setNovoForn({ ...novoForn, cep: e.target.value })} placeholder="00000-000" style={{ width: '100%', padding: '10px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)', outline: 'none' }} />
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', marginBottom: '25px' }}>
              <div style={{ flex: 2 }}>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.9rem', fontWeight: '500', color: 'var(--cor-texto-principal)' }}>Endereço</label>
                <input type="text" value={novoForn.endereco} onChange={e => setNovoForn({ ...novoForn, endereco: e.target.value })} placeholder="Rua / Avenida" style={{ width: '100%', padding: '10px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)', outline: 'none' }} />
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.9rem', fontWeight: '500', color: 'var(--cor-texto-principal)' }}>Cidade</label>
                <input type="text" value={novoForn.cidade} onChange={e => setNovoForn({ ...novoForn, cidade: e.target.value })} placeholder="Cidade" style={{ width: '100%', padding: '10px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)', outline: 'none' }} />
              </div>
              <div style={{ width: '60px' }}>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.9rem', fontWeight: '500', color: 'var(--cor-texto-principal)' }}>UF</label>
                <input type="text" value={novoForn.estado} onChange={e => setNovoForn({ ...novoForn, estado: e.target.value.toUpperCase() })} placeholder="SP" maxLength={2} style={{ width: '100%', padding: '10px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)', outline: 'none' }} />
              </div>
            </div>

            <button
              onClick={salvarNovoFornecedor}
              disabled={salvandoFornecedor || !novoForn.razao_social || !novoForn.cnpj_cpf}
              style={{
                width: '100%', padding: '12px', background: 'var(--cor-destaque)', color: 'var(--cor-texto-inverso)', border: 'none',
                borderRadius: '6px', cursor: (salvandoFornecedor || !novoForn.razao_social || !novoForn.cnpj_cpf) ? 'not-allowed' : 'pointer',
                fontWeight: 'bold', fontSize: '1rem', transition: 'background 0.2s',
                opacity: (salvandoFornecedor || !novoForn.razao_social || !novoForn.cnpj_cpf) ? 0.6 : 1
              }}
            >
              {salvandoFornecedor ? 'Salvando...' : 'Cadastrar e Usar Fornecedor'}
            </button>
          </div>
        </div>
      )}
      {/* Modal de Confirmação para Itens sem Fornecedor na Omie */}
      {modalSemFornecedor.aberto && (
        <div className={styles.modalSemFornOverlay}>
          <div className={styles.modalSemFornCard}>
            <div className={styles.modalSemFornHeader}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                <div style={{ background: 'rgba(255, 107, 0, 0.12)', padding: '12px', borderRadius: '12px', color: 'var(--cor-destaque)', display: 'flex' }}>
                  <HelpCircle size={26} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.35rem', color: 'var(--cor-texto-principal)', fontWeight: 700 }}>
                    Histórico da Omie sem Fornecedor Identificado
                  </h3>
                  <span style={{ fontSize: '0.88rem', color: 'var(--cor-texto-secundario)' }}>
                    Valores de referência encontrados sem loja ou fornecedor vinculado no Omie
                  </span>
                </div>
              </div>
              <button
                onClick={() => setModalSemFornecedor({ aberto: false, reqId: null, origem: null, codigoItem: null, itensPendentes: [], dadosParaAplicar: null })}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--cor-texto-secundario)', padding: '6px' }}
                title="Fechar"
              >
                <X size={24} />
              </button>
            </div>

            <div className={styles.modalSemFornAlert}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                <HelpCircle size={22} color="var(--cor-destaque)" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div style={{ flex: 1 }}>
                  <div>
                    Foram identificados <strong>{modalSemFornecedor.itensPendentes.length} registro(s)</strong> cujo preço consta na Omie (pedidos antigos de compra sem fornecedor ou preço base do cadastro), porém <strong>sem uma loja/fornecedor vinculado</strong>.
                  </div>
                  <div style={{ marginTop: '10px', padding: '10px 14px', background: 'rgba(255, 107, 0, 0.08)', borderRadius: '8px', border: '1px solid rgba(255, 107, 0, 0.25)', color: 'var(--cor-texto-principal)', fontSize: '0.88rem' }}>
                    <strong>Ação Recomendada pelo Sistema:</strong> Clique no botão destacado <strong>"Ignorar (Manter Apenas Lojas Reais)"</strong> para importar apenas cotações com lojas e distribuidores reais (ex: Mercado Livre, Mecatron, Eletro Transol), deixando as demais peças sem fornecedor para você cotar manualmente.
                  </div>
                </div>
              </div>
            </div>

            <div className={styles.modalSemFornTableWrapper}>
              <table className={styles.modalSemFornTable}>
                <thead>
                  <tr>
                    <th style={{ width: '46%' }}>Produto / Solicitação</th>
                    <th style={{ width: '34%' }}>Origem no Histórico Omie</th>
                    <th style={{ width: '20%', textAlign: 'right' }}>Preço Unitário</th>
                  </tr>
                </thead>
                <tbody>
                  {modalSemFornecedor.itensPendentes.map((p, idx) => (
                    <tr key={idx}>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--cor-destaque)', fontSize: '0.92rem' }}>{p.codigo}</div>
                        <div style={{ fontSize: '0.85rem', color: 'var(--cor-texto-principal)', lineHeight: '1.4', marginTop: '2px' }}>
                          {p.descricao}
                        </div>
                      </td>
                      <td style={{ color: 'var(--cor-texto-secundario)', fontSize: '0.84rem' }}>
                        <span style={{ display: 'inline-block', background: 'var(--cor-fundo-secundario)', padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--cor-borda-cartao)' }}>
                          {p.origemTexto}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, fontSize: '0.98rem', color: 'var(--cor-texto-principal)' }}>
                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(p.valorUnitario)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className={styles.modalSemFornFooter}>
              <button
                type="button"
                onClick={() => setModalSemFornecedor({ aberto: false, reqId: null, origem: null, codigoItem: null, itensPendentes: [], dadosParaAplicar: null })}
                className={styles.btnCancelarModal}
              >
                Cancelar
              </button>

              <div className={styles.modalSemFornAcoes}>
                <button
                  type="button"
                  onClick={() => confirmarModalSemFornecedor(true)}
                  title="Carrega o valor sugerido e deixa o campo do fornecedor em branco para você preencher"
                  className={styles.btnCarregarSecundario}
                >
                  Carregar Valores de Referência (Fornecedor Vazio)
                </button>

                <button
                  type="button"
                  onClick={() => confirmarModalSemFornecedor(false)}
                  title="Importa apenas os produtos que possuem lojas reais no histórico da Omie"
                  className={styles.btnIgnorarRecomendado}
                >
                  <CheckCircle2 size={18} />
                  <span>Ignorar (Manter Apenas Lojas Reais)</span>
                  <span className={styles.tagRecomendado}>Recomendado</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    
      {modalCancelarReq.aberto && (
        <ModalCancelarRequisicao
          requisicao={modalCancelarReq.requisicao}
          onClose={() => setModalCancelarReq({ aberto: false, requisicao: null })}
          onSuccess={() => {
            setModalCancelarReq({ aberto: false, requisicao: null });
            fetchDados();
            if (typeof onAtualizarContadores === 'function') onAtualizarContadores();
          }}
          origemModulo="Compras"
          etapaNoMomento="Em Concorrência"
        />
      )}

      {modalHistoricoContexto && (
        <HistoricoComprasProdutos
          produto={modalHistoricoContexto.item}
          onClose={() => setModalHistoricoContexto(null)}
          onUsarCompra={(compra) => {
            reaproveitarUltimaCompra(
              modalHistoricoContexto.reqId,
              modalHistoricoContexto.item?.codigo,
              compra
            );
            setModalHistoricoContexto(null);
          }}
        />
      )}

      {/* Modal de Confirmação Inteligente ao Finalizar com Preços do Histórico */}
      {modalConfirmarHistorico.aberto && (
        <div
          className={styles.modalSemFornOverlay}
          onClick={() => setModalConfirmarHistorico({ aberto: false, reqId: null, cotacoesReq: null, itensComHistorico: [] })}
        >
          <div className={styles.modalSemFornCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalSemFornHeader}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                <div style={{ background: 'rgba(255, 107, 0, 0.12)', padding: '12px', borderRadius: '12px', color: 'var(--cor-destaque)', display: 'flex' }}>
                  <History size={26} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.3rem', color: 'var(--cor-texto-principal)', fontWeight: 700 }}>
                    Como deseja enviar os preços históricos para Orçamentos?
                  </h3>
                  <span style={{ fontSize: '0.86rem', color: 'var(--cor-texto-secundario)' }}>
                    Identificamos {modalConfirmarHistorico.itensComHistorico.length} cotação(ões) com preço vindo do histórico anterior
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalConfirmarHistorico({ aberto: false, reqId: null, cotacoesReq: null, itensComHistorico: [] })}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--cor-texto-secundario)', padding: '6px' }}
                title="Fechar"
              >
                <X size={24} />
              </button>
            </div>

            <div className={styles.modalSemFornAlert}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                <HelpCircle size={22} color="var(--cor-destaque)" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div style={{ flex: 1 }}>
                  <div>
                    Se você ainda vai pedir orçamento atualizado para esses fornecedores (via Link Externo, PDF/IA ou Planilha), envie os preços antigos apenas como <strong>referência visual</strong>. Os preços que você digitou manualmente na Concorrência serão mantidos normalmente.
                  </div>
                </div>
              </div>
            </div>

            <div className={styles.modalSemFornTableWrapper}>
              <table className={styles.modalSemFornTable}>
                <thead>
                  <tr>
                    <th style={{ width: '44%' }}>Produto / Solicitação</th>
                    <th style={{ width: '36%' }}>Fornecedor (Histórico)</th>
                    <th style={{ width: '20%', textAlign: 'right' }}>Último Preço</th>
                  </tr>
                </thead>
                <tbody>
                  {modalConfirmarHistorico.itensComHistorico.map((itemHist, idx) => (
                    <tr key={idx}>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--cor-destaque)', fontSize: '0.9rem' }}>{itemHist.codigo}</div>
                        <div style={{ fontSize: '0.84rem', color: 'var(--cor-texto-principal)', lineHeight: '1.35', marginTop: '2px' }}>
                          {itemHist.descricao}
                        </div>
                      </td>
                      <td style={{ color: 'var(--cor-texto-principal)', fontSize: '0.84rem', fontWeight: 600 }}>
                        <div>{itemHist.fornecedorNome}</div>
                        {itemHist.dataCompra && (
                          <div style={{ fontSize: '0.74rem', color: 'var(--cor-texto-secundario)', fontWeight: 'normal' }}>
                            Compra em {formatarDataSegura(itemHist.dataCompra)}
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, fontSize: '0.95rem', color: 'var(--cor-texto-principal)' }}>
                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(itemHist.valorUnitario)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className={styles.modalSemFornFooter}>
              <button
                type="button"
                onClick={() => setModalConfirmarHistorico({ aberto: false, reqId: null, cotacoesReq: null, itensComHistorico: [] })}
                className={styles.btnCancelarModal}
              >
                Cancelar
              </button>

              <div className={styles.modalSemFornAcoes}>
                <button
                  type="button"
                  onClick={() => executarEnvioParaOrcamentos(modalConfirmarHistorico.reqId, modalConfirmarHistorico.cotacoesReq, 'manter_precos')}
                  title="Envia todas as cotações mantendo os valores preenchidos no campo de preço unitário"
                  className={styles.btnCarregarSecundario}
                >
                  Manter todos os preços preenchidos
                </button>

                <button
                  type="button"
                  onClick={() => executarEnvioParaOrcamentos(modalConfirmarHistorico.reqId, modalConfirmarHistorico.cotacoesReq, 'como_referencia')}
                  title="Salva o preço antigo como referência visual pequena e deixa o preço novo em aberto para atualizar no Orçamento"
                  className={styles.btnIgnorarRecomendado}
                >
                  <CheckCircle2 size={18} />
                  <span>Enviar como referência (atualizar no Orçamento)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ModalAdicionarProduto
        isOpen={modalAdicionarAberto}
        onClose={() => {
          if (!salvandoAdicaoItem) setModalAdicionarAberto(false);
        }}
        onConfirm={handleAdicionarProdutoConcorrencia}
      />

      {modalEditarQtd.aberto && modalEditarQtd.item && createPortal(
        <div className={styles.modalAcaoItemOverlay} onClick={fecharModalEditarQtd}>
          <div className={styles.modalAcaoItemCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalAcaoItemHeader}>
              <div className={styles.modalAcaoItemTitleGroup}>
                <div className={styles.modalAcaoItemIcon}>
                  <Pencil size={18} />
                </div>
                <div>
                  <h3>Editar Quantidade do Item</h3>
                  <span>
                    Unidade: {obterRotuloUnidade(modalEditarQtd.item.unidade || 'UN')}
                    {permiteDecimais(modalEditarQtd.item.unidade) ? ' (aceita decimais)' : ' (somente inteiro)'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className={styles.btnFecharModalAcao}
                onClick={fecharModalEditarQtd}
                disabled={modalEditarQtd.salvando}
                title="Fechar (Esc)"
              >
                <X size={20} />
              </button>
            </div>

            <div className={styles.modalAcaoItemResumo}>
              <span className={styles.badgeCodigo}>{modalEditarQtd.item.codigo}</span>
              <strong>{modalEditarQtd.item.descricao}</strong>
            </div>

            <div className={styles.modalAcaoItemField}>
              <label htmlFor="concorrencia-editar-qtd-input">Nova quantidade</label>
              <div className={styles.modalQtdInputRow}>
                <input
                  id="concorrencia-editar-qtd-input"
                  type="text"
                  inputMode={permiteDecimais(modalEditarQtd.item.unidade) ? 'decimal' : 'numeric'}
                  className={styles.modalQtdInput}
                  value={modalEditarQtd.valor}
                  onChange={(e) =>
                    setModalEditarQtd(prev => ({
                      ...prev,
                      valor: sanitizarTextoQuantidade(e.target.value),
                      erro: ''
                    }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSalvarEditarQtd();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      fecharModalEditarQtd();
                    }
                  }}
                  disabled={modalEditarQtd.salvando}
                  autoFocus
                />
                <span className={styles.modalQtdUnidadeTag}>{modalEditarQtd.item.unidade || 'UN'}</span>
              </div>
            </div>

            {modalEditarQtd.erro && (
              <div className={styles.modalAcaoItemErro}>
                <AlertTriangle size={15} />
                <span>{modalEditarQtd.erro}</span>
              </div>
            )}

            <div className={styles.modalAcaoItemFooter}>
              <button
                type="button"
                className={styles.btnCancelarModal}
                onClick={fecharModalEditarQtd}
                disabled={modalEditarQtd.salvando}
              >
                Cancelar
              </button>
              <button
                type="button"
                className={styles.btnConfirmarQtdModal}
                onClick={handleSalvarEditarQtd}
                disabled={modalEditarQtd.salvando}
              >
                {modalEditarQtd.salvando ? (
                  <>
                    <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
                    <span>Salvando...</span>
                  </>
                ) : (
                  <>
                    <Check size={16} />
                    <span>Salvar Quantidade</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {modalExcluirItem.aberto && modalExcluirItem.item && createPortal(
        <div className={styles.modalAcaoItemOverlay} onClick={fecharModalExcluirItem}>
          <div className={styles.modalAcaoItemCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalAcaoItemHeader}>
              <div className={styles.modalAcaoItemTitleGroup}>
                <div className={styles.modalAcaoItemIconDanger}>
                  <Trash2 size={18} />
                </div>
                <div>
                  <h3>Excluir Peça da Requisição</h3>
                  <span>Esta ação remove o item apenas desta requisição</span>
                </div>
              </div>
              <button
                type="button"
                className={styles.btnFecharModalAcao}
                onClick={fecharModalExcluirItem}
                disabled={modalExcluirItem.excluindo}
                title="Fechar (Esc)"
              >
                <X size={20} />
              </button>
            </div>

            <div className={styles.modalAcaoItemResumo}>
              <span className={styles.badgeCodigo}>{modalExcluirItem.item.codigo}</span>
              <strong>{modalExcluirItem.item.descricao}</strong>
              <span className={styles.modalResumoQtdInfo}>
                Quantidade atual: {formatarQuantidadeComUnidade(modalExcluirItem.item.quantidade, modalExcluirItem.item.unidade)}
              </span>
            </div>

            {modalExcluirItem.qtdCotacoesDigitadas > 0 && (
              <div className={styles.modalAcaoItemAlerta}>
                <AlertTriangle size={16} />
                <span>
                  Atenção: existem <strong>{modalExcluirItem.qtdCotacoesDigitadas}</strong> cotação(ões) digitada(s) para este item que serão descartadas ao excluir a peça. As cotações das demais peças serão mantidas.
                </span>
              </div>
            )}

            {modalExcluirItem.erro && (
              <div className={styles.modalAcaoItemErro}>
                <AlertTriangle size={15} />
                <span>{modalExcluirItem.erro}</span>
              </div>
            )}

            <div className={styles.modalAcaoItemFooter}>
              <button
                type="button"
                className={styles.btnCancelarModal}
                onClick={fecharModalExcluirItem}
                disabled={modalExcluirItem.excluindo}
              >
                Cancelar
              </button>
              <button
                type="button"
                className={styles.btnConfirmarExcluirModal}
                onClick={handleConfirmarExcluirItem}
                disabled={modalExcluirItem.excluindo}
              >
                {modalExcluirItem.excluindo ? (
                  <>
                    <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
                    <span>Excluindo...</span>
                  </>
                ) : (
                  <>
                    <Trash2 size={16} />
                    <span>Confirmar Exclusão</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default Concorrencia;
