/**
 * Serviço Centralizado de Integração com a API de Estoque da Omie
 * 
 * Gerencia:
 * 1. Consulta individual de saldo em tempo real (sob demanda no Almoxarifado)
 * 2. Sincronização geral noturna / em lote com a Omie
 * 3. Histórico e auditoria de sincronizações de estoque
 * 4. Ajustes manuais e listagem de locais de estoque
 */

import getDb from '../config/database.js';

const OMIE_ESTOQUE_AJUSTE_URL = 'https://app.omie.com.br/api/v1/estoque/ajuste/';
const OMIE_ESTOQUE_LOCAL_URL = 'https://app.omie.com.br/api/v1/estoque/local/';
const OMIE_ESTOQUE_CONSULTA_URL = 'https://app.omie.com.br/api/v1/estoque/consulta/';
const OMIE_ESTOQUE_RESUMO_URL = 'https://app.omie.com.br/api/v1/estoque/resumo/';

const RATE_LIMIT_MS = 350;
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Cache em memória para locais de estoque (válido por 1 hora)
let locaisCache = null;
let locaisCacheTime = 0;

async function chamarOmie(method, params, endpoint) {
  const appKey = process.env.OMIE_APP_KEY;
  const appSecret = process.env.OMIE_APP_SECRET;

  if (!appKey || !appSecret) {
    console.error(`[OMIE ESTOQUE] ❌ APP_KEY ou APP_SECRET não configurados no .env`);
    return { erro: true, mensagem: 'Credenciais Omie não configuradas no .env' };
  }

  const payload = {
    call: method,
    app_key: appKey,
    app_secret: appSecret,
    param: [params]
  };

  try {
    await sleep(RATE_LIMIT_MS);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await response.json();

    if (data.faultstring) {
      console.warn(`[OMIE ESTOQUE] ⚠️ Aviso Omie (${method}): ${data.faultstring} (${data.faultcode || ''})`);
      return { erro: true, faultcode: data.faultcode, mensagem: data.faultstring };
    }

    return { erro: false, dados: data };
  } catch (err) {
    console.error(`[OMIE ESTOQUE] ❌ Erro de conexão em ${method}: ${err.message}`);
    return { erro: true, mensagem: err.message };
  }
}

/**
 * Obtém os locais de estoque ativos da Omie com cache
 */
async function obterLocaisEstoque() {
  const agora = Date.now();
  if (locaisCache && (agora - locaisCacheTime < 3600000)) {
    return locaisCache;
  }

  const res = await chamarOmie('ListarLocaisEstoque', {
    nPagina: 1,
    nRegPorPagina: 50
  }, OMIE_ESTOQUE_LOCAL_URL);

  if (!res.erro && res.dados && res.dados.locaisEncontrados) {
    locaisCache = res.dados.locaisEncontrados;
    locaisCacheTime = agora;
    return locaisCache;
  }

  return locaisCache || [];
}

/**
 * Retorna a data atual no formato exigido pela Omie (DD/MM/AAAA)
 */
function formatarDataHojeOmie() {
  const hoje = new Date();
  const dia = String(hoje.getDate()).padStart(2, '0');
  const mes = String(hoje.getMonth() + 1).padStart(2, '0');
  const ano = hoje.getFullYear();
  return `${dia}/${mes}/${ano}`;
}

/**
 * Extrai o saldo numérico de um item retornado pela Omie, priorizando nSaldo, fisico ou disponivel
 */
function extrairSaldoItem(item) {
  if (item === null || item === undefined) return 0;
  if (typeof item === 'number') return isNaN(item) ? 0 : item;

  // nSaldo retornado no ObterEstoqueProduto e ListarPosEstoque
  if (item.nSaldo !== undefined && item.nSaldo !== null) {
    const val = parseFloat(item.nSaldo);
    if (!isNaN(val)) return val;
  }
  // Se tiver campo fisico, subtrai reservado
  if (item.fisico !== undefined && item.fisico !== null) {
    const fis = parseFloat(item.fisico) || 0;
    const res = parseFloat(item.reservado) || 0;
    return fis - res;
  }
  if (item.nDisponivel !== undefined && item.nDisponivel !== null) {
    const val = parseFloat(item.nDisponivel);
    if (!isNaN(val)) return val;
  }
  if (item.nFisico !== undefined && item.nFisico !== null) {
    const val = parseFloat(item.nFisico);
    if (!isNaN(val)) return val;
  }
  if (item.saldo !== undefined && item.saldo !== null) {
    const val = parseFloat(item.saldo);
    if (!isNaN(val)) return val;
  }

  return 0;
}

