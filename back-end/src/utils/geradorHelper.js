/**
 * Utilitário compartilhado para normalização e identificação de Geradores (padrão GGE)
 * em Ordens de Serviço e registros de frota.
 */

/**
 * Normaliza códigos GGE com variações de digitação:
 * Ex: "GGE 0019", "GGE19", "GGEOO21" -> "GGE0019", "GGE0019", "GGE0021"
 */
export function normalizarCodigoGGE(str) {
  if (!str) return null;
  const upper = String(str).toUpperCase().trim();
  const match = upper.match(/\bGGE[\s\-_]*([O0\d]{1,6})\b/i);
  if (!match) return null;
  const digitos = match[1].replace(/O/g, '0').replace(/\D/g, '');
  if (!digitos) return null;
  const num = parseInt(digitos, 10);
  if (isNaN(num)) return null;
  return `GGE${String(num).padStart(4, '0')}`;
}

/**
 * Extrai todos os códigos GGE encontrados em um texto (centro de custo, descrição, etc.)
 */
export function extrairCodigosGGEDoTexto(texto) {
  if (!texto) return [];
  const upper = String(texto).toUpperCase();
  const matches = upper.matchAll(/\bGGE[\s\-_]*([O0\d]{1,6})\b/gi);
  const encontrados = new Set();
  for (const m of matches) {
    const digitos = m[1].replace(/O/g, '0').replace(/\D/g, '');
    if (digitos) {
      const num = parseInt(digitos, 10);
      if (!isNaN(num)) {
        encontrados.add(`GGE${String(num).padStart(4, '0')}`);
      }
    }
  }
  return Array.from(encontrados);
}

/**
 * Localiza um ou mais geradores na tabela frota_geradores com base nos dados da O.S.
 */
export async function localizarGeradoresDaOS(db, osObj, listaReferencias = []) {
  const todosGeradores = await db.all(`SELECT * FROM frota_geradores`);
  if (!todosGeradores || todosGeradores.length === 0) return [];

  const encontradosMap = new Map();

  const tentarMatch = (refTexto) => {
    if (!refTexto) return;
    const refUpper = String(refTexto).trim().toUpperCase();
    const ggeNorm = normalizarCodigoGGE(refUpper);

    for (const gRow of todosGeradores) {
      let dadosG = {};
      try { dadosG = JSON.parse(gRow.dados_json || '{}'); } catch { dadosG = {}; }

      const codRow = (gRow.codigo || dadosG.codigo || '').toUpperCase().trim();
      const nomeRow = (gRow.nome || '').toUpperCase().trim();
      const granjaRow = (dadosG.granja || '').toUpperCase().trim();
      const codRowGGE = normalizarCodigoGGE(codRow);

      // 1. Match por código GGE normalizado
      if (ggeNorm && codRowGGE && ggeNorm === codRowGGE) {
        encontradosMap.set(gRow.id, gRow);
        continue;
      }

      // 2. Match exato ou normalizado por nome, código ou granja
      const normSimples = (s) => String(s || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const refNormSimples = normSimples(refUpper);
      if (
        (codRow && (codRow === refUpper || normSimples(codRow) === refNormSimples)) ||
        (nomeRow && (nomeRow === refUpper || normSimples(nomeRow) === refNormSimples)) ||
        (granjaRow && (granjaRow === refUpper || normSimples(granjaRow) === refNormSimples))
      ) {
        encontradosMap.set(gRow.id, gRow);
        continue;
      }

      // 3. Match parcial de granja (ex: "ÁGUA BRANCA" vs "G. AGUA BRANCA")
      const limparGranja = (s) => s
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/^G\.\s*/i, '')
        .trim();
      const refGranjaLimpa = limparGranja(refUpper);
      const rowGranjaLimpa = limparGranja(granjaRow || nomeRow);
      if (refGranjaLimpa.length >= 4 && rowGranjaLimpa && refGranjaLimpa === rowGranjaLimpa) {
        encontradosMap.set(gRow.id, gRow);
      }
    }
  };

  // 1. Por geradorId explícito
  if (osObj.geradorId) {
    const porId = todosGeradores.find(g => String(g.id) === String(osObj.geradorId));
    if (porId) encontradosMap.set(porId.id, porId);
  }

  // 2. Por placas/referências explícitas
  for (const ref of listaReferencias) {
    tentarMatch(ref);
  }

  // 3. Por centro de custo
  if (osObj.centroCusto) {
    tentarMatch(osObj.centroCusto);
  }

  // 4. Por códigos GGE citados no centro de custo ou na descrição
  const textoCombinado = `${osObj.centroCusto || ''} ${osObj.descricao || ''} ${osObj.descricaoServico || ''}`;
  const ggesNoTexto = extrairCodigosGGEDoTexto(textoCombinado);
  for (const cod of ggesNoTexto) {
    tentarMatch(cod);
  }

  return Array.from(encontradosMap.values());
}
