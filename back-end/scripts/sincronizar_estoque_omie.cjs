/**
 * Script Oficial de Sincronizacao de Estoque Omie -> MariaDB
 * 
 * Regras:
 * 1. Consulta os locais operacionais da empresa:
 *    - 01 - Almoxarifado (687827873)
 *    - Local de Estoque Padrao (685531866)
 *    - 30 - Seguranca do Trabalho (11977982060)
 *    - 02 - Armazem de Materia Prima (688337027)
 *    - 23 - Posto de Combustivel (1649011537)
 *    - 05 - Armazem de Insumos p/ Construcao Civil (741105884)
 *    - 29 - Oficina Eletronica (11957714311)
 *    - 26 - QEL5310 Viatura Eletricistas (11883187969)
 *    - 27 - QDO9558 Viatura Eletricistas (11883188012)
 *    - 28 - JVH-9B56 (11896632731)
 *    - 06 - Armazem Fabrica de Racao (741105962)
 *    - (Opcional com flag --todos-locais: inclui todas as 16 Granjas)
 * 2. Consolida as posicoes em dados_json.posicoes_estoque_omie detalhando cada local.
 * 3. Regra Anti-Negativos: Se um local estiver negativo, NAO PUXAR / NAO SUBTRAIR.
 * 4. Grava em produtos_omie: quantidade_estoque = soma dos saldos positivos reais.
 */

const path = require('path');

let dotenv;
try {
  dotenv = require('dotenv');
} catch {
  dotenv = require(path.resolve(__dirname, '../node_modules/dotenv'));
}
if (dotenv && typeof dotenv.config === 'function') {
  dotenv.config({ path: path.resolve(__dirname, '../.env') });
}

let mysql;
try {
  mysql = require('mysql2/promise');
} catch {
  mysql = require(path.resolve(__dirname, '../node_modules/mysql2/promise'));
}

const OMIE_APP_KEY = process.env.OMIE_APP_KEY;
const OMIE_APP_SECRET = process.env.OMIE_APP_SECRET;
const OMIE_ESTOQUE_URL = 'https://app.omie.com.br/api/v1/estoque/consulta/';
const RATE_LIMIT_MS = 350;

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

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

const LOCAIS_GRANJAS = [
  { id: 741106391, nome: '07 - Granja Agua Branca' },
  { id: 741106467, nome: '08 - Granja Areal' },
  { id: 747333030, nome: '09 - Granja Campina' },
  { id: 747333201, nome: '10 - Granja Castanheira' },
  { id: 747333248, nome: '11 - Granja Genipauba' },
  { id: 747333282, nome: '12 - Granja Guarima' },
  { id: 747333310, nome: '13 - Granja Ita' },
  { id: 747333361, nome: '14 - Granja Mosqueiro' },
  { id: 747334019, nome: '15 - Granja Palmeira' },
  { id: 747334067, nome: '16 - Granja Sao Caetano' },
  { id: 747334144, nome: '17 - Granja Kimura' },
  { id: 747334219, nome: '18 - Granja Kawamura' },
  { id: 747335206, nome: '19 - Granja Takachi' },
  { id: 747335225, nome: '20 - Granja Teruo' },
  { id: 752381535, nome: '21 - Incubatorio de Aves' },
  { id: 1120162762, nome: '22 - Granja Limoeiro' },
  { id: 12153394922, nome: '31 - Granja Avicema' }
];

function formatarDataHojeOmie() {
  const hoje = new Date();
  const dia = String(hoje.getDate()).padStart(2, '0');
  const mes = String(hoje.getMonth() + 1).padStart(2, '0');
  const ano = hoje.getFullYear();
  return `${dia}/${mes}/${ano}`;
}

function extrairSaldoItem(item) {
  if (item === null || item === undefined) return 0;
  if (typeof item === 'number') return isNaN(item) ? 0 : item;

  if (item.nSaldo !== undefined && item.nSaldo !== null) {
    const val = parseFloat(item.nSaldo);
    if (!isNaN(val)) return val;
  }
  if (item.fisico !== undefined && item.fisico !== null) {
    const fis = parseFloat(item.fisico) || 0;
    const res = parseFloat(item.reservado) || 0;
    return fis - res;
  }
  if (item.nDisponivel !== undefined && item.nDisponivel !== null) {
    const val = parseFloat(item.nDisponivel);
    if (!isNaN(val)) return val;
  }
  return 0;
}

