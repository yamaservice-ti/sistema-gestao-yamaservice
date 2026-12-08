import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import RequisicaoCompras from '../../componentes/DashboardCompras/componentes/RequisicaoCompras';

describe('1. Carregamento Inicial e Estados de Tela (Dashboard Compras)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('1.1. Deve exibir o estado de loading enquanto as requisições estão sendo carregadas', () => {
    // Simula uma resposta que demora para responder
    global.fetch = vi.fn(() => new Promise(() => {}));

    render(
      <RequisicaoCompras
        setView={vi.fn()}
        filtros={{ filtroStatus: 'ATIVAS', filtroOrigem: 'TODOS', filtroPeriodo: 'TODAS' }}
        onAtualizarContadores={vi.fn()}
      />
    );

    expect(screen.getByText(/Carregando requisições.../i)).toBeInTheDocument();
  });

  it('1.2. Deve renderizar corretamente os cards e dados após o retorno com sucesso da API', async () => {
    const mockRequisicoes = [
      {
        id: '100001',
        origem: 'compras_diretoria',
        tipo: 'reposicao',
        status_compras: 'pendente_cotacao',
        status: 'pendente',
        dataCriacao: '2026-03-20T10:00:00.000Z',
        itens: [
          { codigo: 'PRD001', descricao: 'Disco Flap 115mm', quantidade: 5, unidade: 'UN', valor_unitario: 12.5 }
        ]
      },
      {
        id: '100002',
        origem: 'almoxarifado',
        tipo: 'reposicao',
        status_compras: 'pendente_cotacao',
        status: 'pendente',
        dataCriacao: '2026-03-21T11:00:00.000Z',
        itens: [
          { codigo: 'PRD002', descricao: 'Barra Roscada 3/8', quantidade: 2, unidade: 'UN', valor_unitario: 35.0 }
        ]
      }
    ];

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockRequisicoes
    });

    const mockAtualizarContadores = vi.fn();

    render(
      <RequisicaoCompras
        setView={vi.fn()}
        filtros={{ filtroStatus: 'ATIVAS', filtroOrigem: 'TODOS', filtroPeriodo: 'TODAS' }}
        onAtualizarContadores={mockAtualizarContadores}
      />
    );

    // Aguarda o término do loading
    await waitFor(() => {
      expect(screen.queryByText(/Carregando requisições.../i)).not.toBeInTheDocument();
    });

    // Verifica se os badges de identificação estão visíveis
    expect(screen.getByText(/100001/)).toBeInTheDocument();
    expect(screen.getByText(/100002/)).toBeInTheDocument();

    // Clica no card para expandir e verificar os itens internos
    fireEvent.click(screen.getByText(/100001/));
    expect(screen.getByText(/Disco Flap 115mm/i)).toBeInTheDocument();
  });

  it('1.3. Deve exibir o estado vazio (empty state) amigável quando não houver requisições pendentes', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => []
    });

    render(
      <RequisicaoCompras
        setView={vi.fn()}
        filtros={{ filtroStatus: 'ATIVAS', filtroOrigem: 'TODOS', filtroPeriodo: 'TODAS' }}
        onAtualizarContadores={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.queryByText(/Carregando requisições.../i)).not.toBeInTheDocument();
    });

    expect(screen.getByText(/Nenhuma requisição pendente/i)).toBeInTheDocument();
    expect(screen.getByText(/Não há requisições de compras pendentes na fila para o período selecionado/i)).toBeInTheDocument();
  });

  it('1.4. Deve exibir mensagem adequada de empty state quando o filtro por origem não encontrar itens', async () => {
    // Retorna apenas requisição do almoxarifado
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          id: 'REQ-ALMOX-01',
          origem: 'almoxarifado',
          status_compras: 'pendente_cotacao',
          status: 'pendente',
          dataCriacao: '2026-03-20T10:00:00Z',
          itens: [{ codigo: 'PRD01', descricao: 'Broca 8mm', quantidade: 1, unidade: 'UN' }]
        }
      ]
    });

    render(
      <RequisicaoCompras
        setView={vi.fn()}
        filtros={{ filtroStatus: 'ATIVAS', filtroOrigem: 'COMPRAS_DIRETORIA', filtroPeriodo: 'TODAS' }}
        onAtualizarContadores={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.queryByText(/Carregando requisições.../i)).not.toBeInTheDocument();
    });

    expect(screen.getByText(/Nenhuma requisição criada pelo Compras \/ Diretoria encontrada/i)).toBeInTheDocument();
  });

  it('1.5. Deve tratar erro de API (500 / Network Error / Offline) de forma segura sem crashar a aplicação', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    global.fetch = vi.fn().mockRejectedValue(new Error('Falha de conexão com a API (500 Internal Server Error)'));

    render(
      <RequisicaoCompras
        setView={vi.fn()}
        filtros={{ filtroStatus: 'ATIVAS', filtroOrigem: 'TODOS', filtroPeriodo: 'TODAS' }}
        onAtualizarContadores={vi.fn()}
      />
    );

    // O loading deve ser desligado no bloco finally mesmo em caso de erro
    await waitFor(() => {
      expect(screen.queryByText(/Carregando requisições.../i)).not.toBeInTheDocument();
    });

    // Como a lista retornou vazia devido ao erro capturado, cai no fallback seguro
    expect(screen.getByText(/Nenhuma requisição pendente/i)).toBeInTheDocument();
    expect(consoleErrorSpy).toHaveBeenCalled();
  });
});
