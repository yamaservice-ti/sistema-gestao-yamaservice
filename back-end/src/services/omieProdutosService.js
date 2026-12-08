import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import getDb from '../config/database.js';
import { getProdutosDb } from '../shared/repositories/produtoRepository.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// A função salvarProdutosDb será substituída por inserção direta no loop final

const OMIE_PRODUTOS_URL = 'https://app.omie.com.br/api/v1/geral/produtos/';
const OMIE_CARACTERISTICAS_URL = 'https://app.omie.com.br/api/v1/geral/caracteristicas/';
const OMIE_PROD_CARACT_URL = 'https://app.omie.com.br/api/v1/geral/prodcaract/';
const RATE_LIMIT_MS = 350;
const CACHE_CONSULTA_TTL_MS = 60000;

// Cache em memoria (TTL 60s) para evitar erro REDUNDANT em ListarProdutos e ConsultarProduto
const cacheConsultasOmie = new Map();

function limparCacheConsultasOmie() {
  cacheConsultasOmie.clear();
}

function interpretarErroOmie(method, faultstring = '', faultcode = '') {
  const msg = String(faultstring || '').trim();
  const code = String(faultcode || '').trim();
  const isRedundant = /REDUNDANT|Consumo redundante/i.test(msg) || /REDUNDANT/i.test(code);
  const isBloqueioApi = /MISUSE_API_PROCESS|API bloqueada por consumo indevido/i.test(msg) || /MISUSE_API_PROCESS/i.test(code);
  const matchSegundos = msg.match(/(\d+)\s*segundos?/i);
  const segundosEspera = matchSegundos ? Number(matchSegundos[1]) : (isRedundant ? 60 : 0);

  let mensagemFormatada = msg;
  if (isRedundant) {
    mensagemFormatada = `Consumo redundante detectado pela Omie em ${method}. Aguarde cerca de ${segundosEspera || 60} segundos antes de tentar novamente. (${msg})`;
  } else if (isBloqueioApi && segundosEspera > 0) {
    mensagemFormatada = `API Omie temporariamente bloqueada por limite de requisicoes. Aguarde ${segundosEspera} segundos para tentar novamente. (${msg})`;
  }

  return {
    erro: true,
    faultcode: code || 'OMIE_ERROR',
    mensagem: mensagemFormatada,
    mensagemOriginal: msg,
    redundant: isRedundant,
    bloqueioApi: isBloqueioApi,
    segundosEspera
  };
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function chamarOmie(method, params, endpoint = OMIE_PRODUTOS_URL) {
  const appKey = process.env.OMIE_APP_KEY;
  const appSecret = process.env.OMIE_APP_SECRET;

  if (!appKey || !appSecret) {
    console.error(`[OMIE PRODUTOS] APP_KEY ou APP_SECRET nao configurados no .env`);
    return { erro: true, mensagem: 'Credenciais Omie nao configuradas' };
  }

  const isMetodoLeituraCacheavel = (method === 'ListarProdutos' || method === 'ConsultarProduto') && !params?._ignorarCache;
  const cacheKey = isMetodoLeituraCacheavel ? `${endpoint}::${method}::${JSON.stringify(params || {})}` : null;

  if (cacheKey && cacheConsultasOmie.has(cacheKey)) {
    const cached = cacheConsultasOmie.get(cacheKey);
    if (Date.now() - cached.timestamp < CACHE_CONSULTA_TTL_MS) {
      return cached.resultado;
    }
    cacheConsultasOmie.delete(cacheKey);
  }

  const paramLimpo = { ...(params || {}) };
  delete paramLimpo._ignorarCache;

  const payload = {
    call: method,
    app_key: appKey,
    app_secret: appSecret,
    param: [paramLimpo]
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
      console.error(`[OMIE PRODUTOS] Erro da Omie no metodo ${method}: ${data.faultstring}`);
      return interpretarErroOmie(method, data.faultstring, data.faultcode);
    }

    const resultadoOk = { erro: false, dados: data };

    if (cacheKey) {
      cacheConsultasOmie.set(cacheKey, {
        timestamp: Date.now(),
        resultado: resultadoOk
      });
    } else if (method === 'IncluirProduto' || method === 'AlterarProduto') {
      limparCacheConsultasOmie();
    }

    return resultadoOk;
  } catch (err) {
    console.error(`[OMIE PRODUTOS] Erro HTTP em ${method}: ${err.message}`);
    return { erro: true, mensagem: err.message };
  }
}

/**
 * Busca todos os produtos ativos na Omie e faz o merge com os locais
 */
