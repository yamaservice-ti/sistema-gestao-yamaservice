import { useState, useEffect } from 'react';
import { ListChecks, XCircle, AlertTriangle, ChevronDown, ChevronUp, CheckCircle, Clock, RefreshCw, Plus, Calendar, Pencil, Check, X, User, Sparkles, Building2, Trash2, FileText, Tag, MessageSquare } from 'lucide-react';
import ModalSubstituicao from '../ModalSubstituicao';
import ModalAdicionarProduto from '../ModalAdicionarProduto';
import ModalCancelarRequisicao from '../../../ModalCancelarRequisicao';
import NovaRequisicaoCompras from '../NovaRequisicaoCompras';
import styles from './RequisicaoCompras.module.css';
import { limparNomeUsuario } from '../CabecalhoCardRequisicao/CabecalhoCardRequisicao';
import {
  formatarQuantidadeComUnidade,
  permiteDecimais,
  obterRotuloUnidade,
  parseQuantidadePorUnidade,
  sanitizarTextoQuantidade
} from '../../../../utils/classificadorUnidades';
import useFiltroCompras from '../../../../hooks/useFiltroCompras';
import { useNotification } from '../../../../contextos/NotificationContext';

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

const formatarDataEntrega = (dataStr) => {
  if (!dataStr) return '-';
  if (typeof dataStr === 'string' && dataStr.includes('-')) {
    const apenasData = dataStr.split('T')[0];
    const partes = apenasData.split('-');
    if (partes.length === 3) {
      const [ano, mes, dia] = partes;
      return `${dia.padStart(2, '0')}/${mes.padStart(2, '0')}/${ano}`;
    }
  }
  return new Date(dataStr).toLocaleDateString('pt-BR', { timeZone: 'UTC' });
};

