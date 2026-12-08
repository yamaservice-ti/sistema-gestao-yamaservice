import React, { useState, useEffect, useMemo } from 'react';
import ReactDOM from 'react-dom';
import { Fuel, RefreshCw, Beaker, CheckCircle2, Clock, Search, Eye, AlertTriangle } from 'lucide-react';
import FormularioRecebimentoEstoque from '../../../DashboardOS/DashboardControleCombustivel/componentes/FormularioRecebimentoEstoque';
import ModalDetalhesCombustivel from '../../../DashboardOS/DashboardControleCombustivel/componentes/ModalDetalhesCombustivel';
import { useNotification } from '../../../../contextos/NotificationContext';
import styles from './RecebimentoCombustivel.module.css';

const RecebimentoCombustivel = () => {
  const [entradas, setEntradas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [entradaSelecionadaParaReceber, setEntradaSelecionadaParaReceber] = useState(null);
  const [visualizandoEntrada, setVisualizandoEntrada] = useState(null);
  const [filtroAba, setFiltroAba] = useState('aguardando'); // 'aguardando' | 'recebidos'
  const [termoBusca, setTermoBusca] = useState('');

  const { socket } = useNotification() || {};

  const carregarEntradas = async (silencioso = false) => {
    try {
      if (!silencioso) setLoading(true);
      const res = await fetch(`/api/combustivel/entradas?_t=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        setEntradas(Array.isArray(data) ? data : []);
      }
    } catch (err) {
      console.error('Erro ao buscar entradas de combustivel:', err);
    } finally {
      if (!silencioso) setLoading(false);
    }
  };

  useEffect(() => {
    carregarEntradas();

    if (socket) {
      const onAtualizado = () => carregarEntradas(true);
      socket.on('combustivel_atualizado', onAtualizado);
      return () => socket.off('combustivel_atualizado', onAtualizado);
    }
  }, [socket]);

  const { aguardando, recebidos } = useMemo(() => {
    const semTransferencias = entradas.filter(
      e => !e.notaFiscal || !String(e.notaFiscal).startsWith('TRANSF-')
    );
    const pendentes = semTransferencias.filter(
      e => e.situacao === 'AGUARDANDO COMBUSTIVEL' || e.situacaoAuto === 'AGUARDANDO COMBUSTIVEL'
    ).sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0));

    const concluidos = semTransferencias.filter(
      e => e.situacao !== 'AGUARDANDO COMBUSTIVEL' && e.situacaoAuto !== 'AGUARDANDO COMBUSTIVEL'
    ).sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0));

    return { aguardando: pendentes, recebidos: concluidos };
  }, [entradas]);

  const listaAtual = filtroAba === 'aguardando' ? aguardando : recebidos;

  const listaFiltrada = useMemo(() => {
    if (!termoBusca) return listaAtual;
    const t = termoBusca.toLowerCase().trim();
    return listaAtual.filter(item =>
      String(item.fornecedor || '').toLowerCase().includes(t) ||
      String(item.notaFiscal || '').toLowerCase().includes(t) ||
      String(item.produto || '').toLowerCase().includes(t) ||
      String(item.estoque || '').toLowerCase().includes(t)
    );
  }, [listaAtual, termoBusca]);

  const formatarData = (d) => {
    if (!d) return '-';
    const s = String(d);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00`) : new Date(s);
    return isNaN(date.getTime()) ? '-' : date.toLocaleDateString('pt-BR');
  };

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div className={styles.headerTitleContainer}>
          <div className={styles.iconHighlight}>
            <Fuel size={20} />
          </div>
          <div>
            <h2 className={styles.titulo}>Recebimento de Combustível</h2>
            <p className={styles.subtitulo}>
              Conferência física na balança rodoviária (peso bruto/tara) e proveta (temperatura/densidade) para liberação oficial no estoque.
            </p>
          </div>
        </div>

        <button
          type="button"
          className={styles.btnRefresh}
          onClick={() => carregarEntradas()}
          title="Atualizar lista"
        >
          <RefreshCw size={16} className={loading ? styles.girando : ''} />
          Atualizar
        </button>
      </div>

      {/* Abas e Barra de Filtros */}
      <div className={styles.painelFiltros}>
        <div className={styles.abasWrapper}>
          <button
            type="button"
            className={`${styles.abaBtn} ${filtroAba === 'aguardando' ? styles.abaBtnAtiva : ''}`}
            onClick={() => setFiltroAba('aguardando')}
          >
            <Clock size={16} />
            Aguardando Descarga
            {aguardando.length > 0 && (
              <span className={styles.badgeCountAlerta}>{aguardando.length}</span>
            )}
          </button>
          <button
            type="button"
            className={`${styles.abaBtn} ${filtroAba === 'recebidos' ? styles.abaBtnAtiva : ''}`}
            onClick={() => setFiltroAba('recebidos')}
          >
            <CheckCircle2 size={16} />
            Recebidos e Auditados ({recebidos.length})
          </button>
        </div>

        <div className={styles.inputSearchWrapper}>
          <Search size={16} className={styles.searchIcon} />
          <input
            type="text"
            placeholder="Buscar por distribuidora, NF ou tanque..."
            value={termoBusca}
            onChange={(e) => setTermoBusca(e.target.value)}
            className={styles.inputBusca}
          />
        </div>
      </div>

      {/* Tabela de Pedidos / Cargas */}
      <div className={styles.tabelaContainer}>
        <table className={styles.tabela}>
          <thead>
            <tr>
              <th>Data do Pedido</th>
              <th>Distribuidora / Fornecedor</th>
              <th>Nota Fiscal</th>
              <th>Combustível</th>
              <th>Tanque Destino</th>
              <th style={{ textAlign: 'right' }}>Volume NF (L)</th>
              {filtroAba === 'recebidos' && <th style={{ textAlign: 'right' }}>Volume Real (L)</th>}
              <th>Situação</th>
              <th style={{ textAlign: 'center' }}>Ações</th>
            </tr>
          </thead>
          <tbody>
            {loading && listaAtual.length === 0 ? (
              <tr>
                <td colSpan={filtroAba === 'recebidos' ? 9 : 8} style={{ textAlign: 'center', padding: '36px' }}>
                  Carregando cargas de combustível...
                </td>
              </tr>
            ) : listaFiltrada.length === 0 ? (
              <tr>
                <td colSpan={filtroAba === 'recebidos' ? 9 : 8} style={{ textAlign: 'center', padding: '36px', color: 'var(--cor-texto-secundario)' }}>
                  {filtroAba === 'aguardando'
                    ? 'Nenhum caminhão-tanque aguardando descarga no momento.'
                    : 'Nenhum recebimento histórico encontrado.'}
                </td>
              </tr>
            ) : (
              listaFiltrada.map((item) => {
                const conf = item.conferencia || {};
                const isPendente = item.situacao === 'AGUARDANDO COMBUSTIVEL' || item.situacaoAuto === 'AGUARDANDO COMBUSTIVEL';
                return (
                  <tr key={item.id}>
                    <td>{formatarData(item.dataPedido || item.data)}</td>
                    <td style={{ fontWeight: 600 }}>
                      {item.fornecedor || '-'}
                      {item.requisicao_id && (
                        <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--cor-destaque)', marginTop: '2px' }}>
                          REQ #{String(item.requisicao_id).slice(-6)}{item.numero_pedido_omie ? ` | Ped. Omie ${item.numero_pedido_omie}` : ''}
                        </div>
                      )}
                    </td>
                    <td style={{ fontFamily: 'monospace' }}>{item.notaFiscal || (isPendente ? 'Aguardando NF' : '-')}</td>
                    <td>
                      <span className={styles.tagProduto}>{item.produto || item.tipo_combustivel || 'DIESEL'}</span>
                    </td>
                    <td>{item.estoque || item.estoque_destino || 'P YAMAVES'}</td>
                    <td style={{ textAlign: 'right', fontWeight: 600 }}>
                      {(Number(item.quantidadeNf ?? item.quantidade ?? 0) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L
                    </td>
                    {filtroAba === 'recebidos' && (
                      <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--cor-sucesso)' }}>
                        {(parseFloat(conf.volumeReal || item.quantidade) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L
                      </td>
                    )}
                    <td>
                      {isPendente ? (
                        <span className={styles.badgeAguardando}>
                          <Clock size={12} /> Aguardando Descarga
                        </span>
                      ) : (
                        <span className={styles.badgeRecebido}>
                          <CheckCircle2 size={12} /> Recebido / Íntegro
                        </span>
                      )}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {isPendente ? (
                        <button
                          type="button"
                          className={styles.btnReceber}
                          onClick={() => setEntradaSelecionadaParaReceber(item)}
                          title="Confirmar recebimento da carga e informar a Nota Fiscal"
                        >
                          <Beaker size={15} />
                          {String(item.produto || item.tipo_combustivel || 'DIESEL').toUpperCase() === 'DIESEL' ? 'Receber / Balança' : 'Receber / Confirmar'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={styles.btnDetalhes}
                          onClick={() => setVisualizandoEntrada(item)}
                          title="Ver detalhes da pesagem e do lote"
                        >
                          <Eye size={15} />
                          Detalhes
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Modal de Conferencia e Recebimento Fisico */}
      {entradaSelecionadaParaReceber && ReactDOM.createPortal(
        <FormularioRecebimentoEstoque
          entrada={entradaSelecionadaParaReceber}
          onClose={() => setEntradaSelecionadaParaReceber(null)}
          onUpdate={() => {
            carregarEntradas();
            setEntradaSelecionadaParaReceber(null);
          }}
        />,
        document.body
      )}

      {/* Modal de Detalhes do Lote */}
      {visualizandoEntrada && ReactDOM.createPortal(
        <ModalDetalhesCombustivel
          entrada={visualizandoEntrada}
          onClose={() => setVisualizandoEntrada(null)}
        />,
        document.body
      )}
    </div>
  );
};

export default RecebimentoCombustivel;

