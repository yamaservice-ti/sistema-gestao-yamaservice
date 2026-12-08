import express from 'express';
import getDb from '../config/database.js';


const router = express.Router();

import { getJsonData, saveJsonData } from '../services/jsonDbService.js';
import { calcularDivergencia } from '../services/divergenciasService.js';
import omieProdutosService from '../services/omieProdutosService.js';
import { resolverCodigoLocalEstoque } from '../utils/omieLocaisEstoque.js';

// A função salvarProdutosDb será substituída por um update pontual

// Rota para listar Pedidos Pendentes
router.get('/', async (req, res) => {
  try {
    const db = await getDb();
    const pedidos = await getJsonData('pedidos_pendentes') || [];
    const pendentes = pedidos.filter(p => p.status === 'Aguardando Recebimento');

    // Enriquecer cada pedido com dados fiscais da requisição (chaveNfe, numeroNF, valorTotal)
    const pendentesEnriquecidos = await Promise.all(pendentes.map(async (ped) => {
      let chaveNfe = ped.chaveNfe || '';
      let numeroNF = ped.numeroNF || ped.numeroNfe || '';
      let valorTotal = ped.valorTotal || 0;

      if (ped.requisicaoOrigemId) {
        try {
          const rowReq = await db.get(`SELECT dados_json FROM requisicoes WHERE id = ?`, [ped.requisicaoOrigemId]);
          if (rowReq?.dados_json) {
            const dados = JSON.parse(rowReq.dados_json);
            if (!chaveNfe) {
              chaveNfe = dados.chaveNfe || dados.nota_fiscal_vinculada?.chaveAcesso || '';
            }
            if (!numeroNF) {
              numeroNF = dados.nota_fiscal || dados.nota_fiscal_vinculada?.numero || dados.nota_fiscal_vinculada?.numeroNF || dados.numeroNF || '';
            }
            if (!valorTotal) {
              valorTotal = dados.nota_fiscal_vinculada?.valorTotal || dados.valor || 0;
            }
          }
        } catch {
          // ignora erro de busca
        }
      }

      return {
        ...ped,
        chaveNfe,
        numeroNF,
        valorTotal
      };
    }));

    res.json(pendentesEnriquecidos);
  } catch (error) {
    res.status(500).json({ message: 'Erro interno ao ler pedidos', error: error.message });
  }
});

