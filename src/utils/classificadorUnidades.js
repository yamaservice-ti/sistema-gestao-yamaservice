/**
 * Utilitário Central para Tratamento e Classificação de Unidades de Medida
 * Padroniza:
 * 1. QUANTIDADE INTEIRA (UN, PC, CX, KT, PAR)
 * 2. LÍQUIDOS (L, LT, GL, TB)
 * 3. METRAGEM LINEAR (M, MT, RL)
 * 4. PESO / GRANEL (KG, G)
 */

export const TIPO_UNIDADE = {
  UNIDADE: 'UNIDADE',
  LIQUIDO: 'LIQUIDO',
  METRO: 'METRO',
  PESO: 'PESO'
};

/**
 * Normaliza a string de unidade recebida do banco/Omie
 */
export const normalizarUnidade = (unidade) => {
  if (!unidade) return 'UN';
  return String(unidade).trim().toUpperCase();
};

/**
 * Retorna a categoria da unidade de medida
 */
export const obterTipoUnidade = (unidade) => {
  const un = normalizarUnidade(unidade);

  // Líquidos
  if (['L', 'LT', 'LTS', 'LITRO', 'LITROS', 'GL', 'GALAO', 'GALÃO', 'TB', 'TAMBOR', 'ML'].includes(un)) {
    return TIPO_UNIDADE.LIQUIDO;
  }

  // Metragem / Linear
  if (['M', 'MT', 'MTS', 'METRO', 'METROS', 'RL', 'ROLO', 'ROLOS', 'CM', 'MM'].includes(un)) {
    return TIPO_UNIDADE.METRO;
  }

  // Peso / Granel
  if (['KG', 'KGS', 'QUILO', 'QUILOS', 'KILOGRAMA', 'G', 'GR', 'GRAMA', 'GRAMAS', 'TON'].includes(un)) {
    return TIPO_UNIDADE.PESO;
  }

  // Padrão: Quantidade Inteira (Peças, Caixas, Kits, etc.)
  return TIPO_UNIDADE.UNIDADE;
};

/**
 * Verifica se a unidade aceita valores fracionados/decimais
 */
export const permiteDecimais = (unidade) => {
  const tipo = obterTipoUnidade(unidade);
  return tipo === TIPO_UNIDADE.LIQUIDO || tipo === TIPO_UNIDADE.METRO || tipo === TIPO_UNIDADE.PESO;
};

/**
 * Retorna a sigla amigável para exibição em inputs e tabelas
 */
export const obterRotuloUnidade = (unidade) => {
  const un = normalizarUnidade(unidade);

  // Unidades Inteiras / Peças (padroniza UN, UND, UNI, etc. sempre como 'un')
  if (['UN', 'UND', 'UNI', 'UNID', 'UNIDADE'].includes(un)) return 'un';
  if (['PC', 'PÇ', 'PECA', 'PEÇA', 'PCD'].includes(un)) return 'pç';
  if (['CX', 'CXA', 'CAIXA'].includes(un)) return 'cx';
  if (['KT', 'KIT'].includes(un)) return 'kt';
  if (['PAR', 'PARES'].includes(un)) return 'par';

  // Líquidos
  if (['L', 'LT', 'LTS', 'LITRO', 'LITROS'].includes(un)) return 'L';
  if (['GL', 'GALAO', 'GALÃO'].includes(un)) return 'gl';
  if (['TB', 'TAMBOR'].includes(un)) return 'tb';
  if (['ML'].includes(un)) return 'ml';

  // Metragem / Linear
  if (['M', 'MT', 'MTS', 'METRO', 'METROS'].includes(un)) return 'm';
  if (['RL', 'ROLO', 'ROLOS'].includes(un)) return 'rl';
  if (['CM'].includes(un)) return 'cm';
  if (['MM'].includes(un)) return 'mm';

  // Peso / Granel
  if (['KG', 'KGS', 'QUILO', 'QUILOS', 'KILOGRAMA'].includes(un)) return 'kg';
  if (['G', 'GR', 'GRAMA', 'GRAMAS'].includes(un)) return 'g';

  return un.toLowerCase() || 'un';
};

/**
 * Sanitiza texto digitado em inputs de quantidade mantendo dígitos e separadores (. e ,)
 */
export const sanitizarTextoQuantidade = (valor) => {
  if (valor === undefined || valor === null) return '';
  return String(valor).replace(/[^\d.,]/g, '');
};

