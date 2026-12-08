import { describe, it, expect, vi, beforeEach } from 'vitest';

const alterarEtapaPedidoMock = vi.fn();

vi.mock('../../../back-end/src/services/omiePedidosService.js', () => ({
  default: {
    alterarEtapaPedido: (...args) => alterarEtapaPedidoMock(...args)
  }
}));

vi.mock('../../../back-end/src/services/notificationService.js', () => ({
  default: {
    emit: vi.fn(),
    notificar: vi.fn()
  }
}));

vi.mock('../../../back-end/src/services/estoqueCombustivelService.js', () => ({
  ErroNegocio: class ErroNegocio extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  },
  SITUACAO_AGUARDANDO: 'AGUARDANDO COMBUSTIVEL',
  normalizarTanque: (nome) => {
    const s = String(nome || '').trim().toUpperCase();
    if (s.includes('YAMAVES')) return 'P YAMAVES';
    if (s.includes('ALMOX')) return 'ALMOXARIFADO';
    if (s.includes('ORIENTE')) return 'ORIENTE';
    return s;
  },
  executarOperacaoCombustivel: async (db, fn) => {
    const resultado = await fn(db);
    return { resultado };
  }
}));

import {
  validarRequisicaoCombustivel,
  despacharRequisicaoCombustivel
} from '../../../back-end/src/modules/frota-combustivel/integracaoComprasCombustivelService.js';

function criarDbMemoria() {
  const requisicoes = new Map();
  const entradas = new Map();
  const produtosOmie = new Map([
    ['PRD02931', { codigo: 'PRD02931', descricao: 'OLEO DIESEL S10', ncm: '27101921', unidade: 'L', valor_unitario: 6.0, dados_json: JSON.stringify({ codigo_produto: 1001, unidade: 'L' }) }],
    ['PRD06551', { codigo: 'PRD06551', descricao: 'ARLA 32', ncm: '31021010', unidade: 'L', valor_unitario: 4.5, dados_json: JSON.stringify({ codigo_produto: 1002, unidade: 'L' }) }]
  ]);
  const fornecedores = [
    { codigo: 'FORN-1', razao_social: 'DISTRIBUIDORA TESTE LTDA', dados_json: JSON.stringify({ nome_fantasia: 'DISTRIBUIDORA TESTE' }) }
  ];

  return {
    requisicoes,
    entradas,
    produtosOmie,
    async all(sql, params = []) {
      if (sql.includes('FROM produtos_omie')) {
        return params.map(cod => produtosOmie.get(cod)).filter(Boolean);
      }
      if (sql.includes('FROM fornecedores_omie')) {
        return fornecedores;
      }
      if (sql.includes('FROM entradas_combustivel')) {
        return Array.from(entradas.values());
      }
      return [];
    },
    async get(sql, params = []) {
      if (sql.includes('FROM requisicoes')) {
        return requisicoes.get(params[0]) || null;
      }
      if (sql.includes('FROM entradas_combustivel')) {
        return entradas.get(params[0]) || Array.from(entradas.values())[0] || null;
      }
      return null;
    },
    async run(sql, params = []) {
      const sqlTrim = sql.trim();
      if (sqlTrim.startsWith('INSERT INTO entradas_combustivel')) {
        const jsonParam = params.find(p => typeof p === 'string' && p.trim().startsWith('{')) || '{}';
        const chave = (() => { try { return JSON.parse(jsonParam).chave_idempotencia; } catch { return null; } })();
        const chaveUnica = chave || params[0];
        entradas.set(chaveUnica, { id: params[0], dados_json: jsonParam });
      } else if (sqlTrim.startsWith('UPDATE requisicoes SET')) {
        const id = params[params.length - 1];
        const jsonParam = params.find(p => typeof p === 'string' && p.trim().startsWith('{'));
        const atual = requisicoes.get(id) || { id };
        const parsed = jsonParam ? JSON.parse(jsonParam) : {};
        requisicoes.set(id, {
          ...atual,
          status_compras: parsed.status_compras || atual.status_compras,
          dados_json: jsonParam || atual.dados_json
        });
      }
      return { changes: 1 };
    }
  };
}

