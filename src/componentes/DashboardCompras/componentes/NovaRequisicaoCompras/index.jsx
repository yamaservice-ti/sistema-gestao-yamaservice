import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Search,
  Plus,
  Trash2,
  Building2,
  User,
  Calendar,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Package,
  Layers,
  Sparkles,
  Send,
  Clock,
  Info,
  Tag,
  FileText
} from 'lucide-react';
import styles from './NovaRequisicaoCompras.module.css';
import ModalCatalogoRapidoCompras from './componentes/ModalCatalogoRapidoCompras';
import {
  permiteDecimais,
  obterRotuloUnidade,
  normalizarUnidade,
  formatarQuantidade
} from '../../../../utils/classificadorUnidades';

const UNIDADES_MEDIDA = [
  'UN', 'PC', 'KG', 'L', 'M', 'CX', 'PAR', 'KT', 'ROLO', 'LATA', 'TAMBOR', 'GL'
];

const CATEGORIAS_COMPRA = [
  'Reposição de Estoque',
  'Compra de Material Para Uso e Consumo',
  'Uso Consumo / Reposição de Estoque'
];

const SETORES_PADRAO = [
  'DIRETORIA',
  'MECANICA',
  'SERRALHEIRO',
  'ELETRICA',
  'ELETRONICA',
  'ADMINISTRATIVO',
  'TRANSPORTE / FROTA',
  'ALMOXARIFADO',
  'COMPRAS',
  'LUBRIFICACAO',
  'BORRACHARIA',
  'SERVICO GERAL',
  'PRODUCAO'
];

