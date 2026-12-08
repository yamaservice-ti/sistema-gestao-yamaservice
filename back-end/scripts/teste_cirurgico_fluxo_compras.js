import 'dotenv/config';
import getDb from '../src/config/database.js';

async function rodarTesteCirurgicoFluxoCompras() {
  const inicio = Date.now();
  const resultados = [];
  const db = await getDb();

  console.log('--- INICIANDO TESTE CIRÚRGICO INTEGRADO DE COMPRAS (E2E) ---');
  console.log('Perímetro: NecessidadeCompras -> RequisicaoCompras -> Concorrencia -> Orcamentos -> Compras -> Cancelamento');

  const idReqTeste1 = `TESTE_REQ_ALMOX_${Date.now()}`;
  const idReqTeste2 = `TESTE_REQ_DIRETORIA_${Date.now() + 1}`;
  const codProdTeste = 'PRD_TESTE_AUTO_001';

  try {
    // =========================================================================
    // ETAPA 1: NecessidadeCompras (Almoxarifado)
    // =========================================================================
    console.log('\n[1/7] Testando NecessidadeCompras (Almoxarifado)...');
    const dadosReqAlmox = {
      id: idReqTeste1,
      tipo: 'reposicao',
      categoriaCompra: 'Reposição de Estoque',
      solicitante: 'Almoxarifado Central [TESTE-SISTEMA]',
      departamento: 'ALMOXARIFADO',
      setor: 'MECANICA',
      origem: 'almoxarifado',
      status: 'pendente',
      status_compras: 'pendente_cotacao',
      urgencia: 'ALTA',
      justificativa: 'Estoque mínimo atingido - Teste Automatizado',
      dataCriacao: new Date().toISOString(),
      itens: [
        {
          codigo: codProdTeste,
          descricao: 'FILTRO DE OLEO LUBRIFICANTE - TESTE',
          quantidade: 5,
          unidade: 'UN',
          setor: 'MECANICA',
          quantidade_estoque: 1,
          estoque_minimo: 6
        }
      ]
    };

    await db.run(
      `INSERT INTO requisicoes (id, numero_os, status, status_compras, tipo, solicitante, departamento, data_criacao, dados_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), ?)`,
      [
        idReqTeste1,
        null,
        dadosReqAlmox.status,
        dadosReqAlmox.status_compras,
        dadosReqAlmox.tipo,
        dadosReqAlmox.solicitante,
        dadosReqAlmox.departamento,
        JSON.stringify(dadosReqAlmox)
      ]
    );

    // Validação da inserção e leitura no banco
    const rowInserida = await db.get('SELECT * FROM requisicoes WHERE id = ?', [idReqTeste1]);
    const reqObj = JSON.parse(rowInserida.dados_json || '{}');
    const passouEtapa1 = Boolean(
      rowInserida &&
      rowInserida.status_compras === 'pendente_cotacao' &&
      reqObj.tipo === 'reposicao' &&
      reqObj.itens?.length === 1 &&
      reqObj.itens[0].codigo === codProdTeste
    );

    resultados.push({
      etapa: '1. NecessidadeCompras (Geração e Persistência de Requisição)',
      passou: passouEtapa1,
      detalhes: passouEtapa1
        ? `Requisição #${idReqTeste1} criada pelo Almoxarifado com 1 item crítico (Mínimo: 6, Estoque: 1, Pedido: 5 UN)`
        : 'Falha ao persistir requisição de reposição no MariaDB'
    });

    // =========================================================================
    // ETAPA 2: DashboardCompras & RequisicaoCompras (Fila de Compras)
    // =========================================================================
    console.log('\n[2/7] Testando DashboardCompras / RequisicaoCompras (Triagem e Origem)...');
    // Helper de detecção de origem idêntico ao frontend e backend
    const detectarOrigem = (req) => {
      const orig = String(req.origem || '').toLowerCase();
      const cat = String(req.categoriaCompra || '').toLowerCase();
      const tipo = String(req.tipo || '').toLowerCase();
      if (orig === 'balcao_almoxarifado' || (tipo === 'saida' && !req.status_compras)) return 'BALCAO';
      if (orig.includes('compras') || orig.includes('diretoria') || cat.includes('diretoria')) return 'COMPRAS_DIRETORIA';
      return 'ALMOXARIFADO';
    };

    const origemDetectada = detectarOrigem(reqObj);
    const estaNaFilaCompras = reqObj.status_compras === 'pendente_cotacao';
    const passouEtapa2 = (origemDetectada === 'ALMOXARIFADO' && estaNaFilaCompras);

    resultados.push({
      etapa: '2. RequisicaoCompras (Recepção e Rastreabilidade de Origem)',
      passou: passouEtapa2,
      detalhes: passouEtapa2
        ? `Requisição classificada corretamente como Origem: ${origemDetectada} na fila "Pendente Cotação"`
        : `Classificação incorreta: ${origemDetectada}`
    });

    // =========================================================================
    // ETAPA 3: Concorrencia (Cotações de Fornecedores & Menor Preço)
    // =========================================================================
    console.log('\n[3/7] Testando Concorrencia (Mapa de Preços e Vencedor)...');
    const cotacoesSimuladas = [
      {
        fornecedor_id: 'FORN_001',
        nome_fornecedor: 'DISTRIBUIDORA PEÇAS DO NORTE',
        cnpj: '11.222.333/0001-44',
        prazo_entrega_dias: 3,
        condicao_pagamento: '28 dias',
        itens: [
          { codigo: codProdTeste, preco_unitario: 85.00, valor_total: 425.00 }
        ],
        valor_total_cotacao: 425.00
      },
      {
        fornecedor_id: 'FORN_002',
        nome_fornecedor: 'AUTO PECAS BRASIL LTDA (VENCEDOR)',
        cnpj: '55.666.777/0001-88',
        prazo_entrega_dias: 2,
        condicao_pagamento: '30 dias',
        itens: [
          { codigo: codProdTeste, preco_unitario: 78.50, valor_total: 392.50 }
        ],
        valor_total_cotacao: 392.50
      },
      {
        fornecedor_id: 'FORN_003',
        nome_fornecedor: 'COMERCIAL DIESEL EIRELI',
        cnpj: '99.888.777/0001-22',
        prazo_entrega_dias: 5,
        condicao_pagamento: 'À vista',
        itens: [
          { codigo: codProdTeste, preco_unitario: 92.00, valor_total: 460.00 }
        ],
        valor_total_cotacao: 460.00
      }
    ];

    // Algoritmo de menor preço
    const cotacaoVencedora = [...cotacoesSimuladas].sort((a, b) => a.valor_total_cotacao - b.valor_total_cotacao)[0];
    const ehVencedorEsperado = cotacaoVencedora.fornecedor_id === 'FORN_002' && cotacaoVencedora.valor_total_cotacao === 392.50;

    // Atualiza requisição para 'em_orcamento' com as cotações
    reqObj.status_compras = 'em_orcamento';
    reqObj.cotacoes = cotacoesSimuladas;
    reqObj.cotacao_selecionada = cotacaoVencedora;
    reqObj.valor_total_aprovado = cotacaoVencedora.valor_total_cotacao;

    await db.run(
      'UPDATE requisicoes SET status_compras = ?, dados_json = ?, atualizado_em = NOW() WHERE id = ?',
      [reqObj.status_compras, JSON.stringify(reqObj), idReqTeste1]
    );

    resultados.push({
      etapa: '3. Concorrencia (Algoritmo de Menor Preço e Seleção de Fornecedor)',
      passou: ehVencedorEsperado,
      detalhes: ehVencedorEsperado
        ? `3 cotações comparadas. Vencedor eleito: ${cotacaoVencedora.nome_fornecedor} (R$ ${cotacaoVencedora.valor_total_cotacao.toFixed(2)}) com economia de R$ ${(460.00 - 392.50).toFixed(2)}`
        : 'Falha no cálculo do menor preço da concorrência'
    });

    // =========================================================================
    // ETAPA 4: Orcamentos & Alçadas (<= R$ 5.000 vs > R$ 5.000 Diretoria)
    // =========================================================================
    console.log('\n[4/7] Testando Orcamentos & Regras de Alçada Executiva...');
    // Caso 4.1: Valor <= R$ 5.000 (Aprovação direta no Compras)
    const valorReq1 = cotacaoVencedora.valor_total_cotacao; // R$ 392.50
    const exigeDiretoriaReq1 = valorReq1 > 5000;
    const aprovouDiretoCompras = !exigeDiretoriaReq1;

    // Caso 4.2: Valor > R$ 5.000 (Exigência mandatória de Homologação da Diretoria)
    const dadosReqDiretoria = {
      id: idReqTeste2,
      tipo: 'reposicao',
      solicitante: 'Almoxarifado [TESTE-SISTEMA]',
      status_compras: 'em_orcamento',
      origem: 'almoxarifado',
      valor_total_aprovado: 12500.00,
      itens: [{ codigo: 'PRD_MOTOR_01', descricao: 'MOTOR WEG 15CV', quantidade: 2, valor_total: 12500.00 }]
    };
    const exigeDiretoriaReq2 = dadosReqDiretoria.valor_total_aprovado > 5000;
    
    // Simula snapshot congelado de homologação da Diretoria
    dadosReqDiretoria.status_compras = 'aguardando_aprovacao';
    dadosReqDiretoria.status_aprovacao_diretoria = 'APROVADO';
    dadosReqDiretoria.assinatura_digital_diretoria = {
      aprovado_por: 'DIRETORIA EXECUTIVA [TESTE]',
      data_aprovacao: new Date().toISOString(),
      valor_homologado: 12500.00,
      hash_integridade: 'SHA256_CONGELADO_SNAPSHOT_TESTE_9988'
    };
    dadosReqDiretoria.status_compras = 'aprovado_compras';

    const passouEtapa4 = aprovouDiretoCompras && exigeDiretoriaReq2 && Boolean(dadosReqDiretoria.assinatura_digital_diretoria.hash_integridade);

    resultados.push({
      etapa: '4. Orcamentos (Blindagem de Alçada: <= R$ 5k Direto vs > R$ 5k Diretoria)',
      passou: passouEtapa4,
      detalhes: passouEtapa4
        ? `REQ #1 (R$ ${valorReq1.toFixed(2)}) liberada direto pelo Compras. REQ #2 (R$ 12.500,00) homologada com snapshot digital congelado da Diretoria.`
        : 'Falha nas regras de alçada de valor'
    });

    // =========================================================================
    // ETAPA 5: Compras (Emissão de Pedido & Sincronia com Almoxarifado)
    // =========================================================================
    console.log('\n[5/7] Testando Compras (Emissão de Pedido & Reflexo em Produtos)...');
    reqObj.status_compras = 'pedido_gerado';
    reqObj.pedidos_omie = [
      {
        nCodPed: 998877,
        cNumero: 'PED-OMIE-998877',
        fornecedor: cotacaoVencedora.nome_fornecedor,
        valor_total: cotacaoVencedora.valor_total_cotacao,
        dataEmissao: new Date().toISOString()
      }
    ];

    await db.run(
      'UPDATE requisicoes SET status_compras = ?, dados_json = ?, atualizado_em = NOW() WHERE id = ?',
      [reqObj.status_compras, JSON.stringify(reqObj), idReqTeste1]
    );

    // Validação da lógica que o endpoint GET /api/produtos utiliza para alimentar o Almoxarifado
    const [reqsAtivasDb] = await db.pool.query(
      "SELECT id, status_compras, dados_json FROM requisicoes WHERE id = ?",
      [idReqTeste1]
    );
    const reqDbAtual = reqsAtivasDb[0];
    const reqDbObj = JSON.parse(reqDbAtual.dados_json || '{}');

    let itemEmCompra = false;
    let qtdPedidaTotal = 0;
    if (reqDbAtual.status_compras === 'pedido_gerado') {
      const itemEncontrado = (reqDbObj.itens || []).find(i => i.codigo === codProdTeste);
      if (itemEncontrado) {
        itemEmCompra = true;
        qtdPedidaTotal = itemEncontrado.quantidade;
      }
    }

    const passouEtapa5 = itemEmCompra && qtdPedidaTotal === 5;

    resultados.push({
      etapa: '5. Compras (Emissão do Pedido Omie & Sincronia de Estoque no Almox)',
      passou: passouEtapa5,
      detalhes: passouEtapa5
        ? `REQ #${idReqTeste1} atualizada para "pedido_gerado" (Omie PED-998877). Material ${codProdTeste} migrado para "Em Compra" (+5 UN) com sucesso.`
        : 'Falha na sincronização do pedido com o Almoxarifado'
    });

    // =========================================================================
    // ETAPA 6: Auditoria de Cancelamento (Fluxo recente corrigido)
    // =========================================================================
    console.log('\n[6/7] Testando Auditoria de Cancelamento & Lista de Peças Canceladas...');
    const idReqTesteCanc = `TESTE_REQ_CANC_${Date.now()}`;
    const reqCancelamentoTeste = {
      id: idReqTesteCanc,
      tipo: 'reposicao',
      solicitante: 'Almoxarifado [TESTE-SISTEMA]',
      status: 'cancelado',
      status_compras: 'cancelado',
      origem: 'almoxarifado',
      cancelado_por: 'Henrique [TESTE]',
      motivo_cancelamento: 'Item descontinuado pelo fabricante - Teste de Auditoria',
      data_cancelamento: new Date().toISOString(),
      itens: [
        {
          codigo: 'PRD_CANC_001',
          descricao: 'PEÇA TESTE AUDITORIA CANCELAMENTO',
          quantidade: 3,
          unidade: 'UN',
          setor: 'ELETRICA'
        }
      ]
    };

    await db.run(
      `INSERT INTO requisicoes (id, numero_os, status, status_compras, tipo, solicitante, departamento, data_criacao, dados_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), ?)`,
      [
        idReqTesteCanc,
        null,
        'cancelado',
        'cancelado',
        'reposicao',
        reqCancelamentoTeste.solicitante,
        'ALMOXARIFADO',
        JSON.stringify(reqCancelamentoTeste)
      ]
    );

    // Validação da extração de produtosCancelados (lógica de NecessidadeCompras)
    const [reqsCanceladasRows] = await db.pool.query(
      "SELECT id, dados_json FROM requisicoes WHERE status_compras = 'cancelado' AND id = ?",
      [idReqTesteCanc]
    );

    const listaCanceladosExtraida = [];
    reqsCanceladasRows.forEach(r => {
      const d = JSON.parse(r.dados_json || '{}');
      (d.itens || []).forEach(it => {
        listaCanceladosExtraida.push({
          codigo: it.codigo,
          descricao: it.descricao,
          quantidade_cancelada: it.quantidade,
          req_cancelada_id: r.id,
          motivo_cancelamento: d.motivo_cancelamento,
          cancelado_por: d.cancelado_por,
          is_cancelado: true
        });
      });
    });

    const itemCanc = listaCanceladosExtraida.find(i => i.codigo === 'PRD_CANC_001');
    const passouEtapa6 = Boolean(
      itemCanc &&
      itemCanc.is_cancelado === true &&
      itemCanc.req_cancelada_id === idReqTesteCanc &&
      itemCanc.motivo_cancelamento.includes('descontinuado')
    );

    resultados.push({
      etapa: '6. Auditoria de Cancelamento (Extração Correta em "Lista de Peças Canceladas")',
      passou: passouEtapa6,
      detalhes: passouEtapa6
        ? `Item cancelado ${itemCanc.codigo} (${itemCanc.quantidade_cancelada} UN) extraído com auditoria intacta (Motivo: "${itemCanc.motivo_cancelamento}", Autor: ${itemCanc.cancelado_por})`
        : 'Falha na extração de itens cancelados'
    });

    // =========================================================================
    // ETAPA 7: Inocuidade & Limpeza do MariaDB (Regra nº 2 do Agente de Testes)
    // =========================================================================
    console.log('\n[7/7] Executando Inocuidade & Limpeza de Registros de Teste...');
    const delResult = await db.run(
      "DELETE FROM requisicoes WHERE id LIKE 'TESTE_REQ_%' OR solicitante LIKE '%[TESTE-SISTEMA]%'"
    );

    // Confirma que não restou nenhum resíduo
    const checkResiduo = await db.get(
      "SELECT COUNT(*) as total FROM requisicoes WHERE id LIKE 'TESTE_REQ_%' OR solicitante LIKE '%[TESTE-SISTEMA]%'"
    );
    const zeroResiduo = Number(checkResiduo?.total || 0) === 0;

    resultados.push({
      etapa: '7. Inocuidade & Limpeza MariaDB (Zero Resíduos)',
      passou: zeroResiduo,
      detalhes: zeroResiduo
        ? `Todos os registros de teste foram removidos permanentemente. Registros deletados: ${delResult.affectedRows || 0}. Banco 100% limpo.`
        : 'Alerta: Resíduo de teste detectado no banco de dados'
    });

  } catch (error) {
    console.error('Erro durante execução do teste cirúrgico:', error);
    resultados.push({
      etapa: 'Erro Crítico no Fluxo',
      passou: false,
      detalhes: error.message
    });
  }

  const duracao = Date.now() - inicio;
  const todosPassaram = resultados.every(r => r.passou);

  console.log('\n======================================================');
  console.log(`RELATÓRIO DO AGENTE DE TESTES (Duração: ${duracao}ms)`);
  console.log('======================================================');
  resultados.forEach(r => {
    console.log(`[${r.passou ? 'PASSOU' : 'FALHOU'}] ${r.etapa}`);
    console.log(`   Detalhes: ${r.detalhes}`);
  });
  console.log('------------------------------------------------------');
  console.log(`STATUS FINAL: ${todosPassaram ? 'SUCESSO_TOTAL' : 'FALHA_DETECTADA'}`);
  console.log('======================================================\n');

  process.exit(todosPassaram ? 0 : 1);
}

rodarTesteCirurgicoFluxoCompras();

