import express from 'express';
import omieRemessaService from '../services/omieRemessaService.js';
import omieEstoqueService from '../services/omieEstoqueService.js';
import omiePedidosService from '../services/omiePedidosService.js';
import omieProdutosService from '../services/omieProdutosService.js';
import { buscarOuCriarProjetoOmie } from '../services/omieProjetosService.js';
import { buscarVendedorValidoOmie } from '../services/omieVendedoresService.js';
import getDb from '../config/database.js';
import notificationService from '../services/notificationService.js';
import { resolverDivergenciaCompras } from '../services/divergenciasService.js';
import diretoriaService from '../services/diretoriaService.js';
import { resolverCodigoLocalEstoque, normalizarNomeLocal } from '../utils/omieLocaisEstoque.js';
import { decodificarEntidadesHtml, sanitizarDescricoesItens } from '../utils/entidadesHtml.js';
import {
  isItemOcultoOrcamento,
  calcularValorTotalOrcamentoAtivo,
  prepararItensPedidoComDescontosFornecedor
} from '../utils/cotacaoPortalHelper.js';
import { getProdutosDb } from '../shared/repositories/produtoRepository.js';
import { despacharRequisicaoCombustivel } from '../modules/frota-combustivel/integracaoComprasCombustivelService.js';

const router = express.Router();

// A função salvarProdutosDb era usada para reduzir estoque localmente ao aprovar.
// Como estamos migrando para SQL, o ideal seria fazer UPDATE produtos_omie SET quantidade_estoque = ? WHERE codigo = ?
// Vou fazer isso diretamente onde salvarProdutosDb era chamado.

// ============================================================
// HELPERS: Converter linha do banco para objeto Requisição
// ============================================================

function isoToSql(isoStr) {
  if (!isoStr) return null;
  return isoStr.slice(0, 19).replace('T', ' ');
}

function deduplicarCotacoes(cotacoes) {
  if (!Array.isArray(cotacoes) || cotacoes.length === 0) return [];
  const mapa = new Map();
  for (const cot of cotacoes) {
    if (!cot) continue;
    const chave = cot.fornecedorId != null && cot.fornecedorId !== ''
      ? String(cot.fornecedorId)
      : (cot.id ? `id_${cot.id}` : Math.random().toString());

    if (mapa.has(chave)) {
      const anterior = mapa.get(chave);
      if (cot.origem === 'portal' && anterior.origem !== 'portal') {
        mapa.set(chave, cot);
      } else if (cot.valorUnitario && !anterior.valorUnitario) {
        mapa.set(chave, cot);
      } else {
        mapa.set(chave, { ...anterior, ...cot });
      }
    } else {
      mapa.set(chave, cot);
    }
  }
  return Array.from(mapa.values());
}

function dbRowToReq(row) {
  if (!row) return null;
  let dados = {};
  try { dados = JSON.parse(row.dados_json || '{}'); } catch { /* ignore */ }

  if (Array.isArray(dados.itens)) {
    // Contagem de ocorrências de cada código para desambiguar itens novos legados ("NOVO")
    const contagemCodigos = {};
    dados.itens.forEach(it => {
      const c = String(it?.codigo || '').trim().toUpperCase();
      contagemCodigos[c] = (contagemCodigos[c] || 0) + 1;
    });

    dados.itens = dados.itens.map((item, idx) => {
      let codAtual = String(item?.codigo || '').trim();
      const codUpper = codAtual.toUpperCase();
      const ehDuplicadoOuVazio = !codAtual || (contagemCodigos[codUpper] > 1 && (codUpper === 'NOVO' || codUpper.startsWith('NOVO') || codUpper === 'S/COD'));

      if (ehDuplicadoOuVazio) {
        codAtual = `NOVO-${idx + 1}`;
        if (dados.vencedores_pre_aprovados && dados.vencedores_pre_aprovados[codUpper] && !dados.vencedores_pre_aprovados[codAtual]) {
          dados.vencedores_pre_aprovados[codAtual] = dados.vencedores_pre_aprovados[codUpper];
        }
      }

      const itemBase = codAtual !== item.codigo ? { ...item, codigo: codAtual } : item;
      const itemNormalizado = typeof itemBase?.descricao === 'string'
        ? { ...itemBase, descricao: decodificarEntidadesHtml(itemBase.descricao) }
        : itemBase;
      if (Array.isArray(itemNormalizado.cotacoes)) {
        return {
          ...itemNormalizado,
          cotacoes: deduplicarCotacoes(itemNormalizado.cotacoes)
        };
      }
      return itemNormalizado;
    });
  }

  // Se a requisição estiver em concluído/recebimento mas não tiver nota_fiscal_vinculada nos pedidos,
  // popula para garantir visualização imediata na Entrada no Estoque
  if ((dados.status_compras === 'concluido' || dados.status_compras === 'entregue_parcial') && Array.isArray(dados.pedidos_omie)) {
    dados.pedidos_omie = dados.pedidos_omie.map(pedido => {
      const chaveReal = dados.chaveNfe || pedido.chaveNfe || '';
      const chaveLimpa = chaveReal && !chaveReal.startsWith('352609') ? chaveReal : '';
      if (!pedido.nota_fiscal_vinculada) {
        pedido.nota_fiscal_vinculada = {
          chaveAcesso: chaveLimpa,
          numeroNF: pedido.numeroNF || dados.nota_fiscal || '',
          emitente: {
            nome: dados.solicitante || 'FORNECEDOR',
            cnpj_cpf: 'Não informado'
          },
          dataEmissao: row.data_criacao || new Date().toISOString(),
          valorTotal: pedido.valorTotal || 0,
          itens: (pedido.itens || dados.itens || []).map(i => {
            const codReal = (i.codigo && i.codigo !== 'PRD001') ? i.codigo : (i.codigo_item && i.codigo_item !== 'PRD001' ? i.codigo_item : '');
            return {
              codigo: codReal,
              descricao: i.descricao || 'Item do Pedido',
              quantidade: Number(i.quantidade) || 1,
              valorUnitario: Number(i.valor_unitario) || 0,
              valorTotal: (Number(i.quantidade) || 1) * (Number(i.valor_unitario) || 0)
            };
          }),
          status: 'recebida'
        };
      } else if (pedido.nota_fiscal_vinculada.chaveAcesso && pedido.nota_fiscal_vinculada.chaveAcesso.startsWith('352609')) {
        pedido.nota_fiscal_vinculada.chaveAcesso = chaveLimpa;
      }
      return pedido;
    });
  }

  // Normaliza pedidos Omie (garante que numeroPedido use cNumero comercial da Omie e guarda nCodPed interno)
  if (Array.isArray(dados.pedidos_omie)) {
    dados.pedidos_omie = dados.pedidos_omie.map(pedido => {
      const resOmie = pedido.resultado_omie?.dados;
      if (resOmie) {
        if (!pedido.nCodPed && resOmie.nCodPed) {
          pedido.nCodPed = Number(resOmie.nCodPed);
        }
        const numVisivel = resOmie.cNumero || resOmie.numero_pedido;
        if (numVisivel && (String(pedido.numeroPedido) === String(resOmie.nCodPed) || !pedido.numeroPedido)) {
          pedido.numeroPedido = String(numVisivel);
        }
      }
      if (Array.isArray(pedido.itens)) {
        pedido.itens = sanitizarDescricoesItens(pedido.itens);
      }
      if (pedido.nota_fiscal_vinculada && Array.isArray(pedido.nota_fiscal_vinculada.itens)) {
        pedido.nota_fiscal_vinculada.itens = sanitizarDescricoesItens(pedido.nota_fiscal_vinculada.itens);
      }
      return pedido;
    });
  }

  // Sanitização de legado: se criadoPor foi gravado idêntico ao solicitante (antigo bug que copiava solicitante para criadoPor)
  let criadoPorFinal = dados.criadoPor;
  if (
    dados.origem === 'compras_diretoria' &&
    criadoPorFinal &&
    row.solicitante &&
    criadoPorFinal.trim().toLowerCase() === row.solicitante.trim().toLowerCase()
  ) {
    criadoPorFinal = (dados.usuarioCriacao && dados.usuarioCriacao.trim().toLowerCase() !== row.solicitante.trim().toLowerCase())
      ? dados.usuarioCriacao
      : 'Compras / Diretoria';
  }

  // Garante a assinatura oficial da Diretoria anexada para cotações homologadas
  let assinaturaDiretoriaFinal = dados.assinatura_diretoria;
  let diretorAprovadorFinal = dados.diretor_aprovador;
  if (dados.status_aprovacao_diretoria === 'AUTORIZADO' && !assinaturaDiretoriaFinal) {
    const assMem = diretoriaService.obterAssinaturaEmMemoria();
    if (assMem?.assinatura) {
      assinaturaDiretoriaFinal = assMem.assinatura;
      diretorAprovadorFinal = diretorAprovadorFinal || assMem.nome || 'Kazunori Yamaguchi';
    }
  }

  const observacaoSolicitante = dados.observacao_solicitante || dados.observacoes || dados.justificativa || (dados.observacao && dados.observacao !== dados.observacao_envio_diretoria ? dados.observacao : '') || '';

  return {
    id: row.id,
    numeroOS: row.numero_os,
    status: row.status,
    status_compras: row.status_compras,
    tipo: row.tipo,
    solicitante: row.solicitante,
    departamento: row.departamento,
    entregador: row.entregador,
    localEstoque: row.local_estoque,
    dataCriacao: row.data_criacao,
    ...dados,
    observacao_solicitante: observacaoSolicitante,
    observacoes: observacaoSolicitante,
    justificativa: observacaoSolicitante,
    observacao_envio_diretoria: dados.observacao_envio_diretoria || '',
    assinatura_diretoria: assinaturaDiretoriaFinal || dados.assinatura_diretoria || null,
    diretor_aprovador: diretorAprovadorFinal || dados.diretor_aprovador || null,
    urgencia: (dados.urgencia || dados.prioridade || 'NORMAL').toUpperCase(),
    prioridade: (dados.prioridade || dados.urgencia || 'NORMAL').toUpperCase(),
    criadoPor: criadoPorFinal || dados.usuarioCriacao || (dados.origem === 'compras_diretoria' ? 'Compras / Diretoria' : 'Almoxarifado')
  };
}

async function saveReq(db, id, req_obj) {
  if (Array.isArray(req_obj.itens)) {
    req_obj.itens = sanitizarDescricoesItens(req_obj.itens);
    req_obj.itens = req_obj.itens.map(item => {
      if (Array.isArray(item.cotacoes)) {
        return {
          ...item,
          cotacoes: deduplicarCotacoes(item.cotacoes)
        };
      }
      return item;
    });
  }
  const dadosJson = JSON.stringify(req_obj);
  if (db.driver === 'mysql') {
    await db.run(
      `INSERT INTO requisicoes (id, numero_os, status, status_compras, tipo, solicitante, departamento, entregador, local_estoque, data_criacao, dados_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE 
         numero_os=VALUES(numero_os), status=VALUES(status), status_compras=VALUES(status_compras),
         tipo=VALUES(tipo), solicitante=VALUES(solicitante), departamento=VALUES(departamento),
         entregador=VALUES(entregador), local_estoque=VALUES(local_estoque),
         atualizado_em=NOW(), dados_json=VALUES(dados_json)`,
      [
        id,
        req_obj.numeroOS || req_obj.numero_os || null,
        req_obj.status || null,
        req_obj.status_compras || null,
        req_obj.tipo || null,
        req_obj.solicitante || null,
        req_obj.departamento || req_obj.centroCusto || null,
        req_obj.entregador || null,
        req_obj.localEstoque || null,
        isoToSql(req_obj.dataCriacao || new Date().toISOString()),
        dadosJson
      ]
    );
  } else {
    await db.run(
      `INSERT INTO requisicoes (id, numero_os, status, status_compras, tipo, solicitante, departamento, entregador, local_estoque, data_criacao, dados_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         numero_os=excluded.numero_os, status=excluded.status, status_compras=excluded.status_compras,
         tipo=excluded.tipo, solicitante=excluded.solicitante, departamento=excluded.departamento,
         entregador=excluded.entregador, local_estoque=excluded.local_estoque,
         atualizado_em=CURRENT_TIMESTAMP, dados_json=excluded.dados_json`,
      [
        id,
        req_obj.numeroOS || req_obj.numero_os || null,
        req_obj.status || null,
        req_obj.status_compras || null,
        req_obj.tipo || null,
        req_obj.solicitante || null,
        req_obj.departamento || req_obj.centroCusto || null,
        req_obj.entregador || null,
        req_obj.localEstoque || null,
        isoToSql(req_obj.dataCriacao || new Date().toISOString()),
        dadosJson
      ]
    );
  }
}

/**
 * Estorna para o estoque local (produtos_omie) os itens entregues que ainda não foram devolvidos.
 */
async function estornarEstoqueRequisicao(db, reqObj) {
  if (!reqObj || reqObj.estoque_estornado_cancelamento) return;
  if (Array.isArray(reqObj.itens)) {
    for (const item of reqObj.itens) {
      const entregue = Number(item.quantidade_entregue ?? item.quantidade) || 0;
      const devolvido = Number(item.devolvido) || 0;
      const saldoAEstornar = entregue - devolvido;
      if (saldoAEstornar > 0 && item.codigo) {
        await db.run(
          `UPDATE produtos_omie SET quantidade_estoque = quantidade_estoque + ? WHERE codigo = ?`,
          [saldoAEstornar, item.codigo]
        );
      }
    }
  }
  reqObj.estoque_estornado_cancelamento = true;
}

/**
 * Aplica o cancelamento na requisição local quando a remessa vinculada é detectada como cancelada na Omie,
 * realizando o estorno do estoque físico local e gravando a auditoria de status.
 */
async function aplicarCancelamentoOmieNaRequisicao(db, reqObj, motivoTexto) {
  if (!reqObj) return false;
  const jaEstavaCanceladaLocal = String(reqObj.status || '').toLowerCase() === 'cancelado';
  const dataIso = new Date().toISOString();

  if (!jaEstavaCanceladaLocal) {
    await estornarEstoqueRequisicao(db, reqObj);
  }

  reqObj.remessa_omie = {
    ...(reqObj.remessa_omie || {}),
    concluida: false,
    status: 'cancelada',
    faturada: 'N',
    cancelada: 'S',
    dataCancelamento: reqObj.remessa_omie?.dataCancelamento || dataIso,
    ultimaVerificacao: dataIso
  };

  if (jaEstavaCanceladaLocal) {
    return false;
  }

  reqObj.status = 'cancelado';
  reqObj.status_compras = 'cancelado';
  reqObj.cancelado_em = dataIso;
  reqObj.dataCancelamento = dataIso;
  reqObj.motivo_cancelamento = motivoTexto;
  reqObj.motivoCancelamento = motivoTexto;

  reqObj.cancelamento = {
    canceladoPor: 'Sincronização Omie',
    setorCancelamento: 'Almoxarifado / Omie',
    etapaNoMomento: 'Remessa Omie',
    dataHora: dataIso,
    motivo: motivoTexto
  };

  reqObj.historico_status = reqObj.historico_status || [];
  reqObj.historico_status.push({
    status: 'cancelado',
    data: dataIso,
    motivo: motivoTexto,
    canceladoPor: 'Sincronização Omie',
    setor: 'Almoxarifado / Omie'
  });

  return true;
}

/**
 * Normaliza os sinalizadores oficiais de status retornados pela Omie (StatusRemessa/ConsultarRemessa).
 * Cancelamento na Omie tem precedência sobre faturamento/conclusão.
 */
function interpretarStatusOmieRemessa(dadosStatus = {}) {
  const cancelada =
    String(dadosStatus?.cancelada ?? dadosStatus?.cabec?.cCancelado ?? '')
      .trim()
      .toUpperCase() === 'S';
  const faturada =
    String(dadosStatus?.faturada ?? '')
      .trim()
      .toUpperCase() === 'S' && !cancelada;
  return { cancelada, faturada };
}

// ============================================================
// Mapa de Locais de Estoque Omie (Centralizado em utils/omieLocaisEstoque.js)
// ============================================================

// ============================================================
// GET / — Listar Requisições
// ============================================================
router.get('/', async (req, res) => {
  try {
    const db = await getDb();
    const rows = await db.all(`SELECT * FROM requisicoes ORDER BY data_criacao DESC`);
    const requisicoes = rows.map(dbRowToReq);

    // Auto-sanitização no banco para registros com duplicatas existentes
    setTimeout(async () => {
      try {
        for (const row of rows) {
          let dados = {};
          try { dados = JSON.parse(row.dados_json || '{}'); } catch { /* erro ignorado */ }
          let teveDuplicata = false;
          if (Array.isArray(dados.itens)) {
            dados.itens.forEach(item => {
              if (Array.isArray(item.cotacoes)) {
                const unicos = deduplicarCotacoes(item.cotacoes);
                if (unicos.length !== item.cotacoes.length) {
                  teveDuplicata = true;
                }
              }
            });
            if (teveDuplicata) {
              const reqObj = dbRowToReq(row);
              await saveReq(db, row.id, reqObj);
              console.log(`🧹 Cotações duplicadas corrigidas automaticamente no banco para a requisição #${row.id}`);
            }
          }

          // Auto-sanitização de números de pedidos Omie legados
          if (Array.isArray(dados.pedidos_omie)) {
            let teveAjustePedido = false;
            dados.pedidos_omie.forEach(p => {
              const resOmie = p.resultado_omie?.dados;
              const numVisivel = resOmie?.cNumero || resOmie?.numero_pedido;
              if (resOmie && numVisivel && String(p.numeroPedido) === String(resOmie.nCodPed)) {
                teveAjustePedido = true;
              }
            });
            if (teveAjustePedido) {
              const reqObj = dbRowToReq(row);
              await saveReq(db, row.id, reqObj);
              console.log(`🔄 Número do pedido Omie atualizado para o número comercial na requisição #${row.id}`);
            }
          }

          // Auto-sanitização de criadoPor legado igual ao solicitante (ex: #914440)
          if (
            dados.origem === 'compras_diretoria' &&
            dados.criadoPor &&
            row.solicitante &&
            dados.criadoPor.trim().toLowerCase() === row.solicitante.trim().toLowerCase()
          ) {
            dados.criadoPor = (dados.usuarioCriacao && dados.usuarioCriacao.trim().toLowerCase() !== row.solicitante.trim().toLowerCase())
              ? dados.usuarioCriacao
              : 'Compras / Diretoria';
            const reqObj = dbRowToReq({ ...row, dados_json: JSON.stringify(dados) });
            await saveReq(db, row.id, reqObj);
            console.log(`👤 Usuário criador da requisição #${row.id} desvinculado com sucesso do Solicitante/Diretor.`);
          }
        }
      } catch (errClean) {
        console.error('Erro na limpeza assíncrona de cotações:', errClean.message);
      }
    }, 100);

    res.json(requisicoes);
  } catch (error) {
    res.status(500).json({ message: 'Erro interno ao ler requisições', error: error.message });
  }
});

