import React, { useState, useEffect, useRef, useCallback } from 'react';
import ReactDOM from 'react-dom';
import styles from './index.module.css';
import { Fuel, FileText, Truck, Plus, Settings, Database, Menu, Zap, X } from 'lucide-react';
import logoYamaservice from '../../../assets/YAMASERVICE.jpeg';

import FormularioRequisicao from './componentes/FormularioRequisicao';
import TabelaCombustivel from './componentes/TabelaCombustivel';
import FormularioAbastecimento from './componentes/FormularioAbastecimento';
import DetalhesAbastecimentoModal from './componentes/DetalhesAbastecimentoModal';
import CadastroVeiculos from './componentes/CadastroVeiculos';
import RevisaoVeiculo from './componentes/RevisaoVeiculo';
import EstoqueCombustivel from './componentes/EstoqueCombustivel';
import HistoricoCombustivel from './componentes/HistoricoCombustivel';
import RelatorioGeradores from './componentes/RelatorioGeradores';
import RevisaoGerador from './componentes/RevisaoGerador';
import NotificationRevisaoService from './componentes/NotificationRevisaoService';
import { useNotification } from '../../../contextos/NotificationContext';

const deduplicarSaidasPorId = (lista) => {
  if (!Array.isArray(lista)) return [];
  const mapa = new Map();
  for (const item of lista) {
    if (!item) continue;
    const chave = item.id !== undefined && item.id !== null && item.id !== ''
      ? `id:${String(item.id)}`
      : (item.request_id ? `reqid:${String(item.request_id)}` : `nr:${String(item.numeroRequisicao || '')}:${String(item.data || '')}`);
    if (!mapa.has(chave)) {
      mapa.set(chave, item);
    }
  }
  return Array.from(mapa.values());
};

