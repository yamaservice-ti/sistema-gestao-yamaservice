import { useState } from 'react';
import {
  FileText,
  Building2,
  User,
  Clock,
  Calendar,
  Tag,
  Box,
  ChevronUp,
  ChevronDown,
  AlertTriangle,
  ShoppingCart,
  CheckCircle2,
  History,
  Trash2,
  Layers,
  Pencil,
  Check,
  X,
  PlusCircle,
  PackagePlus,
  GitBranch
} from 'lucide-react';
import {
  formatarQuantidade,
  formatarQuantidadeComUnidade,
  permiteDecimais,
  obterRotuloUnidade,
  parseQuantidadePorUnidade,
  sanitizarTextoQuantidade
} from '../../../../../utils/classificadorUnidades';

const CardsRequisicoesAlmox = ({
  requisicoes = [],
  filtroAba,
  filtroSetor,
  produtos = [],
  cardsExpandidos = {},
  toggleCardExpandido,
  onCancelarRequisicao,
  onAbrirAdicionarEstoque,
  onAbrirAdicionarAvulso,
  onAlterarQuantidadeItem,
  onRemoverItem,
  onVerHistorico,
  extrairSetor,
  getCorSetor,
  obterStatusCompraConfig,
  formatarDataHora,
  limparNomeUsuario,
  formatarDescricaoLimpa,
  styles
}) => {
  const [editandoItem, setEditandoItem] = useState(null); // { reqId, itemKey, codigo, descricao, valor, unidade }
  const [salvandoQtd, setSalvandoQtd] = useState(false);
  const [removendoKey, setRemovendoKey] = useState(null);

  const obterChaveItem = (item, idx) => `${String(item?.codigo || '').trim()}_${idx}`;

  const iniciarEdicaoInline = (reqId, item, idx) => {
    setEditandoItem({
      reqId,
      itemKey: obterChaveItem(item, idx),
      codigo: item.codigo,
      descricao: item.descricao,
      valor: item.quantidade !== undefined && item.quantidade !== null ? String(item.quantidade) : '',
      unidade: item.unidade || 'UN'
    });
  };

  const cancelarEdicaoInline = () => {
    if (salvandoQtd) return;
    setEditandoItem(null);
  };

  const salvarEdicaoInline = async () => {
    if (!editandoItem || salvandoQtd || typeof onAlterarQuantidadeItem !== 'function') return;
    const unidadeItem = editandoItem.unidade || 'UN';
    const novaQtd = parseQuantidadePorUnidade(editandoItem.valor, unidadeItem);

    if (!Number.isFinite(novaQtd) || novaQtd <= 0) {
      alert('Por favor, informe uma quantidade válida maior que zero.');
      return;
    }

    if (!permiteDecimais(unidadeItem) && !Number.isInteger(novaQtd)) {
      alert(`Itens com unidade "${obterRotuloUnidade(unidadeItem)}" aceitam apenas quantidades inteiras (para milhar, ex: 8.500, informe os 3 dígitos ou 8500).`);
      return;
    }

    setSalvandoQtd(true);
    try {
      const sucesso = await onAlterarQuantidadeItem(editandoItem.reqId, {
        codigo: editandoItem.codigo,
        descricao: editandoItem.descricao,
        quantidade: novaQtd
      });
      if (sucesso !== false) {
        setEditandoItem(null);
      }
    } finally {
      setSalvandoQtd(false);
    }
  };

  const handleConfirmarRemocao = async (req, item, idx) => {
    if (!req || (req.itens?.length || 0) <= 1 || typeof onRemoverItem !== 'function') return;
    const chave = `${req.id}_${obterChaveItem(item, idx)}`;
    if (removendoKey === chave) return;

    const nomeItem = formatarDescricaoLimpa(item.descricao) || item.codigo || 'este produto';
    if (!window.confirm(`Deseja remover o produto "${nomeItem}" da REQ #${String(req.id).slice(-6)}?`)) {
      return;
    }

    setRemovendoKey(chave);
    try {
      await onRemoverItem(req.id, item);
      if (editandoItem?.reqId === req.id && editandoItem?.itemKey === obterChaveItem(item, idx)) {
        setEditandoItem(null);
      }
    } finally {
      setRemovendoKey(null);
    }
  };
  if (requisicoes.length === 0) {
    return (
      <div style={{ textAlign: 'center', padding: '1.25rem 0.5rem', color: 'var(--cor-texto-secundario)' }}>
        {filtroAba === 'recebidos' ? (
          <CheckCircle2 size={24} color="var(--cor-sucesso)" style={{ marginBottom: '4px', opacity: 0.7 }} />
        ) : filtroAba === 'canceladas' ? (
          <AlertTriangle size={24} color="var(--cor-erro)" style={{ marginBottom: '4px', opacity: 0.7 }} />
        ) : (
          <ShoppingCart size={24} color="var(--cor-destaque)" style={{ marginBottom: '4px', opacity: 0.7 }} />
        )}
        <p style={{ margin: 0, fontWeight: 700, fontSize: '0.82rem', color: 'var(--cor-texto-principal)' }}>
          {filtroAba === 'recebidos'
            ? 'Nenhuma requisição recebida encontrada.'
            : filtroAba === 'canceladas'
              ? 'Nenhuma requisição cancelada encontrada.'
              : 'Nenhuma requisição de reposição do Almoxarifado encontrada.'}
        </p>
        <p style={{ margin: '3px 0 0 0', fontSize: '0.74rem' }}>
          {filtroSetor !== 'TODOS'
            ? `Nenhum pedido do Almoxarifado encontrado para o setor "${filtroSetor}".`
            : filtroAba === 'recebidos'
              ? 'As requisições concluídas com entrada no Almoxarifado aparecerão aqui.'
              : filtroAba === 'canceladas'
                ? 'As requisições que forem canceladas pelo Almoxarifado ou pelo Compras com registro de auditoria aparecerão aqui.'
                : 'Selecione produtos críticos na aba "Aguardando Pedido (Crítico)" para gerar novas requisições de reposição.'}
        </p>
      </div>
    );
  }

  return (
    <div className={styles.cardsContainer}>
      {requisicoes.map(req => {
        const isExpandido = Boolean(cardsExpandidos[req.id]);
        const statusConf = obterStatusCompraConfig(req.status_compras);
        const totalPecas = req.itens?.reduce((acc, item) => acc + (Number(item.quantidade) || 0), 0) || 0;
        const valorEstimado = req.itens?.reduce((acc, item) => acc + ((Number(item.quantidade) || 0) * (Number(item.valor_unitario) || 0)), 0) || 0;

        // Setores envolvidos nesta requisição
        const setoresNoReq = [...new Set((req.itens || []).map(i => i.setor || (i.caracteristicas ? extrairSetor(i) : '')).filter(s => s && s !== '-'))];
        if (req.setor && req.setor !== 'ALMOXARIFADO' && !setoresNoReq.includes(req.setor)) {
          setoresNoReq.unshift(req.setor);
        }

        const podeCancelar = (req.status_compras === 'pendente_cotacao' || !req.status_compras) && req.status !== 'cancelado';
        const podeEditar = podeCancelar;
        const totalItensReq = req.itens?.length || 0;

        return (
          <div
            key={req.id}
            className={`${styles.cardRequisicao} ${isExpandido ? styles.cardRequisicaoExpanded : ''}`}
          >
            {/* Header do Card */}
            <div
              className={styles.cardHeader}
              onClick={() => toggleCardExpandido(req.id)}
            >
              <div className={styles.cardHeaderLeft}>
                <span className={styles.cardReqId}>
                  <FileText size={13} />
                  REQ #{String(req.id).slice(-6)}
                </span>

                {req.codigo_desmembramento && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '2px 7px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(59, 130, 246, 0.14)',
                      border: '1px solid rgba(59, 130, 246, 0.35)',
                      color: '#3b82f6',
                      fontSize: '0.68rem',
                      fontWeight: 700
                    }}
                    title={`Continuação desmembrada da REQ #${req.numero_origem || String(req.requisicao_origem_id || '').slice(-6)}`}
                  >
                    <GitBranch size={10} />
                    Cont. {req.codigo_desmembramento}
                  </span>
                )}

                {Array.isArray(req.desmembrada_para_ids) && req.desmembrada_para_ids.length > 0 && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '2px 7px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(148, 163, 184, 0.14)',
                      border: '1px solid var(--cor-borda-cartao)',
                      color: 'var(--cor-texto-secundario)',
                      fontSize: '0.68rem',
                      fontWeight: 700
                    }}
                    title={`Requisição desmembrada para: ${req.desmembrada_para_ids.map(d => `${d.codigo_desmembramento || ''} (#${d.codigoCurto || String(d.id).slice(-6)})`).join(', ')}`}
                  >
                    <GitBranch size={10} />
                    {req.desmembrada_para_ids.length === 1
                      ? `Desmembrada → #${req.desmembrada_para_ids[0].codigoCurto || String(req.desmembrada_para_ids[0].id).slice(-6)}`
                      : `${req.desmembrada_para_ids.length} desmembramentos`}
                  </span>
                )}

                {req.eh_combustivel === true && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '2px 8px',
                      borderRadius: '10px',
                      backgroundColor: 'var(--cor-fundo-sutil)',
                      border: '1px solid var(--cor-destaque)',
                      color: 'var(--cor-destaque)',
                      fontSize: '0.68rem',
                      fontWeight: 700
                    }}
                    title="Requisição exclusiva de combustível"
                  >
                    Combustível • Tanque: {req.tanque_destino || req.itens?.[0]?.tanque_destino || '-'}
                  </span>
                )}

                {/* Badge de Origem */}
                {(() => {
                  const orig = String(req.origem || '').toLowerCase();
                  const origCriacao = String(req.origemCriacao || '').toLowerCase();
                  const cat = String(req.categoriaCompra || '').toLowerCase();
                  const dep = String(req.departamento || req.centroCusto || '').toLowerCase();
                  const sol = String(req.solicitante || req.criadoPor || req.usuarioCriacao || '').toLowerCase();
                  const isDiretoria = orig === 'diretoria' || origCriacao === 'diretoria' || cat.includes('diretoria') || dep.includes('diretor') || sol.includes('diretor');
                  const isCompras = !isDiretoria && (orig === 'compras_diretoria' || orig === 'compras' || origCriacao === 'compras');
                  const badgeClass = isDiretoria ? styles.badgeOrigemDiretoria : isCompras ? styles.badgeOrigemCompras : styles.badgeOrigemAlmox;
                  const badgeTitle = isDiretoria ? 'Requisição criada pela Diretoria' : isCompras ? 'Requisição criada pelo setor de Compras' : 'Requisição de reposição criada pelo Almoxarifado';
                  const badgeLabel = isDiretoria ? 'Diretoria' : isCompras ? 'Compras' : 'Almoxarifado';
                  return (
                    <span className={badgeClass} title={badgeTitle}>
                      <Building2 size={11} />
                      {badgeLabel}
                    </span>
                  );
                })()}

                {/* Status com dot */}
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '2px 7px',
                    borderRadius: '12px',
                    backgroundColor: statusConf.corBg,
                    border: `1px solid ${statusConf.corBorda}`,
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    color: 'var(--cor-texto-principal)'
                  }}
                >
                  <span
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      backgroundColor: statusConf.corDot,
                      display: 'inline-block'
                    }}
                  />
                  {statusConf.label}
                </span>

                {/* Solicitante */}
                <span className={styles.cardMetaItem}>
                  <User size={12} style={{ color: 'var(--cor-destaque)' }} />
                  <span>Solicitante: <strong>{req.solicitante || '-'}</strong></span>
                </span>

                {/* Criado por (Usuário Logado) */}
                <span className={styles.cardMetaItem}>
                  <User size={12} style={{ color: '#3b82f6' }} />
                  <span>Por: <strong>{(() => {
                    const criador = limparNomeUsuario(req.usuarioCriacao || req.criadoPor);
                    return criador || (req.origem === 'compras_diretoria' ? 'Compras / Diretoria' : 'Almoxarifado');
                  })()}</strong></span>
                </span>

                {/* Departamento / Destino */}
                {req.departamento && (
                  <span className={styles.cardMetaItem}>
                    <Building2 size={11} style={{ color: 'var(--cor-destaque)' }} />
                    <span>Destino: <strong>{req.departamento}</strong></span>
                  </span>
                )}

                {/* Badge de Prioridade / Urgência */}
                {(() => {
                  const urg = String(req.urgencia || req.prioridade || 'NORMAL').toUpperCase();
                  const c = urg === 'CRITICA'
                    ? { bg: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', border: 'rgba(239, 68, 68, 0.4)', label: 'CRÍTICA' }
                    : urg === 'URGENTE'
                      ? { bg: 'rgba(249, 115, 22, 0.15)', color: '#f97316', border: 'rgba(249, 115, 22, 0.4)', label: 'URGENTE' }
                      : { bg: 'rgba(16, 185, 129, 0.15)', color: '#10b981', border: 'rgba(16, 185, 129, 0.4)', label: 'NORMAL' };
                  return (
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        padding: '2px 6px',
                        borderRadius: '12px',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        background: c.bg,
                        color: c.color,
                        border: `1px solid ${c.border}`
                      }}
                      title={`Prioridade: ${c.label}`}
                    >
                      <Clock size={10} />
                      {c.label}
                    </span>
                  );
                })()}

                {/* Data */}
                <span className={styles.cardMetaItem}>
                  <Calendar size={12} style={{ color: 'var(--cor-destaque)' }} />
                  <span>{formatarDataHora(req.dataPedidoAlmoxarifado || req.dataCriacao || req.dataRequisicao)}</span>
                </span>

                {/* Setores Tags */}
                {setoresNoReq.length > 0 && (
                  <div style={{ display: 'inline-flex', gap: '3px', alignItems: 'center' }}>
                    {setoresNoReq.map(st => {
                      const cSt = getCorSetor(st);
                      return (
                        <span
                          key={st}
                          className={styles.setorBadge}
                          style={{ background: cSt.bg, border: `1px solid ${cSt.border}`, color: cSt.color, fontSize: '0.68rem', padding: '1px 5px' }}
                        >
                          <Tag size={9} /> {st}
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* Projeto ou OS */}
                {(req.projetoDestino || req.numeroOS) && (
                  <span className={styles.cardMetaItem} style={{ background: 'var(--cor-fundo-sutil)', padding: '1px 6px', borderRadius: '4px' }}>
                    <span>OS/Proj: <strong>{req.projetoDestino || req.numeroOS}</strong></span>
                  </span>
                )}
              </div>

              <div className={styles.cardHeaderRight}>
                <div className={styles.cardTotalBadge}>
                  <Box size={12} style={{ color: 'var(--cor-destaque)' }} />
                  <span><strong>{req.itens?.length || 0}</strong> itens ({totalPecas} un)</span>
                </div>

                {valorEstimado > 0 && (
                  <div className={styles.cardTotalBadge}>
                    <span>Est: <strong>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valorEstimado)}</strong></span>
                  </div>
                )}

                <div className={styles.cardChevron}>
                  {isExpandido ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </div>
              </div>
            </div>

            {/* Corpo do Card (Expandido) */}
            {isExpandido && (
              <div className={styles.cardBody}>
                {/* Banner de Auditoria de Cancelamento */}
                {req.status === 'cancelado' && (
                  <div style={{
                    background: 'rgba(239, 68, 68, 0.08)',
                    border: '1.5px solid rgba(239, 68, 68, 0.35)',
                    borderRadius: '10px',
                    padding: '12px 16px',
                    margin: '8px 0 16px',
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
                        <strong>Cancelado por:</strong> {req.cancelamento?.canceladoPor || req.cancelado_por_nome || req.canceladoPor || 'Usuário'} • <strong>Setor:</strong> {req.cancelamento?.setorCancelamento || req.cancelado_por_setor || 'Compras'} • <strong>Etapa no Momento:</strong> {req.cancelamento?.etapaNoMomento || req.cancelado_na_etapa || 'Fila de Requisições'}
                      </div>
                      <div style={{ fontSize: '0.84rem', color: 'var(--cor-texto-principal)', marginTop: '4px' }}>
                        <strong>Motivo registrado:</strong> <em>"{req.cancelamento?.motivo || req.motivo_cancelamento || req.motivoCancelamento || 'Sem justificativa informada'}"</em>
                      </div>
                    </div>
                  </div>
                )}

                <div className={styles.cardInfoRow}>
                  <div className={styles.cardInfoItem}>
                    <span className={styles.cardInfoLabel}>Origem:</span>
                    {(() => {
                      const orig = String(req.origem || '').toLowerCase();
                      const origCriacao = String(req.origemCriacao || '').toLowerCase();
                      const cat = String(req.categoriaCompra || '').toLowerCase();
                      const dep = String(req.departamento || req.centroCusto || '').toLowerCase();
                      const sol = String(req.solicitante || req.criadoPor || req.usuarioCriacao || '').toLowerCase();
                      const isDiretoria = orig === 'diretoria' || origCriacao === 'diretoria' || cat.includes('diretoria') || dep.includes('diretor') || sol.includes('diretor');
                      const isCompras = !isDiretoria && (orig === 'compras_diretoria' || orig === 'compras' || origCriacao === 'compras');
                      const corOrigem = isDiretoria ? '#8b5cf6' : isCompras ? '#3b82f6' : 'var(--cor-destaque)';
                      const textoOrigem = isDiretoria ? 'Diretoria' : isCompras ? 'Compras' : 'Reposição Almoxarifado';
                      return <strong style={{ color: corOrigem }}>{textoOrigem}</strong>;
                    })()}
                  </div>
                  {req.categoriaCompra && (
                    <div className={styles.cardInfoItem}>
                      <span className={styles.cardInfoLabel}>Categoria:</span>
                      <strong style={{ color: 'var(--cor-texto-principal)' }}>{req.categoriaCompra}</strong>
                    </div>
                  )}
                  {req.solicitante && (
                    <div className={styles.cardInfoItem}>
                      <span className={styles.cardInfoLabel}>Solicitante:</span>
                      <strong style={{ color: 'var(--cor-texto-principal)' }}>{req.solicitante}</strong>
                    </div>
                  )}
                  <div className={styles.cardInfoItem}>
                    <span className={styles.cardInfoLabel}>Criado por:</span>
                    <strong style={{ color: '#3b82f6' }}>{(() => {
                      const criador = limparNomeUsuario(req.usuarioCriacao || req.criadoPor);
                      return criador || (req.origem === 'compras_diretoria' ? 'Compras / Diretoria' : 'Almoxarifado');
                    })()}</strong>
                  </div>
                  {req.departamento && (
                    <div className={styles.cardInfoItem}>
                      <span className={styles.cardInfoLabel}>Destino:</span>
                      <strong style={{ color: 'var(--cor-texto-principal)' }}>{req.departamento}</strong>
                    </div>
                  )}
                  {req.urgencia && (
                    <div className={styles.cardInfoItem}>
                      <span className={styles.cardInfoLabel}>Prioridade:</span>
                      <strong style={{ color: req.urgencia === 'CRITICA' ? '#ef4444' : req.urgencia === 'URGENTE' ? '#f97316' : 'var(--cor-texto-principal)' }}>
                        {req.urgencia === 'CRITICA' ? 'Crítica' : req.urgencia === 'URGENTE' ? 'Urgente' : 'Normal'}
                      </strong>
                    </div>
                  )}
                  {req.sugestaoEntrega && (
                    <div className={styles.cardInfoItem}>
                      <span className={styles.cardInfoLabel}>Sugestão Entrega:</span>
                      <strong style={{ color: 'var(--cor-texto-principal)' }}>{new Date(req.sugestaoEntrega).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}</strong>
                    </div>
                  )}
                  {(req.observacoes || req.justificativa) && (
                    <div className={styles.cardInfoItem} style={{ width: '100%', whiteSpace: 'normal' }}>
                      <span className={styles.cardInfoLabel}>Obs:</span>
                      <em style={{ color: 'var(--cor-texto-principal)' }}>{req.observacoes || req.justificativa}</em>
                    </div>
                  )}
                </div>

                {/* Barra de Ações de Edição (apenas antes de ir para Concorrência) */}
                {podeEditar && req.eh_combustivel !== true && (
                  <div className={styles.cardItensEditBar}>
                    <span className={styles.cardItensEditTitle}>
                      Itens da Requisição ({totalItensReq}) — edição liberada antes da cotação
                    </span>
                    <div className={styles.cardItensEditButtons}>
                      <button
                        type="button"
                        className={styles.btnCardAddEstoque}
                        onClick={() => onAbrirAdicionarEstoque?.(req)}
                        title="Adicionar produto cadastrado no estoque a esta requisição"
                      >
                        <PlusCircle size={13} />
                        <span>+ Do Estoque</span>
                      </button>
                      <button
                        type="button"
                        className={styles.btnCardAddAvulso}
                        onClick={() => onAbrirAdicionarAvulso?.(req)}
                        title="Solicitar produto novo (fora do estoque) nesta requisição"
                      >
                        <PackagePlus size={13} />
                        <span>+ Produto Novo</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Tabela de Produtos da Requisição */}
                <table className={styles.cardItensTable}>
                  <thead>
                    <tr>
                      <th style={{ width: '24px', textAlign: 'center' }}>#</th>
                      <th style={{ width: '95px' }}>Código</th>
                      <th>Descrição do Material</th>
                      <th style={{ width: '80px', textAlign: 'center' }}>Setor</th>
                      <th style={{ width: '105px', textAlign: 'center' }}>Estoque Físico</th>
                      <th style={{ width: '85px', textAlign: 'center' }}>Qtd Pedida</th>
                      <th style={{ width: '140px' }}>Situação no Compras</th>
                      <th style={{ width: '135px', textAlign: 'center' }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(req.itens || []).map((item, idx) => {
                      const prodEstoque = (produtos || []).find(p => p.codigo === item.codigo);
                      const st = item.setor || (item.caracteristicas ? extrairSetor(item) : (prodEstoque ? extrairSetor(prodEstoque) : '-'));
                      const corSt = getCorSetor(st);

                      const qtdEstoque = prodEstoque ? Number(prodEstoque.quantidade_estoque || 0) : 0;
                      const estoqueMin = prodEstoque ? Number(prodEstoque.estoque_minimo || 0) : 0;
                      const temEstoqueInfo = Boolean(prodEstoque);
                      const falta = Math.max(0, estoqueMin - qtdEstoque);

                      const qtdOrig = item.quantidade_original !== undefined ? Number(item.quantidade_original) : Number(item.quantidade);

                      const codItemLimpo = String(item.codigo || '').trim().toLowerCase();
                      const outrasReqs = (requisicoes || []).filter(r =>
                        r.id !== req.id &&
                        r.status !== 'cancelado' &&
                        !String(r.status_compras || '').includes('cancel') &&
                        !String(r.status_compras || '').includes('recebid') &&
                        !String(r.status_compras || '').includes('entregu') &&
                        (r.itens || []).some(i => String(i.codigo || '').trim().toLowerCase() === codItemLimpo)
                      );
                      const qtdAtual = Number(item.quantidade);
                      const foiAlterado = qtdOrig !== qtdAtual;
                      const itemKey = obterChaveItem(item, idx);
                      const isEditingThis = podeEditar && editandoItem?.reqId === req.id && editandoItem?.itemKey === itemKey;
                      const isUnicoItem = totalItensReq <= 1;
                      const isRemovendoEste = removendoKey === `${req.id}_${itemKey}`;

                      return (
                        <tr key={item.codigo || `item_${idx}`}>
                          <td style={{ color: 'var(--cor-texto-secundario)', fontWeight: 600, textAlign: 'center' }}>
                            {idx + 1}
                          </td>
                          <td>
                            <span
                              className={styles.productCode}
                              style={{ cursor: 'pointer' }}
                              onClick={() => {
                                const prodRef = prodEstoque || {
                                  codigo: item.codigo,
                                  descricao: item.descricao,
                                  unidade: item.unidade || 'UN',
                                  quantidade_estoque: 0,
                                  estoque_minimo: 0,
                                  caracteristicas: item.caracteristicas || []
                                };
                                onVerHistorico(prodRef);
                              }}
                              title="Clique para ver o histórico e auditoria deste item"
                            >
                              <Box size={11} style={{ opacity: 0.7 }} /> {item.codigo || 'AVULSO'}
                            </span>
                          </td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                              <span style={{ fontWeight: 600, fontSize: '0.74rem', lineHeight: 1.2 }}>{formatarDescricaoLimpa(item.descricao)}</span>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                                {item.isAvulso && (
                                  <span style={{ fontSize: '0.62rem', background: 'rgba(239, 68, 68, 0.1)', color: 'var(--cor-erro)', padding: '1px 4px', borderRadius: '3px', fontWeight: 'bold' }}>
                                    NOVO
                                  </span>
                                )}
                                {(item.especificacao || item.observacao) && (
                                  <span style={{ fontSize: '0.67rem', color: 'var(--cor-texto-secundario)', fontStyle: 'italic' }}>
                                    Obs: {item.especificacao || item.observacao}
                                  </span>
                                )}
                                {outrasReqs.length > 0 && (
                                  <span
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '2px',
                                      backgroundColor: 'rgba(59, 130, 246, 0.1)',
                                      border: '1px solid rgba(59, 130, 246, 0.3)',
                                      color: '#3b82f6',
                                      borderRadius: '3px',
                                      padding: '0 4px',
                                      fontSize: '0.64rem',
                                      fontWeight: 600,
                                      cursor: 'pointer'
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const prodRef = prodEstoque || {
                                        codigo: item.codigo,
                                        descricao: item.descricao,
                                        unidade: item.unidade || 'UN',
                                        caracteristicas: item.caracteristicas || []
                                      };
                                      onVerHistorico(prodRef);
                                    }}
                                    title={`Este material também foi solicitado em outra(s) requisição(ões) ativa(s): ${outrasReqs.map(r => `#${r.id}`).join(' • ')}`}
                                  >
                                    <Layers size={9} /> Também na REQ {outrasReqs.map(r => `#${String(r.id).slice(-6)}`).join(', ')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            {st && st !== '-' ? (
                              <span
                                className={styles.setorBadge}
                                style={{ background: corSt.bg, border: `1px solid ${corSt.border}`, color: corSt.color, fontSize: '0.67rem', padding: '1px 5px' }}
                              >
                                <Tag size={9} /> {st}
                              </span>
                            ) : (
                              <span style={{ color: 'var(--cor-texto-secundario)', fontSize: '0.72rem' }}>-</span>
                            )}
                          </td>

                          {/* Estoque Físico e mini-gauge */}
                          <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                            {temEstoqueInfo ? (() => {
                              const pct = estoqueMin > 0 ? Math.min(100, Math.max(0, Math.round((qtdEstoque / estoqueMin) * 100))) : (qtdEstoque > 0 ? 100 : 0);
                              const corBarra = qtdEstoque <= 0 ? 'var(--cor-erro)' : pct < 50 ? '#f59e0b' : 'var(--cor-sucesso)';
                              return (
                                <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: '1px' }} title={`Estoque Físico: ${qtdEstoque} / Mínimo: ${estoqueMin} (${pct}%)`}>
                                  <strong style={{ color: qtdEstoque <= 0 ? 'var(--cor-erro)' : 'var(--cor-texto-principal)', fontSize: '0.74rem' }}>
                                    {qtdEstoque} {prodEstoque.unidade || item.unidade || 'UN'}
                                  </strong>
                                  {estoqueMin > 0 && (
                                    <div className={styles.gaugeBarTrack} style={{ maxWidth: '55px', height: '3px' }}>
                                      <div
                                        className={styles.gaugeBarProgress}
                                        style={{
                                          width: `${pct}%`,
                                          backgroundColor: corBarra
                                        }}
                                      />
                                    </div>
                                  )}
                                  <div style={{ display: 'inline-flex', gap: '4px', fontSize: '0.62rem', color: 'var(--cor-texto-secundario)' }}>
                                    <span>Mín: {estoqueMin}</span>
                                    {falta > 0 && <span style={{ color: 'var(--cor-erro)', fontWeight: 700 }}>+{falta}</span>}
                                  </div>
                                </div>
                              );
                            })() : (
                              <span style={{ fontSize: '0.68rem', color: 'var(--cor-texto-secundario)', fontStyle: 'italic' }}>
                                Item Avulso
                              </span>
                            )}
                          </td>

                          {/* Qtd Pedida */}
                          <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                            {isEditingThis ? (
                              <div className={styles.inlineEditQtdBox} onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="text"
                                  inputMode={permiteDecimais(item.unidade) ? 'decimal' : 'numeric'}
                                  className={styles.inputInlineQtdCard}
                                  value={editandoItem.valor}
                                  onChange={(e) => setEditandoItem(prev => prev ? { ...prev, valor: sanitizarTextoQuantidade(e.target.value) } : prev)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      salvarEdicaoInline();
                                    } else if (e.key === 'Escape') {
                                      e.preventDefault();
                                      cancelarEdicaoInline();
                                    }
                                  }}
                                  disabled={salvandoQtd}
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  className={styles.btnInlineQtdSave}
                                  title="Confirmar (Enter)"
                                  onClick={salvarEdicaoInline}
                                  disabled={salvandoQtd}
                                >
                                  <Check size={13} />
                                </button>
                                <button
                                  type="button"
                                  className={styles.btnInlineQtdCancel}
                                  title="Cancelar (Esc)"
                                  onClick={cancelarEdicaoInline}
                                  disabled={salvandoQtd}
                                >
                                  <X size={13} />
                                </button>
                              </div>
                            ) : foiAlterado ? (
                              <div
                                className={podeEditar ? styles.qtdCardClicavel : undefined}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '0.74rem' }}
                                title={podeEditar ? `Originalmente pedido: ${formatarQuantidadeComUnidade(qtdOrig, item.unidade)} • Clique para editar` : `Originalmente pedido: ${formatarQuantidadeComUnidade(qtdOrig, item.unidade)}`}
                                onClick={podeEditar ? () => iniciarEdicaoInline(req.id, item, idx) : undefined}
                              >
                                <span style={{ textDecoration: 'line-through', opacity: 0.55, fontSize: '0.66rem' }}>
                                  {formatarQuantidade(qtdOrig, item.unidade)}
                                </span>
                                <span style={{ fontSize: '0.65rem', opacity: 0.7 }}>➔</span>
                                <strong style={{ fontSize: '0.76rem' }}>{formatarQuantidadeComUnidade(qtdAtual, item.unidade)}</strong>
                                <span style={{ fontSize: '0.6rem', color: 'var(--cor-destaque)', fontWeight: 700 }}>
                                  (Ajustado)
                                </span>
                                {podeEditar && <Pencil size={11} className={styles.qtdCardPencilIcon} />}
                              </div>
                            ) : podeEditar ? (
                              <button
                                type="button"
                                className={styles.qtdCardClicavel}
                                onClick={() => iniciarEdicaoInline(req.id, item, idx)}
                                title="Clique para editar a quantidade solicitada"
                              >
                                <strong style={{ fontSize: '0.76rem' }}>{formatarQuantidadeComUnidade(qtdAtual, item.unidade)}</strong>
                                <Pencil size={11} className={styles.qtdCardPencilIcon} />
                              </button>
                            ) : (
                              <strong style={{ fontSize: '0.76rem' }}>{formatarQuantidadeComUnidade(qtdAtual, item.unidade)}</strong>
                            )}
                          </td>

                          {/* Situação no Compras */}
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <div className={styles.statusComprasContainer} style={{ minWidth: '135px' }}>
                              <span
                                className={styles.badgeEmCompra}
                                style={{
                                  borderColor: statusConf.corBorda,
                                  backgroundColor: statusConf.corBg,
                                  color: 'var(--cor-texto-principal)',
                                  fontSize: '0.67rem',
                                  padding: '1px 6px',
                                  gap: '4px',
                                  borderRadius: '4px'
                                }}
                                title={`${statusConf.label} • Requisição #${req.id}`}
                              >
                                <span
                                  style={{
                                    display: 'inline-block',
                                    width: '5px',
                                    height: '5px',
                                    borderRadius: '50%',
                                    backgroundColor: statusConf.corDot,
                                    flexShrink: 0
                                  }}
                                />
                                <ShoppingCart size={9} />
                                <span>{statusConf.label}</span>
                              </span>
                              <span className={styles.statusEtapaSub} style={{ fontSize: '0.63rem' }}>
                                Req #{String(req.id).slice(-8)}
                                {(() => {
                                  let numPed = req.pedido_compra_omie_numero;
                                  if (!numPed && Array.isArray(req.pedidos_omie) && req.pedidos_omie.length > 0) {
                                    numPed = req.pedidos_omie
                                      .map(p => (typeof p === 'object' && p !== null ? (p.numeroPedido || p.numero_pedido || p.numero || p.nCodPed) : p))
                                      .filter(Boolean)
                                      .join(', ');
                                  }
                                  return numPed ? ` • Pedido Omie #${numPed}` : '';
                                })()}
                              </span>
                            </div>
                          </td>

                          {/* Ações */}
                          <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '3px' }}>
                              {podeEditar && (
                                <>
                                  <button
                                    type="button"
                                    className={`${styles.btnCardItemEdit} ${isEditingThis ? styles.btnCardItemEditAtivo : ''}`}
                                    onClick={() => isEditingThis ? cancelarEdicaoInline() : iniciarEdicaoInline(req.id, item, idx)}
                                    title={isEditingThis ? 'Cancelar edição' : 'Editar quantidade'}
                                    disabled={salvandoQtd}
                                  >
                                    <Pencil size={11} />
                                  </button>
                                  <button
                                    type="button"
                                    className={styles.btnCardItemDelete}
                                    onClick={() => handleConfirmarRemocao(req, item, idx)}
                                    disabled={isUnicoItem || isRemovendoEste}
                                    title={
                                      isUnicoItem
                                        ? 'A requisição precisa ter pelo menos 1 item. Para excluir tudo, utilize "Cancelar Requisição".'
                                        : 'Excluir este produto da requisição'
                                    }
                                  >
                                    <Trash2 size={11} />
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                className={styles.btnHistoricoItem}
                                style={{ padding: '2px 5px', fontSize: '0.67rem', whiteSpace: 'nowrap' }}
                                onClick={() => {
                                  const prodRef = prodEstoque || {
                                    codigo: item.codigo,
                                    descricao: item.descricao,
                                    unidade: item.unidade || 'UN',
                                    quantidade_estoque: 0,
                                    estoque_minimo: 0,
                                    caracteristicas: item.caracteristicas || []
                                  };
                                  onVerHistorico(prodRef);
                                }}
                                title="Ver histórico e auditoria de compras desta peça"
                              >
                                <History size={10} />
                                <span>Histórico</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {/* Ações do Card */}
                {podeCancelar && (
                  <div className={styles.cardFooterActions}>
                    <button
                      type="button"
                      className={styles.btnCancelarCard}
                      onClick={() => onCancelarRequisicao(req)}
                      title="Cancelar esta requisição inteira no Compras"
                    >
                      <Trash2 size={12} />
                      <span>Cancelar Requisição #{String(req.id).slice(-6)}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export { CardsRequisicoesAlmox };
export default CardsRequisicoesAlmox;

