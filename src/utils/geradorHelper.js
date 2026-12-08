/**
 * Utilitário frontend para identificação e normalização de Geradores (padrão GGE).
 */

export const normalizarCodigoGGE = (str) => {
  if (!str) return null;
  const upper = String(str).toUpperCase().trim();
  const match = upper.match(/\bGGE[\s\-_]*([O0\d]{1,6})\b/i);
  if (!match) return null;
  const digitos = match[1].replace(/O/g, '0').replace(/\D/g, '');
  if (!digitos) return null;
  const num = parseInt(digitos, 10);
  if (isNaN(num)) return null;
  return `GGE${String(num).padStart(4, '0')}`;
};

export const normalizarCodigoTRA = (str) => {
  if (!str) return null;
  const upper = String(str).toUpperCase().trim();
  const match = upper.match(/\bTRA[\s\-_]*([O0\d]{1,6})\b/i);
  if (!match) return null;
  const digitos = match[1].replace(/O/g, '0').replace(/\D/g, '');
  if (!digitos) return null;
  const num = parseInt(digitos, 10);
  if (isNaN(num)) return null;
  return `TRA${String(num).padStart(4, '0')}`;
};

export const isTratorTRA = (str = '') => {
  if (!str) return false;
  const upper = String(str).toUpperCase().trim();
  return Boolean(normalizarCodigoTRA(upper)) || upper.startsWith('TRATOR');
};

export const isEquipamentoHorimetro = (identificador = '', veiculosList = [], geradoresList = [], req = null) => {
  if (req && (req.tipo === 'granja' || req.tipo === 'gerador')) return true;
  if (isCentroCustoGerador(identificador, geradoresList)) return true;
  if (isTratorTRA(identificador)) return true;

  const alvo = String(identificador || '').trim().toUpperCase();
  if (alvo && Array.isArray(veiculosList)) {
    const vMatch = veiculosList.find(v => String(v.placa || '').trim().toUpperCase() === alvo);
    if (vMatch && (vMatch.tipoEquipamento === 'MAQUINA' || String(vMatch.tipoMedicao || '').toUpperCase() === 'HORAS')) {
      return true;
    }
  }
  return false;
};

export const isCentroCustoGerador = (centroCusto = '', geradoresList = [], descricao = '') => {
  const cc = String(centroCusto || '').toUpperCase().trim();
  const desc = String(descricao || '').toUpperCase();

  if (
    cc.includes('GERADOR') ||
    cc.includes('GRANJA') ||
    cc.startsWith('G. ') ||
    /\bGGE\b/i.test(cc) ||
    /\bGGE[\s\-_]*[O0\d]+/i.test(cc)
  ) {
    return true;
  }

  if (/\bGGE[\s\-_]*[O0\d]+/i.test(desc)) {
    return true;
  }

  const ccGGE = normalizarCodigoGGE(cc);
  if (Array.isArray(geradoresList) && geradoresList.length > 0) {
    return geradoresList.some(g => {
      const gCod = normalizarCodigoGGE(g.codigo) || (g.codigo || '').toUpperCase().trim();
      const gGranja = (g.granja || g.nome || '').toUpperCase().trim();
      if (ccGGE && gCod && ccGGE === gCod) return true;
      if (cc && gGranja && cc === gGranja) return true;
      return false;
    });
  }

  return false;
};

export const normalizarEquipamentoParaOdometro = (item) => {
  if (!item) return null;
  const codigoIdent = String(item.placa || item.codigo || item.nome || '').toUpperCase().trim();
  const isGGE = Boolean(normalizarCodigoGGE(codigoIdent)) || item.horimetroAtual !== undefined;
  const isTRA = isTratorTRA(codigoIdent);
  const isHorimetro = isGGE || isTRA || item.tipoEquipamento === 'MAQUINA' || String(item.tipoMedicao || '').toUpperCase().includes('HORA');

  const kmAtualVal = item.kmAtual !== undefined && item.kmAtual !== null && item.kmAtual !== ''
    ? item.kmAtual
    : (item.horimetroAtual !== undefined ? item.horimetroAtual : 0);

  const kmTrocaOleoVal = item.kmTrocaOleo !== undefined && item.kmTrocaOleo !== null && item.kmTrocaOleo !== ''
    ? item.kmTrocaOleo
    : (item.horimetroTrocaOleo !== undefined ? item.horimetroTrocaOleo : 0);

  const kmRevisaoVal = item.kmRevisao !== undefined && item.kmRevisao !== null && item.kmRevisao !== ''
    ? item.kmRevisao
    : (item.horimetroUltimaRevisao !== undefined ? item.horimetroUltimaRevisao : 0);

  return {
    ...item,
    placa: item.placa || item.codigo || item.nome || '',
    kmAtual: kmAtualVal,
    kmTrocaOleo: kmTrocaOleoVal,
    kmRevisao: kmRevisaoVal,
    tipoEquipamento: isHorimetro ? 'MAQUINA' : (item.tipoEquipamento || 'VEICULO'),
    tipoMedicao: isHorimetro ? 'Horas' : (item.tipoMedicao || 'KM')
  };
};

export const localizarGeradorPorOS = (os, geradoresList = []) => {
  if (!os || !Array.isArray(geradoresList) || geradoresList.length === 0) return null;

  if (os.geradorId) {
    const byId = geradoresList.find(g => String(g.id) === String(os.geradorId));
    if (byId) return byId;
  }

  const cc = String(os.centroCusto || '').toUpperCase().trim();
  const ccGGE = normalizarCodigoGGE(cc) || normalizarCodigoGGE(os.descricao || '');

  if (ccGGE) {
    const byGGE = geradoresList.find(g => {
      const codGGE = normalizarCodigoGGE(g.codigo);
      return codGGE && codGGE === ccGGE;
    });
    if (byGGE) return byGGE;
  }

  const limparGranja = (s) => String(s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/^G\.\s*/i, '')
    .toUpperCase()
    .trim();

  const ccGranjaLimpa = limparGranja(cc);
  if (ccGranjaLimpa.length >= 4) {
    const byGranja = geradoresList.find(g => {
      const gLimpa = limparGranja(g.granja || g.nome);
      return gLimpa && gLimpa === ccGranjaLimpa;
    });
    if (byGranja) return byGranja;
  }

  return null;
};