/**
 * Mapeia lista de posições de estoque por local retornada pela Omie
 */
function mapearLocaisEstoque(lista) {
  if (!lista) return [];
  const array = Array.isArray(lista) ? lista : [lista];
  return array.map(loc => {
    const saldoDisp = extrairSaldoItem(loc);
    const fisico = parseFloat(loc.fisico ?? loc.nFisico ?? loc.nSaldo ?? 0) || 0;
    const reservado = parseFloat(loc.reservado ?? 0) || 0;
    const minimo = parseFloat(loc.nEstoqueMinimo ?? loc.estoque_minimo ?? 0) || 0;
    const previsaoEntrada = parseFloat(loc.nPrevisaoEntrada ?? 0) || 0;
    const previsaoSaida = parseFloat(loc.nPrevisaoSaida ?? 0) || 0;
    const nomeLocal = loc.cDescricaoLocal || loc.descricao_local || loc.local || 'Local de Estoque';
    const idLocal = loc.nIdlocal || loc.codigo_local_estoque || 0;

    return {
      nIdlocal: idLocal,
      local: nomeLocal,
      saldo: parseFloat(saldoDisp.toFixed(4)),
      fisico: parseFloat(fisico.toFixed(4)),
      reservado: parseFloat(reservado.toFixed(4)),
      minimo: parseFloat(minimo.toFixed(4)),
      previsaoEntrada: parseFloat(previsaoEntrada.toFixed(4)),
      previsaoSaida: parseFloat(previsaoSaida.toFixed(4))
    };
  });
}

/**
 * Consulta o saldo atual de um produto na Omie em tempo real
 * 1º Tenta a API de Resumo (ObterEstoqueProduto) em /estoque/resumo/
 * 2º Se necessário, faz fallback para PosicaoEstoque em /estoque/consulta/
 */