// ============================================================
// POST / — Salvar Nova Requisição (com Trava Anti-Duplicação por O.S.)
// ============================================================
router.post('/', async (req, res) => {
  try {
    const db = await getDb();

    const isBalcaoFinalizado = req.body.tipo !== 'reposicao' && (req.body.status === 'finalizado' || req.body.origem === 'balcao_almoxarifado');
    const statusInicial = isBalcaoFinalizado
      ? 'finalizado'
      : (req.body.origem === 'app_funcionario' ? 'aguardando_diretoria' : 'pendente');

    const hojeStr = new Date().toISOString().split('T')[0];
    const dataCriacaoFinal = (req.body.dataLancamento && req.body.dataLancamento !== hojeStr)
      ? new Date(req.body.dataLancamento + 'T12:00:00').toISOString()
      : new Date().toISOString();

    // === TRAVA ANTI-DUPLICAÇÃO POR O.S. ===
    // Só unifica com requisição pendente se a nova requisição NÃO for uma saída imediata de balcão
    const numOS = req.body.numeroOS;
    if (numOS && !isBalcaoFinalizado) {
      // Busca no banco pela OS que ainda não foi finalizada/cancelada
      const reqExistente = await db.get(
        `SELECT * FROM requisicoes WHERE numero_os = ? AND COALESCE(tipo, 'saida') = ? AND status NOT IN ('finalizado','concluido','cancelado','entregue')`,
        [numOS, req.body.tipo || 'saida']
      );

      if (reqExistente) {
        let reqObj = dbRowToReq(reqExistente);
        const novosItens = (req.body.itens || []).map(item => ({
          ...item,
          status: item.status || 'aguardando_separacao'
        }));

        const itensAtualizados = [...(reqObj.itens || [])];
        novosItens.forEach(novoItem => {
          const itemJaExiste = itensAtualizados.find(i =>
            (i.codigo && i.codigo === novoItem.codigo) ||
            (i.descricao && i.descricao.toLowerCase() === (novoItem.descricao || '').toLowerCase())
          );
          if (itemJaExiste) {
            itemJaExiste.quantidade = (parseFloat(itemJaExiste.quantidade) || 0) + (parseFloat(novoItem.quantidade) || 0);
          } else {
            itensAtualizados.push(novoItem);
          }
        });

        reqObj.itens = itensAtualizados;
        await saveReq(db, reqExistente.id, reqObj);

        try {
          const io = req.app.get('io');
          if (io) {
            io.emit('produtos_atualizados');
          }
        } catch { /* erro ignorado */ }

        return res.status(200).json({
          message: 'Requisição unificada com sucesso',
          requisicao: reqObj
        });
      }
    }

    const id = Date.now().toString();
    const obsInicial = (req.body.observacao_solicitante || req.body.observacoes || req.body.justificativa || req.body.observacao || '').trim();
    const novaRequisicao = {
      id,
      dataCriacao: dataCriacaoFinal,
      status: statusInicial,
      ...req.body,
      departamento: req.body.centroCusto || req.body.departamento || '',
      solicitante: req.body.solicitante || req.body.contatoCliente || 'Não Informado',
      urgencia: (req.body.urgencia || req.body.prioridade || 'NORMAL').toUpperCase(),
      prioridade: (req.body.prioridade || req.body.urgencia || 'NORMAL').toUpperCase(),
      criadoPor: req.body.criadoPor || req.body.usuarioCriacao || (req.body.origem === 'compras_diretoria' ? 'Compras / Diretoria' : 'Almoxarifado'),
      usuarioCriacao: req.body.usuarioCriacao || req.body.criadoPor || (req.body.origem === 'compras_diretoria' ? 'Compras / Diretoria' : 'Almoxarifado'),
      observacao_solicitante: obsInicial,
      observacoes: obsInicial,
      justificativa: obsInicial,
    };

    // Validação antecipada do Vendedor Omie se fornecido
    const nomeVendedor = (novaRequisicao.vendedor || novaRequisicao.entregador || '').trim();
    if (nomeVendedor || novaRequisicao.codigoVendedorOmie) {
      try {
        const v = await buscarVendedorValidoOmie(novaRequisicao.codigoVendedorOmie || nomeVendedor, db);
        if (v?.codigo) {
          novaRequisicao.codigoVendedorOmie = Number(v.codigo);
          console.log(`[REQUISICOES] 🎯 Vendedor Omie validado antecipadamente: #${v.codigo} (${v.nome})`);
        }
      } catch (eVend) {
        console.warn('[REQUISICOES] Aviso ao validar vendedor antecipadamente:', eVend.message);
      }
    }

    // Resolução antecipada do Projeto Omie se houver OS
    const identificadorOS = novaRequisicao.nomeProjeto || novaRequisicao.numeroOS;
    if (!novaRequisicao.codigoProjetoOmie && identificadorOS) {
      try {
        const proj = await buscarOuCriarProjetoOmie(identificadorOS, db);
        if (proj?.codigo) {
          novaRequisicao.codigoProjetoOmie = Number(proj.codigo);
        }
      } catch (e) {
        console.warn('[REQUISICOES] Aviso ao buscar projeto antecipadamente:', e.message);
      }
    }

    // Resolução antecipada do Departamento Omie
    let codDep = req.body.codigoDepartamentoOmie || null;
    const nomeDep = (novaRequisicao.departamento || req.body.centroCusto || '').trim();
    if (!codDep && nomeDep) {
      try {
        const rowDep = await db.get(
          `SELECT codigo, descricao FROM departamentos_omie WHERE codigo = ? OR UPPER(descricao) = UPPER(?) LIMIT 1`,
          [nomeDep, nomeDep]
        );
        if (rowDep?.codigo) {
          codDep = rowDep.codigo;
          console.log(`[REQUISICOES] 🏢 Departamento Omie resolvido antecipadamente: #${rowDep.codigo} (${rowDep.descricao})`);
        }
      } catch (eDep) {
        console.warn('[REQUISICOES] Aviso ao buscar departamento antecipadamente:', eDep.message);
      }
    }
    novaRequisicao.codigoDepartamentoOmie = codDep;
    novaRequisicao.concluirAutomaticamenteOmie = req.body.concluirAutomaticamenteOmie === true;

    if (novaRequisicao.itens && Array.isArray(novaRequisicao.itens)) {
      const codigosUsados = new Set();
      novaRequisicao.itens = novaRequisicao.itens.map((item, idx) => {
        const codBruto = item.codigo ? String(item.codigo).trim() : '';
        const ehGenerico = !codBruto || codBruto.toUpperCase() === 'NOVO' || codBruto.toUpperCase() === 'S/COD' || codBruto.toUpperCase() === 'SEM CODIGO';
        let codFinal = ehGenerico ? `NOVO-${Math.floor(1000 + Math.random() * 9000)}-${idx + 1}` : codBruto;
        if (codigosUsados.has(codFinal.toUpperCase())) {
          codFinal = `${codFinal}-${idx + 1}`;
        }
        codigosUsados.add(codFinal.toUpperCase());
        return {
          ...item,
          codigo: codFinal,
          quantidade_original: item.quantidade_original !== undefined ? Number(item.quantidade_original) : Number(item.quantidade),
          status: isBalcaoFinalizado
            ? 'entregue'
            : (statusInicial === 'aguardando_diretoria' ? 'aguardando_diretoria' : (item.status || 'aguardando_separacao')),
          quantidade_entregue: isBalcaoFinalizado ? Number(item.quantidade) : (item.quantidade_entregue || 0),
          devolvido: 0
        };
      });
    }

    await saveReq(db, id, novaRequisicao);

    // Se for saída concluída de balcão, processa baixa imediata de estoque e remessa Omie
    if (isBalcaoFinalizado) {
      console.log(`[REQUISICOES BALCÃO] ⚡ Saída direta de balcão concluída (#${id}). Baixando estoque local e gerando remessa Omie...`);

      // 1. Baixa imediata de estoque no MariaDB
      for (const i of (novaRequisicao.itens || [])) {
        const entregue = Number(i.quantidade_entregue ?? i.quantidade);
        if (entregue > 0) {
          await db.run(
            `UPDATE produtos_omie SET quantidade_estoque = quantidade_estoque - ? WHERE codigo = ?`,
            [entregue, i.codigo]
          );
        }
      }

      // 2. Se tiver OS vinculada, atualiza status das peças solicitadas para ENTREGUE
      if (novaRequisicao.numeroOS) {
        try {
          const osRow = await db.get(
            `SELECT * FROM ordens_servico WHERE UPPER(numero_os) = UPPER(?) OR id = ?`,
            [novaRequisicao.numeroOS, novaRequisicao.numeroOS]
          );
          if (osRow) {
            let osData = {};
            try { osData = JSON.parse(osRow.dados_json || '{}'); } catch { /* erro ignorado */ }

            const pecasSolicitadas = Array.isArray(osData.pecasSolicitadas) ? osData.pecasSolicitadas.map(p => {
              const entregueNoBalcao = (novaRequisicao.itens || []).find(it => it.codigo === p.codigo);
              if (entregueNoBalcao) {
                return { ...p, status: 'ENTREGUE' };
              }
              return p;
            }) : [];

            const novasPecasUtilizadas = (novaRequisicao.itens || []).map(it => ({
              codigo: it.codigo,
              descricao: it.descricao,
              quantidade: Number(it.quantidade),
              valor_unitario: Number(it.valor_unitario || 0),
              data: new Date().toISOString().split('T')[0]
            }));

            const pecasUtilizadas = [...(osData.pecasUtilizadas || []), ...novasPecasUtilizadas];
            const novaSituacao = (osRow.situacao === 'EM_ANDAMENTO' || osRow.situacao === 'EM ANDAMENTO')
              ? osRow.situacao
              : 'PECAS_ENTREGUES';

            osData.pecasSolicitadas = pecasSolicitadas;
            osData.pecasUtilizadas = pecasUtilizadas;
            osData.situacao = novaSituacao;

            const sqlUpdateOs = db.driver === 'mysql'
              ? `UPDATE ordens_servico SET situacao = ?, dados_json = ?, atualizado_em = NOW() WHERE id = ?`
              : `UPDATE ordens_servico SET situacao = ?, dados_json = ?, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?`;

            await db.run(sqlUpdateOs, [novaSituacao, JSON.stringify(osData), osRow.id]);
            console.log(`[REQUISICOES BALCÃO] 🛠️ O.S. #${novaRequisicao.numeroOS} atualizada com peças entregues.`);
          }
        } catch (errOs) {
          console.warn(`[REQUISICOES BALCÃO] Aviso ao atualizar O.S. vinculada:`, errOs.message);
        }
      }

      // 3. Dispara a Remessa Omie em segundo plano
      dispararRemessaOmie(novaRequisicao, db, req.app.get('io')).catch(errRem => {
        console.error(`[OMIE REMESSA] ❌ Erro assíncrono ao gerar remessa (balcão):`, errRem.message);
      });
    }

    // Emite notificação de nova requisição
    notificationService.notificarMudancaStatus(req.app.get('io'), {
      tipo: 'requisicao',
      id: novaRequisicao.id,
      novoStatus: novaRequisicao.status,
      mensagem: isBalcaoFinalizado
        ? `Saída de balcão concluída (#${novaRequisicao.id})`
        : `Nova Requisição gerada: ${novaRequisicao.status}`
    });

    try {
      const io = req.app.get('io');
      if (io) {
        io.emit('produtos_atualizados');
      }
    } catch { /* erro ignorado */ }

    res.status(201).json({
      message: isBalcaoFinalizado ? 'Saída concluída com sucesso' : 'Requisição salva com sucesso',
      requisicao: novaRequisicao
    });
  } catch (error) {
    res.status(500).json({ message: 'Erro interno ao salvar requisição', error: error.message });
  }
});

// ============================================================
// PUT /:id — Atualizar Requisição
// ============================================================
router.put('/:id', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;

    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ? OR numero_os = ?`, [id, id]);
    if (!row) return res.status(404).json({ message: 'Requisição não encontrada' });

    let reqObj = dbRowToReq(row);

    // Se vier atualização de itens, preserva quantidade_original
    if (Array.isArray(req.body.itens)) {
      const itensOriginais = reqObj.itens || [];
      req.body.itens = req.body.itens.map(novoItem => {
        const itemAntigo = itensOriginais.find(i => String(i.codigo) === String(novoItem.codigo));
        const qtdOrig = novoItem.quantidade_original !== undefined
          ? novoItem.quantidade_original
          : (itemAntigo?.quantidade_original !== undefined ? itemAntigo.quantidade_original : (itemAntigo?.quantidade ?? novoItem.quantidade));
        const foiAlterado = Boolean(novoItem.alterado_por_compras || (qtdOrig && Number(qtdOrig) !== Number(novoItem.quantidade)));
        return {
          ...novoItem,
          quantidade_original: qtdOrig,
          alterado_por_compras: foiAlterado
        };
      });
    }

    reqObj = { ...reqObj, ...req.body };
    await saveReq(db, row.id, reqObj);

    const io = req.app.get('io');
    if (io) {
      io.emit('produtos_atualizados');
      io.emit('requisicoes_atualizadas');
    }

    // Notificar se o status ou status_compras mudou
    if (req.body.status || req.body.status_compras) {
      notificationService.notificarMudancaStatus(io, {
        tipo: 'requisicao',
        id: reqObj.id,
        novoStatus: req.body.status || req.body.status_compras,
        mensagem: `Requisição atualizada para: ${req.body.status || req.body.status_compras}`
      });
    }

    res.json({ message: 'Requisição atualizada com sucesso', requisicao: reqObj });
  } catch (error) {
    res.status(500).json({ message: 'Erro ao atualizar requisição', error: error.message });
  }
});

// ============================================================
// ============================================================
// POST /:id/cancelar — Cancelamento com Auditoria e Trava de Segurança
// ============================================================
router.post('/:id/cancelar', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;
    const { motivo, canceladoPor, setorCancelamento, etapaNoMomento } = req.body || {};

    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ? OR numero_os = ?`, [id, id]);
    if (!row) return res.status(404).json({ message: 'Requisição não encontrada' });

    let reqObj = dbRowToReq(row);

    if (reqObj.status === 'cancelado') {
      return res.status(400).json({ message: 'Esta requisição já está cancelada.' });
    }

    // 1. Validação obrigatória do motivo (mínimo 5 caracteres)
    const motivoTexto = (motivo || '').trim();
    if (!motivoTexto || motivoTexto.length < 5) {
      return res.status(400).json({
        message: 'O motivo do cancelamento é obrigatório e deve conter no mínimo 5 caracteres.'
      });
    }

    const ehFluxoCompras = reqObj.tipo === 'reposicao' || Boolean(reqObj.status_compras);

    if (ehFluxoCompras) {
      // === TRAVA DE SEGURANÇA BACK-END (COMPRAS) ===
      const statusComp = String(reqObj.status_compras || '').toLowerCase();
      const temPedidosOmie = Array.isArray(reqObj.pedidos_omie) && reqObj.pedidos_omie.length > 0;
      const temRecebimento = Boolean(reqObj.recebimentoFisico || reqObj.recebimento_fisico || reqObj.nota_fiscal_vinculada || reqObj.chave_nfe || reqObj.chaveNfe);

      const statusBloqueados = ['pedido_gerado', 'aguardando_nfe', 'concluido', 'entregue', 'finalizado'];
      const estaBloqueado =
        temPedidosOmie ||
        temRecebimento ||
        statusBloqueados.includes(statusComp) ||
        statusBloqueados.includes(String(reqObj.status || '').toLowerCase());

      if (estaBloqueado) {
        return res.status(403).json({
          message: 'Operação não permitida: Requisições com pedidos gerados na Omie, NF-e vinculada ou em fase de recebimento não podem ser canceladas.'
        });
      }

      // Trava de permissão do Almoxarifado no Compras: só pode cancelar na fila inicial
      if (setorCancelamento === 'Almoxarifado') {
        const estaNaFilaInicial = !reqObj.status_compras ||
          reqObj.status_compras === 'pendente_cotacao';

        if (!estaNaFilaInicial) {
          return res.status(403).json({
            message: 'Operação não permitida: O Almoxarifado só pode cancelar a requisição enquanto ela estiver na fila inicial de cotação.'
          });
        }
      }
    } else {
      // === TRAVA DE SEGURANÇA BACK-END (SAÍDAS DE PEÇAS / REMESSAS ALMOXARIFADO) ===
      if (reqObj.remessa_omie?.concluida === true) {
        return res.status(400).json({
          message: 'Não é possível cancelar uma requisição cuja remessa já foi Concluída/Faturada na Omie. Para itens não utilizados, utilize a Devolução de Peças.'
        });
      }

      // Cancela a Remessa na Omie se houver remessa gerada
      const nCodRem = Number(reqObj.remessa_omie?.nCodRem || 0);
      const cCodIntRem = reqObj.remessa_omie?.cCodIntRem || `REQ-${id}`;
      if (nCodRem > 0 || cCodIntRem) {
        try {
          await omieRemessaService.cancelarRemessa(nCodRem, cCodIntRem);
        } catch (eRem) {
          console.warn('[OMIE REMESSA] Aviso ao cancelar remessa:', eRem.message);
        }
      }

      // Estorno dos produtos no estoque local
      await estornarEstoqueRequisicao(db, reqObj);

      if (reqObj.remessa_omie) {
        reqObj.remessa_omie.concluida = false;
        reqObj.remessa_omie.status = 'cancelada';
        reqObj.remessa_omie.cancelada = 'S';
        reqObj.remessa_omie.dataCancelamento = new Date().toISOString();
      }
    }

    // === GRAVAÇÃO IMUTÁVEL DE AUDITORIA ===
    const dataIso = new Date().toISOString();
    reqObj.status = 'cancelado';
    reqObj.status_compras = 'cancelado';
    reqObj.cancelado_em = dataIso;
    reqObj.dataCancelamento = dataIso;
    reqObj.motivo_cancelamento = motivoTexto;
    reqObj.motivoCancelamento = motivoTexto;

    reqObj.cancelamento = {
      canceladoPor: (canceladoPor || 'Usuário').trim(),
      setorCancelamento: setorCancelamento || (ehFluxoCompras ? 'Compras' : 'Almoxarifado'),
      etapaNoMomento: etapaNoMomento || reqObj.status_compras || (ehFluxoCompras ? 'Fila Inicial' : 'Saída de Balcão'),
      dataHora: dataIso,
      motivo: motivoTexto
    };

    reqObj.historico_status = reqObj.historico_status || [];
    reqObj.historico_status.push({
      status: 'cancelado',
      data: dataIso,
      motivo: motivoTexto,
      canceladoPor: reqObj.cancelamento.canceladoPor,
      setor: reqObj.cancelamento.setorCancelamento
    });

    await saveReq(db, row.id, reqObj);

    // === WEBSOCKETS E NOTIFICAÇÃO ===
    const io = req.app.get('io');
    if (io) {
      io.emit('produtos_atualizados');
      io.emit('requisicoes_atualizadas');
      io.emit('diretoria_atualizada', {
        tipo: 'REQUISICAO_CANCELADA',
        referenciaId: reqObj.id,
        timestamp: dataIso
      });
    }

    try {
      notificationService.notificarMudancaStatus(io, {
        tipo: 'requisicao',
        id: reqObj.id,
        novoStatus: 'cancelado',
        mensagem: `Requisição #${reqObj.id} cancelada (${reqObj.cancelamento.setorCancelamento}). Motivo: ${motivoTexto}`
      });
    } catch { /* erro ignorado */ }

    res.json({
      message: 'Requisição cancelada com sucesso.',
      requisicao: reqObj
    });
  } catch (error) {
    res.status(500).json({ message: 'Erro ao cancelar requisição', error: error.message });
  }
});


