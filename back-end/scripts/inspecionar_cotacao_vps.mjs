import getDb from '../src/config/database.js';

async function inspecionarCotacao() {
  const reqIdBusca = process.argv[2] || '645291';
  console.log(`\n================================================================`);
  console.log(`  INSPEÇÃO PROFUNDA DE COTAÇÃO - REQUISIÇÃO #${reqIdBusca}`);
  console.log(`================================================================\n`);

  const db = await getDb();

  // 1. Tabela cotacoes_arquivadas
  console.log(`[1/3] Verificando tabela cotacoes_arquivadas...`);
  try {
    const arquivadas = await db.all(
      `SELECT id, requisicao_id, fornecedor_id, fornecedor_nome, tipo_arquivamento, texto_original_pdf, criado_em 
       FROM cotacoes_arquivadas 
       WHERE requisicao_id LIKE ? OR id = ?`,
      [`%${reqIdBusca}%`, reqIdBusca]
    );

    if (!arquivadas || arquivadas.length === 0) {
      console.log(`  -> Nenhum registro encontrado em cotacoes_arquivadas para "${reqIdBusca}".`);
    } else {
      console.log(`  -> Encontrados ${arquivadas.length} registro(s) em cotacoes_arquivadas:\n`);
      for (const arq of arquivadas) {
        console.log(`  * ID: ${arq.id} | Fornecedor: ${arq.fornecedor_nome} (${arq.fornecedor_id}) | Tipo: ${arq.tipo_arquivamento} | Data: ${arq.criado_em}`);
        const tamTexto = (arq.texto_original_pdf || '').length;
        console.log(`    Tamanho do texto_original_pdf: ${tamTexto} caracteres`);
        if (tamTexto > 0) {
          console.log(`    --- INÍCIO DO TEXTO DO PDF (primeiros 1500 chars) ---`);
          console.log(arq.texto_original_pdf.slice(0, 1500));
          console.log(`    --- FIM DO PREVIEW DO TEXTO ---\n`);
        }
      }
    }
  } catch (errArq) {
    console.warn(`  [Aviso] Falha ao consultar cotacoes_arquivadas:`, errArq.message);
  }

  // 2. Tabela requisicoes
  console.log(`\n[2/3] Verificando tabela requisicoes...`);
  const reqRow = await db.get(
    `SELECT id, status, status_compras, status_aprovacao_diretoria, criado_em, atualizado_em, dados_json 
     FROM requisicoes 
     WHERE id LIKE ? OR id = ?`,
    [`%${reqIdBusca}%`, reqIdBusca]
  );

  if (!reqRow) {
    console.error(`  [ERRO] Nenhuma requisição encontrada com ID ou final "${reqIdBusca}".`);
    process.exit(1);
  }

  console.log(`  -> Requisição ID Oficial: ${reqRow.id}`);
  console.log(`  -> Status Geral: ${reqRow.status}`);
  console.log(`  -> Status Compras: ${reqRow.status_compras}`);
  console.log(`  -> Status Diretoria: ${reqRow.status_aprovacao_diretoria}`);
  console.log(`  -> Criado em: ${reqRow.criado_em} | Atualizado em: ${reqRow.atualizado_em}`);

  let dados = {};
  try {
    dados = typeof reqRow.dados_json === 'string' ? JSON.parse(reqRow.dados_json) : (reqRow.dados_json || {});
  } catch (errJson) {
    console.error(`  [ERRO] Falha ao fazer parse de dados_json:`, errJson.message);
  }

  // Textos brutos de PDF armazenados dentro de dados_json (se houver)
  if (dados.textosCotacoes && Object.keys(dados.textosCotacoes).length > 0) {
    console.log(`\n  -> Textos de Cotações (textosCotacoes) salvos na requisição:`);
    for (const [chave, texto] of Object.entries(dados.textosCotacoes)) {
      console.log(`     * Chave: ${chave} (tamanho: ${(texto || '').length} chars)`);
      console.log(`       Preview: ${(texto || '').slice(0, 500)}...\n`);
    }
  }

  // Vencedores pré-aprovados
  console.log(`\n  -> Vencedores Pré-Aprovados:`);
  console.log(JSON.stringify(dados.vencedores_pre_aprovados || {}, null, 2));

  // 3. Itens e Cotações Salvas
  console.log(`\n[3/3] Detalhamento dos Itens e Cotações Associadas:`);
  const itens = Array.isArray(dados.itens) ? dados.itens : [];
  console.log(`  Total de Itens na Requisição: ${itens.length}\n`);

  itens.forEach((item, idx) => {
    const codItem = item.codigo || item.id || `ITEM_${idx+1}`;
    console.log(`----------------------------------------------------------------`);
    console.log(`Item #${idx + 1}: ${codItem} - ${item.descricao}`);
    console.log(`Demanda Almox: ${item.quantidade} ${item.unidade || 'UN'} | Marca Solicitada: ${item.marca || '-'}`);

    const cotacoes = Array.isArray(item.cotacoes) ? item.cotacoes : [];
    if (cotacoes.length === 0) {
      console.log(`  [Sem cotações registradas para este item]`);
    } else {
      console.log(`  Cotações cadastradas (${cotacoes.length}):`);
      cotacoes.forEach((c, cIdx) => {
        const forn = c.fornecedorNome || c.fornecedor_nome || c.fornecedorId || `Forn #${cIdx+1}`;
        const selecionado = dados.vencedores_pre_aprovados && (
          dados.vencedores_pre_aprovados[codItem] === c.id ||
          dados.vencedores_pre_aprovados[String(item.id)] === c.id
        );
        const estrela = selecionado ? ' [VENCEDOR SELECIONADO]' : '';

        console.log(`    ${cIdx + 1}. Fornecedor: "${forn}" (ID: ${c.fornecedorId})${estrela}`);
        console.log(`       - Cód Fornecedor:       "${c.codigoFornecedor || c.codigo_fornecedor || '-'}"`);
        console.log(`       - Descrição Fornecedor: "${c.descricaoFornecedor || c.descricao_fornecedor || '-'}"`);
        console.log(`       - Marca Informada:      "${c.marca || '-'}"`);
        console.log(`       - Valor Unitário Base:  R$ ${c.valorUnitario}`);
        console.log(`       - Embalagem:            ${c.tipoUnidade || 'Unidade'} | Capacidade/Pacote: ${c.quantidadePacote || 1}`);
        console.log(`       - Qtd Cotada (Parcial): ${c.quantidadeCotada || '-'}`);
        console.log(`       - Desconto Item / Geral: ${c.desconto || 0}% / ${c.descontoGeral || 0}%`);
        console.log(`       - Prazo de Entrega:     ${c.previsaoDias ? `${c.previsaoDias} dias` : '-'}`);
        console.log(`       - Subtotal Calculado:   R$ ${c.valorTotal || '-'}`);
      });
    }
  });

  // Pedidos Omie Gerados
  const pedidosOmie = Array.isArray(dados.pedidos_omie) ? dados.pedidos_omie : [];
  if (pedidosOmie.length > 0) {
    console.log(`\n================================================================`);
    console.log(`  PEDIDOS OMIE GERADOS (${pedidosOmie.length})`);
    console.log(`================================================================`);
    pedidosOmie.forEach((ped, pIdx) => {
      console.log(`\nPedido #${pIdx + 1}:`);
      console.log(`  Fornecedor ID:  ${ped.fornecedorId}`);
      console.log(`  Número Pedido:  ${ped.numeroPedido || '-'}`);
      console.log(`  Código Pedido:  ${ped.nCodPed || '-'}`);
      console.log(`  Valor Total:    R$ ${ped.valorTotal}`);
      console.log(`  Itens Gravados no Pedido (${(ped.itens || []).length}):`);
      (ped.itens || []).forEach((pi, piIdx) => {
        console.log(`    ${piIdx + 1}. Cód Sistema: ${pi.codigo || pi.codigo_item} | Cód Fornecedor: "${pi.codigo_fornecedor || '-'}"`);
        console.log(`       Desc Sistema: "${pi.descricao}"`);
        console.log(`       Desc Fornecedor: "${pi.descricao_fornecedor || '-'}"`);
        console.log(`       Qtd: ${pi.quantidade} ${pi.unidade || 'UN'} | Valor Unit: R$ ${pi.valor_unitario}`);
        console.log(`       Observação: ${pi.observacao || '-'}`);
      });
    });
  }

  console.log(`\n================================================================`);
  console.log(`  FIM DA INSPEÇÃO`);
  console.log(`================================================================\n`);
  process.exit(0);
}

inspecionarCotacao().catch(err => {
  console.error('[ERRO FATAL NA INSPEÇÃO]:', err);
  process.exit(1);
});
