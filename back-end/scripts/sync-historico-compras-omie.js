import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Carrega estritamente o .env do back-end antes de qualquer import de serviço
dotenv.config({ path: path.join(__dirname, '..', '.env') });

import getDb from '../src/config/database.js';
import { sincronizarHistoricoComprasOmie } from '../src/services/omieComprasService.js';

const OMIE_APP_KEY = process.env.OMIE_APP_KEY?.trim();
const OMIE_APP_SECRET = process.env.OMIE_APP_SECRET?.trim();

if (!OMIE_APP_KEY || !OMIE_APP_SECRET || OMIE_APP_KEY === 'sua_chave_aqui') {
  console.error('[ERRO] As variáveis OMIE_APP_KEY e OMIE_APP_SECRET precisam estar configuradas no .env do back-end.');
  process.exit(1);
}

// Interpretação de argumentos CLI
const args = process.argv.slice(2);

const showHelp = args.includes('--ajuda') || args.includes('-h') || args.includes('--help');
if (showHelp) {
  console.log(`
Uso: node scripts/sync-historico-compras-omie.js [opcoes]

Opcoes:
  --todas          Sincroniza todas as paginas disponiveis (ordens de compra e NF-e de fornecedores)
  --paginas=N      Define o limite maximo de paginas por tipo (padrao: 30 = 1.500 pedidos + 1.500 NF-e)
  --pedidos-only   Sincroniza apenas os pedidos de compra (PesquisarPedCompra)
  --nfe-only       Sincroniza apenas as NF-e de entrada de fornecedores (ListarNF)
  --ajuda, -h      Exibe esta mensagem de ajuda

Exemplos:
  node scripts/sync-historico-compras-omie.js
  node scripts/sync-historico-compras-omie.js --paginas=50
  node scripts/sync-historico-compras-omie.js --todas
  node scripts/sync-historico-compras-omie.js --nfe-only --paginas=20
  `);
  process.exit(0);
}

const syncTodas = args.includes('--todas');
const pedidosOnly = args.includes('--pedidos-only');
const nfeOnly = args.includes('--nfe-only');

let limitePaginas = 30; // Padrão seguro e abrangente para CLI
const argPaginas = args.find(a => a.startsWith('--paginas='));
if (argPaginas) {
  const val = parseInt(argPaginas.split('=')[1], 10);
  if (!isNaN(val) && val > 0) limitePaginas = val;
}

async function executar() {
  const inicio = Date.now();
  console.log('='.repeat(70));
  console.log('  SINCRONIZACAO GERAL DO HISTORICO DE COMPRAS - OMIE ERP');
  console.log('='.repeat(70));
  console.log(`Modo: ${syncTodas ? 'Todas as páginas disponíveis' : `Limite de ${limitePaginas} páginas por módulo`}`);
  console.log(`Modulos: ${pedidosOnly ? 'Apenas Pedidos de Compra' : nfeOnly ? 'Apenas NF-e de Entrada' : 'Pedidos de Compra + NF-e de Entrada'}`);
  console.log('-'.repeat(70));

  const db = await getDb();

  const options = {
    limitePaginasPed: limitePaginas,
    limitePaginasNF: limitePaginas,
    todasPaginasPed: syncTodas,
    todasPaginasNF: syncTodas,
    sincronizarPedidos: !nfeOnly,
    sincronizarNFe: !pedidosOnly,
    logger: (msg) => console.log(`[${new Date().toLocaleTimeString('pt-BR')}] ${msg}`)
  };

  const resultado = await sincronizarHistoricoComprasOmie(limitePaginas, options);

  const duracaoSegundos = ((Date.now() - inicio) / 1000).toFixed(1);
  console.log('-'.repeat(70));

  if (!resultado.sucesso) {
    console.error(`[FALHA] Erro durante a sincronizacao: ${resultado.erro || resultado.mensagem}`);
    process.exit(1);
  }

  // Estatísticas no banco de dados
  const statTotal = await db.get(`SELECT COUNT(*) as total, COUNT(DISTINCT codigo_produto) as produtos FROM compras_historico_omie`);
  const statOrigens = await db.all(`
    SELECT 
      CASE WHEN codigo_item_omie LIKE 'NFE_%' THEN 'NF-e Entrada (Fornecedor)' ELSE 'Pedido de Compra Omie' END as origem,
      COUNT(*) as total
    FROM compras_historico_omie
    GROUP BY origem
  `);

  const topProdutos = await db.all(`
    SELECT codigo_produto, descricao_produto, COUNT(*) as total_compras, SUM(quantidade) as total_qtde
    FROM compras_historico_omie
    GROUP BY codigo_produto, descricao_produto
    ORDER BY total_compras DESC
    LIMIT 5
  `);

  console.log('RESUMO DA SINCRONIZACAO:');
  console.log(`  Itens novos/atualizados nesta execucao: ${resultado.totalItensSalvos}`);
  console.log(`  Paginas de Pedidos processadas:          ${resultado.paginasPedProcessadas}`);
  console.log(`  Paginas de NF-e processadas:              ${resultado.paginasNFProcessadas}`);
  console.log(`  Tempo total de execucao:                 ${duracaoSegundos}s`);
  console.log('-'.repeat(70));
  console.log('BASE DE DADOS CONSOLIDADA (compras_historico_omie):');
  console.log(`  Total geral de itens de compras salvos:  ${statTotal?.total || 0}`);
  console.log(`  Total de produtos distintos mapeados:    ${statTotal?.produtos || 0}`);
  console.log('  Distribuicao por origem:');
  for (const o of statOrigens) {
    console.log(`    • ${o.origem}: ${o.total} registros`);
  }
  if (topProdutos.length > 0) {
    console.log('  Top 5 produtos com maior historico:');
    for (const p of topProdutos) {
      console.log(`    • [${p.codigo_produto}] ${p.descricao_produto?.slice(0, 45)} -> ${p.total_compras} compras (${p.total_qtde} un)`);
    }
  }
  console.log('='.repeat(70));
  process.exit(0);
}

executar().catch(err => {
  console.error('[ERRO CRITICO]', err);
  process.exit(1);
});