const formatarDataHora = (dataStr) => {
  if (!dataStr) return '-';
  try {
    const d = new Date(dataStr);
    if (isNaN(d.getTime())) return '-';
    return `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  } catch {
    return '-';
  }
};

const RequisicaoCompras = ({ setView, filtros, onAtualizarContadores }) => {
  const { socket } = useNotification() || {};
  const [requisicoes, setRequisicoes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expandido, setExpandido] = useState(null);

  const requisicoesFiltradas = useFiltroCompras(requisicoes, filtros, onAtualizarContadores);

  // Modal de Substituição
  const [itemParaSubstituir, setItemParaSubstituir] = useState(null);
  const [reqIdParaSubstituir, setReqIdParaSubstituir] = useState(null);

  // Modal de Adicionar Produto
  const [modalAdicionarAberto, setModalAdicionarAberto] = useState(false);
  const [reqIdParaAdicionar, setReqIdParaAdicionar] = useState(null);

  // Modal de Nova Requisição (Diretoria / Compras)
  const [modalNovaRequisicaoAberto, setModalNovaRequisicaoAberto] = useState(false);
  const [modalCancelarReq, setModalCancelarReq] = useState({ aberto: false, requisicao: null });

  // Edição Inline de Quantidade
  const [editandoItem, setEditandoItem] = useState(null); // { reqId, codigo, valor }
  const [salvandoQtd, setSalvandoQtd] = useState(false);

  // Excluir Produto da Requisição
  const handleRemoverItem = async (e, reqId, item) => {
    e.stopPropagation();
    const nomeItem = item.descricao || item.codigo || 'este produto';
    if (!window.confirm(`Deseja realmente remover o produto "${nomeItem}" desta requisição?`)) {
      return;
    }

    try {
      const response = await fetch(`/api/requisicoes/${reqId}/remover-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codigo: item.codigo,
          descricao: item.descricao,
          usuario: obterNomeUsuarioLogado(),
          setorOrigem: 'Compras'
        })
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.message || 'Falha ao remover item da requisição.');
      }

      await fetchRequisicoes();
    } catch (error) {
      console.error('Erro ao remover produto:', error);
      alert(`Não foi possível remover o produto: ${error.message}`);
    }
  };

  useEffect(() => {
    fetchRequisicoes();
  }, []);

  useEffect(() => {
    if (!socket) return undefined;
    let timer = null;
    const aoAtualizar = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        fetchRequisicoes();
      }, 300);
    };
    socket.on('requisicoes_atualizadas', aoAtualizar);
    return () => {
      clearTimeout(timer);
      socket.off('requisicoes_atualizadas', aoAtualizar);
    };
  }, [socket]);

  const fetchRequisicoes = async () => {
    try {
      const response = await fetch('/api/requisicoes');
      if (!response.ok) throw new Error('Falha ao carregar requisições');
      const data = await response.json();

      // Filtra requisições de compras e reposição (purga saídas de balcão do NovaRequisicao)
      const requisicoesValidas = data.filter(req => {
        const orig = String(req.origem || '').toLowerCase();
        if (orig === 'balcao_almoxarifado' || req.cfop === '5.949') return false;
        if (req.tipo === 'saida' && !req.status_compras) return false;
        const ehCompras = (req.tipo === 'reposicao' || req.origem === 'compras_diretoria' || req.origem === 'almoxarifado');
        const ehFilaAtiva = (!req.status_compras || req.status_compras === 'pendente_cotacao');
        const naoCancelada = req.status !== 'cancelado' && req.status_compras !== 'cancelado';
        return ehCompras && ehFilaAtiva && naoCancelada;
      });
      // Ordena pelas mais recentes primeiro
      requisicoesValidas.sort((a, b) => new Date(b.dataCriacao) - new Date(a.dataCriacao));

      setRequisicoes(requisicoesValidas);
    } catch (error) {
      console.error('Erro:', error);
    } finally {
      setLoading(false);
    }
  };


  const toggleExpand = (id) => {
    setExpandido(expandido === id ? null : id);
  };

  const iniciarCotacao = async (e, reqId) => {
    e.stopPropagation();

    try {
      const response = await fetch(`/api/requisicoes/${reqId}/avancar-etapa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ novoStatus: 'em_concorrencia' })
      });

      if (!response.ok) throw new Error('Falha ao avançar etapa');

      // Pula automaticamente para a tela de Concorrência
      setView('concorrencia');
    } catch (error) {
      console.error('Erro ao avançar etapa:', error);
      alert('Erro ao tentar enviar a requisição para a Concorrência.');
    }
  };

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

      // Recarrega as requisições para atualizar a tela
      await fetchRequisicoes();
    } catch (error) {
      console.error('Erro na substituição:', error);
      alert('Ocorreu um erro ao registrar a substituição.');
    }
  };

  const abrirModalAdicionar = (e, reqId) => {
    e.stopPropagation();
    setReqIdParaAdicionar(reqId);
    setModalAdicionarAberto(true);
  };

  const handleAdicionarProduto = async (produto, quantidade) => {
    try {
      const payload = {
        produto,
        quantidade,
        usuario: obterNomeUsuarioLogado(),
        setorOrigem: 'Compras'
      };

      const response = await fetch(`/api/requisicoes/${reqIdParaAdicionar}/adicionar-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.message || 'Falha ao adicionar item');
      }

      // Recarrega as requisições para atualizar a tela
      await fetchRequisicoes();
    } catch (error) {
      console.error('Erro ao adicionar produto:', error);
      alert(error.message || 'Ocorreu um erro ao tentar adicionar o produto à requisição.');
    }
  };

  // Funções de Edição Inline de Quantidade
  const iniciarEdicaoInline = (reqId, item) => {
    setEditandoItem({
      reqId,
      codigo: item.codigo,
      valor: item.quantidade,
      unidade: item.unidade || 'UN'
    });
  };

  const cancelarEdicaoInline = () => {
    setEditandoItem(null);
  };

  const salvarEdicaoInline = async (reqId, codigo) => {
    if (!editandoItem) return;
    const unidadeItem = editandoItem.unidade || 'UN';
    const novaQtd = parseQuantidadePorUnidade(editandoItem.valor, unidadeItem);

    if (isNaN(novaQtd) || novaQtd <= 0) {
      alert('Por favor, informe uma quantidade válida maior que zero.');
      return;
    }

    if (!permiteDecimais(unidadeItem) && !Number.isInteger(novaQtd)) {
      alert(`Itens com unidade "${obterRotuloUnidade(unidadeItem)}" aceitam apenas quantidades inteiras (para milhar, ex: 8.500, informe os 3 dígitos ou 8500).`);
      return;
    }

    setSalvandoQtd(true);
    try {
      const res = await fetch(`/api/requisicoes/${reqId}/alterar-quantidade-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codigo,
          quantidade: novaQtd,
          usuario: obterNomeUsuarioLogado(),
          setorOrigem: 'Compras'
        })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || 'Falha ao atualizar quantidade');
      }

      // Atualiza estado local imediatamente
      setRequisicoes(prev => prev.map(req => {
        if (req.id !== reqId) return req;
        const novosItens = (req.itens || []).map(item => {
          if (String(item.codigo) === String(codigo)) {
            const qtdOrig = item.quantidade_original !== undefined ? item.quantidade_original : item.quantidade;
            return {
              ...item,
              quantidade: novaQtd,
              quantidade_original: qtdOrig,
              alterado_por_compras: true
            };
          }
          return item;
        });
        return { ...req, itens: novosItens };
      }));

      setEditandoItem(null);
    } catch (error) {
      console.error('Erro ao atualizar quantidade do item:', error);
      alert(error.message || 'Não foi possível salvar a alteração de quantidade.');
    } finally {
      setSalvandoQtd(false);
    }
  };



  return (
    <div className={styles['requisicoes-container']}>
      <header className={styles['header']}>
        <div className={styles['header-title']}>
          <div className={styles['icon-highlight']}>
            <ListChecks size={28} />
          </div>
          <div>
            <h2>Fila de Requisições de Compras</h2>
            <p>Demanda do Almoxarifado e Solicitações Diretas da Diretoria</p>
          </div>
        </div>
        <div className={styles['header-actions']}>
          <button
            type="button"
            className={styles['btn-nova-requisicao']}
            onClick={() => setModalNovaRequisicaoAberto(true)}
          >
            <Plus size={18} />
            <span>Nova Requisição (Diretoria)</span>
          </button>
        </div>
      </header>

      {loading ? (
        <div className={styles['loading']}>Carregando requisições...</div>
      ) : requisicoesFiltradas.length === 0 ? (
        <div className={styles['empty']}>
          <CheckCircle size={48} color="var(--cor-sucesso)" />
          <h3>Nenhuma requisição pendente</h3>
          <p>
            {filtros?.filtroOrigem === 'COMPRAS_DIRETORIA'
              ? 'Nenhuma requisição criada pelo Compras / Diretoria encontrada com os filtros selecionados.'
              : filtros?.filtroOrigem === 'ALMOXARIFADO'
                ? 'Nenhuma requisição do Almoxarifado encontrada com os filtros selecionados.'
                : 'Não há requisições de compras pendentes na fila para o período selecionado.'}
          </p>
        </div>
      ) : (
        <div className={styles['lista-cards']}>
          {requisicoesFiltradas.map((req) => {
            const isExpandido = expandido === req.id;
            const valorEstimado = req.itens?.reduce((acc, item) => acc + (Number(item.quantidade) * Number(item.valor_unitario || 0)), 0) || 0;
            const isCancelado = req.status === 'cancelado' || req.status_compras === 'cancelado';

            return (
              <div key={req.id} className={`${styles['req-card']} ${isExpandido ? styles['expanded'] : ''}`}>
                <div className={styles['req-header']} onClick={() => toggleExpand(req.id)}>
                  <div className={styles['req-info-container']}>
                    {/* Linha 1: Identificação, Tags e Dados Técnicos */}
                    <div className={styles['req-row-principal']}>
                      <span className={styles['req-id-badge']}>
                        #{req.id.slice(-6)}
                      </span>

                      {req.origem === 'compras_diretoria' ? (
                        <div className={styles['req-tag-diretoria']} title="Criada diretamente pelo setor de Compras / Diretoria">
                          <Sparkles size={11} />
                          <span>Compras / Diretoria</span>
                        </div>
                      ) : (
                        <div className={styles['req-tag-almoxarifado']} title="Criada pelo Almoxarifado para reposição">
                          <Building2 size={11} />
                          <span>Almoxarifado</span>
                        </div>
                      )}

                      {(() => {
                        const urg = String(req.urgencia || req.prioridade || 'NORMAL').toUpperCase();
                        const conf = urg === 'CRITICA'
                          ? { classe: styles['tag-critica'], label: 'CRÍTICA' }
                          : urg === 'URGENTE'
                            ? { classe: styles['tag-urgente'], label: 'URGENTE' }
                            : { classe: styles['tag-normal'], label: 'NORMAL' };
                        return (
                          <div className={`${styles['req-tag-urgencia']} ${conf.classe}`} title={`Prioridade: ${conf.label}`}>
                            <Clock size={11} />
                            <span>{conf.label}</span>
                          </div>
                        );
                      })()}

                      <span className={styles['req-chip']} title="Departamento / Destino">
                        <Building2 size={12} style={{ color: 'var(--cor-destaque)' }} />
                        <span>Depto: <strong>{req.departamento || req.centroCusto || req.localEstoque || 'Almoxarifado'}</strong></span>
                      </span>

                      {(req.projetoDestino || req.numeroOS) && (
                        <span className={styles['req-chip']} title="Ordem de Serviço ou Projeto">
                          <FileText size={12} style={{ color: '#3b82f6' }} />
                          <span>OS/Proj: <strong>{req.projetoDestino || req.numeroOS}</strong></span>
                        </span>
                      )}

                      <span className={styles['req-chip']} title="Sugestão de Entrega">
                        <Calendar size={12} style={{ color: 'var(--cor-destaque)' }} />
                        <span>Entrega: <strong>{formatarDataEntrega(req.sugestaoEntrega)}</strong></span>
                      </span>
                    </div>

                    {/* Linha 2: Auditoria, Pessoas, Categoria e Justificativa */}
                    <div className={styles['req-row-secundaria']}>
                      <span className={styles['req-meta-item']} title="Data e hora do pedido">
                        <Calendar size={12} style={{ color: 'var(--cor-texto-secundario)' }} />
                        <span>{req.origem === 'compras_diretoria' ? 'Pedido Diretoria' : 'Pedido Almox'}: <strong>{formatarDataHora(req.dataPedidoAlmoxarifado || req.dataRequisicao || req.dataCriacao)}</strong></span>
                      </span>

                      <span style={{ color: 'var(--cor-borda-cartao)' }}>•</span>

                      <span className={styles['req-meta-item']} title="Pessoa que solicitou as peças">
                        <User size={12} style={{ color: 'var(--cor-destaque)' }} />
                        <span>{req.origem === 'compras_diretoria' ? 'Solicitante / Diretor' : 'Solicitante'}: <strong>{limparNomeUsuario(req.solicitante) || req.solicitante || '-'}</strong></span>
                      </span>

                      <span style={{ color: 'var(--cor-borda-cartao)' }}>•</span>

                      <span className={styles['req-meta-item']} title="Usuário do sistema que registrou a requisição">
                        <User size={12} style={{ color: '#3b82f6' }} />
                        <span>Criado por: <strong style={{ color: '#60a5fa' }}>{(() => {
                          const criador = limparNomeUsuario(req.usuarioCriacao || req.criadoPor);
                          return criador || (req.origem === 'compras_diretoria' ? 'Compras / Diretoria' : 'Almoxarifado');
                        })()}</strong></span>
                      </span>

                      <span style={{ color: 'var(--cor-borda-cartao)' }}>•</span>

                      <span className={styles['req-meta-item']} title="Categoria da compra">
                        <Tag size={12} style={{ color: 'var(--cor-destaque)' }} />
                        <span style={{ color: 'var(--cor-destaque)', fontWeight: 'bold' }}>{req.categoriaCompra || (req.origem === 'compras_diretoria' ? 'Reposição de Estoque' : 'Reposição')}</span>
                      </span>

                      {(req.observacoes || req.justificativa || req.observacao) && (
                        <>
                          <span style={{ color: 'var(--cor-borda-cartao)' }}>•</span>
                          <span className={styles['req-observacao-box']} title={`Justificativa / Observação: ${req.observacoes || req.justificativa || req.observacao}`}>
                            <MessageSquare size={11} style={{ flexShrink: 0, color: 'var(--cor-destaque)' }} />
                            <span>Obs: <em>"{req.observacoes || req.justificativa || req.observacao}"</em></span>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className={styles['req-actions']}>
                    {(req.status === 'cancelado' || req.status_compras === 'cancelado') ? (
                      <div className={`${styles['badge-status']} ${styles['badge-status-cancelada']}`}>
                        <XCircle size={12} /> Cancelada
                      </div>
                    ) : (
                      <div className={styles['badge-status']}>
                        <Clock size={12} /> Aguardando Cotação
                      </div>
                    )}
                    {isExpandido ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                  </div>
                </div>

                {isExpandido && (
                  <div className={styles['req-body']}>
                    {req.status === 'cancelado' && (
                      <div style={{
                        background: 'rgba(239, 68, 68, 0.08)',
                        border: '1.5px solid rgba(239, 68, 68, 0.35)',
                        borderRadius: '10px',
                        padding: '12px 16px',
                        marginBottom: '16px',
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '12px'
                      }}>
                        <AlertTriangle size={20} color="var(--cor-erro)" style={{ flexShrink: 0, marginTop: '2px' }} />
                        <div style={{ flex: 1 }}>
                          <div style={{ color: 'var(--cor-erro)', fontWeight: 700, fontSize: '0.92rem', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span>Requisição Cancelada</span>
                            <span style={{ fontSize: '0.78rem', color: 'var(--cor-texto-secundario)', fontWeight: 500 }}>
                              ({formatarDataHora(req.cancelamento?.dataHora || req.cancelado_em || req.dataCancelamento)})
                            </span>
                          </div>
                          <div style={{ fontSize: '0.84rem', color: 'var(--cor-texto-principal)', marginTop: '4px' }}>
                            <strong>Cancelado por:</strong> {req.cancelamento?.canceladoPor || 'Usuário'} • <strong>Setor:</strong> {req.cancelamento?.setorCancelamento || 'Compras'} • <strong>Etapa:</strong> {req.cancelamento?.etapaNoMomento || 'Fila de Requisições'}
                          </div>
                          <div style={{ fontSize: '0.84rem', color: 'var(--cor-texto-principal)', marginTop: '4px' }}>
                            <strong>Motivo registrado:</strong> <em>"{req.cancelamento?.motivo || req.motivo_cancelamento || req.motivoCancelamento || 'Sem justificativa informada'}"</em>
                          </div>
                        </div>
                      </div>
                    )}
                    <div className={styles['itens-header']}>
                      <h4>Produtos Solicitados</h4>
                      <div className={styles['itens-header-right']}>
                        <div className={styles['valor-estimado']}>
                          Custo Estimado: <strong>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valorEstimado)}</strong>
                        </div>
                        {!isCancelado && req.eh_combustivel !== true && (
                          <button
                            className={styles['btn-adicionar-produto']}
                            onClick={(e) => abrirModalAdicionar(e, req.id)}
                          >
                            <Plus size={16} /> Adicionar Produto
                          </button>
                        )}
                      </div>
                    </div>

                    <table className={styles['itens-table']}>
                      <thead>
                        <tr>
                          <th className={styles['col-codigo']}>Código Omie</th>
                          <th className={styles['col-descricao']}>Descrição do Produto</th>
                          <th className={`${styles['col-qtd']} ${styles['text-center']}`}>Qtd Solicitada</th>
                          <th className={`${styles['col-preco']} ${styles['text-right']}`}>Preço Unit. (Histórico)</th>
                          <th className={`${styles['col-subtotal']} ${styles['text-right']}`}>Subtotal Estimado</th>
                          <th className={`${styles['col-acoes']} ${styles['text-center']}`}>{isCancelado ? 'Situação' : 'Ações'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {req.itens?.map((item, idx) => {
                          const isEditingThis = editandoItem?.reqId === req.id && String(editandoItem?.codigo) === String(item.codigo);
                          const foiAlterado = item.quantidade_original !== undefined && Number(item.quantidade_original) !== Number(item.quantidade);
                          const codStr = item.codigo ? String(item.codigo) : '';
                          const isPRD = codStr.toUpperCase().startsWith('PRD');
                          const isNovoControle = codStr.startsWith('NOVO') || codStr.startsWith('AVULSO') || !codStr || (item.isItemNovo && !isPRD);

                          return (
                            <tr key={codStr || `item_${idx}`} className={item.substituicao ? styles['item-substituido-row'] : ''}>
                              <td className={styles['col-codigo']}>
                                <div className={styles['codigo-cell']}>
                                  <span
                                    className={styles['badge-codigo']}
                                    style={
                                      isPRD ? {
                                        background: 'rgba(249, 115, 22, 0.12)',
                                        color: 'var(--cor-destaque)',
                                        border: '1px solid rgba(249, 115, 22, 0.35)',
                                        fontWeight: '700',
                                        fontFamily: 'monospace, sans-serif'
                                      } : isNovoControle ? {
                                        background: 'rgba(59, 130, 246, 0.12)',
                                        color: '#1d4ed8',
                                        border: '1px solid rgba(59, 130, 246, 0.25)',
                                        fontWeight: '700',
                                        fontFamily: 'monospace, sans-serif'
                                      } : {
                                        fontWeight: '700',
                                        fontFamily: 'monospace, sans-serif'
                                      }
                                    }
                                  >
                                    {!codStr ? (item.isUsoConsumo ? 'CONSUMO' : 'NOVO') : codStr}
                                  </span>
                                  {item.aguardaPrdEntrada && (
                                    <span
                                      style={{
                                        fontSize: '0.68rem',
                                        padding: '2px 5px',
                                        borderRadius: '4px',
                                        background: 'rgba(234, 179, 8, 0.15)',
                                        color: '#b45309',
                                        fontWeight: '600',
                                        display: 'inline-block',
                                        marginTop: '2px',
                                        width: 'fit-content'
                                      }}
                                      title="Código PRD oficial poderá ser gerado na entrada fiscal / estoque"
                                    >
                                      Gerar na Entrada
                                    </span>
                                  )}
                                  {item.substituicao && <span className={styles['badge-substituto']} title={item.substituicao.motivo}>SUBSTITUTO</span>}
                                </div>
                              </td>
                              <td className={styles['col-descricao']}>
                                <div className={styles['desc-cell']}>
                                  {item.descricao}
                                  {(item.observacao || item.especificacao) && (
                                    <div style={{ fontSize: '0.78rem', color: 'var(--cor-texto-secundario)', marginTop: '2px' }}>
                                      Obs: {item.observacao || item.especificacao}
                                    </div>
                                  )}
                                  {item.substituicao && (
                                    <div className={styles['info-original']}>
                                      <RefreshCw size={12} /> Substituiu: {item.substituicao.codigoOriginal} - {item.substituicao.descricaoOriginal}
                                    </div>
                                  )}
                                </div>
                              </td>
                              <td className={`${styles['col-qtd']} ${styles['text-center']}`}>
                                {isCancelado ? (
                                  <div className={styles['qtd-display-box']}>
                                    <span className={styles['qtd-numero']}>{formatarQuantidadeComUnidade(item.quantidade, item.unidade)}</span>
                                  </div>
                                ) : isEditingThis ? (
                                  <div className={styles['inline-edit-container']} onClick={(e) => e.stopPropagation()}>
                                    <input
                                      type="text"
                                      inputMode={permiteDecimais(item.unidade) ? 'decimal' : 'numeric'}
                                      className={styles['input-inline-qtd']}
                                      value={editandoItem.valor}
                                      onChange={(e) => setEditandoItem({ ...editandoItem, valor: sanitizarTextoQuantidade(e.target.value) })}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          salvarEdicaoInline(req.id, item.codigo);
                                        } else if (e.key === 'Escape') {
                                          cancelarEdicaoInline();
                                        }
                                      }}
                                      autoFocus
                                    />
                                    <button
                                      type="button"
                                      className={styles['btn-inline-save']}
                                      title="Confirmar (Enter)"
                                      onClick={() => salvarEdicaoInline(req.id, item.codigo)}
                                      disabled={salvandoQtd}
                                    >
                                      <Check size={14} />
                                    </button>
                                    <button
                                      type="button"
                                      className={styles['btn-inline-cancel']}
                                      title="Cancelar (Esc)"
                                      onClick={cancelarEdicaoInline}
                                      disabled={salvandoQtd}
                                    >
                                      <X size={14} />
                                    </button>
                                  </div>
                                ) : (
                                  <div
                                    className={styles['qtd-clicavel']}
                                    title="Clique para editar a quantidade"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      iniciarEdicaoInline(req.id, item);
                                    }}
                                  >
                                    <div className={styles['qtd-display-box']}>
                                      <span className={styles['qtd-numero']}>{formatarQuantidadeComUnidade(item.quantidade, item.unidade)}</span>
                                      {foiAlterado && (
                                        <span
                                          className={styles['badge-qtd-original']}
                                          title={`Almoxarifado pediu ${formatarQuantidadeComUnidade(item.quantidade_original, item.unidade)} inicialmente`}
                                        >
                                          Pedida: {formatarQuantidadeComUnidade(item.quantidade_original, item.unidade)}
                                        </span>
                                      )}
                                    </div>
                                    <Pencil size={12} className={styles['qtd-edit-icon']} />
                                  </div>
                                )}
                              </td>
                              <td className={`${styles['col-preco']} ${styles['text-right']}`}>
                                {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(item.valor_unitario || 0)}
                              </td>
                              <td className={`${styles['col-subtotal']} ${styles['text-right']}`}>
                                {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(((isEditingThis ? (Number(editandoItem.valor) || 0) : item.quantidade) * item.valor_unitario) || 0)}
                              </td>
                              <td className={`${styles['col-acoes']} ${styles['text-center']}`}>
                                {isCancelado ? (
                                  <span style={{ fontSize: '0.78rem', color: 'var(--cor-erro)', fontWeight: 600 }}>
                                    Cancelado
                                  </span>
                                ) : (
                                  <div className={styles['acoes-cell']}>
                                    <button
                                      className={`${styles['btn-icon']} ${isEditingThis ? styles['btn-icon-active'] : ''}`}
                                      title={isEditingThis ? "Cancelar edição" : "Mudar Quantidade de Produto"}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (isEditingThis) {
                                          cancelarEdicaoInline();
                                        } else {
                                          iniciarEdicaoInline(req.id, item);
                                        }
                                      }}
                                    >
                                      <Pencil size={15} />
                                    </button>
                                    {req.eh_combustivel !== true && (
                                    <button
                                      className={styles['btn-icon']}
                                      title="Substituir Peça por Similar"
                                      onClick={(e) => abrirModalSubstituicao(e, req.id, item)}
                                    >
                                      <RefreshCw size={15} />
                                    </button>
                                    )}
                                    <button
                                      className={`${styles['btn-icon']} ${styles['btn-icon-danger']}`}
                                      title="Excluir Produto da Requisição"
                                      onClick={(e) => handleRemoverItem(e, req.id, item)}
                                    >
                                      <Trash2 size={15} />
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>

                    <div className={styles['req-footer-actions']}>
                      {req.status !== 'cancelado' && (
                        <button
                          type="button"
                          className={styles['btn-cancelar-req']}
                          onClick={(e) => {
                            e.stopPropagation();
                            setModalCancelarReq({ aberto: true, requisicao: req });
                          }}
                          title="Cancelar requisição de compra com justificativa obrigatória"
                        >
                          <XCircle size={16} /> Cancelar Requisição
                        </button>
                      )}
                      {req.status !== 'cancelado' && (
                        <button className={styles['btn-iniciar']} onClick={(e) => iniciarCotacao(e, req.id)}>
                          Iniciar Cotação com Fornecedores
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ModalSubstituicao
        isOpen={!!itemParaSubstituir}
        onClose={() => setItemParaSubstituir(null)}
        itemOriginal={itemParaSubstituir}
        onConfirm={handleSubstituicao}
      />

      <ModalAdicionarProduto
        isOpen={modalAdicionarAberto}
        onClose={() => setModalAdicionarAberto(false)}
        onConfirm={handleAdicionarProduto}
      />

      <NovaRequisicaoCompras
        isOpen={modalNovaRequisicaoAberto}
        onClose={() => setModalNovaRequisicaoAberto(false)}
        onRequisicaoCriada={fetchRequisicoes}
      />

      {modalCancelarReq.aberto && (
        <ModalCancelarRequisicao
          isOpen={modalCancelarReq.aberto}
          requisicao={modalCancelarReq.requisicao}
          origemModulo="Compras"
          etapaNoMomento="Fila de Requisições"
          onClose={() => setModalCancelarReq({ aberto: false, requisicao: null })}
          onSuccess={() => {
            setModalCancelarReq({ aberto: false, requisicao: null });
            fetchRequisicoes();
            if (typeof onAtualizarContadores === 'function') onAtualizarContadores();
          }}
        />
      )}
    </div>
  );
};

export default RequisicaoCompras;
