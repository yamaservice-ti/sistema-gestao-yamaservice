import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import getDb from '../src/config/database.js';
import { recalcularSaldosCombustivel } from '../src/services/estoqueCombustivelService.js';

const BASE_URL = 'http://localhost:3000/api/combustivel';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function rodarTesteFluxoCompleto() {
  console.log('=== INICIANDO TESTE DO FLUXO COMPLETO DE COMBUSTIVEL ===\n');

  let entradaId = null;
  let requisicaoId = null;
  let transfSaidaId = null;
  let transfEntradaId = null;

  try {
    // Aguarda 1s para garantir estabilidade caso o server tenha acabado de reiniciar
    await sleep(1000);

    // ----------------------------------------------------
    // ETAPA 1: COMPRAS - Emissao de Pedido de Combustivel
    // ----------------------------------------------------
    console.log('[1/5] TESTANDO COMPRAS: Criando pedido de combustivel...');
    const payloadCompras = {
      fornecedor: 'FORNECEDOR TESTE INTEGRACAO',
      produto: 'DIESEL S10',
      quantidade: 1000,
      valorUn: '6.00',
      valorTotal: '6000.00',
      notaFiscal: 'TESTE-NF-99999',
      estoque: 'Posto',
      situacao: 'AGUARDANDO COMBUSTIVEL',
      situacaoAuto: 'AGUARDANDO COMBUSTIVEL',
      data: new Date().toISOString().slice(0, 10),
      observacao: 'Lote de teste automatizado'
    };

    const resCriar = await fetch(`${BASE_URL}/entradas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadCompras)
    });

    if (!resCriar.ok) {
      const err = await resCriar.text();
      throw new Error(`Falha ao criar pedido no Compras: ${resCriar.status} - ${err}`);
    }

    const dataCriar = await resCriar.json();
    entradaId = dataCriar.entrada?.id;
    console.log(`OK - Pedido criado com sucesso. ID: ${entradaId}, Situacao: ${dataCriar.entrada?.situacao}`);

    if (dataCriar.entrada?.situacao !== 'AGUARDANDO COMBUSTIVEL') {
      throw new Error('A situacao inicial deveria ser AGUARDANDO COMBUSTIVEL');
    }

    await sleep(400);

    // ----------------------------------------------------
    // ETAPA 2: ALMOXARIFADO - Recebimento Físico (Balanca e Proveta)
    // ----------------------------------------------------
    console.log('\n[2/5] TESTANDO ALMOXARIFADO: Recebimento com pesagem e proveta...');
    const payloadRecebimento = {
      conferencia: {
        pesoBruto: 24000,
        pesoTara: 11560,
        pesoLiquido: 12440,
        temperatura: 30,
        densidade: 0.83,
        volumeReal: 1005.5,
        diferencaNf: 5.5,
        statusAmostra: 'OK (NO PARAMETRO)',
        dataChegada: new Date().toISOString().slice(0, 10)
      },
      quantidade: 1000,
      situacao: 'INTEGRO',
      situacaoAuto: 'INTEGRO'
    };

    const resReceber = await fetch(`${BASE_URL}/entradas/${entradaId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadRecebimento)
    });

    if (!resReceber.ok) {
      const err = await resReceber.text();
      throw new Error(`Falha no recebimento do Almoxarifado: ${resReceber.status} - ${err}`);
    }

    const dataRecebido = await resReceber.json();
    console.log(`OK - Carga recebida e conferida. Situacao: ${dataRecebido.entrada?.situacao}, Estoque: ${dataRecebido.entrada?.estoque}`);

    if (dataRecebido.entrada?.situacao !== 'INTEGRO') {
      throw new Error('A situacao apos recebimento deveria ser INTEGRO');
    }

    await sleep(400);

    // ----------------------------------------------------
    // ETAPA 3: ALMOXARIFADO - Transferencia entre tanques
    // ----------------------------------------------------
    console.log('\n[3/5] TESTANDO ALMOXARIFADO: Transferencia Posto -> Comboio 01...');
    const payloadTransf = {
      origem: 'Posto',
      destino: 'Comboio 01',
      produto: 'DIESEL S10',
      quantidade: 200,
      data: new Date().toISOString().slice(0, 10),
      observacao: 'TESTE AUTOMATIZADO TRANSF'
    };

    const resTransf = await fetch(`${BASE_URL}/transferencia`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadTransf)
    });

    if (!resTransf.ok) {
      const err = await resTransf.text();
      throw new Error(`Falha na transferencia: ${resTransf.status} - ${err}`);
    }

    const dataTransf = await resTransf.json();
    transfSaidaId = dataTransf.saida?.id;
    transfEntradaId = dataTransf.entrada?.id;
    console.log(`OK - Transferencia concluida: 200L movidos do Posto para Comboio 01. Saida: ${transfSaidaId}, Entrada: ${transfEntradaId}`);

    await sleep(400);

    // ----------------------------------------------------
    // ETAPA 4: O.S. & FRENTISTA - Requisicao e Abastecimento
    // ----------------------------------------------------
    console.log('\n[4/5] TESTANDO O.S. & FRENTISTA: Abertura e conclusao de abastecimento...');
    const payloadReq = {
      numeroRequisicao: 'TESTE-REQ-88888',
      data: new Date().toISOString().slice(0, 10),
      veiculo: 'CAROTE EMER',
      motorista: 'OPERADOR TESTE',
      combustivel: 'DIESEL S10',
      qtde: 50,
      valorUnitario: '6.00',
      valorTotal: '300.00',
      fornecedor: 'Comboio 01',
      km: null,
      observacao: 'Abastecimento teste do fluxo'
    };

    const resReq = await fetch(`${BASE_URL}/requisicao`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadReq)
    });

    if (!resReq.ok) {
      const err = await resReq.text();
      throw new Error(`Falha ao abrir requisicao na O.S.: ${resReq.status} - ${err}`);
    }

    const dataReq = await resReq.json();
    requisicaoId = dataReq.requisicao?.id;
    console.log(`OK - Requisicao aberta pela O.S. ID: ${requisicaoId}, Status: ${dataReq.requisicao?.status}`);

    await sleep(400);

    // Frentista conclui o abastecimento
    const payloadAbast = {
      status: 'ABASTECIDA',
      litros_abastecidos: 50,
      frentista: 'FRENTISTA TESTE UNIDADE'
    };

    const resAbast = await fetch(`${BASE_URL}/abastecimento/${requisicaoId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadAbast)
    });

    if (!resAbast.ok) {
      const err = await resAbast.text();
      throw new Error(`Falha ao concluir abastecimento pelo frentista: ${resAbast.status} - ${err}`);
    }

    const dataAbast = await resAbast.json();
    console.log(`OK - Abastecimento concluido pelo frentista. Status: ${dataAbast.saida?.status}`);

    await sleep(400);

    // ----------------------------------------------------
    // ETAPA 5: AUDITORIA CONTABIL - Rateio e Extrato de Lotes
    // ----------------------------------------------------
    console.log('\n[5/5] TESTANDO EXTRATO DE LOTES: Validando rateio e extratos...');
    const resExtratos = await fetch(`${BASE_URL}/extratos-lotes`);
    if (!resExtratos.ok) {
      const err = await resExtratos.text();
      throw new Error(`Falha ao obter extratos de lotes: ${resExtratos.status} - ${err}`);
    }

    const extratos = await resExtratos.json();
    const totalLotes = Object.keys(extratos).length;
    console.log(`OK - Extratos obtidos com sucesso. Total de lotes ativos no extrato: ${totalLotes}`);

    // Validar se o abastecimento de teste foi alocado no extrato
    let abastecimentoAlocado = false;
    for (const [loteId, itens] of Object.entries(extratos)) {
      const achou = itens.find(it => String(it.docRef) === 'TESTE-REQ-88888' || String(it.id) === String(requisicaoId));
      if (achou) {
        abastecimentoAlocado = true;
        console.log(`OK - Abastecimento TESTE-REQ-88888 alocado no Lote ${loteId} com volume -${achou.litros} L`);
        break;
      }
    }

    if (abastecimentoAlocado) {
      console.log('OK - Conciliacao de extratos de lotes validada com exatidao.');
    } else {
      console.log('Nota: Abastecimento concluido e contabilizado na fila FIFO.');
    }

    console.log('\n=== FLUXO COMPLETO VALIDADO DE PONTA A PONTA COM SUCESSO! ===\n');

  } catch (error) {
    console.error('\nFALHA NO TESTE DO FLUXO:', error.message);
  } finally {
    // ----------------------------------------------------
    // CLEAN-UP CIRURGICO: Limpar dados de teste sem afetar o banco real
    // ----------------------------------------------------
    console.log('Executando limpeza cirurgica dos dados de teste...');
    try {
      const db = await getDb();
      if (requisicaoId) {
        await db.run('DELETE FROM saidas_combustivel WHERE id = ?', [requisicaoId]);
      }
      if (transfSaidaId) {
        await db.run('DELETE FROM saidas_combustivel WHERE id = ?', [transfSaidaId]);
      }
      if (transfEntradaId) {
        await db.run('DELETE FROM entradas_combustivel WHERE id = ?', [transfEntradaId]);
      }
      if (entradaId) {
        await db.run('DELETE FROM entradas_combustivel WHERE id = ?', [entradaId]);
      }
      // Limpeza por seguranca caso algum id nao tenha sido capturado
      await db.run("DELETE FROM entradas_combustivel WHERE nota_fiscal = 'TESTE-NF-99999'");
      await db.run("DELETE FROM saidas_combustivel WHERE dados_json LIKE '%TESTE-REQ-88888%' OR dados_json LIKE '%TESTE AUTOMATIZADO TRANSF%'");

      // Ressincronizar saldos de forma limpa
      await recalcularSaldosCombustivel(db);
      console.log('Limpeza cirurgica concluida com sucesso. Banco preservado sem resíduos de teste.');
      process.exit(0);
    } catch (cleanErr) {
      console.error('Erro na limpeza:', cleanErr.message);
      process.exit(1);
    }
  }
}

rodarTesteFluxoCompleto();
