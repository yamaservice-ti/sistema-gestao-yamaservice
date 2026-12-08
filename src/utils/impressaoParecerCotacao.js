import logoYamaguchi from '../assets/kazunorio.png';
import {
  deduplicarCotacoes,
  obterPrecoUnitarioEquivalente,
  calcularQtdEmbalagens,
  obterCapacidadeEfetiva,
  calcularSubtotalOpcao,
  obterDetalhesCotacaoItem,
  obterDescontoGlobalFornecedor,
  extrairDescontosLinhaCotacao
} from './cotacoesHelper';
import { formatarQuantidadeComUnidade } from './classificadorUnidades';

/**
 * Abre a janela de impressão oficial do Parecer de Cotação Kazunori Yamaguchi
 * Usado tanto pelo Comprador (Orcamentos) quanto pela Diretoria (DashboardDiretor)
 * 
 * @param {Object} req - Objeto da Requisição de Compra
 * @param {Object} [opcoes] - Opções adicionais
 * @param {Object} [opcoes.vencedoresItem] - Mapa de vencedores selecionados { [itemId/codigo]: cotacaoId }
 * @param {Array} [opcoes.fornecedores] - Lista opcional de fornecedores Omie para resolução de Razão/CNPJ
 */
export function imprimirParecerCotacao(req, opcoes = {}) {
  if (!req) return;

  const printWindow = window.open('', '_blank', 'height=850,width=1150');
  if (!printWindow) {
    alert("O navegador bloqueou o pop-up de impressão. Por favor, permita pop-ups para este site.");
    return;
  }

  const formatMoeda = (val) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(val) || 0);

  const fornecedoresList = opcoes.fornecedores || [];
  const vencedoresItem = opcoes.vencedoresItem || req.vencedores || req.vencedores_pre_aprovados || {};
  const pedidosOmie = req.pedidos_omie || req.dados_json?.pedidos_omie || opcoes.pedidos_omie || [];

  // Helper para buscar nome do fornecedor
  const getNomeFornecedor = (fId, cot = {}) => {
    if (cot.fornecedorNome && cot.fornecedorNome !== 'Fornecedor Vencedor') return cot.fornecedorNome;
    if (cot.nome_fantasia) return cot.nome_fantasia;
    if (cot.razao_social) return cot.razao_social;
    if (cot.nomeFantasia) return cot.nomeFantasia;
    const fObj = fornecedoresList.find(x =>
      String(x.codigo_cliente_omie) === String(fId) ||
      String(x.id) === String(fId) ||
      String(x.codigo) === String(fId) ||
      String(x.cnpj_cpf) === String(fId)
    );
    if (fObj) return fObj.nome_fantasia || fObj.razao_social;
    if (fId && isNaN(fId) && fId !== 'N/A') return String(fId);
    return `Fornecedor #${fId || 'N/A'}`;
  };

  const getCnpjFornecedor = (fId, cot = {}) => {
    if (cot.cnpj_cpf) return cot.cnpj_cpf;
    if (cot.cnpj) return cot.cnpj;
    const fObj = fornecedoresList.find(x =>
      String(x.codigo_cliente_omie) === String(fId) ||
      String(x.id) === String(fId) ||
      String(x.codigo) === String(fId) ||
      String(x.cnpj_cpf) === String(fId)
    );
    return fObj?.cnpj_cpf || fObj?.cnpj || 'Não informado';
  };

  let totalProdutosBrutoGeral = 0;
  let totalDescontoItemGeral = 0;
  let totalDescontoGeralItens = 0;
  let totalDescontoGeralFixo = 0;
  let totalProdutosGeral = 0;
  let totalImpostosGeral = 0;
  let totalFreteGeral = 0;
  let totalInvestimentoAprovado = 0;
  let totalItensAprovados = 0;
  let fornecedoresResumoMap = {};
  let itensProcessados = [];
  let maiorPrazoGeral = 0;

  const itensVisiveis = (req.itens || []).filter(it => !it?.oculto && !it?.oculto_orcamento);

  itensVisiveis.forEach((item, idx) => {
    const vencedorId = vencedoresItem[item.codigo]
      || vencedoresItem[item.id]
      || (vencedoresItem[req.id] && (vencedoresItem[req.id][item.codigo] || vencedoresItem[req.id][item.id]))
      || item.vencedorId
      || item.cotacao_escolhida
      || item.cotacaoId;
    const cotacoesUnicas = deduplicarCotacoes(item.cotacoes || []);

    let cot = null;

    // 1. Prioridade: se foi passado vencedorId explícito
    if (vencedorId && cotacoesUnicas.length > 0) {
      cot = cotacoesUnicas.find(c =>
        String(c.id) === String(vencedorId) ||
        String(c.fornecedorId) === String(vencedorId) ||
        (c.fornecedorNome && String(c.fornecedorNome).trim().toLowerCase() === String(vencedorId).trim().toLowerCase())
      );
    }

    // 2. Se a requisição já possui Pedidos Omie gerados (homologação oficial consolidada)
    if (!cot && pedidosOmie.length > 0) {
      for (const p of pedidosOmie) {
        const itemOmie = (p.itens || []).find(it =>
          (it.codigo && (it.codigo === item.codigo || it.codigo === item.id)) ||
          (it.descricao && item.descricao && it.descricao.trim().toLowerCase() === item.descricao.trim().toLowerCase()) ||
          (itensVisiveis.length === 1 && (p.itens || []).length === 1)
        );

        if (itemOmie) {
          // Busca nas cotações do item a que bate com o fornecedor deste pedido
          if (cotacoesUnicas.length > 0) {
            cot = cotacoesUnicas.find(c =>
              String(c.fornecedorId) === String(p.fornecedorId) ||
              (c.fornecedorNome && p.fornecedorNome && c.fornecedorNome.trim().toLowerCase() === p.fornecedorNome.trim().toLowerCase()) ||
              (c.nome_fantasia && p.fornecedorNome && c.nome_fantasia.trim().toLowerCase() === p.fornecedorNome.trim().toLowerCase())
            );
          }

          // Se não encontrou nas cotações salvas (ou cotações estava vazio), monta cot com base nos dados reais do pedido Omie
          if (!cot) {
            const precoUnit = Number(itemOmie.valorUnitario || itemOmie.preco_unitario || itemOmie.valor_unitario) || 0;
            const fNome = p.fornecedorNome || getNomeFornecedor(p.fornecedorId);
            cot = {
              id: `omie-${p.numeroPedido || idx}`,
              fornecedorId: p.fornecedorId,
              fornecedorNome: fNome,
              valorUnitario: precoUnit,
              quantidadeCotada: Number(itemOmie.quantidade) || item.quantidade || 1,
              tipoUnidade: itemOmie.unidade || item.unidade || 'Unidade',
              marca: itemOmie.marca || item.marca || 'Padrão / Original',
              previsaoDias: Number(itemOmie.prazo) || 0,
              desconto: Number(itemOmie.desconto) || 0,
              descontoGeral: 0
            };
          }
          break;
        }
      }
    }

    // 3. Se o item tem fornecedorVencedor explícito anotado
    if (!cot && item.fornecedorVencedor && cotacoesUnicas.length > 0) {
      cot = cotacoesUnicas.find(c =>
        c.fornecedorNome && c.fornecedorNome.trim().toLowerCase() === String(item.fornecedorVencedor).trim().toLowerCase()
      );
    }

    // 4. Se só há uma cotação no item, usa ela
    if (!cot && cotacoesUnicas.length === 1 && Number(cotacoesUnicas[0].valorUnitario) > 0) {
      cot = cotacoesUnicas[0];
    }

    // 5. Último recurso (apenas se não houver pedido Omie gerado): seleciona cotação com menor preço
    if (!cot && cotacoesUnicas.length > 0 && pedidosOmie.length === 0) {
      const comPreco = cotacoesUnicas.filter(c => Number(c.valorUnitario) > 0);
      if (comPreco.length > 0) {
        cot = comPreco.reduce((min, cur) =>
          obterPrecoUnitarioEquivalente(cur, item.quantidade) < obterPrecoUnitarioEquivalente(min, item.quantidade) ? cur : min
        );
      }
    }

    if (cot && Number(cot.valorUnitario) > 0) {
      totalItensAprovados++;
      const tipo = cot.tipoUnidade || 'Unidade';
      const qtdInterna = obterCapacidadeEfetiva(tipo, cot.quantidadePacote);

      const fKey = String(cot.fornecedorId || cot.id || idx);
      const fNome = getNomeFornecedor(cot.fornecedorId, cot);
      const fCnpj = getCnpjFornecedor(cot.fornecedorId, cot);
      const dgForn = obterDescontoGlobalFornecedor(req, fKey);
      const cotEfetiva = {
        ...cot,
        descontoGeral: dgForn.tipo === 'percentual' ? dgForn.valor : 0
      };

      const detCot = obterDetalhesCotacaoItem(cotEfetiva, item.quantidade, item.unidade || 'un');
      const { descPct, descValor, descGeralPct } = extrairDescontosLinhaCotacao(cotEfetiva);
      const valorUnitarioLiquido = detCot.qtdComprar > 0
        ? Number((detCot.subtotalProdutos / detCot.qtdComprar).toFixed(4))
        : Number(cot.valorUnitario || 0);
      const subtotalLiquidoFinal = detCot.subtotal;

      const partesDescCol = [];
      if (descPct > 0) partesDescCol.push(`-${descPct}%`);
      if (descValor > 0) partesDescCol.push(`-${formatMoeda(descValor)}`);
      if (descGeralPct > 0) partesDescCol.push(`-${descGeralPct}% glob`);
      else if (dgForn.tipo === 'valor' && dgForn.valor > 0) partesDescCol.push('Desc. glob');
      const textoDescontoCol = partesDescCol.length > 0 ? partesDescCol.join(' + ') : '-';

      totalProdutosBrutoGeral += detCot.valorProdutosBruto;
      totalDescontoItemGeral += detCot.valorDescontoItem;
      totalDescontoGeralItens += detCot.valorDescontoGeral;
      totalProdutosGeral += detCot.subtotalProdutos;
      totalImpostosGeral += detCot.valorImposto || 0;
      totalInvestimentoAprovado += subtotalLiquidoFinal;

      const prazoNum = Number(cot.previsaoDias) || 0;
      if (prazoNum > maiorPrazoGeral) maiorPrazoGeral = prazoNum;

      if (!fornecedoresResumoMap[fKey]) {
        const freteForn = Math.max(0, Number(req.fretes_por_fornecedor?.[fKey] || 0) || 0);
        const tipoFrete = String(req.tipos_frete_por_fornecedor?.[fKey] || '').trim().toUpperCase();
        fornecedoresResumoMap[fKey] = {
          id: fKey,
          nome: fNome,
          cnpj: fCnpj,
          qtdItens: 0,
          totalBruto: 0,
          aposDescItem: 0,
          totalDescontosItens: 0,
          totalDescontoGeralItens: 0,
          descontoGlobalConfig: dgForn,
          descontoGeral: dgForn.tipo === 'percentual' ? dgForn.valor : 0,
          descontoGeralValor: 0,
          totalDescontosFornecedor: 0,
          frete: Number(freteForn.toFixed(2)),
          tipoFrete,
          totalProdutos: 0,
          totalIpi: 0,
          totalSt: 0,
          totalImpostos: 0,
          totalLiquido: freteForn,
          prazoMax: 0
        };
        totalFreteGeral += freteForn;
        totalInvestimentoAprovado += freteForn;
      }
      fornecedoresResumoMap[fKey].qtdItens += 1;
      fornecedoresResumoMap[fKey].totalBruto += detCot.valorProdutosBruto;
      fornecedoresResumoMap[fKey].aposDescItem += detCot.subtotalAposDescItem;
      fornecedoresResumoMap[fKey].totalDescontosItens += detCot.valorDescontoItem;
      fornecedoresResumoMap[fKey].totalDescontoGeralItens += detCot.valorDescontoGeral;
      fornecedoresResumoMap[fKey].totalProdutos += detCot.subtotalProdutos;
      fornecedoresResumoMap[fKey].totalIpi += detCot.valorIpi || 0;
      fornecedoresResumoMap[fKey].totalSt += detCot.valorSt || 0;
      fornecedoresResumoMap[fKey].totalImpostos += detCot.valorImposto || 0;
      fornecedoresResumoMap[fKey].totalLiquido += subtotalLiquidoFinal;
      if (prazoNum > fornecedoresResumoMap[fKey].prazoMax) {
        fornecedoresResumoMap[fKey].prazoMax = prazoNum;
      }

      itensProcessados.push({
        idx: idx + 1,
        codigo: item.codigo || '-',
        descricao: item.descricao,
        marca: cot.marca || item.marca || 'Padrão / Original',
        embalagem: tipo !== 'Unidade' && qtdInterna > 1 ? `${tipo} c/ ${qtdInterna}` : (tipo || 'Unidade'),
        quantidade: item.quantidade,
        unidade: item.unidade || 'un',
        fornecedorNome: fNome,
        valorUnit: valorUnitarioLiquido,
        desconto: textoDescontoCol,
        valorIpi: detCot.valorIpi || 0,
        valorSt: detCot.valorSt || 0,
        imposto: detCot.valorImposto || 0,
        subtotal: subtotalLiquidoFinal,
        prazo: prazoNum > 0 ? `${prazoNum} d` : 'Imediato',
        status: 'APROVADO'
      });
    } else {
      itensProcessados.push({
        idx: idx + 1,
        codigo: item.codigo || '-',
        descricao: item.descricao,
        marca: item.marca || '-',
        embalagem: item.unidade || 'un',
        quantidade: item.quantidade,
        unidade: item.unidade || 'un',
        fornecedorNome: '<span style="color: #64748b; font-style: italic;">Sem Cotação</span>',
        valorUnit: 0,
        desconto: '-',
        valorIpi: 0,
        valorSt: 0,
        imposto: 0,
        subtotal: 0,
        prazo: '-',
        status: 'PENDENTE'
      });
    }
  });

  Object.values(fornecedoresResumoMap).forEach(f => {
    const dg = f.descontoGlobalConfig || { tipo: 'percentual', valor: 0 };
    if (dg.tipo === 'valor' && dg.valor > 0 && f.aposDescItem > 0) {
      const descFixo = Number(Math.min(dg.valor, f.aposDescItem).toFixed(2));
      f.descontoGeralValor = descFixo;
      f.totalProdutos = Number(Math.max(0, f.aposDescItem - descFixo).toFixed(2));
      f.totalLiquido = Number((f.totalProdutos + f.totalImpostos + f.frete).toFixed(2));
      totalDescontoGeralFixo += descFixo;
      totalProdutosGeral = Math.max(0, totalProdutosGeral - descFixo);
      totalInvestimentoAprovado = Math.max(0, totalInvestimentoAprovado - descFixo);
    } else {
      f.descontoGeralValor = Number((f.totalDescontoGeralItens || 0).toFixed(2));
    }
    f.totalDescontosFornecedor = Number(((f.totalDescontosItens || 0) + f.descontoGeralValor).toFixed(2));
  });

  totalProdutosBrutoGeral = Number(totalProdutosBrutoGeral.toFixed(2));
  const totalDescontosGeral = Number((totalDescontoItemGeral + totalDescontoGeralItens + totalDescontoGeralFixo).toFixed(2));
  totalProdutosGeral = Number(totalProdutosGeral.toFixed(2));
  totalImpostosGeral = Number(totalImpostosGeral.toFixed(2));
  totalFreteGeral = Number(totalFreteGeral.toFixed(2));
  totalInvestimentoAprovado = Number(totalInvestimentoAprovado.toFixed(2));
  const temEncargosParecer = totalDescontosGeral > 0 || totalImpostosGeral > 0 || totalFreteGeral > 0;

  const listaFornecedoresVencedores = Object.values(fornecedoresResumoMap);
  const dataHoraAtual = `${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  const totalItensRequisicao = itensVisiveis.length;
  const taxaCobertura = totalItensRequisicao > 0 ? Math.round((totalItensAprovados / totalItensRequisicao) * 100) : 100;
  const osNumero = req.numero_os || req.numeroOS || req.os_codigo || req.osId || req.ordem_servico || 'N/A';
  const numReq = req.numero_requisicao || req.codigo || req.id;

  printWindow.document.write(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <base href="${window.location.origin}/" />
  <title>Parecer de Cotação - Req. #${numReq} - Kazunori Yamaguchi</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 8mm 10mm 10mm 10mm;
    }
    @media print {
      body {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .no-print { display: none !important; }
      .page-break-avoid { page-break-inside: avoid; }
    }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      margin: 0;
      padding: 0;
      color: #0f172a;
      background: #fff;
      font-size: 9.5px;
      line-height: 1.35;
      font-variant-numeric: tabular-nums;
    }
    .doc-container {
      width: 100%;
      max-width: 100%;
      margin: 0 auto;
    }
    .header-box {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-bottom: 8px;
      border-bottom: 2.5px solid #0f172a;
      margin-bottom: 8px;
    }
    .logo-container {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .logo-container img {
      max-height: 52px;
      max-width: 160px;
      object-fit: contain;
    }
    .empresa-info {
      text-align: right;
      font-size: 8.5px;
      color: #334155;
      line-height: 1.3;
    }
    .empresa-nome {
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
      letter-spacing: -0.3px;
      text-transform: uppercase;
      margin-bottom: 1px;
    }
    .empresa-sub {
      font-weight: 700;
      color: #ea580c;
      font-size: 9.5px;
      margin-bottom: 2px;
    }
    .title-banner {
      background: #0f172a;
      color: #fff;
      padding: 6px 12px;
      border-radius: 4px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 8px;
    }
    .title-banner h1 {
      margin: 0;
      font-size: 13px;
      font-weight: 800;
      letter-spacing: 0.5px;
      text-transform: uppercase;
    }
    .title-banner .doc-meta {
      font-size: 9px;
      font-weight: 600;
      color: #cbd5e1;
      text-align: right;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 5px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: 6px 8px;
      margin-bottom: 8px;
    }
    .meta-cell {
      display: flex;
      flex-direction: column;
    }
    .meta-label {
      font-size: 7.5px;
      font-weight: 700;
      color: #64748b;
      text-transform: uppercase;
      margin-bottom: 1px;
    }
    .meta-value {
      font-size: 9.5px;
      font-weight: 600;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .summary-grid {
      display: grid;
      grid-template-columns: 1.4fr 1fr 1fr;
      gap: 6px;
      margin-bottom: 8px;
    }
    .summary-card {
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: 6px 10px;
      background: #fff;
    }
    .summary-card.highlight {
      background: #f0fdf4;
      border-color: #86efac;
    }
    .summary-label {
      font-size: 8px;
      font-weight: 700;
      text-transform: uppercase;
      color: #475569;
      margin-bottom: 2px;
    }
    .summary-val {
      font-size: 15px;
      font-weight: 800;
      color: #0f172a;
      line-height: 1.1;
    }
    .summary-val.green {
      color: #15803d;
    }
    .summary-sub {
      font-size: 7.5px;
      color: #64748b;
      margin-top: 2px;
      font-weight: 500;
    }
    .section-title {
      font-size: 10px;
      font-weight: 800;
      text-transform: uppercase;
      color: #0f172a;
      margin: 8px 0 4px 0;
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1.5px solid #cbd5e1;
      padding-bottom: 2px;
    }
    .section-title span {
      font-size: 8.5px;
      font-weight: 600;
      color: #64748b;
      text-transform: none;
    }
    table.data-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 8px;
      font-size: 8.5px;
    }
    table.data-table th {
      background: #1e293b;
      color: #ffffff;
      padding: 4px 5px;
      text-align: left;
      font-size: 8px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.3px;
      border: 1px solid #1e293b;
    }
    table.data-table td {
      padding: 4px 5px;
      border: 1px solid #cbd5e1;
      color: #0f172a;
      vertical-align: middle;
    }
    table.data-table tr:nth-child(even) td {
      background: #f8fafc;
    }
    .col-idx { width: 22px; text-align: center; font-weight: bold; }
    .col-code { width: 68px; font-family: monospace; font-size: 8.5px; font-weight: bold; color: #0284c7; white-space: nowrap; }
    .col-desc { font-weight: 600; }
    .col-marca { width: 75px; color: #475569; }
    .col-qtd { width: 50px; text-align: center; font-weight: bold; white-space: nowrap; }
    .col-emb { width: 58px; color: #64748b; font-size: 8px; }
    .col-forn { width: 120px; font-weight: 600; }
    .col-unit { width: 64px; text-align: right; white-space: nowrap; }
    .col-desc-pct { width: 40px; text-align: center; color: #dc2626; font-size: 8px; white-space: nowrap; }
    .col-imposto { width: 66px; text-align: right; color: #b45309; font-size: 7.8px; font-weight: 700; white-space: nowrap; }
    .col-subtotal { width: 74px; text-align: right; font-weight: 800; color: #0f172a; white-space: nowrap; }
    .col-prazo { width: 44px; text-align: center; font-size: 8px; white-space: nowrap; }

    table.forn-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 8px;
      font-size: 8.5px;
    }
    table.forn-table th {
      background: #334155;
      color: #ffffff;
      padding: 3px 5px;
      font-size: 7.5px;
      font-weight: 700;
      text-transform: uppercase;
      border: 1px solid #334155;
    }
    table.forn-table td {
      padding: 3px 5px;
      border: 1px solid #cbd5e1;
      color: #0f172a;
    }
    .justificativa-box {
      background: #f8fafc;
      border-left: 3px solid #0284c7;
      padding: 5px 8px;
      margin-bottom: 8px;
      font-size: 8px;
      color: #334155;
      line-height: 1.3;
    }
    .justificativa-box strong {
      color: #0f172a;
    }
    .signatures-box {
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: 8px 10px;
      background: #fff;
      margin-top: 6px;
    }
    .signatures-title {
      font-size: 8.5px;
      font-weight: 800;
      color: #0f172a;
      text-transform: uppercase;
      text-align: center;
      margin-bottom: 8px;
      letter-spacing: 0.5px;
    }
    .signatures-grid {
      display: grid;
      grid-template-columns: 1fr 1.3fr;
      gap: 30px;
    }
    .signature-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
    }
    .signature-line {
      width: 100%;
      border-bottom: 1px solid #475569;
      height: 30px;
      margin-bottom: 4px;
    }
    .signature-name {
      font-size: 8.5px;
      font-weight: 700;
      color: #0f172a;
    }
    .signature-role {
      font-size: 7.5px;
      color: #64748b;
      margin-bottom: 2px;
    }
    .signature-date {
      font-size: 7.5px;
      color: #475569;
      font-weight: 600;
    }
    .decision-boxes {
      display: flex;
      justify-content: center;
      gap: 8px;
      font-size: 8px;
      font-weight: bold;
      color: #0f172a;
      margin-bottom: 2px;
    }
    .footer-audit {
      margin-top: 8px;
      padding-top: 4px;
      border-top: 1px dashed #cbd5e1;
      display: flex;
      justify-content: space-between;
      font-size: 7.5px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <div class="doc-container">
    <div class="header-box">
      <div class="logo-container">
        <img src="${logoYamaguchi}" alt="Logo Kazunori Yamaguchi" onerror="this.style.display='none'" />
      </div>
      <div class="empresa-info">
        <div class="empresa-nome">KAZUNORI YAMAGUCHI</div>
        <div class="empresa-sub">Complexo Industrial Agroavícola • Yamaves</div>
        <div><strong>CPF:</strong> 042.033.722-91 &nbsp;|&nbsp; <strong>Inscrição Estadual:</strong> 151832340</div>
        <div>Rodovia PA-140, KM 19, S/N - Zona Rural • Santo Antônio do Tauá - PA • CEP: 68786-000</div>
        <div>Telefone: (91) 3775-1499 &nbsp;|&nbsp; Departamento de Suprimentos & Almoxarifado Central</div>
      </div>
    </div>

    <div class="title-banner">
      <div>
        <h1>PARECER DE COTAÇÃO & AUTORIZAÇÃO DE FORNECIMENTO</h1>
        <div style="font-size: 8.5px; color: #94a3b8; font-weight: normal; margin-top: 1px;">Documento Oficial para Deliberação e Aprovação da Diretoria</div>
      </div>
      <div class="doc-meta">
        <div>PROTOCOLO: REQ #${numReq}</div>
        <div>EMISSÃO: ${dataHoraAtual}</div>
      </div>
    </div>

    <div class="meta-grid">
      <div class="meta-cell">
        <span class="meta-label">Ordem de Serviço (O.S.)</span>
        <span class="meta-value">${osNumero !== 'N/A' ? `O.S. #${osNumero}` : 'Almoxarifado / Estoque'}</span>
      </div>
      <div class="meta-cell">
        <span class="meta-label">Solicitante Responsável</span>
        <span class="meta-value">${req.solicitante || 'Almoxarifado Central'}</span>
      </div>
      <div class="meta-cell">
        <span class="meta-label">Centro de Custo / Setor</span>
        <span class="meta-value">${req.departamento || req.setor || 'Oficina / Manutenção Industrial'}</span>
      </div>
      <div class="meta-cell">
        <span class="meta-label">Categoria de Compra</span>
        <span class="meta-value">${req.categoriaCompra || 'Material de Consumo e Peças'}</span>
      </div>
    </div>

    <div class="summary-grid">
      <div class="summary-card highlight">
        <div class="summary-label">Total do Investimento Aprovado</div>
        <div class="summary-val green">${formatMoeda(totalInvestimentoAprovado)}</div>
        <div class="summary-sub">
          ${temEncargosParecer
            ? `${totalDescontosGeral > 0 ? `Bruto: ${formatMoeda(totalProdutosBrutoGeral)} | Desc: -${formatMoeda(totalDescontosGeral)} | ` : ''}Produtos: ${formatMoeda(totalProdutosGeral)} | Impostos: ${formatMoeda(totalImpostosGeral)} | Frete: ${formatMoeda(totalFreteGeral)}`
            : 'Montante consolidado após negociação de descontos e pacotes'}
        </div>
      </div>
      <div class="summary-card">
        <div class="summary-label">Cobertura da Requisição</div>
        <div class="summary-val">${totalItensAprovados} de ${totalItensRequisicao} itens (${taxaCobertura}%)</div>
        <div class="summary-sub">${totalItensAprovados === totalItensRequisicao ? 'Atendimento integral de 100% dos itens' : `${totalItensRequisicao - totalItensAprovados} item(ns) pendente(s)`}</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">Fornecedores Contemplados</div>
        <div class="summary-val">${listaFornecedoresVencedores.length} Fornecedor(es)</div>
        <div class="summary-sub">Prazo Máximo de Entrega do Lote: ${maiorPrazoGeral > 0 ? `${maiorPrazoGeral} dias` : 'Pronta entrega'}</div>
      </div>
    </div>

    <div class="section-title">
      Relação Detalhada de Materiais & Vencedores por Item
      <span>${itensProcessados.length} item(ns) analisado(s)</span>
    </div>

    <table class="data-table">
      <thead>
        <tr>
          <th class="col-idx">#</th>
          <th class="col-code">CÓD. OMIE</th>
          <th class="col-desc">DESCRIÇÃO DO PRODUTO / ESPECIFICAÇÃO</th>
          <th class="col-marca">MARCA</th>
          <th class="col-qtd">QTD</th>
          <th class="col-emb">EMBALAGEM</th>
          <th class="col-forn">FORNECEDOR VENCEDOR</th>
          <th class="col-unit">R$ UNIT.</th>
          <th class="col-desc-pct">DESC.</th>
          <th class="col-imposto">IMPOSTO</th>
          <th class="col-subtotal">R$ SUBTOTAL</th>
          <th class="col-prazo">PRAZO</th>
        </tr>
      </thead>
      <tbody>
        ${itensProcessados.map(it => {
          const impTxt = it.imposto > 0
            ? [
                it.valorIpi > 0 ? `IPI: ${formatMoeda(it.valorIpi)}` : '',
                it.valorSt > 0 ? `ST: ${formatMoeda(it.valorSt)}` : ''
              ].filter(Boolean).join('<br/>')
            : '<span style="color: #94a3b8; font-weight: 400;">-</span>';
          return `
          <tr>
            <td class="col-idx">${it.idx}</td>
            <td class="col-code">${it.codigo}</td>
            <td class="col-desc">${it.descricao}</td>
            <td class="col-marca">${it.marca}</td>
            <td class="col-qtd">${formatarQuantidadeComUnidade(it.quantidade, it.unidade)}</td>
            <td class="col-emb">${it.embalagem}</td>
            <td class="col-forn">${it.fornecedorNome}</td>
            <td class="col-unit">${it.valorUnit > 0 ? formatMoeda(it.valorUnit) : '-'}</td>
            <td class="col-desc-pct">${it.desconto}</td>
            <td class="col-imposto">${impTxt}</td>
            <td class="col-subtotal">${it.subtotal > 0 ? formatMoeda(it.subtotal) : '-'}</td>
            <td class="col-prazo">${it.prazo}</td>
          </tr>
        `;
        }).join('')}
      </tbody>
      <tfoot>
        ${temEncargosParecer ? `
          ${totalDescontosGeral > 0 ? `
            <tr style="background: #f8fafc;">
              <td colspan="10" style="text-align: right; padding: 4px 6px; font-size: 8.5px; color: #475569; font-weight: 700;">Produtos Brutos:</td>
              <td class="col-subtotal" style="font-size: 9px;">${formatMoeda(totalProdutosBrutoGeral)}</td>
              <td></td>
            </tr>
            <tr style="background: #f0fdf4;">
              <td colspan="10" style="text-align: right; padding: 4px 6px; font-size: 8.5px; color: #15803d; font-weight: 700;">Descontos Obtidos (Itens / Geral):</td>
              <td class="col-subtotal" style="font-size: 9px; color: #15803d;">-${formatMoeda(totalDescontosGeral)}</td>
              <td></td>
            </tr>
          ` : ''}
          <tr style="background: #f8fafc;">
            <td colspan="10" style="text-align: right; padding: 4px 6px; font-size: 8.5px; color: #475569; font-weight: 700;">Subtotal Produtos:</td>
            <td class="col-subtotal" style="font-size: 9px;">${formatMoeda(totalProdutosGeral)}</td>
            <td></td>
          </tr>
          <tr style="background: #f8fafc;">
            <td colspan="10" style="text-align: right; padding: 4px 6px; font-size: 8.5px; color: #b45309; font-weight: 700;">Impostos (IPI/ST):</td>
            <td class="col-subtotal" style="font-size: 9px; color: #b45309;">${formatMoeda(totalImpostosGeral)}</td>
            <td></td>
          </tr>
          ${totalFreteGeral > 0 ? `
            <tr style="background: #f8fafc;">
              <td colspan="10" style="text-align: right; padding: 4px 6px; font-size: 8.5px; color: #0284c7; font-weight: 700;">Frete:</td>
              <td class="col-subtotal" style="font-size: 9px; color: #0284c7;">${formatMoeda(totalFreteGeral)}</td>
              <td></td>
            </tr>
          ` : ''}
        ` : ''}
        <tr style="background: #f1f5f9; font-weight: bold;">
          <td colspan="10" style="text-align: right; padding: 6px; font-size: 9.5px; text-transform: uppercase;">
            Investimento Total Geral${temEncargosParecer ? ` (Produtos${totalDescontosGeral > 0 ? ' líquidos' : ''} + Impostos${totalFreteGeral > 0 ? ' + Frete' : ''})` : ''}:
          </td>
          <td class="col-subtotal" style="font-size: 10px; color: #15803d; border-top: 2px solid #0f172a;">${formatMoeda(totalInvestimentoAprovado)}</td>
          <td style="text-align: center; font-size: 8px;">${maiorPrazoGeral > 0 ? `≤ ${maiorPrazoGeral}d` : '-'}</td>
        </tr>
      </tfoot>
    </table>

    ${listaFornecedoresVencedores.length > 0 ? `
      <div class="section-title page-break-avoid">
        Distribuição de Faturamento por Fornecedor (Pedidos a Emitir no ERP Omie)
      </div>
      <table class="forn-table page-break-avoid">
        <thead>
          <tr>
            <th style="text-align: left;" width="26%">RAZÃO SOCIAL / FORNECEDOR</th>
            <th style="text-align: left;" width="15%">CNPJ / CPF</th>
            <th style="text-align: center;" width="7%">ITENS</th>
            <th style="text-align: center;" width="9%">PRAZO MÁX</th>
            <th style="text-align: center;" width="6%">DESC.</th>
            <th style="text-align: right;" width="11%">PRODUTOS</th>
            <th style="text-align: right;" width="9%">IMPOSTOS</th>
            <th style="text-align: right;" width="7%">FRETE</th>
            <th style="text-align: right;" width="10%">TOTAL A FATURAR</th>
          </tr>
        </thead>
        <tbody>
          ${listaFornecedoresVencedores.map(f => `
            <tr>
              <td><strong>${f.nome}</strong></td>
              <td>${f.cnpj}</td>
              <td style="text-align: center;">${f.qtdItens} item(ns)</td>
              <td style="text-align: center;">${f.prazoMax > 0 ? `${f.prazoMax} dias` : 'Pronta entrega'}</td>
              <td style="text-align: center; color: #15803d; font-weight: 700;">${f.totalDescontosFornecedor > 0
                ? (f.descontoGlobalConfig?.valor > 0
                    ? `-${formatMoeda(f.totalDescontosFornecedor)} (${f.descontoGlobalConfig.tipo === 'valor' ? 'Glob R$' : `${f.descontoGlobalConfig.valor}%`})`
                    : `-${formatMoeda(f.totalDescontosFornecedor)}`)
                : '-'}</td>
              <td style="text-align: right;">${formatMoeda(f.totalProdutos)}</td>
              <td style="text-align: right; color: ${f.totalImpostos > 0 ? '#b45309' : '#64748b'}; font-weight: ${f.totalImpostos > 0 ? '700' : '400'};">
                ${f.totalImpostos > 0 ? formatMoeda(f.totalImpostos) : '-'}
              </td>
              <td style="text-align: right; color: ${f.frete > 0 ? '#0284c7' : '#64748b'}; font-weight: ${f.frete > 0 ? '700' : '400'};">
                ${f.frete > 0 ? `${formatMoeda(f.frete)}${f.tipoFrete ? ` (${f.tipoFrete})` : ''}` : '-'}
              </td>
              <td style="text-align: right; font-weight: bold; color: #15803d;">
                ${formatMoeda(f.totalLiquido)}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    ` : ''}

    <div class="justificativa-box page-break-avoid">
      <strong>Parecer Técnico do Setor de Suprimentos:</strong> Declaramos que a presente tomada de preços foi realizada em conformidade com as diretrizes e normas operacionais da Kazunori Yamaguchi. Os fornecedores foram avaliados e selecionados priorizando qualidade técnica, marcas originais homologadas de primeira linha, prazos de entrega compatíveis com o cronograma da fábrica e a melhor economicidade global. Encaminha-se à consideração da Diretoria para homologação e autorização de emissão dos Pedidos de Compra.
      ${req.observacao ? `<br/><br/><strong>Observações Especiais do Comprador:</strong> ${req.observacao}` : ''}
    </div>

    <div class="signatures-box page-break-avoid">
      <div class="signatures-title">ALÇADAS DE APROVAÇÃO & GOVERNANÇA CORPORATIVA</div>
      <div class="signatures-grid">
        <div class="signature-col">
          <div class="signature-line"></div>
          <div class="signature-name">${(req.comprador || 'COMPRADOR / SUPRIMENTOS').toUpperCase()}</div>
          <div class="signature-role">Parecer Técnico Comercial</div>
          <div class="signature-date">Data: ${new Date().toLocaleDateString('pt-BR')}</div>
        </div>
        <div class="signature-col signature-director">
          ${(() => {
      const isAutorizado = req.status_aprovacao_diretoria === 'AUTORIZADO' || !!req.assinatura_diretoria;
      const isRejeitado = req.status_aprovacao_diretoria === 'REJEITADO';
      const assinaturaImg = req.assinatura_diretoria || opcoes.assinatura || (isAutorizado && typeof localStorage !== 'undefined' ? localStorage.getItem('assinatura_diretoria') : null);
      const nomeAprovador = req.diretor_aprovador || req.diretorAprovador || opcoes.nomeDiretor || (isAutorizado && typeof localStorage !== 'undefined' ? localStorage.getItem('nome_diretor_aprovador') : '') || 'Kazunori Yamaguchi';
      const dataAprov = req.data_aprovacao_diretoria || req.dataDeliberacao;
      const dataAprovTexto = dataAprov ? new Date(dataAprov).toLocaleString('pt-BR') : new Date().toLocaleDateString('pt-BR');

      return `
              <div class="decision-boxes">
                <span style="${isAutorizado ? 'color: #15803d; font-weight: 800; background: #dcfce7; padding: 1px 5px; border-radius: 3px;' : ''}">
                  ${isAutorizado ? '[X] APROVADO' : '[&nbsp;&nbsp;] APROVADO'}
                </span>
                <span style="${isRejeitado ? 'color: #b91c1c; font-weight: 800; background: #fee2e2; padding: 1px 5px; border-radius: 3px;' : 'color: #94a3b8;'}">
                  ${isRejeitado ? '[X] REPROVADO' : '[&nbsp;&nbsp;] REPROVADO'}
                </span>
                <span style="color: #94a3b8;">[&nbsp;&nbsp;] REVISAR</span>
              </div>
              <div class="signature-line" style="position: relative; display: flex; align-items: flex-end; justify-content: center; height: 38px;">
                ${assinaturaImg ? `<img src="${assinaturaImg}" alt="Assinatura da Diretoria" style="max-height: 48px; max-width: 180px; object-fit: contain; margin-bottom: -2px;" />` : ''}
              </div>
              <div class="signature-name">${nomeAprovador.toUpperCase()}</div>
              <div class="signature-role">DIRETORIA EXECUTIVA / PRESIDÊNCIA</div>
              <div class="signature-date">${isAutorizado ? `Homologado eletronicamente em ${dataAprovTexto}` : 'Data: ____/____/2026'}</div>
            `;
    })()}
        </div>
      </div>
    </div>

    <div class="footer-audit page-break-avoid">
      <div>Autenticação Eletrônica: YAMA-COT-${numReq}-${Date.now().toString(36).toUpperCase()} • Sistema Almoxarifado Central Yamaves</div>
      <div>Documento para uso interno • Folha 1 de 1</div>
    </div>
  </div>

  <script>
    window.addEventListener('load', function() {
      setTimeout(function() {
        window.focus();
        window.print();
      }, 350);
    });
  </script>
</body>
</html>`);

  printWindow.document.close();
}