// ============================================================
// POST /:id/solicitar-destravamento — Compras solicita alteração de cotação já homologada (etapa 1 de 2)
// A cotação permanece travada até a Diretoria autorizar (POST /api/diretoria/compras/:id/deliberar-destravamento)
// ============================================================
router.post('/:id/solicitar-destravamento', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;
    const { motivo, usuario } = req.body || {};

    const motivoTexto = String(motivo || '').trim();
    if (motivoTexto.length < 5) {
      return res.status(400).json({ message: 'Informe o motivo da solicitação de alteração (mínimo 5 caracteres).' });
    }
    const solicitadoPor = String(usuario || 'Comprador (Suprimentos)').trim();

    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [id]);
    if (!row) return res.status(404).json({ message: 'Requisição não encontrada' });

    let reqObj = dbRowToReq(row);

    const statusComp = String(reqObj.status_compras || '').toLowerCase();
    const stDiretoria = String(reqObj.status_aprovacao_diretoria || '').toUpperCase();
    const temPedidosOmie = Array.isArray(reqObj.pedidos_omie) && reqObj.pedidos_omie.length > 0;
    const temRecebimento = Boolean(reqObj.recebimentoFisico || reqObj.recebimento_fisico || reqObj.nota_fiscal_vinculada || reqObj.chave_nfe || reqObj.chaveNfe);
    const statusBloqueados = ['pedido_gerado', 'aguardando_nfe', 'concluido', 'entregue', 'finalizado'];

    if (
      temPedidosOmie ||
      temRecebimento ||
      statusBloqueados.includes(statusComp) ||
      statusBloqueados.includes(String(reqObj.status || '').toLowerCase())
    ) {
      return res.status(403).json({
        message: 'Operação não permitida: requisições com pedidos gerados ou em fase de recebimento não podem ter alteração solicitada.'
      });
    }

    if (statusComp !== 'em_orcamento' || stDiretoria !== 'AUTORIZADO') {
      return res.status(400).json({
        message: 'Somente cotações em orçamento e já autorizadas pela Diretoria podem ter alteração solicitada.'
      });
    }

    const dataIso = new Date().toISOString();

    // Oculta a aprovação vigente do Histórico da Diretoria (o snapshot permanece no JSON para auditoria)
    if (Array.isArray(reqObj.historico_deliberacoes)) {
      for (let i = reqObj.historico_deliberacoes.length - 1; i >= 0; i--) {
        const delib = reqObj.historico_deliberacoes[i];
        if (delib && (delib.status === 'AUTORIZADO' || delib.acao === 'aprovar')) {
          delib.oculta_por_destravamento = true;
          break;
        }
      }
    }

    reqObj.status_aprovacao_diretoria = 'AGUARDANDO_DESTRAVAMENTO';
    reqObj.solicitacao_destravamento = {
      status: 'PENDENTE',
      motivo: motivoTexto,
      solicitadoPor,
      data: dataIso
    };

    if (!Array.isArray(reqObj.historico_aprovacoes)) reqObj.historico_aprovacoes = [];
    reqObj.historico_aprovacoes.push({
      etapa: 'SOLICITACAO_DESTRAVAMENTO',
      data: dataIso,
      usuario: solicitadoPor,
      motivo: motivoTexto
    });

    await saveReq(db, row.id, reqObj);

    await diretoriaService.notificarDiretoria(req.app.get('io'), {
      tipo: 'SOLICITACAO_DESTRAVAMENTO',
      titulo: `Solicitação de alteração: Req. #${String(row.id).split('-')[0]}`,
      mensagem: `${solicitadoPor} solicitou alteração de uma cotação já autorizada. Motivo: ${motivoTexto}`,
      referenciaId: row.id
    });

    res.json({ message: 'Solicitação enviada à Diretoria. Aguarde a autorização para editar a cotação.', requisicao: reqObj });
  } catch (error) {
    res.status(500).json({ message: 'Erro ao solicitar alteração da cotação', error: error.message });
  }
});

// ============================================================
// POST /:id/resolver-divergencia
// ============================================================
router.post('/:id/resolver-divergencia', async (req, res) => {
  try {
    const db = await getDb();
    const io = req.app.get('io');
    const { id } = req.params;
    const { acao, notaDevolucao, valorAbatimento, observacaoResolucao } = req.body;

    const resultado = await resolverDivergenciaCompras({
      reqId: id,
      acao,
      notaDevolucao,
      valorAbatimento,
      observacaoResolucao,
      db,
      io
    });

    res.json({ message: 'Divergência tratada com sucesso!', requisicao: resultado.requisicao });
  } catch (err) {
    res.status(500).json({ message: 'Erro ao resolver divergência', error: err.message });
  }
});

class ErroRequisicao extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

async function comTransacaoRequisicao(db, fn) {
  if (!db?.pool || typeof db.pool.getConnection !== 'function') {
    return fn(db);
  }
  const conn = await db.pool.getConnection();
  const tx = {
    driver: db.driver,
    async run(sql, params = []) {
      const [result] = await conn.query(sql, params);
      return result;
    },
    async all(sql, params = []) {
      const [rows] = await conn.query(sql, params);
      return rows;
    },
    async get(sql, params = []) {
      const [rows] = await conn.query(sql, params);
      return rows[0] || null;
    }
  };
  try {
    await conn.beginTransaction();
    const resultado = await fn(tx);
    await conn.commit();
    return resultado;
  } catch (err) {
    try { await conn.rollback(); } catch { /* ignore */ }
    throw err;
  } finally {
    conn.release();
  }
}

async function buscarRequisicaoParaEdicao(tx, id) {
  const forUpdate = tx?.driver === 'mysql' ? ' FOR UPDATE' : '';
  return tx.get(`SELECT * FROM requisicoes WHERE id = ? OR numero_os = ?${forUpdate}`, [id, id]);
}

function isOrigemAlmoxarifado(setorOrigem) {
  return String(setorOrigem || '').trim().toLowerCase() === 'almoxarifado';
}

function encontrarItemDuplicado(itens, produto, isAlmoxarifado) {
  const lista = Array.isArray(itens) ? itens : [];
  const codProdBruto = produto?.codigo ? String(produto.codigo).trim() : '';
  const codProdUpper = codProdBruto.toUpperCase();
  const descProdUpper = String(produto?.descricao || '').trim().toUpperCase();
  const ehGenericoOuAvulso = !codProdUpper ||
    codProdUpper === 'NOVO' ||
    codProdUpper.startsWith('NOVO-') ||
    codProdUpper.startsWith('AVULSO') ||
    codProdUpper === 'S/COD' ||
    Boolean(produto?.isAvulso);

  if (isAlmoxarifado) {
    return lista.findIndex(i => {
      if (!ehGenericoOuAvulso) {
        return String(i?.codigo || '').trim().toUpperCase() === codProdUpper;
      }
      return Boolean(descProdUpper) && String(i?.descricao || '').trim().toUpperCase() === descProdUpper;
    });
  }

  return lista.findIndex(i => {
    if (produto.codigo && produto.codigo !== 'NOVO' && !String(produto.codigo).startsWith('NOVO')) {
      return i.codigo === produto.codigo;
    }
    return i.descricao?.trim().toUpperCase() === produto.descricao?.trim().toUpperCase();
  });
}

// ============================================================
// VALIDAÇÃO DE EDIÇÃO DE ITENS
// ============================================================
function validarEdicaoItensRequisicao(reqObj, { setorOrigem } = {}) {
  const statusGeral = String(reqObj?.status || '').toLowerCase();
  const statusCompras = String(reqObj?.status_compras || '').toLowerCase();
  const statusComprasEfetivo = statusCompras || 'pendente_cotacao';

  if (statusGeral === 'cancelado' || statusCompras === 'cancelado') {
    return {
      permitido: false,
      status: 409,
      message: 'Requisição cancelada não permite alterar, adicionar ou remover itens.'
    };
  }

  if (isOrigemAlmoxarifado(setorOrigem)) {
    if (statusCompras && statusCompras !== 'pendente_cotacao') {
      return {
        permitido: false,
        status: 409,
        message: 'Esta requisição já avançou para cotação/concorrência no Compras e não pode mais ser editada pelo Almoxarifado.'
      };
    }
  } else if (!['pendente_cotacao', 'em_concorrencia'].includes(statusComprasEfetivo)) {
    return {
      permitido: false,
      status: 409,
      message: 'Edição de itens permitida apenas na Fila de Requisições ou na etapa de Concorrência.'
    };
  }

  if (String(reqObj?.status_aprovacao_diretoria || '').toUpperCase() === 'AUTORIZADO') {
    return {
      permitido: false,
      status: 409,
      message: 'Requisição já autorizada pela Diretoria não permite alterar, adicionar ou remover itens.'
    };
  }

  const temPedidosOmieAtivos = Array.isArray(reqObj?.pedidos_omie) &&
    reqObj.pedidos_omie.some(p => p && String(p.status || '').toLowerCase() !== 'cancelado');

  if (temPedidosOmieAtivos) {
    return {
      permitido: false,
      status: 409,
      message: 'Requisição com pedidos de compra ativos na Omie não permite alteração de itens.'
    };
  }

  return { permitido: true };
}

function registrarHistoricoItem(reqObj, { acao, codigo, descricao, quantidade, quantidadeAnterior, usuario, origem }) {
  if (!Array.isArray(reqObj.historico_itens)) {
    reqObj.historico_itens = [];
  }
  const origemFinal = origem || 'Compras';
  const nomeUsuario = usuario && String(usuario).trim()
    ? String(usuario).trim()
    : (origemFinal === 'Almoxarifado' ? 'Almoxarifado' : 'Compras');
  reqObj.historico_itens.push({
    acao,
    origem: origemFinal,
    codigo: codigo || '',
    descricao: descricao || '',
    quantidade: quantidade !== undefined && quantidade !== null ? Number(quantidade) : null,
    quantidadeAnterior: quantidadeAnterior !== undefined && quantidadeAnterior !== null ? Number(quantidadeAnterior) : null,
    etapa: reqObj.status_compras || 'pendente_cotacao',
    usuario: nomeUsuario,
    data: new Date().toISOString()
  });
}

// ============================================================
// POST /:id/substituir-item
// ============================================================
router.post('/:id/substituir-item', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;
    const { codigoOriginal, produtoSubstituto, motivo, usuario, setorOrigem } = req.body;

    if (!codigoOriginal || !produtoSubstituto || !produtoSubstituto.codigo || !produtoSubstituto.descricao) {
      return res.status(400).json({ message: 'Código original e produto substituto válidos são obrigatórios.' });
    }

    const origemRegistro = isOrigemAlmoxarifado(setorOrigem) ? 'Almoxarifado' : 'Compras';

    const reqObj = await comTransacaoRequisicao(db, async (tx) => {
      const row = await buscarRequisicaoParaEdicao(tx, id);
      if (!row) throw new ErroRequisicao(404, 'Requisição não encontrada');

      const obj = dbRowToReq(row);
      const validacao = validarEdicaoItensRequisicao(obj, { setorOrigem: setorOrigem || 'Compras' });
      if (!validacao.permitido) {
        throw new ErroRequisicao(validacao.status, validacao.message);
      }

      const itemIndex = (obj.itens || []).findIndex(i => String(i.codigo) === String(codigoOriginal));
      if (itemIndex === -1) throw new ErroRequisicao(404, 'Item original não encontrado na requisição');

      const itemOriginal = obj.itens[itemIndex];
      obj.itens[itemIndex] = {
        ...itemOriginal,
        codigo: produtoSubstituto.codigo,
        descricao: produtoSubstituto.descricao,
        valor_unitario: produtoSubstituto.valor_unitario || itemOriginal.valor_unitario,
        substituicao: {
          codigoOriginal: itemOriginal.codigo,
          descricaoOriginal: itemOriginal.descricao,
          motivo,
          data: new Date().toISOString()
        }
      };

      registrarHistoricoItem(obj, {
        acao: 'substituido',
        codigo: produtoSubstituto.codigo,
        descricao: `${produtoSubstituto.descricao} (substituiu ${itemOriginal.codigo} - ${itemOriginal.descricao})`,
        quantidade: Number(itemOriginal.quantidade) || 0,
        quantidadeAnterior: Number(itemOriginal.quantidade) || 0,
        usuario,
        origem: origemRegistro
      });

      await saveReq(tx, row.id, obj);
      return obj;
    });

    const io = req.app.get('io');
    if (io) {
      io.emit('produtos_atualizados');
      io.emit('requisicoes_atualizadas');
    }

    res.json({ message: 'Substituição registrada com sucesso', requisicao: reqObj });
  } catch (error) {
    if (error instanceof ErroRequisicao) {
      return res.status(error.status).json({ message: error.message, ...error.extra });
    }
    res.status(500).json({ message: 'Erro ao registrar substituição', error: error.message });
  }
});

// ============================================================
// POST /:id/adicionar-item
// ============================================================
router.post('/:id/adicionar-item', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;
    const { produto, quantidade, usuario, setorOrigem, bloquearDuplicidade } = req.body;

    const qtdNum = Number(quantidade);
    if (!produto || isNaN(qtdNum) || qtdNum <= 0) {
      return res.status(400).json({ message: 'Produto e quantidade válida (> 0) são obrigatórios' });
    }

    const ehAlmoxarifado = isOrigemAlmoxarifado(setorOrigem);
    const origemRegistro = ehAlmoxarifado ? 'Almoxarifado' : 'Compras';

    const reqObj = await comTransacaoRequisicao(db, async (tx) => {
      const row = await buscarRequisicaoParaEdicao(tx, id);
      if (!row) throw new ErroRequisicao(404, 'Requisição não encontrada');

      const obj = dbRowToReq(row);
      const validacao = validarEdicaoItensRequisicao(obj, { setorOrigem });
      if (!validacao.permitido) {
        throw new ErroRequisicao(validacao.status, validacao.message);
      }

      obj.itens = obj.itens || [];

      const itemIndex = encontrarItemDuplicado(obj.itens, produto, ehAlmoxarifado);

      if (itemIndex !== -1) {
        if (ehAlmoxarifado || bloquearDuplicidade === true) {
          throw new ErroRequisicao(
            409,
            'Este produto já está incluído nesta requisição. Edite a quantidade do item existente em vez de adicioná-lo novamente.'
          );
        }

        const qtdAnterior = Number(obj.itens[itemIndex].quantidade) || 0;
        const novaQtd = qtdAnterior + qtdNum;
        obj.itens[itemIndex].quantidade = novaQtd;
        registrarHistoricoItem(obj, {
          acao: 'adicionado',
          codigo: obj.itens[itemIndex].codigo,
          descricao: obj.itens[itemIndex].descricao,
          quantidade: novaQtd,
          quantidadeAnterior: qtdAnterior,
          usuario,
          origem: origemRegistro
        });
      } else {
        const codBruto = produto.codigo ? String(produto.codigo).trim() : '';
        const ehGenerico = !codBruto || codBruto.toUpperCase() === 'NOVO' || codBruto.toUpperCase() === 'S/COD';
        const codNovoFinal = ehGenerico ? `NOVO-${Math.floor(1000 + Math.random() * 9000)}-${obj.itens.length + 1}` : codBruto;
        const ehAvulso = Boolean(produto.isAvulso);
        const ehItemNovo = Boolean(produto.isItemNovo || ehAvulso);
        const novoItem = {
          codigo: codNovoFinal,
          descricao: produto.descricao,
          quantidade: qtdNum,
          quantidade_original: qtdNum,
          valor_unitario: Number(produto.valor_unitario || 0),
          unidade: produto.unidade || 'UN',
          setor: produto.setor || '-',
          isAvulso: ehAvulso,
          isItemNovo: ehItemNovo,
          aguardaPrdEntrada: Boolean(produto.aguardaPrdEntrada ?? ehAvulso),
          observacao: produto.observacao || produto.especificacao || '',
          especificacao: produto.especificacao || produto.observacao || ''
        };
        obj.itens.push(novoItem);
        registrarHistoricoItem(obj, {
          acao: 'adicionado',
          codigo: novoItem.codigo,
          descricao: novoItem.descricao,
          quantidade: novoItem.quantidade,
          quantidadeAnterior: null,
          usuario,
          origem: origemRegistro
        });
      }

      await saveReq(tx, row.id, obj);
      return obj;
    });

    const io = req.app.get('io');
    if (io) {
      io.emit('produtos_atualizados');
      io.emit('requisicoes_atualizadas');
    }

    res.json({ message: 'Item adicionado com sucesso', requisicao: reqObj });
  } catch (error) {
    if (error instanceof ErroRequisicao) {
      return res.status(error.status).json({ message: error.message, ...error.extra });
    }
    res.status(500).json({ message: 'Erro ao adicionar item', error: error.message });
  }
});

