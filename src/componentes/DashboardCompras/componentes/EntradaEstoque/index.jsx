import React, { useState, useEffect } from 'react';
import { PackagePlus, Truck, FileText, ChevronDown, ChevronRight, Save, AlertCircle, CheckCircle2, PlusCircle, Link, Ban, X, Building2, Clock, Check, PackageSearch, AlertTriangle, User, RefreshCw, RotateCcw } from 'lucide-react';
import styles from './EntradaEstoque.module.css';
import CabecalhoCardRequisicao, { limparNomeUsuario } from '../CabecalhoCardRequisicao/CabecalhoCardRequisicao';
import { formatarQuantidadeComUnidade } from '../../../../utils/classificadorUnidades';
import useFiltroCompras from '../../../../hooks/useFiltroCompras';

const EntradaEstoque = ({ setView, filtros, onAtualizarContadores }) => {
  const [requisicoes, setRequisicoes] = useState([]);
  const [requisicoesAguardando, setRequisicoesAguardando] = useState([]);
  const [requisicoesEntregues, setRequisicoesEntregues] = useState([]);
  const [abaAtiva, setAbaAtiva] = useState('pendentes'); // 'pendentes' | 'recebidos'
  const [fornecedores, setFornecedores] = useState([]);
  const [produtos, setProdutos] = useState([]);

  // Lista base ativa para apuração dos contadores (memoizada para evitar loops de renderização)
  const listaAtiva = React.useMemo(() => {
    return abaAtiva === 'pendentes' ? [...requisicoes, ...requisicoesAguardando] : requisicoesEntregues;
  }, [abaAtiva, requisicoes, requisicoesAguardando, requisicoesEntregues]);
  useFiltroCompras(listaAtiva, filtros, onAtualizarContadores);

  const requisicoesFiltradas = useFiltroCompras(requisicoes, filtros);
  const requisicoesAguardandoFiltradas = useFiltroCompras(requisicoesAguardando, filtros);
  const requisicoesEntreguesFiltradas = useFiltroCompras(requisicoesEntregues, filtros);
  const [loading, setLoading] = useState(true);
  const [expandido, setExpandido] = useState(null);
  const [mapeamentos, setMapeamentos] = useState({}); // { reqId: { itemCodigoNaNota: 'novo' | 'ignorar' | 'PRD123' } }
  const [concluindo, setConcluindo] = useState(false);
  const [liberandoId, setLiberandoId] = useState(null);
  const [reenviandoOmieId, setReenviandoOmieId] = useState(null);
  const [voltandoComprasId, setVoltandoComprasId] = useState(null);
  const [modalVoltarComprasReq, setModalVoltarComprasReq] = useState(null);

  useEffect(() => {
    fetchDados();
    const timer = setInterval(() => {
      fetchDados();
    }, 4000);
    return () => clearInterval(timer);
  }, []);

  const fetchDados = async () => {
    try {
      const [resReq, resForn, resProd] = await Promise.all([
        fetch('/api/requisicoes'),
        fetch('/api/fornecedores'),
        fetch('/api/produtos')
      ]);
      const dataReq = await resReq.json();
      const dataForn = await resForn.json();
      const dataProd = await resProd.json();

      // Filtrar requisições:
      // reqsValidas: Pendentes de entrada (fechadas pelo compras e aguardando conferência do almoxarifado)
      const reqsValidas = dataReq.filter(r =>
        r.status_compras === 'concluido' &&
        !r.dataRecebimentoFisico &&
        !r.recebimentoFisico
      );
      const reqsAguardando = dataReq.filter(r => r.status_compras === 'aguardando_nfe');
      // reqsEntregues: Recebidas no Almoxarifado (completas, uso/consumo OU parciais com falta física)
      const reqsEntregues = dataReq.filter(r =>
        r.status_compras === 'entregue' ||
        r.status_compras === 'entregue_parcial' ||
        r.status_compras === 'entregue_consumo' ||
        Boolean(r.divergencia) ||
        Boolean(r.recebimentoFisico) ||
        Boolean(r.dataRecebimentoFisico)
      );
      setRequisicoesAguardando(reqsAguardando);
      setRequisicoesEntregues(reqsEntregues);

      // Helper para extrair todos os itens consolidados (suporta Compra Mista com múltiplos pedidos Omie)
      const extrairItensBrutosReq = (req) => {
        if (Array.isArray(req.pedidos_omie) && req.pedidos_omie.length > 0) {
          const acumulados = [];
          req.pedidos_omie.forEach(p => {
            const lista = p.nota_fiscal_vinculada?.itens || p.itens || [];
            lista.forEach(it => acumulados.push(it));
          });
          if (acumulados.length > 0) return acumulados;
        }
        return req.nota_fiscal_vinculada?.itens || req.itens || [];
      };

      // Sincronização Inteligente com Blindagem de Edição do Usuário
      setMapeamentos(prev => {
        const novoMap = { ...prev };
        reqsValidas.forEach(req => {
          // Se a requisição ainda não existe no estado local:
          if (!novoMap[req.id]) {
            // Se já tem mapeamento salvo no banco, inicializa com ele
            if (req.mapeamento_nfe && Object.keys(req.mapeamento_nfe).length > 0) {
              novoMap[req.id] = { ...req.mapeamento_nfe };
              return;
            }
            novoMap[req.id] = {};
          }

          const rawItens = extrairItensBrutosReq(req);
          const itensNfe = rawItens.map((i, idx) => {
            const codReal = (i.codigo && i.codigo !== 'PRD001') ? i.codigo : (i.codigo_item && i.codigo_item !== 'PRD001' ? i.codigo_item : '');
            const keyItem = codReal || `ITEM_${idx + 1}`;
            return {
              codigo: codReal,
              itemKey: keyItem,
              descricao: i.descricao || 'Item do Pedido',
              quantidade: Number(i.quantidade) || 1,
              valorUnitario: Number(i.valor_unitario || i.valorUnitario) || 0,
              isItemNovo: Boolean(i.isItemNovo),
              isUsoConsumo: Boolean(i.isUsoConsumo || req.categoriaCompra === 'Compra de Material Para Uso e Consumo'),
              aguardaPrdEntrada: Boolean(i.aguardaPrdEntrada)
            };
          });

          itensNfe.forEach(itemNf => {
            const itemChave = itemNf.itemKey || itemNf.codigo;
            // Se o item já possui decisão/chave no estado (inclusive '' quando o usuário clicou em 'Alterar'),
            // NUNCA sobrescrever! A decisão do usuário tem prioridade absoluta sobre a automação.
            if (novoMap[req.id] && Object.prototype.hasOwnProperty.call(novoMap[req.id], itemChave)) {
              return;
            }

            // 1. Se for Uso e Consumo: Padrão inteligente é não entrar no estoque físico
            if (itemNf.isUsoConsumo || req.categoriaCompra === 'Compra de Material Para Uso e Consumo') {
              novoMap[req.id][itemChave] = 'ignorar';
              return;
            }

            // 2. Se o item já existir no catálogo Omie (pelo código ou descrição exata com blindagem numérica)
            const codNfLimpo = itemNf.codigo ? String(itemNf.codigo).trim().toLowerCase() : '';
            const descNfLimpa = itemNf.descricao ? String(itemNf.descricao).trim().toLowerCase() : '';

            const produtoExiste = dataProd.find(p => {
              if (!p) return false;
              const codProdLimpo = p.codigo ? String(p.codigo).trim().toLowerCase() : '';
              const descProdLimpa = p.descricao ? String(p.descricao).trim().toLowerCase() : '';
              if (descNfLimpa && descProdLimpa && descProdLimpa === descNfLimpa) return true;
              if (codNfLimpo && codProdLimpo && codProdLimpo === codNfLimpo) {
                return !itemNf.isItemNovo || !descProdLimpa || descProdLimpa === descNfLimpa;
              }
              return false;
            });
            if (produtoExiste) {
              novoMap[req.id][itemChave] = produtoExiste.codigo;
              return;
            }

            // 3. Se o item veio com PRD designado na requisição (ex: PRD11567)
            if (itemNf.codigo && String(itemNf.codigo).startsWith('PRD')) {
              novoMap[req.id][itemChave] = `NOVO:${itemNf.descricao}`;
              return;
            }

            // 4. Se o item for novo sem PRD (para gerar PRD na entrada)
            if (itemNf.isItemNovo || itemNf.aguardaPrdEntrada) {
              novoMap[req.id][itemChave] = `NOVO:${itemNf.descricao}`;
              return;
            }
          });
        });
        return novoMap;
      });

      setRequisicoes(reqsValidas);
      setFornecedores(dataForn);
      setProdutos(dataProd);
      setLoading(false);
    } catch (error) {
      console.error('Erro ao buscar dados:', error);
      setLoading(false);
    }
  };

  const getNomeFornecedor = (id) => {
    const f = fornecedores.find(f => String(f.codigo_cliente_omie) === String(id));
    if (!f) return 'Fornecedor Desconhecido';
    return f.nome_fantasia || f.razao_social || 'Fornecedor Sem Nome';
  };

  const handleMapeamentoChange = (reqId, itemChave, valor) => {
    setMapeamentos(prev => ({
      ...prev,
      [reqId]: {
        ...(prev[reqId] || {}),
        [itemChave]: valor
      }
    }));
  };

  const isTudoMapeado = (reqId, itensNfe) => {
    const maps = mapeamentos[reqId] || {};
    // Verifica se todos os itens da nota têm uma decisão tomada
    return itensNfe.every(item => Boolean(maps[item.itemKey] || maps[item.codigo]));
  };

  const handleLiberarEntrada = async (reqId) => {
    setLiberandoId(reqId);
    try {
      const response = await fetch(`/api/requisicoes/${reqId}/simular-nfe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      if (!response.ok) {
        const errSim = await response.json().catch(() => ({}));
        if (response.status === 400) {
          throw new Error(errSim.message || 'Pedido pendente de sincronização com a Omie.');
        }
        const resAvancar = await fetch(`/api/requisicoes/${reqId}/avancar-etapa`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ novoStatus: 'concluido' })
        });
        if (!resAvancar.ok) {
          const errAvancar = await resAvancar.json().catch(() => ({}));
          throw new Error(errAvancar.message || 'Falha ao liberar entrada.');
        }
      }
      window.dispatchEvent(new CustomEvent('compras_contadores_atualizados'));
      alert('NF-e vinculada com sucesso! O pedido agora está disponível para conferência de estoque abaixo.');
      fetchDados();
    } catch (error) {
      console.error(error);
      alert(error.message || 'Erro ao liberar entrada do pedido.');
    } finally {
      setLiberandoId(null);
    }
  };

  const handleSincronizarOmieEntrada = async (reqId) => {
    if (reenviandoOmieId) return;
    setReenviandoOmieId(reqId);
    try {
      const res = await fetch(`/api/requisicoes/${reqId}/reenviar-omie`, {
        method: 'POST'
      });
      const data = await res.json().catch(() => ({}));
      await fetchDados();
      window.dispatchEvent(new CustomEvent('compras_contadores_atualizados'));
      if (!res.ok || data.erro) {
        throw new Error(data.message || 'Falha ao sincronizar pedido na Omie.');
      }
      alert(data.message || 'Pedido sincronizado com sucesso na Omie!');
    } catch (error) {
      alert('Não foi possível sincronizar o pedido na Omie:\n\n' + error.message);
    } finally {
      setReenviandoOmieId(null);
    }
  };

  const handleConfirmarVoltarCompras = async () => {
    if (!modalVoltarComprasReq || voltandoComprasId) return;
    const reqAlvo = modalVoltarComprasReq;
    setVoltandoComprasId(reqAlvo.id);
    try {
      const res = await fetch(`/api/requisicoes/${reqAlvo.id}/voltar-compras`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          motivo: 'Retornado da Entrada no Estoque para Compras pelo comprador/almoxarife.'
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || 'Falha ao retornar requisição para Compras.');
      }
      setModalVoltarComprasReq(null);
      await fetchDados();
      window.dispatchEvent(new CustomEvent('compras_contadores_atualizados'));
      alert(data.message || 'Requisição retornada para Compras / Pedidos com sucesso!');
      if (setView) {
        setView('compras');
      }
    } catch (error) {
      alert('Erro ao retornar para Compras:\n\n' + error.message);
    } finally {
      setVoltandoComprasId(null);
    }
  };

  const handleConcluirRecebimento = async (req) => {
    setConcluindo(true);
    try {
      const maps = mapeamentos[req.id] || {};

      // Se a requisição ainda não tem nota_fiscal_vinculada salva nos pedidos, persiste antes via PUT
      if (!req.pedidos_omie?.some(p => p.nota_fiscal_vinculada)) {
        const pedidosAtualizados = (req.pedidos_omie && req.pedidos_omie.length > 0 ? req.pedidos_omie : [{}]).map(p => {
          const fornId = p.fornecedorId || req.itens?.[0]?.cotacoes?.[0]?.fornecedorId;
          const fornObj = fornecedores.find(f => String(f.codigo_cliente_omie) === String(fornId));
          const chaveBruta = req.chaveNfe || req.nota_fiscal_vinculada?.chaveAcesso || '';
          const chaveLimpa = chaveBruta && !chaveBruta.startsWith('352609') ? chaveBruta : '';
          return {
            ...p,
            fornecedorId: fornId,
            valorTotal: p.valorTotal || req.itens?.reduce((acc, i) => acc + (Number(i.quantidade) * Number(i.valor_unitario || 0)), 0) || 0,
            nota_fiscal_vinculada: req.nota_fiscal_vinculada ? {
              ...req.nota_fiscal_vinculada,
              chaveAcesso: chaveLimpa
            } : {
              chaveAcesso: chaveLimpa,
              numeroNF: req.nota_fiscal || '',
              emitente: {
                nome: getNomeFornecedor(fornId) || 'Fornecedor',
                cnpj_cpf: fornObj?.cnpj_cpf || 'Não informado'
              },
              dataEmissao: req.dataCriacao || new Date().toISOString(),
              valorTotal: p.valorTotal || req.itens?.reduce((acc, i) => acc + (Number(i.quantidade) * Number(i.valor_unitario || 0)), 0) || 0,
              itens: (p.itens || req.itens || []).map(i => ({
                codigo: i.codigo || i.codigo_item || 'PRD001',
                descricao: i.descricao || 'Item do Pedido',
                quantidade: Number(i.quantidade) || 1,
                valorUnitario: Number(i.valor_unitario) || 0,
                valorTotal: (Number(i.quantidade) || 1) * (Number(i.valor_unitario) || 0)
              })),
              status: 'recebida'
            }
          };
        });

        await fetch(`/api/requisicoes/${req.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pedidos_omie: pedidosAtualizados })
        });
      }

      const res = await fetch(`/api/estoque/receber-nota/${req.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mapeamentoItens: maps })
      });

      if (!res.ok) throw new Error('Falha no recebimento');

      alert('Mapeamento salvo com sucesso! Ordem de Recebimento enviada para o Almoxarifado.\n\nO Almoxarife já pode conferir e receber fisicamente no módulo Almoxarifado > Recebimento.');
      // Atualiza o estado da requisição localmente para mostrar a badge, mas não remove da tela
      setRequisicoes(requisicoes.map(r => r.id === req.id ? { ...r, mapeamento_concluido: true, mapeamento_nfe: maps } : r));
      if (expandido === req.id) setExpandido(null);
    } catch (error) {
      console.error(error);
      alert('Erro ao processar recebimento no estoque.');
    } finally {
      setConcluindo(false);
    }
  };

  if (loading) {
    return <div className={styles.loading}>Buscando notas pareadas prontas para recebimento...</div>;
  }

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.headerTitle}>
          <div className={styles.iconHighlight}>
            <PackagePlus size={28} />
          </div>
          <div>
            <h2>Entrada no Estoque</h2>
            <p>Recebimento físico de mercadorias via NF-e</p>
          </div>
        </div>
      </header>

      {/* Banner de alerta se houver divergência pendente no Almoxarifado */}
      {requisicoesEntregues.some(r => r.divergencia && r.divergencia.status === 'pendente_compras') && (
        <div style={{
          background: 'rgba(239, 68, 68, 0.08)',
          border: '1px solid rgba(239, 68, 68, 0.3)',
          borderLeft: '4px solid var(--cor-erro)',
          borderRadius: '8px',
          padding: '14px 18px',
          marginBottom: '20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <AlertCircle size={22} color="var(--cor-erro)" />
            <div>
              <strong style={{ color: 'var(--cor-erro)', fontSize: '0.95rem' }}>
                Atenção Compras: O Almoxarifado reportou entrega com falta física!
              </strong>
              <p style={{ margin: '2px 0 0 0', color: 'var(--cor-texto-secundario)', fontSize: '0.85rem' }}>
                Existem pedidos recebidos parcialmente que precisam da sua decisão comercial (abatimento no boleto ou nota de devolução).
              </p>
            </div>
          </div>
          {setView && (
            <button
              type="button"
              onClick={() => setView('divergencias')}
              style={{
                background: 'var(--cor-erro)',
                color: 'var(--cor-texto-inverso)',
                border: 'none',
                padding: '8px 16px',
                borderRadius: '6px',
                fontWeight: 'bold',
                fontSize: '0.85rem',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              Resolver na Central de Divergências →
            </button>
          )}
        </div>
      )}

      {/* ABAS DE NAVEGAÇÃO DA ENTRADA */}
      <div className={styles.tabsContainer}>
        <button
          type="button"
          className={`${styles.tabBtn} ${abaAtiva === 'pendentes' ? styles.tabBtnActive : ''}`}
          onClick={() => setAbaAtiva('pendentes')}
        >
          <PackagePlus size={15} />
          <span>Pendentes de Entrada ({requisicoes.length})</span>
        </button>
        <button
          type="button"
          className={`${styles.tabBtn} ${abaAtiva === 'recebidos' ? styles.tabBtnActive : ''}`}
          onClick={() => setAbaAtiva('recebidos')}
        >
          <CheckCircle2 size={15} color={abaAtiva === 'recebidos' ? 'var(--cor-sucesso)' : undefined} />
          <span>Recebidos no Almoxarifado ({requisicoesEntregues.length})</span>
        </button>
      </div>

      {abaAtiva === 'pendentes' && (
        <>
          {requisicoesAguardando.length > 0 && (
            <div className={styles.bannerAguardando}>
              <div className={styles.bannerAguardandoHeader}>
                <div className={styles.bannerAguardandoTitulo}>
                  <Clock size={20} color="#f59e0b" />
                  <strong>{requisicoesAguardando.length} pedido(s) aguardando faturamento / NF-e na etapa anterior</strong>
                </div>
                {setView && (
                  <button
                    type="button"
                    onClick={() => setView('compras')}
                    className={styles.btnIrAguardando}
                  >
                    Ver Pedidos em Compras →
                  </button>
                )}
              </div>
              <p className={styles.bannerAguardandoSub}>
                Estes pedidos foram fechados em Compras. Se a mercadoria já chegou ou se deseja liberar a conferência de estoque agora, clique em <strong>Liberar Entrada Agora</strong>:
              </p>
              <div className={styles.bannerAguardandoLista}>
                {requisicoesAguardandoFiltradas.map(reqAguardando => (
                  <div key={reqAguardando.id} className={styles.bannerAguardandoItem}>
                    <div className={styles.bannerAguardandoInfo}>
                      <span className={styles.bannerBadgeId}>#{reqAguardando.id.split('-')[0]}</span>
                      <span className={styles.bannerItemDesc}>
                        {reqAguardando.itens?.[0]?.descricao || 'Item do Pedido'}
                        {reqAguardando.itens?.length > 1 ? ` (+${reqAguardando.itens.length - 1} itens)` : ''}
                      </span>
                      <span className={styles.bannerProjeto}>
                        Obra/Destino: {reqAguardando.projetoDestino || reqAguardando.projeto || 'Almoxarifado'}
                      </span>
                      <span className={styles.bannerCriadoPor}>
                        <User size={12} style={{ color: 'var(--cor-destaque)', flexShrink: 0 }} />
                        Criado por: <strong>{limparNomeUsuario(reqAguardando.solicitante || reqAguardando.criadoPor || reqAguardando.usuarioCriacao || reqAguardando.usuario || 'Almoxarifado')}</strong>
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleLiberarEntrada(reqAguardando.id)}
                      disabled={liberandoId === reqAguardando.id}
                      className={styles.btnLiberarEntrada}
                      title="Vincular NF-e e disponibilizar imediatamente para conferência nesta tela"
                    >
                      <PackagePlus size={16} />
                      {liberandoId === reqAguardando.id ? 'Liberando...' : 'Liberar Entrada Agora'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {requisicoesFiltradas.length === 0 ? (
            <div className={styles.empty}>
              <CheckCircle2 size={48} color="var(--cor-sucesso)" style={{ marginBottom: '16px' }} />
              <h3>Estoque em dia!</h3>
              <p>
                {requisicoes.length === 0
                  ? 'Nenhuma nota fiscal pendente de entrada.'
                  : 'Nenhum pedido pendente corresponde aos filtros de origem ou data selecionados.'}
              </p>
              {requisicoesEntregues.length > 0 && (
                <button
                  type="button"
                  onClick={() => setAbaAtiva('recebidos')}
                  className={styles.btnVerRecebidos}
                >
                  Ver {requisicoesEntregues.length} pedido(s) já recebidos no Almoxarifado →
                </button>
              )}
            </div>
          ) : (
            <div className={styles.lista}>
              {requisicoesFiltradas.map(req => {
                const isExpanded = expandido === req.id;
                // Pegar a nota vinculada (consolidando múltiplos pedidos em caso de Compra Mista)
                const pedidosOmieLista = Array.isArray(req.pedidos_omie) ? req.pedidos_omie : [];
                const pedidoComNota = pedidosOmieLista.find(p => p.nota_fiscal_vinculada);
                const pedidoPrincipal = pedidoComNota || pedidosOmieLista[0];
                const fornId = pedidoPrincipal?.fornecedorId || req.itens?.[0]?.cotacoes?.[0]?.fornecedorId;
                const nomesFornecedores = pedidosOmieLista.length > 1
                  ? [...new Set(pedidosOmieLista.map(p => getNomeFornecedor(p.fornecedorId)).filter(Boolean))].join(', ')
                  : (getNomeFornecedor(fornId) || 'Fornecedor');
                const fornNome = nomesFornecedores || 'Fornecedor';
                const fornObj = fornecedores.find(f => String(f.codigo_cliente_omie) === String(fornId));
                const chaveBruta = req.chaveNfe || pedidoPrincipal?.chaveNfe || req.nota_fiscal_vinculada?.chaveAcesso || '';
                const chaveReal = chaveBruta && !chaveBruta.startsWith('352609') ? chaveBruta : '';

                const itensConsolidadosPedidos = (() => {
                  if (pedidosOmieLista.length > 0) {
                    const acumulados = [];
                    pedidosOmieLista.forEach(p => {
                      const lista = p.nota_fiscal_vinculada?.itens || p.itens || [];
                      lista.forEach(it => acumulados.push(it));
                    });
                    if (acumulados.length > 0) return acumulados;
                  }
                  return req.nota_fiscal_vinculada?.itens || req.itens || [];
                })();

                const valorTotalConsolidado = pedidosOmieLista.length > 1
                  ? pedidosOmieLista.reduce((acc, p) => acc + Number(p.nota_fiscal_vinculada?.valorTotal || p.valorTotal || 0), 0)
                  : (pedidoComNota?.nota_fiscal_vinculada?.valorTotal || req.nota_fiscal_vinculada?.valorTotal || pedidoPrincipal?.valorTotal || req.itens?.reduce((acc, i) => acc + (Number(i.quantidade) * Number(i.valor_unitario || 0)), 0) || 0);

                const notaBase = pedidoComNota?.nota_fiscal_vinculada || req.nota_fiscal_vinculada;
                const nota = {
                  ...(notaBase || {}),
                  chaveAcesso: (notaBase?.chaveAcesso && !notaBase.chaveAcesso.startsWith('352609')) ? notaBase.chaveAcesso : chaveReal,
                  numeroNF: notaBase?.numeroNF || req.nota_fiscal || pedidoPrincipal?.numeroNF || '',
                  emitente: {
                    nome: pedidosOmieLista.length > 1 ? fornNome : (notaBase?.emitente?.nome || fornNome),
                    cnpj_cpf: notaBase?.emitente?.cnpj_cpf || fornObj?.cnpj_cpf || 'Não informado'
                  },
                  dataEmissao: notaBase?.dataEmissao || req.dataCriacao || new Date().toISOString(),
                  valorTotal: valorTotalConsolidado,
                  itens: itensConsolidadosPedidos.map((i, idx) => {
                    const codReal = (i.codigo && i.codigo !== 'PRD001') ? i.codigo : (i.codigo_item && i.codigo_item !== 'PRD001' ? i.codigo_item : '');
                    return {
                      ...i,
                      codigo: codReal,
                      itemKey: i.itemKey || codReal || `ITEM_${idx + 1}`,
                      descricao: i.descricao || 'Item do Pedido',
                      quantidade: Number(i.quantidade) || 1,
                      valorUnitario: Number(i.valor_unitario || i.valorUnitario) || 0,
                      valorTotal: (Number(i.quantidade) || 1) * (Number(i.valor_unitario || i.valorUnitario) || 0),
                      isItemNovo: Boolean(i.isItemNovo),
                      isUsoConsumo: Boolean(i.isUsoConsumo || req.categoriaCompra === 'Compra de Material Para Uso e Consumo'),
                      aguardaPrdEntrada: Boolean(i.aguardaPrdEntrada)
                    };
                  })
                };

                const itensNfe = (nota.itens || []).map((it, idx) => {
                  const codReal = (it.codigo && it.codigo !== 'PRD001') ? it.codigo : '';
                  return {
                    ...it,
                    codigo: codReal,
                    itemKey: it.itemKey || codReal || `ITEM_${idx + 1}`,
                    isUsoConsumo: Boolean(it.isUsoConsumo || req.categoriaCompra === 'Compra de Material Para Uso e Consumo')
                  };
                });
                const tudoMapeado = isTudoMapeado(req.id, itensNfe);

                const temChaveReal = nota.chaveAcesso && !nota.chaveAcesso.startsWith('352609');
                const displayNF = temChaveReal && nota.chaveAcesso.length === 44
                  ? String(parseInt(nota.chaveAcesso.substring(25, 34), 10))
                  : (nota.numeroNF || req.nota_fiscal || `PED-${String(req.id).slice(-6)}`);

                const pedidosOmieValidos = (req.pedidos_omie || []).filter(
                  p => p.numeroPedido &&
                       !String(p.numeroPedido).toUpperCase().startsWith('ERRO') &&
                       !String(p.numeroPedido).toUpperCase().startsWith('PED-') &&
                       p.resultado_omie?.erro !== true &&
                       p.erro !== true
                );
                const pedidosInvalidosOmie = (req.pedidos_omie || []).filter(
                  p => !p.numeroPedido ||
                       String(p.numeroPedido).trim() === '' ||
                       String(p.numeroPedido).toUpperCase().startsWith('ERRO') ||
                       String(p.numeroPedido).toUpperCase().startsWith('PED-') ||
                       p.resultado_omie?.erro === true ||
                       p.erro === true
                );
                const temErroOmie = pedidosOmieLista.length === 0 || pedidosInvalidosOmie.length > 0;
                const motivosErroOmie = pedidosOmieLista.length === 0
                  ? ['Nenhum pedido Omie vinculado a esta requisição.']
                  : pedidosInvalidosOmie.map(p => {
                      const nomeF = getNomeFornecedor(p.fornecedorId);
                      const msg = p.motivoErro || p.resultado_omie?.mensagem || 'Pedido sem número Omie válido.';
                      return `${nomeF} (${p.numeroPedido || 'Sem código'}): ${msg}`;
                    });
                const numeroPedidoOmie = pedidosOmieValidos.length > 0
                  ? pedidosOmieValidos.map(p => String(p.numeroPedido).startsWith('Nº') ? p.numeroPedido : `Nº ${p.numeroPedido}`).join(', ')
                  : null;
                const primeiroPedidoOmie = pedidosOmieValidos[0];

                return (
                  <div key={req.id} className={`${styles.card} ${isExpanded ? styles.expanded : ''} ${temErroOmie ? styles.cardComErroOmie : ''}`}>

                    <CabecalhoCardRequisicao
                      req={req}
                      onClickHeader={() => setExpandido(isExpanded ? null : req.id)}
                      chipsAdicionais={
                        <>
                          {numeroPedidoOmie && (
                            <span className={styles.reqChip || ''} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.76rem', color: '#10b981', background: 'rgba(16, 185, 129, 0.12)', padding: '2px 8px', borderRadius: '5px', border: '1px solid rgba(16, 185, 129, 0.3)' }} title="Pedido Oficial Omie">
                              <CheckCircle2 size={12} style={{ color: '#10b981' }} />
                              <span>Pedido Omie: <strong style={{ color: '#10b981' }}>{numeroPedidoOmie}</strong></span>
                            </span>
                          )}
                          {temErroOmie && (
                            <span className={styles.reqChip || ''} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.76rem', color: 'var(--cor-erro)', background: 'rgba(239, 68, 68, 0.12)', padding: '2px 8px', borderRadius: '5px', border: '1px solid rgba(239, 68, 68, 0.35)' }} title="Pedido pendente de sincronização na Omie">
                              <AlertTriangle size={12} style={{ color: 'var(--cor-erro)' }} />
                              <span>Omie: <strong style={{ color: 'var(--cor-erro)' }}>{pedidosInvalidosOmie[0]?.numeroPedido || 'Sincronização Pendente'}</strong></span>
                            </span>
                          )}
                          {temChaveReal && (
                            <span className={styles.reqChip || ''} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.76rem', color: 'var(--cor-texto-secundario)', background: 'var(--cor-fundo-sutil)', padding: '2px 8px', borderRadius: '5px', border: '1px solid var(--cor-borda-cartao)' }} title="Nota Fiscal Eletrônica">
                              <FileText size={12} style={{ color: 'var(--cor-destaque)' }} />
                              <span>NF-e: <strong style={{ color: 'var(--cor-texto-principal)' }}>Nº {displayNF}</strong></span>
                            </span>
                          )}
                          {nota?.emitente?.nome && (
                            <span className={styles.reqChip || ''} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.76rem', color: 'var(--cor-texto-secundario)', background: 'var(--cor-fundo-sutil)', padding: '2px 8px', borderRadius: '5px', border: '1px solid var(--cor-borda-cartao)' }} title="Fornecedor da Nota">
                              <Building2 size={12} style={{ color: '#3b82f6' }} />
                              <span>Fornec.: <strong style={{ color: 'var(--cor-texto-principal)' }}>{nota.emitente.nome}</strong></span>
                            </span>
                          )}
                          {Boolean(nota?.valorTotal) && (
                            <span className={styles.reqChip || ''} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.76rem', color: 'var(--cor-texto-secundario)', background: 'var(--cor-fundo-sutil)', padding: '2px 8px', borderRadius: '5px', border: '1px solid var(--cor-borda-cartao)' }} title="Valor Total da Nota">
                              <span style={{ color: 'var(--cor-sucesso)', fontWeight: 'bold' }}>
                                {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(nota.valorTotal)}
                              </span>
                            </span>
                          )}
                        </>
                      }
                      badgeExtra={
                        temErroOmie ? (
                          <span className={`${styles.badgeStatus} ${styles.badgeErroOmieStatus}`}>
                            <AlertTriangle size={14} /> Erro Sincronização Omie
                          </span>
                        ) : req.mapeamento_concluido ? (
                          <span className={`${styles.badgeStatus} ${styles.badgeWaiting}`}>
                            <Clock size={13} /> Aguardando Almoxarifado
                          </span>
                        ) : (
                          <span className={`${styles.badgeStatus} ${styles.badgePending}`}>
                            <Truck size={14} strokeWidth={2.5} /> Mapeamento Pendente
                          </span>
                        )
                      }
                      acoesDireita={isExpanded ? <ChevronDown size={20} color="var(--cor-texto-secundario)" /> : <ChevronRight size={20} color="var(--cor-texto-secundario)" />}
                    />

                    {temErroOmie && (
                      <div className={styles.painelRecuperacaoOmie}>
                        <div className={styles.painelRecuperacaoTexto}>
                          <AlertTriangle size={18} color="var(--cor-erro)" style={{ flexShrink: 0, marginTop: '2px' }} />
                          <div>
                            <strong className={styles.painelRecuperacaoTitulo}>
                              Pedido sem sincronização concluída na Omie
                            </strong>
                            <p className={styles.painelRecuperacaoMotivo}>
                              {motivosErroOmie.join(' | ')}
                            </p>
                          </div>
                        </div>
                        <div className={styles.painelRecuperacaoBotoes}>
                          <button
                            type="button"
                            onClick={() => handleSincronizarOmieEntrada(req.id)}
                            disabled={reenviandoOmieId === req.id || voltandoComprasId === req.id}
                            className={styles.btnSincronizarOmieEntrada}
                            title="Reenviar pedido pendente para a Omie"
                          >
                            <RefreshCw size={14} className={reenviandoOmieId === req.id ? styles.spin : ''} />
                            <span>{reenviandoOmieId === req.id ? 'Sincronizando com Omie...' : 'Sincronizar com Omie'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setModalVoltarComprasReq(req)}
                            disabled={voltandoComprasId === req.id || reenviandoOmieId === req.id}
                            className={styles.btnVoltarCompras}
                            title="Retornar esta requisição para a tela de Compras / Pedidos"
                          >
                            <RotateCcw size={14} />
                            <span>Voltar para Compras</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {isExpanded && (
                      <div className={styles.cardBody}>

                        <div className={styles.tableWrapperArea}>
                          <div className={styles.instructionText}>
                            <PackagePlus size={16} color="var(--cor-destaque)" />
                            <span style={{ fontWeight: 600 }}>
                              Selecione ou digite abaixo como deseja direcionar cada item para o estoque:
                            </span>
                            {primeiroPedidoOmie?.nCodPed && (
                              <span style={{ marginLeft: 'auto', fontSize: '0.78rem', color: 'var(--cor-texto-secundario)' }}>
                                ID Omie: <strong style={{ color: 'var(--cor-destaque)' }}>{primeiroPedidoOmie.nCodPed}</strong>
                              </span>
                            )}
                          </div>

                          {/* Lista de opções nativa para o Autocomplete editável */}
                          <datalist id="opcoes-destino">
                            <option value="novo_produto">+ Cadastrar como novo produto</option>
                            <option value="ignorar">Ignorar a importação do item</option>
                            {produtos.map(p => (
                              <option key={p.codigo} value={p.codigo}>
                                {p.descricao}
                              </option>
                            ))}
                          </datalist>

                          <div className={styles.tableContainer}>
                            <table className={styles.dataTable}>
                              <thead>
                                <tr>
                                  <th style={{ textAlign: 'center', width: '5%' }}>#</th>
                                  <th style={{ textAlign: 'left', width: '15%' }}>Código Fornecedor</th>
                                  <th style={{ textAlign: 'left', width: '33%' }}>Descrição do Produto</th>
                                  <th style={{ textAlign: 'center', width: '7%' }}>Qtd</th>
                                  <th style={{ textAlign: 'right', width: '11%' }}>V. Unitário</th>
                                  <th style={{ textAlign: 'left', width: '29%' }}>Situação (Destino)</th>
                                </tr>
                              </thead>
                              <tbody>
                                {itensNfe.map((item, idx) => {
                                  const itemKey = item.itemKey || item.codigo || `ITEM_${idx + 1}`;
                                  const selectedAction = mapeamentos[req.id]?.[itemKey] || (item.codigo ? mapeamentos[req.id]?.[item.codigo] : '') || '';
                                  const matchedProd = produtos.find(p => {
                                      if (!p) return false;
                                      const pCod = String(p.codigo || '').toLowerCase();
                                      const selAction = String(selectedAction || '').toLowerCase();
                                      return p.codigo === selectedAction || (pCod && selAction && pCod === selAction);
                                    });

                                  return (
                                    <tr key={itemKey} className={styles.dataTableRow}>
                                      <td className={styles.itemNumber}>
                                        {idx + 1}
                                      </td>
                                      <td>
                                        {item.codigo ? (
                                          <span className={styles.badgeCodForn}>
                                            {item.codigo}
                                          </span>
                                        ) : item.isUsoConsumo ? (
                                          <span className={styles.badgeUsoConsumo}>
                                            Uso e Consumo
                                          </span>
                                        ) : (
                                          <span className={styles.badgePendentePrd}>
                                            Gerar PRD
                                          </span>
                                        )}
                                      </td>
                                      <td>
                                        <span className={styles.descTexto} title={item.descricao}>
                                          {item.descricao}
                                        </span>
                                      </td>
                                      <td style={{ textAlign: 'center' }}>
                                        <strong className={styles.qtdTexto}>{formatarQuantidadeComUnidade(item.quantidade, item.unidade)}</strong>
                                      </td>
                                      <td style={{ textAlign: 'right', fontSize: '0.78rem' }}>
                                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(item.valorUnitario)}
                                      </td>
                                      <td className={styles.colSituacao}>
                                        {!selectedAction ? (
                                          <div className={styles.mappingActions}>
                                            <button
                                              type="button"
                                              onClick={() => handleMapeamentoChange(req.id, itemKey, `NOVO:${item.descricao}`)}
                                              className={`${styles.mappingBtn} ${styles.mappingBtnNovo}`}
                                            >
                                              <PlusCircle size={13} />
                                              Cadastrar Novo
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleMapeamentoChange(req.id, itemKey, 'ASSOCIAR:')}
                                              className={`${styles.mappingBtn} ${styles.mappingBtnAssociar}`}
                                            >
                                              <Link size={13} />
                                              Associar Existente
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleMapeamentoChange(req.id, itemKey, 'ignorar')}
                                              className={`${styles.mappingBtn} ${styles.mappingBtnIgnorar}`}
                                            >
                                              <Ban size={13} />
                                              Ignorar
                                            </button>
                                          </div>
                                        ) : selectedAction === 'ignorar' ? (
                                          <div className={`${styles.mappingStateActive} ${styles.mappingStateIgnorado}`}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                              <Ban size={13} color="var(--cor-erro)" />
                                              <span className={styles.mappingStateLabel}>Ignorado</span>
                                              <span style={{ fontSize: '0.70rem', color: 'var(--cor-texto-secundario)' }}>
                                                {item.isUsoConsumo ? '(Material de Uso e Consumo - Direto)' : '(Não entra no estoque)'}
                                              </span>
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() => handleMapeamentoChange(req.id, itemKey, '')}
                                              className={styles.mappingCancelBtn}
                                              title="Alterar decisão"
                                            >
                                              <X size={12} />
                                              Alterar
                                            </button>
                                          </div>
                                        ) : (selectedAction && String(selectedAction).startsWith('NOVO:')) ? (
                                          <div className={`${styles.mappingStateActive} ${styles.mappingStateNovo}`}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                                              <PlusCircle size={13} color="#38bdf8" />
                                              <span className={styles.mappingStateLabel}>Novo:</span>
                                            </div>
                                            <input
                                              value={String(selectedAction).substring(5)}
                                              onChange={(e) => handleMapeamentoChange(req.id, itemKey, `NOVO:${e.target.value}`)}
                                              autoFocus
                                              placeholder="Nome do produto..."
                                              className={styles.mappingInput}
                                            />
                                            {item.codigo && String(item.codigo).startsWith('PRD') ? (
                                              <span className={styles.tagPrdDefinido} title="Código PRD associado na requisição">
                                                {item.codigo}
                                              </span>
                                            ) : (
                                              <span className={styles.tagPrdSequencial} title="Código PRD oficial será gerado na entrada do estoque">
                                                PRD Sequencial
                                              </span>
                                            )}
                                            <button
                                              type="button"
                                              onClick={() => handleMapeamentoChange(req.id, itemKey, '')}
                                              className={styles.mappingCancelBtn}
                                              title="Alterar decisão"
                                            >
                                              <X size={12} />
                                              Alterar
                                            </button>
                                          </div>
                                        ) : (
                                          <div className={`${styles.mappingStateActive} ${styles.mappingStateAssociado}`}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                                              <Link size={13} color="var(--cor-sucesso)" />
                                              <span className={styles.mappingStateLabel}>Associar:</span>
                                            </div>
                                            <div className={styles.inputWithMatchedWrapper}>
                                              <input
                                                list="opcoes-destino"
                                                value={selectedAction === 'ASSOCIAR:' ? '' : selectedAction}
                                                onChange={(e) => {
                                                  const val = e.target.value;
                                                  if (val === 'novo_produto') {
                                                    handleMapeamentoChange(req.id, itemKey, `NOVO:${item.descricao}`);
                                                  } else if (val === 'ignorar') {
                                                    handleMapeamentoChange(req.id, itemKey, 'ignorar');
                                                  } else {
                                                    handleMapeamentoChange(req.id, itemKey, val);
                                                  }
                                                }}
                                                autoFocus={selectedAction === 'ASSOCIAR:'}
                                                placeholder="Pesquise o produto existente..."
                                                className={styles.mappingInput}
                                              />
                                              {matchedProd && (
                                                <span className={styles.matchedBadge} title={matchedProd.descricao}>
                                                  ✓ {matchedProd.descricao}
                                                </span>
                                              )}
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() => handleMapeamentoChange(req.id, itemKey, '')}
                                              className={styles.mappingCancelBtn}
                                              title="Alterar decisão"
                                            >
                                              <X size={12} />
                                              Alterar
                                            </button>
                                          </div>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>

                          <div className={styles.mappingFooterAcoes}>
                            {temErroOmie ? (
                              <div className={styles.statusMapeamentoIncompleto}>
                                <AlertTriangle size={15} />
                                <span>Sincronize o pedido na Omie ou retorne para Compras antes de enviar ao Almoxarifado.</span>
                              </div>
                            ) : !tudoMapeado ? (
                              <div className={styles.statusMapeamentoIncompleto}>
                                <AlertCircle size={15} />
                                <span>Defina a Situação de todos os itens para liberar o Recebimento.</span>
                              </div>
                            ) : (
                              <div className={styles.statusMapeamentoCompleto}>
                                <CheckCircle2 size={15} />
                                <span>Todos os itens mapeados. Pronto para dar entrada!</span>
                              </div>
                            )}

                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                onClick={() => setModalVoltarComprasReq(req)}
                                disabled={voltandoComprasId === req.id || reenviandoOmieId === req.id}
                                className={styles.btnVoltarCompras}
                                title="Retornar esta requisição para Compras / Pedidos"
                              >
                                <RotateCcw size={14} />
                                <span>Voltar para Compras</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleConcluirRecebimento(req)}
                                disabled={!tudoMapeado || concluindo || temErroOmie}
                                className={styles.btnSalvarRecebimento}
                                title={temErroOmie ? 'Sincronize o pedido com a Omie antes de enviar ao Almoxarifado' : undefined}
                              >
                                <Save size={15} />
                                <span>{concluindo ? 'Enviando...' : (req.mapeamento_concluido ? '✓ Reenviar ao Almoxarifado' : 'Salvar e Enviar para o Almoxarifado')}</span>
                              </button>
                            </div>
                          </div>

                          {req.mapeamento_concluido && (
                            <div className={styles.ordemRecebimentoDespachada}>
                              <CheckCircle2 size={16} color="var(--cor-sucesso)" style={{ flexShrink: 0 }} />
                              <div>
                                <strong>Ordem de Recebimento Físico Despachada!</strong>
                                <p>
                                  Esta mercadoria já está disponível para contagem e bipagem pelo Almoxarife no módulo <strong>Almoxarifado &gt; Recebimento</strong>.
                                </p>
                              </div>
                            </div>
                          )}

                        </div>

                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {abaAtiva === 'recebidos' && (
        requisicoesEntreguesFiltradas.length === 0 ? (
          <div className={styles.empty}>
            <PackageSearch size={32} color="var(--cor-texto-secundario)" style={{ marginBottom: '8px' }} />
            <h3 style={{ margin: '6px 0 4px 0', fontSize: '0.95rem' }}>Nenhum pedido recebido encontrado</h3>
            <p style={{ fontSize: '0.80rem', maxWidth: '520px' }}>
              {requisicoesEntregues.length === 0
                ? 'Assim que o Almoxarifado conferir as mercadorias fisicamente no módulo Almoxarifado > Recebimento, os pedidos estocados aparecerão aqui com data, horário e peças registradas.'
                : 'Nenhum pedido recebido corresponde aos filtros de origem ou data selecionados.'}
            </p>
          </div>
        ) : (
          <div className={styles.lista}>
            {requisicoesEntreguesFiltradas.map(req => {
              const pedidosListaRec = Array.isArray(req.pedidos_omie) ? req.pedidos_omie : [];
              const fornId = pedidosListaRec[0]?.fornecedorId || req.itens?.[0]?.cotacoes?.[0]?.fornecedorId;
              const fornNome = pedidosListaRec.length > 1
                ? [...new Set(pedidosListaRec.map(p => getNomeFornecedor(p.fornecedorId)).filter(Boolean))].join(', ')
                : (getNomeFornecedor(fornId) || req.fornecedor || 'Fornecedor');
              const dataRec = req.dataRecebimentoFisico || req.recebimentoFisico?.data || req.atualizado_em;
              const itensList = (() => {
                if (Array.isArray(req.itens) && req.itens.length > 0) {
                  const visiveis = req.itens.filter(i => !i?.oculto && !i?.oculto_orcamento);
                  if (visiveis.length > 0) return visiveis;
                }
                if (pedidosListaRec.length > 0) {
                  const acumulados = [];
                  pedidosListaRec.forEach(p => {
                    const lista = p.nota_fiscal_vinculada?.itens || p.itens || [];
                    lista.forEach(it => acumulados.push(it));
                  });
                  if (acumulados.length > 0) return acumulados;
                }
                return [];
              })();

              const pedidosOmieEntregues = (req.pedidos_omie || []).filter(
                p => p.numeroPedido && !String(p.numeroPedido).startsWith('ERRO')
              );
              const numeroPedidoOmieEntregue = pedidosOmieEntregues.length > 0
                ? pedidosOmieEntregues.map(p => String(p.numeroPedido).startsWith('Nº') ? p.numeroPedido : `Nº ${p.numeroPedido}`).join(', ')
                : null;

              return (
                <div key={req.id} className={`${styles.card} ${styles.cardEntregue}`}>
                  <CabecalhoCardRequisicao
                    req={req}
                    chipsAdicionais={
                      <>
                        {numeroPedidoOmieEntregue && (
                          <span className={styles.reqChip || ''} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.76rem', color: '#10b981', background: 'rgba(16, 185, 129, 0.12)', padding: '2px 8px', borderRadius: '5px', border: '1px solid rgba(16, 185, 129, 0.3)' }} title="Pedido Oficial Omie">
                            <CheckCircle2 size={12} style={{ color: '#10b981' }} />
                            <span>Pedido Omie: <strong style={{ color: '#10b981' }}>{numeroPedidoOmieEntregue}</strong></span>
                          </span>
                        )}
                        {fornNome && (
                          <span className={styles.reqChip || ''} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.76rem', color: 'var(--cor-texto-secundario)', background: 'var(--cor-fundo-sutil)', padding: '2px 8px', borderRadius: '5px', border: '1px solid var(--cor-borda-cartao)' }} title="Fornecedor">
                            <Building2 size={12} style={{ color: '#3b82f6' }} />
                            <span>Fornec.: <strong style={{ color: 'var(--cor-texto-principal)' }}>{fornNome}</strong></span>
                          </span>
                        )}
                        <span className={styles.reqChip || ''} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.76rem', color: 'var(--cor-texto-secundario)', background: 'var(--cor-fundo-sutil)', padding: '2px 8px', borderRadius: '5px', border: '1px solid var(--cor-borda-cartao)' }} title="Data do Recebimento">
                          <CheckCircle2 size={12} style={{ color: 'var(--cor-sucesso)' }} />
                          <span>Recebido: <strong style={{ color: 'var(--cor-texto-principal)' }}>{dataRec ? new Date(dataRec).toLocaleDateString('pt-BR') : 'Recentemente'}</strong></span>
                        </span>
                      </>
                    }
                    badgeExtra={
                      req.divergencia && (req.divergencia.valorDivergencia > 0 || req.status_compras === 'entregue_parcial') ? (
                        <span style={{
                          background: req.divergencia.status === 'resolvido' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                          color: req.divergencia.status === 'resolvido' ? 'var(--cor-sucesso)' : 'var(--cor-erro)',
                          border: `1px solid ${req.divergencia.status === 'resolvido' ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`,
                          padding: '4px 10px',
                          borderRadius: '16px',
                          fontSize: '0.75rem',
                          fontWeight: 'bold',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}>
                          {req.divergencia.status === 'resolvido' ? (
                            <>
                              <CheckCircle2 size={13} />
                              <span>Falta Resolvida</span>
                            </>
                          ) : (
                            <>
                              <AlertTriangle size={13} />
                              <span>Recebido com Falta (R$ {Number(req.divergencia.valorDivergencia || 0).toFixed(2)})</span>
                            </>
                          )}
                        </span>
                      ) : (
                        <div className={styles.badgeRecebidoAlmox}>
                          <CheckCircle2 size={14} />
                          <span>Recebido no Almoxarifado</span>
                        </div>
                      )
                    }
                    acoesDireita={
                      req.divergencia && (req.divergencia.valorDivergencia > 0 || req.status_compras === 'entregue_parcial') && setView && req.divergencia.status !== 'resolvido' ? (
                        <button
                          type="button"
                          onClick={() => setView('divergencias')}
                          style={{
                            background: 'var(--cor-erro)',
                            color: 'var(--cor-texto-inverso)',
                            border: 'none',
                            padding: '4px 10px',
                            borderRadius: '4px',
                            fontSize: '0.74rem',
                            fontWeight: 'bold',
                            cursor: 'pointer'
                          }}
                        >
                          Resolver Falta →
                        </button>
                      ) : null
                    }
                  />

                  <div className={styles.corpoEntregue}>
                    <div className={styles.resumoEstoqueMsg}>
                      <Check size={15} color="var(--cor-sucesso)" />
                      <span>
                        <strong>Conferência física concluída!</strong> As peças contadas entraram no <strong>Estoque Físico</strong>.
                      </span>
                    </div>

                    <div className={styles.tabelaEntregueContainer}>
                      <table className={styles.tabelaEntregue}>
                        <thead>
                          <tr>
                            <th style={{ width: '5%', textAlign: 'center' }}>#</th>
                            <th style={{ width: '16%' }}>Código</th>
                            <th style={{ width: '39%' }}>Descrição do Produto</th>
                            <th style={{ textAlign: 'center', width: '13%' }}>Qtd. Esperada</th>
                            <th style={{ textAlign: 'center', width: '13%' }}>Qtd. Recebida</th>
                            <th style={{ textAlign: 'center', width: '14%' }}>Status no Estoque</th>
                          </tr>
                        </thead>
                        <tbody>
                          {itensList.map((item, idx) => {
                            const codOrig = item.codigo || item.codigo_item || '';
                            const itemKey = item.itemKey || (codOrig && codOrig !== 'PRD001' ? codOrig : `ITEM_${idx + 1}`);
                            const codMapeado = req.mapeamento_nfe?.[codOrig] || req.mapeamento_nfe?.[itemKey] || '';
                            const cod = (codMapeado && codMapeado !== 'ignorar' && !String(codMapeado).startsWith('NOVO:'))
                              ? codMapeado
                              : (codOrig || 'PRD');
                            const esperado = Number(item.quantidade || item.quantidadeEsperada || 1);
                            const mapaRec = req.recebimentoFisico?.itensRecebidos || {};
                            const recebido = mapaRec[cod] !== undefined
                              ? Number(mapaRec[cod])
                              : mapaRec[codOrig] !== undefined
                                ? Number(mapaRec[codOrig])
                                : mapaRec[itemKey] !== undefined
                                  ? Number(mapaRec[itemKey])
                                  : esperado;
                            const teveFalta = recebido < esperado;

                            return (
                              <tr key={idx}>
                                <td style={{ textAlign: 'center', color: 'var(--cor-texto-secundario)', fontSize: '0.70rem', fontWeight: 600 }}>
                                  {idx + 1}
                                </td>
                                <td>
                                  <span className={styles.badgeCodForn}>
                                    {cod}
                                  </span>
                                </td>
                                <td>
                                  <span className={styles.descTexto} title={item.descricao}>
                                    {item.descricao}
                                  </span>
                                </td>
                                <td style={{ textAlign: 'center', color: 'var(--cor-texto-secundario)', fontSize: '0.78rem' }}>
                                  {formatarQuantidadeComUnidade(esperado, item.unidade)}
                                </td>
                                <td style={{ textAlign: 'center', fontWeight: 'bold', color: teveFalta ? 'var(--cor-erro)' : 'var(--cor-sucesso)', fontSize: '0.82rem' }}>
                                  {formatarQuantidadeComUnidade(recebido, item.unidade)}
                                </td>
                                <td style={{ textAlign: 'center' }}>
                                  {teveFalta ? (
                                    <span style={{ color: 'var(--cor-erro)', fontWeight: 'bold', fontSize: '0.74rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                      <AlertTriangle size={12} /> Faltou {formatarQuantidadeComUnidade(esperado - recebido, item.unidade)}
                                    </span>
                                  ) : (
                                    <span className={styles.badgeEstoqueOk}>
                                      <CheckCircle2 size={13} /> Em Estoque
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {req.recebimentoFisico?.observacao && (
                      <div className={styles.obsRecebimento}>
                        <strong>Observação do Almoxarife:</strong> {req.recebimentoFisico.observacao}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {modalVoltarComprasReq && (
        <div className={styles.modalOverlay} onClick={() => !voltandoComprasId && setModalVoltarComprasReq(null)}>
          <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <RotateCcw size={20} color="var(--cor-destaque)" />
                <h3>Voltar Requisição para Compras</h3>
              </div>
              <button
                type="button"
                className={styles.modalCloseBtn}
                onClick={() => setModalVoltarComprasReq(null)}
                disabled={Boolean(voltandoComprasId)}
              >
                <X size={18} />
              </button>
            </div>
            <div className={styles.modalBody}>
              <p>
                Deseja retornar a requisição <strong>#{String(modalVoltarComprasReq.id).slice(-6)}</strong> para a etapa de <strong>Compras / Pedidos</strong>?
              </p>
              <div className={styles.modalInfoBox}>
                <span>
                  Os pedidos que já foram sincronizados com sucesso na Omie serão <strong>preservados integralmente</strong>, e você poderá revisar ou sincronizar os pedidos pendentes na aba Compras.
                </span>
              </div>
            </div>
            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.btnModalCancelar}
                onClick={() => setModalVoltarComprasReq(null)}
                disabled={Boolean(voltandoComprasId)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className={styles.btnModalConfirmar}
                onClick={handleConfirmarVoltarCompras}
                disabled={Boolean(voltandoComprasId)}
              >
                <RotateCcw size={15} />
                <span>{voltandoComprasId ? 'Retornando...' : 'Confirmar Retorno para Compras'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default EntradaEstoque;