const NovaRequisicaoCompras = ({ isOpen, onClose, onRequisicaoCriada }) => {
  // Dados gerais da requisição
  const [solicitante, setSolicitante] = useState('');
  const [erroSolicitante, setErroSolicitante] = useState(false);
  const [departamento, setDepartamento] = useState('DIRETORIA');
  const [categoriaCompra, setCategoriaCompra] = useState('Reposição de Estoque');
  const [ordemServicoProjeto, setOrdemServicoProjeto] = useState('');
  const [urgencia, setUrgencia] = useState('NORMAL');
  const [dataNecessidade, setDataNecessidade] = useState('');
  const [justificativa, setJustificativa] = useState('');

  // Identificação do usuário do sistema logado no momento (apenas nome completo, sem login)
  const usuarioLogado = (() => {
    try {
      const u = JSON.parse(localStorage.getItem('almoxarifado_user') || '{}');
      const nome = (u.nome || u.name || '').trim();
      const login = (u.username || u.usuario || u.login || '').trim();
      return nome || login || 'Compras / Diretoria';
    } catch (e) {
      return 'Compras / Diretoria';
    }
  })();

  // Listas do banco de dados
  const [departamentosList, setDepartamentosList] = useState(SETORES_PADRAO);
  const [colaboradoresList, setColaboradoresList] = useState([]);
  const [osList, setOsList] = useState([]);

  // Controle sequencial de códigos PRD para produtos novos (Piso: PRD11566 -> PRD11567)
  const [proximoPrdNumero, setProximoPrdNumero] = useState(11567);
  const [ultimoPrdCodigo, setUltimoPrdCodigo] = useState('PRD11566');

  // Aba ativa para adição de itens ('catalogo' | 'novos')
  const [abaAtiva, setAbaAtiva] = useState('catalogo');

  // Estado para Catálogo
  const [termoBusca, setTermoBusca] = useState('');
  const [produtosEncontrados, setProdutosEncontrados] = useState([]);
  const [buscandoProdutos, setBuscandoProdutos] = useState(false);
  const [produtoSelecionado, setProdutoSelecionado] = useState(null);
  const [qtdCatalogo, setQtdCatalogo] = useState('1');
  const [obsCatalogo, setObsCatalogo] = useState('');

  // Estado para Itens Novos
  const [descricaoNovo, setDescricaoNovo] = useState('');
  const [qtdNovo, setQtdNovo] = useState('1');
  const [unidadeNovo, setUnidadeNovo] = useState('UN');
  const [obsNovo, setObsNovo] = useState('');
  const [gerarCodigoPRD, setGerarCodigoPRD] = useState(false);

  // Lista de itens acumulados no pedido
  const [itens, setItens] = useState([]);

  // Estados de controle
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState(null);
  const [modalCatalogoRapidoAberto, setModalCatalogoRapidoAberto] = useState(false);

  // Atalho global F2 para abrir o Catálogo Rápido
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDownGlobal = (e) => {
      if (e.key === 'F2') {
        e.preventDefault();
        setModalCatalogoRapidoAberto(true);
      }
    };
    window.addEventListener('keydown', handleKeyDownGlobal);
    return () => window.removeEventListener('keydown', handleKeyDownGlobal);
  }, [isOpen]);

  // Carregar dados iniciais e banco Omie
  useEffect(() => {
    if (!isOpen) return;

    // 1. Buscar lista de colaboradores e fornecedores do banco fornecedores_omie
    const carregarColaboradores = async () => {
      try {
        const res = await fetch('/api/fornecedores');
        if (res.ok) {
          const dados = await res.json();
          if (Array.isArray(dados)) {
            // Filtrar e padronizar
            const listaMapeada = dados
              .map(f => ({
                codigo: f.codigo || f.codigo_cliente_omie || '',
                nome: (f.razao_social || f.nome_fantasia || '').trim(),
                fantasia: (f.nome_fantasia || '').trim(),
                cnpj_cpf: f.cnpj_cpf || ''
              }))
              .filter(f => f.nome.length > 0)
              .sort((a, b) => a.nome.localeCompare(b.nome));
            setColaboradoresList(listaMapeada);
          }
        }
      } catch (err) {
        console.warn('Erro ao carregar colaboradores de fornecedores_omie:', err);
      }
    };

    // 2. Buscar lista de departamentos
    const carregarDepartamentos = async () => {
      try {
        const res = await fetch('/api/departamentos');
        if (res.ok) {
          const dados = await res.json();
          if (Array.isArray(dados) && dados.length > 0) {
            const nomesDeps = dados
              .map(d => (d.descricao || d.nome || '').trim().toUpperCase())
              .filter(Boolean);
            const unificados = Array.from(new Set([...SETORES_PADRAO, ...nomesDeps]));
            setDepartamentosList(unificados);
          }
        }
      } catch (err) {
        console.warn('Usando setores padrão para Compras:', err);
      }
    };

    // 3. Buscar Ordens de Serviço abertas para sugestão
    const carregarOS = async () => {
      try {
        const res = await fetch('/api/os');
        if (res.ok) {
          const dados = await res.json();
          if (Array.isArray(dados)) {
            setOsList(dados.slice(0, 50));
          }
        }
      } catch (err) {
        console.warn('Erro ao carregar OS para compras:', err);
      }
    };

    // 4. Buscar último código PRD para sequência de itens novos
    const carregarProximoCodigoPRD = async () => {
      try {
        const res = await fetch('/api/produtos/proximo-codigo');
        if (res.ok) {
          const dados = await res.json();
          if (dados.proximoNumero) {
            setProximoPrdNumero(dados.proximoNumero);
            setUltimoPrdCodigo(dados.ultimoCodigo || '');
          }
        }
      } catch (err) {
        console.warn('Erro ao carregar próximo código PRD:', err);
      }
    };

    carregarColaboradores();
    carregarDepartamentos();
    carregarOS();
    carregarProximoCodigoPRD();
  }, [isOpen]);

  // Busca de produtos com debounce
  useEffect(() => {
    if (abaAtiva !== 'catalogo' || !isOpen) return;

    if (!termoBusca || termoBusca.trim().length < 2) {
      setProdutosEncontrados([]);
      return;
    }

    const timer = setTimeout(async () => {
      setBuscandoProdutos(true);
      try {
        const res = await fetch(`/api/produtos?busca=${encodeURIComponent(termoBusca.trim())}`);
        if (res.ok) {
          const dados = await res.json();
          setProdutosEncontrados(Array.isArray(dados) ? dados.slice(0, 30) : []);
        }
      } catch (e) {
        console.error('Erro na busca de produtos:', e);
      } finally {
        setBuscandoProdutos(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [termoBusca, abaAtiva, isOpen]);

  // Resetar ao fechar
  const handleFechar = () => {
    setSolicitante('');
    setDepartamento('DIRETORIA');
    setCategoriaCompra('Reposição de Estoque');
    setOrdemServicoProjeto('');
    setUrgencia('NORMAL');
    setDataNecessidade('');
    setJustificativa('');
    setItens([]);
    setTermoBusca('');
    setProdutosEncontrados([]);
    setProdutoSelecionado(null);
    setQtdCatalogo('1');
    setObsCatalogo('');
    setDescricaoNovo('');
    setQtdNovo('1');
    setUnidadeNovo('UN');
    setObsNovo('');
    setGerarCodigoPRD(false);
    setErro(null);
    setErroSolicitante(false);
    onClose();
  };

  // Adicionar produto do catálogo
  const handleAdicionarCatalogo = () => {
    if (!produtoSelecionado) {
      setErro('Selecione um produto do catálogo.');
      return;
    }
    const qtdNum = parseFloat(qtdCatalogo);
    if (!qtdNum || qtdNum <= 0) {
      setErro('Informe uma quantidade válida superior a zero.');
      return;
    }

    const unCatalogo = produtoSelecionado.unidade || 'UN';
    if (!permiteDecimais(unCatalogo) && !Number.isInteger(qtdNum)) {
      setErro(`O produto selecionado possui unidade "${obterRotuloUnidade(unCatalogo)}" e aceita apenas quantidades inteiras.`);
      return;
    }

    // Verifica se já existe na lista
    const jaExiste = itens.find(i => String(i.codigo) === String(produtoSelecionado.codigo));
    if (jaExiste) {
      setItens(prev => prev.map(i => {
        if (String(i.codigo) === String(produtoSelecionado.codigo)) {
          return {
            ...i,
            quantidade: i.quantidade + qtdNum,
            observacao: obsCatalogo ? `${i.observacao ? i.observacao + '; ' : ''}${obsCatalogo}` : i.observacao
          };
        }
        return i;
      }));
    } else {
      setItens(prev => [
        ...prev,
        {
          idTemporario: `cat_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
          codigo: produtoSelecionado.codigo || '',
          descricao: produtoSelecionado.descricao || '',
          quantidade: qtdNum,
          unidade: produtoSelecionado.unidade || 'UN',
          valor_unitario: produtoSelecionado.valor_unitario || 0,
          isItemNovo: false,
          isUsoConsumo: categoriaCompra === 'Compra de Material Para Uso e Consumo',
          observacao: obsCatalogo.trim()
        }
      ]);
    }

    // Reset campos da aba catálogo
    setProdutoSelecionado(null);
    setTermoBusca('');
    setProdutosEncontrados([]);
    setQtdCatalogo('1');
    setObsCatalogo('');
    setErro(null);
  };

  // Adicionar múltiplos produtos selecionados via Catálogo Rápido Mercado Livre
  const handleAdicionarItensDoCatalogoRapido = (itensNovos) => {
    if (!Array.isArray(itensNovos) || itensNovos.length === 0) return;

    setItens(prev => {
      const atualizados = [...prev];
      for (const novo of itensNovos) {
        const idxExistente = atualizados.findIndex(i => String(i.codigo) === String(novo.codigo));
        const qtdNum = Number(novo.quantidade) || 1;
        if (idxExistente >= 0) {
          atualizados[idxExistente] = {
            ...atualizados[idxExistente],
            quantidade: atualizados[idxExistente].quantidade + qtdNum
          };
        } else {
          atualizados.push({
            idTemporario: `cat_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
            codigo: novo.codigo || '',
            descricao: novo.descricao || '',
            quantidade: qtdNum,
            unidade: novo.unidade || 'UN',
            valor_unitario: Number(novo.valor_unitario || 0),
            isItemNovo: false,
            isUsoConsumo: categoriaCompra === 'Compra de Material Para Uso e Consumo',
            observacao: novo.observacao || ''
          });
        }
      }
      return atualizados;
    });

    setModalCatalogoRapidoAberto(false);
  };

  // Adicionar Item Novo
  const handleAdicionarItemNovo = () => {
    if (!descricaoNovo || !descricaoNovo.trim()) {
      setErro('Digite a descrição do item novo solicitado.');
      return;
    }
    const qtdNum = parseFloat(qtdNovo);
    if (!qtdNum || qtdNum <= 0) {
      setErro('Informe uma quantidade válida superior a zero.');
      return;
    }

    const unNovo = normalizarUnidade(unidadeNovo || 'UN');
    if (!permiteDecimais(unNovo) && !Number.isInteger(qtdNum)) {
      setErro(`A unidade selecionada "${obterRotuloUnidade(unNovo)}" aceita apenas quantidades inteiras.`);
      return;
    }

    const isUsoConsumo = categoriaCompra === 'Compra de Material Para Uso e Consumo';
    const deveAssociarPRD = !isUsoConsumo && Boolean(gerarCodigoPRD);

    let codItem = `NOVO-${Math.floor(1000 + Math.random() * 9000)}`;
    if (deveAssociarPRD) {
      const novosComPRD = itens.filter(i => i.isItemNovo && i.codigo && String(i.codigo).startsWith('PRD')).length;
      const numBase = proximoPrdNumero || 11567;
      const numFinal = numBase + novosComPRD;
      codItem = `PRD${String(numFinal).padStart(5, '0')}`;
    }

    setItens(prev => [
      ...prev,
      {
        idTemporario: `novo_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
        codigo: codItem,
        descricao: descricaoNovo.trim().toUpperCase(),
        quantidade: qtdNum,
        unidade: (unidadeNovo || 'UN').toUpperCase(),
        valor_unitario: 0,
        isItemNovo: true,
        isUsoConsumo: isUsoConsumo,
        aguardaPrdEntrada: !isUsoConsumo && !deveAssociarPRD,
        observacao: obsNovo.trim()
      }
    ]);

    // Reset campos da aba Itens Novos
    setDescricaoNovo('');
    setQtdNovo('1');
    setUnidadeNovo('UN');
    setObsNovo('');
    setErro(null);
  };

  // Remover item da lista
  const handleRemoverItem = (idTemp) => {
    setItens(prev => prev.filter(i => i.idTemporario !== idTemp));
  };

  // Salvar a Requisição
  const handleSalvarRequisicao = async () => {
    if (!solicitante || !solicitante.trim()) {
      setErroSolicitante(true);
      setErro('Por favor, informe ou selecione o Solicitante / Diretor que fez o pedido.');
      return;
    }

    if (itens.length === 0) {
      setErro('Adicione ao menos 1 item na requisição antes de salvar.');
      return;
    }

    setSalvando(true);
    setErro(null);

    try {
      const payload = {
        tipo: 'reposicao',
        status_compras: 'pendente_cotacao',
        origem: 'compras_diretoria',
        solicitante: solicitante.trim(),
        criadoPor: usuarioLogado,
        usuarioCriacao: usuarioLogado,
        departamento: departamento.trim(),
        centroCusto: departamento.trim(),
        categoriaCompra: categoriaCompra || 'Reposição de Estoque',
        numeroOS: ordemServicoProjeto.trim() || null,
        projetoDestino: ordemServicoProjeto.trim() || null,
        urgencia: urgencia,
        sugestaoEntrega: dataNecessidade || null,
        observacoes: justificativa.trim(),
        itens: itens.map(item => ({
          codigo: item.codigo || '',
          descricao: item.descricao,
          quantidade: item.quantidade,
          quantidade_original: item.quantidade,
          unidade: item.unidade || 'UN',
          valor_unitario: item.valor_unitario || 0,
          isItemNovo: Boolean(item.isItemNovo),
          isUsoConsumo: Boolean(item.isUsoConsumo),
          aguardaPrdEntrada: Boolean(item.aguardaPrdEntrada),
          observacao: item.observacao || ''
        }))
      };

      const res = await fetch('/api/requisicoes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const erroJson = await res.json().catch(() => ({}));
        throw new Error(erroJson.message || 'Falha ao gravar requisição.');
      }

      if (onRequisicaoCriada) {
        onRequisicaoCriada();
      }

      handleFechar();
    } catch (err) {
      console.error('Erro ao salvar requisição de compras:', err);
      setErro(`Não foi possível salvar a requisição: ${err.message}`);
    } finally {
      setSalvando(false);
    }
  };

  if (!isOpen) return null;

  const totalPecas = itens.reduce((acc, i) => acc + (Number(i.quantidade) || 0), 0);
  const novosComPRDJaAdicionados = itens.filter(i => i.isItemNovo && i.codigo && String(i.codigo).startsWith('PRD')).length;
  const numBase = proximoPrdNumero || 11567;
  const proximoCodigoSugerido = `PRD${String(numBase + novosComPRDJaAdicionados).padStart(5, '0')}`;

  return (
    <div className={styles.modalOverlay}>
      <div className={styles.modalContainer}>
        {/* CABEÇALHO */}
        <div className={styles.modalHeader}>
          <div className={styles.headerInfo}>
            <div className={styles.headerIcon}>
              <Sparkles size={24} />
            </div>
            <div>
              <h2>Nova Requisição de Compras</h2>
              <p>Solicitação direta de materiais pela Diretoria / Gestão</p>
            </div>
          </div>
          <button className={styles.btnFechar} onClick={handleFechar} title="Fechar">
            <X size={20} />
          </button>
        </div>

        {/* CORPO DO MODAL */}
        <div className={styles.modalBody}>
          {erro && (
            <div className={styles.alertaErro}>
              <AlertTriangle size={18} />
              <span>{erro}</span>
            </div>
          )}

          {/* DADOS GERAIS DO PEDIDO */}
          <section className={styles.secaoDadosGerais}>
            <div className={styles.gridCampos}>
              {/* CAMPO 0: USUÁRIO LOGADO (CRIADOR DA REQUISIÇÃO) */}
              <div className={styles.campoGrupo}>
                <label>
                  <User size={15} style={{ color: '#3b82f6' }} />
                  <span>Criado por (Usuário Logado):</span>
                </label>
                <input
                  type="text"
                  value={usuarioLogado}
                  disabled
                  readOnly
                  className={styles.inputTexto}
                  style={{ background: 'var(--cor-fundo-sutil)', color: 'var(--cor-texto-principal)', cursor: 'not-allowed', fontWeight: 'bold' }}
                />
              </div>

              {/* CAMPO 1: SOLICITANTE COM BUSCA DO BANCO FORNECEDORES_OMIE */}
              <div className={styles.campoGrupo}>
                <label>
                  <User size={15} />
                  <span>Solicitante / Diretor: *</span>
                </label>
                <input
                  type="text"
                  placeholder="Digite ou selecione o solicitante / diretor..."
                  value={solicitante}
                  onChange={(e) => {
                    setSolicitante(e.target.value);
                    if (e.target.value.trim()) setErroSolicitante(false);
                  }}
                  onBlur={() => {
                    if (!solicitante.trim()) setErroSolicitante(true);
                  }}
                  className={`${styles.inputTexto} ${erroSolicitante ? styles.inputInvalido : ''}`}
                  list="solicitantes-omie-datalist"
                  autoComplete="off"
                  required
                />
                {erroSolicitante && (
                  <span className={styles.msgErroCampo}>
                    <AlertCircle size={12} />
                    Campo obrigatório: informe ou selecione o Solicitante / Diretor.
                  </span>
                )}

                <datalist id="solicitantes-omie-datalist">
                  {colaboradoresList.map((c, idx) => (
                    <option key={`dl_${c.codigo}_${idx}`} value={c.nome}>
                      {c.fantasia && c.fantasia !== c.nome ? c.fantasia : ''}
                    </option>
                  ))}
                </datalist>
              </div>

              {/* CAMPO 2: DEPARTAMENTO */}
              <div className={styles.campoGrupo}>
                <label>
                  <Building2 size={15} />
                  <span>Departamento / Destino:</span>
                </label>
                <select
                  value={departamento}
                  onChange={(e) => setDepartamento(e.target.value)}
                  className={styles.selectInput}
                >
                  {departamentosList.map((dep, idx) => (
                    <option key={`${dep}_${idx}`} value={dep}>{dep}</option>
                  ))}
                </select>
              </div>

              {/* CAMPO 3: CATEGORIA DA COMPRA */}
              <div className={styles.campoGrupo}>
                <label>
                  <Tag size={15} />
                  <span>Categoria da Compra:</span>
                </label>
                <select
                  value={categoriaCompra}
                  onChange={(e) => {
                    const novaCat = e.target.value;
                    setCategoriaCompra(novaCat);
                    if (novaCat === 'Compra de Material Para Uso e Consumo') {
                      setGerarCodigoPRD(false);
                    }
                  }}
                  className={styles.selectInput}
                >
                  {CATEGORIAS_COMPRA.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              {/* CAMPO 4: PROJETO */}
              <div className={styles.campoGrupo}>
                <label>
                  <FileText size={15} />
                  <span>Projeto:</span>
                </label>
                <input
                  type="text"
                  list="os-projeto-compras-list"
                  placeholder="Ex: Projeto Linha 2, OS 1045..."
                  value={ordemServicoProjeto}
                  onChange={(e) => setOrdemServicoProjeto(e.target.value)}
                  className={styles.inputTexto}
                />
                <datalist id="os-projeto-compras-list">
                  {osList.map((os) => (
                    <option
                      key={`os_${os.codigo}`}
                      value={`OS #${os.numero_os || os.codigo} - ${os.descricao || ''} (${os.setor || ''})`}
                    />
                  ))}
                </datalist>
              </div>

              {/* CAMPO 5: PRIORIDADE / URGÊNCIA */}
              <div className={styles.campoGrupo}>
                <label>
                  <Clock size={15} />
                  <span>Prioridade / Urgência:</span>
                </label>
                <select
                  value={urgencia}
                  onChange={(e) => setUrgencia(e.target.value)}
                  className={styles.selectInput}
                >
                  <option value="NORMAL">🟢 Normal (Prazo Padrão)</option>
                  <option value="URGENTE">🟡 Urgente (Prioritário)</option>
                  <option value="CRITICA">🔴 Crítica (Imediato / Parada de Máquina)</option>
                </select>
              </div>

              {/* CAMPO 6: DATA NECESSIDADE */}
              <div className={styles.campoGrupo}>
                <label>
                  <Calendar size={15} />
                  <span>Data Necessidade (Opcional):</span>
                </label>
                <input
                  type="date"
                  value={dataNecessidade}
                  onChange={(e) => setDataNecessidade(e.target.value)}
                  className={styles.inputTexto}
                />
              </div>
            </div>

            {/* JUSTIFICATIVA */}
            <div className={styles.campoGrupoFull}>
              <label>
                <Info size={15} />
                <span>Justificativa / Observações:</span>
              </label>
              <input
                type="text"
                placeholder="Ex: Aquisição direta para atendimento imediato..."
                value={justificativa}
                onChange={(e) => setJustificativa(e.target.value)}
                className={styles.inputTexto}
              />
            </div>
          </section>

          {/* SELEÇÃO DE ITENS (ABAS) */}
          <section className={styles.secaoAdicionarItens}>
            <div className={styles.abasContainer}>
              <button
                type="button"
                className={`${styles.abaBotao} ${abaAtiva === 'catalogo' ? styles.abaAtiva : ''}`}
                onClick={() => setAbaAtiva('catalogo')}
              >
                <Package size={17} />
                <span>Buscar no Catálogo</span>
              </button>

              <button
                type="button"
                className={`${styles.abaBotao} ${abaAtiva === 'novos' ? styles.abaAtiva : ''}`}
                onClick={() => setAbaAtiva('novos')}
              >
                <Sparkles size={17} />
                <span>Itens Novos</span>
              </button>
            </div>

            {/* ABA 1: BUSCAR NO CATÁLOGO */}
            {abaAtiva === 'catalogo' && (
              <div className={styles.painelAba}>
                <div className={styles.linhaBuscaCatalogo}>
                  <div className={styles.inputBuscaWrapper}>
                    <Search size={18} className={styles.iconeBusca} />
                    <input
                      type="text"
                      placeholder="Digite o código ou nome do produto para buscar no estoque..."
                      value={termoBusca}
                      onChange={(e) => setTermoBusca(e.target.value)}
                      className={styles.inputBusca}
                    />
                    {buscandoProdutos && (
                      <span className={styles.loadingBusca}>Buscando...</span>
                    )}
                    {termoBusca && !buscandoProdutos && (
                      <button
                        type="button"
                        className={styles.btnLimparBusca}
                        onClick={() => {
                          setTermoBusca('');
                          setProdutoSelecionado(null);
                          setProdutosEncontrados([]);
                        }}
                        title="Limpar busca"
                      >
                        <X size={15} />
                      </button>
                    )}

                    {/* Dropdown de Resultados de Busca */}
                    {produtosEncontrados.length > 0 && !produtoSelecionado && (
                      <div className={styles.dropdownResultados}>
                        {produtosEncontrados.map((prod) => (
                          <div
                            key={prod.codigo}
                            className={styles.resultadoItem}
                            onClick={() => {
                              setProdutoSelecionado(prod);
                              setTermoBusca(`${prod.codigo} - ${prod.descricao}`);
                              setProdutosEncontrados([]);
                            }}
                          >
                            <span className={styles.badgeCod}>{prod.codigo}</span>
                            <span className={styles.descProd}>{prod.descricao}</span>
                            <span className={styles.unidadeProd}>{prod.unidade || 'UN'}</span>
                            <span className={styles.estoqueProd}>
                              Estoque: {prod.quantidade_estoque ?? 0}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className={styles.btnAbrirCatalogoRapido}
                    onClick={() => setModalCatalogoRapidoAberto(true)}
                    title="Abrir Catálogo Rápido com Navegação por Teclado (F2)"
                  >
                    <Layers size={16} />
                    <span>Catálogo Rápido <kbd>F2</kbd></span>
                  </button>
                </div>

                {/* Produto Selecionado + Quantidade */}
                {produtoSelecionado && (
                  <div className={styles.cardItemSelecionado}>
                    <div className={styles.itemSelecionadoInfo}>
                      <span className={styles.badgeCod}>{produtoSelecionado.codigo}</span>
                      <strong>{produtoSelecionado.descricao}</strong>
                      <span className={styles.tagUnidade}>({produtoSelecionado.unidade || 'UN'})</span>
                    </div>

                    <div className={styles.itemSelecionadoAcoes}>
                      <div className={styles.campoQtd}>
                        <label>Qtd:</label>
                        <input
                          type="number"
                          min={permiteDecimais(produtoSelecionado?.unidade) ? "0.01" : "1"}
                          step={permiteDecimais(produtoSelecionado?.unidade) ? "any" : "1"}
                          value={qtdCatalogo}
                          onChange={(e) => setQtdCatalogo(e.target.value)}
                          className={styles.inputQtd}
                        />
                      </div>

                      <div className={styles.campoObsItem}>
                        <input
                          type="text"
                          placeholder="Observação do item (opcional)"
                          value={obsCatalogo}
                          onChange={(e) => setObsCatalogo(e.target.value)}
                          className={styles.inputTexto}
                        />
                      </div>

                      <button
                        type="button"
                        className={styles.btnAdicionarLista}
                        onClick={handleAdicionarCatalogo}
                      >
                        <Plus size={16} />
                        <span>Adicionar Item</span>
                      </button>

                      <button
                        type="button"
                        className={styles.btnCancelarItem}
                        onClick={() => {
                          setProdutoSelecionado(null);
                          setTermoBusca('');
                        }}
                        title="Trocar produto"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ABA 2: ITENS NOVOS */}
            {abaAtiva === 'novos' && (
              <div className={styles.painelAba}>
                {categoriaCompra === 'Compra de Material Para Uso e Consumo' ? (
                  <div className={styles.infoUsoConsumo}>
                    <Info size={16} />
                    <span><strong>Material para Uso e Consumo Imediato:</strong> Não gera código PRD nem movimenta estoque físico do almoxarifado.</span>
                  </div>
                ) : (
                  <div className={styles.blocoOpcaoPRD}>
                    <div className={styles.infoSequenciaPRD}>
                      <label className={styles.checkboxPRDLabel}>
                        <input
                          type="checkbox"
                          checked={gerarCodigoPRD}
                          onChange={(e) => setGerarCodigoPRD(e.target.checked)}
                          className={styles.checkboxInput}
                        />
                        <span>
                          Associar código PRD a este produto agora (Sugerido: <strong>{proximoCodigoSugerido}</strong>)
                        </span>
                      </label>
                      {ultimoPrdCodigo && (
                        <span className={styles.detalheUltimoPRD}>
                          (Último no sistema: {ultimoPrdCodigo})
                        </span>
                      )}
                    </div>
                    <span className={styles.ajudaPRD}>
                      {gerarCodigoPRD
                        ? `O item receberá o código oficial ${proximoCodigoSugerido} já nesta requisição.`
                        : 'Opcional: A geração de código PRD não é obrigatória agora. O código poderá ser gerado na Entrada do Estoque.'}
                    </span>
                  </div>
                )}

                <div className={styles.gradeItemNovo}>
                  <div className={styles.campoDescNovo}>
                    <label>Descrição do Item Novo: *</label>
                    <input
                      type="text"
                      placeholder="Ex: Sensor Indutivo M12 24V PNP / Mangueira Hidráulica Alta Pressão..."
                      value={descricaoNovo}
                      onChange={(e) => setDescricaoNovo(e.target.value)}
                      className={styles.inputTexto}
                      autoFocus
                    />
                  </div>

                  <div className={styles.campoQtdNovo}>
                    <label>Quantidade: *</label>
                    <input
                      type="number"
                      min={permiteDecimais(unidadeNovo) ? "0.01" : "1"}
                      step={permiteDecimais(unidadeNovo) ? "any" : "1"}
                      value={qtdNovo}
                      onChange={(e) => setQtdNovo(e.target.value)}
                      className={styles.inputQtd}
                    />
                  </div>

                  <div className={styles.campoUnidadeNovo}>
                    <label>Unidade:</label>
                    <select
                      value={unidadeNovo}
                      onChange={(e) => setUnidadeNovo(e.target.value)}
                      className={styles.selectInput}
                    >
                      {UNIDADES_MEDIDA.map(u => (
                        <option key={u} value={u}>{u}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className={styles.linhaAdicionalNovo}>
                  <div className={styles.campoObsNovo}>
                    <input
                      type="text"
                      placeholder="Especificações técnicas, marca de preferência ou motivo (opcional)"
                      value={obsNovo}
                      onChange={(e) => setObsNovo(e.target.value)}
                      className={styles.inputTexto}
                    />
                  </div>

                  <button
                    type="button"
                    className={styles.btnAdicionarLista}
                    onClick={handleAdicionarItemNovo}
                  >
                    <Plus size={16} />
                    <span>Adicionar Item Novo</span>
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* TABELA DE ITENS ADICIONADOS */}
          <section className={styles.secaoListaItens}>
            <div className={styles.cabecalhoLista}>
              <div className={styles.tituloLista}>
                <Layers size={18} />
                <h3>Itens da Requisição ({itens.length})</h3>
              </div>
              <div className={styles.resumoPecas}>
                Total: <strong>{totalPecas}</strong> {totalPecas === 1 ? 'peça' : 'peças'}
              </div>
            </div>

            {itens.length === 0 ? (
              <div className={styles.listaVazia}>
                <Package size={32} />
                <p>Nenhum item adicionado ainda.</p>
                <span>Utilize a busca no catálogo ou cadastre <strong>Itens Novos</strong> acima.</span>
              </div>
            ) : (
              <div className={styles.tabelaWrapper}>
                <table className={styles.tabelaItens}>
                  <thead>
                    <tr>
                      <th style={{ width: '110px' }}>Origem</th>
                      <th style={{ width: '130px' }}>Código</th>
                      <th>Descrição do Item</th>
                      <th style={{ width: '120px', textAlign: 'center' }}>Quantidade</th>
                      <th style={{ width: '80px', textAlign: 'center' }}>Unid.</th>
                      <th>Observação</th>
                      <th style={{ width: '60px', textAlign: 'center' }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {itens.map((item) => (
                      <tr key={item.idTemporario}>
                        <td>
                          {item.isUsoConsumo ? (
                            <span className={styles.badgeOrigemConsumo}>Uso / Consumo</span>
                          ) : item.isItemNovo ? (
                            <span className={styles.badgeOrigemNovo}>Item Novo</span>
                          ) : (
                            <span className={styles.badgeOrigemCat}>Catálogo</span>
                          )}
                        </td>
                        <td>
                          {item.codigo ? (
                            <code className={styles.codigoItem}>{item.codigo}</code>
                          ) : item.isUsoConsumo ? (
                            <span className={styles.tagSemPRD}>Sem PRD</span>
                          ) : (
                            <span className={styles.tagPendentePRD}>Gerar na Entrada</span>
                          )}
                        </td>
                        <td className={styles.colDescricao}>
                          <strong>{item.descricao}</strong>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className={styles.qtdDestaque}>{formatarQuantidade(item.quantidade, item.unidade)}</span>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className={styles.badgeUnidade}>{obterRotuloUnidade(item.unidade)}</span>
                        </td>
                        <td className={styles.colObs}>
                          {item.observacao ? item.observacao : <span className={styles.semObs}>-</span>}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            className={styles.btnExcluirItem}
                            onClick={() => handleRemoverItem(item.idTemporario)}
                            title="Remover item da requisição"
                          >
                            <Trash2 size={16} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        {/* RODAPÉ COM AÇÕES */}
        <div className={styles.modalFooter}>
          <button
            type="button"
            className={styles.btnCancelar}
            onClick={handleFechar}
            disabled={salvando}
          >
            Cancelar
          </button>

          <button
            type="button"
            className={styles.btnConfirmar}
            onClick={handleSalvarRequisicao}
            disabled={salvando || itens.length === 0}
          >
            {salvando ? (
              <span>Gravando requisição...</span>
            ) : (
              <>
                <Send size={18} />
                <span>Emitir Requisição para Cotação ({itens.length})</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Modal de Catálogo Rápido Mercado Livre (Teclado / Bipagem / F2) */}
      <ModalCatalogoRapidoCompras
        isOpen={modalCatalogoRapidoAberto}
        onClose={() => setModalCatalogoRapidoAberto(false)}
        onConfirmarItens={handleAdicionarItensDoCatalogoRapido}
        itensJaNaRequisicao={itens}
      />
    </div>
  );
};

export default NovaRequisicaoCompras;