// ============================================================
// POST /:id/remover-item
// ============================================================
router.post('/:id/remover-item', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;
    const { codigo, descricao, usuario, setorOrigem } = req.body;

    if (!codigo && !descricao) {
      return res.status(400).json({ message: 'Código ou descrição do item é obrigatório' });
    }

    const ehAlmoxarifado = isOrigemAlmoxarifado(setorOrigem);
    const origemRegistro = ehAlmoxarifado ? 'Almoxarifado' : 'Compras';

    const { reqObj, itemRemovido } = await comTransacaoRequisicao(db, async (tx) => {
      const row = await buscarRequisicaoParaEdicao(tx, id);
      if (!row) throw new ErroRequisicao(404, 'Requisição não encontrada');

      const obj = dbRowToReq(row);
      const validacao = validarEdicaoItensRequisicao(obj, { setorOrigem });
      if (!validacao.permitido) {
        throw new ErroRequisicao(validacao.status, validacao.message);
      }

      obj.itens = obj.itens || [];
      if (obj.itens.length <= 1) {
        throw new ErroRequisicao(
          400,
          'A requisição precisa ter pelo menos 1 item. Para excluir tudo, utilize "Cancelar Requisição".'
        );
      }

      const itemIndex = obj.itens.findIndex(i => {
        if (codigo && String(i.codigo) === String(codigo)) return true;
        if (descricao && i.descricao?.trim().toUpperCase() === String(descricao).trim().toUpperCase()) return true;
        return false;
      });

      if (itemIndex === -1) {
        throw new ErroRequisicao(404, 'Item não encontrado na requisição');
      }

      const [removido] = obj.itens.splice(itemIndex, 1);

      registrarHistoricoItem(obj, {
        acao: 'removido',
        codigo: removido.codigo,
        descricao: removido.descricao,
        quantidade: 0,
        quantidadeAnterior: Number(removido.quantidade) || 0,
        usuario,
        origem: origemRegistro
      });

      await saveReq(tx, row.id, obj);
      return { reqObj: obj, itemRemovido: removido };
    });

    const io = req.app.get('io');
    if (io) {
      io.emit('produtos_atualizados');
      io.emit('requisicoes_atualizadas');
    }

    res.json({ message: 'Item removido com sucesso', itemRemovido, requisicao: reqObj });
  } catch (error) {
    if (error instanceof ErroRequisicao) {
      return res.status(error.status).json({ message: error.message, ...error.extra });
    }
    res.status(500).json({ message: 'Erro ao remover item', error: error.message });
  }
});

// ============================================================
// POST /:id/alternar-ocultar-item — Oculta ou reexibe item no orçamento sem excluí-lo
// ============================================================
router.post('/:id/alternar-ocultar-item', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;
    const { codigo, descricao, ocultar, reexibirTodos, usuario } = req.body || {};

    if (!reexibirTodos && !codigo && !descricao) {
      return res.status(400).json({ message: 'Código ou descrição do item é obrigatório.' });
    }

    const reqObj = await comTransacaoRequisicao(db, async (tx) => {
      const row = await buscarRequisicaoParaEdicao(tx, id);
      if (!row) throw new ErroRequisicao(404, 'Requisição não encontrada');

      const obj = dbRowToReq(row);
      const statusGeral = String(obj.status || '').toLowerCase();
      const statusCompras = String(obj.status_compras || '').toLowerCase();
      const statusDir = String(obj.status_aprovacao_diretoria || '').toUpperCase();

      if (statusGeral === 'cancelado' || statusCompras === 'cancelado') {
        throw new ErroRequisicao(409, 'Requisição cancelada não permite ocultar ou reexibir itens.');
      }
      if (statusCompras !== 'em_orcamento') {
        throw new ErroRequisicao(409, 'Ocultar ou reexibir peças é permitido apenas na etapa de Orçamentos.');
      }
      if (statusDir === 'AUTORIZADO' || statusDir === 'AGUARDANDO_DESTRAVAMENTO') {
        throw new ErroRequisicao(409, 'Esta cotação já foi homologada pela Diretoria e não permite alterar peças visíveis.');
      }
      const temPedidosAtivos = Array.isArray(obj.pedidos_omie) &&
        obj.pedidos_omie.some(p => p && String(p.status || '').toLowerCase() !== 'cancelado');
      if (temPedidosAtivos) {
        throw new ErroRequisicao(409, 'Requisição com pedidos gerados na Omie não permite alterar peças visíveis.');
      }

      obj.itens = Array.isArray(obj.itens) ? obj.itens : [];
      const agora = new Date().toISOString();
      const nomeUsuario = String(usuario || 'Comprador (Suprimentos)').trim();

      if (reexibirTodos) {
        obj.itens = obj.itens.map((it) => {
          if (!isItemOcultoOrcamento(it)) return it;
          const copia = { ...it };
          delete copia.oculto;
          delete copia.oculto_orcamento;
          delete copia.ocultado_em;
          delete copia.ocultado_por;
          return copia;
        });
      } else {
        const idx = obj.itens.findIndex(i => {
          if (codigo && String(i.codigo) === String(codigo)) return true;
          if (descricao && i.descricao?.trim().toUpperCase() === String(descricao).trim().toUpperCase()) return true;
          return false;
        });

        if (idx === -1) {
          throw new ErroRequisicao(404, 'Item não encontrado na requisição.');
        }

        const itemAlvo = obj.itens[idx];
        const novoOculto = ocultar !== undefined ? Boolean(ocultar) : !isItemOcultoOrcamento(itemAlvo);

        if (novoOculto) {
          const qtdVisiveis = obj.itens.filter(i => !isItemOcultoOrcamento(i)).length;
          if (qtdVisiveis <= 1) {
            throw new ErroRequisicao(
              400,
              'A requisição precisa manter pelo menos 1 item visível no orçamento. Para cancelar tudo, utilize "Cancelar Requisição".'
            );
          }

          obj.itens[idx] = {
            ...itemAlvo,
            oculto: true,
            oculto_orcamento: true,
            ocultado_em: agora,
            ocultado_por: nomeUsuario
          };

          if (obj.vencedores_pre_aprovados && typeof obj.vencedores_pre_aprovados === 'object') {
            if (itemAlvo.codigo) delete obj.vencedores_pre_aprovados[itemAlvo.codigo];
            if (itemAlvo.id) delete obj.vencedores_pre_aprovados[itemAlvo.id];
          }
        } else {
          const copia = { ...itemAlvo };
          delete copia.oculto;
          delete copia.oculto_orcamento;
          delete copia.ocultado_em;
          delete copia.ocultado_por;
          obj.itens[idx] = copia;
        }
      }

      if (statusDir === 'AGUARDANDO_AUTORIZACAO') {
        const novoTotal = calcularValorTotalOrcamentoAtivo(obj);
        obj.valor_total_orcado = novoTotal;
        obj.valorEstimado = novoTotal;
      }

      await saveReq(tx, row.id, obj);
      return obj;
    });

    const io = req.app.get('io');
    if (io) {
      io.emit('produtos_atualizados');
      io.emit('requisicoes_atualizadas');
    }

    res.json({
      message: reexibirTodos
        ? 'Todas as peças ocultas foram reexibidas no orçamento.'
        : 'Visibilidade da peça atualizada com sucesso.',
      requisicao: reqObj
    });
  } catch (error) {
    if (error instanceof ErroRequisicao) {
      return res.status(error.status).json({ message: error.message, ...error.extra });
    }
    res.status(500).json({ message: 'Erro ao atualizar visibilidade do item', error: error.message });
  }
});

// ============================================================
// POST /:id/alterar-quantidade-item
// ============================================================
router.post('/:id/alterar-quantidade-item', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;
    const { codigo, descricao, quantidade, usuario, setorOrigem } = req.body;

    const qtdNum = Number(quantidade);
    if ((!codigo && !descricao) || isNaN(qtdNum) || qtdNum <= 0) {
      return res.status(400).json({ message: 'Código (ou descrição) e quantidade válida (> 0) são obrigatórios' });
    }

    const ehAlmoxarifado = isOrigemAlmoxarifado(setorOrigem);
    const origemRegistro = ehAlmoxarifado ? 'Almoxarifado' : 'Compras';

    const reqObj = await comTransacaoRequisicao(db, async (tx) => {
      const row = await buscarRequisicaoParaEdicao(tx, id);
      if (!row) throw new ErroRequisicao(404, 'Requisição não encontrada');

      const obj = dbRowToReq(row);
      const validacao = validarEdicaoItensRequisicao(obj, { setorOrigem });
      if (!validacao.permitido) {
        throw new ErroRequisicao(validacao.status, validacao.message);
      }

      obj.itens = obj.itens || [];

      let itemIndex = codigo ? obj.itens.findIndex(i => String(i.codigo) === String(codigo)) : -1;
      if (itemIndex === -1 && descricao) {
        const descNorm = String(descricao).trim().toUpperCase();
        itemIndex = obj.itens.findIndex(i => String(i.descricao || '').trim().toUpperCase() === descNorm);
      }

      if (itemIndex === -1) {
        throw new ErroRequisicao(404, 'Item não encontrado na requisição');
      }

      const itemAtual = obj.itens[itemIndex];
      const qtdAnterior = Number(itemAtual.quantidade) || 0;

      if (ehAlmoxarifado) {
        itemAtual.quantidade = qtdNum;
        itemAtual.quantidade_original = qtdNum;
        itemAtual.alterado_por_compras = false;
      } else {
        if (itemAtual.quantidade_original === undefined || itemAtual.quantidade_original === null) {
          itemAtual.quantidade_original = qtdAnterior || qtdNum;
        }
        itemAtual.quantidade = qtdNum;
        itemAtual.alterado_por_compras = true;
      }
      itemAtual.data_alteracao_quantidade = new Date().toISOString();

      registrarHistoricoItem(obj, {
        acao: 'quantidade_alterada',
        codigo: itemAtual.codigo,
        descricao: itemAtual.descricao,
        quantidade: qtdNum,
        quantidadeAnterior: qtdAnterior,
        usuario,
        origem: origemRegistro
      });

      await saveReq(tx, row.id, obj);
      return obj;
    });

    const io = req.app.get('io');
    if (io) {
      io.emit('produtos_atualizados');
      io.emit('requisicoes_atualizadas');
    }

    res.json({ message: 'Quantidade alterada com sucesso', requisicao: reqObj });
  } catch (error) {
    if (error instanceof ErroRequisicao) {
      return res.status(error.status).json({ message: error.message, ...error.extra });
    }
    res.status(500).json({ message: 'Erro ao alterar quantidade', error: error.message });
  }
});

// ============================================================
// HELPER: Validar se todos os pedidos Omie da requisicao sao validos
// ============================================================
function isPedidoOmieValido(pedido) {
  if (!pedido || !pedido.numeroPedido) return false;
  const numStr = String(pedido.numeroPedido).trim().toUpperCase();
  if (!numStr || numStr.startsWith('ERRO') || numStr.startsWith('PED-')) return false;
  if (pedido.resultado_omie?.erro === true || pedido.erro === true) return false;
  return true;
}

function validarPedidosOmieParaConcluir(reqObj) {
  const pedidos = Array.isArray(reqObj?.pedidos_omie) ? reqObj.pedidos_omie : [];
  if (pedidos.length === 0) {
    return {
      valido: false,
      pedidosPendentes: ['Sem pedido Omie gerado'],
      mensagem: 'Nao e possivel avancar para Entrada no Estoque: esta requisicao nao possui nenhum pedido sincronizado com a Omie.'
    };
  }

  const pendentes = [];
  for (let idx = 0; idx < pedidos.length; idx++) {
    const p = pedidos[idx];
    if (!isPedidoOmieValido(p)) {
      const idPed = p?.numeroPedido || `Pedido #${idx + 1}`;
      const fornInfo = p?.fornecedorId ? ` (Fornecedor ID ${p.fornecedorId})` : '';
      const motivo = p?.motivoErro || p?.resultado_omie?.mensagem || '';
      pendentes.push(`${idPed}${fornInfo}${motivo ? ` - ${motivo}` : ''}`);
    }
  }

  if (pendentes.length > 0) {
    return {
      valido: false,
      pedidosPendentes: pendentes,
      mensagem: `Nao e possivel avancar para Entrada no Estoque: existem pedidos pendentes de sincronizacao ou com erro na Omie (${pendentes.join(' | ')}). Sincronize todos os pedidos antes de avancar.`
    };
  }

  return { valido: true, pedidosPendentes: [], mensagem: '' };
}

// ============================================================
// POST /:id/avancar-etapa
// ============================================================
router.post('/:id/avancar-etapa', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;
    const { novoStatus } = req.body;

    if (!novoStatus) return res.status(400).json({ message: 'O novo status é obrigatório' });

    // Validações e chamadas externas (Omie) antes de abrir lock transacional no banco local
    if (novoStatus === 'concluido') {
      const rowPre = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [id]);
      if (!rowPre) return res.status(404).json({ message: 'Requisição não encontrada' });
      const reqPre = dbRowToReq(rowPre);

      const validacao = validarPedidosOmieParaConcluir(reqPre);
      if (!validacao.valido) {
        return res.status(400).json({
          message: validacao.mensagem,
          pedidosPendentes: validacao.pedidosPendentes
        });
      }

      if (reqPre.pedidos_omie) {
        console.log(`[COMPRAS] Iniciando avanco de etapa na Omie para 'Faturamento pelo Fornecedor' (Etapa 20)...`);
        for (const pedido of reqPre.pedidos_omie) {
          const idOmieParaAlterar = pedido.nCodPed || pedido.numeroPedido;
          if (idOmieParaAlterar && !String(idOmieParaAlterar).startsWith('ERRO')) {
            try {
              const resultOmie = await omiePedidosService.alterarEtapaPedido(idOmieParaAlterar, '20');
              if (resultOmie.erro) {
                console.error(`[COMPRAS] Falha na Omie para o pedido ${pedido.numeroPedido} (ID: ${idOmieParaAlterar}): ${resultOmie.mensagem || resultOmie.faultcode}`);
                return res.status(500).json({ message: `Falha na integração com a Omie (Pedido ${pedido.numeroPedido}): ${resultOmie.mensagem || resultOmie.faultcode}` });
              }
              console.log(`[COMPRAS] Pedido ${pedido.numeroPedido} (ID: ${idOmieParaAlterar}) agora esta aguardando Faturamento (Etapa 20) na Omie!`);
            } catch (e) {
              console.error(`[COMPRAS] Erro de conexao ao alterar etapa na Omie para o pedido ${pedido.numeroPedido}:`, e.message);
              return res.status(500).json({ message: `Erro de rede ao comunicar com a Omie (Pedido ${pedido.numeroPedido}): ${e.message}` });
            }
          } else {
            console.log(`[COMPRAS] Ignorando pedido com ID invalido: ${pedido.numeroPedido}`);
          }
        }
      }
    }

    // Só atualiza o banco local dentro de transação com lock de linha (FOR UPDATE)
    const reqObj = await comTransacaoRequisicao(db, async (tx) => {
      const forUpdate = tx?.driver === 'mysql' ? ' FOR UPDATE' : '';
      const row = await tx.get(`SELECT * FROM requisicoes WHERE id = ?${forUpdate}`, [id]);
      if (!row) throw new ErroRequisicao(404, 'Requisição não encontrada');

      const obj = dbRowToReq(row);
      if (String(obj.status || '').toLowerCase() === 'cancelado' || String(obj.status_compras || '').toLowerCase() === 'cancelado') {
        throw new ErroRequisicao(409, 'Requisição cancelada não pode avançar de etapa.');
      }

      obj.status_compras = novoStatus;
      if (novoStatus === 'pedido_gerado') {
        obj.mapeamento_concluido = false;
      }
      obj.historico_status = obj.historico_status || [];
      obj.historico_status.push({ status: novoStatus, data: new Date().toISOString() });

      await saveReq(tx, row.id, obj);
      return obj;
    });

    const io = req.app.get('io');
    if (io) {
      io.emit('produtos_atualizados');
      io.emit('requisicoes_atualizadas');
    }

    // Emite notificação da mudança de etapa
    notificationService.notificarMudancaStatus(io, {
      tipo: 'requisicao',
      id: reqObj.id,
      novoStatus: novoStatus,
      mensagem: `A Requisição mudou de etapa: ${novoStatus}`
    });

    res.json({ message: `Requisição avançada para ${novoStatus} com sucesso`, requisicao: reqObj });
  } catch (error) {
    if (error instanceof ErroRequisicao) {
      return res.status(error.status).json({ message: error.message, ...error.extra });
    }
    res.status(500).json({ message: 'Erro ao avançar etapa', error: error.message });
  }
});

