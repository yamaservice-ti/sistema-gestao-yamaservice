import React, { useState, useEffect, useCallback, useRef } from 'react';
import { PackageOpen, Fuel } from 'lucide-react';
import PainelPedidos from './componentes/PainelPedidos';
import RelatorioRequisicoes from './componentes/RelatorioRequisicoes';
import RecebimentoProdutos from './componentes/RecebimentoProdutos';
import RecebimentoCombustivel from './componentes/RecebimentoCombustivel';
import PainelTransferenciaCombustivel from './componentes/PainelTransferenciaCombustivel';
import NecessidadeCompras from './componentes/NecessidadeCompras';
import MenuAlmoxarifado from './componentes/MenuAlmoxarifado';
import ValidacaoProduto from './componentes/ValidacaoProduto';
import Estoque from './componentes/Estoque';
import { useNotification } from '../../contextos/NotificationContext';
import styles from './DashboardAlmoxarifado.module.css';

const DashboardAlmoxarifado = () => {
  const [produtos, setProdutos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [view, setView] = useState('lista'); 
  const [itensParaRequisicao, setItensParaRequisicao] = useState([]);
  const [subAbaRecebimento, setSubAbaRecebimento] = useState('materiais');
  const [totalAguardandoCombustivel, setTotalAguardandoCombustivel] = useState(0);
  const [totalRecebimentosProdutos, setTotalRecebimentosProdutos] = useState(0);

  const abortRecebimentoRef = useRef(null);
  const debounceRecebimentoRef = useRef(null);

  const { socket } = useNotification() || {};

  const fetchProdutos = async (isSilent = false) => {
    try {
      if (!isSilent) setLoading(true);
      setError(null);
      const response = await fetch('/api/produtos');
      
      if (!response.ok) {
        throw new Error('Falha ao buscar produtos da API. Verifique se o servidor backend está rodando.');
      }
      
      const data = await response.json();
      setProdutos(Array.isArray(data) ? data : (data.produtos || []));
    } catch (err) {
      setError(err.message);
    } finally {
      if (!isSilent) setLoading(false);
    }
  };

  const fetchContagemRecebimentoProdutos = useCallback(async () => {
    if (abortRecebimentoRef.current) {
      try {
        abortRecebimentoRef.current.abort();
      } catch {
        // Ignora falha ao abortar requisição anterior
      }
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    abortRecebimentoRef.current = controller;

    try {
      const res = await fetch(`/api/pedidos?_t=${Date.now()}`, {
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {})
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data)) {
        setTotalRecebimentosProdutos(data.length);
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      // Mantém o último valor válido em caso de erro de rede
    } finally {
      if (abortRecebimentoRef.current === controller) {
        abortRecebimentoRef.current = null;
      }
    }
  }, []);

  const fetchContagemCombustivel = async () => {
    try {
      const res = await fetch(`/api/combustivel/entradas?_t=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          const pendentes = data.filter(e =>
            (!e.notaFiscal || !String(e.notaFiscal).startsWith('TRANSF-')) &&
            (e.situacao === 'AGUARDANDO COMBUSTIVEL' || e.situacaoAuto === 'AGUARDANDO COMBUSTIVEL')
          );
          setTotalAguardandoCombustivel(pendentes.length);
        }
      }
    } catch {
      // Silencioso
    }
  };

  useEffect(() => {
    fetchProdutos(false);
    fetchContagemCombustivel();
    fetchContagemRecebimentoProdutos();

    const handleAtualizacaoSilenciosa = () => {
      fetchProdutos(true);
    };

    const handleAtualizacaoCombustivel = () => {
      fetchContagemCombustivel();
    };

    const agendarAtualizacaoRecebimentoProdutos = () => {
      if (debounceRecebimentoRef.current) {
        clearTimeout(debounceRecebimentoRef.current);
      }
      debounceRecebimentoRef.current = setTimeout(() => {
        fetchContagemRecebimentoProdutos();
      }, 150);
    };

    const handlePedidosPendentesAtualizados = () => {
      fetchProdutos(true);
      agendarAtualizacaoRecebimentoProdutos();
    };

    const handleNovoPedidoRecebimento = () => {
      agendarAtualizacaoRecebimentoProdutos();
    };

    const handleSocketConnect = () => {
      fetchContagemRecebimentoProdutos();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchContagemRecebimentoProdutos();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    if (socket) {
      socket.on('produtos_atualizados', handleAtualizacaoSilenciosa);
      socket.on('estoque_atualizado', handleAtualizacaoSilenciosa);
      socket.on('pedidos_pendentes_atualizados', handlePedidosPendentesAtualizados);
      socket.on('requisicoes_atualizadas', handleAtualizacaoSilenciosa);
      socket.on('combustivel_atualizado', handleAtualizacaoCombustivel);
      socket.on('novo_pedido_recebimento', handleNovoPedidoRecebimento);
      socket.on('connect', handleSocketConnect);
    }

    return () => {
      if (debounceRecebimentoRef.current) {
        clearTimeout(debounceRecebimentoRef.current);
      }
      if (abortRecebimentoRef.current) {
        try {
          abortRecebimentoRef.current.abort();
        } catch {
          // Ignora
        }
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (socket) {
        socket.off('produtos_atualizados', handleAtualizacaoSilenciosa);
        socket.off('estoque_atualizado', handleAtualizacaoSilenciosa);
        socket.off('pedidos_pendentes_atualizados', handlePedidosPendentesAtualizados);
        socket.off('requisicoes_atualizadas', handleAtualizacaoSilenciosa);
        socket.off('combustivel_atualizado', handleAtualizacaoCombustivel);
        socket.off('novo_pedido_recebimento', handleNovoPedidoRecebimento);
        socket.off('connect', handleSocketConnect);
      }
    };
  }, [socket, fetchContagemRecebimentoProdutos]);

  const renderContent = () => {
    if (view === 'recebimento') {
      return (
        <div className={styles['dashboard-container']} style={{ padding: 0 }}>
          <div className={styles.subTabBarRecebimento}>
            <button
              type="button"
              className={`${styles.subTabBtn} ${subAbaRecebimento === 'materiais' ? styles.subTabBtnAtiva : ''}`}
              onClick={() => setSubAbaRecebimento('materiais')}
            >
              <PackageOpen size={16} />
              Peças e Materiais
            </button>
            <button
              type="button"
              className={`${styles.subTabBtn} ${subAbaRecebimento === 'combustivel' ? styles.subTabBtnAtiva : ''}`}
              onClick={() => setSubAbaRecebimento('combustivel')}
            >
              <Fuel size={16} />
              Combustível (Descarga / Balança)
              {totalAguardandoCombustivel > 0 && (
                <span className={styles.badgeCountAlerta}>
                  {totalAguardandoCombustivel}
                </span>
              )}
            </button>
          </div>

          {subAbaRecebimento === 'materiais' ? (
            <RecebimentoProdutos
              produtos={produtos}
              fetchProdutosGlobal={fetchProdutos}
              onRecebimentoAtualizado={fetchContagemRecebimentoProdutos}
            />
          ) : (
            <RecebimentoCombustivel />
          )}
        </div>
      );
    }

    if (view === 'transferencia-combustivel') {
      return (
        <div className={styles['dashboard-container']} style={{ padding: 0 }}>
          <PainelTransferenciaCombustivel />
        </div>
      );
    }

    if (view === 'nova-requisicao') {
      return (
        <div className={styles['dashboard-container']}>
          <PainelPedidos 
            produtos={produtos} 
            itensIniciais={itensParaRequisicao}
            fetchProdutosGlobal={fetchProdutos}
            onVoltar={() => {
              setView('lista');
              setItensParaRequisicao([]);
              fetchProdutos(); 
            }} 
          />
        </div>
      );
    }

    if (view === 'relatorios') {
      return (
        <div className={styles['dashboard-container']}>
          <RelatorioRequisicoes onVoltar={() => setView('lista')} />
        </div>
      );
    }

    if (view === 'necessidade-compras') {
      return (
        <div className={styles['dashboard-container']}>
          <NecessidadeCompras 
            produtos={produtos}
            onUpdate={fetchProdutos} 
          />
        </div>
      );
    }

    if (view === 'validade-produtos') {
      return (
        <div className={styles['dashboard-container']} style={{ padding: 0 }}>
          <ValidacaoProduto produtos={produtos} fetchProdutosGlobal={fetchProdutos} />
        </div>
      );
    }

    return (
      <Estoque 
        produtos={produtos}
        loading={loading}
        error={error}
        fetchProdutos={fetchProdutos}
      />
    );
  };

  const handleSetView = (newView) => {
    setView(newView);
  };

  return (
    <div className={styles['app-layout']}>
      <MenuAlmoxarifado
        view={view}
        setView={handleSetView}
        totalRecebimentosPendentes={totalRecebimentosProdutos}
      />
      <div className={styles['app-content']}>
        {renderContent()}
      </div>
    </div>
  );
};

export default DashboardAlmoxarifado;
