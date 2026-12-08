import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft, ArrowUpRight, Save, Printer, Search, Plus, Trash2, ShoppingCart,
  MapPin, Tag, Calendar, AlertTriangle, CheckCircle2, Clock, Box, Info, DollarSign, RotateCcw,
  Droplet, Ruler, Scale, RefreshCw, Lock, Unlock, Layers
} from 'lucide-react';
import styles from './NovaRequisicao.module.css';
import {
  obterBadgeInfo,
  obterRotuloUnidade,
  permiteDecimais,
  formatarQuantidade,
  formatarQuantidadeComUnidade
} from '../../../../utils/classificadorUnidades';
import { imprimirCupomTermicoAlmoxarifado } from '../../../../utils/impressaoCupomTermico';
import { resolverCodigoLocalEstoque } from '../../../../utils/omieLocaisEstoque';

// Helpers para extração robusta de metadados do cadastro de produtos
const extrairSetor = (prod) => {
  if (!prod) return '-';
  const c = prod.caracteristicas || [];
  const s = c.find(x => (x.cNomeCaract || x.nome || x.cNomeCaracteristica)?.toUpperCase() === 'SETOR');
  if (s) return s.cConteudo || s.conteudo || '-';
  return prod.setor || '-';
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

const extrairValidadeData = (prod) => {
  if (!prod) return null;
  if (prod.lotes && prod.lotes.length > 0) {
    const lotesAtivos = prod.lotes.filter(l => (Number(l.quantidade) || 0) > 0);
    const lotesParaOrdenar = lotesAtivos.length > 0 ? lotesAtivos : prod.lotes;
    const loteMaisAntigo = [...lotesParaOrdenar].sort((a, b) => new Date(a.validade) - new Date(b.validade))[0];
    return loteMaisAntigo?.validade || null;
  }
  return prod.data_validade || prod.validade || null;
};

const renderValidadeBadge = (dataString) => {
  if (!dataString) return <span style={{ color: 'var(--cor-texto-secundario)', fontSize: '0.8rem' }}>-</span>;

  const dataVal = new Date(dataString);
  const utcDate = new Date(dataVal.getTime() + dataVal.getTimezoneOffset() * 60000);
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);

  const limiteProximo = new Date();
  limiteProximo.setDate(limiteProximo.getDate() + 30);

  let corBase = '#10b981';
  let bgBase = 'rgba(16, 185, 129, 0.1)';
  let borderBase = 'rgba(16, 185, 129, 0.25)';
  let Icone = CheckCircle2;

  if (utcDate < hoje) {
    corBase = '#ef4444';
    bgBase = 'rgba(239, 68, 68, 0.1)';
    borderBase = 'rgba(239, 68, 68, 0.25)';
    Icone = AlertTriangle;
  } else if (utcDate <= limiteProximo) {
    corBase = '#f59e0b';
    bgBase = 'rgba(245, 158, 11, 0.1)';
    borderBase = 'rgba(245, 158, 11, 0.25)';
    Icone = Clock;
  }

  return (
    <span style={{
      fontSize: '0.75rem', fontWeight: '600',
      color: corBase, backgroundColor: bgBase,
      padding: '2px 7px', borderRadius: '5px',
      display: 'inline-flex', alignItems: 'center', gap: '4px',
      whiteSpace: 'nowrap', border: `1px solid ${borderBase}`
    }}>
      <Icone size={12} />
      <span>{utcDate.toLocaleDateString('pt-BR')}</span>
    </span>
  );
};

const renderBadgeUnidade = (unidade, compact = false) => {
  const b = obterBadgeInfo(unidade);
  let IconeComp = Box;
  if (b.tipo === 'LIQUIDO') IconeComp = Droplet;
  else if (b.tipo === 'METRO') IconeComp = Ruler;
  else if (b.tipo === 'PESO') IconeComp = Scale;

  return (
    <span style={{
      fontSize: compact ? '0.65rem' : '0.72rem',
      fontWeight: 'bold',
      color: b.cor,
      backgroundColor: b.bg,
      border: `1px solid ${b.border}`,
      padding: compact ? '2px 6px' : '3px 8px',
      borderRadius: '5px',
      display: 'inline-flex',
      alignItems: 'center',
      gap: '4px',
      width: 'fit-content'
    }}>
      <IconeComp size={compact ? 11 : 13} />
      <span>{b.label}</span>
    </span>
  );
};

