import getDb from '../../config/database.js';
import omieNotaEntradaService from '../../services/omieNotaEntradaService.js';
import sefazDfeService from '../../services/sefazDfeService.js';

let syncOmieEmAndamento = false;
let syncSefazEmAndamento = false;

function dbRowToReq(row) {
  if (!row) return null;
  let dados = {};
  try {
    dados = JSON.parse(row.dados_json || '{}');
  } catch { /* erro ignorado */ }
  return {
    ...dados,
    id: row.id,
    codigo_os: row.codigo_os,
    solicitante: row.solicitante,
    status_compras: row.status_compras,
    prioridade: row.prioridade,
    atualizado_em: row.atualizado_em
  };
}

const limparDoc = (doc) => String(doc || '').replace(/\D/g, '');

function emitirAtualizacaoFiscal(io) {
  if (!io) return;
  try {
    io.emit('notas_fiscais_atualizadas');
    io.emit('pedidos_pendentes_atualizados');
  } catch (err) {
    console.warn('[RECEBIMENTO FISCAL] Aviso ao emitir eventos Socket.IO:', err.message);
  }
}

/**
 * Sincroniza notas de entrada e recebimentos DFe da Omie e vincula às requisições pendentes.
 * Protegido por trava em memória para evitar execução simultânea (cron + botão manual).
 */
