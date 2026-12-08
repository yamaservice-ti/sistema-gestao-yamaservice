import getDb from '../../config/database.js';
import { decodificarEntidadesHtml } from '../../utils/entidadesHtml.js';

/**
 * Converte uma linha da tabela `produtos_omie` para o objeto normalizado de produto,
 * extraindo `setor` e `endereco` das características da Omie, decodificando entidades HTML
 * na descrição e normalizando URLs legadas de upload local para caminhos relativos.
 */
export function mapRowToProduto(row) {
  let d = {};
  try {
    d = JSON.parse(row.dados_json || '{}');
  } catch {
    /* JSON invalido: mantem objeto vazio */
  }

  const caracs = Array.isArray(d.caracteristicas) ? d.caracteristicas : [];
  const caracSetor = caracs.find(
    c => (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase() === 'SETOR'
  );
  const setor = d.setor || caracSetor?.cConteudo || caracSetor?.conteudo || '';

  const caracEndereco = caracs.find(c => {
    const n = (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase();
    return n === 'ENDEREÇO' || n === 'ENDERECO';
  });
  const endereco = d.endereco || caracEndereco?.cConteudo || caracEndereco?.conteudo || '';

  const imagemUrlNormalizada = typeof d.imagem_url === 'string'
    ? d.imagem_url.replace(/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(\/uploads\/)/i, '$1')
    : d.imagem_url;

  return {
    ...d,
    ...(imagemUrlNormalizada !== undefined ? { imagem_url: imagemUrlNormalizada } : {}),
    codigo: row.codigo,
    descricao: decodificarEntidadesHtml(row.descricao),
    ncm: row.ncm,
    ean: row.ean,
    valor_unitario: row.valor_unitario,
    quantidade_estoque: row.quantidade_estoque,
    setor,
    endereco
  };
}

/**
 * Lê todos os produtos cadastrados em `produtos_omie` já normalizados.
 * Aceita opcionalmente uma instância/transação de banco (`dbInstance`).
 */
export async function getProdutosDb(dbInstance = null) {
  const db = dbInstance || await getDb();
  const rows = await db.all(`SELECT * FROM produtos_omie`);
  return rows.map(mapRowToProduto);
}

export default {
  getProdutosDb,
  mapRowToProduto
};