// ============================================================
// POST /:id/voltar-compras — Estorno seguro de EntradaEstoque para Compras
// ============================================================
router.post('/:id/voltar-compras', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;
    const { motivo } = req.body || {};

    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [id]);
    if (!row) return res.status(404).json({ message: 'Requisição não encontrada' });

    let reqObj = dbRowToReq(row);

    const jaRecebidoFisicamente =
      Boolean(reqObj.dataRecebimentoFisico) ||
      Boolean(reqObj.recebimentoFisico) ||
      reqObj.status_compras === 'entregue' ||
      reqObj.status_compras === 'entregue_parcial' ||
      reqObj.status_compras === 'entregue_consumo';

    if (jaRecebidoFisicamente) {
      return res.status(400).json({
        message: 'Nao e possivel retornar para Compras uma requisicao que ja possui recebimento fisico registrado no Almoxarifado.'
      });
    }

    // Regra de seguranca: preserva integralmente reqObj.pedidos_omie (nao apaga nem desvincula pedidos ja sincronizados)
    reqObj.status_compras = 'pedido_gerado';
    reqObj.mapeamento_concluido = false;
    reqObj.historico_status = reqObj.historico_status || [];
    reqObj.historico_status.push({
      status: 'pedido_gerado',
      acao: 'estorno_entrada_estoque',
      motivo: motivo || 'Retornado da Entrada no Estoque para Compras para sincronizacao/ajustes.',
      data: new Date().toISOString()
    });

    await saveReq(db, id, reqObj);

    const io = req.app.get('io');
    if (io) {
      io.emit('produtos_atualizados');
      io.emit('requisicoes_atualizadas');
    }

    notificationService.notificarMudancaStatus(io, {
      tipo: 'requisicao',
      id: reqObj.id,
      novoStatus: 'pedido_gerado',
      mensagem: `A Requisição #${String(reqObj.id).split('-')[0]} retornou para Compras / Pedidos.`
    });

    res.json({
      message: 'Requisição retornada para Compras / Pedidos com sucesso. Os pedidos já sincronizados foram preservados.',
      requisicao: reqObj
    });
  } catch (error) {
    console.error('Erro ao retornar requisicao para Compras:', error);
    res.status(500).json({ message: 'Erro ao retornar requisição para Compras', error: error.message });
  }
});

// ============================================================
// POST /:id/gerar-pedidos — Gerar Pedidos de Compra na Omie
// ============================================================
router.post('/:id/gerar-pedidos', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;
    const { vencedores } = req.body;

    if (!vencedores || Object.keys(vencedores).length === 0) {
      return res.status(400).json({ message: 'Nenhum vencedor informado' });
    }

    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [id]);
    if (!row) return res.status(404).json({ message: 'Requisição não encontrada' });

    let reqObj = dbRowToReq(row);

    // Trava de Alçada: Exige homologação formal da Diretoria Executiva
    if (reqObj.status_aprovacao_diretoria !== 'AUTORIZADO') {
      return res.status(400).json({
        message: 'Esta cotação precisa da homologação formal da Diretoria antes de gerar os pedidos na Omie. Solicite a autorização no Dashboard da Diretoria.'
      });
    }

    // Garante que a assinatura oficial da diretoria esteja cravada na requisição ao gerar pedidos
    if (reqObj.status_aprovacao_diretoria === 'AUTORIZADO' && !reqObj.assinatura_diretoria) {
      try {
        const dadosAssinatura = await diretoriaService.obterAssinaturaDiretoria();
        if (dadosAssinatura?.assinatura) {
          reqObj.assinatura_diretoria = dadosAssinatura.assinatura;
          reqObj.diretor_aprovador = reqObj.diretor_aprovador || dadosAssinatura.nome || 'Kazunori Yamaguchi';
          await saveReq(db, id, reqObj);
        }
      } catch { /* erro ignorado */ }
    }

    const produtos = await getProdutosDb();

    const itensPorFornecedor = {};
    const errosProdutosPorFornecedor = {};
    let bloqueioGlobalApiOmie = null;

    for (const [codigoItemStr, cotacaoId] of Object.entries(vencedores)) {
      const itemReq = (reqObj.itens || []).find(i => i.codigo === codigoItemStr || String(i.id || '') === String(codigoItemStr));
      if (!itemReq || isItemOcultoOrcamento(itemReq) || !itemReq.cotacoes) continue;

      const cotacaoVencedora = itemReq.cotacoes.find(c => c.id === cotacaoId);
      if (!cotacaoVencedora) continue;

      const fornecedorId = cotacaoVencedora.fornecedorId;
      const codigoAtualItem = itemReq.codigo || codigoItemStr;
      const produtoOmie = produtos.find(p => p.codigo === codigoAtualItem);
      let codigoProdutoOmie = itemReq.codigo_produto || (produtoOmie ? produtoOmie.codigo_produto : null);
      let codigoItemFinal = codigoAtualItem;

      // Se for item novo (sem codigo_produto ou codigo temporario como NOVO- / NEW-)
      const ehTemporario = !codigoAtualItem || String(codigoAtualItem).startsWith('NOVO-') || String(codigoAtualItem).startsWith('NEW-') || !String(codigoAtualItem).startsWith('PRD');
      if (!codigoProdutoOmie || ehTemporario) {
        if (bloqueioGlobalApiOmie) {
          errosProdutosPorFornecedor[fornecedorId] = bloqueioGlobalApiOmie;
        } else {
          try {
            const isUsoConsumo = Boolean(itemReq.isUsoConsumo || reqObj.categoriaCompra === 'Compra de Material Para Uso e Consumo');
            const garantido = await omieProdutosService.garantirProdutoOmie({
              codigo_item: codigoAtualItem,
              codigo: codigoAtualItem,
              codigo_produto: codigoProdutoOmie,
              descricao: itemReq.descricao,
              unidade: itemReq.unidade || 'UN',
              ncm: itemReq.ncm || '0000.00.00',
              valor_unitario: Number(cotacaoVencedora.valorUnitario) || 0,
              tipo_item: isUsoConsumo ? '07' : '00',
              isUsoConsumo
            });

            if (garantido && !garantido.erro && garantido.nCodProd) {
              codigoProdutoOmie = garantido.nCodProd;
              codigoItemFinal = garantido.cProduto;

              const mudouCodigo = codigoItemFinal && codigoItemFinal !== itemReq.codigo;
              const mudouIdOmie = codigoProdutoOmie !== itemReq.codigo_produto;
              if (mudouCodigo || mudouIdOmie) {
                const codAntigo = itemReq.codigo;
                console.log(`[REQUISICAO] Codigo do item atualizado e persistido imediatamente na requisicao: ${codAntigo} -> ${codigoItemFinal} (Omie ID: ${codigoProdutoOmie})`);
                itemReq.codigo = codigoItemFinal;
                itemReq.codigo_produto = codigoProdutoOmie;
                itemReq.aguardaPrdEntrada = false;
                if (reqObj.vencedores_pre_aprovados && codAntigo && reqObj.vencedores_pre_aprovados[codAntigo]) {
                  reqObj.vencedores_pre_aprovados[codigoItemFinal] = reqObj.vencedores_pre_aprovados[codAntigo];
                }
                // Persistencia imediata por produto para evitar recriacao em caso de retry
                await saveReq(db, id, reqObj);
              }
            } else {
              const msgErroProd = garantido?.mensagem || `Falha ao cadastrar/validar o produto "${itemReq.descricao || codigoAtualItem}" na Omie.`;
              console.error(`[REQUISICAO] Fail-Fast de produto em /gerar-pedidos: ${msgErroProd}`);
              errosProdutosPorFornecedor[fornecedorId] = msgErroProd;
              if (garantido?.redundant || garantido?.bloqueioApi) {
                bloqueioGlobalApiOmie = msgErroProd;
              }
            }
          } catch (errGarantir) {
            const msgExcecao = `Erro ao validar produto "${itemReq.descricao || codigoAtualItem}" na Omie: ${errGarantir.message}`;
            console.error(`[REQUISICAO] ${msgExcecao}`);
            errosProdutosPorFornecedor[fornecedorId] = msgExcecao;
          }
        }
      }

      if (!itensPorFornecedor[fornecedorId]) itensPorFornecedor[fornecedorId] = [];

      const tipo = cotacaoVencedora.tipoUnidade || 'Unidade';
      const unitariosSimples = ['Unidade', 'Peça', 'Litro', 'Metro', 'Quilo', 'UN', 'UND', 'PC', 'PÇ', 'L', 'LT', 'M', 'MT', 'KG'];
      const capacidadesFixas = {
        'Cento': 100, 'CENT': 100,
        'Milheiro': 1000, 'MIL': 1000,
        'Dúzia': 12, 'DUZ': 12,
        'Par': 2, 'PAR': 2,
        'Container IBC': 1000, 'IBC': 1000,
        'Tonelada': 1000, 'TON': 1000
      };
      const capacidadeEfetiva = capacidadesFixas[tipo] || (Number(cotacaoVencedora.quantidadePacote) > 0 ? Number(cotacaoVencedora.quantidadePacote) : 1);
      const cotouProporcaoDireta = Number(cotacaoVencedora.quantidadeCotada) > 0 && Number(itemReq.quantidade) > 0 && Number(cotacaoVencedora.quantidadeCotada) >= Number(itemReq.quantidade);
      const isEmbalagem = !unitariosSimples.includes(tipo) && capacidadeEfetiva > 1 && !cotouProporcaoDireta;

      let qtdComprar = Number(cotacaoVencedora.quantidadeCotada) > 0
        ? Number(cotacaoVencedora.quantidadeCotada)
        : Number(itemReq.quantidade);
      let valorUnitarioBase = Number(cotacaoVencedora.valorUnitario);
      let pacotesNecessarios = 1;

      if (isEmbalagem) {
        pacotesNecessarios = Number(cotacaoVencedora.quantidadeCotada) > 0
          ? Number(cotacaoVencedora.quantidadeCotada)
          : Math.ceil(Number(itemReq.quantidade) / capacidadeEfetiva);
        qtdComprar = pacotesNecessarios * capacidadeEfetiva;
        valorUnitarioBase = valorUnitarioBase / capacidadeEfetiva;
      }

      const valorIpiItem = Math.max(0, Number(cotacaoVencedora.valorIpi ?? cotacaoVencedora.valor_ipi ?? 0) || 0);
      const valorStItem = Math.max(0, Number(cotacaoVencedora.valorSt ?? cotacaoVencedora.valor_st ?? 0) || 0);
      const valorImpostoItem = Number((valorIpiItem + valorStItem).toFixed(2));

      itensPorFornecedor[fornecedorId].push({
        itemReq,
        cotacaoVencedora,
        tipo,
        isEmbalagem,
        pacotesNecessarios,
        capacidadeEfetiva,
        codigo_item: codigoProdutoOmie || codigoItemFinal,
        codigo_produto: codigoProdutoOmie || null,
        nCodProd: codigoProdutoOmie || null,
        codigo: codigoItemFinal,
        descricao: itemReq.descricao,
        unidade: itemReq.unidade || 'UN',
        ncm: itemReq.ncm || '0000.00.00',
        codigo_fornecedor: cotacaoVencedora?.codigoFornecedor ? String(cotacaoVencedora.codigoFornecedor).trim() : '',
        descricao_fornecedor: cotacaoVencedora?.descricaoFornecedor ? String(cotacaoVencedora.descricaoFornecedor).trim() : '',
        quantidade: qtdComprar,
        valorUnitarioBase,
        valor_ipi: Number(valorIpiItem.toFixed(2)),
        valor_st: Number(valorStItem.toFixed(2)),
        valor_imposto: valorImpostoItem
      });
    }

    reqObj.pedidos_omie = reqObj.pedidos_omie || [];
    console.log(`\n[EFEITO CASCATA] Iniciando Geracao de Pedidos para a Requisicao #${id}...`);

    for (const [fornecedorId, itensBase] of Object.entries(itensPorFornecedor)) {
      // Trava de Segurança: Se já gerou antes e é válido, pula (evita duplicação)
      const jaGerado = reqObj.pedidos_omie.find(p => String(p.fornecedorId) === String(fornecedorId) && isPedidoOmieValido(p));
      if (jaGerado) {
        console.log(`[EFEITO CASCATA] Anti-Duplicidade: Pedido Omie ja existe para o Fornecedor ${fornecedorId} (${jaGerado.numeroPedido}). Posicao ignorada.`);
        continue;
      }

      const consolidadoDesc = prepararItensPedidoComDescontosFornecedor(
        itensBase,
        reqObj.descontos_por_fornecedor || {},
        fornecedorId
      );
      const detalhes = consolidadoDesc.itens;
      const valorProdutosBrutoPedido = consolidadoDesc.valorProdutosBruto;
      const valorDescontoItemPedido = consolidadoDesc.valorDescontoItem;
      const valorDescontoGeralPedido = consolidadoDesc.valorDescontoGeral;
      const valorDescontosPedido = consolidadoDesc.valorDescontos;
      const valorProdutosPedido = consolidadoDesc.valorProdutos;
      const valorIpiPedido = Number(detalhes.reduce((acc, i) => acc + (Number(i.valor_ipi) || 0), 0).toFixed(2));
      const valorStPedido = Number(detalhes.reduce((acc, i) => acc + (Number(i.valor_st) || 0), 0).toFixed(2));
      const valorImpostoPedido = Number((valorIpiPedido + valorStPedido).toFixed(2));
      const valorFretePedido = Number(Number(reqObj.fretes_por_fornecedor?.[String(fornecedorId)] || 0).toFixed(2));
      const valorTotal = Number((valorProdutosPedido + valorImpostoPedido + valorFretePedido).toFixed(2));
      const erroProdutoForn = errosProdutosPorFornecedor[fornecedorId];
      const itemSemIdOmie = detalhes.find(d => !d.nCodProd || !String(d.codigo || '').toUpperCase().startsWith('PRD'));

      // FAIL-FAST: Se qualquer produto deste fornecedor falhou na Omie, NAO chama criarPedidoCompra (evita SOAP-ENV:Client-105)
      if (erroProdutoForn || itemSemIdOmie) {
        const motivoFalha = erroProdutoForn || `O produto "${itemSemIdOmie?.descricao || itemSemIdOmie?.codigo}" nao pode ser sincronizado na Omie antes da criacao do pedido.`;
        const numeroErro = `ERRO-OMIE-${Math.floor(1000 + Math.random() * 9000)}`;
        console.error(`[EFEITO CASCATA] Abortando criacao de pedido para fornecedor ${fornecedorId} devido a falha em produto: ${motivoFalha}`);

        reqObj.pedidos_omie = reqObj.pedidos_omie.filter(p => String(p.fornecedorId) !== String(fornecedorId));
        reqObj.pedidos_omie.push({
          fornecedorId,
          numeroPedido: numeroErro,
          nCodPed: null,
          erro: true,
          motivoErro: motivoFalha,
          resultado_omie: {
            erro: true,
            faultcode: 'PRODUTO_NAO_CADASTRADO_OMIE',
            mensagem: motivoFalha
          },
          itens: detalhes,
          valorProdutosBruto: valorProdutosBrutoPedido,
          valorDescontoItem: valorDescontoItemPedido,
          valorDescontoGeral: valorDescontoGeralPedido,
          valorDescontos: valorDescontosPedido,
          descontoGlobalConfig: consolidadoDesc.descontoGlobalConfig,
          valorProdutos: valorProdutosPedido,
          valorIpi: valorIpiPedido,
          valorSt: valorStPedido,
          valorImposto: valorImpostoPedido,
          valorFrete: valorFretePedido,
          valorTotal
        });

        await saveReq(db, id, reqObj);
        continue;
      }

      const idCurto = String(id).slice(-6);
      console.log(`[EFEITO CASCATA] Disparando Omie para criar pedido de compra (Fornecedor ID: ${fornecedorId})...`);

      let obsCabecalho = [];
      if (reqObj.categoriaCompra) obsCabecalho.push(`Categoria da Compra: ${reqObj.categoriaCompra}`);
      if (reqObj.projetoDestino) obsCabecalho.push(`OS / Projeto Destino: ${reqObj.projetoDestino}`);
      if (reqObj.sugestaoEntrega) {
        const [ano, mes, dia] = reqObj.sugestaoEntrega.split('-');
        const dataFormatada = `${dia}/${mes}/${ano}`;
        obsCabecalho.push(`Sugestão de Entrega: ${dataFormatada}`);
      }
      if (valorDescontosPedido > 0) obsCabecalho.push(`Descontos aplicados: R$ ${valorDescontosPedido.toFixed(2)}`);
      if (valorImpostoPedido > 0) obsCabecalho.push(`Impostos (IPI/ST): R$ ${valorImpostoPedido.toFixed(2)}`);
      if (valorFretePedido > 0) obsCabecalho.push(`Frete: R$ ${valorFretePedido.toFixed(2)}`);

      const resultadoOmie = await omiePedidosService.criarPedidoCompra({
        codigoFornecedor: Number(fornecedorId),
        etapa: "10",
        itens: detalhes,
        numeroPedido: `REQ-${idCurto}`,
        observacaoCabecalho: obsCabecalho.join(' | '),
        dataPrevisao: reqObj.sugestaoEntrega
      });

      let numeroPedidoExibicao = `ERRO-OMIE-${Math.floor(1000 + Math.random() * 9000)}`;
      let idInternoOmie = null;
      let teveErroPedido = true;
      let motivoErroPedido = null;

      if (!resultadoOmie.erro && resultadoOmie.dados && (resultadoOmie.dados.cNumero || resultadoOmie.dados.numero_pedido || resultadoOmie.dados.nCodPed)) {
        numeroPedidoExibicao = String(resultadoOmie.dados.cNumero || resultadoOmie.dados.numero_pedido || resultadoOmie.dados.nCodPed);
        idInternoOmie = resultadoOmie.dados.nCodPed ? Number(resultadoOmie.dados.nCodPed) : null;
        teveErroPedido = false;
        console.log(`[EFEITO CASCATA] Pedido criado na Omie com Sucesso! (Numero Comercial: ${numeroPedidoExibicao}, ID Interno Omie: ${idInternoOmie})`);
      } else {
        motivoErroPedido = resultadoOmie.mensagem || 'Falha ao criar pedido de compra na Omie.';
        console.error(`[EFEITO CASCATA] Erro ao gerar pedido na Omie! Retorno completo:`, JSON.stringify(resultadoOmie, null, 2));
      }

      // Limpa tentativa de erro anterior, se houver
      reqObj.pedidos_omie = reqObj.pedidos_omie.filter(p => String(p.fornecedorId) !== String(fornecedorId));

      // Salva o novo pedido gerado com número de exibição, ID interno e eventual motivo de erro
      reqObj.pedidos_omie.push({
        fornecedorId,
        numeroPedido: numeroPedidoExibicao,
        nCodPed: idInternoOmie,
        erro: teveErroPedido,
        motivoErro: motivoErroPedido,
        resultado_omie: resultadoOmie,
        itens: detalhes,
        valorProdutosBruto: valorProdutosBrutoPedido,
        valorDescontoItem: valorDescontoItemPedido,
        valorDescontoGeral: valorDescontoGeralPedido,
        valorDescontos: valorDescontosPedido,
        descontoGlobalConfig: consolidadoDesc.descontoGlobalConfig,
        valorProdutos: valorProdutosPedido,
        valorIpi: valorIpiPedido,
        valorSt: valorStPedido,
        valorImposto: valorImpostoPedido,
        valorFrete: valorFretePedido,
        valorTotal
      });

      console.log(`[EFEITO CASCATA] Salvando pedido ${numeroPedidoExibicao} (ID: ${idInternoOmie}) no Banco Local imediatamente...`);
      await saveReq(db, id, reqObj);
    }

    reqObj.status_compras = 'pedido_gerado';
    reqObj.historico_status = reqObj.historico_status || [];
    reqObj.historico_status.push({ status: 'pedido_gerado', data: new Date().toISOString() });

    await saveReq(db, id, reqObj);

    const io = req.app.get('io');
    if (io) {
      io.emit('produtos_atualizados');
      io.emit('requisicoes_atualizadas');
    }

    const pedidosComFalha = (reqObj.pedidos_omie || []).filter(p => !isPedidoOmieValido(p));
    const msgRetorno = pedidosComFalha.length > 0
      ? `Orçamento aprovado, porém ${pedidosComFalha.length} pedido(s) ficaram pendentes de sincronização na Omie: ${pedidosComFalha.map(p => p.motivoErro || p.resultado_omie?.mensagem || p.numeroPedido).join(' | ')}`
      : 'Pedidos processados e gerados com sucesso na Omie';

    res.json({
      message: msgRetorno,
      possuiErrosOmie: pedidosComFalha.length > 0,
      pedidosGerados: reqObj.pedidos_omie,
      requisicao: reqObj
    });
  } catch (error) {
    console.error("Erro ao gerar pedidos:", error);
    res.status(500).json({ message: 'Erro ao gerar pedidos na Omie', error: error.message });
  }
});