export async function sincronizarNotasOmie({ io = null, origem = 'manual' } = {}) {
  if (syncOmieEmAndamento) {
    return {
      statusCode: 409,
      payload: {
        erro: true,
        emAndamento: true,
        mensagem: 'Já existe uma sincronização com a Omie em andamento. Aguarde alguns segundos e tente novamente.'
      }
    };
  }

  syncOmieEmAndamento = true;
  try {
    console.log(`\n[RECEBIMENTO FISCAL] Buscando notas de entrada e recebimentos DFe na Omie (origem: ${origem})...`);
    const resOmie = await omieNotaEntradaService.listarNotasEntradaOmie(1, 50);
    if (resOmie.erro) {
      if (resOmie.mensagem && resOmie.mensagem.includes('Não existem registros')) {
        resOmie.dados = { notas_entrada: [] };
        resOmie.erro = false;
      } else {
        return {
          statusCode: 400,
          payload: { erro: true, mensagem: resOmie.mensagem || 'Falha ao consultar Omie' }
        };
      }
    }

    const notasOmie = resOmie.dados?.com_notas_entradas || resOmie.dados?.notas_entrada || [];

    // Busca também as últimas NF-es na esteira oficial de Recebimento de NF-e (ListarRecebimentos)
    let recebimentosDfe = [];
    try {
      const resPag1 = await omieNotaEntradaService.listarRecebimentosNFeOmie({ nPagina: 1, nRegistrosPorPagina: 50 });
      const totalPaginas = Number(resPag1.dados?.nTotalPaginas || 1);
      const paginasParaBuscar = [];
      if (totalPaginas > 1) {
        if (totalPaginas > 2) paginasParaBuscar.push(totalPaginas - 1);
        paginasParaBuscar.push(totalPaginas);
      } else {
        paginasParaBuscar.push(1);
      }

      for (const p of paginasParaBuscar) {
        const resP = (p === 1 && totalPaginas === 1)
          ? resPag1
          : await omieNotaEntradaService.listarRecebimentosNFeOmie({ nPagina: p, nRegistrosPorPagina: 50 });
        if (Array.isArray(resP.dados?.recebimentos)) {
          recebimentosDfe.push(...resP.dados.recebimentos);
        }
      }
    } catch (eRcb) {
      console.warn('[RECEBIMENTO FISCAL] Aviso ao listar recebimentos DFe na sincronização:', eRcb.message);
    }

    const db = await getDb();
    const rows = await db.all(`SELECT * FROM requisicoes ORDER BY atualizado_em DESC`);
    const todas = rows.map(dbRowToReq).filter(Boolean);

    let vinculadasCount = 0;

    // 1. Vincula a partir dos recebimentos DFe da SEFAZ/Omie (possuem chave de 44 dígitos oficial)
    for (const rcb of recebimentosDfe) {
      const cab = rcb.cabec || {};
      const chaveAcesso = String(cab.cChaveNFe || cab.cChaveNfe || '').replace(/\D/g, '');
      const nCodFor = cab.nIdFornecedor;
      const cnpjFor = limparDoc(cab.cCNPJ_CPF);
      const numeroNF = String(cab.cNumeroNFe || '').replace(/^0+/, '');
      const valorNfe = Number(cab.nValorNFe || 0);

      if (!chaveAcesso) continue;

      const pedidoMatch = todas.find(r => {
        if (r.status_compras === 'finalizado') return false;
        const fornId = r.pedidos_omie?.[0]?.fornecedorId || r.fornecedorEscolhidoId;
        const fornCnpj = limparDoc(r.pedidos_omie?.[0]?.cnpj || r.fornecedorEscolhidoCnpj || r.cnpj_fornecedor);
        const valPedido = Number(r.pedidos_omie?.[0]?.valorTotal || r.valor || 0);
        const mesmoFornecedor = (nCodFor && String(fornId) === String(nCodFor)) || (cnpjFor && fornCnpj === cnpjFor);
        const mesmaChave = r.nota_fiscal_vinculada?.chaveAcesso === chaveAcesso || r.chaveNfe === chaveAcesso;
        const mesmoValor = valPedido > 0 && Math.abs(valPedido - valorNfe) < 0.05;
        const idNaObs = cab.cObservacao && String(cab.cObservacao).includes(String(r.id).slice(-6));
        return mesmaChave || idNaObs || (mesmoFornecedor && mesmoValor && (!r.chaveNfe || String(r.chaveNfe).length !== 44));
      });

      if (pedidoMatch) {
        const rowOriginal = rows.find(rw => String(rw.id) === String(pedidoMatch.id));
        let dadosJson = {};
        try { dadosJson = JSON.parse(rowOriginal?.dados_json || '{}'); } catch { /* erro ignorado */ }

        const isConcluidoNaOmie = cab.cRecebido === 'S' || cab.cEtapa === '80';

        dadosJson.chaveNfe = chaveAcesso;
        dadosJson.numeroNF = numeroNF || dadosJson.numeroNF;
        dadosJson.nota_fiscal = numeroNF || dadosJson.nota_fiscal;
        dadosJson.nota_fiscal_vinculada = {
          ...(dadosJson.nota_fiscal_vinculada || {}),
          chaveAcesso,
          numeroNF: numeroNF || cab.cNumeroNFe,
          serie: cab.cSerieNFe || '1',
          nIdReceb: cab.nIdReceb,
          valorTotal: valorNfe || dadosJson.nota_fiscal_vinculada?.valorTotal || 0,
          status_omie: isConcluidoNaOmie ? 'concluido' : (dadosJson.nota_fiscal_vinculada?.status_omie || 'pendente'),
          emitente: {
            ...(dadosJson.nota_fiscal_vinculada?.emitente || {}),
            codigo_cliente_omie: nCodFor,
            cnpj_cpf: cab.cCNPJ_CPF,
            nome: cab.cRazaoSocial || cab.cNome || 'Fornecedor Omie'
          }
        };

        if (Array.isArray(dadosJson.pedidos_omie)) {
          dadosJson.pedidos_omie = dadosJson.pedidos_omie.map(p => ({
            ...p,
            nota_fiscal_vinculada: {
              ...(p.nota_fiscal_vinculada || {}),
              chaveAcesso,
              numeroNF: numeroNF || cab.cNumeroNFe,
              serie: cab.cSerieNFe || '1',
              nIdReceb: cab.nIdReceb,
              status_omie: isConcluidoNaOmie ? 'concluido' : (p.nota_fiscal_vinculada?.status_omie || 'pendente')
            }
          }));
        }

        const isAguardandoCombustivel =
          rowOriginal.status_compras === 'aguardando_combustivel' ||
          dadosJson.status_compras === 'aguardando_combustivel' ||
          (dadosJson.eh_combustivel === true && !dadosJson.dataRecebimentoFisico && !dadosJson.recebimentoFisico);
        const novoStatusCompras = (isConcluidoNaOmie && !isAguardandoCombustivel) ? 'finalizado' : rowOriginal.status_compras;

        await db.run(
          `UPDATE requisicoes SET status_compras = ?, dados_json = ?, atualizado_em = NOW() WHERE id = ?`,
          [novoStatusCompras, JSON.stringify(dadosJson), pedidoMatch.id]
        );
        vinculadasCount++;
      }
    }

    // 2. Vincula a partir das Notas de Entrada
    for (const nota of notasOmie) {
      const chaveAcesso = String(nota.cChaveNfe || '').replace(/\D/g, '');
      const nCodFor = nota.nCodFor;
      const numeroNF = String(nota.cNumeroNota || nota.nNumeroNF || '');

      const pedidoMatch = todas.find(r => {
        if (r.nota_fiscal_concluida_omie) return false;
        const fornId = r.pedidos_omie?.[0]?.fornecedorId || r.fornecedorEscolhidoId;
        const mesmoFornecedor = String(fornId) === String(nCodFor);
        const mesmaChave = r.nota_fiscal_vinculada?.chaveAcesso === chaveAcesso;
        return mesmaChave || (mesmoFornecedor && !r.nota_fiscal_vinculada);
      });

      if (pedidoMatch) {
        const rowOriginal = rows.find(rw => String(rw.id) === String(pedidoMatch.id));
        let dadosJson = {};
        try { dadosJson = JSON.parse(rowOriginal?.dados_json || '{}'); } catch { /* erro ignorado */ }

        dadosJson.nota_fiscal_vinculada = {
          chaveAcesso: chaveAcesso || dadosJson.chaveNfe || `OMIE-${numeroNF}`,
          numeroNF: numeroNF,
          serie: nota.cSerie || '1',
          dataEmissao: nota.dDtEmissao || new Date().toISOString(),
          valorTotal: Number(nota.nValorTotal || 0),
          nCodNotaEnt: nota.nCodNotaEnt,
          emitente: {
            codigo_cliente_omie: nCodFor,
            nome: nota.cRazaoSocial || 'Fornecedor Omie'
          },
          itens: (nota.itens || []).map(i => ({
            codigo: i.cCodProd || 'PRD',
            descricao: i.cDescricao || 'Item Omie',
            quantidade: Number(i.nQtde || 1),
            valorUnitario: Number(i.nValUnit || 0),
            valorTotal: Number(i.nValTotal || 0)
          })),
          parcelas: (nota.parcelas || []).map(p => ({
            nParcela: p.nParcela || 1,
            nNumTitulo: p.nNumTitulo || `${numeroNF}/${p.nParcela || 1}`,
            dDtVenc: p.dDtVenc,
            nValor: Number(p.nValor || 0)
          }))
        };

        const novoJsonStr = JSON.stringify(dadosJson);
        await db.run(
          `UPDATE requisicoes SET dados_json = ?, atualizado_em = NOW() WHERE id = ?`,
          [novoJsonStr, pedidoMatch.id]
        );
        vinculadasCount++;
      }
    }

    const totalConsultadas = notasOmie.length + recebimentosDfe.length;
    console.log(`[RECEBIMENTO FISCAL] Omie lida com sucesso! Foram encontradas ${totalConsultadas} nota(s)/recebimento(s) e vinculadas ${vinculadasCount}.`);

    emitirAtualizacaoFiscal(io);

    return {
      statusCode: 200,
      payload: {
        erro: false,
        mensagem: `Sincronização concluída com sucesso! ${totalConsultadas} notas consultadas na Omie, ${vinculadasCount} vinculadas.`,
        totalConsultadas,
        vinculadas: vinculadasCount
      }
    };
  } finally {
    syncOmieEmAndamento = false;
  }
}