const DashboardControleCombustivel = ({ osList, abaAtiva }) => {
  const [requisicoes, setRequisicoes] = useState([]);
  const { socket } = useNotification() || {};
  const fetchAbortRef = useRef(null);
  const fetchSeqRef = useRef(0);

  // Buscar dados do backend com anti-cache, AbortController e deduplicação por ID
  const fetchRequisicoes = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    if (fetchAbortRef.current) {
      try { fetchAbortRef.current.abort(); } catch { /* ignora */ }
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    fetchAbortRef.current = controller;

    try {
      const res = await fetch(`/api/combustivel?_t=${Date.now()}`, controller ? { signal: controller.signal } : undefined);
      if (!res.ok) return;
      const data = await res.json();
      if (seq !== fetchSeqRef.current) return;
      if (Array.isArray(data)) {
        setRequisicoes(deduplicarSaidasPorId(data));
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      console.error('Erro ao buscar combustivel:', err);
    } finally {
      if (fetchAbortRef.current === controller) {
        fetchAbortRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    fetchRequisicoes();

    // Sincronização em tempo real via WebSocket
    if (socket) {
      socket.on('combustivel_atualizado', fetchRequisicoes);
    }

    // Auto-refresh ao retornar para a tela
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchRequisicoes();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onVisibilityChange);

    // Polling de segurança a cada 15s se a aba estiver visível
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchRequisicoes();
      }
    }, 15000);

    return () => {
      if (fetchAbortRef.current) {
        try { fetchAbortRef.current.abort(); } catch { /* ignora */ }
      }
      if (socket) {
        socket.off('combustivel_atualizado', fetchRequisicoes);
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onVisibilityChange);
      clearInterval(interval);
    };
  }, [socket, fetchRequisicoes]);

  // Estados dos Modais
  const [showNovaRequisicao, setShowNovaRequisicao] = useState(false);
  const [showNovoAbastecimento, setShowNovoAbastecimento] = useState(false);
  const [showDetalhesAbastecimento, setShowDetalhesAbastecimento] = useState(false);
  const [requisicaoParaAbastecer, setRequisicaoParaAbastecer] = useState(null);
  const [requisicaoParaEditar, setRequisicaoParaEditar] = useState(null);

  // Novo estado para o modal de escolha do tipo de requisição
  const [showTipoRequisicaoModal, setShowTipoRequisicaoModal] = useState(false);
  const [tipoRequisicaoSelecionado, setTipoRequisicaoSelecionado] = useState('carro');
  const rowClickLockRef = useRef(false);

  const handleAddRequisicao = () => {
    fetchRequisicoes();
  };

  const handleAddAbastecimento = () => {
    fetchRequisicoes();
  };

  const handleEditarRequisicao = (req) => {
    if (!req) return;
    const sLower = (req.status || '').toString().trim().toLowerCase().replace(/_/g, ' ');
    const isPending = sLower.includes('em andamento') || sLower.includes('aguardando abastecimento') || sLower === 'aberta';
    if (!isPending) {
      alert('Trava de Segurança: Esta requisição já foi finalizada ou abastecida e não pode ter seus dados alterados.');
      return;
    }

    const isGranja = req.tipo === 'granja' || (req.veiculo && (
      req.veiculo.toUpperCase().includes('GRANJA') ||
      req.veiculo.toUpperCase().includes('GERADOR') ||
      req.veiculo.toUpperCase().startsWith('G. ')
    ));

    setTipoRequisicaoSelecionado(isGranja ? 'granja' : 'carro');
    setRequisicaoParaEditar(req);
    setShowNovoAbastecimento(false);
    setShowDetalhesAbastecimento(false);
    setShowNovaRequisicao(true);
  };

  const handleRowClick = (req) => {
    if (!req || rowClickLockRef.current) return;
    rowClickLockRef.current = true;
    setTimeout(() => { rowClickLockRef.current = false; }, 350);

    // Abre o modal instantaneamente com os dados locais da linha clicada
    setRequisicaoParaAbastecer(req);

    const avaliarStatusPendente = (item) => {
      const sLower = (item?.status || '').toString().trim().toLowerCase().replace(/_/g, ' ');
      return sLower.includes('em andamento') || sLower.includes('aguardando abastecimento') || sLower === 'aberta';
    };

    const isPendingInicial = avaliarStatusPendente(req);
    if (isPendingInicial) {
      setShowDetalhesAbastecimento(false);
      setShowNovoAbastecimento(true);
    } else {
      setShowNovoAbastecimento(false);
      setShowDetalhesAbastecimento(true);
    }

    // Sincroniza apenas o item clicado em segundo plano sem travar a interface
    const idAlvo = req.id || req.numeroRequisicao;
    if (idAlvo) {
      fetch(`/api/combustivel/item/${encodeURIComponent(idAlvo)}?_t=${Date.now()}`)
        .then(res => (res.ok ? res.json() : null))
        .then(itemAtualizado => {
          if (!itemAtualizado) return;
          setRequisicaoParaAbastecer(prev => {
            if (!prev) return prev;
            const mesmoItem = (prev.id && prev.id === itemAtualizado.id) ||
              (prev.numeroRequisicao && prev.numeroRequisicao === itemAtualizado.numeroRequisicao);
            return mesmoItem ? itemAtualizado : prev;
          });
          setRequisicoes(prev => prev.map(r => (
            (r.id && r.id === itemAtualizado.id) || (r.numeroRequisicao && r.numeroRequisicao === itemAtualizado.numeroRequisicao)
              ? itemAtualizado
              : r
          )));
          const isPendingAtual = avaliarStatusPendente(itemAtualizado);
          if (isPendingInicial && !isPendingAtual) {
            setShowNovoAbastecimento(false);
            setShowDetalhesAbastecimento(true);
          }
        })
        .catch(() => { /* ignora erro de background sync */ });
    }
  };

  return (
    <div className={styles.dashboardContainer}>
      <NotificationRevisaoService />

      {/* Main Content Area */}
      <main className={styles.animateFadeIn}>
        {abaAtiva === 'geral' && (
          <div className={styles.tableSection}>
            <div className={styles.flexRow}>
              <h2 className={`${styles.cardTitle} ${styles.noBorderBottom}`}>
                Relatório de Saídas (Abastecimentos)
              </h2>
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                <button
                  className={`${styles.btnSecondary} ${styles.btnDestaque}`}
                  onClick={() => {
                    setRequisicaoParaEditar(null);
                    setShowTipoRequisicaoModal(true);
                  }}
                >
                  <Plus size={18} />
                  Nova Requisição
                </button>
              </div>
            </div>

            <TabelaCombustivel 
              requisicoes={requisicoes} 
              onRowClick={handleRowClick} 
              onEditarRequisicao={handleEditarRequisicao}
            />

            {showTipoRequisicaoModal && ReactDOM.createPortal(
              <div className={styles.overlay}>
                <div className={styles.modalCard} style={{ maxWidth: '400px', textAlign: 'center' }}>
                  <button type="button" onClick={() => setShowTipoRequisicaoModal(false)} className={styles.closeButton}>
                    <X size={24} />
                  </button>
                  <h2 className={styles.cardTitle} style={{ justifyContent: 'center', borderBottom: 'none', marginBottom: '20px' }}>
                    Para onde é a saída?
                  </h2>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                    <button
                      className={styles.btnSecondary}
                      style={{ padding: '20px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', fontSize: '1.1rem' }}
                      onClick={() => {
                        setTipoRequisicaoSelecionado('carro');
                        setShowTipoRequisicaoModal(false);
                        setRequisicaoParaEditar(null);
                        setShowNovaRequisicao(true);
                      }}
                    >
                      <Truck size={32} color="var(--cor-destaque)" />
                      Veículos / Frota
                    </button>
                    <button
                      className={styles.btnSecondary}
                      style={{ padding: '20px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', fontSize: '1.1rem' }}
                      onClick={() => {
                        setTipoRequisicaoSelecionado('granja');
                        setShowTipoRequisicaoModal(false);
                        setRequisicaoParaEditar(null);
                        setShowNovaRequisicao(true);
                      }}
                    >
                      <Zap size={32} color="#eab308" />
                      Geradores / Granjas
                    </button>
                  </div>
                </div>
              </div>,
              document.body
            )}

            {showNovaRequisicao && ReactDOM.createPortal(
              <FormularioRequisicao
                tipo={tipoRequisicaoSelecionado}
                requisicaoParaEditar={requisicaoParaEditar}
                onAdd={() => {
                  handleAddRequisicao();
                  setRequisicaoParaEditar(null);
                }}
                onClose={() => {
                  setShowNovaRequisicao(false);
                  setRequisicaoParaEditar(null);
                }}
              />,
              document.body
            )}

            {showNovoAbastecimento && requisicaoParaAbastecer && ReactDOM.createPortal(
              <FormularioAbastecimento
                onAdd={handleAddAbastecimento}
                requisicao={requisicaoParaAbastecer}
                onEditarRequisicao={handleEditarRequisicao}
                onClose={() => {
                  setShowNovoAbastecimento(false);
                  setRequisicaoParaAbastecer(null);
                }}
              />,
              document.body
            )}

            {showDetalhesAbastecimento && requisicaoParaAbastecer && ReactDOM.createPortal(
              <DetalhesAbastecimentoModal
                requisicao={requisicaoParaAbastecer}
                onUpdate={(reqAtualizada) => {
                  setRequisicaoParaAbastecer(reqAtualizada);
                  fetchRequisicoes();
                }}
                onClose={() => {
                  setShowDetalhesAbastecimento(false);
                  setRequisicaoParaAbastecer(null);
                }}
              />,
              document.body
            )}
          </div>
        )}

        {abaAtiva === 'estoque' && (
          <EstoqueCombustivel />
        )}

        {abaAtiva === 'historico' && (
          <HistoricoCombustivel />
        )}

        {abaAtiva === 'geradores' && (
          <RelatorioGeradores />
        )}

        {abaAtiva === 'cadastro' && (
          <div className={styles.tableSection}>
            <CadastroVeiculos />
          </div>
        )}

        {abaAtiva === 'revisao-veiculos' && (
          <div className={styles.tableSection}>
            <RevisaoVeiculo osList={osList || []} />
          </div>
        )}

        {abaAtiva === 'revisao-geradores' && (
          <div className={styles.tableSection}>
            <RevisaoGerador osList={osList || []} />
          </div>
        )}
      </main>
    </div>
  );
};

export default DashboardControleCombustivel;
