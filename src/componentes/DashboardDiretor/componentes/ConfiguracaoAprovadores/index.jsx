import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Users,
  UserPlus,
  ShieldCheck,
  DollarSign,
  TrendingUp,
  Percent,
  CheckCircle2,
  XCircle,
  Pencil,
  Trash2,
  KeyRound,
  Eye,
  EyeOff,
  PenTool,
  Lock,
  X,
  FileCheck,
  Building,
  AlertCircle,
  Search,
  Filter,
  RotateCcw,
  User
} from 'lucide-react';
import styles from './ConfiguracaoAprovadores.module.css';
import ModalLinkSenha from '../../../ModalLinkSenha';

const formatarMoeda = (valor) => {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valor || 0);
};

const ConfiguracaoAprovadores = ({ usuarioLogado: propUsuario, onAtualizarGeral, onAtualizar }) => {
  const notificarAtualizacaoPai = onAtualizarGeral || onAtualizar;
  const [aprovadores, setAprovadores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalAberto, setModalAberto] = useState(false);
  const [editandoAprovador, setEditandoAprovador] = useState(null);
  const [modalLinkAberto, setModalLinkAberto] = useState(false);
  const [dadosUsuarioLink, setDadosUsuarioLink] = useState(null);
  const [linkGerado, setLinkGerado] = useState('');
  const [gerandoLink, setGerandoLink] = useState(false);
  
  // Filtros de visualização e cálculo dinâmico para a Diretoria
  const [filtroFuncionario, setFiltroFuncionario] = useState('todos');
  const [filtroStatus, setFiltroStatus] = useState('todos'); // 'todos' | 'ativos' | 'inativos'

  // Base de colaboradores / funcionários da Omie (fornecedores_omie)
  const [fornecedoresOmie, setFornecedoresOmie] = useState([]);
  const [buscaFuncionario, setBuscaFuncionario] = useState('');
  const [dropdownAberto, setDropdownAberto] = useState(false);
  const [funcionarioSelecionado, setFuncionarioSelecionado] = useState(null);

  // Identidade do usuário ativo com fallback resiliente
  const userAtual = useMemo(() => {
    if (propUsuario && (propUsuario.username || propUsuario.nome || propUsuario.role)) {
      return propUsuario;
    }
    try {
      return JSON.parse(localStorage.getItem('almoxarifado_user') || '{}');
    } catch (_) {
      return {};
    }
  }, [propUsuario]);

  const getAuthHeaders = () => {
    const token = localStorage.getItem('almoxarifado_token');
    return {
      'Content-Type': 'application/json',
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
      'x-usuario-logado': userAtual?.username || userAtual?.usuario || '',
      'x-usuario-username': userAtual?.username || userAtual?.usuario || '',
      'x-usuario-nome': userAtual?.nome || userAtual?.name || '',
      'x-usuario-role': userAtual?.role || userAtual?.cargo || ''
    };
  };

  // Form states
  const [nome, setNome] = useState('');
  const [username, setUsername] = useState('');
  const [senhaAprovacao, setSenhaAprovacao] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [valorMinimo, setValorMinimo] = useState('5000');
  const [valorMaximo, setValorMaximo] = useState('');
  const [limiteMensal, setLimiteMensal] = useState('50000');
  const [ativo, setAtivo] = useState(true);
  const [assinaturaBase64, setAssinaturaBase64] = useState(null);

  // Canvas ref
  const canvasRef = useRef(null);
  const isDrawingRef = useRef(false);

  const fetchAprovadores = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/diretoria/aprovadores', {
        headers: getAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        setAprovadores(Array.isArray(data.aprovadores) ? data.aprovadores : []);
      }
    } catch (e) {
      console.error('Erro ao buscar aprovadores:', e);
    } finally {
      setLoading(false);
    }
  };

  const fetchFornecedoresOmie = async () => {
    try {
      const token = localStorage.getItem('almoxarifado_token');
      const res = await fetch('/api/fornecedores', {
        headers: { ...(token ? { 'Authorization': `Bearer ${token}` } : {}) }
      });
      if (res.ok) {
        const data = await res.json();
        setFornecedoresOmie(Array.isArray(data) ? data : []);
      }
    } catch (e) {
      console.error('Erro ao buscar colaboradores/fornecedores Omie:', e);
    }
  };

  useEffect(() => {
    fetchAprovadores();
    fetchFornecedoresOmie();
  }, []);

  const sugerirLogin = (nomeCompleto) => {
    if (!nomeCompleto) return '';
    const limpo = nomeCompleto
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
    const partes = limpo.split(/\s+/).filter(Boolean);
    if (partes.length === 0) return '';
    if (partes.length === 1) return partes[0].replace(/[^a-z0-9]/g, '');
    return `${partes[0]}.${partes[partes.length - 1]}`.replace(/[^a-z0-9.]/g, '');
  };

  // Filtragem rápida de colaboradores / parceiros Omie
  const funcionariosFiltrados = useMemo(() => {
    const termo = buscaFuncionario.trim().toLowerCase();
    if (!termo || termo.length < 1) return [];

    return fornecedoresOmie
      .filter(f => {
        const razao = (f.razao_social || '').toLowerCase();
        const fantasia = (f.nome_fantasia || '').toLowerCase();
        const doc = (f.cnpj_cpf || '').replace(/\D/g, '');
        const cod = String(f.codigo || f.codigo_cliente_omie || '');
        const termoSemMascara = termo.replace(/\D/g, '');

        return (
          razao.includes(termo) ||
          fantasia.includes(termo) ||
          cod.includes(termo) ||
          (termoSemMascara && doc.includes(termoSemMascara))
        );
      })
      .slice(0, 15);
  }, [fornecedoresOmie, buscaFuncionario]);

  const abrirModalNovo = () => {
    setEditandoAprovador(null);
    setFuncionarioSelecionado(null);
    setBuscaFuncionario('');
    setDropdownAberto(false);
    setNome('');
    setUsername('');
    setSenhaAprovacao('');
    setValorMinimo('5000');
    setValorMaximo('');
    setLimiteMensal('50000');
    setAtivo(true);
    setAssinaturaBase64(null);
    setModalAberto(true);
    setTimeout(inicializarCanvas, 100);
  };

  const abrirModalEditar = (ap) => {
    setEditandoAprovador(ap);
    setFuncionarioSelecionado(null);
    setBuscaFuncionario(ap.nome || '');
    setDropdownAberto(false);
    setNome(ap.nome || '');
    setUsername(ap.username || '');
    setSenhaAprovacao(''); // Deixar em branco para não alterar
    setValorMinimo(ap.valor_minimo !== undefined ? String(ap.valor_minimo) : '5000');
    setValorMaximo(ap.valor_maximo ? String(ap.valor_maximo) : '');
    setLimiteMensal(ap.limite_mensal !== undefined ? String(ap.limite_mensal) : '50000');
    setAtivo(ap.ativo !== false);
    setAssinaturaBase64(ap.assinatura || null);
    setModalAberto(true);
    setTimeout(() => {
      inicializarCanvas(ap.assinatura);
    }, 100);
  };

  const inicializarCanvas = (imagemExistente = null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';

    if (imagemExistente) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      };
      img.src = imagemExistente;
    }
  };

  const startDrawing = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    const x = (e.clientX || e.touches?.[0]?.clientX) - rect.left;
    const y = (e.clientY || e.touches?.[0]?.clientY) - rect.top;

    isDrawingRef.current = true;
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const draw = (e) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    const x = (e.clientX || e.touches?.[0]?.clientX) - rect.left;
    const y = (e.clientY || e.touches?.[0]?.clientY) - rect.top;

    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    const canvas = canvasRef.current;
    if (canvas) {
      setAssinaturaBase64(canvas.toDataURL('image/png'));
    }
  };

  const limparCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setAssinaturaBase64(null);
  };

  const handleSelecionarFuncionario = (func) => {
    setFuncionarioSelecionado(func);
    const nomeOficial = (func.razao_social || func.nome_fantasia || '').trim();
    setNome(nomeOficial);
    if (!editandoAprovador) {
      setUsername(sugerirLogin(nomeOficial));
    }
    setBuscaFuncionario(nomeOficial);
    setDropdownAberto(false);
  };

  const handleLimparFuncionario = () => {
    setFuncionarioSelecionado(null);
    setBuscaFuncionario('');
    setNome('');
    setUsername('');
    setDropdownAberto(false);
  };

  const handleGerarLinkSenha = async (aprovador) => {
    try {
      setGerandoLink(true);
      const token = localStorage.getItem('almoxarifado_token');
      const res = await fetch('/api/auth/gerar-link-redefinicao', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ userId: aprovador.id, username: aprovador.username })
      });
      const data = await res.json();
      if (res.ok && data.sucesso) {
        setDadosUsuarioLink({ nome: aprovador.nome, username: aprovador.username });
        setLinkGerado(data.link);
        setModalLinkAberto(true);
      } else {
        alert(data.message || 'Erro ao gerar link de senha.');
      }
    } catch (err) {
      console.error('Erro:', err);
      alert('Erro de conexão ao gerar link de senha.');
    } finally {
      setGerandoLink(false);
    }
  };

  const handleSalvarAprovador = async (e) => {
    e.preventDefault();
    if (!nome.trim()) return alert('Informe o nome completo do aprovador.');
    if (!username.trim()) return alert('Informe o usuário/login de acesso do sistema.');
    if (!editandoAprovador && !senhaAprovacao.trim()) {
      return alert('Defina uma senha de aprovação para este aprovador.');
    }

    try {
      const codOmie = funcionarioSelecionado?.codigo_cliente_omie || funcionarioSelecionado?.codigo || editandoAprovador?.codigo_omie || undefined;

      const payload = {
        id: editandoAprovador?.id || undefined,
        nome: nome.trim(),
        username: username.trim().toLowerCase(),
        codigoOmie: codOmie,
        senhaAprovacao: senhaAprovacao.trim() || undefined,
        valorMinimo: Number(valorMinimo) || 5000,
        valorMaximo: valorMaximo ? Number(valorMaximo) : null,
        limiteMensal: Number(limiteMensal) || 50000,
        ativo,
        assinatura: assinaturaBase64
      };

      const res = await fetch('/api/diretoria/aprovadores', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (res.ok) {
        alert(data.mensagem || 'Aprovador salvo com sucesso!');
        setModalAberto(false);
        fetchAprovadores();
        if (notificarAtualizacaoPai) notificarAtualizacaoPai();
      } else {
        alert('Erro ao salvar aprovador: ' + (data.erro || 'Falha no servidor.'));
      }
    } catch (err) {
      console.error('Erro:', err);
      alert('Erro de conexão ao salvar aprovador.');
    }
  };

  const handleAlternarStatus = async (ap) => {
    const novoStatus = !ap.ativo;
    try {
      const res = await fetch('/api/diretoria/aprovadores', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          id: ap.id,
          nome: ap.nome,
          username: ap.username,
          codigoOmie: ap.codigo_omie,
          valorMinimo: ap.valor_minimo,
          valorMaximo: ap.valor_maximo,
          limiteMensal: ap.limite_mensal,
          ativo: novoStatus,
          assinatura: ap.assinatura
        })
      });

      if (res.ok) {
        fetchAprovadores();
        if (notificarAtualizacaoPai) notificarAtualizacaoPai();
      } else {
        const d = await res.json();
        alert('Erro ao atualizar status: ' + (d.erro || 'Falha no servidor.'));
      }
    } catch (_) {
      alert('Erro de conexão ao atualizar status.');
    }
  };

  const handleExcluir = async (ap) => {
    const confirmar = window.confirm(`Deseja realmente remover o aprovador ${ap.nome}?`);
    if (!confirmar) return;

    try {
      const res = await fetch(`/api/diretoria/aprovadores/${ap.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });

      if (res.ok) {
        alert('Aprovador removido com sucesso!');
        fetchAprovadores();
        if (notificarAtualizacaoPai) notificarAtualizacaoPai();
      } else {
        const d = await res.json();
        alert('Erro ao remover aprovador: ' + (d.erro || 'Falha no servidor.'));
      }
    } catch (_) {
      alert('Erro de conexão ao excluir aprovador.');
    }
  };

  // Filtragem dos aprovadores e cálculo dinâmico para a Diretoria (total geral ou individual)
  const aprovadoresFiltrados = useMemo(() => {
    return aprovadores.filter(ap => {
      // Filtro por funcionário específico selecionado
      if (filtroFuncionario !== 'todos' && String(ap.id) !== String(filtroFuncionario) && ap.username !== filtroFuncionario) {
        return false;
      }

      // Filtro por status
      if (filtroStatus === 'ativos' && !ap.ativo) return false;
      if (filtroStatus === 'inativos' && ap.ativo) return false;

      return true;
    });
  }, [aprovadores, filtroFuncionario, filtroStatus]);

  // Se houver um aprovador individual selecionado no dropdown
  const aprovadorSelecionadoUnico = useMemo(() => {
    if (filtroFuncionario !== 'todos') {
      return aprovadores.find(ap => String(ap.id) === String(filtroFuncionario) || ap.username === filtroFuncionario) || null;
    }
    return null;
  }, [aprovadores, filtroFuncionario]);

  // Totais consolidados gerais
  const totalCadastradosGeral = aprovadores.length;
  const totalAtivosGeral = aprovadores.filter(a => a.ativo).length;
  const totalInativosGeral = aprovadores.filter(a => !a.ativo).length;

  // Totais da seleção atual (dinâmicos conforme o filtro para a diretora saber o total ou individual)
  const totalAtivosExibidos = aprovadoresFiltrados.filter(a => a.ativo).length;

  const limiteTotalExibido = aprovadoresFiltrados
    .filter(a => a.ativo)
    .reduce((acc, a) => acc + Number(a.limite_mensal || 0), 0);

  const totalAprovadoMesExibido = aprovadoresFiltrados
    .filter(a => a.ativo)
    .reduce((acc, a) => acc + Number(a.metricas?.totalAprovadoMes || 0), 0);

  const saldoDisponivelExibido = Math.max(0, limiteTotalExibido - totalAprovadoMesExibido);

  const temFiltroAtivo = filtroFuncionario !== 'todos' || filtroStatus !== 'todos';

  const limparTodosFiltros = () => {
    setFiltroFuncionario('todos');
    setFiltroStatus('todos');
  };

  return (
    <div className={styles.container}>
      {/* CABEÇALHO DA ABA */}
      <div className={styles.topoAprovadores}>
        <div className={styles.topoInfo}>
          <h2 className={styles.topoTitulo}>
            <Users size={22} style={{ color: 'var(--cor-destaque)' }} />
            <span>Aprovadores</span>
          </h2>
          <p className={styles.topoSubtitulo}>
            Configure outras pessoas autorizadas a deliberar cotações e Ordens de Serviço.
            Defina o valor mínimo por requisição, limite de aprovação mensal e a senha de assinatura de cada um.
          </p>
        </div>

        <button type="button" className={styles.btnNovoAprovador} onClick={abrirModalNovo}>
          <UserPlus size={18} />
          <span>Novo Aprovador</span>
        </button>
      </div>

      {/* CARDS DE KPI EXECUTIVOS COM CÁLCULO TOTAL OU POR FUNCIONÁRIO */}
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiLabel}>
              {aprovadorSelecionadoUnico ? 'Status do Aprovador' : 'Aprovadores Ativos'}
            </span>
            <div className={styles.kpiIconWrapper}>
              <Users size={16} />
            </div>
          </div>
          <div className={styles.kpiValor}>
            {aprovadorSelecionadoUnico ? (
              <span style={{ color: aprovadorSelecionadoUnico.ativo ? 'var(--cor-sucesso)' : 'var(--cor-erro)', fontSize: '1.25rem' }}>
                {aprovadorSelecionadoUnico.ativo ? 'Ativo' : 'Inativo'}
              </span>
            ) : (
              totalAtivosExibidos
            )}
          </div>
          <span className={styles.kpiFootnote}>
            {aprovadorSelecionadoUnico 
              ? `@${aprovadorSelecionadoUnico.username} • Mínimo: ${formatarMoeda(aprovadorSelecionadoUnico.valor_minimo)}` 
              : temFiltroAtivo 
                ? `Exibindo ${aprovadoresFiltrados.length} de ${totalCadastradosGeral}` 
                : `Total cadastrado: ${totalCadastradosGeral}`}
          </span>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiLabel}>
              {aprovadorSelecionadoUnico ? 'Teto Mensal Individual' : 'Teto de Aprovações no Mês'}
            </span>
            <div className={styles.kpiIconWrapper}>
              <DollarSign size={16} />
            </div>
          </div>
          <div className={styles.kpiValor}>{formatarMoeda(limiteTotalExibido)}</div>
          <span className={styles.kpiFootnote}>
            {aprovadorSelecionadoUnico ? 'Budget individual mensal' : 'Budget total sob aprovação'}
          </span>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiLabel}>
              {aprovadorSelecionadoUnico ? 'Aprovado no Mês' : 'Total Aprovado no Mês'}
            </span>
            <div className={styles.kpiIconWrapper}>
              <TrendingUp size={16} />
            </div>
          </div>
          <div className={styles.kpiValor} style={{ color: 'var(--cor-destaque)' }}>
            {formatarMoeda(totalAprovadoMesExibido)}
          </div>
          <span className={styles.kpiFootnote}>
            {aprovadorSelecionadoUnico 
              ? `${aprovadorSelecionadoUnico.metricas?.percentualUtilizado || 0}% do limite consumido` 
              : 'Total deliberado este mês'}
          </span>
        </div>

        <div className={styles.kpiCard}>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiLabel}>Saldo Disponível</span>
            <div className={styles.kpiIconWrapper}>
              <Percent size={16} />
            </div>
          </div>
          <div className={styles.kpiValor} style={{ color: 'var(--cor-sucesso)' }}>
            {formatarMoeda(saldoDisponivelExibido)}
          </div>
          <span className={styles.kpiFootnote}>
            {aprovadorSelecionadoUnico ? 'Crédito restante no mês' : 'Disponível para novas aprovações'}
          </span>
        </div>
      </div>

      {/* BARRA DE FILTROS DOS APROVADORES */}
      <div className={styles.filtrosBar}>
        <div className={styles.filtrosControlesEsquerda}>
          {/* Seletor por Funcionário Específico */}
          <div className={styles.filtroSelectWrapper} title="Selecione um funcionário específico para ver seu limite e consumo individual">
            <User size={15} style={{ color: 'var(--cor-destaque)' }} />
            <select
              className={styles.filtroSelect}
              value={filtroFuncionario}
              onChange={(e) => setFiltroFuncionario(e.target.value)}
            >
              <option value="todos">Todos os Funcionários (Visão Geral Consolidada)</option>
              {aprovadores.map((ap) => (
                <option key={ap.id || ap.username} value={ap.id}>
                  {ap.nome}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className={styles.filtrosControlesDireita}>
          {/* Pills de Status */}
          <div className={styles.statusPillsNav}>
            <button
              type="button"
              className={`${styles.statusPillBtn} ${filtroStatus === 'todos' ? styles.statusPillBtnAtivo : ''}`}
              onClick={() => setFiltroStatus('todos')}
            >
              Todos
              <span className={styles.pillBadge}>{totalCadastradosGeral}</span>
            </button>
            <button
              type="button"
              className={`${styles.statusPillBtn} ${filtroStatus === 'ativos' ? styles.statusPillBtnAtivo : ''}`}
              onClick={() => setFiltroStatus('ativos')}
            >
              Ativos
              <span className={styles.pillBadge}>{totalAtivosGeral}</span>
            </button>
            <button
              type="button"
              className={`${styles.statusPillBtn} ${filtroStatus === 'inativos' ? styles.statusPillBtnAtivo : ''}`}
              onClick={() => setFiltroStatus('inativos')}
            >
              Inativos
              <span className={styles.pillBadge}>{totalInativosGeral}</span>
            </button>
          </div>

          {/* Botão Limpar Filtros */}
          {temFiltroAtivo && (
            <button
              type="button"
              className={styles.btnResetFiltros}
              onClick={limparTodosFiltros}
              title="Restaurar visão geral de todos os funcionários"
            >
              <RotateCcw size={13} />
              <span>Limpar Filtros</span>
            </button>
          )}
        </div>
      </div>

      {/* GRID DE APROVADORES */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: '40px', color: 'var(--cor-texto-secundario)' }}>
          Carregando aprovadores...
        </div>
      ) : aprovadores.length === 0 ? (
        <div className={styles.emptyState}>
          <ShieldCheck size={48} style={{ color: 'var(--cor-texto-secundario)', opacity: 0.6 }} />
          <h3 className={styles.emptyStateTitulo}>Nenhum aprovador configurado</h3>
          <p className={styles.emptyStateTexto}>
            Atualmente apenas o Diretor Geral delibera requisições. Clique no botão acima para adicionar gestores e cadastrar alçadas com limites mensais.
          </p>
          <button type="button" className={styles.btnNovoAprovador} onClick={abrirModalNovo}>
            <UserPlus size={16} />
            <span>Cadastrar Primeiro Aprovador</span>
          </button>
        </div>
      ) : aprovadoresFiltrados.length === 0 ? (
        <div className={styles.emptyState}>
          <Filter size={36} style={{ color: 'var(--cor-destaque)', opacity: 0.8 }} />
          <h3 className={styles.emptyStateTitulo}>Nenhum aprovador encontrado</h3>
          <p className={styles.emptyStateTexto}>
            Não encontramos nenhum funcionário que corresponda aos filtros de busca atuais.
          </p>
          <button type="button" className={styles.btnResetFiltros} onClick={limparTodosFiltros}>
            <RotateCcw size={14} />
            <span>Limpar Filtros</span>
          </button>
        </div>
      ) : (
        <div className={styles.listaGrid}>
          {aprovadoresFiltrados.map((ap) => {
            const perc = ap.metricas?.percentualUtilizado || 0;
            const classeBarra = perc > 90
              ? styles.barraPreenchimentoVermelha
              : perc > 70
                ? styles.barraPreenchimentoLaranja
                : styles.barraPreenchimentoVerde;

            const iniciais = (ap.nome || 'AD')
              .split(' ')
              .filter(Boolean)
              .slice(0, 2)
              .map(n => n[0].toUpperCase())
              .join('');

            return (
              <div
                key={ap.id}
                className={`${styles.cardAprovador} ${!ap.ativo ? styles.cardAprovadorInativo : ''}`}
              >
                {/* TOPO DO CARD */}
                <div className={styles.cardTopo}>
                  <div className={styles.avatarArea}>
                    <div className={styles.avatarCircle}>{iniciais}</div>
                    <div className={styles.aprovadorDados}>
                      <span className={styles.aprovadorNome}>{ap.nome}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span className={styles.aprovadorUsername}>@{ap.username}</span>
                        {ap.codigo_omie && (
                          <span style={{ fontSize: '0.72rem', color: 'var(--cor-texto-secundario)', background: 'var(--cor-fundo-sutil)', padding: '1px 5px', borderRadius: '4px' }}>
                            Omie #{ap.codigo_omie}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {ap.ativo ? (
                    <span className={styles.statusBadgeAtivo}>
                      <CheckCircle2 size={12} />
                      Ativo
                    </span>
                  ) : (
                    <span className={styles.statusBadgeInativo}>
                      <XCircle size={12} />
                      Inativo
                    </span>
                  )}
                </div>

                {/* REGRAS DE ALÇADA */}
                <div className={styles.regrasAlcadaBox}>
                  <div className={styles.regraItem}>
                    <span className={styles.regraChave}>
                      <DollarSign size={13} style={{ color: 'var(--cor-destaque)' }} />
                      Alçada Mínima:
                    </span>
                    <span className={styles.regraValor}>
                      A partir de {formatarMoeda(ap.valor_minimo)}
                    </span>
                  </div>

                  {ap.valor_maximo && (
                    <div className={styles.regraItem}>
                      <span className={styles.regraChave}>
                        <DollarSign size={13} style={{ color: '#3b82f6' }} />
                        Teto Individual:
                      </span>
                      <span className={styles.regraValor}>
                        Até {formatarMoeda(ap.valor_maximo)}
                      </span>
                    </div>
                  )}

                  <div className={styles.regraItem}>
                    <span className={styles.regraChave}>
                      <KeyRound size={13} style={{ color: '#10b981' }} />
                      Senha de Assinatura:
                    </span>
                    <span className={styles.regraValor} style={{ color: 'var(--cor-sucesso)' }}>
                      Configurada
                    </span>
                  </div>
                </div>

                {/* BARRA DE CONSUMO MENSAL */}
                <div className={styles.consumoBox}>
                  <div className={styles.consumoLabelRow}>
                    <span>Consumo no Mês Atual:</span>
                    <span className={styles.consumoValores}>
                      {formatarMoeda(ap.metricas?.totalAprovadoMes || 0)} / {formatarMoeda(ap.limite_mensal)} ({perc}%)
                    </span>
                  </div>

                  <div className={styles.barraProgresso}>
                    <div className={classeBarra} style={{ width: `${perc}%` }} />
                  </div>

                  <div className={styles.saldoRestante}>
                    <span>Saldo restante este mês:</span>
                    <strong style={{ color: 'var(--cor-texto-principal)' }}>
                      {formatarMoeda(ap.metricas?.saldoDisponivel ?? ap.limite_mensal)}
                    </strong>
                  </div>
                </div>

                {/* ASSINATURA CADASTRADA */}
                <div className={styles.assinaturaBox}>
                  <span>Assinatura Digital:</span>
                  {ap.assinatura ? (
                    <img src={ap.assinatura} alt="Assinatura" className={styles.assinaturaMiniatura} />
                  ) : (
                    <span style={{ fontSize: '0.74rem', color: '#f59e0b', fontWeight: 600 }}>Pendente</span>
                  )}
                </div>

                {/* AÇÕES */}
                <div className={styles.cardAcoes}>
                  <div className={styles.cardAcoesPrimarias}>
                    <button
                      type="button"
                      className={styles.btnAcaoEditar}
                      onClick={() => abrirModalEditar(ap)}
                    >
                      <Pencil size={14} />
                      <span>Editar Alçada</span>
                    </button>

                    <button
                      type="button"
                      className={`${styles.btnAcaoEditar} ${styles.btnAcaoLinkSenha}`}
                      onClick={() => handleGerarLinkSenha(ap)}
                      title="Compartilhar link seguro para o aprovador criar sua senha"
                    >
                      <KeyRound size={14} />
                      <span>Link de Senha</span>
                    </button>
                  </div>

                  <div className={styles.cardAcoesSecundarias}>
                    <button
                      type="button"
                      className={styles.btnAcaoStatus}
                      onClick={() => handleAlternarStatus(ap)}
                      title={ap.ativo ? 'Desativar este aprovador' : 'Ativar este aprovador'}
                    >
                      {ap.ativo ? <XCircle size={15} /> : <CheckCircle2 size={15} />}
                    </button>

                    <button
                      type="button"
                      className={styles.btnAcaoExcluir}
                      onClick={() => handleExcluir(ap)}
                      title="Excluir aprovador"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL DE COMPARTILHAMENTO DE LINK DE SENHA */}
      <ModalLinkSenha
        isOpen={modalLinkAberto}
        onClose={() => setModalLinkAberto(false)}
        dadosUsuario={dadosUsuarioLink}
        linkGerado={linkGerado}
      />

      {/* MODAL DE CADASTRO / EDIÇÃO */}
      {modalAberto && (
        <div className={styles.modalOverlay} onClick={() => setModalAberto(false)}>
          <div className={styles.modalConteudo} onClick={e => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h3 className={styles.modalTitulo}>
                <ShieldCheck size={20} style={{ color: 'var(--cor-destaque)' }} />
                <span>{editandoAprovador ? `Editar Alçada: ${editandoAprovador.nome}` : 'Cadastrar Novo Aprovador'}</span>
              </h3>
              <button
                type="button"
                className={styles.btnFecharModal}
                onClick={() => setModalAberto(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSalvarAprovador}>
              <div className={styles.modalBody}>
                {/* BUSCA DE COLABORADOR / FUNCIONÁRIO NO BANCO DE DADOS (fornecedores_omie) */}
                {!editandoAprovador && (
                  <div className={styles.formGroup} style={{ position: 'relative' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <label className={styles.formLabel} style={{ marginBottom: 0 }}>
                        <Search size={14} style={{ color: 'var(--cor-destaque)' }} />
                        <span>Buscar Funcionário / Colaborador (Banco Omie):</span>
                      </label>
                      {funcionarioSelecionado && (
                        <button
                          type="button"
                          onClick={handleLimparFuncionario}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--cor-destaque)',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                            textDecoration: 'underline'
                          }}
                        >
                          Limpar Busca
                        </button>
                      )}
                    </div>

                    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <input
                        type="text"
                        className={styles.formInput}
                        style={{ width: '100%', paddingRight: '36px' }}
                        value={buscaFuncionario}
                        onChange={(e) => {
                          setBuscaFuncionario(e.target.value);
                          setDropdownAberto(true);
                        }}
                        onFocus={() => {
                          if (buscaFuncionario.trim().length >= 1) {
                            setDropdownAberto(true);
                          }
                        }}
                        placeholder="Comece a digitar o nome, CPF ou código para filtrar..."
                      />
                      <Search
                        size={16}
                        style={{
                          position: 'absolute',
                          right: '12px',
                          color: 'var(--cor-texto-secundario)',
                          pointerEvents: 'none'
                        }}
                      />
                    </div>

                    {/* DROPDOWN FLUTUANTE DE SUGESTÕES */}
                    {dropdownAberto && buscaFuncionario.trim().length >= 1 && (
                      <div className={styles.dropdownSugestoes}>
                        {funcionariosFiltrados.length > 0 ? (
                          funcionariosFiltrados.map((func) => {
                            const cod = func.codigo_cliente_omie || func.codigo;
                            const nomePrincipal = func.razao_social || func.nome_fantasia;
                            return (
                              <div
                                key={cod || nomePrincipal}
                                className={styles.dropdownItemSugestao}
                                onMouseDown={() => handleSelecionarFuncionario(func)}
                              >
                                <div className={styles.dropdownItemNome}>
                                  <strong>{nomePrincipal}</strong>
                                  {func.nome_fantasia && func.nome_fantasia !== func.razao_social && (
                                    <span className={styles.dropdownItemFantasia}>
                                      ({func.nome_fantasia})
                                    </span>
                                  )}
                                </div>
                                <div className={styles.dropdownItemMeta}>
                                  <span>CPF/CNPJ: {func.cnpj_cpf || 'Não informado'}</span>
                                  {cod && <span>Cód. Omie: #{cod}</span>}
                                </div>
                              </div>
                            );
                          })
                        ) : (
                          <div className={styles.dropdownItemVazio}>
                            Nenhum funcionário ou colaborador encontrado com "{buscaFuncionario}"
                          </div>
                        )}
                      </div>
                    )}

                    <span className={styles.formHelp}>
                      {funcionarioSelecionado ? (
                        <span style={{ color: 'var(--cor-sucesso)', fontWeight: 600 }}>
                          ✓ Colaborador Selecionado: {funcionarioSelecionado.razao_social || funcionarioSelecionado.nome_fantasia} (CPF: {funcionarioSelecionado.cnpj_cpf || 'N/A'})
                        </span>
                      ) : (
                        'Filtra em tempo real no banco fornecedores_omie. Ao selecionar, preenche nome completo e sugere login automaticamente.'
                      )}
                    </span>
                  </div>
                )}

                <div className={styles.formGridDuasColunas}>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>
                      <span>Nome Completo do Aprovador:</span>
                    </label>
                    <input
                      type="text"
                      className={styles.formInput}
                      value={nome}
                      onChange={e => setNome(e.target.value)}
                      placeholder="Ex: João Carlos Pereira"
                      required
                    />
                  </div>

                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>
                      <span>Login / Usuário de Acesso:</span>
                    </label>
                    <input
                      type="text"
                      className={styles.formInput}
                      value={username}
                      onChange={e => setUsername(e.target.value)}
                      placeholder="Ex: joao.carlos"
                      required
                      disabled={!!editandoAprovador}
                      style={editandoAprovador ? { opacity: 0.7, cursor: 'not-allowed' } : {}}
                    />
                  </div>
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>
                    <Lock size={14} style={{ color: 'var(--cor-destaque)' }} />
                    <span>
                      {editandoAprovador ? 'Redefinir Senha de Aprovação (Opcional):' : 'Criar Senha de Aprovação (PIN Seguro):'}
                    </span>
                  </label>
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <input
                      type={mostrarSenha ? 'text' : 'password'}
                      className={styles.formInput}
                      style={{ width: '100%', paddingRight: '40px' }}
                      value={senhaAprovacao}
                      onChange={e => setSenhaAprovacao(e.target.value)}
                      placeholder={editandoAprovador ? 'Deixe em branco para manter a senha atual' : 'Digite a senha secreta de aprovação'}
                      required={!editandoAprovador}
                    />
                    <button
                      type="button"
                      onClick={() => setMostrarSenha(!mostrarSenha)}
                      style={{
                        position: 'absolute',
                        right: '12px',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--cor-texto-secundario)',
                        cursor: 'pointer'
                      }}
                    >
                      {mostrarSenha ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  <span className={styles.formHelp}>
                    Esta senha será exigida sempre que este aprovador for autorizar uma cotação ou O.S.
                  </span>
                  {editandoAprovador && (
                    <button
                      type="button"
                      onClick={() => handleGerarLinkSenha(editandoAprovador)}
                      style={{
                        marginTop: '8px',
                        background: 'rgba(255, 107, 0, 0.12)',
                        border: '1px solid rgba(255, 107, 0, 0.3)',
                        color: 'var(--cor-destaque)',
                        borderRadius: '6px',
                        padding: '6px 12px',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px'
                      }}
                      title="Gera um link seguro para enviar ao aprovador pelo WhatsApp"
                    >
                      <KeyRound size={14} />
                      <span>Gerar Link de Senha para Enviar ao Aprovador</span>
                    </button>
                  )}
                </div>

                <div className={styles.formGridDuasColunas}>
                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>
                      <span>Alçada Mínima por Pedido (R$):</span>
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      className={styles.formInput}
                      value={valorMinimo}
                      onChange={e => setValorMinimo(e.target.value)}
                      placeholder="Ex: 5000"
                      required
                    />
                    <span className={styles.formHelp}>
                      Ele só verá e poderá aprovar requisições a partir deste valor.
                    </span>
                  </div>

                  <div className={styles.formGroup}>
                    <label className={styles.formLabel}>
                      <span>Alçada Máxima por Pedido (R$) (Opcional):</span>
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      className={styles.formInput}
                      value={valorMaximo}
                      onChange={e => setValorMaximo(e.target.value)}
                      placeholder="Deixe em branco para sem teto individual"
                    />
                    <span className={styles.formHelp}>
                      Valores acima deste teto ficarão exclusivos para a Diretoria Geral.
                    </span>
                  </div>
                </div>

                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>
                    <DollarSign size={14} style={{ color: 'var(--cor-sucesso)' }} />
                    <span>Limite Total de Aprovação por Mês (Budget Mensal em R$):</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    className={styles.formInput}
                    value={limiteMensal}
                    onChange={e => setLimiteMensal(e.target.value)}
                    placeholder="Ex: 50000"
                    required
                  />
                  <span className={styles.formHelp}>
                    Teto acumulado no mês. Quando atingido, o sistema bloqueia novas aprovações até o próximo mês.
                  </span>
                </div>

                {/* TRAÇADO DA ASSINATURA DIGITAL */}
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>
                    <PenTool size={14} style={{ color: 'var(--cor-destaque)' }} />
                    <span>Assinatura Digital Oficial:</span>
                  </label>
                  <div className={styles.canvasWrapper}>
                    <canvas
                      ref={canvasRef}
                      width={560}
                      height={140}
                      className={styles.canvasAssinatura}
                      onMouseDown={startDrawing}
                      onMouseMove={draw}
                      onMouseUp={stopDrawing}
                      onMouseLeave={stopDrawing}
                      onTouchStart={startDrawing}
                      onTouchMove={draw}
                      onTouchEnd={stopDrawing}
                    />
                    <div className={styles.canvasAcoes}>
                      <span style={{ fontSize: '0.72rem', color: '#64748b' }}>
                        Desenhe a assinatura com o mouse ou na tela touchscreen
                      </span>
                      <button
                        type="button"
                        className={styles.btnLimparCanvas}
                        onClick={limparCanvas}
                      >
                        Limpar Traçado
                      </button>
                    </div>
                  </div>
                  <span className={styles.formHelp}>
                    Esta assinatura será cravada de forma imutável nos documentos que este aprovador autorizar.
                  </span>
                </div>
              </div>

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  className={styles.btnCancelar}
                  onClick={() => setModalAberto(false)}
                >
                  Cancelar
                </button>
                <button type="submit" className={styles.btnSalvar}>
                  <CheckCircle2 size={16} />
                  <span>{editandoAprovador ? 'Salvar Alterações' : 'Cadastrar Aprovador'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ConfiguracaoAprovadores;
