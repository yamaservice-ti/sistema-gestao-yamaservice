/**
 * Normalização de nomes de tanques/postos (espelha back-end/src/services/estoqueCombustivelService.js).
 * Unifica apenas os apelidos conhecidos dos tanques fixos; reservatórios e caminhões
 * mantêm o nome original (em caixa alta) para não serem agrupados por engano.
 */
export function normalizarTanque(nome) {
  if (nome === undefined || nome === null) return '';
  const original = String(nome).replace(/\s+/g, ' ').trim().toUpperCase();
  if (!original) return '';
  const semAcento = original.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  if (/^(?:(?:POSTO|P)\.?\s)*YAMAVES$/.test(semAcento)) return 'P YAMAVES';
  if (/^(?:(?:POSTO|BOMBA)\s(?:DO\s)?)*ALMOXARIFADO$/.test(semAcento)) return 'ALMOXARIFADO';
  if (/^(?:(?:POSTO|P)\.?\s)*ORIENTE$/.test(semAcento)) return 'ORIENTE';
  return original;
}

