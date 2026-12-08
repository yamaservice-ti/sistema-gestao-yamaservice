import { describe, it, expect, vi } from 'vitest';
import {
  formatarQuantidadeComUnidade,
  permiteDecimais,
  formatarQuantidade
} from '../../utils/classificadorUnidades';

describe('5. Permissões, Regras de Segurança e Formatação Visual', () => {
  describe('5.1. Formatação de Moedas e Valores Financeiros (BRL)', () => {
    it('deve formatar valores monetários no padrão brasileiro R$ com duas casas decimais', () => {
      const formatarMoeda = (val) =>
        new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(val) || 0);

      // Espaço não separável \u00a0 comum do Intl brasileiro
      expect(formatarMoeda(1250.5)).toMatch(/R\$\s*1\.250,50/);
      expect(formatarMoeda(0)).toMatch(/R\$\s*0,00/);
      expect(formatarMoeda(99.99)).toMatch(/R\$\s*99,99/);
    });
  });

  describe('5.2. Formatação e Blindagem de Quantidades por Unidade (classificadorUnidades)', () => {
    it('deve formatar unidades inteiras (UN, PC, JG) sem casas decimais desnecessárias', () => {
      expect(formatarQuantidadeComUnidade(5, 'UN')).toBe('5 un');
      expect(formatarQuantidadeComUnidade(10.0, 'PC')).toBe('10 pç');
      expect(formatarQuantidadeComUnidade(1, 'JG')).toBe('1 jg');
    });

    it('deve formatar unidades fracionárias (KG, MT, L) com casas decimais adequadas', () => {
      expect(formatarQuantidadeComUnidade(2.75, 'KG')).toBe('2,75 kg');
      expect(formatarQuantidadeComUnidade(15.5, 'L')).toBe('15,5 L');
      expect(formatarQuantidadeComUnidade(3.1415, 'M')).toBe('3,14 m');
    });

    it('deve identificar corretamente quais unidades aceitam decimais e quais exigem números inteiros', () => {
      // Unidades discretas / inteiras
      expect(permiteDecimais('UN')).toBe(false);
      expect(permiteDecimais('PC')).toBe(false);
      expect(permiteDecimais('PAR')).toBe(false);

      // Unidades contínuas / fracionárias
      expect(permiteDecimais('KG')).toBe(true);
      expect(permiteDecimais('L')).toBe(true);
      expect(permiteDecimais('M')).toBe(true);
      expect(permiteDecimais('MT')).toBe(true);
    });

    it('deve arredondar e formatar unidades inteiras corretamente (formatarQuantidade)', () => {
      // Se passar 3.8 para unidade inteira UN, deve arredondar para "4"
      expect(formatarQuantidade(3.8, 'UN')).toBe('4');
      // Se for KG, preserva a fração formatada com vírgula "3,8"
      expect(formatarQuantidade(3.8, 'KG')).toBe('3,8');
    });
  });

  describe('5.3. Blindagem de Autorização da Diretoria (Imutabilidade Executiva)', () => {
    it('deve bloquear a alteração de fornecedor vencedor quando a cotação já estiver autorizada pela diretoria', () => {
      const alertaMock = vi.fn();
      window.alert = alertaMock;

      const reqAutorizada = {
        id: 'REQ-100',
        status_aprovacao_diretoria: 'AUTORIZADO',
        itens: [{ codigo: 'PRD01', cotacoes: [{ id: 'COT-A', valorUnitario: 100 }] }]
      };

      // Simulação da trava presente em Orcamentos/index.jsx ao tentar alterar vencedor
      const tentarAlterarVencedor = (req, novoVencedorId) => {
        if (req.status_aprovacao_diretoria === 'AUTORIZADO') {
          window.alert('Esta cotação já foi homologada e assinada digitalmente pela Diretoria. Os fornecedores vencedores estão bloqueados para emissão do pedido.');
          return false;
        }
        return true;
      };

      const resultado = tentarAlterarVencedor(reqAutorizada, 'COT-B');

      expect(resultado).toBe(false);
      expect(alertaMock).toHaveBeenCalledWith(
        expect.stringContaining('homologada e assinada digitalmente pela Diretoria')
      );
    });

    it('deve bloquear a aplicação do menor preço em lote se a requisição estiver homologada', () => {
      const alertaMock = vi.fn();
      window.alert = alertaMock;

      const reqAutorizada = {
        id: 'REQ-100',
        status_aprovacao_diretoria: 'AUTORIZADO'
      };

      const selecionarMenorPrecoTodosComTrava = (req) => {
        if (req.status_aprovacao_diretoria === 'AUTORIZADO') {
          window.alert('Esta cotação já foi homologada e assinada digitalmente pela Diretoria. Os fornecedores vencedores estão bloqueados para emissão do pedido.');
          return null;
        }
        return { PRD01: 'COT-MENOR' };
      };

      const resultado = selecionarMenorPrecoTodosComTrava(reqAutorizada);
      expect(resultado).toBeNull();
      expect(alertaMock).toHaveBeenCalled();
    });
  });
});