// ============================================================
// POST /:id/reenviar-omie — Retentar gerar pedido na Omie (Compras ou EntradaEstoque)
// ============================================================
router.post('/:id/reenviar-omie', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;

    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [id]);
    if (!row) return res.status(404).json({ message: 'Requisição não encontrada' });

    let reqObj = dbRowToReq(row);
    if (!reqObj.pedidos_omie || reqObj.pedidos_omie.length === 0) {
      return res.status(400).json({ message: 'Nenhum pedido encontrado para reenviar' });
    }

    let alterou = false;
    let reenviadosSucesso = 0;
    const errosEncontrados = [];
    let abortarPorBloqueioGlobal = false;

    for (let i = 0; i < reqObj.pedidos_omie.length; i++) {
      let ped = reqObj.pedidos_omie[i];

      // Idempotencia: reprocessa APENAS pedidos com erro ou sem numero Omie valido
      if (isPedidoOmieValido(ped)) {
        continue;
      }

      if (abortarPorBloqueioGlobal) {
        break;
      }

      console.log(`[COMPRAS] Retentando enviar pedido para fornecedor ${ped.fornecedorId} (Req #${id}, etapa: ${reqObj.status_compras})...`);

      const itensEnriquecidos = [];
      let erroProdutoNoPedido = null;

      for (let idxItem = 0; idxItem < (ped.itens || []).length; idxItem++) {
        const it = ped.itens[idxItem];
        const descItLimpa = String(it.descricao || '').trim().toUpperCase();
        const original = (reqObj.itens || []).find(itemOrig =>
          (itemOrig.codigo && (itemOrig.codigo === it.codigo || itemOrig.codigo === it.codigo_item)) ||
          (descItLimpa && String(itemOrig.descricao || '').trim().toUpperCase() === descItLimpa)
        );

        let codItem = (original?.codigo && String(original.codigo).toUpperCase().startsWith('PRD'))
          ? original.codigo
          : (it.codigo || it.codigo_item);
        let codOmie = original?.codigo_produto || it.codigo_produto || it.nCodProd || it.codigo_item || it.codigo;

        try {
          const isUsoConsumo = Boolean(it.isUsoConsumo || original?.isUsoConsumo || reqObj.categoriaCompra === 'Compra de Material Para Uso e Consumo');
          const garantido = await omieProdutosService.garantirProdutoOmie({
            codigo_item: codOmie,
            codigo: codItem,
            codigo_produto: original?.codigo_produto || it.codigo_produto || it.nCodProd || null,
            descricao: it.descricao || original?.descricao || '',
            unidade: it.unidade || original?.unidade || 'UN',
            ncm: it.ncm || original?.ncm || '0000.00.00',
            valor_unitario: Number(it.valor_unitario) || 0,
            tipo_item: isUsoConsumo ? '07' : '00',
            isUsoConsumo
          });

          if (!garantido || garantido.erro || !garantido.nCodProd) {
            erroProdutoNoPedido = garantido?.mensagem || `Falha ao validar/cadastrar o produto "${it.descricao || codItem}" na Omie.`;
            console.error(`[COMPRAS] Fail-Fast no reenvio de produto: ${erroProdutoNoPedido}`);
            if (garantido?.redundant || garantido?.bloqueioApi) {
              abortarPorBloqueioGlobal = true;
            }
            break;
          }

          codOmie = garantido.nCodProd;
          codItem = garantido.cProduto;

          // Atualiza e persiste imediatamente o item no pedido e na requisicao
          it.codigo = codItem;
          it.codigo_item = codOmie;
          it.codigo_produto = codOmie;
          it.nCodProd = codOmie;
          alterou = true;

          if (original) {
            const codAntigo = original.codigo;
            original.codigo = codItem;
            original.codigo_produto = codOmie;
            original.aguardaPrdEntrada = false;
            if (reqObj.vencedores_pre_aprovados && codAntigo && reqObj.vencedores_pre_aprovados[codAntigo]) {
              reqObj.vencedores_pre_aprovados[codItem] = reqObj.vencedores_pre_aprovados[codAntigo];
            }
          }

          if (ped.nota_fiscal_vinculada && Array.isArray(ped.nota_fiscal_vinculada.itens) && ped.nota_fiscal_vinculada.itens[idxItem]) {
            ped.nota_fiscal_vinculada.itens[idxItem].codigo = codItem;
          }

          // Persiste imediatamente cada produto criado/validado para garantir idempotencia no proximo retry
          await saveReq(db, id, reqObj);
        } catch (eGarantir) {
          erroProdutoNoPedido = `Erro ao validar produto "${it.descricao || codItem}" na Omie: ${eGarantir.message}`;
          console.error(`[COMPRAS] ${erroProdutoNoPedido}`);
          break;
        }

        itensEnriquecidos.push({
          ...it,
          codigo: codItem,
          codigo_item: codOmie,
          codigo_produto: codOmie,
          nCodProd: codOmie,
          descricao: it.descricao || original?.descricao || '',
          unidade: it.unidade || original?.unidade || 'UN',
          ncm: it.ncm || original?.ncm || '0000.00.00'
        });
      }

      // FAIL-FAST: Se qualquer produto falhou, interrompe a criacao do pedido na Omie
      if (erroProdutoNoPedido) {
        if (!ped.numeroPedido || !String(ped.numeroPedido).toUpperCase().startsWith('ERRO-OMIE')) {
          ped.numeroPedido = `ERRO-OMIE-${Math.floor(1000 + Math.random() * 9000)}`;
        }
        ped.erro = true;
        ped.motivoErro = erroProdutoNoPedido;
        ped.resultado_omie = {
          erro: true,
          faultcode: 'PRODUTO_NAO_CADASTRADO_OMIE',
          mensagem: erroProdutoNoPedido
        };
        alterou = true;
        errosEncontrados.push(erroProdutoNoPedido);
        await saveReq(db, id, reqObj);
        continue;
      }

      const idCurto = String(id).slice(-6);
      let obsCabecalho = [];
      if (reqObj.categoriaCompra) obsCabecalho.push(`Categoria da Compra: ${reqObj.categoriaCompra}`);
      if (reqObj.projetoDestino) obsCabecalho.push(`OS / Projeto Destino: ${reqObj.projetoDestino}`);
      if (reqObj.sugestaoEntrega) {
        const [ano, mes, dia] = reqObj.sugestaoEntrega.split('-');
        const dataFormatada = `${dia}/${mes}/${ano}`;
        obsCabecalho.push(`Sugestão de Entrega: ${dataFormatada}`);
      }

      const resultadoOmie = await omiePedidosService.criarPedidoCompra({
        codigoFornecedor: Number(ped.fornecedorId),
        etapa: "10",
        itens: itensEnriquecidos,
        numeroPedido: `REQ-${idCurto}`,
        observacaoCabecalho: obsCabecalho.join(' | '),
        dataPrevisao: reqObj.sugestaoEntrega
      });

      if (!resultadoOmie.erro && resultadoOmie.dados && (resultadoOmie.dados.cNumero || resultadoOmie.dados.numero_pedido || resultadoOmie.dados.nCodPed)) {
        ped.numeroPedido = String(resultadoOmie.dados.cNumero || resultadoOmie.dados.numero_pedido || resultadoOmie.dados.nCodPed);
        ped.nCodPed = resultadoOmie.dados.nCodPed ? Number(resultadoOmie.dados.nCodPed) : (ped.nCodPed || null);
        ped.erro = false;
        ped.motivoErro = null;
        ped.resultado_omie = resultadoOmie;
        ped.itens = itensEnriquecidos;
        alterou = true;
        reenviadosSucesso++;
        console.log(`[COMPRAS] Pedido retentado com sucesso: No ${ped.numeroPedido} (ID: ${ped.nCodPed})`);

        // Se a requisicao ja estava em Entrada no Estoque (concluido), avanca o pedido na Omie para Etapa 20 (Faturamento)
        if (reqObj.status_compras === 'concluido' && (ped.nCodPed || ped.numeroPedido)) {
          try {
            await omiePedidosService.alterarEtapaPedido(ped.nCodPed || ped.numeroPedido, '20');
          } catch (eEtapa) {
            console.warn(`[COMPRAS] Aviso ao avancar etapa 20 apos reenvio em EntradaEstoque: ${eEtapa.message}`);
          }
        }

        await saveReq(db, id, reqObj);
      } else {
        const msgFalhaPed = resultadoOmie.mensagem || 'Falha ao criar pedido de compra na Omie.';
        console.error(`[COMPRAS] Erro ao retentar pedido na Omie!`, JSON.stringify(resultadoOmie, null, 2));
        if (!ped.numeroPedido || !String(ped.numeroPedido).toUpperCase().startsWith('ERRO-OMIE')) {
          ped.numeroPedido = `ERRO-OMIE-${Math.floor(1000 + Math.random() * 9000)}`;
        }
        ped.erro = true;
        ped.motivoErro = msgFalhaPed;
        ped.resultado_omie = resultadoOmie;
        alterou = true;
        errosEncontrados.push(msgFalhaPed);
        if (resultadoOmie.redundant || resultadoOmie.bloqueioApi) {
          abortarPorBloqueioGlobal = true;
        }
        await saveReq(db, id, reqObj);
      }
    }

    if (alterou) {
      await saveReq(db, id, reqObj);
      const io = req.app.get('io');
      if (io) {
        io.emit('produtos_atualizados');
        io.emit('requisicoes_atualizadas');
      }
    }

    if (errosEncontrados.length > 0) {
      return res.status(400).json({
        erro: true,
        message: errosEncontrados[0],
        erros: errosEncontrados,
        reenviadosSucesso,
        pedidos_omie: reqObj.pedidos_omie,
        requisicao: reqObj
      });
    }

    if (reenviadosSucesso > 0) {
      return res.json({
        erro: false,
        message: `${reenviadosSucesso} pedido(s) sincronizado(s) com sucesso na Omie!`,
        reenviadosSucesso,
        pedidos_omie: reqObj.pedidos_omie,
        requisicao: reqObj
      });
    }

    res.json({
      erro: false,
      message: 'Todos os pedidos desta requisição já estão sincronizados com a Omie.',
      pedidos_omie: reqObj.pedidos_omie,
      requisicao: reqObj
    });

  } catch (error) {
    console.error("Erro ao reenviar para Omie:", error);
    res.status(500).json({ message: 'Erro ao reenviar para Omie', error: error.message });
  }
});

// ============================================================
// POST /:id/autorizar — Autorizar ou Rejeitar (Diretoria)
// ============================================================
router.post('/:id/autorizar', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;
    const { acao, motivo } = req.body;

    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [id]);
    if (!row) return res.status(404).json({ message: 'Requisição não encontrada' });

    let reqObj = dbRowToReq(row);

    if (acao === 'aprovar') {
      reqObj.status = 'pendente';
      if (reqObj.itens) reqObj.itens = reqObj.itens.map(i => ({ ...i, status: 'aguardando_separacao' }));
    } else if (acao === 'rejeitar') {
      reqObj.status = 'rejeitado_diretoria';
      if (motivo) reqObj.motivoRejeicao = motivo;
      if (reqObj.itens) reqObj.itens = reqObj.itens.map(i => ({ ...i, status: 'rejeitado_diretoria' }));
    }

    await saveReq(db, id, reqObj);
    res.json({ message: `Requisição ${acao} com sucesso.`, requisicao: reqObj });
  } catch (error) {
    res.status(500).json({ message: 'Erro ao processar autorização', error: error.message });
  }
});

