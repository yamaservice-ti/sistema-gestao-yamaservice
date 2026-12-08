import express from 'express';
import { getJsonData, saveJsonData } from '../services/jsonDbService.js';
import getDb from '../config/database.js';

const router = express.Router();

// Rota para Mapeamento Fiscal (Entrada de Estoque -> Salvar Mapeamento)
router.post('/receber-nota/:id', async (req, res) => {
  try {
    const reqId = req.params.id;
    const { mapeamentoItens } = req.body;

    const db = await getDb();
    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [reqId]);
    
    if (!row) return res.status(404).json({ message: 'Not found' });
    
    let requisicao = {};
    try { requisicao = JSON.parse(row.dados_json || '{}'); } catch { /* erro ignorado */ }

    if (requisicao.eh_combustivel === true) {
      return res.status(400).json({
        message: 'Requisições de combustível seguem exclusivamente pelo módulo de Recebimento de Combustível e não podem entrar em pedidos_pendentes.'
      });
    }

    requisicao.mapeamento_nfe = mapeamentoItens;
    requisicao.mapeamento_concluido = true;

    let nota = requisicao.pedidos_omie?.find(p => p.nota_fiscal_vinculada)?.nota_fiscal_vinculada || requisicao.nota_fiscal_vinculada;
    const pedidosLista = Array.isArray(requisicao.pedidos_omie) ? requisicao.pedidos_omie : [];

    // Consolida todos os itens de todos os pedidos da requisição (suporte integral a Compra Mista)
    const itensConsolidados = (() => {
      if (pedidosLista.length > 0) {
        const acumulados = [];
        pedidosLista.forEach(p => {
          const lista = p.nota_fiscal_vinculada?.itens || p.itens || [];
          lista.forEach(it => acumulados.push(it));
        });
        if (acumulados.length > 0) return acumulados;
      }
      return nota?.itens || (requisicao.itens || []).filter(i => !i?.oculto && !i?.oculto_orcamento);
    })();

    const valorTotalConsolidado = pedidosLista.length > 1
      ? pedidosLista.reduce((acc, p) => acc + Number(p.nota_fiscal_vinculada?.valorTotal || p.valorTotal || 0), 0)
      : Number(nota?.valorTotal || pedidosLista[0]?.valorTotal || requisicao.valor || 0);

    if (!nota) {
      const pedido = pedidosLista[0];
      const chaveBruta = requisicao.chaveNfe || pedido?.chaveNfe || '';
      const chaveLimpa = chaveBruta && !chaveBruta.startsWith('352609') ? chaveBruta : '';
      nota = {
        chaveAcesso: chaveLimpa,
        numeroNF: requisicao.nota_fiscal || pedido?.numeroNF || '',
        emitente: {
          nome: requisicao.solicitante || 'Fornecedor',
          cnpj_cpf: 'Não informado'
        },
        dataEmissao: new Date().toISOString(),
        valorTotal: valorTotalConsolidado,
        itens: itensConsolidados.map(i => ({
          codigo: i.codigo || i.codigo_item || 'PRD001',
          descricao: i.descricao || 'Item do Pedido',
          unidade: i.unidade || 'UN',
          quantidade: Number(i.quantidade) || 1,
          valorUnitario: Number(i.valorUnitario || i.valor_unitario) || 0,
          valorTotal: (Number(i.quantidade) || 1) * (Number(i.valorUnitario || i.valor_unitario) || 0)
        }))
      };
      if (pedido) pedido.nota_fiscal_vinculada = nota;
      requisicao.nota_fiscal_vinculada = nota;
    }

    // Cria a Ordem de Recebimento Físico para o Almoxarifado
    let pendentes = await getJsonData('pedidos_pendentes') || [];

    // Remove se já existir um recebimento pendente para essa requisição
    pendentes = pendentes.filter(p => p.requisicaoOrigemId !== reqId);

    const itensParaReceber = [];
    const catNorm = String(requisicao.categoriaCompra || '').trim();
    const isRequisicaoUsoConsumo = catNorm === 'Compra de Material Para Uso e Consumo';

    const listaItensNota = itensConsolidados.length > 0 ? itensConsolidados : (nota.itens || []);

    for (let idx = 0; idx < listaItensNota.length; idx++) {
      const item = listaItensNota[idx];
      const codBruto = item.codigo || item.codigo_item || '';
      const codReal = (codBruto && codBruto !== 'PRD001') ? codBruto : '';
      const itemKey = item.itemKey || codReal || `ITEM_${idx + 1}`;
      const mapping = (codReal && mapeamentoItens?.[codReal])
        || (codBruto && mapeamentoItens?.[codBruto])
        || (itemKey && mapeamentoItens?.[itemKey])
        || mapeamentoItens?.[`ITEM_${idx + 1}`]
        || null;
      const isItemConsumo = isRequisicaoUsoConsumo
        ? true
        : (mapping ? mapping === 'ignorar' : Boolean(item.isUsoConsumo));

      let finalCode = mapping && mapping !== 'ignorar' ? mapping : (codReal || codBruto || `ITEM_${itensParaReceber.length + 1}`);
      let finalDesc = item.descricao;

      if (mapping && mapping.startsWith('NOVO:')) {
        if (codReal && String(codReal).startsWith('PRD')) {
          finalCode = codReal;
        } else {
          finalCode = 'NEW-' + Date.now().toString().substring(8) + Math.floor(Math.random() * 100) + '-' + idx;
        }
        finalDesc = mapping.substring(5).trim() || item.descricao;
      }

      itensParaReceber.push({
        codigo: finalCode,
        codigoNfeOriginal: codReal || codBruto || '',
        itemKey,
        descricao: finalDesc,
        unidade: item.unidade || 'UN',
        quantidadeEsperada: Number(item.quantidade) || 1,
        quantidadeRecebida: 0,
        valorUnitario: Number(item.valorUnitario || item.valor_unitario || 0),
        isUsoConsumo: Boolean(isItemConsumo),
        ignorarEstoque: Boolean(isItemConsumo)
      });
    }

    if (itensParaReceber.length > 0) {
      const isPedidoConsumoDireto = isRequisicaoUsoConsumo || itensParaReceber.every(it => it.isUsoConsumo);

      pendentes.push({
        id: `REC-${reqId}`,
        requisicaoOrigemId: reqId,
        fornecedor: nota.emitente?.nome || requisicao.fornecedor || requisicao.solicitante,
        solicitante: requisicao.solicitante || requisicao.criadoPor || 'Solicitante Direto',
        departamento: requisicao.departamento || requisicao.centroCusto || requisicao.setor || 'Almoxarifado',
        projetoDestino: requisicao.projetoDestino || requisicao.projeto || requisicao.numeroOS || '',
        categoriaCompra: requisicao.categoriaCompra || (isPedidoConsumoDireto ? 'Compra de Material Para Uso e Consumo' : 'Reposição de Estoque'),
        isUsoConsumo: isPedidoConsumoDireto,
        observacao: requisicao.observacoes || requisicao.justificativa || requisicao.obs || '',
        dataEmissao: new Date().toISOString(),
        status: 'Aguardando Recebimento',
        numeroNfe: nota.numero || nota.numeroNF || requisicao.nota_fiscal || '',
        numeroNF: nota.numero || nota.numeroNF || requisicao.nota_fiscal || '',
        chaveNfe: nota.chaveAcesso || requisicao.nota_fiscal_vinculada?.chaveAcesso || requisicao.chaveNfe || '',
        valorTotal: valorTotalConsolidado || Number(nota.valorTotal || requisicao.valor || 0),
        itens: itensParaReceber
      });
      await saveJsonData('pedidos_pendentes', pendentes);
    }

    if (db.driver === 'mysql') {
      await db.run(`UPDATE requisicoes SET dados_json = ?, atualizado_em = NOW() WHERE id = ?`, [JSON.stringify(requisicao), reqId]);
    } else {
      await db.run(`UPDATE requisicoes SET dados_json = ?, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`, [JSON.stringify(requisicao), reqId]);
    }

    try {
      const io = req.app.get('io');
      if (io) {
        io.emit('novo_pedido_recebimento', {
          id: `REC-${reqId}`,
          fornecedor: nota?.emitente?.nome || requisicao.solicitante,
          mensagem: 'Nova mercadoria despachada para recebimento físico no Almoxarifado!'
        });
        io.emit('pedidos_pendentes_atualizados');
      }
    } catch (errIo) {
      console.warn('Erro ao emitir socket de recebimento:', errIo.message);
    }

    res.json({ message: 'Mapeamento salvo. Aguardando Almoxarifado.' });

  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
