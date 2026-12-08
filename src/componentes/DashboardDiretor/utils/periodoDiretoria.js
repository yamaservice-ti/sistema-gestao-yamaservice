export const MESES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro'
];

const pad2 = (n) => String(n).padStart(2, '0');

/**
 * Formata uma Date no padrão local YYYY-MM-DD sem conversão para UTC.
 */
export const hojeYYYYMMDDLocal = (baseDate = new Date()) => {
  const dt = baseDate instanceof Date && !isNaN(baseDate.getTime()) ? baseDate : new Date();
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
};

export const criarFiltroPeriodoPadrao = () => ({
  modo: 'todos',
  offsetSemana: 0,
  offsetMes: 0,
  dataEspecifica: hojeYYYYMMDDLocal()
});

/**
 * Faz parsing seguro de datas em horário local sem deslocamento de fuso (sem toISOString).
 * Aceita Date, timestamp numérico, YYYY-MM-DD, DD/MM/YYYY, SQL datetime e ISO completo.
 */
export const parseDataLocalSeguro = (valor) => {
  if (valor === null || valor === undefined || valor === '') return null;

  if (valor instanceof Date) {
    return isNaN(valor.getTime()) ? null : valor;
  }

  if (typeof valor === 'number') {
    if (!Number.isFinite(valor)) return null;
    const d = new Date(valor);
    return isNaN(d.getTime()) ? null : d;
  }

  const str = String(valor).trim();
  if (!str) return null;

  // YYYY-MM-DD (data pura, sem horário — interpreta no fuso local para evitar shift para dia anterior em UTC-3)
  const matchIsoData = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (matchIsoData) {
    const ano = Number(matchIsoData[1]);
    const mes = Number(matchIsoData[2]);
    const dia = Number(matchIsoData[3]);
    const dt = new Date(ano, mes - 1, dia, 0, 0, 0, 0);
    if (dt.getFullYear() === ano && dt.getMonth() === mes - 1 && dt.getDate() === dia) {
      return dt;
    }
    return null;
  }

  // YYYY-MM-DD HH:mm(:ss) sem marcador de timezone explícito
  const matchLocalDateTime = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/.exec(str);
  if (matchLocalDateTime) {
    const ano = Number(matchLocalDateTime[1]);
    const mes = Number(matchLocalDateTime[2]);
    const dia = Number(matchLocalDateTime[3]);
    const hora = Number(matchLocalDateTime[4]);
    const min = Number(matchLocalDateTime[5]);
    const seg = Number(matchLocalDateTime[6] || 0);
    const dt = new Date(ano, mes - 1, dia, hora, min, seg, 0);
    if (dt.getFullYear() === ano && dt.getMonth() === mes - 1 && dt.getDate() === dia) {
      return dt;
    }
    return null;
  }

  // DD/MM/YYYY (opcionalmente com HH:mm(:ss))
  const matchBr = /^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(str);
  if (matchBr) {
    const dia = Number(matchBr[1]);
    const mes = Number(matchBr[2]);
    const ano = Number(matchBr[3]);
    const hora = Number(matchBr[4] || 0);
    const min = Number(matchBr[5] || 0);
    const seg = Number(matchBr[6] || 0);
    const dt = new Date(ano, mes - 1, dia, hora, min, seg, 0);
    if (dt.getFullYear() === ano && dt.getMonth() === mes - 1 && dt.getDate() === dia) {
      return dt;
    }
    return null;
  }

  // Timestamp em string numérica
  if (/^\d{10,13}$/.test(str)) {
    const ms = str.length === 10 ? Number(str) * 1000 : Number(str);
    const dt = new Date(ms);
    return isNaN(dt.getTime()) ? null : dt;
  }

  const dt = new Date(str);
  return isNaN(dt.getTime()) ? null : dt;
};

