import { useState, useMemo, useEffect, useCallback } from 'react';
import MenuCompras from './componentes/MenuCompras';
import BarraFiltrosCompras from './componentes/BarraFiltrosCompras';
import RequisicaoCompras from './componentes/RequisicaoCompras';
import Concorrencia from './componentes/Concorrencia';
import Orcamentos from './componentes/Orcamentos';
import Compras from './componentes/Compras';
import EntradaEstoque from './componentes/EntradaEstoque';
import DivergenciasDevolucao from './componentes/DivergenciasDevolucao';
import ArquivoCotacoes from './componentes/ArquivoCotacoes';
import RequisicoesCanceladasCompras from './componentes/RequisicoesCanceladasCompras';
import PainelComprasCombustivel from './componentes/PainelComprasCombustivel';
import styles from './DashboardCompras.module.css';

const ETAPAS_COM_FILTRO = [
  'requisicoes',
  'concorrencia',
  'orcamentos',
  'compras',
  'entrada',
  'arquivocotacoes'
];

const DashboardCompras = () => {
  const [view, setView] = useState('requisicoes');

  // Estados dos Filtros Globais
  const [filtroStatus, setFiltroStatus] = useState('ATIVAS');
  const [filtroOrigem, setFiltroOrigem] = useState('TODOS');
  const [filtroPeriodo, setFiltroPeriodo] = useState('TODAS');
  const [dataInicio, setDataInicio] = useState('');
  const [dataFim, setDataFim] = useState('');
  const [contadores, setContadores] = useState({ total: 0, diretoria: 0, almoxarifado: 0, canceladas: 0, ativas: 0 });
  const [totalCanceladasGeral, setTotalCanceladasGeral] = useState(0);

  // Busca e sincroniza a contagem geral de canceladas em todas as etapas
  const buscarTotalCanceladas = useCallback(async () => {
    try {
      const res = await fetch('/api/requisicoes');
      if (res.ok) {
        const data = await res.json();
        const canceladas = (data || []).filter(req => {
          const orig = String(req.origem || '').toLowerCase();
          if (orig === 'balcao_almoxarifado' || req.cfop === '5.949') return false;
          if (req.tipo === 'saida' && !req.status_compras) return false;
          const ehCompras = (
            req.tipo === 'reposicao' ||
            req.origem === 'compras_diretoria' ||
            req.origem === 'almoxarifado' ||
            Boolean(req.status_compras)
          );
          const isCancel = (
            String(req.status || '').toLowerCase() === 'cancelado' ||
            String(req.status_compras || '').toLowerCase() === 'cancelado'
          );
          return ehCompras && isCancel;
        });
        setTotalCanceladasGeral(canceladas.length);
      }
    } catch (err) {
      console.error('Erro ao buscar total geral de canceladas:', err);
    }
  }, []);

  useEffect(() => {
    buscarTotalCanceladas();
    window.addEventListener('focus', buscarTotalCanceladas);
    return () => window.removeEventListener('focus', buscarTotalCanceladas);
  }, [buscarTotalCanceladas]);

  const filtros = useMemo(() => ({
    filtroStatus,
    filtroOrigem,
    filtroPeriodo,
    dataInicio,
    dataFim
  }), [filtroStatus, filtroOrigem, filtroPeriodo, dataInicio, dataFim]);

  const handleLimparFiltros = () => {
    setFiltroStatus('ATIVAS');
    setFiltroOrigem('TODOS');
    setFiltroPeriodo('TODAS');
    setDataInicio('');
    setDataFim('');
  };

  const handleAtualizarContadores = useCallback((novosContadores) => {
    setContadores({
      ...novosContadores,
      canceladas: totalCanceladasGeral
    });
  }, [totalCanceladasGeral]);

  return (
    <div className={styles.dashboardContainer}>
      <MenuCompras view={view} setView={setView} />

      <div className={styles.conteudoArea}>
        {ETAPAS_COM_FILTRO.includes(view) && (
          <div className={styles.filtroTopoWrapper}>
            <BarraFiltrosCompras
              filtroStatus={filtroStatus}
              setFiltroStatus={setFiltroStatus}
              filtroOrigem={filtroOrigem}
              setFiltroOrigem={setFiltroOrigem}
              filtroPeriodo={filtroPeriodo}
              setFiltroPeriodo={setFiltroPeriodo}
              dataInicio={dataInicio}
              setDataInicio={setDataInicio}
              dataFim={dataFim}
              setDataFim={setDataFim}
              contadores={{
                ...contadores,
                canceladas: totalCanceladasGeral
              }}
              onLimparFiltros={handleLimparFiltros}
              etapaAtual={view}
            />
          </div>
        )}

        <main className={styles.mainContent}>
          {/* Se o filtro Canceladas estiver ativado, exibe a auditoria consolidada de todas as etapas */}
          {filtroStatus === 'CANCELADAS' ? (
            <RequisicoesCanceladasCompras
              filtros={filtros}
              onAtualizarContadores={(c) => {
                setContadores(c);
                if (c && c.total !== undefined) setTotalCanceladasGeral(c.total);
              }}
            />
          ) : (
            <>
              {view === 'requisicoes' && (
                <RequisicaoCompras
                  setView={setView}
                  filtros={filtros}
                  onAtualizarContadores={handleAtualizarContadores}
                />
              )}
              {view === 'concorrencia' && (
                <Concorrencia
                  setView={setView}
                  filtros={filtros}
                  onAtualizarContadores={handleAtualizarContadores}
                />
              )}
              {view === 'orcamentos' && (
                <Orcamentos
                  setView={setView}
                  filtros={filtros}
                  onAtualizarContadores={handleAtualizarContadores}
                />
              )}
              {view === 'compras' && (
                <Compras
                  setView={setView}
                  filtros={filtros}
                  onAtualizarContadores={handleAtualizarContadores}
                />
              )}
              {view === 'entrada' && (
                <EntradaEstoque
                  setView={setView}
                  filtros={filtros}
                  onAtualizarContadores={handleAtualizarContadores}
                />
              )}
              {view === 'divergencias' && <DivergenciasDevolucao setView={setView} />}
              {view === 'arquivocotacoes' && (
                <ArquivoCotacoes
                  filtros={filtros}
                  onAtualizarContadores={handleAtualizarContadores}
                />
              )}
              {view === 'combustivel' && <PainelComprasCombustivel />}
            </>
          )}
        </main>
      </div>
    </div>
  );
};

export default DashboardCompras;