// ============================================================
// HELPER: Disparar Remessa Omie para Requisição Finalizada
// ============================================================
async function dispararRemessaOmie(reqObj, db, appIo = null) {
  const appKey = process.env.OMIE_APP_KEY;
  const appSecret = process.env.OMIE_APP_SECRET;

  if (!appKey || !appSecret) {
    console.error('[OMIE REMESSA] ❌ Credenciais OMIE_APP_KEY / SECRET não configuradas');
    return { erro: true, mensagem: 'Credenciais Omie não configuradas no .env' };
  }

  let produtos = await getProdutosDb();
  let itensRemessaOmie = [];

  for (const i of (reqObj.itens || [])) {
    const entregue = Number(i.quantidade_entregue ?? i.quantidade);
    if (entregue > 0) {
      const prod = produtos.find(p => p.codigo === i.codigo);
      if (prod && prod.codigo_produto) {
        itensRemessaOmie.push({
          codigoItemIntegracao: `${i.codigo}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          codigoProduto: prod.codigo_produto,
          quantidade: entregue,
          valorUnitario: Number(i.valor_unitario) || Number(prod.valor_unitario) || 0.01,
          localEstoque: i.localEstoque || reqObj.localEstoque || '01 - Almoxarifado',
          codigoLocalEstoqueOmie: Number(i.codigoLocalEstoqueOmie || 0)
        });
      }
    }
  }

  if (itensRemessaOmie.length === 0) {
    const erroMsg = 'Nenhum item da requisição possui código de produto da Omie cadastrado';
    console.warn(`[OMIE REMESSA] ⚠️ ${erroMsg} (Req #${reqObj.id})`);
    try {
      reqObj.remessa_omie = { status: 'erro', mensagem: erroMsg, dataEnvio: new Date().toISOString() };
      await saveReq(db, reqObj.id, reqObj);
      if (appIo) appIo.emit('produtos_atualizados');
    } catch { /* erro ignorado */ }
    return { erro: true, mensagem: erroMsg };
  }

  const destinatarioNome = (reqObj.contatoCliente || reqObj.vendedor || '').trim();
  let codigoClienteOmie = Number(reqObj.codigoClienteOmie || reqObj.codigo_cliente_omie || 0);

  if (!codigoClienteOmie) {
    try {
      const rowForn = await db.all(`SELECT * FROM fornecedores_omie`);
      if (rowForn) {
        const nomeAlvo = destinatarioNome.toUpperCase();
        const match = rowForn.find(f => {
          let dj = {};
          try { dj = JSON.parse(f.dados_json || '{}'); } catch { /* erro ignorado */ }
          return (
            (f.razao_social && f.razao_social.trim().toUpperCase() === nomeAlvo) ||
            (dj.nome_fantasia && dj.nome_fantasia.trim().toUpperCase() === nomeAlvo) ||
            String(f.codigo) === nomeAlvo ||
            String(dj.codigo_cliente_omie) === nomeAlvo
          );
        });
        if (match?.codigo) codigoClienteOmie = Number(match.codigo);
      }
    } catch (e) {
      console.error("[OMIE REMESSA] Erro ao buscar cliente/fornecedor no banco:", e.message);
    }
  }

  if (!codigoClienteOmie) {
    const erroMsg = `Funcionário/Cliente "${destinatarioNome || 'Não Informado'}" não possui ID Omie mapeado`;
    console.error(`[OMIE REMESSA] ⚠️ ${erroMsg}`);
    try {
      reqObj.remessa_omie = {
        status: 'erro',
        mensagem: erroMsg,
        dataEnvio: new Date().toISOString()
      };
      await saveReq(db, reqObj.id, reqObj);
      if (appIo) appIo.emit('produtos_atualizados');
    } catch { /* erro ignorado */ }
    return { erro: true, mensagem: erroMsg };
  }

  let codigoVendedorOmie = 0;
  const nomeVendedor = (reqObj.entregador || reqObj.vendedor || '').trim();

  if (nomeVendedor || reqObj.codigoVendedorOmie || reqObj.vendedorCodigo) {
    try {
      const v = await buscarVendedorValidoOmie(reqObj.codigoVendedorOmie || reqObj.vendedorCodigo || nomeVendedor, db);
      if (v?.codigo) {
        codigoVendedorOmie = Number(v.codigo);
        reqObj.codigoVendedorOmie = codigoVendedorOmie;
        console.log(`[OMIE REMESSA] 🎯 Vendedor oficial Omie vinculado: #${codigoVendedorOmie} ("${v.nome}")`);
      } else {
        console.log(`[OMIE REMESSA] ℹ️ "${nomeVendedor}" é funcionário entregador interno (sem cadastro oficial em Vendedores da Omie). Campo nCodVend omitido para evitar erro 102.`);
        codigoVendedorOmie = 0;
      }
    } catch (e) {
      console.warn("[OMIE REMESSA] Aviso ao validar vendedor:", e.message);
      codigoVendedorOmie = 0;
    }
  }

  let codigoProjetoOmie = Number(reqObj.codigoProjetoOmie || 0);
  const nomeProjetoOuOS = (reqObj.nomeProjeto || reqObj.numeroOS || reqObj.projeto || '').trim();
  if (!codigoProjetoOmie && nomeProjetoOuOS) {
    try {
      const proj = await buscarOuCriarProjetoOmie(nomeProjetoOuOS, db);
      if (proj?.codigo) {
        codigoProjetoOmie = Number(proj.codigo);
        reqObj.codigoProjetoOmie = codigoProjetoOmie;
        console.log(`[OMIE REMESSA] 🎯 Projeto Omie vinculado: #${codigoProjetoOmie} ("${proj.nome}")`);
      }
    } catch (e) {
      console.error("[OMIE REMESSA] Erro ao buscar/criar projeto Omie:", e.message);
    }
  }

  let codigoLocalEstoqueOmie = 0;
  if (reqObj.localEstoque) {
    codigoLocalEstoqueOmie = resolverCodigoLocalEstoque(reqObj.localEstoque, 0);

    // Se não encontrou no mapa estático dos 30 locais, busca na tabela locais_estoque_omie
    if (!codigoLocalEstoqueOmie) {
      try {
        const rowLocal = await db.all(`SELECT * FROM locais_estoque_omie`);
        if (rowLocal) {
          const localCodigoStr = reqObj.localEstoque.split(" - ")[0].trim();
          const strNorm = normalizarNomeLocal(reqObj.localEstoque);
          const match = rowLocal.find(l => {
            const cod = normalizarNomeLocal(l.codigo);
            const desc = normalizarNomeLocal(l.descricao);
            return cod === localCodigoStr || desc === strNorm || `${cod} - ${desc}` === strNorm;
          });
          if (match) {
            let dj = {};
            try { dj = JSON.parse(match.dados_json || '{}'); } catch { /* erro ignorado */ }
            codigoLocalEstoqueOmie = Number(dj.codigo_local_estoque || dj.nCodLocal || 0);
          }
        }
      } catch (e) { console.error("Erro ao buscar local de estoque no banco:", e); }
    }
  }

  // Fallback seguro: se ainda não encontrou ou for menor que 1000, usa o ID oficial do Almoxarifado
  if (!codigoLocalEstoqueOmie || codigoLocalEstoqueOmie < 1000) {
    codigoLocalEstoqueOmie = 687827873; // 01 - Almoxarifado (Omie)
  }

  const departamentoNome = reqObj.departamento || reqObj.centroCusto || 'N/A';
  let codigoDepartamentoOmie = reqObj.codigoDepartamentoOmie || null;
  if (!codigoDepartamentoOmie && departamentoNome !== 'N/A') {
    try {
      const rowDep = await db.get(
        `SELECT codigo, descricao FROM departamentos_omie WHERE codigo = ? OR UPPER(descricao) = UPPER(?) LIMIT 1`,
        [departamentoNome, departamentoNome]
      );
      if (rowDep?.codigo) {
        codigoDepartamentoOmie = rowDep.codigo;
      }
    } catch (eDep) {
      console.warn('[REQUISICOES] Aviso ao buscar departamento para remessa:', eDep.message);
    }
  }

  const codigoIntegracao = `REQ-${reqObj.id}`;

  const rowsLocaisTodos = await db.all(`SELECT * FROM locais_estoque_omie`).catch(() => []);

  const resolverCodigoLocal = (localNome) => {
    if (!localNome) return codigoLocalEstoqueOmie;

    // 1. Tenta resolver diretamente pelo utilitário oficial (todos os 30 locais)
    const codRes = resolverCodigoLocalEstoque(localNome, 0);
    if (codRes && codRes > 1000) return codRes;

    // 2. Se não encontrou, busca na tabela locais_estoque_omie
    if (rowsLocaisTodos && rowsLocaisTodos.length > 0) {
      const localCodigoStr = String(localNome).split(" - ")[0].trim();
      const strNorm = normalizarNomeLocal(localNome);
      const match = rowsLocaisTodos.find(l => {
        let dj = {};
        try { dj = typeof l.dados_json === 'string' ? JSON.parse(l.dados_json || '{}') : (l.dados_json || {}); } catch { /* erro ignorado */ }
        const desc = normalizarNomeLocal(l.descricao || dj.descricao || '');
        const cod = normalizarNomeLocal(l.codigo || dj.codigo || '');
        return (
          desc === strNorm ||
          cod === localCodigoStr ||
          cod === strNorm ||
          `${cod} - ${desc}` === strNorm ||
          desc.includes(strNorm) ||
          strNorm.includes(desc)
        );
      });
      if (match) {
        let dj = {};
        try { dj = typeof match.dados_json === 'string' ? JSON.parse(match.dados_json || '{}') : (match.dados_json || {}); } catch { /* erro ignorado */ }
        const nCod = Number(dj.codigo_local_estoque || dj.nCodLocal || (Number(match.codigo) > 1000 ? match.codigo : 0));
        if (nCod && nCod > 1000) return nCod;
      }
    }
    return codigoLocalEstoqueOmie;
  };

  const produtosParaRemessa = itensRemessaOmie.map(item => {
    let codLocalItem = codigoLocalEstoqueOmie;
    if (item.codigoLocalEstoqueOmie && Number(item.codigoLocalEstoqueOmie) > 1000) {
      codLocalItem = Number(item.codigoLocalEstoqueOmie);
    } else if (item.localEstoque) {
      codLocalItem = resolverCodigoLocal(item.localEstoque);
    }

    return {
      codigoItemIntegracao: item.codigoItemIntegracao,
      codigoProduto: item.codigoProduto,
      codigoLocalEstoque: codLocalItem,
      quantidade: item.quantidade,
      valorUnitario: item.valorUnitario
    };
  });

  console.log(`[OMIE REMESSA] 📦 Itens preparados para Remessa Omie com locais de estoque:`, produtosParaRemessa.map(p => ({
    codigoProduto: p.codigoProduto,
    codigoLocalEstoque: p.codigoLocalEstoque
  })));

  try {
    const deveConcluir = reqObj.concluirAutomaticamenteOmie === true || reqObj.concluirAutomaticamente === true;

    const resultado = await omieRemessaService.criarRemessa({
      codigoIntegracao,
      codigoCliente: codigoClienteOmie,
      codigoVendedor: codigoVendedorOmie,
      codigoDepartamento: codigoDepartamentoOmie,
      nomeDepartamento: departamentoNome,
      concluirAutomaticamente: deveConcluir,
      codigoCategoria: '1.01.01',
      codigoProjeto: codigoProjetoOmie,
      numeroOS: reqObj.numeroOS || '',
      nomeProjeto: reqObj.nomeProjeto || reqObj.numeroOS || reqObj.projeto || '',
      dataPrevisao: new Date(reqObj.dataCriacao || Date.now()).toLocaleDateString('pt-BR'),
      observacao: `Baixa Almoxarifado - Requisição ${reqObj.id} | OS: ${reqObj.nomeProjeto || reqObj.numeroOS || 'N/A'} | Depto: ${departamentoNome}${reqObj.observacao && reqObj.observacao.trim() ? ` | Obs: ${reqObj.observacao.trim()}` : ''}`,
      produtos: produtosParaRemessa
    });

    const rowAtual = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [reqObj.id]);
    let reqAtual = rowAtual ? dbRowToReq(rowAtual) : reqObj;

    if (!resultado.erro) {
      const numeroRemessa = resultado.dados?.cNumeroRemessa || resultado.dados?.cNumero || resultado.dados?.nNumero || null;
      console.log(`[OMIE REMESSA] ✅ Remessa criada com sucesso! nCodRem: ${resultado.dados?.nCodRem || 'N/A'} | Número Omie: ${numeroRemessa || 'N/A'} | Concluída: ${resultado.concluida ? 'SIM' : 'NÃO (Pendente na Omie para rateio)'}`);
      reqAtual.remessa_omie = {
        nCodRem: resultado.dados?.nCodRem || null,
        cCodIntRem: codigoIntegracao,
        numeroRemessa: numeroRemessa,
        dataEnvio: new Date().toISOString(),
        status: resultado.concluida ? 'concluida' : 'enviada',
        concluida: !!resultado.concluida
      };
    } else {
      console.error(`[OMIE REMESSA] ❌ Falha ao criar remessa na Omie: ${resultado.mensagem}`);
      reqAtual.remessa_omie = {
        status: 'erro',
        mensagem: resultado.mensagem || 'Erro ao enviar para Omie',
        faultcode: resultado.faultcode || null,
        dataEnvio: new Date().toISOString()
      };
    }

    await saveReq(db, reqObj.id, reqAtual);
    if (appIo) appIo.emit('produtos_atualizados');
    return resultado;
  } catch (err) {
    console.error(`[OMIE REMESSA] ❌ Exceção ao criar remessa:`, err.message);
    const rowAtual = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [reqObj.id]);
    let reqAtual = rowAtual ? dbRowToReq(rowAtual) : reqObj;
    reqAtual.remessa_omie = {
      status: 'erro',
      mensagem: err.message,
      dataEnvio: new Date().toISOString()
    };
    await saveReq(db, reqObj.id, reqAtual);
    if (appIo) appIo.emit('produtos_atualizados');
    return { erro: true, mensagem: err.message };
  }
}

// ============================================================
// POST /:id/finalizar — Separação Concluída (Almoxarifado)
// ============================================================
router.post('/:id/finalizar', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;
    const { entregador, vendedor, vendedorCodigo, codigoVendedorOmie, localEstoque, itensEntregues } = req.body;

    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [id]);
    if (!row) return res.status(404).json({ message: 'Requisição não encontrada' });

    let reqObj = dbRowToReq(row);
    let produtos = await getProdutosDb();

    reqObj.status = 'finalizado';
    if (entregador) reqObj.entregador = entregador;
    if (vendedor) reqObj.vendedor = vendedor;
    if (codigoVendedorOmie || vendedorCodigo) {
      reqObj.codigoVendedorOmie = Number(codigoVendedorOmie || vendedorCodigo);
    }
    if (localEstoque) reqObj.localEstoque = localEstoque;

    let isParcial = false;
    let itensRemessaOmie = [];

    if (reqObj.itens) {
      reqObj.itens = reqObj.itens.map(i => {
        const pedida = Number(i.quantidade);
        const entregue = itensEntregues && itensEntregues[i.codigo] !== undefined
          ? Number(itensEntregues[i.codigo])
          : pedida;

        if (entregue < pedida) isParcial = true;

        if (entregue > 0) {
          const prodIdx = produtos.findIndex(p => p.codigo === i.codigo);
          if (prodIdx !== -1) {
            produtos[prodIdx].quantidade_estoque = (produtos[prodIdx].quantidade_estoque || 0) - entregue;
            if (produtos[prodIdx].codigo_produto) {
              itensRemessaOmie.push({
                ide: { codigo_item_integracao: i.codigo + '-' + Date.now() },
                produto: {
                  codigo_produto: produtos[prodIdx].codigo_produto,
                  quantidade: entregue,
                  valor_unitario: i.valor_unitario || produtos[prodIdx].valor_unitario || 0.01,
                  tipo_desconto: "V", valor_desconto: 0
                }
              });
            }
          }
        }
        return { ...i, status: 'entregue', quantidade_entregue: entregue, devolvido: 0 };
      });
    }

    reqObj.entrega_parcial = isParcial;

    // Salva o status finalizado localmente de imediato
    await saveReq(db, id, reqObj);

    // Atualiza saldo local de forma otimizada
    for (const i of (reqObj.itens || [])) {
      const entregue = itensEntregues && itensEntregues[i.codigo] !== undefined ? Number(itensEntregues[i.codigo]) : Number(i.quantidade);
      if (entregue > 0) {
        await db.run(`UPDATE produtos_omie SET quantidade_estoque = quantidade_estoque - ? WHERE codigo = ?`, [entregue, i.codigo]);
      }
    }

    // Integração Omie: Disparar Remessa em segundo plano sem travar resposta pro usuário
    dispararRemessaOmie(reqObj, db, req.app.get('io')).catch(errRem => {
      console.error(`[OMIE REMESSA] ❌ Erro assíncrono ao gerar remessa:`, errRem.message);
    });

    res.json({ message: 'Requisição finalizada com sucesso.', requisicao: reqObj });
  } catch (error) {
    res.status(500).json({ message: 'Erro ao processar finalização', error: error.message });
  }
});

// ============================================================
// POST /:id/reenviar-remessa — Reenvia Remessa para a Omie
// ============================================================
router.post('/:id/reenviar-remessa', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;
    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [id]);
    if (!row) return res.status(404).json({ message: 'Requisição não encontrada' });

    let reqObj = dbRowToReq(row);
    console.log(`[OMIE REMESSA] 🔄 Reenviando remessa manualmente para Requisição #${id}...`);

    const resultado = await dispararRemessaOmie(reqObj, db, req.app.get('io'));

    if (resultado.erro) {
      return res.status(400).json({ message: resultado.mensagem || 'Falha ao reenviar para Omie' });
    }

    const rowAtualizado = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [id]);
    res.json({
      message: 'Remessa enviada com sucesso para a Omie!',
      requisicao: dbRowToReq(rowAtualizado)
    });
  } catch (error) {
    res.status(500).json({ message: 'Erro ao reenviar remessa', error: error.message });
  }
});