async function consultarSaldoOmiePorLocais(codigo, id_prod) {
  const dataHoje = formatarDataHojeOmie();

  const paramsResumo = {
    cCodigo: codigo || '',
    dDia: dataHoje
  };
  if (id_prod && parseInt(id_prod) > 0) {
    paramsResumo.nIdProduto = parseInt(id_prod);
  }

  // 1. Tenta primariamente ObterEstoqueProduto (API de Resumo Oficial)
  const resResumo = await chamarOmie('ObterEstoqueProduto', paramsResumo, OMIE_ESTOQUE_RESUMO_URL);

  if (!resResumo.erro && resResumo.dados) {
    const lista = resResumo.dados.listaEstoque;
    const locaisMapeados = mapearLocaisEstoque(lista);

    if (locaisMapeados.length > 0) {
      const saldoTotal = locaisMapeados.reduce((acc, l) => acc + (l.saldo || 0), 0);
      return {
        saldoTotal: parseFloat(saldoTotal.toFixed(4)),
        locais: locaisMapeados
      };
    }

    // Se não veio listaEstoque, checa campos diretos na raiz
    const saldoRaiz = extrairSaldoItem(resResumo.dados);
    return {
      saldoTotal: parseFloat(saldoRaiz.toFixed(4)),
      locais: []
    };
  }

  // 2. Se a API de Resumo não tiver bloqueio, mas deu outro aviso, tenta o fallback PosicaoEstoque
  if (resResumo.erro) {
    // Se for bloqueio de taxa de consumo (MISUSE_API_PROCESS), aborta para evitar chamadas em cascata
    const isBloqueioConsumo = (
      (resResumo.mensagem && (resResumo.mensagem.includes('MISUSE_API_PROCESS') || resResumo.mensagem.includes('consumo indevido'))) ||
      (resResumo.faultcode && String(resResumo.faultcode).includes('MISUSE_API_PROCESS'))
    );
    if (isBloqueioConsumo) {
      throw new Error('A API da Omie está em período de espera temporário por segurança (limite de consumo). Tente novamente em 1 minuto.');
    }

    // Se for erro de autenticação ou aplicativo suspenso, não tenta fallback para evitar requisições inúteis
    const isErroCredencial = (
      (resResumo.mensagem && (resResumo.mensagem.includes('inválida') || resResumo.mensagem.includes('suspenso'))) ||
      (resResumo.faultcode === 'SOAP-ENV:Server')
    );
    if (isErroCredencial) {
      throw new Error(`Credenciais Omie inválidas ou aplicativo suspenso: ${resResumo.mensagem}`);
    }

    console.warn(`[OMIE ESTOQUE] ObterEstoqueProduto aviso: ${resResumo.mensagem}. Tentando método PosicaoEstoque...`);

    const resConsulta = await chamarOmie('PosicaoEstoque', {
      id_prod: parseInt(id_prod) || 0,
      cod_int: codigo || '',
      codigo_local_estoque: 0,
      data: dataHoje
    }, OMIE_ESTOQUE_CONSULTA_URL);

    if (resConsulta.erro) {
      const isBloqueioConsulta = (
        (resConsulta.mensagem && (resConsulta.mensagem.includes('MISUSE_API_PROCESS') || resConsulta.mensagem.includes('consumo indevido'))) ||
        (resConsulta.faultcode && String(resConsulta.faultcode).includes('MISUSE_API_PROCESS'))
      );
      if (isBloqueioConsulta) {
        throw new Error('A API da Omie está em período de espera temporário por segurança (limite de consumo). Tente novamente em 1 minuto.');
      }
      throw new Error(resConsulta.mensagem || resResumo.mensagem || 'Falha ao consultar estoque na Omie');
    }

    if (resConsulta.dados) {
      if (Array.isArray(resConsulta.dados.produtos) && resConsulta.dados.produtos.length > 0) {
        const locaisMapeados = mapearLocaisEstoque(resConsulta.dados.produtos);
        const saldoTotal = locaisMapeados.reduce((acc, l) => acc + (l.saldo || 0), 0);
        return {
          saldoTotal: parseFloat(saldoTotal.toFixed(4)),
          locais: locaisMapeados
        };
      }
      const saldoRaiz = extrairSaldoItem(resConsulta.dados);
      return {
        saldoTotal: parseFloat(saldoRaiz.toFixed(4)),
        locais: []
      };
    }
  }

  return {
    saldoTotal: 0,
    locais: []
  };
}

/**
 * 1. CONSULTA INDIVIDUAL: Sincroniza o saldo de um único produto e registra auditoria
 */
