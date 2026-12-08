import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import MenuCompras from '../../componentes/DashboardCompras/componentes/MenuCompras';
import RequisicaoCompras from '../../componentes/DashboardCompras/componentes/RequisicaoCompras';

describe('4. Ações do Usuário, Navegação e Abertura de Modais', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('4.1. Navegação pelo Menu Lateral de Compras (MenuCompras)', () => {
    it('deve disparar setView corretamente ao clicar nos botões das etapas', () => {
      const setView = vi.fn();

      // Mock da requisição de divergências
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => []
      });

      render(<MenuCompras view="requisicoes" setView={setView} />);

      // Clica em Concorrência
      const btnConcorrencia = screen.getByText(/Concorrência/i);
      fireEvent.click(btnConcorrencia);
      expect(setView).toHaveBeenCalledWith('concorrencia');

      // Clica em Orçamentos
      const btnOrcamentos = screen.getByText(/Orçamentos/i);
      fireEvent.click(btnOrcamentos);
      expect(setView).toHaveBeenCalledWith('orcamentos');

      // Clica em Compras / Pedidos
      const btnCompras = screen.getByText(/Compras \/ Pedidos/i);
      fireEvent.click(btnCompras);
      expect(setView).toHaveBeenCalledWith('compras');
    });

    it('deve permitir recolher e expandir o menu lateral', () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => []
      });

      render(<MenuCompras view="requisicoes" setView={vi.fn()} />);

      const btnCollapse = screen.getByTitle(/Recuar Menu/i);
      expect(btnCollapse).toBeInTheDocument();

      fireEvent.click(btnCollapse);
      // Ao recolher, o título do botão vira "Expandir Menu"
      expect(screen.getByTitle(/Expandir Menu/i)).toBeInTheDocument();
    });
  });

  describe('4.2. Avanço de Etapa da Requisição (Fila para Concorrência)', () => {
    it('deve chamar o endpoint /api/requisicoes/:id/avancar-etapa e redirecionar para concorrencia', async () => {
      const mockRequisicoes = [
        {
          id: 'REQ-123456',
          origem: 'compras_diretoria',
          tipo: 'reposicao',
          status_compras: 'pendente_cotacao',
          status: 'pendente',
          dataCriacao: new Date().toISOString(),
          itens: [{ codigo: 'PRD10', descricao: 'Chave Philips', quantidade: 2, unidade: 'UN' }]
        }
      ];

      global.fetch = vi.fn().mockImplementation((url, opts) => {
        if (url === '/api/requisicoes' && !opts) {
          return Promise.resolve({
            ok: true,
            json: async () => mockRequisicoes
          });
        }
        if (url.includes('/avancar-etapa') && opts?.method === 'POST') {
          return Promise.resolve({
            ok: true,
            json: async () => ({ sucesso: true })
          });
        }
        return Promise.resolve({ ok: true, json: async () => ({}) });
      });

      const setView = vi.fn();

      render(
        <RequisicaoCompras
          setView={setView}
          filtros={{ filtroStatus: 'ATIVAS', filtroOrigem: 'TODOS', filtroPeriodo: 'TODAS' }}
          onAtualizarContadores={vi.fn()}
        />
      );

      // Espera o carregamento inicial da requisição
      await waitFor(() => {
        expect(screen.getByText('#123456')).toBeInTheDocument();
      });

      // Clica no cabeçalho do card para expandir
      fireEvent.click(screen.getByText('#123456'));

      await waitFor(() => {
        expect(screen.getByText(/Chave Philips/i)).toBeInTheDocument();
      });

      // Localiza o botão "Iniciar Cotação"
      const btnIniciarCotacao = screen.getByText(/Iniciar Cotação/i);
      expect(btnIniciarCotacao).toBeInTheDocument();

      fireEvent.click(btnIniciarCotacao);

      // Verifica se chamou a API de avanço com novoStatus = em_concorrencia
      await waitFor(() => {
        expect(global.fetch).toHaveBeenCalledWith(
          '/api/requisicoes/REQ-123456/avancar-etapa',
          expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({ novoStatus: 'em_concorrencia' })
          })
        );
        // E automaticamente direciona o usuário para a tela de Concorrência
        expect(setView).toHaveBeenCalledWith('concorrencia');
      });
    });
  });

  describe('4.3. Abertura do Modal de Substituição de Peça', () => {
    it('deve abrir o modal de substituição com a peça selecionada', async () => {
      const mockRequisicoes = [
        {
          id: 'REQ-000999',
          origem: 'almoxarifado',
          status_compras: 'pendente_cotacao',
          status: 'pendente',
          dataCriacao: new Date().toISOString(),
          itens: [{ codigo: 'PRD99', descricao: 'Broca de Aço Rápido 6mm', quantidade: 5, unidade: 'UN' }]
        }
      ];

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockRequisicoes
      });

      render(
        <RequisicaoCompras
          setView={vi.fn()}
          filtros={{ filtroStatus: 'ATIVAS', filtroOrigem: 'TODOS', filtroPeriodo: 'TODAS' }}
          onAtualizarContadores={vi.fn()}
        />
      );

      await waitFor(() => {
        expect(screen.getByText(/000999/)).toBeInTheDocument();
      });

      // Clica para expandir o card
      fireEvent.click(screen.getByText(/000999/));

      await waitFor(() => {
        expect(screen.getByText(/Broca de Aço Rápido 6mm/i)).toBeInTheDocument();
      });

      const btnSubstituir = screen.getByTitle(/Substituir Peça por Similar/i);
      fireEvent.click(btnSubstituir);

      // Modal de substituição deve abrir na tela
      await waitFor(() => {
        expect(screen.getByText(/Substituição por Similaridade/i)).toBeInTheDocument();
      });
    });
  });
});
