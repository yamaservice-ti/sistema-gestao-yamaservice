import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import getDb from '../src/config/database.js';
import omieProdutosService from '../src/services/omieProdutosService.js';
import omieEstoqueService from '../src/services/omieEstoqueService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '..', '.env') });

async function main() {
  const codigos = process.argv.slice(2).map(c => c.trim().toUpperCase());

  if (codigos.length === 0) {
    console.log('Uso: node back-end/scripts/consultar-peca-omie.js <CODIGO_1> <CODIGO_2> ...');
    console.log('Exemplo: node back-end/scripts/consultar-peca-omie.js PRD11578 PRD11579');
    process.exit(0);
  }

  const db = await getDb();
  console.log(`\n======================================================`);
  console.log(`CONSULTA E SINCRONIZACAO OMIE -> BANCO LOCAL (MARIADB)`);
  console.log(`Codigos solicitados: ${codigos.join(', ')}`);
  console.log(`======================================================\n`);

  for (const cod of codigos) {
    console.log(`--- [${cod}] ---`);

    // 1. Consulta dados cadastrais na Omie
    const prodOmie = await omieProdutosService.consultarProdutoPorCodigo(cod);
    if (!prodOmie || !prodOmie.codigo_produto) {
      console.log(`Codigo [${cod}] nao encontrado no catalogo da Omie.\n`);
      continue;
    }

    console.log(`Descricao Oficial Omie: ${prodOmie.descricao}`);
    console.log(`ID Omie: ${prodOmie.codigo_produto} | Unidade: ${prodOmie.unidade || 'UN'} | NCM: ${prodOmie.ncm || '-'}`);
    console.log(`Valor Unitario: R$ ${Number(prodOmie.valor_unitario || 0).toFixed(2)}`);

    // 2. Sincroniza o cadastro no banco local produtos_omie
    try {
      const isMysql = db.driver === 'mysql';
      const djStr = JSON.stringify(prodOmie);
      if (isMysql) {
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
          [cod, prodOmie.descricao || '', prodOmie.ncm || '', prodOmie.ean || '', Number(prodOmie.valor_unitario) || 0, Number(prodOmie.quantidade_estoque) || 0, djStr]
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
          [cod, prodOmie.descricao || '', prodOmie.ncm || '', prodOmie.ean || '', Number(prodOmie.valor_unitario) || 0, Number(prodOmie.quantidade_estoque) || 0, djStr]
        );
      }
    } catch (eDb) {
      console.warn(`Aviso ao persistir cadastro no banco: ${eDb.message}`);
    }

    // 3. Consulta saldo em estoque em tempo real na Omie
    try {
      const infoEstoque = await omieEstoqueService.consultarSaldoIndividual(cod, 'Consulta CLI');
      if (infoEstoque?.sucesso) {
        console.log(`Saldo Total em Estoque: ${infoEstoque.novoSaldo}`);
        if (Array.isArray(infoEstoque.locais) && infoEstoque.locais.length > 0) {
          infoEstoque.locais.forEach(loc => {
            console.log(`  - Local: ${loc.local} | Saldo: ${loc.saldo} (Fisico: ${loc.fisico}, Reservado: ${loc.reservado})`);
          });
        }
      }
    } catch (eEstoque) {
      console.log(`Estoque: ${eEstoque.message}`);
    }

    console.log(`Status: Sincronizado com sucesso com a Omie!\n`);
  }

  process.exit(0);
}

main().catch(err => {
  console.error('Erro fatal:', err);
  process.exit(1);
});

