import { describe, it, expect } from 'vitest';
import {
  deduplicarCotacoes,
  obterCapacidadeEfetiva,
  calcularQtdEmbalagens,
  obterPrecoUnitarioEquivalente,
  calcularSubtotalOpcao,
  obterDetalhesCotacaoItem,
  calcularResumoFornecedoresCotacao,
  calcularBreakdownCotacaoRequisicao,
  detectarMarca,
  resolverCapacidadePacoteExtracao,
  selecionarMenorCotacaoItem,
  obterOpcoesEmbalagem,
  isItemOcultoOrcamento,
  filtrarItensAtivosOrcamento,
  normalizarDescontoGlobal,
  extrairDescontosLinhaCotacao,
  obterDescontoGlobalFornecedor,
  formatarDescontoItemTexto
} from '../../utils/cotacoesHelper';
import {
  montarCotacaoPortalItem,
  aplicarCotacaoExternaNaRequisicao,
  calcularValorTotalOrcamentoAtivo,
  prepararDesmembramentoRequisicao,
  prepararItensPedidoComDescontosFornecedor
} from '../../../back-end/src/utils/cotacaoPortalHelper';

describe('3. Cálculos, Listagens e Regras de Negócio de Cotações', () => {
  describe('3.1. Deduplicação e Sanitização de Cotações (deduplicarCotacoes)', () => {
    it('deve eliminar cotações duplicadas de um mesmo fornecedor preservando a mais completa', () => {
      const cotacoesBrutas = [
        { id: '1', fornecedorId: 'FORN_10', valorUnitario: '' },
        { id: '2', fornecedorId: 'FORN_10', valorUnitario: '150.00', previsaoDias: 3 },
        { id: '3', fornecedorId: 'FORN_20', valorUnitario: '200.00' }
      ];

      const resultado = deduplicarCotacoes(cotacoesBrutas);
      expect(resultado).toHaveLength(2);

      // Deve preservar a cotação com valor preenchido para o FORN_10
      const c10 = resultado.find(c => c.fornecedorId === 'FORN_10');
      expect(c10).toBeDefined();
      expect(c10.valorUnitario).toBe('150.00');
      expect(c10.previsaoDias).toBe(3);
    });

    it('deve retornar array vazio com segurança caso receba dados nulos ou indefinidos', () => {
      expect(deduplicarCotacoes(null)).toEqual([]);
      expect(deduplicarCotacoes(undefined)).toEqual([]);
      expect(deduplicarCotacoes([])).toEqual([]);
    });
  });

  describe('3.2. Conversão de Embalagens e Preço Unitário Equivalente', () => {
    it('deve obter capacidade efetiva correta para galões, caixas e pacotes', () => {
      expect(obterCapacidadeEfetiva('Galão', 5)).toBe(5);
      expect(obterCapacidadeEfetiva('Caixa', 100)).toBe(100);
      expect(obterCapacidadeEfetiva('Unidade', 1)).toBe(1);
      // Se não informado ou zero, fallback é 1
      expect(obterCapacidadeEfetiva('Pacote', 0)).toBe(1);
    });

    it('deve calcular a quantidade correta de embalagens com base na demanda', () => {
      // 10 unidades pedidas em caixas de 5 = 2 caixas
      expect(calcularQtdEmbalagens(10, 'Caixa', 5)).toBe(2);
      // 11 unidades pedidas em caixas de 5 = 3 caixas (arredondamento para cima via Math.ceil)
      expect(calcularQtdEmbalagens(11, 'Caixa', 5)).toBe(3);
      // Unidade simples: 10 pedidas = 10
      expect(calcularQtdEmbalagens(10, 'Unidade', 1)).toBe(10);
    });

    it('deve calcular o preço unitário equivalente por item base para comparação justa', () => {
      // Uma caixa custa R$ 50,00 e vem com 5 unidades -> R$ 10,00 por unidade
      const cotacaoEmbalagem = {
        valorUnitario: 50.0,
        tipoUnidade: 'Caixa',
        quantidadePacote: 5
      };
      const precoUnit = obterPrecoUnitarioEquivalente(cotacaoEmbalagem);
      expect(precoUnit).toBe(10.0);
    });
  });

  describe('3.3. Subtotais com Descontos e Quantidades Parciais', () => {
    it('deve calcular subtotal direto: valorUnitario * quantidade', () => {
      const cotacaoSimples = { valorUnitario: 25.0 };
      const subtotal = calcularSubtotalOpcao(cotacaoSimples, 4);
      expect(subtotal).toBe(100.0);
    });

    it('deve calcular subtotal de embalagem: valorDaEmbalagem * qtdEmbalagensNecessarias', () => {
      // Pediu 7 litros. Fornecedor vende galão de 5 litros a R$ 80,00.
      // Precisa de 2 galões = R$ 160,00.
      const cotacaoGalao = {
        valorUnitario: 80.0,
        tipoUnidade: 'Galão',
        quantidadePacote: 5
      };
      const subtotal = calcularSubtotalOpcao(cotacaoGalao, 7);
      expect(subtotal).toBe(160.0);
    });

    it('deve respeitar quantidadeCotada parcial quando informada pelo fornecedor', () => {
      // Pediu 10 unidades, mas fornecedor só tem 6 unidades em estoque a R$ 20,00
      const cotacaoParcial = {
        valorUnitario: 20.0,
        quantidadeCotada: 6
      };
      const subtotal = calcularSubtotalOpcao(cotacaoParcial, 10);
      expect(subtotal).toBe(120.0); // 6 * 20 = 120 (e não 10 * 20)
    });

    it('deve tratar tipoUnidade === Unidade com quantidadePacote > 1, descontos e cotações parciais (casos reais Req #645291)', () => {
      // Caso 1: NEGRAO no PRD11378 (800 un solicitadas -> 16 CXC c/ 50 a R$ 68,39/CXC)
      const cotNegraoPrd11378 = {
        id: 'cot_negrao_11378',
        fornecedorId: 'NEGRAO',
        valorUnitario: 68.39,
        tipoUnidade: 'CXC',
        quantidadePacote: 50,
        quantidadeCotada: 16,
        valorTotal: 1094.16
      };
      const detNegrao = obterDetalhesCotacaoItem(cotNegraoPrd11378, 800, 'un');
      expect(detNegrao.isEmbalagem).toBe(true);
      expect(detNegrao.capacidade).toBe(50);
      expect(detNegrao.qtdComprar).toBe(16);
      expect(detNegrao.qtdAtendida).toBe(800);
      expect(detNegrao.isParcial).toBe(false);
      expect(Number(detNegrao.precoUnitarioEquivalente.toFixed(2))).toBe(1.37);
      expect(detNegrao.subtotal).toBe(1094.16);
      expect(detNegrao.resumoEmbalagem).toContain('16 CXC c/ 50');

      // Caso 2: ROLFER no PRD09816 (200 UN solicitadas, tipoUnidade = 'Unidade', quantidadePacote = 2 residual, quantidadeCotada = 150, valorUnitario = 11.00, valorTotal = 1650.00)
      // Deve manter unitário R$ 11,00 (consistente entre Orçamentos e Diretor) e acusar parcial 150 de 200 UN
      const cotRolferPrd09816 = {
        id: 'cot_rolfer_09816',
        fornecedorId: 'ROLFER',
        valorUnitario: 11.00,
        tipoUnidade: 'Unidade',
        quantidadePacote: 2,
        quantidadeCotada: 150,
        valorTotal: 1650.00
      };
      const detRolfer = obterDetalhesCotacaoItem(cotRolferPrd09816, 200, 'UN');
      expect(detRolfer.isEmbalagem).toBe(false);
      expect(detRolfer.precoUnitarioEquivalente).toBe(11.00);
      expect(detRolfer.subtotal).toBe(1650.00);
      expect(detRolfer.qtdAtendida).toBe(150);
      expect(detRolfer.isParcial).toBe(true);

      // Caso 2.1: NEGRAO nos itens com embalagem que atendem 100% (ou mais) da quantidade solicitada -> NÃO podem acusar isParcial falso
      const itensEmbalagemCompletaNegrao = [
        { cod: 'PRD11378', qtdPedida: 800, tipoUnidade: 'CXC', quantidadePacote: 50, quantidadeCotada: 16, valorUnitario: 68.39, esperadoAtendido: 800 },
        { cod: 'PRD05016', qtdPedida: 20, tipoUnidade: 'CXB', quantidadePacote: 10, quantidadeCotada: 2, valorUnitario: 206.25, esperadoAtendido: 20 },
        { cod: 'PRD09816', qtdPedida: 200, tipoUnidade: 'CXB', quantidadePacote: 10, quantidadeCotada: 20, valorUnitario: 86.00, esperadoAtendido: 200 },
        { cod: 'PRD10934', qtdPedida: 100, tipoUnidade: 'CXB', quantidadePacote: 10, quantidadeCotada: 10, valorUnitario: 61.00, esperadoAtendido: 100 },
        { cod: 'PRD07904', qtdPedida: 50, tipoUnidade: 'CXD', quantidadePacote: 20, quantidadeCotada: 3, valorUnitario: 115.15, esperadoAtendido: 60 },
        { cod: 'PRD06957', qtdPedida: 200, tipoUnidade: 'PEC', quantidadePacote: 50, quantidadeCotada: 4, valorUnitario: 10.08, esperadoAtendido: 200 },
        { cod: 'PRD03166', qtdPedida: 500, tipoUnidade: 'SCA', quantidadePacote: 50, quantidadeCotada: 10, valorUnitario: 74.00, esperadoAtendido: 500 }
      ];
      itensEmbalagemCompletaNegrao.forEach((c) => {
        const det = obterDetalhesCotacaoItem(c, c.qtdPedida, 'UN');
        expect(det.isEmbalagem).toBe(true);
        expect(det.qtdAtendida).toBe(c.esperadoAtendido);
        expect(det.isParcial).toBe(false);
      });

      // Caso 3: PRD07695 (cotação parcial em embalagem: 2 CXB c/ 12 = 24 un de 100 solicitadas)
      const cotParcialCxb = {
        id: 'cot_parcial_07695',
        fornecedorId: 'NEGRAO',
        valorUnitario: 45.00,
        tipoUnidade: 'CXB',
        quantidadePacote: 12,
        quantidadeCotada: 2,
        valorTotal: 90.00
      };
      const detParcialCxb = obterDetalhesCotacaoItem(cotParcialCxb, 100, 'un');
      expect(detParcialCxb.isEmbalagem).toBe(true);
      expect(detParcialCxb.qtdAtendida).toBe(24);
      expect(detParcialCxb.isParcial).toBe(true);
      expect(detParcialCxb.subtotal).toBe(90.00);

      // Caso 3.1: DFIX no PRD07904 (cotação parcial unitária: 35 de 50 UN)
      const detParcialDfix07904 = obterDetalhesCotacaoItem(
        { id: 'cot_dfix_07904', fornecedorId: 'DFIX', valorUnitario: 14.75, tipoUnidade: 'Unidade', quantidadePacote: 1, quantidadeCotada: 35 },
        50,
        'UN'
      );
      expect(detParcialDfix07904.isEmbalagem).toBe(false);
      expect(detParcialDfix07904.qtdAtendida).toBe(35);
      expect(detParcialDfix07904.isParcial).toBe(true);

      // Caso 4: DFIX no PRD03166 (cotação parcial unitária PEC c/ 1: 79 un de 500 solicitadas)
      const cotParcialDfix = {
        id: 'cot_dfix_03166',
        fornecedorId: 'DFIX',
        valorUnitario: 3.50,
        tipoUnidade: 'PEC',
        quantidadePacote: 1,
        quantidadeCotada: 79,
        valorTotal: 276.50
      };
      const detParcialDfix = obterDetalhesCotacaoItem(cotParcialDfix, 500, 'un');
      expect(detParcialDfix.isEmbalagem).toBe(false);
      expect(detParcialDfix.precoUnitarioEquivalente).toBe(3.50);
      expect(detParcialDfix.qtdAtendida).toBe(79);
      expect(detParcialDfix.isParcial).toBe(true);
      expect(detParcialDfix.subtotal).toBe(276.50);

      // Caso 4.1: Item 8 #PRD06957 (Bucha N10, 200 UN) da NEGRAO com tipoUnidade = 'PEC' (Pacote Omie), quantidadePacote = 50
      const cotNegraoPrd06957ComQtdCotada = {
        id: 'cot_mwnyqgu5_irzfwm',
        fornecedorId: 'NEGRAO',
        valorUnitario: 10.08,
        tipoUnidade: 'PEC',
        quantidadePacote: 50,
        quantidadeCotada: 4,
        valorTotal: 40.32
      };
      const detPecComCotada = obterDetalhesCotacaoItem(cotNegraoPrd06957ComQtdCotada, 200, 'un');
      expect(detPecComCotada.isEmbalagem).toBe(true);
      expect(detPecComCotada.rotuloTipo).toBe('PEC');
      expect(detPecComCotada.capacidade).toBe(50);
      expect(detPecComCotada.qtdComprar).toBe(4);
      expect(detPecComCotada.qtdAtendida).toBe(200);
      expect(detPecComCotada.isParcial).toBe(false);
      expect(detPecComCotada.precoUnitarioEquivalente).toBeCloseTo(0.2016, 4);
      expect(detPecComCotada.subtotal).toBe(40.32);
      expect(detPecComCotada.resumoEmbalagem).toContain('4 PEC c/ 50');

      // Mesmo item PEC c/ 50 sem quantidadeCotada preenchida (deve calcular 200 / 50 = 4 pacotes)
      expect(calcularQtdEmbalagens(200, 'PEC', 50)).toBe(4);
      const detPecSemCotada = obterDetalhesCotacaoItem(
        { valorUnitario: 10.08, tipoUnidade: 'PEC', quantidadePacote: 50 },
        200,
        'un'
      );
      expect(detPecSemCotada.isEmbalagem).toBe(true);
      expect(detPecSemCotada.rotuloTipo).toBe('PEC');
      expect(detPecSemCotada.qtdComprar).toBe(4);
      expect(detPecSemCotada.qtdAtendida).toBe(200);
      expect(detPecSemCotada.subtotal).toBeCloseTo(40.32, 2);

      // Caso 5: Consolidação dos 9 itens da Req #645291 no Dashboard Diretor (Investimento Proposto + Cards de Fornecedores com Compra Dividida 8 NEGRAO + 1 DFIX)
      const codigos = [
        'PRD11378', 'PRD05016', 'PRD07015',
        'PRD07695', 'PRD09816', 'PRD10934',
        'PRD07904', 'PRD06957', 'PRD03166'
      ];
      // NEGRAO vence 8 itens (índices 0, 1, 3, 4, 5, 6, 7, 8 -> soma = 4188.74); no índice 2 (PRD07015) cotou 1934.00 -> totalGeral = 6122.74
      const totaisNegrao = [1094.16, 412.50, 1934.00, 90.00, 740.00, 610.00, 345.46, 40.32, 856.30]; // Soma global = 6122.74 | Soma 8 vencidos = 4188.74
      // DFIX vence 1 item (índice 2 -> 1273.00); nos demais 8 itens soma 7044.61 -> totalGeral = 8317.61
      const totaisDfix = [1450.00, 620.00, 1273.00, 410.00, 1085.00, 890.00, 516.11, 1797.00, 276.50]; // Soma global = 8317.61 | Soma 1 vencido = 1273.00
      const totaisTchfix = [1120.00, 412.50, 58.00, 380.00, 1485.00, 520.00, 310.46, 1144.70, 646.50]; // Soma global = 6077.16
      const totaisRolfer = [1680.00, 710.00, 110.00, 520.00, 1650.00, 980.00, 648.60, 1840.00, 1100.00]; // Soma global = 9238.60

      // Vencedores selecionados: 8 itens na NEGRAO e 1 item (PRD07015, índice 2) na DFIX
      const vencedoresReq645291 = {
        PRD11378: 'neg_0',
        PRD05016: 'neg_1',
        PRD07015: 'dfix_2',
        PRD07695: 'neg_3',
        PRD09816: 'neg_4',
        PRD10934: 'neg_5',
        PRD07904: 'neg_6',
        PRD06957: 'neg_7',
        PRD03166: 'neg_8'
      };

      const itensMock = codigos.map((cod, idx) => ({
        codigo: cod,
        quantidade: 800,
        unidade: 'UN',
        cotacoes: [
          {
            id: `neg_${idx}`,
            fornecedorId: 'NEGRAO',
            fornecedorNome: 'NEGRAO',
            valorUnitario: 68.39,
            tipoUnidade: 'CXC',
            quantidadePacote: 50,
            quantidadeCotada: 16,
            valorTotal: totaisNegrao[idx]
          },
          {
            id: `dfix_${idx}`,
            fornecedorId: 'DFIX',
            fornecedorNome: 'DFIX',
            valorUnitario: 72.50,
            tipoUnidade: 'CXC',
            quantidadePacote: 50,
            quantidadeCotada: 16,
            valorTotal: totaisDfix[idx]
          },
          {
            id: `tch_${idx}`,
            fornecedorId: 'TCHFIX',
            fornecedorNome: 'TCHFIX',
            valorUnitario: 70.00,
            tipoUnidade: 'CXC',
            quantidadePacote: 50,
            quantidadeCotada: 16,
            valorTotal: totaisTchfix[idx]
          },
          {
            id: `rol_${idx}`,
            fornecedorId: 'ROLFER',
            fornecedorNome: 'ROLFER',
            valorUnitario: 105.00,
            tipoUnidade: 'CXC',
            quantidadePacote: 50,
            quantidadeCotada: 16,
            valorTotal: totaisRolfer[idx]
          }
        ]
      }));

      const resumoCards = calcularResumoFornecedoresCotacao(itensMock, vencedoresReq645291);
      const cardNegrao = resumoCards.find(f => f.fornId === 'NEGRAO');
      const cardDfix = resumoCards.find(f => f.fornId === 'DFIX');
      const cardTchfix = resumoCards.find(f => f.fornId === 'TCHFIX');
      const cardRolfer = resumoCards.find(f => f.fornId === 'ROLFER');

      // Validação estrita de totalSelecionado (A Comprar) vs totalGeral (Cotação Global)
      expect(cardNegrao.qtdItensSelecionados).toBe(8);
      expect(cardNegrao.qtdItensCotados).toBe(9);
      expect(cardNegrao.totalSelecionado).toBe(4188.74);
      expect(cardNegrao.totalGeral).toBe(6122.74);

      expect(cardDfix.qtdItensSelecionados).toBe(1);
      expect(cardDfix.qtdItensCotados).toBe(9);
      expect(cardDfix.totalSelecionado).toBe(1273.00);
      expect(cardDfix.totalGeral).toBe(8317.61);

      expect(cardTchfix.qtdItensSelecionados).toBe(0);
      expect(cardTchfix.totalSelecionado).toBe(0);
      expect(cardTchfix.totalGeral).toBe(6077.16);

      expect(cardRolfer.qtdItensSelecionados).toBe(0);
      expect(cardRolfer.totalSelecionado).toBe(0);
      expect(cardRolfer.totalGeral).toBe(9238.60);

      // A soma dos totalSelecionado dos fornecedores vencedores fecha exatamente com o Investimento Proposto (R$ 5.461,74)
      const somaTotalSelecionado = resumoCards.reduce((acc, f) => acc + f.totalSelecionado, 0);
      expect(Number(somaTotalSelecionado.toFixed(2))).toBe(5461.74);
    });
  });

  describe('3.5. Detecção de Marca e Rastreabilidade do Fornecedor (detectarMarca, codigoFornecedor, descricaoFornecedor)', () => {
    it('deve extrair a marca corretamente do sufixo da descrição do fornecedor (- BOSCH, - CISER, - WORKER, - DE TONI)', () => {
      // Caso 1: NEGRAO PRD11378 (DISCO CORTE INOX 115X1,0X22,23MM STD - BOSCH)
      const cotBosch = {
        descricaoFornecedor: 'DISCO CORTE INOX 115X1,0X22,23MM STD - BOSCH',
        codigoFornecedor: '482870'
      };
      const itemAlmox1 = {
        codigo: 'PRD11378',
        descricao: 'DISCO DE CORTE INOX 4" 115X1,0X22,23MM STD NORTON'
      };
      expect(detectarMarca(cotBosch, itemAlmox1)).toBe('BOSCH');

      // Caso 2: NEGRAO PRD10934 (BARRA ROSCADA UNC POL 1/2" 1M - CISER)
      const cotCiser = {
        descricaoFornecedor: 'BARRA ROSCADA UNC POL 1/2" 1M - CISER',
        codigoFornecedor: '89435'
      };
      const itemAlmox2 = {
        codigo: 'PRD10934',
        descricao: 'BARRA ROSCADA UNC ZB 1/2" 1M - WORKER'
      };
      expect(detectarMarca(cotCiser, itemAlmox2)).toBe('CISER');

      // Caso 3: NEGRAO PRD05016 (DOBRADICA GONZO 5/8" PINO FIXO - DE TONI)
      const cotDeToni = {
        descricaoFornecedor: 'DOBRADICA GONZO 5/8" PINO FIXO - DE TONI',
        codigoFornecedor: '146560'
      };
      expect(detectarMarca(cotDeToni, {})).toBe('DE TONI');

      // Caso 4: NEGRAO PRD07904 (BROCA SDS PLUS 10X260MM - WORKER)
      const cotWorker = {
        descricaoFornecedor: 'BROCA SDS PLUS 10X260MM - WORKER',
        codigoFornecedor: '491926'
      };
      expect(detectarMarca(cotWorker, {})).toBe('WORKER');
    });

    it('deve priorizar marca explicitamente cadastrada na cotação caso exista', () => {
      const cotExplicit = {
        marca: 'starrett',
        descricaoFornecedor: 'LAMINA DE SERRA MANUAL BI-METAL - NORTON'
      };
      expect(detectarMarca(cotExplicit, {})).toBe('STARRETT');
    });

    it('deve identificar marcas conhecidas de ferramentas e suprimentos mesmo sem hífen', () => {
      const cotTekbond = {
        descricaoFornecedor: 'ADESIVO INSTANTANEO 793 TEKBOND 20G'
      };
      expect(detectarMarca(cotTekbond, {})).toBe('TEKBOND');

      const cotPlastilit = {
        descricaoFornecedor: 'TUBO SOLDAVEL 25MM 6M PLASTILIT'
      };
      expect(detectarMarca(cotPlastilit, {})).toBe('PLASTILIT');
    });

    it('não deve confundir medidas ou unidades métricas no final do texto como marca (- 1M, - 50KG)', () => {
      const cotMedida = {
        descricaoFornecedor: 'CORRENTE ELO CURTO 6MM - 1M'
      };
      const itemMedida = {
        descricao: 'CORRENTE ELO CURTO 6MM'
      };
      // Não pode retornar "1M" como marca
      expect(detectarMarca(cotMedida, itemMedida)).toBe('-');
    });

    it('deve preservar codigoFornecedor e descricaoFornecedor intactos na deduplicação e mesclagem', () => {
      const cotacoesBrutas = [
        {
          id: 'cot_1',
          fornecedorId: '5708986979',
          valorUnitario: '68.39',
          codigoFornecedor: '482870',
          descricaoFornecedor: 'DISCO CORTE INOX 115X1,0X22,23MM STD - BOSCH',
          marca: 'BOSCH'
        }
      ];

      const dedup = deduplicarCotacoes(cotacoesBrutas);
      expect(dedup).toHaveLength(1);
      expect(dedup[0].codigoFornecedor).toBe('482870');
      expect(dedup[0].descricaoFornecedor).toBe('DISCO CORTE INOX 115X1,0X22,23MM STD - BOSCH');
      expect(dedup[0].marca).toBe('BOSCH');
    });

    it('não deve herdar marca do almoxarifado quando descricaoFornecedor estiver preenchida sem marca', () => {
      const cotSemMarca = {
        descricaoFornecedor: 'DISCO CORTE INOX 115X1,0X22,23MM STD'
      };
      const itemAlmoxNorton = {
        codigo: 'PRD11378',
        descricao: 'DISCO DE CORTE INOX 4" 115X1,0X22,23MM STD NORTON',
        marca: 'NORTON'
      };
      expect(detectarMarca(cotSemMarca, itemAlmoxNorton)).toBe('-');

      // Sem descricaoFornecedor (cotação manual/legada), preserva fallback
      expect(detectarMarca({ marca: '' }, itemAlmoxNorton)).toBe('NORTON');
    });
  });

  describe('3.6. Blindagem de Extração, Embalagens e Seleção Pós-Importação', () => {
    it('deve preservar quantidadePacote = 10 quando qtdCotada === quantidadePacote (10x10 = 100) e em cotações parciais reais', () => {
      // Caso 1: Barra Roscada 1/2" (100 UN) em 10 CXB c/ 10 (qtdCotada === quantidadePacote === 10)
      const cap10x10 = resolverCapacidadePacoteExtracao({
        itemReq: { codigo: 'PRD10934', descricao: 'BARRA ROSCADA UNC ZB 1/2" 1M - WORKER', quantidade: 100, unidade: 'UND' },
        itemEncontrado: {
          tipoUnidade: 'CXB',
          quantidadeCotada: 10,
          quantidadePacote: 10,
          descricaoFornecedor: 'BARRA ROSCADA UNC POL 1/2" 1M - CISER (EMB 20 UN REF)'
        }
      });
      expect(cap10x10).toBe(10);

      // Caso 2: Cotação parcial em embalagem (2 CXB c/ 12 = 24 de 100 UN) não pode ser sobrescrita por Math.ceil(100/2)=50
      const capParcialEmb = resolverCapacidadePacoteExtracao({
        itemReq: { codigo: 'PRD07695', descricao: 'MASSA DE CALAFETAR CINZA', quantidade: 100, unidade: 'UN' },
        itemEncontrado: { tipoUnidade: 'CXB', quantidadeCotada: 2, quantidadePacote: 12 }
      });
      expect(capParcialEmb).toBe(12);

      // Caso 3: Cotação parcial DFIX (79 PEC c/ 1 de 500 UN) não pode virar Math.ceil(500/79)=7
      const capParcialPec1 = resolverCapacidadePacoteExtracao({
        itemReq: { codigo: 'PRD03166', descricao: 'JOELHO SOLDAVEL 20MM', quantidade: 500, unidade: 'UN' },
        itemEncontrado: { tipoUnidade: 'PEC', quantidadeCotada: 79, quantidadePacote: 1 }
      });
      expect(capParcialPec1).toBe(1);
    });

    it('deve selecionar o vencedor pós-importação pelo menor preço equivalente, nunca pelo valorUnitario bruto da caixa', () => {
      const itemDisco = {
        codigo: 'PRD11378',
        quantidade: 800,
        unidade: 'UND',
        cotacoes: [
          {
            id: 'cot_dfix',
            fornecedorId: 'DFIX',
            valorUnitario: 2.96,
            tipoUnidade: 'Unidade',
            quantidadePacote: 1,
            quantidadeCotada: 800,
            valorTotal: 2368.00
          },
          {
            id: 'cot_tchfix',
            fornecedorId: 'TCHFIX',
            valorUnitario: 1.476,
            tipoUnidade: 'UN',
            quantidadePacote: 1,
            quantidadeCotada: 800,
            valorTotal: 1180.80
          },
          {
            id: 'cot_negrao',
            fornecedorId: 'NEGRAO',
            valorUnitario: 68.385,
            tipoUnidade: 'CXC',
            quantidadePacote: 50,
            quantidadeCotada: 16,
            valorTotal: 1094.16
          }
        ]
      };

      const vencedor = selecionarMenorCotacaoItem(itemDisco);
      expect(vencedor).toBeDefined();
      expect(vencedor.id).toBe('cot_negrao');
    });

    it('deve incluir siglas comerciais (CXC, CXB, PEC, SCA) e preservar siglas dinâmicas no seletor de embalagens', () => {
      const opcoesPadrao = obterOpcoesEmbalagem('CXC');
      expect(opcoesPadrao).toContain('CXC');
      expect(opcoesPadrao).toContain('CXB');
      expect(opcoesPadrao).toContain('PEC');
      expect(opcoesPadrao).toContain('SCA');

      const opcoesDinamica = obterOpcoesEmbalagem('PCTE100');
      expect(opcoesDinamica[0]).toBe('PCTE100');
      expect(opcoesDinamica).toContain('Unidade');
    });
  });

  describe('3.7. Impostos Destacados (IPI / ST) e Frete por Fornecedor', () => {
    it('deve somar valorIpi e valorSt no subtotal e nos detalhes da cotação sem inflar o preço unitário do produto', () => {
      const cotBroca = {
        id: 'cot_broca',
        fornecedorId: '687190656',
        tipoUnidade: 'CXB',
        quantidadePacote: 10,
        quantidadeCotada: 2,
        valorUnitario: 103.11,
        valorIpi: 10.72,
        valorSt: 0
      };
      const detalhesBroca = obterDetalhesCotacaoItem(cotBroca, 20, 'PC');
      expect(detalhesBroca.subtotalProdutos).toBeCloseTo(206.22, 2);
      expect(detalhesBroca.valorIpi).toBeCloseTo(10.72, 2);
      expect(detalhesBroca.valorImposto).toBeCloseTo(10.72, 2);
      expect(detalhesBroca.subtotal).toBeCloseTo(216.94, 2);
      expect(detalhesBroca.precoUnitarioEquivalente).toBeCloseTo(10.311, 3);

      const cotBucha = {
        id: 'cot_bucha',
        fornecedorId: '687190656',
        tipoUnidade: 'PEC',
        quantidadePacote: 50,
        quantidadeCotada: 4,
        valorUnitario: 10.08,
        valorIpi: 3.93,
        valorSt: 5.10
      };
      expect(calcularSubtotalOpcao(cotBucha, 200)).toBeCloseTo(49.35, 2);
    });

    it('deve somar o frete do fornecedor uma única vez em totalGeral e apenas se vencer >= 1 item em totalSelecionado', () => {
      const itens = [
        {
          codigo: 'PRD001',
          quantidade: 10,
          cotacoes: [
            { id: 'c1_neg', fornecedorId: 'NEGRAO', fornecedorNome: 'NEGRÃO', valorUnitario: 10, valorIpi: 2 },
            { id: 'c1_dfix', fornecedorId: 'DFIX', fornecedorNome: 'DFIX', valorUnitario: 15 }
          ]
        },
        {
          codigo: 'PRD002',
          quantidade: 5,
          cotacoes: [
            { id: 'c2_neg', fornecedorId: 'NEGRAO', fornecedorNome: 'NEGRÃO', valorUnitario: 20 },
            { id: 'c2_dfix', fornecedorId: 'DFIX', fornecedorNome: 'DFIX', valorUnitario: 12 }
          ]
        }
      ];

      // NEGRAO venceu PRD001, DFIX perdeu PRD001; ambos cotaram PRD002 e DFIX venceu PRD002
      const resumoAmbosVencem = calcularResumoFornecedoresCotacao(
        itens,
        { PRD001: 'c1_neg', PRD002: 'c2_dfix' },
        (cot) => cot.fornecedorNome,
        { NEGRAO: 50, DFIX: 30 }
      );
      const resNeg = resumoAmbosVencem.find(f => f.fornId === 'NEGRAO');
      const resDfix = resumoAmbosVencem.find(f => f.fornId === 'DFIX');

      expect(resNeg.totalGeral).toBeCloseTo((100 + 2) + 100 + 50, 2);
      expect(resNeg.totalSelecionado).toBeCloseTo((100 + 2) + 50, 2);
      expect(resNeg.frete).toBe(50);

      expect(resDfix.totalGeral).toBeCloseTo(150 + 60 + 30, 2);
      expect(resDfix.totalSelecionado).toBeCloseTo(60 + 30, 2);

      // Cenário onde DFIX não vence nenhum item: frete entra no totalGeral, NÃO entra no totalSelecionado
      const resumoDfixSemVitoria = calcularResumoFornecedoresCotacao(
        itens,
        { PRD001: 'c1_neg', PRD002: 'c2_neg' },
        (cot) => cot.fornecedorNome,
        { NEGRAO: 50, DFIX: 30 }
      );
      const resDfixZero = resumoDfixSemVitoria.find(f => f.fornId === 'DFIX');
      expect(resDfixZero.totalGeral).toBeCloseTo(240, 2);
      expect(resDfixZero.totalSelecionado).toBe(0);
    });

    it('deve aplicar descontoGeral uma única vez somente sobre produtos (sem descontar IPI/ST) e fechar breakdown financeiro', () => {
      const req = {
        id: 'req_breakdown',
        tipoOrigem: 'COTACAO_COMPRAS',
        vencedores: {
          PRD_A: 'c_a_forn1',
          PRD_B: 'c_b_forn2'
        },
        fretes_por_fornecedor: {
          FORN1: 80.5,
          FORN2: 45.0,
          FORN_DESM: 120.0
        },
        tipos_frete_por_fornecedor: {
          FORN1: 'FOB',
          FORN2: 'CIF'
        },
        fornecedores_desmarcados: ['FORN_DESM'],
        itens: [
          {
            codigo: 'PRD_A',
            quantidade: 10,
            unidade: 'UN',
            cotacoes: [
              {
                id: 'c_a_forn1',
                fornecedorId: 'FORN1',
                fornecedorNome: 'Fornecedor Alfa',
                valorUnitario: 100, // 10 * 100 = 1000 bruto -> c/ 10% descGeral = 900 prod
                descontoGeral: 10,
                valorIpi: 45.25,
                valorSt: 14.75
              },
              {
                id: 'c_a_desm',
                fornecedorId: 'FORN_DESM',
                fornecedorNome: 'Fornecedor Inativo',
                valorUnitario: 50
              }
            ]
          },
          {
            codigo: 'PRD_B',
            quantidade: 4,
            unidade: 'PC',
            cotacoes: [
              {
                id: 'c_b_forn1',
                fornecedorId: 'FORN1',
                fornecedorNome: 'Fornecedor Alfa',
                valorUnitario: 200, // 4 * 200 = 800 -> c/ 10% = 720 prod (nao vencedor)
                descontoGeral: 10,
                valorIpi: 10
              },
              {
                id: 'c_b_forn2',
                fornecedorId: 'FORN2',
                fornecedorNome: 'Fornecedor Beta',
                valorUnitario: 125, // 4 * 125 = 500 prod
                valorIpi: 25
              }
            ]
          }
        ]
      };

      // Produtos: 900 + 500 = 1400 | IPI: 45.25 + 25 = 70.25 | ST: 14.75 | Impostos: 85 | Frete: 80.50 + 45.00 = 125.50
      const breakdown = calcularBreakdownCotacaoRequisicao(req);
      expect(breakdown.totalProdutos).toBeCloseTo(1400.0, 2);
      expect(breakdown.totalIpi).toBeCloseTo(70.25, 2);
      expect(breakdown.totalSt).toBeCloseTo(14.75, 2);
      expect(breakdown.totalImpostos).toBeCloseTo(85.0, 2);
      expect(breakdown.totalFrete).toBeCloseTo(125.5, 2);
      expect(breakdown.totalGeral).toBeCloseTo(1610.5, 2);

      // Valida explicitamente campos de imposto e frete retornados por fornecedor
      const itensAtivos = req.itens.map(it => ({
        ...it,
        cotacoes: it.cotacoes.filter(c => c.fornecedorId !== 'FORN_DESM')
      }));
      const resumo = calcularResumoFornecedoresCotacao(
        itensAtivos,
        req.vencedores,
        (c) => c.fornecedorNome,
        req.fretes_por_fornecedor,
        req.tipos_frete_por_fornecedor
      );
      const forn1 = resumo.find(f => f.fornId === 'FORN1');
      const forn2 = resumo.find(f => f.fornId === 'FORN2');

      expect(forn1.frete).toBeCloseTo(80.5, 2);
      expect(forn1.tipoFrete).toBe('FOB');
      expect(forn1.totalProdutos).toBeCloseTo(900.0, 2);
      expect(forn1.totalIpi).toBeCloseTo(45.25, 2);
      expect(forn1.totalSt).toBeCloseTo(14.75, 2);
      expect(forn1.totalImpostos).toBeCloseTo(60.0, 2);
      expect(forn1.totalSelecionado).toBeCloseTo(900 + 60 + 80.5, 2);
      expect(forn1.totalProdutosGeral).toBeCloseTo(900 + 720, 2);
      expect(forn1.totalImpostosGeral).toBeCloseTo(60 + 10, 2);
      expect(forn1.totalGeral).toBeCloseTo(1620 + 70 + 80.5, 2);

      expect(forn2.frete).toBeCloseTo(45.0, 2);
      expect(forn2.tipoFrete).toBe('CIF');
      expect(forn2.totalSelecionado).toBeCloseTo(500 + 25 + 45.0, 2);
      expect(Number((forn1.totalSelecionado + forn2.totalSelecionado).toFixed(2))).toBeCloseTo(breakdown.totalGeral, 2);
    });
  });

  describe('3.8. Portal Externo do Fornecedor e Persistência (cotacaoPortalHelper / cotacaoRoutes)', () => {
    it('deve aplicar descontoGeral apenas nos produtos, somar IPI/ST integralmente e gerar ID único por item', () => {
      const itemA = { codigo: 'PRD_1', quantidade: 10, unidade: 'UN' };
      const itemB = { codigo: 'PRD_2', quantidade: 2, unidade: 'PC' };

      const cotA = montarCotacaoPortalItem({
        item: itemA,
        fornId: 'FORN_EXT',
        descontoGeral: 10,
        condicaoPagamento: '28 DDL',
        index: 0,
        timestamp: 1796140000000,
        precoFornecedor: {
          valorUnitario: 100,
          desconto: 0,
          valorIpi: 45,
          valorSt: 15,
          tipoUnidade: 'UN',
          marca: 'BOSCH',
          codigoFornecedor: '4119-120-0602',
          descricaoFornecedor: 'DISCO CORTE ESPECIAL BOSCH',
          previsaoDias: '5'
        }
      });

      const cotB = montarCotacaoPortalItem({
        item: itemB,
        fornId: 'FORN_EXT',
        descontoGeral: 10,
        condicaoPagamento: '28 DDL',
        index: 1,
        timestamp: 1796140000000,
        precoFornecedor: {
          valorUnitario: 200,
          tipoUnidade: 'PC',
          marca: 'MAKITA',
          previsaoDias: '5'
        }
      });

      // IDs distintos no mesmo milissegundo
      expect(cotA.id).toBe('1796140000000_0');
      expect(cotB.id).toBe('1796140000000_1');
      expect(cotA.id).not.toBe(cotB.id);

      // Produtos: 10 * 100 * 0.90 = 900.00 | Impostos: 45 + 15 = 60.00 | Total: 960.00
      expect(cotA.valorIpi).toBe(45);
      expect(cotA.valorSt).toBe(15);
      expect(cotA.valorImposto).toBe(60);
      expect(cotA.valorTotal).toBe('960.00');
      expect(cotA.codigoFornecedor).toBe('4119-120-0602');
      expect(cotA.descricaoFornecedor).toBe('DISCO CORTE ESPECIAL BOSCH');
      expect(cotA.condicaoPagamento).toBe('28 DDL');

      // Bate exatamente com calcularSubtotalOpcao do front-end
      expect(calcularSubtotalOpcao(cotA, itemA.quantidade)).toBeCloseTo(960.0, 2);
      expect(calcularSubtotalOpcao(cotB, itemB.quantidade)).toBeCloseTo(360.0, 2);
    });

    it('deve detectar entrega parcial considerando capacidade da embalagem (ex: CXC c/ 50 e PEC c/ 50) e persistir frete/tipoFrete', () => {
      const requisicao = {
        id: '1796140000123',
        itens: [
          { codigo: 'PRD11378', quantidade: 800, unidade: 'UN', cotacoes: [] }, // Integral em embalagem: 16 CXC c/ 50 = 800
          { codigo: 'PRD07695', quantidade: 100, unidade: 'UN', cotacoes: [] }  // Parcial em embalagem: 2 CXB c/ 12 = 24 (< 100)
        ]
      };

      aplicarCotacaoExternaNaRequisicao({
        requisicao,
        fornId: '5708986979',
        descontoGeral: 5,
        valorFrete: 120.5,
        tipoFrete: 'fob',
        condicaoPagamento: '30/60 DDL',
        timestamp: 1796140000999,
        cotacoes: {
          PRD11378: {
            valorUnitario: 68.39,
            tipoUnidade: 'CXC',
            quantidadePacote: 50,
            temQtdMenor: false,
            quantidadeCotada: '',
            quantidadeEmbalagens: 16,
            valorIpi: 20,
            valorSt: 0,
            marca: 'BOSCH',
            codigoFornecedor: '482870',
            descricaoFornecedor: 'DISCO CORTE INOX BOSCH',
            previsaoDias: '3'
          },
          PRD07695: {
            valorUnitario: 133.52,
            tipoUnidade: 'CXB',
            quantidadePacote: 12,
            temQtdMenor: true,
            quantidadeCotada: 2,
            quantidadeEmbalagens: 2,
            valorIpi: 0,
            valorSt: 0,
            marca: 'WORKER',
            previsaoDias: '3'
          }
        }
      });

      const cotIntegral = requisicao.itens[0].cotacoes[0];
      const cotParcial = requisicao.itens[1].cotacoes[0];

      // 16 CXC * 50 = 800 UN -> não é parcial
      expect(cotIntegral.quantidadeEmbalagens).toBe(16);
      expect(cotIntegral.quantidadeCotada).toBe('');
      expect(obterDetalhesCotacaoItem(cotIntegral, 800, 'UN').isParcial).toBe(false);

      // 2 CXB * 12 = 24 UN < 100 UN -> é parcial (quantidadeCotada = 2)
      expect(cotParcial.quantidadeCotada).toBe(2);
      const detParcial = obterDetalhesCotacaoItem(cotParcial, 100, 'UN');
      expect(detParcial.isParcial).toBe(true);
      expect(detParcial.qtdAtendida).toBe(24);

      // Frete e modalidade persistidos na raiz da requisição
      expect(requisicao.fretes_por_fornecedor['5708986979']).toBe(120.5);
      expect(requisicao.tipos_frete_por_fornecedor['5708986979']).toBe('FOB');

      // Fechamento via breakdown central da requisição
      requisicao.vencedores = {
        PRD11378: cotIntegral.id,
        PRD07695: cotParcial.id
      };
      const breakdown = calcularBreakdownCotacaoRequisicao(requisicao);
      const prodEsperado = (16 * 68.39 * 0.95) + (2 * 133.52 * 0.95);
      expect(breakdown.totalProdutos).toBeCloseTo(prodEsperado, 2);
      expect(breakdown.totalIpi).toBeCloseTo(20, 2);
      expect(breakdown.totalFrete).toBeCloseTo(120.5, 2);
      expect(breakdown.totalGeral).toBeCloseTo(prodEsperado + 20 + 120.5, 2);
    });
  });

  describe('3.8. Ocultação de Itens no Orçamento (oculto: true)', () => {
    it('deve ignorar itens ocultos nos cálculos de breakdown, resumo de fornecedores e frete associado', () => {
      const requisicao = {
        id: '1796150000001',
        fretes_por_fornecedor: {
          FORN_A: 50,
          FORN_B: 80
        },
        vencedores_pre_aprovados: {
          PRD001: 'cot_a1',
          PRD002: 'cot_b2'
        },
        itens: [
          {
            codigo: 'PRD001',
            descricao: 'PARAFUSO SEXTAVADO',
            quantidade: 10,
            unidade: 'UN',
            cotacoes: [
              { id: 'cot_a1', fornecedorId: 'FORN_A', valorUnitario: 12, valorIpi: 5, valorSt: 0 }
            ]
          },
          {
            codigo: 'PRD002',
            descricao: 'PECA OCULTA NAO COTAR AGORA',
            quantidade: 5,
            unidade: 'UN',
            oculto: true,
            oculto_orcamento: true,
            cotacoes: [
              { id: 'cot_b2', fornecedorId: 'FORN_B', valorUnitario: 100, valorIpi: 10, valorSt: 0 }
            ]
          }
        ]
      };

      expect(isItemOcultoOrcamento(requisicao.itens[0])).toBe(false);
      expect(isItemOcultoOrcamento(requisicao.itens[1])).toBe(true);
      expect(filtrarItensAtivosOrcamento(requisicao.itens)).toHaveLength(1);

      // Breakdown deve somar apenas PRD001 (10*12 + 5 IPI = 125) + frete de FORN_A (50) = 175
      // Frete e produto de FORN_B (exclusivo do item oculto) não devem entrar
      const breakdown = calcularBreakdownCotacaoRequisicao(requisicao);
      expect(breakdown.qtdItensContabilizados).toBe(1);
      expect(breakdown.totalProdutos).toBeCloseTo(120, 2);
      expect(breakdown.totalIpi).toBeCloseTo(5, 2);
      expect(breakdown.totalFrete).toBeCloseTo(50, 2);
      expect(breakdown.totalGeral).toBeCloseTo(175, 2);

      // Resumo de fornecedores na Diretoria deve excluir completamente FORN_B
      const resumo = calcularResumoFornecedoresCotacao(
        requisicao.itens,
        requisicao.vencedores_pre_aprovados,
        null,
        requisicao.fretes_por_fornecedor
      );
      expect(resumo).toHaveLength(1);
      expect(resumo[0].fornId).toBe('FORN_A');
      expect(resumo[0].totalSelecionado).toBeCloseTo(175, 2);

      // Cálculo espelho do backend deve bater exatamente com o frontend
      expect(calcularValorTotalOrcamentoAtivo(requisicao)).toBeCloseTo(175, 2);
    });

    it('deve preservar cotações anteriores de item oculto quando o portal externo enviar resposta', () => {
      const requisicao = {
        id: '1796150000002',
        itens: [
          { codigo: 'PRD010', quantidade: 2, unidade: 'UN', cotacoes: [] },
          {
            codigo: 'PRD020',
            quantidade: 4,
            unidade: 'UN',
            oculto: true,
            cotacoes: [
              { id: 'antiga_1', fornecedorId: 'FORN_1', valorUnitario: 99.9 }
            ]
          }
        ]
      };

      aplicarCotacaoExternaNaRequisicao({
        requisicao,
        fornId: 'FORN_1',
        cotacoes: {
          PRD010: { valorUnitario: 25, tipoUnidade: 'Unidade', previsaoDias: 2 },
          PRD020: { valorUnitario: 10, tipoUnidade: 'Unidade', previsaoDias: 2 }
        }
      });

      expect(requisicao.itens[0].cotacoes).toHaveLength(1);
      expect(Number(requisicao.itens[0].cotacoes[0].valorUnitario)).toBe(25);
      // Item oculto não é sobrescrito pelo portal e mantém cotação anterior intacta para eventual reexibição
      expect(requisicao.itens[1].oculto).toBe(true);
      expect(Number(requisicao.itens[1].cotacoes[0].valorUnitario)).toBe(99.9);
    });

    it('deve desmembrar peças pendentes para requisição filha em em_orcamento preservando cotações parciais, zerando frete e gerando sequência -P2/-P3 sem duplicidade', () => {
      const dadosMae = {
        id: '1796200645291',
        status: 'pendente',
        status_compras: 'em_orcamento',
        tipo: 'reposicao',
        origem: 'almoxarifado',
        solicitante: 'João Silva',
        departamento: 'OFICINA',
        numeroOS: 'OS-10-0926',
        urgencia: 'URGENTE',
        observacao_solicitante: 'Peças urgentes para manutenção',
        fretes_por_fornecedor: { FORN_A: 45, FORN_B: 90 },
        tipos_frete_por_fornecedor: { FORN_A: 'CIF', FORN_B: 'FOB' },
        fornecedores_desmarcados: ['FORN_Z'],
        vencedores_pre_aprovados: { PRD001: 'cot_1', PRD002: 'cot_2' },
        textosCotacoes: { '1796200645291_FORN_B': 'Proposta PDF parcial...' },
        itens: [
          {
            codigo: 'PRD001',
            descricao: 'FILTRO OLEO',
            quantidade: 2,
            unidade: 'UN',
            cotacoes: [{ id: 'cot_1', fornecedorId: 'FORN_A', valorUnitario: 50 }]
          },
          {
            codigo: 'PRD002',
            descricao: 'CORREIA DENTADA',
            quantidade: 4,
            unidade: 'UN',
            oculto: true,
            oculto_orcamento: true,
            ocultado_em: '2026-12-04T12:00:00.000Z',
            ocultado_por: 'Comprador',
            cotacoes: [{ id: 'cot_2', fornecedorId: 'FORN_B', valorUnitario: 80, marca: 'GATES', previsaoDias: 5 }]
          },
          {
            codigo: 'PRD003',
            descricao: 'ROLAMENTO SKF',
            quantidade: 6,
            unidade: 'UN',
            oculto: true,
            cotacoes: []
          }
        ]
      };

      const res1 = prepararDesmembramentoRequisicao({
        idMae: dadosMae.id,
        dadosMae,
        compradorNome: 'Maria Compras',
        agora: '2026-12-04T13:00:00.000Z',
        sequenciaFamilia: 2,
        novoIdFilha: '1796200999001'
      });

      expect(res1.possuiDesmembramento).toBe(true);
      expect(res1.dadosMaeAtualizado.itens).toHaveLength(1);
      expect(res1.dadosMaeAtualizado.itens[0].codigo).toBe('PRD001');
      expect(res1.dadosMaeAtualizado.vencedores_pre_aprovados).toEqual({ PRD001: 'cot_1' });
      expect(res1.dadosMaeAtualizado.desmembrada_para_ids).toHaveLength(1);
      expect(res1.dadosMaeAtualizado.desmembrada_para_ids[0].codigo_desmembramento).toBe('#645291-P2');

      const filhaP2 = res1.requisicaoFilha;
      expect(filhaP2.id).toBe('1796200999001');
      expect(filhaP2.status_compras).toBe('em_orcamento');
      expect(filhaP2.codigo_desmembramento).toBe('#645291-P2');
      expect(filhaP2.requisicao_origem_id).toBe('1796200645291');
      expect(filhaP2.requisicao_raiz_id).toBe('1796200645291');
      expect(filhaP2.solicitante).toBe('João Silva');
      expect(filhaP2.departamento).toBe('OFICINA');
      expect(filhaP2.numeroOS).toBe('OS-10-0926');
      expect(filhaP2.observacao_solicitante).toBe('Peças urgentes para manutenção');
      expect(filhaP2.fornecedores_desmarcados).toEqual(['FORN_Z']);
      expect(filhaP2.fretes_por_fornecedor).toEqual({});
      expect(filhaP2.tipos_frete_por_fornecedor).toEqual({});
      expect(filhaP2.vencedores_pre_aprovados).toEqual({});
      expect(filhaP2.valor_total_orcado).toBe(0);
      expect(filhaP2.pedidos_omie).toEqual([]);
      expect(filhaP2.textosCotacoes['1796200999001_FORN_B']).toBe('Proposta PDF parcial...');
      expect(filhaP2.itens).toHaveLength(2);
      expect(filhaP2.itens[0].oculto).toBeUndefined();
      expect(filhaP2.itens[0].oculto_orcamento).toBeUndefined();
      expect(filhaP2.itens[0].cotacoes[0].valorUnitario).toBe(80);
      expect(filhaP2.itens[0].cotacoes[0].marca).toBe('GATES');

      // Reenvio na mãe não deve gerar duplicidade (não há mais itens ocultos na mãe)
      const reenvioMae = prepararDesmembramentoRequisicao({
        idMae: dadosMae.id,
        dadosMae: res1.dadosMaeAtualizado
      });
      expect(reenvioMae.possuiDesmembramento).toBe(false);
      expect(reenvioMae.requisicaoFilha).toBeNull();

      // Segundo desmembramento feito a partir da filha P2 deve herdar raiz e gerar -P3
      filhaP2.itens[1].oculto = true;
      const res2 = prepararDesmembramentoRequisicao({
        idMae: filhaP2.id,
        dadosMae: filhaP2,
        sequenciaFamilia: 3,
        novoIdFilha: '1796201111002'
      });
      expect(res2.possuiDesmembramento).toBe(true);
      expect(res2.requisicaoFilha.codigo_desmembramento).toBe('#645291-P3');
      expect(res2.requisicaoFilha.requisicao_origem_id).toBe('1796200999001');
      expect(res2.requisicaoFilha.requisicao_raiz_id).toBe('1796200645291');
    });
  });

  describe('3.11. Descontos por Item e Globais (% e R$) e Paridade End-to-End', () => {
    it('deve aplicar desconto em % ou R$ isolado em 1 item sem afetar outros itens nem IPI/ST', () => {
      const cotDescPct = {
        valorUnitario: 100,
        tipoDesconto: 'percentual',
        desconto: 15,
        valorIpi: 10,
        valorSt: 5
      };
      const detPct = obterDetalhesCotacaoItem(cotDescPct, 2);
      // Bruto = 200; Desc Item 15% = 30 -> Prod Liq = 170; + 15 Imp = 185
      expect(detPct.valorProdutosBruto).toBe(200);
      expect(detPct.valorDescontoItem).toBe(30);
      expect(detPct.subtotalProdutos).toBe(170);
      expect(detPct.subtotal).toBe(185);
      expect(detPct.precoUnitarioEquivalente).toBe(85);

      const cotDescValor = {
        valorUnitario: 100,
        tipoDesconto: 'valor',
        desconto: 15, // deve ser ignorado porque tipoDesconto === 'valor'
        valorDesconto: 25,
        valorIpi: 10,
        valorSt: 0
      };
      const detVal = obterDetalhesCotacaoItem(cotDescValor, 2);
      // Bruto = 200; Desc R$ 25 -> Prod Liq = 175; + 10 IPI = 185
      expect(detVal.valorProdutosBruto).toBe(200);
      expect(detVal.valorDescontoItem).toBe(25);
      expect(detVal.subtotalProdutos).toBe(175);
      expect(detVal.subtotal).toBe(185);
      expect(detVal.precoUnitarioEquivalente).toBe(87.5);
    });

    it('deve abater Desconto Global em R$ fixo uma unica vez por fornecedor (sem incidir em IPI/ST/Frete e respeitando teto)', () => {
      const req = {
        tipoOrigem: 'COTACAO_COMPRAS',
        vencedores_pre_aprovados: {
          P1: 'c1',
          P2: 'c2'
        },
        fretes_por_fornecedor: { F1: 35 },
        descontos_por_fornecedor: {
          F1: { tipo: 'valor', valor: 40 }
        },
        itens: [
          {
            codigo: 'P1',
            quantidade: 2,
            unidade: 'UN',
            cotacoes: [{
              id: 'c1',
              fornecedorId: 'F1',
              valorUnitario: 100,
              tipoDesconto: 'percentual',
              desconto: 10, // 200 -> 180 (-20)
              valorIpi: 18
            }]
          },
          {
            codigo: 'P2',
            quantidade: 1,
            unidade: 'UN',
            cotacoes: [{
              id: 'c2',
              fornecedorId: 'F1',
              valorUnitario: 120,
              tipoDesconto: 'valor',
              valorDesconto: 20, // 120 -> 100 (-20)
              valorSt: 12
            }]
          }
        ]
      };

      const bd = calcularBreakdownCotacaoRequisicao(req);
      // Bruto = 320; Desc Itens = 40 -> Apos Desc Item = 280; Desc Geral Fixo = 40 -> Prod Liq = 240; Imp = 30; Frete = 35 -> Total = 305
      expect(bd.totalProdutosBruto).toBe(320);
      expect(bd.totalDescontoItem).toBe(40);
      expect(bd.totalDescontoGeral).toBe(40);
      expect(bd.totalDescontos).toBe(80);
      expect(bd.totalProdutos).toBe(240);
      expect(bd.totalImpostos).toBe(30);
      expect(bd.totalFrete).toBe(35);
      expect(bd.totalGeral).toBe(305);

      const resumo = calcularResumoFornecedoresCotacao(
        req.itens,
        req.vencedores_pre_aprovados,
        () => 'Fornecedor F1',
        req.fretes_por_fornecedor,
        {},
        req.descontos_por_fornecedor
      );
      expect(resumo).toHaveLength(1);
      expect(resumo[0].totalProdutosBruto).toBe(320);
      expect(resumo[0].totalDescontoItem).toBe(40);
      expect(resumo[0].totalDescontoGeral).toBe(40);
      expect(resumo[0].totalDescontos).toBe(80);
      expect(resumo[0].totalProdutos).toBe(240);
      expect(resumo[0].totalSelecionado).toBe(305);
      expect(resumo[0].totalGeral).toBe(305);

      // Paridade exata com helper do backend
      expect(calcularValorTotalOrcamentoAtivo(req)).toBe(305);

      // Teto: se desconto global em R$ for maior que produtos apos desconto de item, limita em 100% dos produtos (sem negativar impostos/frete)
      const reqTeto = {
        ...req,
        descontos_por_fornecedor: { F1: { tipo: 'valor', valor: 999 } }
      };
      const bdTeto = calcularBreakdownCotacaoRequisicao(reqTeto);
      expect(bdTeto.totalDescontoGeral).toBe(280);
      expect(bdTeto.totalProdutos).toBe(0);
      expect(bdTeto.totalGeral).toBe(65); // apenas 30 imp + 35 frete
    });

    it('deve manter paridade entre Portal Externo, Front-end e /gerar-pedidos Omie com rateio em R$ sem perda de centavos', () => {
      const req = {
        id: '1799999000001',
        tipoOrigem: 'COTACAO_COMPRAS',
        vencedores_pre_aprovados: {},
        itens: [
          { codigo: 'A1', descricao: 'Peca 1', quantidade: 3, unidade: 'UN', cotacoes: [] },
          { codigo: 'A2', descricao: 'Peca 2', quantidade: 2, unidade: 'UN', cotacoes: [] },
          { codigo: 'A3', descricao: 'Peca 3', quantidade: 1, unidade: 'UN', cotacoes: [] }
        ]
      };

      // Portal envia item A1 com 10% desc, A2 sem desc, A3 com R$ 10 desc + Global R$ 50,00 + Frete R$ 20
      aplicarCotacaoExternaNaRequisicao({
        requisicao: req,
        fornId: 'FORN_99',
        cotacoes: {
          A1: { valorUnitario: 100, previsaoDias: 3, marca: 'BOSCH', tipoDesconto: 'percentual', desconto: 10, valorIpi: 15 },
          A2: { valorUnitario: 55.55, previsaoDias: 3, marca: 'SKF' },
          A3: { valorUnitario: 110, previsaoDias: 3, marca: 'WEG', tipoDesconto: 'valor', valorDesconto: 10 }
        },
        tipoDescontoGeral: 'valor',
        valorDescontoGeral: 50,
        valorFrete: 20,
        tipoFrete: 'CIF'
      });

      expect(req.descontos_por_fornecedor['FORN_99']).toEqual({ tipo: 'valor', valor: 50 });
      req.itens.forEach((it) => {
        req.vencedores_pre_aprovados[it.codigo] = it.cotacoes[0].id;
      });

      const bdFront = calcularBreakdownCotacaoRequisicao(req);
      const totalBack = calcularValorTotalOrcamentoAtivo(req);
      expect(totalBack).toBe(bdFront.totalGeral);

      // Simula /gerar-pedidos para o fornecedor FORN_99
      const itensBase = req.itens.map((it) => {
        const cot = it.cotacoes[0];
        return {
          itemReq: it,
          cotacaoVencedora: cot,
          tipo: 'Unidade',
          isEmbalagem: false,
          pacotesNecessarios: 1,
          capacidadeEfetiva: 1,
          codigo_item: it.codigo,
          codigo_produto: 100,
          nCodProd: 100,
          codigo: it.codigo,
          descricao: it.descricao,
          unidade: 'UN',
          ncm: '0000.00.00',
          codigo_fornecedor: '',
          descricao_fornecedor: '',
          quantidade: Number(it.quantidade),
          valorUnitarioBase: Number(cot.valorUnitario),
          valor_ipi: Number(cot.valorIpi) || 0,
          valor_st: Number(cot.valorSt) || 0,
          valor_imposto: Number(cot.valorImposto) || 0
        };
      });

      const resultadoPedido = prepararItensPedidoComDescontosFornecedor(
        itensBase,
        req.descontos_por_fornecedor,
        'FORN_99'
      );

      // Soma rateada dos descontos globais fecha exatamente em R$ 50,00
      const somaRateioDescGeral = Number(
        resultadoPedido.itens.reduce((acc, it) => acc + it.valor_desconto_geral, 0).toFixed(2)
      );
      expect(somaRateioDescGeral).toBe(50);
      expect(resultadoPedido.valorDescontoGeral).toBe(50);
      expect(resultadoPedido.valorDescontoItem).toBe(bdFront.totalDescontoItem);
      expect(resultadoPedido.valorDescontos).toBe(bdFront.totalDescontos);
      expect(resultadoPedido.valorProdutos).toBe(bdFront.totalProdutos);

      // nQtde * nValUnit (4 casas) enviado à Omie fecha exatamente com totalProdutos
      const somaOmieProdutos = Number(
        resultadoPedido.itens.reduce((acc, it) => acc + Number((it.quantidade * it.valor_unitario).toFixed(2)), 0).toFixed(2)
      );
      expect(Math.abs(somaOmieProdutos - bdFront.totalProdutos)).toBeLessThanOrEqual(0.01);
      expect(resultadoPedido.itens[0].observacao).toContain('Desc. Item: 10%');
      expect(resultadoPedido.itens[0].observacao).toContain('Desc. Geral (rateio): R$');
    });

    it('nao deve aplicar desconto duplicado quando cotacao global em % está sincronizada no root e no item', () => {
      const req = {
        vencedores_pre_aprovados: { X1: 'cx1' },
        descontos_por_fornecedor: { F1: { tipo: 'percentual', valor: 10 } },
        itens: [
          {
            codigo: 'X1',
            quantidade: 2,
            unidade: 'UN',
            cotacoes: [{
              id: 'cx1',
              fornecedorId: 'F1',
              valorUnitario: 100,
              tipoDesconto: 'percentual',
              desconto: 10,
              descontoGeral: 10
            }]
          }
        ]
      };

      // 200 -> -10% item = 180 -> -10% geral (aplicado 1x) = 162 (nao 145.80)
      const bd = calcularBreakdownCotacaoRequisicao(req);
      expect(bd.totalProdutosBruto).toBe(200);
      expect(bd.totalDescontoItem).toBe(20);
      expect(bd.totalDescontoGeral).toBe(18);
      expect(bd.totalProdutos).toBe(162);
      expect(calcularValorTotalOrcamentoAtivo(req)).toBe(162);
      expect(obterDescontoGlobalFornecedor(req, 'F1')).toEqual({ tipo: 'percentual', valor: 10 });
      expect(formatarDescontoItemTexto(req.itens[0].cotacoes[0])).toBe('-10%');
      expect(normalizarDescontoGlobal({ tipo: 'percentual', valor: 150 })).toEqual({ tipo: 'percentual', valor: 100 });
      expect(extrairDescontosLinhaCotacao({ tipoDesconto: 'valor', desconto: 10, valorDesconto: 25 })).toEqual({
        tipoDesconto: 'valor',
        descPct: 0,
        descValor: 25,
        descGeralPct: 0
      });
    });

    it('deve zerar descontos_por_fornecedor na requisicao filha ao desmembrar pendentes', () => {
      const dadosMae = {
        id: '1796200645999',
        fretes_por_fornecedor: { FORN_A: 45 },
        descontos_por_fornecedor: { FORN_A: { tipo: 'valor', valor: 80 } },
        itens: [
          { codigo: 'AT1', descricao: 'Ativo', quantidade: 1, cotacoes: [{ id: '1', fornecedorId: 'FORN_A', valorUnitario: 100 }] },
          { codigo: 'OC1', descricao: 'Oculto', quantidade: 2, oculto: true, cotacoes: [{ id: '2', fornecedorId: 'FORN_A', valorUnitario: 50 }] }
        ]
      };
      const res = prepararDesmembramentoRequisicao({
        idMae: dadosMae.id,
        dadosMae,
        sequenciaFamilia: 2,
        novoIdFilha: '1796200999888'
      });
      expect(res.possuiDesmembramento).toBe(true);
      expect(res.requisicaoFilha.descontos_por_fornecedor).toEqual({});
      expect(res.dadosMaeAtualizado.descontos_por_fornecedor).toEqual({ FORN_A: { tipo: 'valor', valor: 80 } });
    });
  });
});