async function consultarSaldoIndividual(codigoProduto, usuarioNome = 'Sistema') {
  const db = await getDb();

  // 1. Busca o produto no banco local
  const row = await db.get(
    `SELECT codigo, descricao, quantidade_estoque, dados_json FROM produtos_omie WHERE codigo = ?`,
    [codigoProduto]
  );

  if (!row) {
    throw new Error(`Produto '${codigoProduto}' não encontrado no catálogo.`);
  }

  let dadosJson = {};
  try {
    dadosJson = typeof row.dados_json === 'string' ? JSON.parse(row.dados_json) : (row.dados_json || {});
  } catch {
    dadosJson = {};
  }

  const id_prod = dadosJson.codigo_produto || 0;
  const saldoAnterior = parseFloat(row.quantidade_estoque) || 0;

  // 2. Consulta o saldo real na Omie
  const resultadoConsulta = await consultarSaldoOmiePorLocais(codigoProduto, id_prod);
  const novoSaldo = typeof resultadoConsulta === 'number' ? resultadoConsulta : (resultadoConsulta.saldoTotal ?? 0);
  const posicoesLocais = resultadoConsulta.locais || [];
  const diferenca = parseFloat((novoSaldo - saldoAnterior).toFixed(4));

  // 3. Atualiza o banco local
  dadosJson.quantidade_estoque = novoSaldo;
  dadosJson.posicoes_estoque_omie = posicoesLocais;
  const dadosJsonStr = JSON.stringify(dadosJson);

  if (db.driver === 'mysql') {
    await db.run(
      `UPDATE produtos_omie SET quantidade_estoque = ?, dados_json = ?, atualizado_em = NOW() WHERE codigo = ?`,
      [novoSaldo, dadosJsonStr, codigoProduto]
    );
  } else {
    await db.run(
      `UPDATE produtos_omie SET quantidade_estoque = ?, dados_json = ?, atualizado_em = CURRENT_TIMESTAMP WHERE codigo = ?`,
      [novoSaldo, dadosJsonStr, codigoProduto]
    );
  }

  // 4. Registra no histórico de auditoria
  try {
    await db.run(
      `INSERT INTO historico_sincronizacao_estoque 
       (tipo, codigo_produto, descricao_produto, saldo_anterior, saldo_novo, diferenca, origem, usuario, status, detalhes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'INDIVIDUAL',
        codigoProduto,
        row.descricao || '',
        saldoAnterior,
        novoSaldo,
        diferenca,
        'MANUAL_USUARIO',
        usuarioNome || 'Almoxarife',
        'SUCESSO',
        `Saldo verificado e alinhado diretamente com a Omie.`
      ]
    );
  } catch (errAudit) {
    console.error(`[OMIE ESTOQUE] Erro ao gravar histórico:`, errAudit.message);
  }

  console.log(`[OMIE ESTOQUE] ✅ ${codigoProduto} sincronizado: De ${saldoAnterior} para ${novoSaldo} (Dif: ${diferenca > 0 ? '+' : ''}${diferenca}) por ${usuarioNome}`);

  return {
    sucesso: true,
    codigo: codigoProduto,
    descricao: row.descricao,
    saldoAnterior,
    novoSaldo,
    diferenca,
    locais: posicoesLocais,
    atualizadoEm: new Date().toISOString()
  };
}

// Locais operacionais oficiais para alinhamento de estoque
const LOCAIS_OPERACIONAIS = [
  { id: 687827873, nome: '01 - Almoxarifado' },
  { id: 685531866, nome: 'Local Padrao' },
  { id: 11977982060, nome: '30 - Seguranca do Trabalho' },
  { id: 688337027, nome: '02 - Armazem de Materia Prima' },
  { id: 1649011537, nome: '23 - Posto de Combustivel' },
  { id: 741105884, nome: '05 - Armazem Const. Civil' },
  { id: 11957714311, nome: '29 - Oficina Eletronica' },
  { id: 11883187969, nome: '26 - QEL5310 Viatura Eletricistas' },
  { id: 11883188012, nome: '27 - QDO9558 Viatura Eletricistas' },
  { id: 11896632731, nome: '28 - JVH-9B56' },
  { id: 741105962, nome: '06 - Armazem Fabrica de Racao' }
];

/**
 * 2. ROTINA GERAL / NOTURNA: Varredura de estoque e alinhamento em lote
 * Consulta os locais operacionais da empresa (com foco em 01 - Almoxarifado),
 * aplica regra anti-negativos e consolida os saldos reais no MariaDB.
 */
async function sincronizarPosicaoEstoqueGeral(origem = 'AUTOMATICO_NOTURNO', usuarioNome = 'Sistema Noturno', limitePaginas = null) {
  console.log(`[OMIE ESTOQUE] 🌙 Iniciando rotina de alinhamento de estoque (${origem}) disparada por ${usuarioNome}...`);
  const db = await getDb();
  const inicio = Date.now();

  let totalVerificados = 0;
  let totalAtualizados = 0;
  let divergencias = [];

  try {
    // 1. Carrega todos os produtos do banco local para mapas em memória
    const produtosLocais = await db.all(`SELECT codigo, descricao, quantidade_estoque, dados_json FROM produtos_omie`);
    console.log(`[OMIE ESTOQUE] 📚 Banco local possui ${produtosLocais.length} produtos carregados para alinhamento.`);

    const mapaPorIdOmie = new Map(); // nCodProd (number) -> produto
    const mapaPorCodigo = new Map(); // codigo (string) -> produto

    for (const p of produtosLocais) {
      let dj = {};
      try { dj = typeof p.dados_json === 'string' ? JSON.parse(p.dados_json) : (p.dados_json || {}); } catch { }
      if (dj.codigo_produto) {
        mapaPorIdOmie.set(Number(dj.codigo_produto), p);
      }
      if (dj.nCodProd) {
        mapaPorIdOmie.set(Number(dj.nCodProd), p);
      }
      if (p.codigo) {
        mapaPorCodigo.set(String(p.codigo).trim().toUpperCase(), p);
      }
      if (dj.codigo) {
        mapaPorCodigo.set(String(dj.codigo).trim().toUpperCase(), p);
      }
    }

    const dataPosicao = formatarDataHojeOmie();

    // Mapa em memória para agrupar posições por local para cada produto
    // Chave: codigo -> { prodLocal, posicoesPorLocal: Map(localId => { local, saldo, fisico, reservado }) }
    const mapaConsolidado = new Map();

    // 2. Varredura por cada um dos locais operacionais
    for (const loc of LOCAIS_OPERACIONAIS) {
      let pagina = 1;
      let totPaginas = 1;

      do {
        let res = null;
        let tentativas = 0;
        const MAX_TENTATIVAS = 3;

        while (tentativas < MAX_TENTATIVAS) {
          tentativas++;
          res = await chamarOmie('ListarPosEstoque', {
            nPagina: pagina,
            nRegPorPagina: 50,
            dDataPosicao: dataPosicao,
            cExibeTodos: 'N', // Apenas produtos com saldo/movimentação no local (rápido e preciso)
            codigo_local_estoque: loc.id
          }, OMIE_ESTOQUE_CONSULTA_URL);

          if (!res.erro && res.dados && res.dados.produtos) {
            break;
          }

          if (res.faultcode && res.faultcode.includes('SOAP-ENV')) {
            break; // Sem mais registros para este local
          }

          await sleep(1500);
        }

        if (res.erro || !res.dados || !res.dados.produtos) {
          break;
        }

        totPaginas = res.dados.nTotPaginas || 1;

        for (const item of res.dados.produtos) {
          const nCodProd = Number(item.nCodProd || 0);
          const codStr = String(item.cCodigo || item.codigo || item.cCodInt || '').trim().toUpperCase();

          const prodLocal = (nCodProd > 0 ? mapaPorIdOmie.get(nCodProd) : null) || mapaPorCodigo.get(codStr);
          if (!prodLocal) continue;

          const codChave = prodLocal.codigo;
          const saldoItem = extrairSaldoItem(item);

          if (!mapaConsolidado.has(codChave)) {
            mapaConsolidado.set(codChave, {
              prodLocal,
              posicoesPorLocal: new Map()
            });
          }

          const reg = mapaConsolidado.get(codChave);
          reg.posicoesPorLocal.set(loc.id, {
            nIdlocal: loc.id,
            local: loc.nome,
            saldo: saldoItem,
            fisico: parseFloat(item.fisico || 0),
            reservado: parseFloat(item.reservado || 0)
          });
        }

        pagina++;
        await sleep(RATE_LIMIT_MS);
        if (limitePaginas && pagina > Number(limitePaginas)) break;
      } while (pagina <= totPaginas);
    }

    console.log(`[OMIE ESTOQUE] 🔍 Total de produtos operacionais identificados na Omie: ${mapaConsolidado.size}. Alinhando saldos com o banco...`);

    // 3. Aplica regra Anti-Negativos e atualiza o MariaDB
    for (const [codigo, dados] of mapaConsolidado.entries()) {
      totalVerificados++;
      const rowLocal = dados.prodLocal;
      const saldoLocalAtual = parseFloat(rowLocal.quantidade_estoque) || 0;
      const posicoes = Array.from(dados.posicoesPorLocal.values());

      // Soma apenas locais com saldo positivo (> 0)
      let somaPositiva = 0;
      for (const pos of posicoes) {
        if (pos.saldo > 0) {
          somaPositiva += pos.saldo;
        }
      }
      somaPositiva = parseFloat(somaPositiva.toFixed(4));

      if (Math.abs(saldoLocalAtual - somaPositiva) > 0.0001) {
        const diff = parseFloat((somaPositiva - saldoLocalAtual).toFixed(4));

        let dJson = {};
        try { dJson = typeof rowLocal.dados_json === 'string' ? JSON.parse(rowLocal.dados_json || '{}') : (rowLocal.dados_json || {}); } catch { }
        dJson.quantidade_estoque = somaPositiva;
        dJson.posicoes_estoque_omie = posicoes;

        if (db.driver === 'mysql') {
          await db.run(
            `UPDATE produtos_omie SET quantidade_estoque = ?, dados_json = ?, atualizado_em = NOW() WHERE codigo = ?`,
            [somaPositiva, JSON.stringify(dJson), codigo]
          );
        } else {
          await db.run(
            `UPDATE produtos_omie SET quantidade_estoque = ?, dados_json = ?, atualizado_em = CURRENT_TIMESTAMP WHERE codigo = ?`,
            [somaPositiva, JSON.stringify(dJson), codigo]
          );
        }

        divergencias.push({
          codigo,
          descricao: rowLocal.descricao,
          saldoAnterior: saldoLocalAtual,
          saldoNovo: somaPositiva,
          diferenca: diff
        });
        totalAtualizados++;
      }
    }

    const duracaoSegundos = ((Date.now() - inicio) / 1000).toFixed(1);
    const detalheResumo = `${totalVerificados} itens verificados, ${totalAtualizados} saldos alinhados nos locais operacionais em ${duracaoSegundos}s.`;

    // Grava registro resumo na tabela de histórico
    await db.run(
      `INSERT INTO historico_sincronizacao_estoque 
       (tipo, codigo_produto, descricao_produto, saldo_anterior, saldo_novo, diferenca, origem, usuario, status, detalhes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'GERAL_NOTURNO',
        null,
        'Varredura Consolidada de Estoque (Locais Operacionais)',
        null,
        null,
        totalAtualizados,
        origem,
        usuarioNome,
        'SUCESSO',
        detalheResumo
      ]
    );

    console.log(`[OMIE ESTOQUE] 🎉 Rotina de estoque concluída: ${detalheResumo}`);

    return {
      sucesso: true,
      totalVerificados,
      totalAtualizados,
      duracaoSegundos,
      divergencias: divergencias.slice(0, 50)
    };
  } catch (errGeral) {
    console.error(`[OMIE ESTOQUE] ❌ Erro na rotina noturna:`, errGeral.message);
    try {
      await db.run(
        `INSERT INTO historico_sincronizacao_estoque 
         (tipo, codigo_produto, descricao_produto, saldo_anterior, saldo_novo, diferenca, origem, usuario, status, detalhes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          'GERAL_NOTURNO',
          null,
          'Varredura Consolidada de Estoque',
          null,
          null,
          0,
          origem,
          usuarioNome,
          'ERRO',
          `Falha: ${errGeral.message}`
        ]
      );
    } catch { }
    return { sucesso: false, erro: errGeral.message };
  }
}

/**
 * 3. HISTÓRICO: Retorna o histórico de sincronização
 */
async function obterHistorico(codigoProduto = null, limite = 50) {
  const db = await getDb();
  const limitNum = parseInt(limite) || 50;

  if (codigoProduto) {
    return await db.all(
      `SELECT * FROM historico_sincronizacao_estoque 
       WHERE codigo_produto = ? 
       ORDER BY criado_em DESC 
       LIMIT ?`,
      [codigoProduto, limitNum]
    );
  }

  return await db.all(
    `SELECT * FROM historico_sincronizacao_estoque 
     ORDER BY criado_em DESC 
     LIMIT ?`,
    [limitNum]
  );
}

/**
 * Realiza um ajuste manual de estoque (Entrada ou Saída) na Omie
 */
async function ajustarEstoque(opcoes) {
  const {
    codigoLocalEstoque,
    codigoProduto,
    quantidade,
    observacao,
    tipo = 'ENT',
    valorUnitario = 0.01
  } = opcoes;

  console.log(`[OMIE ESTOQUE] 📦 Enviando ajuste (${tipo}) para produto ${codigoProduto} no local ${codigoLocalEstoque}`);

  return chamarOmie('IncluirAjusteEstoque', {
    codigo_local_estoque: codigoLocalEstoque,
    id_prod: codigoProduto,
    data: new Date().toLocaleDateString('pt-BR'),
    quan: quantidade,
    obs: observacao,
    origem: "AJU",
    tipo: tipo,
    motivo: "INV",
    valor: valorUnitario
  }, OMIE_ESTOQUE_AJUSTE_URL);
}

/**
 * Lista locais de estoque cadastrados na Omie
 */
async function listarLocais(nPagina = 1, nRegPorPagina = 100) {
  return chamarOmie('ListarLocaisEstoque', {
    nPagina,
    nRegPorPagina
  }, OMIE_ESTOQUE_LOCAL_URL);
}

export default {
  consultarSaldoIndividual,
  sincronizarPosicaoEstoqueGeral,
  obterHistorico,
  ajustarEstoque,
  listarLocais
};
