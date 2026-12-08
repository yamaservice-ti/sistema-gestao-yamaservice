import { useState, useEffect, useMemo } from 'react';
import { Fuel, RefreshCw, Clock, CheckCircle2, DollarSign, Search } from 'lucide-react';
import { useNotification } from '../../../../contextos/NotificationContext';
import styles from './PainelComprasCombustivel.module.css';

const PainelComprasCombustivel = () => {
  const [entradas, setEntradas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filtroStatus, setFiltroStatus] = useState('TODOS'); // 'TODOS' | 'AGUARDANDO' | 'RECEBIDOS'
  const [termoBusca, setTermoBusca] = useState('');

  const { socket } = useNotification() || {};

  const carregarPedidos = async (silencioso = false) => {
    try {
      if (!silencioso) setLoading(true);
      const res = await fetch(`/api/combustivel/entradas?_t=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        setEntradas(Array.isArray(data) ? data : []);
      }
    } catch (err) {
      console.error('Erro ao carregar pedidos de combustivel:', err);
    } finally {
      if (!silencioso) setLoading(false);
    }
  };

  useEffect(() => {
    carregarPedidos();

    if (socket) {
      const onAtualizado = () => carregarPedidos(true);
      socket.on('combustivel_atualizado', onAtualizado);
      return () => socket.off('combustivel_atualizado', onAtualizado);
    }
  }, [socket]);

  // Filtra apenas compras reais de distribuidores (exclui transferencias internas)
  const pedidosCompra = useMemo(() => {
    return entradas
      .filter(e => !e.notaFiscal || !String(e.notaFiscal).startsWith('TRANSF-'))
      .sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0));
  }, [entradas]);

  // Metricas para o Comprador
  const metricas = useMemo(() => {
    const aguardando = pedidosCompra.filter(
      e => e.situacao === 'AGUARDANDO COMBUSTIVEL' || e.situacaoAuto === 'AGUARDANDO COMBUSTIVEL'
    );
    const volumeAguardando = aguardando.reduce((acc, cur) => acc + (parseFloat(cur.quantidadeNf || cur.quantidade) || 0), 0);
    const valorAguardando = aguardando.reduce((acc, cur) => acc + (parseFloat(cur.valorTotal) || 0), 0);

    const ultimosRecebidos = pedidosCompra.filter(
      e => e.situacao !== 'AGUARDANDO COMBUSTIVEL' && e.situacaoAuto !== 'AGUARDANDO COMBUSTIVEL'
    );
    const ultimoPreco = ultimosRecebidos.length > 0 ? parseFloat(ultimosRecebidos[0].valorUn || 0) : 0;

    return {
      totalAguardando: aguardando.length,
      volumeAguardando,
      valorAguardando,
      ultimoPreco
    };
  }, [pedidosCompra]);

  const pedidosFiltrados = useMemo(() => {
    return pedidosCompra.filter(item => {
      const isPendente = item.situacao === 'AGUARDANDO COMBUSTIVEL' || item.situacaoAuto === 'AGUARDANDO COMBUSTIVEL';
      if (filtroStatus === 'AGUARDANDO' && !isPendente) return false;
      if (filtroStatus === 'RECEBIDOS' && isPendente) return false;

      if (termoBusca) {
        const t = termoBusca.toLowerCase().trim();
        const forn = String(item.fornecedor || '').toLowerCase();
        const nf = String(item.notaFiscal || '').toLowerCase();
        const prod = String(item.produto || item.tipo_combustivel || '').toLowerCase();
        if (!forn.includes(t) && !nf.includes(t) && !prod.includes(t)) return false;
      }

      return true;
    });
  }, [pedidosCompra, filtroStatus, termoBusca]);

  const formatarData = (d) => {
    if (!d) return '-';
    const s = String(d);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00`) : new Date(s);
    return isNaN(date.getTime()) ? '-' : date.toLocaleDateString('pt-BR');
  };

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div>
          <h2 className={styles.titulo}>
            <Fuel size={24} color="var(--cor-destaque)" />
            Gestão de Compras de Combustível
          </h2>
          <p className={styles.subtitulo}>
            Emissão de pedidos de compra de combustíveis para distribuidoras. As cargas ficam no status "Aguardando Descarga" até a conferência pelo Almoxarifado.
          </p>
        </div>

        <div className={styles.acoesHeader}>
          <button
            type="button"
            className={styles.btnRefresh}
            onClick={() => carregarPedidos()}
            title="Atualizar lista"
          >
            <RefreshCw size={16} className={loading ? styles.girando : ''} />
            Atualizar
          </button>
        </div>
      </div>

      {/* Cards de Metricas de Compras */}
      <div className={styles.metricasGrid}>
        <div className={styles.cardMetrica}>
          <div className={styles.cardIconeWrapper} style={{ backgroundColor: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b' }}>
            <Clock size={22} />
          </div>
          <div>
            <span className={styles.metricaLabel}>Aguardando Descarga</span>
            <div className={styles.metricaValor}>{metricas.totalAguardando} carga(s)</div>
            <span className={styles.metricaSub}>
              {metricas.volumeAguardando.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L a caminho
            </span>
          </div>
        </div>

        <div className={styles.cardMetrica}>
          <div className={styles.cardIconeWrapper} style={{ backgroundColor: 'rgba(59, 130, 246, 0.15)', color: '#3b82f6' }}>
            <DollarSign size={22} />
          </div>
          <div>
            <span className={styles.metricaLabel}>Compromisso Financeiro a Chegar</span>
            <div className={styles.metricaValor}>
              R$ {metricas.valorAguardando.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <span className={styles.metricaSub}>Total previsto das notas pendentes</span>
          </div>
        </div>

        <div className={styles.cardMetrica}>
          <div className={styles.cardIconeWrapper} style={{ backgroundColor: 'rgba(16, 185, 129, 0.15)', color: 'var(--cor-sucesso)' }}>
            <Fuel size={22} />
          </div>
          <div>
            <span className={styles.metricaLabel}>Último Custo de Referência</span>
            <div className={styles.metricaValor}>
              R$ {metricas.ultimoPreco.toFixed(2)} / L
            </div>
            <span className={styles.metricaSub}>Preço praticado na última entrega</span>
          </div>
        </div>
      </div>

      {/* Barra de Filtros */}
      <div className={styles.barraFiltros}>
        <div className={styles.filtrosStatusWrapper}>
          <button
            type="button"
            className={`${styles.filtroBtn} ${filtroStatus === 'TODOS' ? styles.filtroBtnAtivo : ''}`}
            onClick={() => setFiltroStatus('TODOS')}
          >
            Todos ({pedidosCompra.length})
          </button>
          <button
            type="button"
            className={`${styles.filtroBtn} ${filtroStatus === 'AGUARDANDO' ? styles.filtroBtnAtivo : ''}`}
            onClick={() => setFiltroStatus('AGUARDANDO')}
          >
            Aguardando Descarga ({metricas.totalAguardando})
          </button>
          <button
            type="button"
            className={`${styles.filtroBtn} ${filtroStatus === 'RECEBIDOS' ? styles.filtroBtnAtivo : ''}`}
            onClick={() => setFiltroStatus('RECEBIDOS')}
          >
            Recebidos no Almoxarifado ({pedidosCompra.length - metricas.totalAguardando})
          </button>
        </div>

        <div className={styles.searchWrapper}>
          <Search size={16} className={styles.searchIcon} />
          <input
            type="text"
            placeholder="Buscar por distribuidora ou NF..."
            value={termoBusca}
            onChange={(e) => setTermoBusca(e.target.value)}
            className={styles.inputSearch}
          />
        </div>
      </div>

      {/* Tabela de Pedidos de Combustivel */}
      <div className={styles.tabelaContainer}>
        <table className={styles.tabela}>
          <thead>
            <tr>
              <th>Data do Pedido</th>
              <th>Prazo Entrega</th>
              <th>Distribuidora / Fornecedor</th>
              <th>Combustível</th>
              <th>Nota Fiscal</th>
              <th style={{ textAlign: 'right' }}>Quantidade (L)</th>
              <th style={{ textAlign: 'right' }}>Preço Unit. (R$)</th>
              <th style={{ textAlign: 'right' }}>Valor Total (R$)</th>
              <th>Tanque Destino</th>
              <th style={{ textAlign: 'center' }}>Situação</th>
            </tr>
          </thead>
          <tbody>
            {loading && pedidosCompra.length === 0 ? (
              <tr>
                <td colSpan="10" style={{ textAlign: 'center', padding: '36px' }}>
                  Carregando pedidos de combustível...
                </td>
              </tr>
            ) : pedidosFiltrados.length === 0 ? (
              <tr>
                <td colSpan="10" style={{ textAlign: 'center', padding: '36px', color: 'var(--cor-texto-secundario)' }}>
                  Nenhum pedido de combustível encontrado.
                </td>
              </tr>
            ) : (
              pedidosFiltrados.map((item) => {
                const isPendente = item.situacao === 'AGUARDANDO COMBUSTIVEL' || item.situacaoAuto === 'AGUARDANDO COMBUSTIVEL';
                const qtd = Number(item.quantidadeNf ?? item.quantidade ?? 0) || 0;
                const vUn = parseFloat(item.valorUn) || 0;
                const vTot = parseFloat(item.valorTotal) || (qtd * vUn);
                return (
                  <tr key={item.id}>
                    <td>{formatarData(item.dataPedido || item.data)}</td>
                    <td>{item.prazoEntrega ? formatarData(item.prazoEntrega) : '-'}</td>
                    <td style={{ fontWeight: 600 }}>
                      {item.fornecedor || '-'}
                      {item.requisicao_id && (
                        <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--cor-destaque)', marginTop: '2px' }}>
                          REQ #{String(item.requisicao_id).slice(-6)}{item.numero_pedido_omie ? ` | Ped. Omie ${item.numero_pedido_omie}` : ''}
                        </div>
                      )}
                    </td>
                    <td>
                      <span className={styles.tagProduto}>{item.produto || item.tipo_combustivel || 'DIESEL'}</span>
                    </td>
                    <td style={{ fontFamily: 'monospace' }}>{item.notaFiscal || (isPendente ? 'Aguardando NF' : '-')}</td>
                    <td style={{ textAlign: 'right', fontWeight: 600 }}>
                      {qtd.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      R$ {vUn.toFixed(2)}
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--cor-texto-principal)' }}>
                      R$ {vTot.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td>{item.estoque || item.estoque_destino || 'P YAMAVES'}</td>
                    <td style={{ textAlign: 'center' }}>
                      {isPendente ? (
                        <span className={styles.badgeAguardando}>
                          <Clock size={12} /> Aguardando Descarga
                        </span>
                      ) : (
                        <span className={styles.badgeRecebido}>
                          <CheckCircle2 size={12} /> Recebido no Almoxarifado
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default PainelComprasCombustivel;