// ============================================================
// POST /sincronizar-remessas-pendentes — Sincroniza em lote remessas na Omie
// (pendentes -> concluídas e também concluídas -> canceladas na Omie)
// ============================================================
router.post('/sincronizar-remessas-pendentes', async (req, res) => {
  try {
    const db = await getDb();
    const incluirConcluidas = req.body?.incluirConcluidas !== false;
    const rows = await db.all(
      `SELECT * FROM requisicoes
       WHERE (tipo IS NULL OR tipo != 'reposicao')
         AND (status IS NULL OR LOWER(status) != 'cancelado')
       ORDER BY data_criacao DESC
       LIMIT 100`
    );

    let totalVerificados = 0;
    let atualizadosParaConcluido = 0;
    let atualizadosParaCancelado = 0;
    let atualizadosNumero = 0;
    let interrompidoPorTempo = false;
    const inicioSyncMs = Date.now();
    const LIMITE_TEMPO_SYNC_MS = 48000;

    for (const row of rows) {
      if (Date.now() - inicioSyncMs > LIMITE_TEMPO_SYNC_MS) {
        interrompidoPorTempo = true;
        console.warn(`[OMIE REMESSA] ⏱️ Limite seguro de ${LIMITE_TEMPO_SYNC_MS / 1000}s atingido após verificar ${totalVerificados} remessas.`);
        break;
      }

      let reqObj = dbRowToReq(row);
      const rem = reqObj.remessa_omie;

      const possuiRemessaAtiva =
        rem &&
        (rem.nCodRem || rem.cCodIntRem) &&
        !rem.naoCadastradaOmie &&
        rem.status !== 'cancelada' &&
        rem.status !== 'nao_cadastrada';

      // No botão manual (incluirConcluidas=true), verifica inclusive remessas já concluídas para detectar cancelamentos feitos na Omie.
      // Na auto-sincronização silenciosa em background (incluirConcluidas=false), verifica apenas pendentes ou sem número.
      const precisaSincronizar =
        possuiRemessaAtiva &&
        (incluirConcluidas ? true : (!rem.concluida || !rem.numeroRemessa));

      if (precisaSincronizar) {
        totalVerificados++;
        try {
          const nCodRem = Number(rem.nCodRem || 0);
          const cCodIntRem = rem.cCodIntRem || (nCodRem > 0 ? '' : `REQ-${row.id}`);
          const resultado = await omieRemessaService.statusRemessa(nCodRem, cCodIntRem);

          if (!resultado.erro && resultado.dados) {
            const { cancelada, faturada } = interpretarStatusOmieRemessa(resultado.dados);
            const numRem = resultado.dados.cNumeroRemessa || rem.numeroRemessa || null;

            const mudouStatus = (faturada && !rem.concluida) || (cancelada && (rem.status !== 'cancelada' || rem.concluida || reqObj.status !== 'cancelado'));
            const descobriuNumero = numRem && String(numRem).trim() !== String(rem.numeroRemessa || '').trim();

            if (cancelada) {
              const cancelouAgora = await aplicarCancelamentoOmieNaRequisicao(
                db,
                reqObj,
                'Remessa cancelada diretamente na Omie (sincronizado pelo Almoxarifado).'
              );
              if (numRem) reqObj.remessa_omie.numeroRemessa = numRem;
              if (resultado.dados.ListaNfe) reqObj.remessa_omie.listaNfe = resultado.dados.ListaNfe;
              await saveReq(db, row.id, reqObj);
              if (cancelouAgora || mudouStatus) atualizadosParaCancelado++;
              if (descobriuNumero) atualizadosNumero++;
              console.log(`[OMIE REMESSA] 🚫 Remessa #${numRem || nCodRem} detectada como CANCELADA na Omie — requisição #${row.id} cancelada e estoque estornado.`);
            } else if (mudouStatus || descobriuNumero) {
              reqObj.remessa_omie = {
                ...rem,
                concluida: faturada,
                status: faturada ? 'concluida' : rem.status,
                faturada: resultado.dados.faturada || rem.faturada || 'N',
                cancelada: resultado.dados.cancelada || rem.cancelada || 'N',
                numeroRemessa: numRem,
                ultimaVerificacao: new Date().toISOString()
              };
              if (resultado.dados.ListaNfe) {
                reqObj.remessa_omie.listaNfe = resultado.dados.ListaNfe;
              }
              await saveReq(db, row.id, reqObj);
              if (faturada && !rem.concluida) atualizadosParaConcluido++;
              if (descobriuNumero) atualizadosNumero++;
              console.log(`[OMIE REMESSA] 🔄 Remessa #${numRem || nCodRem} atualizada (faturada=${faturada}, num=${numRem}) via sync!`);
            }
          } else if (resultado.erro) {
            const ehNaoCadastrada = resultado.faultcode === 'SOAP-ENV:Client-103' || 
              String(resultado.mensagem || '').toLowerCase().includes('não cadastrada') ||
              String(resultado.mensagem || '').toLowerCase().includes('nao cadastrada');

            if (ehNaoCadastrada) {
              reqObj.remessa_omie = {
                ...rem,
                status: 'nao_cadastrada',
                naoCadastradaOmie: true,
                motivoOmie: resultado.mensagem,
                ultimaVerificacao: new Date().toISOString()
              };
              await saveReq(db, row.id, reqObj);
              console.log(`[OMIE REMESSA] ℹ️ Remessa ${cCodIntRem} marcada como nao_cadastrada no banco para cessar consultas repetitivas.`);
            }
          }
        } catch (errCheck) {
          console.warn(`[OMIE REMESSA] Aviso ao sincronizar status da req #${row.id}:`, errCheck.message);
        }
      }
    }

    if (atualizadosParaConcluido > 0 || atualizadosParaCancelado > 0 || atualizadosNumero > 0) {
      try {
        const io = req.app.get('io');
        if (io) {
          io.emit('produtos_atualizados');
          io.emit('requisicoes_atualizadas');
        }
      } catch { /* erro ignorado */ }
    }

    res.json({
      message: `Sincronização concluída. ${atualizadosParaConcluido} remessa(s) concluída(s), ${atualizadosParaCancelado} cancelada(s) na Omie, ${atualizadosNumero} número(s) atualizado(s).`,
      totalVerificados,
      atualizadosParaConcluido,
      atualizadosParaCancelado,
      atualizadosNumero,
      parcial: interrompidoPorTempo
    });
  } catch (error) {
    res.status(500).json({ message: 'Erro na sincronização de remessas', error: error.message });
  }
});

// ============================================================
// POST /:id/atualizar-status-omie — Consulta status da remessa na Omie e atualiza
// ============================================================
router.post('/:id/atualizar-status-omie', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;
    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [id]);
    if (!row) return res.status(404).json({ message: 'Requisição não encontrada' });

    let reqObj = dbRowToReq(row);
    const nCodRem = Number(reqObj.remessa_omie?.nCodRem || 0);
    const cCodIntRem = reqObj.remessa_omie?.cCodIntRem || (nCodRem > 0 ? '' : `REQ-${id}`);

    if (!nCodRem && !cCodIntRem) {
      return res.status(400).json({ message: 'Requisição não possui remessa Omie vinculada' });
    }

    console.log(`[OMIE REMESSA] 🔍 Consultando status na Omie da remessa nCodRem=${nCodRem || 'N/A'}, cCodIntRem=${cCodIntRem || 'N/A'}...`);
    const resultado = await omieRemessaService.statusRemessa(nCodRem, cCodIntRem);

    if (resultado.erro) {
      return res.status(502).json({
        message: `Falha ao consultar status na Omie: ${resultado.mensagem}`,
        faultcode: resultado.faultcode
      });
    }

    const dadosStatus = resultado.dados || {};
    const { cancelada, faturada } = interpretarStatusOmieRemessa(dadosStatus);

    reqObj.remessa_omie = {
      ...(reqObj.remessa_omie || {}),
      nCodRem: dadosStatus.nCodRem || reqObj.remessa_omie?.nCodRem || null,
      cCodIntRem: dadosStatus.cCodIntRem || cCodIntRem,
      concluida: faturada,
      status: cancelada ? 'cancelada' : (faturada ? 'concluida' : 'enviada'),
      faturada: cancelada ? 'N' : (dadosStatus.faturada || 'N'),
      cancelada: dadosStatus.cancelada || 'N',
      numeroRemessa: dadosStatus.cNumeroRemessa || reqObj.remessa_omie?.numeroRemessa || null,
      ultimaVerificacao: new Date().toISOString()
    };

    if (dadosStatus.ListaNfe) {
      reqObj.remessa_omie.listaNfe = dadosStatus.ListaNfe;
    }

    if (cancelada) {
      await aplicarCancelamentoOmieNaRequisicao(
        db,
        reqObj,
        'Remessa cancelada diretamente na Omie (verificado manualmente pelo Almoxarifado).'
      );
    }

    await saveReq(db, row.id, reqObj);

    try {
      const io = req.app.get('io');
      if (io) {
        io.emit('produtos_atualizados');
        io.emit('requisicoes_atualizadas');
      }
    } catch { /* erro ignorado */ }

    console.log(`[OMIE REMESSA] 🎯 Status retornado pela Omie: faturada=${dadosStatus.faturada}, cancelada=${dadosStatus.cancelada}`);

    res.json({
      message: faturada
        ? 'Remessa faturada/concluída com sucesso na Omie!'
        : (cancelada ? 'Remessa cancelada na Omie' : 'Remessa ainda pendente na Omie'),
      concluida: faturada,
      cancelada,
      statusOmie: dadosStatus,
      requisicao: reqObj
    });
  } catch (error) {
    res.status(500).json({ message: 'Erro ao verificar status na Omie', error: error.message });
  }
});

// ============================================================
// GET /status-omie — Diagnóstico de Conexão com a Omie
// ============================================================
router.get('/status-omie', async (req, res) => {
  const appKey = process.env.OMIE_APP_KEY;
  const appSecret = process.env.OMIE_APP_SECRET;

  if (!appKey || !appSecret) {
    return res.status(500).json({
      conectado: false,
      mensagem: 'Credenciais Omie (OMIE_APP_KEY / OMIE_APP_SECRET) não configuradas no .env'
    });
  }

  try {
    const resultado = await omieEstoqueService.listarLocais(1, 1);
    if (resultado.erro) {
      return res.status(502).json({
        conectado: false,
        mensagem: resultado.mensagem || 'Falha ao autenticar na API da Omie'
      });
    }
    res.json({
      conectado: true,
      mensagem: 'Conexão com a Omie ativa e validada com sucesso!',
      locais: resultado.dados?.locais_encontrados || 0
    });
  } catch (err) {
    res.status(500).json({ conectado: false, mensagem: err.message });
  }
});


// ============================================================
// POST /:id/devolver — Devolução de Peça
// ============================================================
router.post('/:id/devolver', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;
    const { codigo_produto, quantidade_devolvida } = req.body;

    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [id]);
    if (!row) return res.status(404).json({ message: 'Requisição não encontrada' });

    let reqObj = dbRowToReq(row);

    if (reqObj.status === 'cancelado') {
      return res.status(400).json({ message: 'Esta requisição está cancelada. Não é possível devolver peças.' });
    }

    if (reqObj.remessa_omie?.nCodRem && !reqObj.remessa_omie?.concluida) {
      return res.status(400).json({
        message: 'A remessa Omie ainda está pendente. Conclua a remessa na Omie antes de registrar devoluções parciais, ou cancele a requisição caso todos os itens tenham sido devolvidos.'
      });
    }

    let produtos = await getProdutosDb();

    let itemAchado = false;
    if (reqObj.itens) {
      reqObj.itens = reqObj.itens.map(i => {
        if (i.codigo === codigo_produto) {
          itemAchado = true;
          return { ...i, devolvido: (Number(i.devolvido || 0)) + Number(quantidade_devolvida) };
        }
        return i;
      });
    }

    if (!itemAchado) return res.status(400).json({ message: 'Produto não encontrado nesta requisição' });

    const devolvido = Number(quantidade_devolvida);
    if (devolvido > 0) {
      const prodIdx = produtos.findIndex(p => p.codigo === codigo_produto);
      if (prodIdx !== -1) {
        produtos[prodIdx].quantidade_estoque = (produtos[prodIdx].quantidade_estoque || 0) + devolvido;

        let idLocalEstoque = resolverCodigoLocalEstoque(reqObj.localEstoque, 687827873);

        if (produtos[prodIdx].codigo_produto) {
          omieEstoqueService.ajustarEstoque({
            codigoLocalEstoque: idLocalEstoque,
            codigoProduto: produtos[prodIdx].codigo_produto,
            quantidade: devolvido,
            observacao: `Estorno/Devolução Almox. Req ${id}`,
            tipo: 'ENT',
            valorUnitario: produtos[prodIdx].valor_unitario || 0.01
          }).then(resultado => {
            if (!resultado.erro) {
              console.log(`[OMIE ESTOQUE] ✅ Devolução registrada na Omie para ${codigo_produto}`);
            } else {
              console.error(`[OMIE ESTOQUE] ❌ Falha na devolução Omie:`, resultado.mensagem);
            }
          });
        }
      }
    }

    await saveReq(db, id, reqObj);
    if (devolvido > 0) {
      await db.run(`UPDATE produtos_omie SET quantidade_estoque = quantidade_estoque + ? WHERE codigo = ?`, [devolvido, codigo_produto]);
    }
    res.json({ message: 'Devolução registrada com sucesso!', requisicao: reqObj });
  } catch (error) {
    res.status(500).json({ message: 'Erro ao registrar devolução', error: error.message });
  }
});

// ============================================================
// POST /:id/salvar-cotacoes
// ============================================================
router.post('/:id/salvar-cotacoes', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;
    const { cotacoes, fretes_por_fornecedor, tipos_frete_por_fornecedor, descontos_por_fornecedor } = req.body;

    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [id]);
    if (!row) return res.status(404).json({ message: 'Requisição não encontrada' });

    let reqObj = dbRowToReq(row);
    reqObj.itens = (reqObj.itens || []).map((item, idx) => {
      const chaveComposta = `${item.codigo}__${(item.descricao || '').trim().toUpperCase()}`;
      const chaveIdx = `${item.codigo}__${idx}`;
      const lista = cotacoes?.[chaveComposta] || cotacoes?.[chaveIdx] || cotacoes?.[item.codigo];
      if (lista) {
        return { ...item, cotacoes: deduplicarCotacoes(lista) };
      }
      return item;
    });

    if (fretes_por_fornecedor && typeof fretes_por_fornecedor === 'object') {
      reqObj.fretes_por_fornecedor = {
        ...(reqObj.fretes_por_fornecedor || {}),
        ...fretes_por_fornecedor
      };
    }
    if (tipos_frete_por_fornecedor && typeof tipos_frete_por_fornecedor === 'object') {
      reqObj.tipos_frete_por_fornecedor = tipos_frete_por_fornecedor;
    }
    if (descontos_por_fornecedor && typeof descontos_por_fornecedor === 'object') {
      reqObj.descontos_por_fornecedor = descontos_por_fornecedor;
    }

    await saveReq(db, id, reqObj);
    res.json({ message: 'Cotações salvas com sucesso', requisicao: reqObj });
  } catch (error) {
    res.status(500).json({ message: 'Erro ao salvar cotações', error: error.message });
  }
});

// ============================================================
// POST /:id/simular-nfe — Simula leitura/recebimento de NF-e pelo Robô
// ============================================================
router.post('/:id/simular-nfe', async (req, res) => {
  try {
    const db = await getDb();
    const { id } = req.params;

    const row = await db.get(`SELECT * FROM requisicoes WHERE id = ?`, [id]);
    if (!row) return res.status(404).json({ message: 'Requisição não encontrada' });

    let reqObj = dbRowToReq(row);

    // Trava rigida de integridade: bloqueia transicao para concluido (Entrada no Estoque) se houver pedido sem numero Omie ou com erro
    const validacao = validarPedidosOmieParaConcluir(reqObj);
    if (!validacao.valido) {
      return res.status(400).json({
        message: validacao.mensagem,
        pedidosPendentes: validacao.pedidosPendentes
      });
    }

    // Carregar fornecedores para obter o nome/CNPJ do emitente
    let fornecedores = [];
    try {
      const fornRows = await db.all(`SELECT * FROM fornecedores_omie`);
      fornecedores = fornRows.map(r => ({ ...r, codigo_cliente_omie: r.codigo }));
    } catch { /* erro ignorado */ }

    // Para cada pedido, vincula a nota simulada
    reqObj.pedidos_omie = reqObj.pedidos_omie.map(pedido => {
      const forn = fornecedores.find(f => String(f.codigo_cliente_omie) === String(pedido.fornecedorId));
      const chaveAleatoria = '352609' + String(id).slice(-14).padStart(14, '0') + '55001' + String(Math.floor(100000000 + Math.random() * 900000000)) + '1' + String(Math.floor(10000000 + Math.random() * 90000000)) + '1';

      const notaSimulada = {
        chaveAcesso: chaveAleatoria,
        emitente: {
          nome: forn ? (forn.nome_fantasia || forn.razao_social) : (reqObj.solicitante || 'FORNECEDOR CERTIFICADO'),
          cnpj_cpf: forn?.cnpj_cpf || '12.345.678/0001-90'
        },
        dataEmissao: new Date().toISOString(),
        valorTotal: pedido.valorTotal || (reqObj.itens || []).filter(i => !isItemOcultoOrcamento(i)).reduce((acc, i) => acc + (Number(i.quantidade) * Number(i.valor_unitario || 0)), 0) || 0,
        itens: (pedido.itens && pedido.itens.length > 0 ? pedido.itens : (reqObj.itens || []).filter(i => !isItemOcultoOrcamento(i))).map(i => ({
          codigo: i.codigo || i.codigo_item || 'PRD001',
          descricao: i.descricao || 'Produto Adquirido',
          quantidade: Number(i.quantidade) || 1,
          valorUnitario: Number(i.valor_unitario) || 0,
          valorTotal: (Number(i.quantidade) || 1) * (Number(i.valor_unitario) || 0)
        })),
        status: 'recebida',
        simulada: true
      };

      return {
        ...pedido,
        nota_fiscal_vinculada: notaSimulada
      };
    });

    reqObj.status_compras = 'concluido';
    reqObj.historico_status = reqObj.historico_status || [];
    reqObj.historico_status.push({ status: 'concluido', data: new Date().toISOString() });

    // Atualiza a Omie para Faturamento pelo Fornecedor
    if (reqObj.pedidos_omie) {
      console.log(`[COMPRAS] 🚀 Iniciando avanço de etapa na Omie para 'Faturamento pelo Fornecedor' (Etapa 20)...`);
      for (const pedido of reqObj.pedidos_omie) {
        const idOmieParaAlterar = pedido.nCodPed || pedido.numeroPedido;
        if (idOmieParaAlterar && !String(idOmieParaAlterar).startsWith('ERRO')) {
          try {
            const resultOmie = await omiePedidosService.alterarEtapaPedido(idOmieParaAlterar, '20');
            if (resultOmie.erro) {
              console.error(`[COMPRAS] 🚨 Falha na Omie para o pedido ${pedido.numeroPedido} (ID: ${idOmieParaAlterar}): ${resultOmie.mensagem || resultOmie.faultcode}`);
            } else {
              console.log(`[COMPRAS] ✅ Mágica feita! Pedido ${pedido.numeroPedido} (ID: ${idOmieParaAlterar}) agora está aguardando Faturamento (Etapa 20) na Omie!`);
            }
          } catch (e) {
            console.error(`[COMPRAS] 🚨 Erro de conexão ao alterar etapa na Omie para o pedido ${pedido.numeroPedido}:`, e.message);
          }
        } else {
          console.log(`[COMPRAS] ⚠️ Ignorando pedido com ID inválido: ${pedido.numeroPedido}`);
        }
      }
    }

    await saveReq(db, id, reqObj);

    const io = req.app.get('io');
    if (io) {
      io.emit('produtos_atualizados');
      io.emit('requisicoes_atualizadas');
    }

    res.json({ message: 'NF-e simulada com sucesso e vinculada à requisição!', requisicao: reqObj });
  } catch (error) {
    console.error('Erro ao simular NFe:', error);
    res.status(500).json({ message: 'Erro ao simular NFe', error: error.message });
  }
});

router.post('/:id/despachar-combustivel', async (req, res) => {
  try {
    const db = await getDb();
    const io = req.app.get('io');
    const resultado = await despacharRequisicaoCombustivel({
      db,
      reqId: req.params.id,
      io
    });
    res.json(resultado);
  } catch (error) {
    console.error('Erro ao despachar requisição de combustível:', error);
    const status = error.statusCode || 500;
    res.status(status).json({ message: error.message || 'Erro ao despachar combustível' });
  }
});

export default router;
