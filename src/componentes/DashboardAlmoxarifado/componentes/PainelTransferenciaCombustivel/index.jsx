import React, { useState, useEffect, useMemo } from 'react';
import ReactDOM from 'react-dom';
import { ArrowRightLeft, Plus, RefreshCw, Truck, Database, Calendar, FileText, CheckCircle2, Search } from 'lucide-react';
import FormularioTransferencia from '../../../DashboardOS/DashboardControleCombustivel/componentes/FormularioTransferencia';
import { normalizarTanque } from '../../../../utils/normalizarTanque';
import { parseMoeda } from '../../../../utils/parseMoeda';
import { useNotification } from '../../../../contextos/NotificationContext';
import styles from './PainelTransferenciaCombustivel.module.css';

const PainelTransferenciaCombustivel = () => {
  const [entradas, setEntradas] = useState([]);
  const [saidas, setSaidas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [termoBusca, setTermoBusca] = useState('');

  const { socket } = useNotification() || {};

  const carregarDados = async (silencioso = false) => {
    try {
      if (!silencioso) setLoading(true);
      const [resEntradas, resSaidas] = await Promise.all([
        fetch(`/api/combustivel/entradas?_t=${Date.now()}`),
        fetch(`/api/combustivel?_t=${Date.now()}`)
      ]);
      const dataEntradas = await resEntradas.json();
      const dataSaidas = await resSaidas.json();

      setEntradas(Array.isArray(dataEntradas) ? dataEntradas : []);
      setSaidas(Array.isArray(dataSaidas) ? dataSaidas : []);
    } catch (err) {
      console.error('Erro ao carregar dados de combustivel:', err);
    } finally {
      if (!silencioso) setLoading(false);
    }
  };

  useEffect(() => {
    carregarDados();

    if (socket) {
      const onAtualizado = () => carregarDados(true);
      socket.on('combustivel_atualizado', onAtualizado);
      return () => socket.off('combustivel_atualizado', onAtualizado);
    }
  }, [socket]);

  // Estoque fisico consolidado por tanque/comboio para orientar a transferencia
  const estoqueFisico = useMemo(() => {
    const controle = {
      'P YAMAVES': { DIESEL: 0, GASOLINA: 0, 'ARLA REDUX': 0 },
      'ALMOXARIFADO': { DIESEL: 0, GASOLINA: 0, 'ARLA REDUX': 0 }
    };

    entradas.forEach(ent => {
      const posto = normalizarTanque(ent.estoque);
      const prod = ent.produto ? ent.produto.toUpperCase() : 'DIESEL';
      const situacao = ent.situacao || ent.situacaoAuto;
      if (posto && situacao !== 'AGUARDANDO COMBUSTIVEL') {
        if (!controle[posto]) controle[posto] = { DIESEL: 0, GASOLINA: 0, 'ARLA REDUX': 0 };
        if (controle[posto][prod] === undefined) controle[posto][prod] = 0;
        const saldoLote = typeof ent.saldo_litros === 'number' ? ent.saldo_litros : (parseMoeda(ent.quantidade) || 0);
        controle[posto][prod] += Math.max(0, saldoLote);
      }
    });

    return controle;
  }, [entradas]);

  // Lista de transferencias realizadas (entradas que começam com TRANSF-)
  const transferencias = useMemo(() => {
    return entradas
      .filter(ent => ent.notaFiscal && String(ent.notaFiscal).startsWith('TRANSF-'))
      .sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0));
  }, [entradas]);

  const transferenciasFiltradas = useMemo(() => {
    if (!termoBusca) return transferencias;
    const t = termoBusca.toLowerCase().trim();
    return transferencias.filter(item =>
      String(item.notaFiscal || '').toLowerCase().includes(t) ||
      String(item.fornecedor || '').toLowerCase().includes(t) ||
      String(item.estoque || '').toLowerCase().includes(t) ||
      String(item.produto || '').toLowerCase().includes(t)
    );
  }, [transferencias, termoBusca]);

  const formatarData = (d) => {
    if (!d) return '-';
    const s = String(d);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00`) : new Date(s);
    return isNaN(date.getTime()) ? '-' : date.toLocaleDateString('pt-BR');
  };

  const tanquesExibicao = Object.keys(estoqueFisico).filter(
    k => (estoqueFisico[k]?.DIESEL > 0 || estoqueFisico[k]?.GASOLINA > 0 || estoqueFisico[k]?.['ARLA REDUX'] > 0 || k === 'P YAMAVES' || k === 'ALMOXARIFADO')
  );

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div className={styles.headerTitleContainer}>
          <div className={styles.iconHighlight}>
            <ArrowRightLeft size={20} />
          </div>
          <div>
            <h2 className={styles.titulo}>Transferência de Combustível</h2>
            <p className={styles.subtitulo}>
              Movimentação interna oficial de combustível entre tanques fixos, caminhões de comboio e reservatórios móveis.
            </p>
          </div>
        </div>

        <div className={styles.acoesHeader}>
          <button
            type="button"
            className={styles.btnRefresh}
            onClick={() => carregarDados()}
            title="Atualizar dados"
          >
            <RefreshCw size={16} className={loading ? styles.girando : ''} />
            Atualizar
          </button>
          <button
            type="button"
            className={styles.btnNovo}
            onClick={() => setShowModal(true)}
          >
            <Plus size={18} />
            Nova Transferência
          </button>
        </div>
      </div>

      {/* Cards de Saldo dos Tanques e Comboios */}
      <div className={styles.cardsGrid}>
        {tanquesExibicao.map(posto => {
          const isComboio = !['P YAMAVES', 'ALMOXARIFADO', 'ORIENTE'].includes(posto);
          const diesel = estoqueFisico[posto]?.DIESEL || 0;
          return (
            <div key={posto} className={`${styles.cardTanque} ${isComboio ? styles.cardComboio : ''}`}>
              <div className={styles.cardHeader}>
                {isComboio ? <Truck size={16} color="var(--cor-destaque)" /> : <Database size={16} color="var(--cor-destaque)" />}
                <span className={styles.cardTitulo}>{posto}</span>
              </div>
              <div className={styles.cardCorpo}>
                <div className={styles.cardSaldo}>
                  {diesel.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L
                </div>
                <span className={styles.cardLegenda}>Diesel Disponível</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Tabela de Transferencias */}
      <div className={styles.secaoTabela}>
        <div className={styles.barraPesquisa}>
          <div className={styles.inputSearchWrapper}>
            <Search size={18} className={styles.searchIcon} />
            <input
              type="text"
              placeholder="Buscar por código, tanque de origem ou destino..."
              value={termoBusca}
              onChange={(e) => setTermoBusca(e.target.value)}
              className={styles.inputBusca}
            />
          </div>
          <span className={styles.contadorRegistros}>
            {transferenciasFiltradas.length} transferência(s) registrada(s)
          </span>
        </div>

        <div className={styles.tabelaContainer}>
          <table className={styles.tabela}>
            <thead>
              <tr>
                <th>Data</th>
                <th>Doc. / Registro</th>
                <th>Origem</th>
                <th>Destino</th>
                <th>Combustível</th>
                <th style={{ textAlign: 'right' }}>Litros Transferidos</th>
                <th>Observação</th>
              </tr>
            </thead>
            <tbody>
              {loading && transferencias.length === 0 ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '32px' }}>
                    Carregando movimentações...
                  </td>
                </tr>
              ) : transferenciasFiltradas.length === 0 ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '32px', color: 'var(--cor-texto-secundario)' }}>
                    Nenhuma transferência encontrada.
                  </td>
                </tr>
              ) : (
                transferenciasFiltradas.map((tr) => (
                  <tr key={tr.id}>
                    <td>{formatarData(tr.data)}</td>
                    <td style={{ fontFamily: 'monospace', fontWeight: 600 }}>{tr.notaFiscal}</td>
                    <td>
                      <span className={styles.tagOrigem}>{tr.fornecedor || '-'}</span>
                    </td>
                    <td>
                      <span className={styles.tagDestino}>{tr.estoque || '-'}</span>
                    </td>
                    <td>{tr.produto || 'DIESEL'}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--cor-destaque)' }}>
                      {(parseFloat(tr.quantidade) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L
                    </td>
                    <td style={{ color: 'var(--cor-texto-secundario)', fontSize: '0.85rem' }}>
                      {tr.observacao || '-'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && ReactDOM.createPortal(
        <FormularioTransferencia
          onClose={() => setShowModal(false)}
          onSuccess={() => {
            carregarDados();
            setShowModal(false);
          }}
          estoqueFisico={estoqueFisico}
        />,
        document.body
      )}
    </div>
  );
};

export default PainelTransferenciaCombustivel;