const NovaRequisicao = ({ produtos, itensIniciais = [], tipoInicial = 'saida', onVoltar }) => {
  const usuarioLogado = React.useMemo(() => {
    try {
      const u = localStorage.getItem('almoxarifado_user');
      return u ? JSON.parse(u) : {};
    } catch (e) {
      return {};
    }
  }, []);

  const isAdmin = React.useMemo(() => {
    const role = (usuarioLogado?.role || '').toLowerCase();
    return role === 'admin' || role === 'diretor';
  }, [usuarioLogado]);

  const [termoBusca, setTermoBusca] = useState('');
  const [produtoSelecionado, setProdutoSelecionado] = useState(null);
  const [quantidadeItem, setQuantidadeItem] = useState(1);
  const [itensCarrinho, setItensCarrinho] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [vendedores, setVendedores] = useState([]);
  const [departamentos, setDepartamentos] = useState([]);
  const [projetos, setProjetos] = useState([]);
  const [locaisEstoque, setLocaisEstoque] = useState([]);

  const buscaInputRef = useRef(null);
  const qtdInputRef = useRef(null);
  const listaResultadosRef = useRef(null);
  const [indiceSelecionado, setIndiceSelecionado] = useState(0);

  // Estados do Modal de Cadastro Rápido
  const [modalCadastro, setModalCadastro] = useState({ aberto: false, tipo: null, titulo: '', campoTarget: '' });
  const [novoValorModal, setNovoValorModal] = useState('');

  useEffect(() => {
    const fetchClientes = async () => {
      try {
        const res = await fetch('/api/fornecedores');
        if (res.ok) {
          const data = await res.json();
          setClientes(data);
        }
      } catch (err) {
        console.error('Erro ao buscar clientes:', err);
      }
    };
    fetchClientes();

    const fetchVendedores = async () => {
      try {
        const res = await fetch('/api/vendedores');
        if (res.ok) {
          const listaVends = await res.json();
          setVendedores(listaVends);

          const nomeLogin = (usuarioLogado.nome || '').trim().toUpperCase();
          if (nomeLogin) {
            // 1. Prioridade 1: Match 100% exato pelo nome completo
            let match = listaVends.find(v => {
              const vNome = (v.nome || '').trim().toUpperCase();
              const vFant = (v.nome_fantasia || '').trim().toUpperCase();
              return vNome === nomeLogin || vFant === nomeLogin;
            });

            // 2. Prioridade 2: Fallback por prefixo seguro (mínimo 4 caracteres)
            if (!match && nomeLogin.length >= 4) {
              const candidatos = listaVends.filter(v => {
                const vNome = (v.nome || '').trim().toUpperCase();
                return vNome.length >= 4 && (vNome.startsWith(nomeLogin) || nomeLogin.startsWith(vNome));
              });
              if (candidatos.length > 0) {
                candidatos.sort((a, b) => (b.nome || '').length - (a.nome || '').length);
                match = candidatos[0];
              }
            }

            if (match) {
              setFormulario(prev => ({
                ...prev,
                vendedor: prev.vendedor || match.nome,
                codigoVendedorOmie: match.codigoVendedorOmie || match.codigo || null
              }));
            }
          }
        }
      } catch (err) {
        console.error('Erro ao buscar vendedores:', err);
      }
    };
    fetchVendedores();

    const fetchDepartamentos = async () => {
      try {
        const res = await fetch('/api/departamentos');
        if (res.ok) {
          const deps = await res.json();
          setDepartamentos(deps);
          if (deps.length > 0) {
            setFormulario(prev => {
              if (prev.codigoDepartamentoOmie || !prev.centroCusto) return prev;
              const match = deps.find(d => (d.descricao || '').toUpperCase() === (prev.centroCusto || '').toUpperCase());
              if (match) {
                return {
                  ...prev,
                  centroCusto: match.descricao,
                  codigoDepartamentoOmie: match.codigo
                };
              }
              return prev;
            });
          }
        }
      } catch (err) { console.error('Erro ao buscar departamentos:', err); }
    };
    fetchDepartamentos();

    const fetchProjetos = async () => {
      try {
        const [resProj, resOs] = await Promise.all([
          fetch('/api/projetos'),
          fetch('/api/os')
        ]);

        let listaCombinada = [];

        if (resProj.ok) {
          const projs = await resProj.json();
          listaCombinada = projs.map(p => ({
            codigo: p.codigo,
            nome: p.nome,
            codigoOmie: p.codigo
          }));
        }

        if (resOs.ok) {
          const ordens = await resOs.json();
          ordens.forEach(os => {
            const veiculosStr = os.veiculos?.map(v => v.placa).filter(Boolean).join(', ');
            const infoVeiculos = veiculosStr ? ` (${veiculosStr})` : '';
            const labelOs = `${os.codigo}${infoVeiculos}`;

            // Tenta casar a OS com algum projeto já existente na Omie
            const osLimpa = String(os.codigo).replace(/\D/g, '');
            const matchOmie = listaCombinada.find(p => {
              const pLimpo = String(p.nome).replace(/\D/g, '');
              return (pLimpo && pLimpo === osLimpa) || p.nome === os.codigo;
            });

            listaCombinada.unshift({
              codigo: os.codigo,
              nome: labelOs,
              codigoOmie: matchOmie ? matchOmie.codigoOmie : null,
              osCodigo: os.codigo
            });
          });
        }

        setProjetos(listaCombinada);
      } catch (err) { console.error('Erro ao buscar projetos e O.S.:', err); }
    };
    fetchProjetos();

    const fetchLocaisEstoque = async () => {
      try {
        const res = await fetch('/api/locais-estoque');
        if (res.ok) setLocaisEstoque(await res.json());
      } catch (err) { console.error('Erro ao buscar locais de estoque:', err); }
    };
    fetchLocaisEstoque();

    if (itensIniciais && itensIniciais.length > 0) {
      const itensFormatados = itensIniciais.map(p => ({
        codigo: p.codigo,
        descricao: p.descricao,
        valor_unitario: p.valor_unitario,
        quantidade: Math.max(1, (p.estoque_minimo || 0) - (p.quantidade_estoque || 0)),
        unidade: p.unidade || 'UN',
        setor: extrairSetor(p),
        endereco: extrairEndereco(p),
        marca: extrairMarca(p),
        validade: extrairValidadeData(p)
      }));
      setItensCarrinho(itensFormatados);
    }
  }, [itensIniciais, usuarioLogado.nome]);

  const [formulario, setFormulario] = useState({
    dataLancamento: new Date().toISOString().split('T')[0],
    localEstoque: '01 - Almoxarifado',
    centroCusto: '',
    codigoDepartamentoOmie: null,
    contatoCliente: '',
    codigoClienteOmie: null,
    vendedor: usuarioLogado.nome || '',
    entregador: usuarioLogado.nome || '',
    codigoVendedorOmie: null,
    numeroOS: '',
    codigoProjetoOmie: null,
    observacao: '',
    concluirAutomaticamenteOmie: false
  });

  const [loading, setLoading] = useState(false);
  const [mensagem, setMensagem] = useState(null);
  const [reciboImpressao, setReciboImpressao] = useState(null);
  const [clienteTocado, setClienteTocado] = useState(false);
  const [sincronizandoClientes, setSincronizandoClientes] = useState(false);
  const [sincronizandoDepartamentos, setSincronizandoDepartamentos] = useState(false);

  // Validação estrita do Cliente/Destinatário contra o banco de dados de clientes/fornecedores
  const clienteValido = React.useMemo(() => {
    const val = (formulario.contatoCliente || '').trim().toUpperCase();
    if (!val || !Array.isArray(clientes) || clientes.length === 0) return null;
    return clientes.find(c => {
      const rz = (c.razao_social || '').trim().toUpperCase();
      const nf = (c.nome_fantasia || '').trim().toUpperCase();
      const cod = String(c.codigo_cliente_omie || c.codigo || '').trim();
      return rz === val || nf === val || cod === val;
    }) || null;
  }, [formulario.contatoCliente, clientes]);

  const temErroCliente = React.useMemo(() => {
    if (tipoInicial === 'reposicao') return false;
    if (clienteTocado || (formulario.contatoCliente && formulario.contatoCliente.trim().length > 0)) {
      return !clienteValido;
    }
    return false;
  }, [tipoInicial, clienteTocado, formulario.contatoCliente, clienteValido]);

  // Filtro dinâmico leve para datalist (mostra até 50 itens sem sobrecarregar a memória do navegador)
  const clientesSugeridos = React.useMemo(() => {
    const termo = (formulario.contatoCliente || '').trim().toUpperCase();
    if (!Array.isArray(clientes)) return [];
    if (!termo) {
      return clientes.slice(0, 50);
    }
    return clientes.filter(c => {
      const rz = (c.razao_social || '').toUpperCase();
      const nf = (c.nome_fantasia || '').toUpperCase();
      return rz.includes(termo) || nf.includes(termo);
    }).slice(0, 50);
  }, [clientes, formulario.contatoCliente]);

  const handleSincronizarClientesOmie = async () => {
    try {
      setSincronizandoClientes(true);
      const res = await fetch('/api/fornecedores/sincronizar', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.sucesso) {
        const respForn = await fetch('/api/fornecedores');
        const listForn = await respForn.json();
        setClientes(listForn || []);
        alert(`Sincronização concluída!\n${data.total || 0} clientes e parceiros atualizados da Omie.`);
      } else {
        alert(data.mensagem || 'Falha ao sincronizar com a Omie.');
      }
    } catch (err) {
      console.error(err);
      alert('Erro ao sincronizar com a Omie.');
    } finally {
      setSincronizandoClientes(false);
    }
  };

  const handleSincronizarDepartamentosOmie = async () => {
    try {
      setSincronizandoDepartamentos(true);
      const res = await fetch('/api/departamentos/sincronizar', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.sucesso) {
        const respDeps = await fetch('/api/departamentos');
        const listDeps = await respDeps.json();
        setDepartamentos(listDeps || []);
        alert(`Sincronização concluída!\n${data.total || 0} departamentos e centros de custo atualizados da Omie.`);
      } else {
        alert(data.message || data.mensagem || 'Falha ao sincronizar departamentos com a Omie.');
      }
    } catch (err) {
      console.error(err);
      alert('Erro ao sincronizar departamentos com a Omie.');
    } finally {
      setSincronizandoDepartamentos(false);
    }
  };

  // Filtragem rápida de produtos (busca por nome, código, EAN, setor ou endereço)
  const produtosFiltrados = termoBusca.length >= 2
    ? produtos.filter(p => {
      const termo = termoBusca.toLowerCase();
      const nome = (p.descricao || '').toLowerCase();
      const codigo = String(p.codigo || '').toLowerCase();
      const ean = (p.ean || '').toLowerCase();
      const setor = (extrairSetor(p) || '').toLowerCase();
      const endereco = (extrairEndereco(p) || '').toLowerCase();
      const bateLote = p.lotes?.some(l => (l.ean || '').toLowerCase().includes(termo));
      return nome.includes(termo) || codigo.includes(termo) || ean.includes(termo) || setor.includes(termo) || endereco.includes(termo) || bateLote;
    }).slice(0, 15)
    : [];

  // Sempre que o termo de busca mudar, redefine a seleção do teclado para o topo
  useEffect(() => {
    setIndiceSelecionado(0);
  }, [termoBusca]);

  const handleSelecionarProduto = (prod) => {
    if (!prod) return;
    if (prod.lotes && prod.lotes.length > 0) {
      const loteMaisAntigo = [...prod.lotes].sort((a, b) => new Date(a.validade) - new Date(b.validade))[0];
      const dataVal = new Date(loteMaisAntigo.validade);
      const utcDate = new Date(dataVal.getTime() + dataVal.getTimezoneOffset() * 60000);
      alert(`ALERTA FEFO: Este produto possui múltiplos lotes. Para evitar perdas, pegue OBRIGATORIAMENTE os itens do LOTE:\n\nLOTE: ${loteMaisAntigo.numero}\nVENCE EM: ${utcDate.toLocaleDateString('pt-BR')}`);
    }
    setProdutoSelecionado(prod);
    setTermoBusca('');
    setIndiceSelecionado(0);
    setQuantidadeItem(1);
    setTimeout(() => {
      if (qtdInputRef.current) {
        qtdInputRef.current.focus();
        qtdInputRef.current.select();
      }
    }, 60);
  };

  const handleKeyDownBusca = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (produtosFiltrados.length === 0) return;
      setIndiceSelecionado(prev => {
        const next = prev < produtosFiltrados.length - 1 ? prev + 1 : prev;
        listaResultadosRef.current?.children[next]?.scrollIntoView({ block: 'nearest' });
        return next;
      });
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (produtosFiltrados.length === 0) return;
      setIndiceSelecionado(prev => {
        const next = prev > 0 ? prev - 1 : 0;
        listaResultadosRef.current?.children[next]?.scrollIntoView({ block: 'nearest' });
        return next;
      });
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      const termo = termoBusca.trim().toLowerCase();
      if (!termo && produtosFiltrados.length === 0) return;

      // 1. Busca exata por código, EAN ou Lote (bipagem por scanner)
      const exato = produtos.find(p =>
        String(p.codigo || '').toLowerCase() === termo ||
        (p.ean || '').toLowerCase() === termo ||
        p.lotes?.some(l => (l.ean || '').toLowerCase() === termo)
      );

      if (exato) {
        handleSelecionarProduto(exato);
        return;
      }

      // 2. Seleção do item ativo no autocomplete pelo teclado ou primeiro resultado
      if (produtosFiltrados.length > 0) {
        const escolhido = produtosFiltrados[indiceSelecionado] || produtosFiltrados[0];
        handleSelecionarProduto(escolhido);
      }
      return;
    }

    if (e.key === 'Escape') {
      setTermoBusca('');
      setIndiceSelecionado(0);
    }
  };

  const handleChangeForm = (e) => {
    const { name, value, type, checked } = e.target;
    if (type === 'checkbox') {
      setFormulario(prev => ({ ...prev, [name]: checked }));
      return;
    }
    if (name === 'centroCusto') {
      const valUpper = String(value || '').trim().toUpperCase();
      const matchDep = departamentos.find(d =>
        String(d.codigo) === valUpper ||
        (d.descricao || '').trim().toUpperCase() === valUpper ||
        (d.estrutura && (d.estrutura || '').trim().toUpperCase() === valUpper) ||
        `${(d.descricao || '').trim()} ${(d.estrutura ? `(${d.estrutura})` : '')}`.trim().toUpperCase() === valUpper
      );
      if (matchDep) {
        setFormulario(prev => ({
          ...prev,
          centroCusto: matchDep.descricao,
          codigoDepartamentoOmie: matchDep.codigo
        }));
      } else {
        setFormulario(prev => ({
          ...prev,
          centroCusto: value,
          codigoDepartamentoOmie: null
        }));
      }
    } else if (name === 'localEstoque' || name === 'dataLancamento') {
      setFormulario(prev => ({ ...prev, [name]: value }));
    } else if (name === 'contatoCliente') {
      const valUpper = value.toUpperCase();
      const match = clientes.find(c =>
        (c.razao_social && c.razao_social.trim().toUpperCase() === valUpper.trim()) ||
        (c.nome_fantasia && c.nome_fantasia.trim().toUpperCase() === valUpper.trim()) ||
        String(c.codigo_cliente_omie || c.codigo) === valUpper.trim()
      );
      setFormulario(prev => ({
        ...prev,
        contatoCliente: valUpper,
        codigoClienteOmie: match ? (match.codigo_cliente_omie || match.codigo) : null
      }));
    } else if (name === 'vendedor') {
      const valUpper = value.toUpperCase().trim();
      // 1. Prioridade 1: Match 100% exato
      let match = vendedores.find(v =>
        (v.nome && v.nome.trim().toUpperCase() === valUpper) ||
        (v.nome_fantasia && v.nome_fantasia.trim().toUpperCase() === valUpper) ||
        String(v.codigo) === valUpper ||
        String(v.codigoVendedorOmie) === valUpper
      );

      // 2. Prioridade 2: Fallback por prefixo seguro (mínimo 4 caracteres)
      if (!match && valUpper.length >= 4) {
        const candidatos = vendedores.filter(v => {
          const vNome = (v.nome || '').trim().toUpperCase();
          return vNome.length >= 4 && (vNome.startsWith(valUpper) || valUpper.startsWith(vNome));
        });
        if (candidatos.length > 0) {
          candidatos.sort((a, b) => (b.nome || '').length - (a.nome || '').length);
          match = candidatos[0];
        }
      }

      setFormulario(prev => ({
        ...prev,
        vendedor: value.toUpperCase(),
        entregador: value.toUpperCase(),
        codigoVendedorOmie: match ? (match.codigoVendedorOmie || match.codigo || null) : prev.codigoVendedorOmie
      }));
    } else if (name === 'numeroOS') {
      const valUpper = value.toUpperCase().trim();
      const valLimpo = valUpper.replace(/\D/g, '');

      // 1. Tenta Match Exato primeiro (Evita que "CONSUMO" case com fragmentos como "con")
      let match = projetos.find(p => {
        const pNomeUpper = (p.nome || '').toUpperCase().trim();
        const pCodStr = String(p.codigo || '').trim();
        const pOsCodigo = (p.osCodigo || '').toUpperCase().trim();
        return (
          pNomeUpper === valUpper ||
          pCodStr === valUpper ||
          (pOsCodigo && pOsCodigo === valUpper) ||
          (valLimpo && valLimpo.length >= 3 && pNomeUpper.replace(/\D/g, '') === valLimpo)
        );
      });

      // 2. Se não achou exato e tem pelo menos 4 caracteres, tenta prefixo onde o projeto começa com o digitado
      if (!match && valUpper.length >= 4) {
        match = projetos.find(p => {
          const pNomeUpper = (p.nome || '').toUpperCase().trim();
          return pNomeUpper.startsWith(valUpper);
        });
      }

      setFormulario(prev => ({
        ...prev,
        numeroOS: value.toUpperCase(),
        nomeProjeto: match?.nome || value.toUpperCase(),
        codigoProjetoOmie: match?.codigoOmie || (match && typeof match.codigo === 'number' ? match.codigo : null) || null
      }));
    } else {
      setFormulario(prev => ({ ...prev, [name]: value.toUpperCase() }));
    }
  };

  const handleAbrirModalCadastro = (tipo, titulo, campoTarget) => {
    setModalCadastro({ aberto: true, tipo, titulo, campoTarget });
    setNovoValorModal('');
  };

  const handleSalvarModalCadastro = async () => {
    const valor = novoValorModal.trim();
    if (!valor) {
      setModalCadastro({ aberto: false, tipo: null, titulo: '', campoTarget: '' });
      return;
    }

    if (modalCadastro.tipo === 'departamento') {
      try {
        const resp = await fetch('/api/departamentos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ descricao: valor })
        });
        if (resp.ok) {
          const dados = await resp.json();
          const novoDep = dados.departamento;
          setDepartamentos(prev => [...prev, novoDep]);
          setFormulario(prev => ({
            ...prev,
            centroCusto: novoDep.descricao,
            codigoDepartamentoOmie: novoDep.codigo
          }));
        }
      } catch (err) {
        console.error('Erro ao cadastrar departamento:', err);
      }
    } else {
      setFormulario(prev => ({ ...prev, [modalCadastro.campoTarget]: valor }));
    }
    setModalCadastro({ aberto: false, tipo: null, titulo: '', campoTarget: '' });
  };

  const handleAdicionarLista = () => {
    const qtdNum = parseFloat(String(quantidadeItem).replace(',', '.'));
    if (!produtoSelecionado || isNaN(qtdNum) || qtdNum <= 0) return;

    const setor = extrairSetor(produtoSelecionado);
    const endereco = extrairEndereco(produtoSelecionado);
    const marca = extrairMarca(produtoSelecionado);
    const validadeData = extrairValidadeData(produtoSelecionado);
    const unidade = produtoSelecionado.unidade || 'UN';

    // Captura o valor unitário da Omie (com suporte a valor_unitario ou preco_unitario)
    const valorUnit = Number(produtoSelecionado.valor_unitario || produtoSelecionado.preco_unitario || produtoSelecionado.nValUnit || 0);

    // Local de estoque padrão para este item ao entrar na lista (pode ser alterado individualmente na tabela)
    const localFinal = formulario.localEstoque || '01 - Almoxarifado';
    const matchLoc = locaisEstoque.find(l => {
      const descFormatada = l.codigo && !l.descricao.startsWith(l.codigo)
        ? `${l.codigo} - ${l.descricao}`
        : l.descricao;
      return (
        descFormatada === localFinal ||
        l.descricao === localFinal ||
        l.codigo === localFinal ||
        String(l.codigo_local_estoque) === localFinal
      );
    });

    let codOmie = null;
    if (matchLoc) {
      let dj = {};
      try { dj = typeof matchLoc.dados_json === 'string' ? JSON.parse(matchLoc.dados_json || '{}') : (matchLoc.dados_json || {}); } catch (e) { }
      codOmie = Number(matchLoc.codigo_local_estoque || dj.codigo_local_estoque || dj.nCodLocal || 0);
    }
    if (!codOmie || codOmie < 1000) {
      codOmie = resolverCodigoLocalEstoque(localFinal, 687827873);
    }

    // Verifica se já existe o item, se sim, soma a qtd
    const itemExistente = itensCarrinho.find(i => i.codigo === produtoSelecionado.codigo);

    if (itemExistente) {
      setItensCarrinho(itensCarrinho.map(i =>
        i.codigo === produtoSelecionado.codigo
          ? {
            ...i,
            quantidade: Number(i.quantidade) + qtdNum,
            valor_unitario: i.valor_unitario || valorUnit,
            localEstoque: localFinal,
            codigoLocalEstoqueOmie: codOmie && codOmie > 1000 ? codOmie : i.codigoLocalEstoqueOmie
          }
          : i
      ));
    } else {
      setItensCarrinho([...itensCarrinho, {
        codigo: produtoSelecionado.codigo,
        descricao: produtoSelecionado.descricao,
        valor_unitario: valorUnit,
        quantidade: qtdNum,
        unidade,
        setor,
        endereco,
        marca,
        validade: validadeData,
        localEstoque: localFinal,
        codigoLocalEstoqueOmie: codOmie && codOmie > 1000 ? codOmie : undefined
      }]);
    }

    // Limpa a seleção para bipar ou buscar o próximo item imediatamente pelo teclado
    setProdutoSelecionado(null);
    setTermoBusca('');
    setIndiceSelecionado(0);
    setQuantidadeItem(1);
    setTimeout(() => {
      if (buscaInputRef.current) {
        buscaInputRef.current.focus();
      }
    }, 50);
  };

  const handleAlterarLocalItem = (codigo, novoLocal) => {
    const matchLoc = locaisEstoque.find(l => {
      const descFormatada = l.codigo && !l.descricao.startsWith(l.codigo)
        ? `${l.codigo} - ${l.descricao}`
        : l.descricao;
      return (
        descFormatada === novoLocal ||
        l.descricao === novoLocal ||
        l.codigo === novoLocal ||
        String(l.codigo_local_estoque) === novoLocal
      );
    });

    let codOmie = null;
    if (matchLoc) {
      let dj = {};
      try { dj = typeof matchLoc.dados_json === 'string' ? JSON.parse(matchLoc.dados_json || '{}') : (matchLoc.dados_json || {}); } catch (e) { }
      codOmie = Number(matchLoc.codigo_local_estoque || dj.codigo_local_estoque || dj.nCodLocal || 0);
    }
    if (!codOmie || codOmie < 1000) {
      codOmie = resolverCodigoLocalEstoque(novoLocal, 687827873);
    }

    setItensCarrinho(prev => prev.map(item => {
      if (item.codigo === codigo) {
        return {
          ...item,
          localEstoque: novoLocal,
          codigoLocalEstoqueOmie: codOmie && codOmie > 1000 ? codOmie : undefined
        };
      }
      return item;
    }));
  };

  const handleRemoverItem = (codigo) => {
    setItensCarrinho(itensCarrinho.filter(i => i.codigo !== codigo));
  };

  const handleConcluir = async () => {
    if (itensCarrinho.length === 0) {
      alert('Adicione pelo menos um produto à lista antes de concluir.');
      return;
    }

    if (tipoInicial !== 'reposicao') {
      if (!clienteValido) {
        setClienteTocado(true);
        const inputCliente = document.getElementById('input-cliente');
        if (inputCliente) {
          inputCliente.focus();
          inputCliente.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        return;
      }
    }

    setLoading(true);
    setMensagem(null);

    const vendedorFinal = (!isAdmin
      ? (usuarioLogado.nome || formulario.vendedor || 'ALMOXARIFADO')
      : (formulario.vendedor || usuarioLogado.nome || 'ALMOXARIFADO')).trim().toUpperCase();

    const payload = {
      cfop: '5.949',
      icms: '40',
      origem: tipoInicial === 'reposicao' ? 'almoxarifado' : 'balcao_almoxarifado',
      status: tipoInicial === 'reposicao' ? 'pendente' : 'finalizado',
      tipo: tipoInicial,
      ...formulario,
      vendedor: vendedorFinal,
      entregador: vendedorFinal,
      itens: itensCarrinho.map(item => ({
        ...item,
        localEstoque: item.localEstoque || formulario.localEstoque || '01 - Almoxarifado',
        codigoLocalEstoqueOmie: item.codigoLocalEstoqueOmie && Number(item.codigoLocalEstoqueOmie) > 1000
          ? Number(item.codigoLocalEstoqueOmie)
          : resolverCodigoLocalEstoque(item.localEstoque, 687827873),
        status: tipoInicial === 'reposicao' ? 'aguardando_cotacao' : 'entregue',
        quantidade_entregue: Number(item.quantidade),
        devolvido: 0
      }))
    };

    try {
      const response = await fetch('/api/requisicoes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!response.ok) throw new Error('Falha ao salvar no servidor local.');

      const data = await response.json();
      setMensagem({ tipo: 'sucesso', texto: data.message });

      const req = data.requisicao;
      imprimirCupomTermicoAlmoxarifado(req, { duasVias: true });

      setItensCarrinho([]);
      setFormulario(prev => ({
        ...prev,
        dataLancamento: new Date().toISOString().split('T')[0],
        contatoCliente: '',
        centroCusto: '',
        codigoDepartamentoOmie: null,
        numeroOS: '',
        nomeProjeto: '',
        codigoClienteOmie: null,
        codigoProjetoOmie: null,
        observacao: ''
      }));

      setTimeout(() => {
        if (onVoltar) onVoltar();
      }, 1500);

    } catch (error) {
      setMensagem({ tipo: 'erro', texto: error.message });
    } finally {
      setLoading(false);
    }
  };

  // Atalho global Ctrl + Enter para concluir requisição instantaneamente
  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (itensCarrinho.length > 0 && !loading) {
          handleConcluir();
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [itensCarrinho, loading, formulario, tipoInicial]);

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          {onVoltar && (
            <button type="button" onClick={onVoltar} className={styles.btnVoltar} title="Voltar para a fila de pedidos">
              <ArrowLeft size={18} />
              <span>Voltar</span>
            </button>
          )}
          <div style={{ color: 'var(--cor-destaque)', background: 'rgba(249, 115, 22, 0.1)', padding: '8px', borderRadius: '12px', display: 'flex' }}>
            {tipoInicial === 'reposicao' ? <ShoppingCart size={24} /> : <ArrowUpRight size={24} />}
          </div>
          <h2 style={{ margin: 0, display: 'flex', alignItems: 'center' }}>
            {tipoInicial === 'reposicao' ? 'Nova Solicitação de Compras' : 'Nova Saída de Produtos'}
          </h2>
        </div>
      </div>

      {mensagem && (
        <div className={`${styles.alerta} ${styles[mensagem.tipo]}`}>
          {mensagem.texto}
        </div>
      )}

      <div className={styles.formGrid}>

        {/* Bloco Geral (Cabeçalho da Requisição) */}
        <div className={styles.cardSection}>
          <h3>1. Dados Gerais da {tipoInicial === 'reposicao' ? 'Solicitação' : 'Saída'}</h3>
          <div className={styles.formRowTop}>
            <div className={styles.formGroup}>
              <label>Data</label>
              <input
                type="date"
                name="dataLancamento"
                value={formulario.dataLancamento}
                onChange={handleChangeForm}
              />
            </div>
            <div className={styles.formGroup}>
              <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Centro de Custo / Depto</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={handleSincronizarDepartamentosOmie}
                    disabled={sincronizandoDepartamentos}
                    className={styles.btnSincronizarPequeno}
                    title="Puxar novos departamentos cadastrados na Omie"
                  >
                    <RefreshCw size={11} className={sincronizandoDepartamentos ? styles.spin : ''} />
                    {sincronizandoDepartamentos ? 'Buscando...' : 'Atualizar Omie'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAbrirModalCadastro('departamento', 'Cadastrar Novo Departamento (Omie)', 'centroCusto')}
                    title="Novo Departamento"
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--cor-destaque)', padding: 0 }}
                  >
                    <Plus size={13} />
                  </button>
                </div>
              </label>
              <input
                id="input-departamento"
                type="text"
                name="centroCusto"
                list="lista-departamentos"
                placeholder="Digite ou selecione o departamento..."
                value={formulario.centroCusto}
                onChange={handleChangeForm}
              />
              <datalist id="lista-departamentos">
                {departamentos.map(dep => (
                  <option
                    key={`dep-${dep.codigo || dep.descricao}`}
                    value={dep.descricao}
                  >
                    {dep.estrutura ? `${dep.descricao} (${dep.estrutura})` : dep.descricao}
                  </option>
                ))}
              </datalist>
            </div>
          </div>
          {tipoInicial !== 'reposicao' && (
            <div className={styles.formRow}>
              <div className={styles.formGroup}>
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>
                    Cliente/Destinatário <span style={{ color: 'var(--cor-erro)' }}>*</span>
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={handleSincronizarClientesOmie}
                      disabled={sincronizandoClientes}
                      className={styles.btnSincronizarPequeno}
                      title="Puxar novos clientes cadastrados na Omie"
                    >
                      <RefreshCw size={11} className={sincronizandoClientes ? styles.spin : ''} />
                      {sincronizandoClientes ? 'Buscando...' : 'Atualizar Omie'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAbrirModalCadastro('cliente', 'Cadastrar Novo Cliente', 'contatoCliente')}
                      title="Novo Cliente"
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--cor-destaque)', padding: 0 }}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                </label>
                <input
                  id="input-cliente"
                  type="text"
                  name="contatoCliente"
                  list="lista-clientes"
                  placeholder="Selecione um cliente/destinatário cadastrado..."
                  value={formulario.contatoCliente}
                  onChange={handleChangeForm}
                  onBlur={() => setClienteTocado(true)}
                  className={temErroCliente ? styles.inputErro : (clienteValido ? styles.inputSucesso : '')}
                  autoComplete="off"
                />
                <datalist id="lista-clientes">
                  {clientesSugeridos.map(c => (
                    <option
                      key={c.codigo_cliente_omie || c.codigo}
                      value={c.razao_social}
                    >
                      {c.nome_fantasia && c.nome_fantasia !== c.razao_social ? `${c.nome_fantasia} (${c.razao_social})` : c.razao_social}
                    </option>
                  ))}
                </datalist>

                {/* Alerta em vermelho exclusivo deste input quando o nome não estiver no banco */}
                {temErroCliente && (
                  <div className={styles.mensagemErroInput}>
                    <AlertTriangle size={13} style={{ flexShrink: 0 }} />
                    <span>
                      {!formulario.contatoCliente.trim()
                        ? 'O campo Cliente/Destinatário é obrigatório. Selecione um cliente da lista.'
                        : 'Nome não encontrado no banco de dados. Use o botão "Atualizar Omie" se foi cadastrado recentemente.'}
                    </span>
                  </div>
                )}

                {/* Confirmação visual em verde quando o cliente for reconhecido */}
                {!temErroCliente && clienteValido && (
                  <div className={styles.mensagemSucessoInput}>
                    <CheckCircle2 size={12} style={{ flexShrink: 0 }} />
                    <span>Cliente confirmado ({clienteValido.nome_fantasia || clienteValido.razao_social})</span>
                  </div>
                )}
              </div>

              <div className={styles.formGroup}>
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Vendedor / Estoquista</span>
                  {!isAdmin ? (
                    <span style={{ fontSize: '0.72rem', color: 'var(--cor-texto-secundario)', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                      <Lock size={11} /> Bloqueado (Login atual)
                    </span>
                  ) : (
                    <span style={{ fontSize: '0.72rem', color: 'var(--cor-destaque)', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                      <Unlock size={11} /> Admin (Editável)
                    </span>
                  )}
                </label>
                <input
                  id="input-vendedor"
                  type="text"
                  name="vendedor"
                  list={isAdmin ? "lista-vendedores" : undefined}
                  placeholder="Vendedor / Estoquista..."
                  value={formulario.vendedor}
                  onChange={handleChangeForm}
                  disabled={!isAdmin}
                  readOnly={!isAdmin}
                  className={!isAdmin ? styles.inputBloqueado : ''}
                  title={!isAdmin ? 'Campo bloqueado para o login atual. Apenas administradores podem alterar o vendedor/estoquista.' : 'Selecione ou altere o vendedor'}
                />
                {isAdmin && (
                  <datalist id="lista-vendedores">
                    {vendedores.filter(v => v.inativo !== 'S').map(v => (
                      <option key={v.codigo} value={v.nome}>
                        {v.nome_fantasia && v.nome_fantasia !== v.nome ? `${v.nome_fantasia} (${v.nome})` : v.nome}
                      </option>
                    ))}
                  </datalist>
                )}
              </div>

              <div className={styles.formGroup}>
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  Nº O.S / Projeto
                  <button type="button" onClick={() => handleAbrirModalCadastro('projeto', 'Cadastrar Novo Projeto', 'numeroOS')} title="Novo Projeto" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--cor-destaque)', padding: 0 }}>
                    <Plus size={13} />
                  </button>
                </label>
                <input
                  id="input-projeto"
                  type="text"
                  name="numeroOS"
                  list="lista-projetos"
                  placeholder="Selecione ou digite um novo..."
                  value={formulario.numeroOS}
                  onChange={handleChangeForm}
                />
                <datalist id="lista-projetos">
                  {projetos.map(p => (
                    <option key={p.codigo} value={p.nome} />
                  ))}
                </datalist>
              </div>
              <div className={styles.formGroup} style={{ gridColumn: '1 / -1' }}>
                <label>Observação (Enviada para a Remessa Omie)</label>
                <input
                  type="text"
                  name="observacao"
                  placeholder="Ex: Motivo da saída, detalhes da aplicação ou observações fiscais..."
                  value={formulario.observacao}
                  onChange={handleChangeForm}
                />
              </div>
            </div>
          )}

          {tipoInicial !== 'reposicao' && (
            <div className={styles.boxIntegracaoOmie}>
              <label className={styles.checkboxWrapper}>
                <input
                  type="checkbox"
                  name="concluirAutomaticamenteOmie"
                  checked={formulario.concluirAutomaticamenteOmie}
                  onChange={handleChangeForm}
                />
                <span className={styles.checkboxLabel}>
                  Concluir automaticamente na Omie (Faturar / Baixar direto)
                </span>
                {!formulario.concluirAutomaticamenteOmie && (
                  <span className={styles.badgePendenteAviso}>
                    Recomendado: Ficará Pendente na Omie
                  </span>
                )}
              </label>

              <div className={styles.alertaRateioOmie}>
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '2px', color: '#f59e0b' }} />
                <div>
                  <strong>Aviso de Rateio de Departamentos:</strong> A API de Remessas da Omie não permite sincronizar a tabela de distribuição de rateio por departamentos via integração.
                  <br />
                  <span>
                    <em>Ao deixar <strong>desmarcado</strong> (recomendado), a remessa é enviada como <strong>Pendente</strong> na Omie. Você poderá abrir a remessa no ERP, vincular o departamento na aba "Departamentos" e concluir por lá com segurança.</em>
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bloco de Adição de Produtos */}
        <div className={styles.cardSection}>
          <div className={styles.sectionHeaderAdicionar}>
            <h3>2. Adicionar Produtos</h3>
            <div className={styles.atalhosTecladoDica}>
              <span className={styles.atalhoPill}><kbd>↑</kbd><kbd>↓</kbd> Navegar</span>
              <span className={styles.atalhoPill}><kbd>Enter ↵</kbd> Qtd</span>
              <span className={styles.atalhoPill}><kbd>Enter ↵</kbd> Adicionar</span>
              <span className={styles.atalhoPill}><kbd>Esc</kbd> Trocar</span>
              <span className={styles.atalhoPill}><kbd>Ctrl+Enter</kbd> Concluir</span>
            </div>
          </div>

          <div className={styles.buscaContainer}>
            <div className={styles.buscaWrapper}>
              {!produtoSelecionado ? (
                <div className={styles.buscaProduto}>
                  <div className={styles.inputIcon}>
                    <Search size={14} />
                    <input
                      ref={buscaInputRef}
                      type="text"
                      placeholder="Bipe o código de barras ou digite o nome..."
                      value={termoBusca}
                      onChange={(e) => setTermoBusca(e.target.value)}
                      onKeyDown={handleKeyDownBusca}
                      autoFocus
                    />
                  </div>
                  {produtosFiltrados.length > 0 && (
                    <ul ref={listaResultadosRef} className={styles.listaResultados}>
                      {produtosFiltrados.map((p, idx) => {
                        const isAtivo = idx === indiceSelecionado;
                        const end = extrairEndereco(p);
                        const mrc = extrairMarca(p);
                        const valData = extrairValidadeData(p);

                        return (
                          <li
                            key={p.codigo_produto || p.codigo}
                            className={`${styles.itemResultado} ${isAtivo ? styles.itemResultadoAtivo : ''}`}
                            onClick={() => handleSelecionarProduto(p)}
                            onMouseEnter={() => setIndiceSelecionado(idx)}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <strong style={{ color: 'var(--cor-destaque)' }}>{p.codigo}</strong>
                                <span style={{ color: 'var(--cor-texto-secundario)' }}>—</span>
                                <strong style={{ color: 'var(--cor-texto-principal)' }}>{p.descricao}</strong>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                {isAtivo && <span className={styles.badgePressioneEnter}>Enter ↵</span>}
                                {renderBadgeUnidade(p.unidade, true)}
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: '14px', fontSize: '0.78rem', color: 'var(--cor-texto-secundario)', marginTop: '2px', flexWrap: 'wrap', alignItems: 'center' }}>
                              {extrairSetor(p) !== '-' && (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                  <Layers size={11} color="var(--cor-destaque)" /> <strong>Setor:</strong> <span style={{ color: 'var(--cor-destaque)', fontWeight: '600' }}>{extrairSetor(p)}</span>
                                </span>
                              )}
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <MapPin size={11} color="#3b82f6" /> <strong>Endereço:</strong> <span style={{ color: '#60a5fa' }}>{end}</span>
                              </span>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <Tag size={11} color="#a855f7" /> <strong>Marca:</strong> <span style={{ color: '#c084fc' }}>{mrc}</span>
                              </span>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <Calendar size={11} color="#10b981" /> <strong>Validade:</strong> {valData ? new Date(valData).toLocaleDateString('pt-BR') : '-'}
                              </span>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <Box size={11} color="var(--cor-destaque)" /> <strong>Estoque:</strong> <strong style={{ color: p.quantidade_estoque <= 0 ? 'var(--cor-erro)' : 'var(--cor-sucesso)' }}>{formatarQuantidadeComUnidade(p.quantidade_estoque, p.unidade)}</strong>
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ) : (
                <div className={styles.produtoSelecionado}>
                  <div className={styles.prodInfo}>
                    <div className={styles.prodHeader}>
                      <span className={styles.prodCode}>{produtoSelecionado.codigo}</span>
                      <span className={styles.prodName}>{produtoSelecionado.descricao}</span>
                      {renderBadgeUnidade(produtoSelecionado.unidade)}
                    </div>

                    <div className={styles.prodMetadados}>
                      {extrairSetor(produtoSelecionado) !== '-' && (
                        <span className={styles.metaChip} style={{ border: '1px solid rgba(255, 107, 0, 0.3)', background: 'rgba(255, 107, 0, 0.1)', color: 'var(--cor-destaque)' }} title="Setor do Produto (Omie)">
                          <Layers size={11} />
                          <span>Setor:</span>
                          <strong>{extrairSetor(produtoSelecionado)}</strong>
                        </span>
                      )}

                      <span className={`${styles.metaChip} ${styles.metaChipEndereco}`} title="Localização física no almoxarifado">
                        <MapPin size={11} />
                        <span>Endereço:</span>
                        <strong>{extrairEndereco(produtoSelecionado)}</strong>
                      </span>

                      <span className={`${styles.metaChip} ${styles.metaChipMarca}`} title="Marca / Fabricante">
                        <Tag size={11} />
                        <span>Marca:</span>
                        <strong>{extrairMarca(produtoSelecionado)}</strong>
                      </span>

                      <span className={styles.metaChip} title="Data de Validade / Lote">
                        <Calendar size={11} />
                        <span>Validade:</span>
                        {renderValidadeBadge(extrairValidadeData(produtoSelecionado))}
                      </span>

                      <span className={styles.metaChip} title="Saldo disponível no estoque">
                        <Box size={11} />
                        <span>Estoque:</span>
                        <strong style={{ color: (produtoSelecionado.quantidade_estoque ?? 0) <= 0 ? 'var(--cor-erro)' : 'var(--cor-sucesso)' }}>
                          {formatarQuantidadeComUnidade(produtoSelecionado.quantidade_estoque ?? 0, produtoSelecionado.unidade)}
                        </strong>
                      </span>

                      <span className={`${styles.metaChip} ${styles.metaChipPreco}`} title="Valor Unitário cadastrado na Omie">
                        <DollarSign size={11} />
                        <span>Unitário Omie:</span>
                        <strong>
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                            Number(produtoSelecionado.valor_unitario || produtoSelecionado.preco_unitario || produtoSelecionado.nValUnit || 0)
                          )}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    className={styles.btnLimparProd}
                    onClick={() => { setProdutoSelecionado(null); setTimeout(() => buscaInputRef.current?.focus(), 50); }}
                    title="Trocar produto selecionado (Esc)"
                  >
                    <RotateCcw size={12} /> Trocar (Esc)
                  </button>
                </div>
              )}
            </div>

            <div className={styles.qtdWrapper}>
              <label>
                Qtd ({produtoSelecionado ? obterRotuloUnidade(produtoSelecionado.unidade) : 'un'})
              </label>
              <input
                ref={qtdInputRef}
                type="number"
                min={permiteDecimais(produtoSelecionado?.unidade) ? "0.01" : "1"}
                step={permiteDecimais(produtoSelecionado?.unidade) ? "0.01" : "1"}
                value={quantidadeItem}
                onChange={(e) => setQuantidadeItem(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAdicionarLista();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setProdutoSelecionado(null);
                    setTimeout(() => {
                      if (buscaInputRef.current) buscaInputRef.current.focus();
                    }, 50);
                  }
                }}
                disabled={!produtoSelecionado}
              />
            </div>

            <button
              className={styles.btnAdicionarLista}
              onClick={handleAdicionarLista}
              disabled={!produtoSelecionado || Number(quantidadeItem) <= 0}
            >
              <Plus size={14} /> Adicionar
            </button>
          </div>

          {/* Carrinho de Produtos */}
          {itensCarrinho.length > 0 && (
            <div className={styles.carrinhoContainer}>
              <div className={styles.carrinhoHeader}>
                <h4>
                  Itens na Lista <span className={styles.badgeQtdItens}>{itensCarrinho.length}</span>
                </h4>
                <div className={styles.carrinhoTotalBox}>
                  <span className={styles.carrinhoTotalLabel}>Total da Saída:</span>
                  <span className={styles.carrinhoTotalValor}>
                    {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                      itensCarrinho.reduce((acc, item) => acc + (Number(item.quantidade) * Number(item.valor_unitario || 0)), 0)
                    )}
                  </span>
                </div>
              </div>

              <div className={styles.tabelaWrapper}>
                <table className={styles.tabelaCarrinho}>
                  <thead>
                    <tr>
                      <th>Código</th>
                      <th>Descrição</th>
                      <th>Local de Saída</th>
                      <th>Endereço</th>
                      <th>Marca</th>
                      <th>Validade</th>
                      <th style={{ textAlign: 'center' }}>Qtd</th>
                      <th style={{ textAlign: 'right' }}>Valor Unit.</th>
                      <th style={{ textAlign: 'right' }}>Subtotal</th>
                      <th style={{ textAlign: 'center' }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {itensCarrinho.map((item) => (
                      <tr key={item.codigo}>
                        <td>
                          <div className={styles.colCodigo}>
                            <strong>{item.codigo}</strong>
                            {renderBadgeUnidade(item.unidade, true)}
                          </div>
                        </td>
                        <td className={styles.colDescricao}>{item.descricao}</td>
                        <td className={styles.colLocalEstoque}>
                          <select
                            value={item.localEstoque || formulario.localEstoque || '01 - Almoxarifado'}
                            onChange={(e) => handleAlterarLocalItem(item.codigo, e.target.value)}
                            className={styles.selectLocalItem}
                            title="Selecione de onde este item vai sair"
                          >
                            {locaisEstoque.length > 0 ? (
                              locaisEstoque.map(loc => {
                                const descFormatada = loc.codigo && !loc.descricao.startsWith(loc.codigo)
                                  ? `${loc.codigo} - ${loc.descricao}`
                                  : loc.descricao;
                                return (
                                  <option key={loc.codigo || loc.descricao} value={descFormatada}>
                                    {descFormatada}
                                  </option>
                                );
                              })
                            ) : (
                              <>
                                <option value="01 - Almoxarifado">01 - Almoxarifado</option>
                                <option value="PADRAO - Local de Estoque Padrão">PADRAO - Local de Estoque Padrão</option>
                              </>
                            )}
                          </select>
                        </td>
                        <td className={styles.colEndereco}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <MapPin size={12} color="#3b82f6" /> {item.endereco || '-'}
                          </span>
                        </td>
                        <td className={styles.colMarca}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <Tag size={12} color="#a855f7" /> {item.marca || '-'}
                          </span>
                        </td>
                        <td className={styles.colValidade}>
                          {renderValidadeBadge(item.validade)}
                        </td>
                        <td className={styles.tdQtd} style={{ textAlign: 'center' }}>
                          <span className={styles.tagQtd}>
                            {formatarQuantidadeComUnidade(item.quantidade, item.unidade)}
                          </span>
                        </td>
                        <td className={styles.tdPreco} style={{ textAlign: 'right' }}>
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(item.valor_unitario || 0))}
                        </td>
                        <td className={styles.tdSubtotal} style={{ textAlign: 'right' }}>
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(item.quantidade) * Number(item.valor_unitario || 0))}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <button className={styles.btnRemover} onClick={() => handleRemoverItem(item.codigo)} title="Remover item da lista">
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className={styles.footer}>
        <div className={styles.cardAutomacao}>
          <p>
            <strong>Automação Omie:</strong> CFOP 5.949 | ICMS 40 (Isenta) | Remessa:{' '}
            <span style={{ color: formulario.concluirAutomaticamenteOmie ? 'var(--cor-sucesso)' : '#f59e0b', fontWeight: 'bold' }}>
              {formulario.concluirAutomaticamenteOmie ? 'Conclusão Automática' : 'Pendente (Aguardando Rateio no ERP)'}
            </span>
          </p>
        </div>
        <button
          className={styles.btnConcluir}
          onClick={handleConcluir}
          disabled={loading || itensCarrinho.length === 0}
        >
          {loading ? 'Processando...' : (
            <>
              <Printer size={20} />
              <span>{tipoInicial === 'reposicao' ? 'Enviar para Compras e Imprimir Comprovante' : 'Concluir Entrega e Imprimir'}</span>
              <kbd className={styles.atalhoKbdBtn}>Ctrl+Enter</kbd>
            </>
          )}
        </button>
      </div>

      {/* Modal de Cadastro Rápido */}
      {modalCadastro.aberto && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent}>
            <h3>{modalCadastro.titulo}</h3>
            <input
              autoFocus
              type="text"
              placeholder="Digite o nome..."
              value={novoValorModal}
              onChange={(e) => setNovoValorModal(e.target.value.toUpperCase())}
              onKeyDown={(e) => e.key === 'Enter' && handleSalvarModalCadastro()}
            />
            <div className={styles.modalActions}>
              <button className={styles.btnCancelar} onClick={() => setModalCadastro({ aberto: false, tipo: null, titulo: '', campoTarget: '' })}>Cancelar</button>
              <button className={styles.btnSalvarModal} onClick={handleSalvarModalCadastro}>Salvar</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default NovaRequisicao;