async function sincronizarProdutosPrd(forcar = false) {
  try {
    const db = await getDb();
    const countRow = await db.get(`SELECT COUNT(*) as total FROM produtos_omie`);
    if (countRow?.total > 1000 && !forcar) {
      console.log(`[OMIE PRODUTOS] ℹ️ Base de produtos já populada com ${countRow.total} itens. Sincronização geral mantida para os horários agendados.`);
      return;
    }
  } catch(e) {}

  console.log(`[OMIE PRODUTOS] 🔄 Iniciando sincronização automática de produtos...`);
  
  let pagina = 1;
  const registros_por_pagina = 100;
  let total_de_paginas = 1;
  const produtosOmiePrd = [];

  try {
    // 1. Busca todos os produtos da Omie (paginado com retry)
    do {
      let response = null;
      let tentativas = 0;
      const MAX_TENTATIVAS = 3;

      while (tentativas < MAX_TENTATIVAS) {
        tentativas++;
        response = await chamarOmie('ListarProdutos', {
          pagina,
          registros_por_pagina,
          apenas_importado_api: "N",
          filtrar_apenas_omiepdv: "N",
          inativo: "N",
          exibir_caracteristicas: "S", 
          exibir_tabelas_preco: "S",   
          exibir_obs: "S",             
          exibir_kit: "S",             
          exibir_info_variacoes: "S"
        });

        if (!response.erro && response.dados) {
          break; // Sucesso na página
        }

        console.warn(`[OMIE PRODUTOS] ⚠️ Tentativa ${tentativas}/${MAX_TENTATIVAS} falhou na página ${pagina}: ${response.mensagem || 'Falha de comunicação'}. Aguardando 2s...`);
        await sleep(2000);
      }

      if (response.erro || !response.dados) {
        console.error(`[OMIE PRODUTOS] ❌ Falha definitiva ao buscar página ${pagina} após ${MAX_TENTATIVAS} tentativas. Continuando próximas páginas...`);
        pagina++;
        continue;
      }

      const { dados } = response;
      if (pagina === 1) console.log(`[OMIE PRODUTOS] Total de registros na Omie: ${dados.total_de_registros} | Paginas: ${dados.total_de_paginas}`);
      
      total_de_paginas = dados.total_de_paginas;

      if (dados.produto_servico_cadastro) {
        const prds = dados.produto_servico_cadastro.filter(p => 
          p.codigo && p.codigo.startsWith('PRD') && p.inativo === 'N'
        );
        produtosOmiePrd.push(...prds);
      }

      pagina++;
    } while (pagina <= total_de_paginas);

    console.log(`[OMIE PRODUTOS] ✅ Foram encontrados ${produtosOmiePrd.length} produtos 'PRD' ativos na Omie.`);

    // 2. Lê os produtos locais do banco de dados
    let produtosLocais = [];
    try {
      produtosLocais = await getProdutosDb();
    } catch (err) {
      console.error(`[OMIE PRODUTOS] Erro ao ler produtos do banco de dados:`, err);
    }

    const mapaLocal = new Map(produtosLocais.map(p => [p.codigo, p]));

    // 3. Lógica de Merge
    let novosCount = 0;
    let atualizadosCount = 0;

    for (const prodOmie of produtosOmiePrd) {
      const codigo = prodOmie.codigo;
      const existeLocal = mapaLocal.get(codigo);

      if (existeLocal) {
        // Atualiza campos cadastrais, mantendo lote, validade, e saldo que possam ser controlados localmente
        existeLocal.descricao = prodOmie.descricao;
        existeLocal.valor_unitario = prodOmie.valor_unitario;
        existeLocal.codigo_produto = prodOmie.codigo_produto; // ID da omie
        existeLocal.inativo = prodOmie.inativo;
        existeLocal.unidade = prodOmie.unidade;
        
        // Puxa o código de barras (EAN) da Omie, se existir e for válido, 
        // ou se a Omie não tiver, mantém o local. Mas como a Omie é a fonte da verdade, 
        // vamos priorizar o que vem de lá se não for vazio.
        if (prodOmie.ean) {
          existeLocal.ean = prodOmie.ean;
        }

        // Puxa as características atualizadas e extrai setor e endereço
        if (prodOmie.caracteristicas && Array.isArray(prodOmie.caracteristicas)) {
          existeLocal.caracteristicas = prodOmie.caracteristicas;
          const s = prodOmie.caracteristicas.find(c => (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase() === 'SETOR');
          if (s) existeLocal.setor = s.cConteudo || s.conteudo || '';
          const e = prodOmie.caracteristicas.find(c => {
            const n = (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase();
            return n === 'ENDEREÇO' || n === 'ENDERECO';
          });
          if (e) existeLocal.endereco = e.cConteudo || e.conteudo || '';
        }
        
        atualizadosCount++;
      } else {
        // Adiciona novo
        const caracs = Array.isArray(prodOmie.caracteristicas) ? prodOmie.caracteristicas : [];
        const s = caracs.find(c => (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase() === 'SETOR');
        const e = caracs.find(c => {
          const n = (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase();
          return n === 'ENDEREÇO' || n === 'ENDERECO';
        });
        mapaLocal.set(codigo, {
          ...prodOmie,
          setor: s ? (s.cConteudo || s.conteudo || '') : '',
          endereco: e ? (e.cConteudo || e.conteudo || '') : (prodOmie.endereco || ''),
          quantidade_estoque: prodOmie.quantidade_estoque || 0,
          estoque_minimo: 0,
          lotes: []
        });
        novosCount++;
      }
    }

    // Só marca inativo se a varredura percorreu todas as páginas até o final
    if (pagina > total_de_paginas && produtosOmiePrd.length >= 1000) {
      const codigosOmieSet = new Set(produtosOmiePrd.map(p => p.codigo));
      for (const [codigo, prodLocal] of mapaLocal.entries()) {
        if (codigo.startsWith('PRD') && !codigosOmieSet.has(codigo)) {
          prodLocal.inativo = "S";
        }
      }
    }

    // 4. Salvar banco de dados SQL (INSERT / UPDATE linha por linha)
    const db = await getDb();
    const produtosFinais = Array.from(mapaLocal.values());
    const isMysql = db.driver === 'mysql';

    for (const p of produtosFinais) {
      if (!p.codigo) continue;
      const codigo = p.codigo.toString();
      const descricao = p.descricao || '';
      const ncm = p.ncm || '';
      const ean = p.ean || '';
      const valor_unitario = parseFloat(p.valor_unitario) || 0;
      const quantidade_estoque = parseFloat(p.quantidade_estoque) || 0;
      const dadosJson = JSON.stringify(p);

      if (isMysql) {
        await db.run(
          `INSERT INTO produtos_omie (codigo, descricao, ncm, ean, valor_unitario, quantidade_estoque, dados_json)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE 
             descricao = VALUES(descricao),
             ncm = VALUES(ncm),
             ean = VALUES(ean),
             valor_unitario = VALUES(valor_unitario),
             quantidade_estoque = VALUES(quantidade_estoque),
             dados_json = VALUES(dados_json),
             atualizado_em = NOW()`,
          [codigo, descricao, ncm, ean, valor_unitario, quantidade_estoque, dadosJson]
        );
      } else {
        await db.run(
          `INSERT INTO produtos_omie (codigo, descricao, ncm, ean, valor_unitario, quantidade_estoque, dados_json)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(codigo) DO UPDATE SET 
             descricao = excluded.descricao,
             ncm = excluded.ncm,
             ean = excluded.ean,
             valor_unitario = excluded.valor_unitario,
             quantidade_estoque = excluded.quantidade_estoque,
             dados_json = excluded.dados_json,
             atualizado_em = CURRENT_TIMESTAMP`,
          [codigo, descricao, ncm, ean, valor_unitario, quantidade_estoque, dadosJson]
        );
      }
    }

    console.log(`[OMIE PRODUTOS] 🎉 Sincronização concluída! Novos: ${novosCount} | Atualizados: ${atualizadosCount}`);

  } catch (err) {
    console.error(`[OMIE PRODUTOS] ❌ Erro geral na sincronização:`, err);
  }
}

/**
 * Altera dados de um produto específico na Omie (como EAN, características)
 */
async function alterarProdutoNaOmie(codigo_produto, dadosAlteracao) {
  return await chamarOmie('AlterarProduto', {
    codigo_produto,
    ...dadosAlteracao
  });
}

// Mutex / Fila assíncrona em memória para evitar colisão de PRD em requisições simultâneas
let prdLockPromise = Promise.resolve();
let ultimoPrdReservadoMemoria = 0;
let ultimaSyncRecentesTimestamp = 0;

function withPrdLock(fn) {
  const next = prdLockPromise.then(() => fn(), () => fn());
  prdLockPromise = next.catch(() => {});
  return next;
}

/**
 * Sincronização leve (1 requisição HTTP) dos produtos incluídos recentemente na Omie
 * Evita loops 'while' e garante que qualquer PRD criado direto na Omie seja conhecido localmente
 */
async function sincronizarUltimosProdutosOmieRapido(dbInstance, forcar = false) {
  const agora = Date.now();
  if (!forcar && (agora - ultimaSyncRecentesTimestamp < 60000)) {
    return { total: 0, novosCodigos: [], emCache: true };
  }
  ultimaSyncRecentesTimestamp = agora;

  if (!process.env.OMIE_APP_KEY || !process.env.OMIE_APP_SECRET) return;

  try {
    const db = dbInstance || await getDb();
    const isMysql = db.driver === 'mysql';

    // Data de 30 dias atrás no formato DD/MM/AAAA para buscar apenas inclusões recentes
    const dataLimite = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const dd = String(dataLimite.getDate()).padStart(2, '0');
    const mm = String(dataLimite.getMonth() + 1).padStart(2, '0');
    const yyyy = dataLimite.getFullYear();
    const dataFiltro = `${dd}/${mm}/${yyyy}`;

    const res = await chamarOmie('ListarProdutos', {
      pagina: 1,
      registros_por_pagina: 100,
      apenas_importado_api: 'N',
      filtrar_apenas_omiepdv: 'N',
      filtrar_apenas_inclusao: 'S',
      filtrar_por_data_de: dataFiltro,
      inativo: 'N'
    });

    let listaRecentes = [];
    if (!res.erro && res.dados) {
      if (Array.isArray(res.dados.produto_servico_cadastro)) {
        listaRecentes.push(...res.dados.produto_servico_cadastro);
      }
      // Se houver mais de 1 página de inclusões recentes nos últimos 30 dias, busca apenas a última página
      const totalPaginas = Number(res.dados.total_de_paginas || 1);
      if (totalPaginas > 1) {
        const resUltima = await chamarOmie('ListarProdutos', {
          pagina: totalPaginas,
          registros_por_pagina: 100,
          apenas_importado_api: 'N',
          filtrar_apenas_omiepdv: 'N',
          filtrar_apenas_inclusao: 'S',
          filtrar_por_data_de: dataFiltro,
          inativo: 'N'
        });
        if (!resUltima.erro && Array.isArray(resUltima.dados?.produto_servico_cadastro)) {
          listaRecentes.push(...resUltima.dados.produto_servico_cadastro);
        }
      }
    }

    const novosCodigos = [];

    for (const prodOmie of listaRecentes) {
      if (!prodOmie || !prodOmie.codigo || !String(prodOmie.codigo).toUpperCase().startsWith('PRD')) continue;
      const cod = String(prodOmie.codigo).trim();
      const rowExistente = await db.get(`SELECT codigo, quantidade_estoque, dados_json FROM produtos_omie WHERE codigo = ?`, [cod]);
      if (!rowExistente) {
        novosCodigos.push(cod);
      }
      let dj = {};
      if (rowExistente?.dados_json) {
        try { dj = JSON.parse(rowExistente.dados_json); } catch (_) {}
      }
      const merged = {
        ...dj,
        ...prodOmie,
        codigo: cod,
        descricao: prodOmie.descricao || dj.descricao || '',
        codigo_produto: prodOmie.codigo_produto || dj.codigo_produto,
        quantidade_estoque: rowExistente ? (Number(rowExistente.quantidade_estoque) || 0) : (Number(prodOmie.quantidade_estoque) || 0)
      };
      const djStr = JSON.stringify(merged);

      if (isMysql) {
        await db.run(
          `INSERT INTO produtos_omie (codigo, descricao, ncm, ean, valor_unitario, quantidade_estoque, dados_json, atualizado_em)
           VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
           ON DUPLICATE KEY UPDATE
             descricao = VALUES(descricao),
             ncm = COALESCE(NULLIF(VALUES(ncm), ''), ncm),
             ean = COALESCE(NULLIF(VALUES(ean), ''), ean),
             valor_unitario = CASE WHEN VALUES(valor_unitario) > 0 THEN VALUES(valor_unitario) ELSE valor_unitario END,
             dados_json = VALUES(dados_json),
             atualizado_em = NOW()`,
          [cod, merged.descricao, prodOmie.ncm || '', prodOmie.ean || '', Number(prodOmie.valor_unitario) || 0, merged.quantidade_estoque, djStr]
        );
      } else {
        await db.run(
          `INSERT INTO produtos_omie (codigo, descricao, ncm, ean, valor_unitario, quantidade_estoque, dados_json, atualizado_em)
           VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT(codigo) DO UPDATE SET
             descricao = excluded.descricao,
             ncm = COALESCE(NULLIF(excluded.ncm, ''), ncm),
             ean = COALESCE(NULLIF(excluded.ean, ''), ean),
             valor_unitario = CASE WHEN excluded.valor_unitario > 0 THEN excluded.valor_unitario ELSE valor_unitario END,
             dados_json = excluded.dados_json,
             atualizado_em = CURRENT_TIMESTAMP`,
          [cod, merged.descricao, prodOmie.ncm || '', prodOmie.ean || '', Number(prodOmie.valor_unitario) || 0, merged.quantidade_estoque, djStr]
        );
      }
    }

    if (novosCodigos.length > 0) {
      console.log(`[OMIE PRODUTOS] Sincronizacao rapida incluiu ${novosCodigos.length} novos produtos recentes da Omie: ${novosCodigos.join(', ')}`);
    }

    return { total: listaRecentes.length, novosCodigos };
  } catch (errSync) {
    console.warn(`[OMIE PRODUTOS] Aviso na sincronizacao rapida de recentes: ${errSync.message}`);
    return { total: 0, novosCodigos: [] };
  }
}

/**
 * Consulta produto na Omie pelo código cadastral (ex: 'PRD11568')
 */
async function consultarProdutoPorCodigo(codigo) {
  if (!codigo) return null;
  const res = await chamarOmie('ConsultarProduto', { codigo: String(codigo).trim() });
  if (!res.erro && res.dados && res.dados.codigo_produto) {
    return res.dados;
  }
  return null;
}

/**
 * Obtém o último PRD cadastrado e calcula o próximo na sequência
 */
async function obterProximoCodigoPRD(dbInstance, opcoes = {}) {
  const db = dbInstance || await getDb();

  // Sincroniza de forma leve (1 chamada) inclusões recentes da Omie antes de ler o máximo local
  if (opcoes.sincronizarOmie !== false) {
    await sincronizarUltimosProdutosOmieRapido(db, Boolean(opcoes.forcarSyncOmie));
  }

  let maxNum = ultimoPrdReservadoMemoria || 0;

  try {
    const rows = await db.all("SELECT codigo FROM produtos_omie WHERE codigo LIKE '%PRD%'");
    if (Array.isArray(rows)) {
      for (const r of rows) {
        if (!r.codigo) continue;
        const num = parseInt(String(r.codigo).replace(/\D/g, ''), 10) || 0;
        if (num > maxNum && num < 1000000) {
          maxNum = num;
        }
      }
    }
  } catch (e) {}

  // Piso de segurança com base no cadastro real atual (PRD11566)
  if (maxNum < 11566) {
    maxNum = 11566;
  }

  // Também checa nas requisições recentes se há produtos com código PRD sequencial
  try {
    const rowsReq = await db.all("SELECT dados_json FROM requisicoes ORDER BY id DESC LIMIT 100");
    for (const r of rowsReq) {
      try {
        const dados = JSON.parse(r.dados_json || '{}');
        if (Array.isArray(dados.itens)) {
          for (const item of dados.itens) {
            if (item.codigo && String(item.codigo).toUpperCase().includes('PRD')) {
              const n = parseInt(String(item.codigo).replace(/\D/g, ''), 10) || 0;
              if (n > maxNum && n < 1000000) maxNum = n;
            }
          }
        }
      } catch (e) {}
    }
  } catch (eReq) {}

  const proximoNum = maxNum + 1;
  const proximoCodigo = `PRD${String(proximoNum).padStart(5, '0')}`;
  const ultimoCodigo = `PRD${String(maxNum).padStart(5, '0')}`;

  return {
    ultimoCodigo,
    ultimoNumero: maxNum,
    proximoCodigo,
    proximoNumero: proximoNum
  };
}

/**
 * Cadastra produto na Omie via método oficial IncluirProduto
 */
async function cadastrarProdutoOmie(dados) {
  const cod = String(dados.codigo || '').trim();
  const desc = String(dados.descricao || cod).trim().slice(0, 120);
  const un = String(dados.unidade || 'UN').trim().toUpperCase().slice(0, 6) || 'UN';
  const ncm = String(dados.ncm || '0000.00.00').trim() || '0000.00.00';
  const valUnit = Number(dados.valor_unitario) || 0;
  const tipoItem = dados.tipoItem || dados.tipo_item || (dados.isUsoConsumo ? '07' : '00');

  console.log(`[OMIE PRODUTOS] Cadastrando novo produto na Omie via IncluirProduto: "${cod}" - ${desc} (tipoItem: ${tipoItem})...`);

  const param = {
    codigo_produto_integracao: cod,
    codigo: cod,
    descricao: desc,
    unidade: un,
    ncm: ncm,
    tipoItem: tipoItem,
    valor_unitario: valUnit
  };

  if (Array.isArray(dados.caracteristicas) && dados.caracteristicas.length > 0) {
    param.caracteristicas = dados.caracteristicas;
  }

  const res = await chamarOmie('IncluirProduto', param);

  if (!res.erro && res.dados && res.dados.codigo_produto) {
    console.log(`[OMIE PRODUTOS] Produto "${cod}" cadastrado com sucesso na Omie! ID: ${res.dados.codigo_produto}`);
    return { erro: false, codigo_produto: res.dados.codigo_produto, dados: res.dados };
  }

  // Se a Omie informar que o código já existe, verifica se é o mesmo produto ou colisão com cadastro manual na Omie
  if (res.mensagem && (res.mensagem.includes('já cadastrado') || res.mensagem.includes('Já existe') || res.mensagem.includes('105') || res.mensagem.includes('103'))) {
    console.log(`[OMIE PRODUTOS] Codigo "${cod}" ja existe na Omie. Verificando identidade do cadastro...`);
    const prodExistente = await consultarProdutoPorCodigo(cod);
    if (prodExistente && prodExistente.codigo_produto) {
      const descNovaLimpa = desc.toUpperCase().trim();
      const descOmieLimpa = String(prodExistente.descricao || '').toUpperCase().trim();
      const mesmaPeca = !descNovaLimpa || !descOmieLimpa || descNovaLimpa === descOmieLimpa;
      if (mesmaPeca) {
        return { erro: false, codigo_produto: prodExistente.codigo_produto, dados: prodExistente };
      }
      return {
        erro: true,
        colisaoCodigo: true,
        prodExistente,
        mensagem: `O codigo ${cod} ja esta ocupado na Omie pelo produto "${prodExistente.descricao}".`
      };
    }
  }

  console.error(`[OMIE PRODUTOS] Falha ao cadastrar produto "${cod}" na Omie:`, res.mensagem || res);
  return res;
}

/**
 * Salva ou atualiza no MariaDB local um produto já existente na Omie (usado quando detecta cadastro manual feito na Omie)
 */
async function salvarProdutoOmieNoBancoLocal(db, prodOmie) {
  if (!prodOmie || !prodOmie.codigo) return;
  try {
    const cod = String(prodOmie.codigo).trim();
    const rowExistente = await db.get(`SELECT quantidade_estoque, dados_json FROM produtos_omie WHERE codigo = ?`, [cod]);
    let dj = {};
    if (rowExistente?.dados_json) {
      try { dj = JSON.parse(rowExistente.dados_json); } catch (_) {}
    }
    const estoquePreservado = rowExistente ? (Number(rowExistente.quantidade_estoque) || 0) : (Number(prodOmie.quantidade_estoque) || 0);
    const merged = {
      ...dj,
      ...prodOmie,
      codigo: cod,
      descricao: prodOmie.descricao || dj.descricao || '',
      codigo_produto: prodOmie.codigo_produto || dj.codigo_produto,
      quantidade_estoque: estoquePreservado
    };
    const djStr = JSON.stringify(merged);
    if (db.driver === 'mysql') {
      await db.run(
        `INSERT INTO produtos_omie (codigo, descricao, ncm, ean, valor_unitario, quantidade_estoque, dados_json, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE
           descricao = VALUES(descricao),
           dados_json = VALUES(dados_json),
           atualizado_em = NOW()`,
        [cod, merged.descricao, prodOmie.ncm || '', prodOmie.ean || '', Number(prodOmie.valor_unitario) || 0, estoquePreservado, djStr]
      );
    } else {
      await db.run(
        `INSERT INTO produtos_omie (codigo, descricao, ncm, ean, valor_unitario, quantidade_estoque, dados_json, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(codigo) DO UPDATE SET
           descricao = excluded.descricao,
           dados_json = excluded.dados_json,
           atualizado_em = CURRENT_TIMESTAMP`,
        [cod, merged.descricao, prodOmie.ncm || '', prodOmie.ean || '', Number(prodOmie.valor_unitario) || 0, estoquePreservado, djStr]
      );
    }
  } catch (e) {
    console.warn(`[OMIE PRODUTOS] Aviso ao registrar produto da Omie no banco local:`, e.message);
  }
}

/**
 * Garante que um produto exista no catálogo da Omie e no banco MariaDB local,
 * gerando código sequencial PRD caso seja um item novo (protegido por trava de concorrência e anti-colisão),
 * e retornando seu codigo_produto numérico (nCodProd) e seu código string (cProduto).
 */
async function garantirProdutoOmie(item) {
  return withPrdLock(async () => {
    const codRaw = item.codigo_item || item.codigo;
    let codStr = String(codRaw || '').trim();

    const db = await getDb();
    const descItemLimpa = String(item.descricao || '').trim().toUpperCase();

    // 1. Se ja possuir nCodProd ou codigo_produto numerico valido e um codigo PRD valido, reutiliza imediatamente
    const idNumericoExistente = Number(item.codigo_produto || item.nCodProd || (/^\d+$/.test(codStr) ? codStr : 0));
    const codPrdExplicito = (item.codigo && String(item.codigo).trim().toUpperCase().startsWith('PRD'))
      ? String(item.codigo).trim().toUpperCase()
      : (codStr.toUpperCase().startsWith('PRD') ? codStr.toUpperCase() : null);

    if (idNumericoExistente > 0 && codPrdExplicito) {
      return {
        erro: false,
        nCodProd: idNumericoExistente,
        cProduto: codPrdExplicito
      };
    }

    // Se codStr for puramente numerico (ID Omie), tenta recuperar o PRD correspondente no banco local
    if (codStr && /^\d+$/.test(codStr) && Number(codStr) > 0) {
      try {
        const rowsLocal = await db.all(`SELECT codigo, dados_json FROM produtos_omie WHERE dados_json LIKE ? LIMIT 5`, [`%${codStr}%`]);
        for (const r of (rowsLocal || [])) {
          let dj = {};
          try { dj = JSON.parse(r.dados_json || '{}'); } catch (_) {}
          if (String(dj.codigo_produto || dj.nCodProd || '') === codStr && r.codigo) {
            return {
              erro: false,
              nCodProd: Number(codStr),
              cProduto: r.codigo
            };
          }
        }
      } catch (_) {}
      return {
        erro: false,
        nCodProd: Number(codStr),
        cProduto: codStr
      };
    }

    // 2. Verifica se e codigo temporario (NOVO-..., NEW-..., ITEM-...) ou vazio
    const ehTemporario = !codStr || codStr.startsWith('NOVO-') || codStr.startsWith('NEW-') || codStr.startsWith('ITEM-') || !codStr.startsWith('PRD');

    // 2.1. ANTES de consultar a API da Omie, verifica se o codigo PRD fixo ja existe no MariaDB local com codigo_produto valido
    if (!ehTemporario) {
      try {
        const rowLocal = await db.get(`SELECT * FROM produtos_omie WHERE codigo = ?`, [codStr]);
        if (rowLocal) {
          let dj = {};
          try { dj = JSON.parse(rowLocal.dados_json || '{}'); } catch (_) {}
          const idProd = dj.codigo_produto || dj.nCodProd;
          if (idProd && Number(idProd) > 0) {
            return {
              erro: false,
              nCodProd: Number(idProd),
              cProduto: codStr
            };
          }
        }
      } catch (_) {}
    }

    // 2.2. Se for temporario (ou ainda sem ID local), verifica no banco local pela descricao exata antes de ir na rede
    if (descItemLimpa) {
      try {
        const rowMesmaDesc = await db.get(
          `SELECT codigo, dados_json FROM produtos_omie WHERE UPPER(TRIM(descricao)) = ? AND codigo LIKE 'PRD%' LIMIT 1`,
          [descItemLimpa]
        );
        if (rowMesmaDesc && rowMesmaDesc.codigo) {
          let djExist = {};
          try { djExist = JSON.parse(rowMesmaDesc.dados_json || '{}'); } catch (_) {}
          const idExist = djExist.codigo_produto || djExist.nCodProd;
          if (idExist && Number(idExist) > 0) {
            console.log(`[OMIE PRODUTOS] Produto "${descItemLimpa}" ja existe no banco local com o codigo ${rowMesmaDesc.codigo} (ID Omie: ${idExist}). Reutilizando sem chamada de rede.`);
            return {
              erro: false,
              nCodProd: Number(idExist),
              cProduto: rowMesmaDesc.codigo
            };
          }
        }
      } catch (_) {}
    }

    const prdAnteriorMemoria = ultimoPrdReservadoMemoria;

    if (ehTemporario) {
      // Sincroniza inclusoes recentes da Omie (protegido por TTL de 60s e cache em memoria)
      await sincronizarUltimosProdutosOmieRapido(db);

      // Revalida no banco local apos sincronizacao rapida
      if (descItemLimpa) {
        try {
          const rowMesmaDesc = await db.get(
            `SELECT codigo, dados_json FROM produtos_omie WHERE UPPER(TRIM(descricao)) = ? AND codigo LIKE 'PRD%' LIMIT 1`,
            [descItemLimpa]
          );
          if (rowMesmaDesc && rowMesmaDesc.codigo) {
            let djExist = {};
            try { djExist = JSON.parse(rowMesmaDesc.dados_json || '{}'); } catch (_) {}
            const idExist = djExist.codigo_produto || djExist.nCodProd;
            if (idExist && Number(idExist) > 0) {
              console.log(`[OMIE PRODUTOS] Produto "${descItemLimpa}" localizado apos sync rapido com codigo ${rowMesmaDesc.codigo} (ID Omie: ${idExist}). Reutilizando cadastro oficial.`);
              return {
                erro: false,
                nCodProd: Number(idExist),
                cProduto: rowMesmaDesc.codigo
              };
            }
          }
        } catch (_) {}
      }

      const { proximoCodigo, proximoNumero } = await obterProximoCodigoPRD(db, { sincronizarOmie: false });
      ultimoPrdReservadoMemoria = Math.max(ultimoPrdReservadoMemoria, proximoNumero);
      console.log(`[OMIE PRODUTOS] Convertendo codigo temporario "${codStr}" para o codigo PRD oficial: "${proximoCodigo}"`);
      codStr = proximoCodigo;
    }

    // 3. Procura no banco MariaDB local se esse codigo especifico ja possui ID Omie
    let rowLocal = null;
    try {
      rowLocal = await db.get(`SELECT * FROM produtos_omie WHERE codigo = ?`, [codStr]);
    } catch (_) {}

    if (rowLocal) {
      let dj = {};
      try { dj = JSON.parse(rowLocal.dados_json || '{}'); } catch (_) {}
      const idProd = dj.codigo_produto || dj.nCodProd;
      const descLocalLimpa = String(rowLocal.descricao || dj.descricao || '').trim().toUpperCase();
      const conflitoDescricaoLocal = ehTemporario && descItemLimpa && descLocalLimpa && descItemLimpa !== descLocalLimpa;

      if (idProd && Number(idProd) > 0 && !conflitoDescricaoLocal) {
        return {
          erro: false,
          nCodProd: Number(idProd),
          cProduto: codStr
        };
      }
    }

    // 4. Consulta na Omie se o codigo ja existe la (com deteccao fail-fast de REDUNDANT / bloqueio de API)
    let codigoProdutoOmie = null;
    const resConsulta = await chamarOmie('ConsultarProduto', { codigo: String(codStr).trim() });

    if (resConsulta.erro) {
      const msgErroConsulta = String(resConsulta.mensagem || resConsulta.mensagemOriginal || '');
      const ehNaoEncontrado =
        resConsulta.faultcode === 'SOAP-ENV:Client-105' ||
        /n[aã]o cadastrado|n[aã]o encontrado|inexistente/i.test(msgErroConsulta);

      // Se falhou por REDUNDANT, bloqueio de consumo (MISUSE_API_PROCESS) ou erro de rede/credencial, aborta imediatamente!
      if (!ehNaoEncontrado && (resConsulta.redundant || resConsulta.bloqueioApi)) {
        ultimoPrdReservadoMemoria = prdAnteriorMemoria;
        return {
          erro: true,
          nCodProd: null,
          cProduto: null,
          faultcode: resConsulta.faultcode,
          mensagem: resConsulta.mensagem,
          redundant: Boolean(resConsulta.redundant),
          bloqueioApi: Boolean(resConsulta.bloqueioApi),
          segundosEspera: resConsulta.segundosEspera || 60
        };
      }
    }

    let prodOmie = (!resConsulta.erro && resConsulta.dados && resConsulta.dados.codigo_produto)
      ? resConsulta.dados
      : null;

    if (prodOmie && prodOmie.codigo_produto) {
      const descOmieLimpa = String(prodOmie.descricao || '').trim().toUpperCase();
      const MesmaPecaOmie = !descItemLimpa || !descOmieLimpa || descItemLimpa === descOmieLimpa;

      if (!ehTemporario || MesmaPecaOmie) {
        codigoProdutoOmie = prodOmie.codigo_produto;
      } else {
        // COLISAO DETECTADA: Outro produto ja usa este PRD na Omie
        console.warn(`[OMIE PRODUTOS] Colisao detectada no codigo ${codStr}: na Omie ja pertence a "${prodOmie.descricao}". Sincronizando e avancando para o proximo PRD livre...`);
        await salvarProdutoOmieNoBancoLocal(db, prodOmie);
        const numOcupado = parseInt(String(codStr).replace(/\D/g, ''), 10) || 0;
        ultimoPrdReservadoMemoria = Math.max(ultimoPrdReservadoMemoria, numOcupado);

        const novoCalc = await obterProximoCodigoPRD(db, { sincronizarOmie: true, forcarSyncOmie: false });
        ultimoPrdReservadoMemoria = Math.max(ultimoPrdReservadoMemoria, novoCalc.proximoNumero);
        codStr = novoCalc.proximoCodigo;
        prodOmie = null;
      }
    }

    let ultimoErroCadastro = null;

    if (!codigoProdutoOmie) {
      // 5. Cadastra o novo produto na Omie via IncluirProduto
      const isUsoConsumo = Boolean(item.isUsoConsumo || item.tipo === 'uso_consumo');
      let cadRes = await cadastrarProdutoOmie({
        codigo: codStr,
        descricao: item.descricao || codStr,
        unidade: item.unidade || 'UN',
        ncm: item.ncm || '0000.00.00',
        valor_unitario: item.valor_unitario || 0,
        tipo_item: isUsoConsumo ? '07' : '00',
        isUsoConsumo
      });

      // Fallback defensivo se houve colisao na resposta do IncluirProduto
      if (cadRes.colisaoCodigo && cadRes.prodExistente) {
        await salvarProdutoOmieNoBancoLocal(db, cadRes.prodExistente);
        const numColisao = parseInt(String(codStr).replace(/\D/g, ''), 10) || 0;
        const proximoLivreNum = Math.max(ultimoPrdReservadoMemoria, numColisao) + 1;
        ultimoPrdReservadoMemoria = proximoLivreNum;
        codStr = `PRD${String(proximoLivreNum).padStart(5, '0')}`;

        cadRes = await cadastrarProdutoOmie({
          codigo: codStr,
          descricao: item.descricao || codStr,
          unidade: item.unidade || 'UN',
          ncm: item.ncm || '0000.00.00',
          valor_unitario: item.valor_unitario || 0,
          tipo_item: isUsoConsumo ? '07' : '00',
          isUsoConsumo
        });
      }

      if (!cadRes.erro && cadRes.codigo_produto) {
        codigoProdutoOmie = cadRes.codigo_produto;
      } else {
        ultimoErroCadastro = cadRes;
      }
    }

    // 6. Salva no banco MariaDB local imediatamente se obteve sucesso na Omie
    if (codigoProdutoOmie) {
      try {
        const isUsoConsumo = Boolean(item.isUsoConsumo || item.tipo === 'uso_consumo');
        const rowAtual = await db.get(`SELECT quantidade_estoque, dados_json FROM produtos_omie WHERE codigo = ?`, [codStr]);
        const estoqueAtual = rowAtual ? (Number(rowAtual.quantidade_estoque) || 0) : 0;
        let djAnterior = {};
        if (rowAtual?.dados_json) {
          try { djAnterior = JSON.parse(rowAtual.dados_json); } catch (_) {}
        }

        const dadosJsonObj = {
          ...djAnterior,
          codigo: codStr,
          descricao: item.descricao || djAnterior.descricao || '',
          codigo_produto: codigoProdutoOmie,
          unidade: item.unidade || djAnterior.unidade || 'UN',
          ncm: item.ncm || djAnterior.ncm || '0000.00.00',
          valor_unitario: Number(item.valor_unitario) || Number(djAnterior.valor_unitario) || 0,
          quantidade_estoque: estoqueAtual,
          tipo_item: isUsoConsumo ? '07' : '00'
        };
        const djStr = JSON.stringify(dadosJsonObj);
        const isMysql = db.driver === 'mysql';

        if (isMysql) {
          await db.run(
            `INSERT INTO produtos_omie (codigo, descricao, ncm, ean, valor_unitario, quantidade_estoque, dados_json)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE 
               descricao = VALUES(descricao),
               ncm = VALUES(ncm),
               valor_unitario = COALESCE(NULLIF(VALUES(valor_unitario), 0), valor_unitario),
               dados_json = VALUES(dados_json),
               atualizado_em = NOW()`,
            [codStr, item.descricao || codStr, item.ncm || '0000.00.00', item.ean || '', Number(item.valor_unitario) || 0, estoqueAtual, djStr]
          );
        } else {
          await db.run(
            `INSERT INTO produtos_omie (codigo, descricao, ncm, ean, valor_unitario, quantidade_estoque, dados_json)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(codigo) DO UPDATE SET 
               descricao = excluded.descricao,
               ncm = excluded.ncm,
               valor_unitario = COALESCE(NULLIF(excluded.valor_unitario, 0), valor_unitario),
               dados_json = excluded.dados_json,
               atualizado_em = CURRENT_TIMESTAMP`,
            [codStr, item.descricao || codStr, item.ncm || '0000.00.00', item.ean || '', Number(item.valor_unitario) || 0, estoqueAtual, djStr]
          );
        }
        console.log(`[OMIE PRODUTOS] Produto "${codStr}" sincronizado no MariaDB local (ID Omie: ${codigoProdutoOmie}).`);
      } catch (eSave) {
        console.warn(`[OMIE PRODUTOS] Erro ao salvar produto ${codStr} no MariaDB: ${eSave.message}`);
      }

      return {
        erro: false,
        nCodProd: Number(codigoProdutoOmie),
        cProduto: codStr
      };
    }

    // FAIL-FAST: Se nao obteve codigoProdutoOmie, reverte reserva em memoria e retorna erro explicito
    // NUNCA retorna cProduto nao cadastrado na Omie para evitar SOAP-ENV:Client-105 no IncluirPedCompra
    ultimoPrdReservadoMemoria = prdAnteriorMemoria;
    return {
      erro: true,
      nCodProd: null,
      cProduto: null,
      faultcode: ultimoErroCadastro?.faultcode || resConsulta?.faultcode || 'PRODUTO_NAO_SINCRONIZADO',
      mensagem: ultimoErroCadastro?.mensagem || resConsulta?.mensagem || `Nao foi possivel cadastrar ou validar o produto "${item.descricao || codStr}" na Omie.`,
      redundant: Boolean(ultimoErroCadastro?.redundant || resConsulta?.redundant),
      bloqueioApi: Boolean(ultimoErroCadastro?.bloqueioApi || resConsulta?.bloqueioApi),
      segundosEspera: ultimoErroCadastro?.segundosEspera || resConsulta?.segundosEspera || 0
    };
  });
}

/**
 * Consulta na Omie o cadastro completo de um produto (características, setor, endereço, etc.)
 * e sincroniza no MariaDB local
 */
async function sincronizarCadastroProdutoIndividual(codigo) {
  if (!codigo) return null;
  const prodOmie = await consultarProdutoPorCodigo(codigo);
  if (!prodOmie) return null;

  const db = await getDb();
  const row = await db.get(`SELECT dados_json FROM produtos_omie WHERE codigo = ?`, [codigo]);
  let prodLocal = {};
  if (row && row.dados_json) {
    try { prodLocal = JSON.parse(row.dados_json); } catch (e) {}
  }

  // Merge das características
  const caracteristicas = Array.isArray(prodOmie.caracteristicas) ? prodOmie.caracteristicas : (prodLocal.caracteristicas || []);
  const caracSetor = caracteristicas.find(c => (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase() === 'SETOR');
  const setor = caracSetor ? (caracSetor.cConteudo || caracSetor.conteudo || '') : (prodLocal.setor || '');
  
  const caracEnd = caracteristicas.find(c => {
    const n = (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase();
    return n === 'ENDEREÇO' || n === 'ENDERECO';
  });
  const endereco = caracEnd ? (caracEnd.cConteudo || caracEnd.conteudo || '') : (prodLocal.endereco || '');

  const prodAtualizado = {
    ...prodLocal,
    ...prodOmie,
    caracteristicas,
    setor,
    endereco
  };

  const dadosJson = JSON.stringify(prodAtualizado);
  const qtdEstoque = Number(prodAtualizado.quantidade_estoque) || 0;
  if (db.driver === 'mysql') {
    await db.run(
      `INSERT INTO produtos_omie (codigo, descricao, ncm, ean, valor_unitario, quantidade_estoque, dados_json, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE
        descricao = VALUES(descricao),
        ncm = VALUES(ncm),
        ean = VALUES(ean),
        valor_unitario = VALUES(valor_unitario),
        dados_json = VALUES(dados_json),
        atualizado_em = NOW()`,
      [codigo, prodAtualizado.descricao || '', prodAtualizado.ncm || '', prodAtualizado.ean || '', prodAtualizado.valor_unitario || 0, qtdEstoque, dadosJson]
    );
  } else {
    await db.run(
      `INSERT INTO produtos_omie (codigo, descricao, ncm, ean, valor_unitario, quantidade_estoque, dados_json, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(codigo) DO UPDATE SET
        descricao = excluded.descricao,
        ncm = excluded.ncm,
        ean = excluded.ean,
        valor_unitario = excluded.valor_unitario,
        dados_json = excluded.dados_json,
        atualizado_em = CURRENT_TIMESTAMP`,
      [codigo, prodAtualizado.descricao || '', prodAtualizado.ncm || '', prodAtualizado.ean || '', prodAtualizado.valor_unitario || 0, qtdEstoque, dadosJson]
    );
  }

  console.log(`[OMIE PRODUTOS] 🔄 Cadastro de "${codigo}" sincronizado com a Omie. Setor: "${setor}" | Endereço: "${endereco}"`);
  return prodAtualizado;
}

let cacheCaracteristicasOmie = null;
let cacheCaracteristicasTimestamp = 0;

/**
 * Obtém o mapa de características globais cadastradas na Omie (Nome -> nCodCaract)
 */
async function obterTabelaCaracteristicasOmie(forcarAtualizacao = false) {
  const agora = Date.now();
  if (!forcarAtualizacao && cacheCaracteristicasOmie && (agora - cacheCaracteristicasTimestamp < 60000)) {
    return cacheCaracteristicasOmie;
  }

  const res = await chamarOmie('ListarCaracteristicas', { nPagina: 1, nRegPorPagina: 100 }, OMIE_CARACTERISTICAS_URL);
  const mapa = new Map();

  if (!res.erro && res.dados && Array.isArray(res.dados.listaCaracteristicas)) {
    for (const c of res.dados.listaCaracteristicas) {
      if (c.cNomeCaract && c.nCodCaract) {
        mapa.set(c.cNomeCaract.trim().toUpperCase(), c.nCodCaract);
      }
    }
  }

  cacheCaracteristicasOmie = mapa;
  cacheCaracteristicasTimestamp = agora;
  return mapa;
}

/**
 * Garante que a característica global existe no ERP Omie, cadastrando-a se necessário
 */
async function garantirCaracteristicaOmie(nomeCaract) {
  const nomeLimpo = String(nomeCaract || '').trim().toUpperCase();
  if (!nomeLimpo) return null;

  let mapa = await obterTabelaCaracteristicasOmie();
  if (mapa.has(nomeLimpo)) {
    return mapa.get(nomeLimpo);
  }

  console.log(`[OMIE CARACT] ➕ Cadastrando nova característica global na Omie: "${nomeLimpo}"...`);
  const resInc = await chamarOmie('IncluirCaracteristica', {
    cNomeCaract: nomeLimpo,
    cValorDef: "N"
  }, OMIE_CARACTERISTICAS_URL);

  if (resInc.erro) {
    console.warn(`[OMIE CARACT] Aviso ao incluir característica "${nomeLimpo}":`, resInc.mensagem);
  }

  mapa = await obterTabelaCaracteristicasOmie(true);
  return mapa.get(nomeLimpo) || null;
}

/**
 * Sincroniza a lista de características diretamente no produto da Omie via /api/v1/geral/prodcaract/
 * utilizando IncluirCaractProduto e AlterarCaractProduto
 */
async function sincronizarCaracteristicasProdutoOmie(codigo_produto, caracteristicas = []) {
  if (!codigo_produto) {
    console.warn('[OMIE CARACT] ⚠️ codigo_produto não informado para sincronização de características.');
    return { erro: true, mensagem: 'codigo_produto ausente' };
  }

  const nCodProd = Number(codigo_produto);
  if (!nCodProd) {
    console.warn('[OMIE CARACT] ⚠️ codigo_produto inválido:', codigo_produto);
    return { erro: true, mensagem: 'codigo_produto inválido' };
  }

  const resultados = [];

  for (const item of caracteristicas) {
    const nome = String(item.cNomeCaract || item.nome || item.cNomeCaracteristica || '').trim().toUpperCase();
    const conteudo = String(item.cConteudo !== undefined ? item.cConteudo : (item.conteudo !== undefined ? item.conteudo : '')).trim();

    if (!nome) continue;

    // 1. Garante que a característica existe na tabela global
    const nCodCaract = item.nCodCaract || await garantirCaracteristicaOmie(nome);
    if (!nCodCaract) {
      console.error(`[OMIE CARACT] ❌ Não foi possível obter nCodCaract para "${nome}". Pulando...`);
      resultados.push({ nome, sucesso: false, erro: 'nCodCaract não encontrado' });
      continue;
    }

    // 2. Se o conteúdo estiver vazio e for exclusão/limpeza
    if (!conteudo) {
      const resExc = await chamarOmie('ExcluirCaractProduto', {
        nCodProd,
        nCodCaract
      }, OMIE_PROD_CARACT_URL);
      console.log(`[OMIE CARACT] 🗑️ Característica "${nome}" removida do produto ${nCodProd}:`, resExc.erro ? resExc.mensagem : 'Sucesso');
      resultados.push({ nome, sucesso: !resExc.erro });
      continue;
    }

    // 3. Tenta primeiro AlterarCaractProduto
    const payloadCaract = {
      nCodProd,
      nCodCaract,
      cConteudo: conteudo,
      cExibirItemNF: item.cExibirItemNF || "N",
      cExibirItemPedido: item.cExibirItemPedido || "N"
    };

    let resAltera = await chamarOmie('AlterarCaractProduto', payloadCaract, OMIE_PROD_CARACT_URL);
    if (!resAltera.erro) {
      console.log(`[OMIE CARACT] ✅ Característica "${nome}"="${conteudo}" alterada com sucesso no produto ${nCodProd}`);
      resultados.push({ nome, sucesso: true, acao: 'alterada' });
      continue;
    }

    // 4. Se não existia ainda no produto, chama IncluirCaractProduto
    console.log(`[OMIE CARACT] ℹ️ Característica "${nome}" não vinculada no produto ${nCodProd}. Tentando IncluirCaractProduto...`);
    let resInclui = await chamarOmie('IncluirCaractProduto', payloadCaract, OMIE_PROD_CARACT_URL);
    if (!resInclui.erro) {
      console.log(`[OMIE CARACT] ✅ Característica "${nome}"="${conteudo}" incluída com sucesso no produto ${nCodProd}`);
      resultados.push({ nome, sucesso: true, acao: 'incluida' });
    } else {
      console.error(`[OMIE CARACT] ❌ Falha ao vincular característica "${nome}" no produto ${nCodProd}: ${resInclui.mensagem}`);
      resultados.push({ nome, sucesso: false, erro: resInclui.mensagem });
    }
  }

  return { erro: false, resultados };
}

export default {
  sincronizarProdutosPrd,
  sincronizarUltimosProdutosOmieRapido,
  sincronizarCadastroProdutoIndividual,
  alterarProdutoNaOmie,
  consultarProdutoPorCodigo,
  cadastrarProdutoOmie,
  garantirProdutoOmie,
  obterProximoCodigoPRD,
  withPrdLock,
  garantirCaracteristicaOmie,
  obterTabelaCaracteristicasOmie,
  sincronizarCaracteristicasProdutoOmie
};