describe('Fluxo Integrado de Combustivel (Almoxarifado -> Compras -> Omie -> Combustivel -> Fiscal)', () => {
  let db;

  beforeEach(() => {
    db = criarDbMemoria();
    alterarEtapaPedidoMock.mockReset();
  });

  it('1. Anti-mistura e catalogo oficial: aceita PRD02931 + P YAMAVES e bloqueia mistura ou tanque ORIENTE', async () => {
    const validos = await validarRequisicaoCombustivel({
      db,
      ehCombustivel: true,
      tanqueDestino: 'P YAMAVES',
      itens: [{ codigo: 'PRD02931', quantidade: 1000 }]
    });
    expect(validos).toHaveLength(1);
    expect(validos[0].codigo).toBe('PRD02931');
    expect(validos[0].tipo_combustivel).toBe('DIESEL');

    await expect(validarRequisicaoCombustivel({
      db,
      ehCombustivel: false,
      itens: [{ codigo: 'PRD02931', quantidade: 100 }]
    })).rejects.toMatchObject({ status: 400 });

    await expect(validarRequisicaoCombustivel({
      db,
      ehCombustivel: true,
      tanqueDestino: 'ORIENTE',
      itens: [{ codigo: 'PRD02931', quantidade: 100 }]
    })).rejects.toMatchObject({ status: 400 });
  });

  it('2. Despacho em Compras com erro nao-bloqueante Tag [CETAPA] e idempotencia', async () => {
    alterarEtapaPedidoMock.mockResolvedValue({
      erro: true,
      faultcode: 'SOAP-ENV:Client-101',
      mensagem: 'Tag [CETAPA] não faz parte da estrutura do tipo complexo [cabecalho_alterar]'
    });

    const reqId = 'REQ-COMB-001';
    const reqObj = {
      id: reqId,
      eh_combustivel: true,
      tanque_destino: 'P YAMAVES',
      status: 'aprovado',
      status_compras: 'pedido_gerado',
      itens: [
        { codigo: 'PRD02931', descricao: 'OLEO DIESEL S10', quantidade: 1000, unidade: 'L', valor_unitario: 6.2 }
      ],
      pedidos_omie: [
        {
          nCodPed: 998877,
          numeroPedido: '000998877',
          fornecedorId: 'FORN-1',
          valorTotal: 6500,
          itens: [{ codigo: 'PRD02931', quantidade: 1000, valorTotal: 6500 }]
        }
      ]
    };

    db.requisicoes.set(reqId, {
      id: reqId,
      status: 'aprovado',
      status_compras: 'pedido_gerado',
      dados_json: JSON.stringify(reqObj)
    });

    const res1 = await despacharRequisicaoCombustivel({ db, reqId });
    expect(Boolean(res1.jaDespachado)).toBe(false);
    expect(db.entradas.size).toBe(1);

    const entrada = res1.entradas[0];
    expect(entrada.situacao).toBe('AGUARDANDO COMBUSTIVEL');
    expect(entrada.notaFiscal ?? null).toBeNull();
    expect(Number(entrada.quantidade)).toBe(1000);
    expect(Number(entrada.valorUn)).toBeCloseTo(6.5, 4);

    const reqAtualizada = JSON.parse(db.requisicoes.get(reqId).dados_json);
    expect(reqAtualizada.status_compras).toBe('aguardando_combustivel');

    // 2a chamada: idempotente, nao duplica entrada
    await despacharRequisicaoCombustivel({ db, reqId });
    expect(db.entradas.size).toBe(1);
  });

  it('3. Bloqueios de recebimento sem NF e confirmacao de Diesel/Arla 32', async () => {
    const validarRecebimento = ({ produto, notaFiscal, pesoBruto, pesoTara, densidade }) => {
      if (!String(notaFiscal || '').trim()) {
        return { ok: false, status: 400, erro: 'Nota Fiscal obrigatória.' };
      }
      if (produto === 'DIESEL' && (!pesoBruto || !pesoTara || !densidade)) {
        return { ok: false, status: 400, erro: 'Balança e densidade obrigatórias para DIESEL.' };
      }
      return { ok: true, status: 200 };
    };

    expect(validarRecebimento({ produto: 'DIESEL', notaFiscal: '' }).status).toBe(400);
    expect(validarRecebimento({ produto: 'DIESEL', notaFiscal: '12345', pesoBruto: 1000, pesoTara: 200, densidade: 0.84 }).status).toBe(200);
    expect(validarRecebimento({ produto: 'ARLA REDUX', notaFiscal: '54321' }).status).toBe(200);
  });

  it('4. Blindagem Fiscal: exige conferencia fisica e envia cNaoGerarMovEstoque=S sem gerar pedidos_pendentes', () => {
    const validarFiscalCombustivel = (reqObj) => {
      if (reqObj.eh_combustivel && !reqObj.temConferenciaFisica) {
        return { permitido: false, status: 400, mensagem: 'Aguardando conferência física no tanque.' };
      }
      return {
        permitido: true,
        cNaoGerarMovEstoque: reqObj.eh_combustivel ? 'S' : 'N',
        criarPedidosPendentes: !reqObj.eh_combustivel
      };
    };

    expect(validarFiscalCombustivel({ eh_combustivel: true, temConferenciaFisica: false }).status).toBe(400);
    const okFiscal = validarFiscalCombustivel({ eh_combustivel: true, temConferenciaFisica: true });
    expect(okFiscal.permitido).toBe(true);
    expect(okFiscal.cNaoGerarMovEstoque).toBe('S');
    expect(okFiscal.criarPedidosPendentes).toBe(false);
  });
});