/**
 * Converte quantidade digitada em número respeitando separadores de milhar pt-BR (ex: "8.500" / "8,500")
 * e decimais em unidades fracionadas (L, KG, M).
 */
export const parseQuantidadePorUnidade = (valor, unidade) => {
  if (valor === undefined || valor === null || valor === '') return NaN;
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : NaN;

  const limpo = String(valor).trim().replace(/\s+/g, '');
  if (!limpo) return NaN;

  if (/^\d+$/.test(limpo)) {
    return Number(limpo);
  }

  // Milhar com ponto no padrão pt-BR (ex: "8.500", "1.250.000", "8.500,5")
  // Exige dígito inicial 1-9 para não confundir "0.250" (250g/ml) com milhar
  if (/^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(limpo)) {
    return Number(limpo.replace(/\./g, '').replace(',', '.'));
  }

  // Milhar com vírgula (ex: "8,500" em unidade inteira ou "8,500.50")
  if (/^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(limpo)) {
    const temPontoDecimal = limpo.includes('.');
    const variasVirgulas = (limpo.match(/,/g) || []).length > 1;
    if (temPontoDecimal || variasVirgulas || !permiteDecimais(unidade)) {
      return Number(limpo.replace(/,/g, ''));
    }
    return Number(limpo.replace(',', '.'));
  }

  const temVirgula = limpo.includes(',');
  const temPonto = limpo.includes('.');
  if (temVirgula && temPonto) {
    const ultimaVirgula = limpo.lastIndexOf(',');
    const ultimoPonto = limpo.lastIndexOf('.');
    const normalizado = ultimaVirgula > ultimoPonto
      ? limpo.replace(/\./g, '').replace(',', '.')
      : limpo.replace(/,/g, '');
    const num = Number(normalizado);
    return Number.isFinite(num) ? num : NaN;
  }

  const num = Number(limpo.replace(',', '.'));
  return Number.isFinite(num) ? num : NaN;
};

/**
 * Formata um valor numérico respeitando as regras da unidade de medida
 */
export const formatarQuantidade = (valor, unidade) => {
  if (valor === undefined || valor === null || valor === '') return '0';
  const num = typeof valor === 'number' ? valor : parseQuantidadePorUnidade(valor, unidade);
  if (isNaN(num)) return '0';

  if (permiteDecimais(unidade)) {
    // Mostra até 2 casas decimais, removendo zeros à direita (ex: 2.50 -> 2,5; 3.00 -> 3)
    return num.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }

  // Quantidade inteira com separador de milhar legível (ex: 8500 -> "8.500")
  return Math.round(num).toLocaleString('pt-BR');
};

/**
 * Formata o valor já acompanhado do sufixo da unidade (Ex: "2,5 L", "1,8 m", "4 un")
 */
export const formatarQuantidadeComUnidade = (valor, unidade) => {
  const rotulo = obterRotuloUnidade(unidade);
  const qtdFormatada = formatarQuantidade(valor, unidade);
  return `${qtdFormatada} ${rotulo}`;
};

/**
 * Informações visuais para badges de tipo no Almoxarifado
 */
export const obterBadgeInfo = (unidade) => {
  const tipo = obterTipoUnidade(unidade);
  switch (tipo) {
    case TIPO_UNIDADE.LIQUIDO:
      return {
        tipo: 'LIQUIDO',
        label: 'Líquido (Litros)',
        cor: '#0ea5e9',
        bg: 'rgba(14, 165, 233, 0.1)',
        border: 'rgba(14, 165, 233, 0.25)',
        icone: '💧'
      };
    case TIPO_UNIDADE.METRO:
      return {
        tipo: 'METRO',
        label: 'Metragem (Linear)',
        cor: '#8b5cf6',
        bg: 'rgba(139, 92, 246, 0.1)',
        border: 'rgba(139, 92, 246, 0.25)',
        icone: '📏'
      };
    case TIPO_UNIDADE.PESO:
      return {
        tipo: 'PESO',
        label: 'Peso / Granel',
        cor: '#f59e0b',
        bg: 'rgba(245, 158, 11, 0.1)',
        border: 'rgba(245, 158, 11, 0.25)',
        icone: '⚖️'
      };
    default:
      return {
        tipo: 'UNIDADE',
        label: 'Peça / Unidade',
        cor: '#10b981',
        bg: 'rgba(16, 185, 129, 0.1)',
        border: 'rgba(16, 185, 129, 0.25)',
        icone: '📦'
      };
  }
};
