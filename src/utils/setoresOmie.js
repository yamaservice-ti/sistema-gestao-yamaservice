export const SETORES_OMIE = [
  'ALMOXARIFADO',
  'MECANICA',
  'ELETRICA',
  'SERRALHEIRO',
  'ELETRONICA',
  'LOGISTICA',
  'CONSTRUCAO CIVIL',
  'METALURGICA',
  'SLD'
];

export const normalizarSetor = (setor) => {
  if (!setor) return '';
  const limpo = String(setor)
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const match = SETORES_OMIE.find(s => s === limpo);
  return match || setor;
};

export default {
  SETORES_OMIE,
  normalizarSetor
};