// Rota para Confirmar Recebimento Físico (Almoxarifado)
router.post('/:id/receber', async (req, res) => {
  try {
    const db = await getDb();
    const pedidoId = req.params.id;
    const { 
      itensRecebidos, 
      isParcial, 
      observacao, 
      validades, 
      numerosLote,
      eansCapturados, 
      chaveNfe, 
      numeroNF,
      localEstoquePadrao,
      locaisEstoque
    } = req.body;
    
    // 1. Atualizar o pedido pendente
    let pedidos = await getJsonData('pedidos_pendentes') || [];
    
    const pedidoIndex = pedidos.findIndex(p => p.id === pedidoId);
    if (pedidoIndex === -1) {
      return res.status(404).json({ message: 'Pedido não encontrado' });
    }

    pedidos[pedidoIndex].status = isParcial ? 'Recebido Parcialmente' : 'Recebido';
    pedidos[pedidoIndex].itensRecebidosConfirmados = itensRecebidos;
    if (observacao) {
      pedidos[pedidoIndex].observacao = observacao;
    }
    if (chaveNfe) {
      pedidos[pedidoIndex].chaveNfe = chaveNfe;
    }
    if (numeroNF) {
      pedidos[pedidoIndex].numeroNF = numeroNF;
    }
    if (localEstoquePadrao) {
      pedidos[pedidoIndex].localEstoque = localEstoquePadrao;
      pedidos[pedidoIndex].codigo_local_estoque = localEstoquePadrao;
      pedidos[pedidoIndex].id_local_estoque = resolverCodigoLocalEstoque(localEstoquePadrao);
    }
    if (locaisEstoque) {
      pedidos[pedidoIndex].locaisEstoque = locaisEstoque;
    }
    if (validades) {
      pedidos[pedidoIndex].validades = validades;
    }
    if (numerosLote) {
      pedidos[pedidoIndex].numerosLote = numerosLote;
    }
    pedidos[pedidoIndex].dataRecebimento = new Date().toISOString();

    await saveJsonData('pedidos_pendentes', pedidos);

    // 2. Atualizar o estoque físico no banco de dados (produtos_omie)
    const itensRecebidosExpandido = { ...(itensRecebidos || {}) };
    const mapaCodigosResolvidos = {}; // codigoOriginalOuTemp -> codigoFinalPRD

    try {
      const isMysql = db.driver === 'mysql';

      for (const [codigoRecebido, quantidadeRaw] of Object.entries(itensRecebidos || {})) {
        const quantidade = parseFloat(quantidadeRaw) || 0;

        const itemPedido = pedidos[pedidoIndex].itens?.find(i => 
          String(i.codigo) === String(codigoRecebido) || 
          String(i.codigoNfeOriginal) === String(codigoRecebido)
        );

        if (itemPedido) {
          if (itemPedido.codigoNfeOriginal) {
            itensRecebidosExpandido[itemPedido.codigoNfeOriginal] = quantidade;
            if (String(codigoRecebido).startsWith('PRD')) {
              mapaCodigosResolvidos[itemPedido.codigoNfeOriginal] = codigoRecebido;
            }
          }
          if (itemPedido.itemKey) {
            itensRecebidosExpandido[itemPedido.itemKey] = quantidade;
          }
        }

        if (quantidade <= 0) continue;

        // Busca o produto pelo código direto ou pelo EAN ou código original da NF-e
        let rowProd = await db.get(
          `SELECT * FROM produtos_omie WHERE codigo = ? OR (ean IS NOT NULL AND ean != '' AND ean = ?)`,
          [codigoRecebido, codigoRecebido]
        );

        if (!rowProd && itemPedido?.codigoNfeOriginal) {
          rowProd = await db.get(
            `SELECT * FROM produtos_omie WHERE codigo = ?`,
            [itemPedido.codigoNfeOriginal]
          );
        }

        const validadeItem = (validades && validades[codigoRecebido]) ? validades[codigoRecebido] : '';
        const numeroLoteItem = (numerosLote && numerosLote[codigoRecebido]) ? String(numerosLote[codigoRecebido]).trim() : '';
        const eanItem = (eansCapturados && eansCapturados[codigoRecebido]) ? eansCapturados[codigoRecebido] : '';
        const localItem = (locaisEstoque && locaisEstoque[codigoRecebido]) 
          || itemPedido?.codigo_local_estoque 
          || itemPedido?.localEstoque 
          || localEstoquePadrao 
          || '01';
        const idLocalEstoqueOmie = resolverCodigoLocalEstoque(localItem);

        const catCompraPedido = String(pedidos[pedidoIndex].categoriaCompra || '').trim();
        const isCatMistaOuEstoque = catCompraPedido === 'Reposição de Estoque' || catCompraPedido === 'Uso e Consumo / Reposição de Estoque';
        const isConsumoDireto = Boolean(
          catCompraPedido === 'Compra de Material Para Uso e Consumo' ||
          itemPedido?.isUsoConsumo ||
          itemPedido?.ignorarEstoque ||
          (!isCatMistaOuEstoque && pedidos[pedidoIndex].isUsoConsumo)
        );

        if (isConsumoDireto) {
          console.log(`[RECEBIMENTO ALMOXARIFADO] Item ${codigoRecebido} e de USO E CONSUMO DIRETO. Recebido fisicamente e entregue ao solicitante "${pedidos[pedidoIndex].solicitante || 'do setor'}". Estoque fisico NAO movimentado.`);
          continue; // Pula a alteração de saldo físico de prateleira
        }

        if (rowProd && !String(codigoRecebido).startsWith('NEW-') && !String(codigoRecebido).startsWith('NOVO-')) {
          // Atualiza produto existente
          const estoqueAtual = parseFloat(rowProd.quantidade_estoque) || 0;
          const novoEstoque = estoqueAtual + quantidade;

          let dadosProd = {};
          try { dadosProd = JSON.parse(rowProd.dados_json || '{}'); } catch { /* erro ignorado */ }
          dadosProd.quantidade_estoque = novoEstoque;
          dadosProd.codigo_local_estoque = localItem;
          dadosProd.id_local_estoque = idLocalEstoqueOmie;

          if (validadeItem || numeroLoteItem) {
            if (!Array.isArray(dadosProd.lotes)) dadosProd.lotes = [];
            const eanLote = eanItem || rowProd.ean || '';
            dadosProd.lotes.push({
              numero: numeroLoteItem || `LOTE-${Date.now().toString().slice(-6)}`,
              validade: validadeItem || '',
              quantidade: quantidade,
              ean: eanLote,
              localEstoque: localItem,
              idLocalEstoque: idLocalEstoqueOmie,
              dataEntrada: new Date().toISOString()
            });
            if (validadeItem) {
              dadosProd.data_validade = validadeItem;
              dadosProd.produto_lote = 'S';
            }
          }
          if (eanItem) {
            dadosProd.ean = eanItem;
          }

          const valorUnitarioItem = parseFloat(itemPedido?.valorUnitario || itemPedido?.valor_unitario) || 0;
          if (valorUnitarioItem > 0) {
            dadosProd.valor_unitario = valorUnitarioItem;
          }
          const j = JSON.stringify(dadosProd);
          const eanFinal = eanItem || rowProd.ean || '';

          if (isMysql) {
            await db.run(
              `UPDATE produtos_omie SET quantidade_estoque = ?, valor_unitario = COALESCE(NULLIF(?, 0), valor_unitario), ean = COALESCE(NULLIF(?, ''), ean), dados_json = ?, atualizado_em = NOW() WHERE codigo = ?`,
              [novoEstoque, valorUnitarioItem, eanFinal, j, rowProd.codigo]
            );
          } else {
            await db.run(
              `UPDATE produtos_omie SET quantidade_estoque = ?, valor_unitario = COALESCE(NULLIF(?, 0), valor_unitario), ean = COALESCE(NULLIF(?, ''), ean), dados_json = ?, atualizado_em = CURRENT_TIMESTAMP WHERE codigo = ?`,
              [novoEstoque, valorUnitarioItem, eanFinal, j, rowProd.codigo]
            );
          }
        } else {
          // Cria / garante novo produto com trava de concorrência e verificação anti-colisão na Omie
          const desc = itemPedido?.descricao || "Produto Recebido via Almoxarifado";
          const valorUnitarioItem = parseFloat(itemPedido?.valorUnitario || itemPedido?.valor_unitario) || 0;
          let finalCode = codigoRecebido;
          let codigoProdutoOmie = null;

          try {
            const garantido = await omieProdutosService.garantirProdutoOmie({
              codigo: codigoRecebido,
              codigo_item: codigoRecebido,
              descricao: desc,
              unidade: itemPedido?.unidade || 'UN',
              ncm: itemPedido?.ncm || '0000.00.00',
              ean: eanItem || '',
              valor_unitario: valorUnitarioItem,
              tipo_item: '00',
              isUsoConsumo: false
            });
            if (garantido?.cProduto) {
              finalCode = garantido.cProduto;
            }
            if (garantido?.nCodProd) {
              codigoProdutoOmie = garantido.nCodProd;
            }
          } catch (errGarantir) {
            console.warn(`[RECEBIMENTO ALMOXARIFADO] Aviso ao garantir PRD na Omie para ${codigoRecebido}: ${errGarantir.message}`);
            if (String(finalCode).startsWith('NEW-') || String(finalCode).startsWith('NOVO-')) {
              const infoPrd = await omieProdutosService.obterProximoCodigoPRD(db, { sincronizarOmie: false });
              finalCode = infoPrd.proximoCodigo;
            }
          }

          itensRecebidosExpandido[finalCode] = quantidade;
          mapaCodigosResolvidos[codigoRecebido] = finalCode;
          if (itemPedido?.codigoNfeOriginal) {
            mapaCodigosResolvidos[itemPedido.codigoNfeOriginal] = finalCode;
          }
          if (itemPedido) {
            itemPedido.codigo = finalCode;
          }

          const rowExistente = await db.get(`SELECT quantidade_estoque, dados_json FROM produtos_omie WHERE codigo = ?`, [finalCode]);
          const estoqueBase = rowExistente ? (parseFloat(rowExistente.quantidade_estoque) || 0) : 0;
          const estoqueFinal = estoqueBase + quantidade;
          let djBase = {};
          if (rowExistente?.dados_json) {
            try { djBase = JSON.parse(rowExistente.dados_json); } catch { /* erro ignorado */ }
          }

          const lotesAtuais = Array.isArray(djBase.lotes) ? [...djBase.lotes] : [];
          if (validadeItem || numeroLoteItem) {
            lotesAtuais.push({
              numero: numeroLoteItem || `LOTE-${Date.now().toString().slice(-6)}`,
              validade: validadeItem || '',
              quantidade: quantidade,
              ean: eanItem,
              localEstoque: localItem,
              idLocalEstoque: idLocalEstoqueOmie,
              dataEntrada: new Date().toISOString()
            });
          }

          const novoProduto = {
            ...djBase,
            codigo: finalCode,
            descricao: desc,
             ...(codigoProdutoOmie ? { codigo_produto: codigoProdutoOmie } : {}),
            ncm: djBase.ncm || itemPedido?.ncm || "",
            unidade: itemPedido?.unidade || djBase.unidade || "UN",
            valor_unitario: valorUnitarioItem || Number(djBase.valor_unitario) || 0,
            quantidade_estoque: estoqueFinal,
            produto_lote: validadeItem ? 'S' : (djBase.produto_lote || 'N'),
            data_validade: validadeItem || djBase.data_validade || '',
            ean: eanItem || djBase.ean || '',
            codigo_local_estoque: localItem,
            id_local_estoque: idLocalEstoqueOmie,
            lotes: lotesAtuais
          };

          const j = JSON.stringify(novoProduto);

          if (isMysql) {
            await db.run(
              `INSERT INTO produtos_omie (codigo, descricao, ncm, ean, valor_unitario, quantidade_estoque, dados_json, atualizado_em)
               VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
               ON DUPLICATE KEY UPDATE
                 quantidade_estoque = VALUES(quantidade_estoque),
                 valor_unitario = COALESCE(NULLIF(VALUES(valor_unitario), 0), valor_unitario),
                 ean = COALESCE(NULLIF(VALUES(ean), ''), ean),
                 dados_json = VALUES(dados_json),
                 atualizado_em = NOW()`,
              [finalCode, desc, novoProduto.ncm, novoProduto.ean, novoProduto.valor_unitario, estoqueFinal, j]
            );
          } else {
            await db.run(
              `INSERT INTO produtos_omie (codigo, descricao, ncm, ean, valor_unitario, quantidade_estoque, dados_json, atualizado_em)
               VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
               ON CONFLICT(codigo) DO UPDATE SET
                 quantidade_estoque = excluded.quantidade_estoque,
                 valor_unitario = COALESCE(NULLIF(excluded.valor_unitario, 0), valor_unitario),
                 ean = COALESCE(NULLIF(excluded.ean, ''), ean),
                 dados_json = excluded.dados_json,
                 atualizado_em = CURRENT_TIMESTAMP`,
              [finalCode, desc, novoProduto.ncm, novoProduto.ean, novoProduto.valor_unitario, estoqueFinal, j]
            );
          }
        }
      }
      if (Object.keys(mapaCodigosResolvidos).length > 0) {
        await saveJsonData('pedidos_pendentes', pedidos);
      }
    } catch (errEstoque) {
      console.error('Erro ao atualizar estoque no banco de dados:', errEstoque);
    }

    // 3. Atualizar a requisição original
    let calcDivergencia = null;
    if (pedidos[pedidoIndex].requisicaoOrigemId) {
      try {
        const reqId = pedidos[pedidoIndex].requisicaoOrigemId;
        const rowReq = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [reqId]);
        if (rowReq) {
          let dados = {};
          try { dados = JSON.parse(rowReq.dados_json || '{}'); } catch { /* ignore */ }
          const catReq = String(pedidos[pedidoIndex].categoriaCompra || dados.categoriaCompra || '').trim();
          const isCatMistaOuEst = catReq === 'Reposição de Estoque' || catReq === 'Uso e Consumo / Reposição de Estoque';
          const isPedidoConsumo = Boolean(
            catReq === 'Compra de Material Para Uso e Consumo' ||
            (!isCatMistaOuEst && pedidos[pedidoIndex].isUsoConsumo)
          );
          let novoStatusCompras = isParcial ? 'entregue_parcial' : (isPedidoConsumo ? 'entregue_consumo' : 'entregue');
          dados.status_compras = novoStatusCompras;
          dados.dataRecebimentoFisico = new Date().toISOString();
          if (isPedidoConsumo) {
            dados.entregueDiretoConsumo = true;
            dados.entreguePara = pedidos[pedidoIndex].solicitante;
          }

          if (chaveNfe) {
            const chaveLimpa = String(chaveNfe).replace(/\D/g, '');
            dados.chaveNfe = chaveLimpa;
            if (!dados.nota_fiscal_vinculada) dados.nota_fiscal_vinculada = {};
            dados.nota_fiscal_vinculada.chaveAcesso = chaveLimpa;
            if (chaveLimpa.length === 44 && !numeroNF && !dados.numeroNF) {
              const numExtraido = String(parseInt(chaveLimpa.substring(25, 34), 10) || chaveLimpa.substring(25, 34));
              dados.numeroNF = numExtraido;
              dados.nota_fiscal = numExtraido;
              dados.nota_fiscal_vinculada.numero = numExtraido;
              dados.nota_fiscal_vinculada.numeroNF = numExtraido;
            }
          }
          if (numeroNF) {
            dados.numeroNF = numeroNF;
            dados.nota_fiscal = numeroNF;
            if (!dados.nota_fiscal_vinculada) dados.nota_fiscal_vinculada = {};
            dados.nota_fiscal_vinculada.numero = numeroNF;
            dados.nota_fiscal_vinculada.numeroNF = numeroNF;
          }
          if (Array.isArray(dados.pedidos_omie) && (dados.chaveNfe || dados.numeroNF)) {
            dados.pedidos_omie = dados.pedidos_omie.map(p => ({
              ...p,
              nota_fiscal_vinculada: {
                ...(p.nota_fiscal_vinculada || {}),
                ...(dados.chaveNfe ? { chaveAcesso: dados.chaveNfe } : {}),
                ...(dados.numeroNF ? { numero: dados.numeroNF, numeroNF: dados.numeroNF } : {})
              }
            }));
          }

          // Atualiza códigos temporários (NOVO- / NEW-) em dados.itens se foram mapeados ou geraram PRD oficial
          if (Array.isArray(dados.itens) && Object.keys(mapaCodigosResolvidos).length > 0) {
            dados.itens = dados.itens.map(it => {
              const codAtual = String(it.codigo || '');
              const novoCod = mapaCodigosResolvidos[codAtual];
              if (novoCod && (codAtual.startsWith('NOVO-') || codAtual.startsWith('NEW-') || !codAtual.startsWith('PRD'))) {
                return {
                  ...it,
                  codigo_anterior: codAtual,
                  codigo: novoCod
                };
              }
              return it;
            });
          }

          dados.recebimentoFisico = {
            data: new Date().toISOString(),
            isParcial: isParcial,
            observacao: observacao || '',
            itensRecebidos: itensRecebidosExpandido,
            pedidoId: pedidoId,
            chaveNfe: chaveNfe || dados.chaveNfe || '',
            numeroNF: numeroNF || dados.nota_fiscal || '',
            localEstoque: localEstoquePadrao || '01',
            idLocalEstoque: resolverCodigoLocalEstoque(localEstoquePadrao || '01'),
            locaisEstoque: locaisEstoque || {},
            validades: validades || {},
            numerosLote: numerosLote || {}
          };

          const itensComValor = (pedidos[pedidoIndex].itens || []).map(item => {
            let vUnit = Number(item.valorUnitario || item.valor_unitario || 0);
            if (vUnit <= 0) {
              const itemNF = dados.nota_fiscal_vinculada?.itens?.find(i => 
                String(i.codigo) === String(item.codigo) || 
                String(i.codigo_item) === String(item.codigo) ||
                String(i.codigo) === String(item.codigoNfeOriginal) ||
                String(i.descricao).toLowerCase() === String(item.descricao).toLowerCase()
              );
              if (itemNF) {
                vUnit = Number(itemNF.valorUnitario || itemNF.valor_unitario || 0);
              }
            }
            if (vUnit <= 0) {
              const itemReq = dados.itens?.find(i => 
                String(i.codigo) === String(item.codigo) || 
                String(i.codigo_item) === String(item.codigo) ||
                String(i.descricao).toLowerCase() === String(item.descricao).toLowerCase()
              );
              if (itemReq) {
                vUnit = Number(itemReq.valor_unitario || itemReq.valorUnitario || 0);
              }
            }
            if (vUnit <= 0) {
              for (const p of (dados.pedidos_omie || [])) {
                const itemPedOmie = p.itens?.find(i => 
                  String(i.codigo) === String(item.codigo) || 
                  String(i.codigo_item) === String(item.codigo) ||
                  String(i.descricao).toLowerCase() === String(item.descricao).toLowerCase()
                );
                if (itemPedOmie) {
                  vUnit = Number(itemPedOmie.valor_unitario || itemPedOmie.valorUnitario || 0);
                  break;
                }
              }
            }
            if (vUnit <= 0 && dados.nota_fiscal_vinculada?.valorTotal > 0 && item.quantidadeEsperada > 0) {
              vUnit = Number((dados.nota_fiscal_vinculada.valorTotal / item.quantidadeEsperada).toFixed(2));
            }

            return {
              ...item,
              valorUnitario: vUnit,
              valor_unitario: vUnit
            };
          });

          // Mapeamento cruzado para cobrir todas as variantes de código e descrição
          for (const item of (pedidos[pedidoIndex].itens || [])) {
            const qtd = itensRecebidosExpandido[item.codigo] ?? itensRecebidosExpandido[item.codigoNfeOriginal] ?? itensRecebidosExpandido[item.itemKey];
            if (qtd !== undefined) {
              if (item.codigo) itensRecebidosExpandido[item.codigo] = qtd;
              if (item.codigoNfeOriginal) itensRecebidosExpandido[item.codigoNfeOriginal] = qtd;
              if (item.itemKey) itensRecebidosExpandido[item.itemKey] = qtd;
              if (item.descricao) itensRecebidosExpandido[item.descricao.trim().toUpperCase()] = qtd;
            }
          }

          calcDivergencia = calcularDivergencia(
            itensComValor,
            itensRecebidosExpandido,
            dados.nota_fiscal_vinculada?.valorTotal || dados.valor || 0
          );

          // Se o Almoxarife declarou recebimento COMPLETO (isParcial === false)
          // e a conferência atendeu os itens, não gera divergência por mera discrepância de código
          const temDivergenciaReal = Boolean(isParcial) || (
            calcDivergencia.temDivergencia && 
            Boolean(isParcial || (calcDivergencia.valorFisicoRecebido < (calcDivergencia.valorTotalNota * 0.999)))
          );

          if (temDivergenciaReal && isParcial) {
            dados.divergencia = {
              status: 'pendente_compras',
              dataRegistro: new Date().toISOString(),
              pedidoId: pedidoId,
              observacao: observacao || 'Sem observação informada pelo Almoxarifado',
              itensFaltantes: calcDivergencia.itensFaltantes,
              itensRecebidos: itensRecebidosExpandido,
              valorTotalNota: calcDivergencia.valorTotalNota,
              valorFisicoRecebido: calcDivergencia.valorFisicoRecebido,
              valorDivergencia: calcDivergencia.valorDivergencia,
              percentualAtendido: calcDivergencia.percentualAtendido,
              resolucao: null
            };
          } else {
            dados.divergencia = null;
            if (!isParcial) {
              novoStatusCompras = isPedidoConsumo ? 'entregue_consumo' : 'entregue';
              dados.status_compras = novoStatusCompras;
            }
          }
          const dadosJson = JSON.stringify(dados);
          if (db.driver === 'mysql') {
            await db.run(
              `UPDATE requisicoes SET status_compras = ?, dados_json = ?, atualizado_em = NOW() WHERE id = ?`,
              [novoStatusCompras, dadosJson, rowReq.id]
            );
          } else {
            await db.run(
              `UPDATE requisicoes SET status_compras = ?, dados_json = ?, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`,
              [novoStatusCompras, dadosJson, rowReq.id]
            );
          }
        }
      } catch(e) {
        console.error('Erro ao atualizar status na requisição:', e);
      }
    }

    try {
      const io = req.app.get('io');
      if (io) {
        io.emit('pedidos_pendentes_atualizados');
        io.emit('recebimento_fiscal_atualizado');
        io.emit('estoque_atualizado');
        io.emit('produtos_atualizados');
        io.emit('requisicoes_atualizadas');
        const reqId = pedidos[pedidoIndex].requisicaoOrigemId;
        if (reqId) {
          io.emit('requisicao_atualizada', { id: reqId });
          io.emit('mudanca_status', {
            id: reqId,
            novoStatus: isParcial ? 'entregue_parcial' : 'entregue',
            mensagem: isParcial ? 'Mercadoria recebida com falta física no Almoxarifado!' : 'Mercadoria recebida e estocada com sucesso no Almoxarifado!'
          });
          if (isParcial || calcDivergencia?.temDivergencia) {
            io.emit('nova_divergencia_recebimento', {
              id: reqId,
              pedidoId: pedidoId,
              fornecedor: pedidos[pedidoIndex].fornecedor,
              faltaValor: calcDivergencia?.valorDivergencia || 0,
              itensFaltantes: calcDivergencia?.itensFaltantes || [],
              observacao: observacao
            });
          }
        }
      }
    } catch (errIo) {
      console.warn('Erro ao emitir socket de atualização de pedidos:', errIo.message);
    }

    res.json({ message: 'Recebimento confirmado com sucesso! Status e estoque atualizados.' });
  } catch (error) {
    res.status(500).json({ message: 'Erro interno ao confirmar recebimento', error: error.message });
  }
});

export default router;