async function chamarOmie(method, params) {
  const payload = {
    call: method,
    app_key: OMIE_APP_KEY,
    app_secret: OMIE_APP_SECRET,
    param: [params]
  };

  await sleep(RATE_LIMIT_MS);
  const response = await fetch(OMIE_ESTOQUE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  const data = await response.json();
  if (data.faultstring) {
    return { erro: true, faultcode: data.faultcode, mensagem: data.faultstring };
  }
  return { erro: false, dados: data };
}

async function main() {
  const args = process.argv.slice(2);
  const isDryRun = args.includes('--dry-run');
  const zerarNegativos = args.includes('--zerar-negativos');
  const incluirGranjas = args.includes('--todos-locais');

  const listaLocais = incluirGranjas 
    ? [...LOCAIS_OPERACIONAIS, ...LOCAIS_GRANJAS] 
    : LOCAIS_OPERACIONAIS;

  console.log('===============================================================');
  console.log('   SINCRONIZACAO OFICIAL DE ESTOQUE OMIE -> MARIADB');
  console.log('===============================================================');
  console.log(`Modo: ${isDryRun ? 'SIMULACAO (--dry-run, nenhum dado sera alterado)' : 'GRAVACAO REAL NO BANCO DE DADOS'}`);
  console.log(`Total de Locais de Estoque a consultar: ${listaLocais.length} locais`);
  console.log('Locais operacionais incluidos:');
  listaLocais.forEach(l => console.log(`  - [ID ${l.id}] ${l.nome}`));
  console.log('Regra Anti-Negativos: O QUE TIVER NEGATIVO NAO PUXAR');
  console.log('---------------------------------------------------------------\n');

  if (!OMIE_APP_KEY || !OMIE_APP_SECRET) {
    console.error('ERRO: OMIE_APP_KEY ou OMIE_APP_SECRET nao configurados no .env');
    process.exit(1);
  }

  // 1. Conexao com o Banco de Dados
  console.log('Conectando ao MariaDB...');
  const pool = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'almox_user',
    password: process.env.DB_PASSWORD || 'almox_password_123',
    database: process.env.DB_NAME || 'almoxarifado_db',
    waitForConnections: true,
    connectionLimit: 10
  });

  // 2. Carrega produtos locais para memoria
  console.log('Carregando produtos cadastrados no MariaDB local...');
  const [rows] = await pool.query('SELECT codigo, descricao, quantidade_estoque, dados_json FROM produtos_omie');
  console.log(`Total de produtos no banco local: ${rows.length}\n`);

  const mapaPorCodigo = new Map();
  const mapaPorIdOmie = new Map();

  for (const p of rows) {
    let dj = {};
    try { dj = typeof p.dados_json === 'string' ? JSON.parse(p.dados_json) : (p.dados_json || {}); } catch (e) { }

    if (p.codigo) mapaPorCodigo.set(String(p.codigo).trim().toUpperCase(), p);
    if (dj.codigo) mapaPorCodigo.set(String(dj.codigo).trim().toUpperCase(), p);
    if (dj.codigo_produto) mapaPorIdOmie.set(Number(dj.codigo_produto), p);
    if (dj.nCodProd) mapaPorIdOmie.set(Number(dj.nCodProd), p);
  }

  const dataHoje = formatarDataHojeOmie();
  const mapaConsolidado = new Map(); // codigo -> { prodLocal, posicoesPorLocal: Map }

  // 3. Varredura por cada local de estoque relevante
  for (const loc of listaLocais) {
    process.stdout.write(`Consultando [${loc.nome}] (ID: ${loc.id})... `);

    // Consulta primeira página para saber quantas páginas tem com movimentação (cExibeTodos: 'N')
    const resP1 = await chamarOmie('ListarPosEstoque', {
      nPagina: 1,
      nRegPorPagina: 50,
      dDataPosicao: dataHoje,
      cExibeTodos: 'N',
      codigo_local_estoque: loc.id
    });

    if (resP1.erro) {
      console.log(`Aviso: ${resP1.mensagem || 'Falha de comunicacao'}`);
      continue;
    }

    const totPaginas = resP1.dados.nTotPaginas || 1;
    const totRegistros = resP1.dados.nTotRegistros || 0;

    if (totRegistros === 0) {
      console.log('0 registros (vazio).');
      continue;
    }

    console.log(`${totRegistros} registros em ${totPaginas} paginas.`);

    let pagina = 1;
    do {
      const res = (pagina === 1) ? resP1 : await chamarOmie('ListarPosEstoque', {
        nPagina: pagina,
        nRegPorPagina: 50,
        dDataPosicao: dataHoje,
        cExibeTodos: 'N',
        codigo_local_estoque: loc.id
      });

      if (!res.erro && res.dados && res.dados.produtos) {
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
      }

      if (pagina % 25 === 0 && pagina < totPaginas) {
        console.log(`   -> [${loc.nome}] Pagina ${pagina}/${totPaginas}...`);
      }

      pagina++;
    } while (pagina <= totPaginas);
  }

  // 4. Consolidacao e gravacao
  console.log(`\nConsolidando saldos de ${mapaConsolidado.size} produtos identificados...`);

  let totalVerificados = 0;
  let totalIguais = 0;
  let totalAtualizados = 0;
  let totalNegativosIgnorados = 0;
  const listaAlteracoes = [];
  const listaNegativos = [];

  for (const [codigo, dados] of mapaConsolidado.entries()) {
    totalVerificados++;
    const rowLocal = dados.prodLocal;
    const saldoLocalAtual = parseFloat(rowLocal.quantidade_estoque) || 0;

    const posicoes = Array.from(dados.posicoesPorLocal.values());

    // Regra Anti-Negativos:
    // Soma apenas os locais com saldo positivo (> 0).
    // Locais com saldo negativo NAO reduzem o saldo dos outros locais.
    let somaPositiva = 0;
    let todosLocaisNegativos = true;

    for (const pos of posicoes) {
      if (pos.saldo > 0) {
        somaPositiva += pos.saldo;
        todosLocaisNegativos = false;
      } else if (pos.saldo === 0) {
        todosLocaisNegativos = false;
      }
    }

    somaPositiva = parseFloat(somaPositiva.toFixed(4));

    // Se o item estava negativo em todos os locais e nao tem saldo positivo em lugar nenhum:
    if (todosLocaisNegativos && somaPositiva === 0) {
      totalNegativosIgnorados++;
      listaNegativos.push({
        codigo,
        descricao: rowLocal.descricao,
        saldoLocal: saldoLocalAtual,
        locais: posicoes.map(p => `${p.local}: ${p.saldo}`).join(' | ')
      });

      if (zerarNegativos && saldoLocalAtual < 0 && !isDryRun) {
        let dj = {};
        try { dj = typeof rowLocal.dados_json === 'string' ? JSON.parse(rowLocal.dados_json) : (rowLocal.dados_json || {}); } catch (e) { }
        dj.quantidade_estoque = 0;
        await pool.query(
          'UPDATE produtos_omie SET quantidade_estoque = 0, dados_json = ?, atualizado_em = NOW() WHERE codigo = ?',
          [JSON.stringify(dj), codigo]
        );
      }
      continue; // Nao altera o estoque local com valor negativo
    }

    const novoSaldo = somaPositiva;

    if (Math.abs(saldoLocalAtual - novoSaldo) > 0.0001) {
      totalAtualizados++;
      listaAlteracoes.push({
        codigo,
        descricao: rowLocal.descricao,
        de: saldoLocalAtual,
        para: novoSaldo,
        detalhe: posicoes.map(p => `${p.local}: ${p.saldo}`).join(' | ')
      });

      if (!isDryRun) {
        let dj = {};
        try { dj = typeof rowLocal.dados_json === 'string' ? JSON.parse(rowLocal.dados_json) : (rowLocal.dados_json || {}); } catch (e) { }
        dj.quantidade_estoque = novoSaldo;
        dj.posicoes_estoque_omie = posicoes;

        await pool.query(
          'UPDATE produtos_omie SET quantidade_estoque = ?, dados_json = ?, atualizado_em = NOW() WHERE codigo = ?',
          [novoSaldo, JSON.stringify(dj), codigo]
        );
      }
    } else {
      totalIguais++;
    }
  }

  // Se solicitado --zerar-negativos, garante que nenhum produto no banco permaneça < 0
  if (!isDryRun && zerarNegativos) {
    const [resZerar] = await pool.query('UPDATE produtos_omie SET quantidade_estoque = 0 WHERE quantidade_estoque < 0');
    if (resZerar.affectedRows > 0) {
      console.log(`\n[Anti-Negativo] ${resZerar.affectedRows} produtos legados com saldo negativo no banco foram redefinidos para 0.`);
    }
  }

  // 5. Relatorio Final
  console.log('\n===============================================================');
  console.log('                    RELATORIO FINAL DE SINCRONIZACAO');
  console.log('===============================================================');
  console.log(`Total de produtos mapeados na Omie : ${totalVerificados}`);
  console.log(`Saldos ja identicos no banco        : ${totalIguais}`);
  console.log(`Produtos com saldo ATUALIZADO       : ${totalAtualizados} ${isDryRun ? '(em simulacao)' : '(gravados no MariaDB)'}`);
  console.log(`Produtos NEGATIVOS ignorados na Omie: ${totalNegativosIgnorados} (regra anti-negativo ativa)`);
  console.log('---------------------------------------------------------------\n');

  if (listaAlteracoes.length > 0) {
    console.log(`AMOSTRA DE PRODUTOS QUE RECEBERAM ESTOQUE (Top 20):`);
    listaAlteracoes.slice(0, 20).forEach((item, idx) => {
      console.log(`  ${idx + 1}. [${item.codigo}] ${item.descricao.substring(0, 36)} | De: ${item.de} -> Para: ${item.para}`);
      console.log(`     -> ${item.detalhe}`);
    });
    console.log('');
  }

  if (isDryRun) {
    console.log('AVISO: Execucao em modo --dry-run. Nenhuma alteracao foi feita no banco.');
    console.log('Para aplicar no MariaDB, execute sem a flag --dry-run:');
    console.log('  node back-end/scripts/sincronizar_estoque_omie.cjs');
  } else {
    console.log('SUCESSO: Banco de dados MariaDB atualizado com o estoque real de todos os locais operacionais da Omie!');
  }

  await pool.end();
}

main().catch(err => {
  console.error('ERRO FATAL NA EXECUCAO DO SCRIPT:', err);
  process.exit(1);
});