export const formatarDDMM = (date) => {
  if (!(date instanceof Date) || isNaN(date.getTime())) return '--/--';
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}`;
};

export const formatarDDMMYYYY = (date) => {
  if (!(date instanceof Date) || isNaN(date.getTime())) return '--/--/----';
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}`;
};

/**
 * Calcula início, fim e label legível para o filtro de período ativo (em horário local).
 */
export const obterIntervaloPeriodo = (filtro = {}, referencia = new Date()) => {
  const modo = filtro?.modo || 'todos';
  const ref = referencia instanceof Date && !isNaN(referencia.getTime()) ? referencia : new Date();

  if (modo === 'hoje') {
    const inicio = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), 0, 0, 0, 0);
    const fim = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), 23, 59, 59, 999);
    return {
      modo,
      inicio,
      fim,
      label: `Hoje (${formatarDDMM(inicio)})`
    };
  }

  if (modo === 'semana') {
    const offsetSemana = Number(filtro?.offsetSemana) || 0;
    const diaSemana = ref.getDay(); // 0 = Domingo, 1 = Segunda ...
    const diasDesdeSegunda = (diaSemana + 6) % 7;
    const inicio = new Date(
      ref.getFullYear(),
      ref.getMonth(),
      ref.getDate() - diasDesdeSegunda + offsetSemana * 7,
      0,
      0,
      0,
      0
    );
    const fim = new Date(
      inicio.getFullYear(),
      inicio.getMonth(),
      inicio.getDate() + 6,
      23,
      59,
      59,
      999
    );
    return {
      modo,
      inicio,
      fim,
      label: `${formatarDDMM(inicio)} a ${formatarDDMM(fim)}`
    };
  }

  if (modo === 'mes') {
    const offsetMes = Number(filtro?.offsetMes) || 0;
    const inicio = new Date(ref.getFullYear(), ref.getMonth() + offsetMes, 1, 0, 0, 0, 0);
    const fim = new Date(inicio.getFullYear(), inicio.getMonth() + 1, 0, 23, 59, 59, 999);
    return {
      modo,
      inicio,
      fim,
      label: `${MESES_PT[inicio.getMonth()]} / ${inicio.getFullYear()}`
    };
  }

  if (modo === 'dia') {
    const dataAlvo = parseDataLocalSeguro(filtro?.dataEspecifica) || new Date(ref.getFullYear(), ref.getMonth(), ref.getDate(), 0, 0, 0, 0);
    const inicio = new Date(dataAlvo.getFullYear(), dataAlvo.getMonth(), dataAlvo.getDate(), 0, 0, 0, 0);
    const fim = new Date(dataAlvo.getFullYear(), dataAlvo.getMonth(), dataAlvo.getDate(), 23, 59, 59, 999);
    return {
      modo,
      inicio,
      fim,
      label: formatarDDMMYYYY(inicio)
    };
  }

  return {
    modo: 'todos',
    inicio: null,
    fim: null,
    label: 'Todo o período'
  };
};

/**
 * Função única para filtrar deliberações em KPIs e no Histórico pelo mesmo critério de data.
 */
export const itemNoPeriodo = (item, filtro = {}, referencia = new Date()) => {
  const modo = filtro?.modo || 'todos';
  if (modo === 'todos') return true;

  const dataRaw = item?.dataDeliberacao || item?.dataCriacao || item?.dataEnvio;
  const dt = parseDataLocalSeguro(dataRaw);
  if (!dt) return false;

  const { inicio, fim } = obterIntervaloPeriodo(filtro, referencia);
  if (!inicio || !fim) return true;

  const ms = dt.getTime();
  return ms >= inicio.getTime() && ms <= fim.getTime();
};

export const obterLabelCardAprovado = (modo = 'todos') => {
  switch (modo) {
    case 'hoje':
      return 'Aprovado Hoje';
    case 'semana':
      return 'Aprovado na Semana';
    case 'mes':
      return 'Aprovado no Mês';
    case 'dia':
      return 'Aprovado no Dia';
    case 'todos':
    default:
      return 'Aprovado (Total)';
  }
};