/**
 * Consulta a SEFAZ Nacional (DFe) e vincula notas emitidas contra a empresa às requisições pendentes.
 * Protegido por trava em memória para evitar execução simultânea (cron + botão manual).
 */
export async function sincronizarNotasSefaz({ io = null, origem = 'manual' } = {}) {
  if (syncSefazEmAndamento) {
    return {
      statusCode: 409,
      payload: {
        erro: true,
        emAndamento: true,
        mensagem: 'Já existe uma sincronização com a SEFAZ em andamento. Aguarde alguns segundos e tente novamente.'
      }
    };
  }

  syncSefazEmAndamento = true;
  try {
    const config = await sefazDfeService.obterConfigCertificado();
    if (!config?.arquivo_caminho || !config?.senha) {
      return {
        statusCode: 400,
        payload: {
          erro: true,
          mensagem: 'Certificado Digital A1 da SEFAZ não configurado. Por favor, adicione o arquivo .pfx e a senha no modal de configuração.'
        }
      };
    }

    const doc = config.documento || config.cpf || config.cnpj || '04203372291';
    const tipoDoc = config.tipo === 'e-CNPJ' || doc.length === 14 ? 'CNPJ' : 'CPF';

    console.log(`[SEFAZ DFe] Sincronizacao (${origem}) disparada para ${tipoDoc} ${doc}...`);
    const resultado = await sefazDfeService.consultarDistribuicaoDFe({
      docConsulta: doc,
      tipoDoc
    });
    const todasNotas = resultado.notas || [];

    const db = await getDb();
    const rows = await db.all(`SELECT * FROM requisicoes ORDER BY atualizado_em DESC`);
    const todas = rows.map(dbRowToReq).filter(Boolean);

    let vinculadasCount = 0;

    for (const nota of todasNotas) {
      const chaveAcesso = String(nota.chaveAcesso || '').replace(/\D/g, '');
      const cnpjEmit = String(nota.emitente?.cnpj_cpf || '').replace(/\D/g, '');
      const numeroNF = String(nota.numeroNF || '');

      const pedidoMatch = todas.find(r => {
        if (r.nota_fiscal_concluida_omie) return false;
        const fornDoc = limparDoc(r.pedidos_omie?.[0]?.cnpj || r.fornecedorEscolhidoCnpj || r.cnpj_fornecedor);
        const mesmaChave = r.nota_fiscal_vinculada?.chaveAcesso === chaveAcesso;
        const mesmoCnpj = fornDoc && fornDoc === cnpjEmit;
        return mesmaChave || (mesmoCnpj && !r.nota_fiscal_vinculada);
      });

      if (pedidoMatch) {
        const rowOriginal = rows.find(rw => String(rw.id) === String(pedidoMatch.id));
        let dadosJson = {};
        try { dadosJson = JSON.parse(rowOriginal?.dados_json || '{}'); } catch { /* erro ignorado */ }

        dadosJson.nota_fiscal_vinculada = {
          ...nota,
          chaveAcesso,
          numeroNF,
          origem: 'SEFAZ'
        };

        const novoJsonStr = JSON.stringify(dadosJson);
        if (db.driver === 'mysql') {
          await db.run(
            `UPDATE requisicoes SET dados_json = ?, atualizado_em = NOW() WHERE id = ?`,
            [novoJsonStr, pedidoMatch.id]
          );
        } else {
          await db.run(
            `UPDATE requisicoes SET dados_json = ?, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`,
            [novoJsonStr, pedidoMatch.id]
          );
        }
        vinculadasCount++;
      }
    }

    emitirAtualizacaoFiscal(io);

    return {
      statusCode: 200,
      payload: {
        erro: false,
        mensagem: `Consulta SEFAZ realizada com sucesso! Status SEFAZ: ${resultado.cStat} - ${resultado.xMotivo}. ${todasNotas.length} nota(s) processada(s), ${vinculadasCount} vinculada(s) automaticamente.`,
        totalConsultadas: todasNotas.length,
        vinculadas: vinculadasCount,
        detalhesSefaz: {
          cStat: resultado.cStat,
          xMotivo: resultado.xMotivo,
          ultNSU: resultado.ultNSU,
          maxNSU: resultado.maxNSU
        }
      }
    };
  } finally {
    syncSefazEmAndamento = false;
  }
}

export default {
  sincronizarNotasOmie,
  sincronizarNotasSefaz
};
