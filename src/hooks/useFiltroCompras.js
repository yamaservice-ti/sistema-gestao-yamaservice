import { useMemo, useEffect, useRef } from 'react';
import {
  aplicarFiltroCompras,
  calcularContadoresCompras
} from '../utils/filtroComprasHelper';

/**
 * Hook para padronizar a aplicação de filtros em qualquer tela do Dashboard de Compras.
 * 
 * @param {Array} listaBase - Array de requisições ou cotações da etapa atual
 * @param {Object} filtros - { filtroStatus, filtroOrigem, filtroPeriodo, dataInicio, dataFim }
 * @param {Function} onAtualizarContadores - Callback para informar contadores calculados ao Dashboard
 * @param {Object} opcoes - { getOrigem, getData } customizados se aplicável
 * @returns {Array} Itens filtrados prontos para exibição
 */
export const useFiltroCompras = (
  listaBase = [],
  filtros = {},
  onAtualizarContadores = null,
  opcoes = {}
) => {
  const getOrigem = opcoes?.getOrigem;
  const getData = opcoes?.getData;
  const prevContadoresRef = useRef(null);

  // 1. Calcula os contadores com base nos filtros selecionados
  const contadores = useMemo(() => {
    return calcularContadoresCompras(listaBase, filtros, { getOrigem, getData });
  }, [
    listaBase,
    filtros.filtroStatus,
    filtros.filtroPeriodo,
    filtros.dataInicio,
    filtros.dataFim,
    getOrigem,
    getData
  ]);

  // 2. Notifica o componente pai (Barra de Filtros no Dashboard) apenas se houver alteração real nos valores
  useEffect(() => {
    if (typeof onAtualizarContadores === 'function') {
      const prev = prevContadoresRef.current;
      const mudou = !prev ||
        prev.total !== contadores.total ||
        prev.almoxarifado !== contadores.almoxarifado ||
        prev.diretoria !== contadores.diretoria ||
        prev.canceladas !== contadores.canceladas ||
        prev.ativas !== contadores.ativas;

      if (mudou) {
        prevContadoresRef.current = contadores;
        onAtualizarContadores(contadores);
      }
    }
  }, [contadores, onAtualizarContadores]);

  // 3. Aplica todos os filtros (Status + Origem + Data) aos itens
  const itensFiltrados = useMemo(() => {
    if (!Array.isArray(listaBase)) return [];
    return listaBase.filter(item =>
      aplicarFiltroCompras(item, filtros, { getOrigem, getData })
    );
  }, [
    listaBase,
    filtros.filtroStatus,
    filtros.filtroOrigem,
    filtros.filtroPeriodo,
    filtros.dataInicio,
    filtros.dataFim,
    getOrigem,
    getData
  ]);

  return itensFiltrados;
};

export default useFiltroCompras;
