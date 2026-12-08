import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import {
  parseDataParaDate,
  checarPeriodo,
  checarStatus,
  checarOrigem,
  aplicarFiltroCompras,
  calcularContadoresCompras
} from '../../utils/filtroComprasHelper';
import BarraFiltrosCompras from '../../componentes/DashboardCompras/componentes/BarraFiltrosCompras';

describe('2. Filtros e Pesquisa no Módulo de Compras', () => {
  describe('2.1. Funções de Filtragem e Parsing de Datas (filtroComprasHelper)', () => {
    it('deve converter datas brasileiras (DD/MM/AAAA) e ISO corretamente', () => {
      const dtBr = parseDataParaDate('25/12/2026');
      expect(dtBr).toBeInstanceOf(Date);
      expect(dtBr.getFullYear()).toBe(2026);
      expect(dtBr.getMonth()).toBe(11); // Dezembro = 11
      expect(dtBr.getDate()).toBe(25);

      const dtIso = parseDataParaDate('2026-06-15T14:30:00.000Z');
      expect(dtIso).toBeInstanceOf(Date);
      expect(dtIso.getFullYear()).toBe(2026);

      // Tratamento de valores inválidos / nulos
      expect(parseDataParaDate(null)).toBeNull();
      expect(parseDataParaDate('')).toBeNull();
      expect(parseDataParaDate('data-invalida')).toBeNull();
    });

    it('deve filtrar corretamente por período: HOJE, SEMANA, MES e PERSONALIZADO', () => {
      const hoje = new Date();
      const mesPassado = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 10);

      // Filtro HOJE
      expect(checarPeriodo(hoje, 'HOJE', '', '')).toBe(true);
      expect(checarPeriodo(mesPassado, 'HOJE', '', '')).toBe(false);

      // Filtro TODAS (deve aceitar qualquer data)
      expect(checarPeriodo(mesPassado, 'TODAS', '', '')).toBe(true);
      expect(checarPeriodo(null, 'TODAS', '', '')).toBe(true);

      // Filtro PERSONALIZADO com limites de início e fim
      const dtDentro = new Date(2026, 4, 15); // 15 de Maio de 2026
      const dtFora = new Date(2026, 5, 20);   // 20 de Junho de 2026
      expect(checarPeriodo(dtDentro, 'PERSONALIZADO', '2026-05-01', '2026-05-31')).toBe(true);
      expect(checarPeriodo(dtFora, 'PERSONALIZADO', '2026-05-01', '2026-05-31')).toBe(false);
    });

    it('deve filtrar status de requisição: ATIVAS vs CANCELADAS', () => {
      const reqAtiva = { id: '1', status: 'pendente', status_compras: 'em_concorrencia' };
      const reqCancelada1 = { id: '2', status: 'cancelado', status_compras: 'em_concorrencia' };
      const reqCancelada2 = { id: '3', status: 'concluido', status_compras: 'cancelado' };

      expect(checarStatus(reqAtiva, 'ATIVAS')).toBe(true);
      expect(checarStatus(reqAtiva, 'CANCELADAS')).toBe(false);

      expect(checarStatus(reqCancelada1, 'ATIVAS')).toBe(false);
      expect(checarStatus(reqCancelada1, 'CANCELADAS')).toBe(true);

      expect(checarStatus(reqCancelada2, 'ATIVAS')).toBe(false);
      expect(checarStatus(reqCancelada2, 'CANCELADAS')).toBe(true);
    });

    it('deve filtrar origem: COMPRAS_DIRETORIA vs ALMOXARIFADO', () => {
      const reqDiretoria = { id: '1', origem: 'compras_diretoria' };
      const reqAlmox = { id: '2', origem: 'almoxarifado' };

      expect(checarOrigem(reqDiretoria, 'COMPRAS_DIRETORIA')).toBe(true);
      expect(checarOrigem(reqDiretoria, 'ALMOXARIFADO')).toBe(false);
      expect(checarOrigem(reqDiretoria, 'TODOS')).toBe(true);

      expect(checarOrigem(reqAlmox, 'COMPRAS_DIRETORIA')).toBe(false);
      expect(checarOrigem(reqAlmox, 'ALMOXARIFADO')).toBe(true);
      expect(checarOrigem(reqAlmox, 'TODOS')).toBe(true);
    });

    it('deve calcular os contadores matematicamente corretos com base nos filtros', () => {
      const listaMista = [
        { id: '1', origem: 'compras_diretoria', status: 'pendente', dataCriacao: new Date().toISOString() },
        { id: '2', origem: 'almoxarifado', status: 'pendente', dataCriacao: new Date().toISOString() },
        { id: '3', origem: 'almoxarifado', status: 'cancelado', dataCriacao: new Date().toISOString() }
      ];

      const contadoresAtivas = calcularContadoresCompras(listaMista, { filtroPeriodo: 'TODAS', filtroStatus: 'ATIVAS' });
      expect(contadoresAtivas.total).toBe(2);
      expect(contadoresAtivas.diretoria).toBe(1);
      expect(contadoresAtivas.almoxarifado).toBe(1);
      expect(contadoresAtivas.canceladas).toBe(1);
      expect(contadoresAtivas.ativas).toBe(2);

      const contadoresCanceladas = calcularContadoresCompras(listaMista, { filtroPeriodo: 'TODAS', filtroStatus: 'CANCELADAS' });
      expect(contadoresCanceladas.total).toBe(1);
      expect(contadoresCanceladas.canceladas).toBe(1);
    });
  });

  describe('2.2. Componente de Interface BarraFiltrosCompras', () => {
    it('deve disparar callbacks ao trocar filtros de status, origem e período', () => {
      const setFiltroStatus = vi.fn();
      const setFiltroOrigem = vi.fn();
      const setFiltroPeriodo = vi.fn();
      const onLimparFiltros = vi.fn();

      render(
        <BarraFiltrosCompras
          filtroStatus="ATIVAS"
          setFiltroStatus={setFiltroStatus}
          filtroOrigem="TODOS"
          setFiltroOrigem={setFiltroOrigem}
          filtroPeriodo="TODAS"
          setFiltroPeriodo={setFiltroPeriodo}
          contadores={{ total: 10, diretoria: 4, almoxarifado: 6, canceladas: 2, ativas: 10 }}
          onLimparFiltros={onLimparFiltros}
          etapaAtual="concorrencia"
        />
      );

      // Troca para Canceladas
      const btnCanceladas = screen.getByText(/Canceladas/i);
      fireEvent.click(btnCanceladas);
      expect(setFiltroStatus).toHaveBeenCalledWith('CANCELADAS');

      // Troca para Compras / Diretoria
      const btnDiretoria = screen.getByText(/Diretoria/i);
      fireEvent.click(btnDiretoria);
      expect(setFiltroOrigem).toHaveBeenCalledWith('COMPRAS_DIRETORIA');

      // Troca para Hoje
      const btnHoje = screen.getByText(/Hoje/i);
      fireEvent.click(btnHoje);
      expect(setFiltroPeriodo).toHaveBeenCalledWith('HOJE');
    });

    it('deve exibir o botão "Limpar Filtros" apenas quando houver filtros aplicados e acionar callback', () => {
      const onLimparFiltros = vi.fn();

      const { rerender } = render(
        <BarraFiltrosCompras
          filtroStatus="ATIVAS"
          filtroOrigem="TODOS"
          filtroPeriodo="TODAS"
          onLimparFiltros={onLimparFiltros}
        />
      );

      // Com filtros padrão, o botão de limpar NÃO deve aparecer
      expect(screen.queryByText(/Limpar Filtros/i)).not.toBeInTheDocument();

      // Com filtro não padrão, o botão DEVE aparecer
      rerender(
        <BarraFiltrosCompras
          filtroStatus="CANCELADAS"
          filtroOrigem="TODOS"
          filtroPeriodo="TODAS"
          onLimparFiltros={onLimparFiltros}
        />
      );

      const btnLimpar = screen.getByText(/Limpar Filtros/i);
      expect(btnLimpar).toBeInTheDocument();

      fireEvent.click(btnLimpar);
      expect(onLimparFiltros).toHaveBeenCalledTimes(1);
    });
  });
});
