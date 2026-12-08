/**
 * Utilitários centralizados para filtragem por Origem, Data e Status no Dashboard de Compras.
 * Abrange todas as 6 etapas:
 * 1. Fila de Requisições
 * 2. Concorrência
 * 3. Orçamentos
 * 4. Compras / Pedidos
 * 5. Entrada no Estoque
 * 6. Arquivo de Cotações
 */

/**
 * Converte qualquer formato de data presente no sistema para um objeto Date seguro.
 * Suporta ISO, SQL datetime (YYYY-MM-DD HH:mm:ss), formato brasileiro (DD/MM/YYYY) e timestamps.
 */
export const parseDataParaDate = (val) => {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val === 'number') {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  }
  const str = String(val).trim();
  if (!str) return null;

  // Formato brasileiro: DD/MM/AAAA ou DD/MM/AAAA HH:mm:ss
  if (/^\d{2}\/\d{2}\/\d{4}/.test(str)) {
    const partes = str.split(' ');
    const [d, m, y] = partes[0].split('/');
    let horas = 0, minutos = 0, segundos = 0;
    if (partes[1] && partes[1].includes(':')) {
      const hPartes = partes[1].split(':');
      horas = Number(hPartes[0]) || 0;
      minutos = Number(hPartes[1]) || 0;
      segundos = Number(hPartes[2]) || 0;
    }
    const dt = new Date(Number(y), Number(m) - 1, Number(d), horas, minutos, segundos);
    return isNaN(dt.getTime()) ? null : dt;
  }

  // YYYY-MM-DD HH:mm:ss -> normaliza para formato ISO seguro
  const isoStr = str.replace(' ', 'T');
  const dt = new Date(isoStr);
  if (!isNaN(dt.getTime())) return dt;

  const dtOriginal = new Date(str);
  if (!isNaN(dtOriginal.getTime())) return dtOriginal;

  return null;
};

/**
 * Extrai a data relevante de um item (Requisição ou Cotação Arquivada).
 */
export const extrairDataItem = (item, customGetDataFn) => {
  if (!item) return null;
  if (typeof customGetDataFn === 'function') {
    return parseDataParaDate(customGetDataFn(item));
  }

  const valor =
    item.dataCriacao ||
    item.data ||
    item.criado_em ||
    item.dataHora ||
    item.criadoEm ||
    item.data_criacao ||
    item.dados_json?.requisicao_snapshot?.dataCriacao ||
    item.dados_json?.data_aprovacao_diretoria ||
    item.dataAprovacao;

  return parseDataParaDate(valor);
};

/**
 * Identifica se a origem é Compras / Diretoria
 */
export const isComprasDiretoria = (item, customGetOrigemFn) => {
  if (!item) return false;
  if (typeof customGetOrigemFn === 'function') {
    return String(customGetOrigemFn(item) || '').toLowerCase() === 'compras_diretoria';
  }

  const val =
    item.origem ||
    item.dados_json?.requisicao_snapshot?.origem ||
    item.dados_json?.origem ||
    '';

  return String(val).toLowerCase() === 'compras_diretoria';
};

/**
 * Identifica se a requisição está cancelada
 */
export const isItemCancelado = (item) => {
  if (!item) return false;
  return (
    String(item.status || '').toLowerCase() === 'cancelado' ||
    String(item.status_compras || '').toLowerCase() === 'cancelado'
  );
};

/**
 * Avalia se o item atende ao critério de Status (Ativas vs Canceladas).
 */
export const checarStatus = (item, filtroStatus = 'ATIVAS') => {
  const cancelado = isItemCancelado(item);
  if (filtroStatus === 'CANCELADAS') {
    return cancelado;
  }
  // Padrão: 'ATIVAS'
  return !cancelado;
};

/**
 * Avalia se o item atende ao critério de data / período selecionado.
 */
export const checarPeriodo = (dataItem, filtroPeriodo, dataInicio, dataFim) => {
  // Se nenhuma data e nenhum período ativo, passa direto
  if ((!filtroPeriodo || filtroPeriodo === 'TODAS') && !dataInicio && !dataFim) {
    return true;
  }

  // Se tem filtro mas o item não tem data conhecida, desconsidera
  if (!dataItem) return false;

  const agora = new Date();

  // 1. Desta Semana: Segunda-feira 00:00:00 até Domingo 23:59:59
  if (filtroPeriodo === 'SEMANA') {
    const diaSemana = agora.getDay(); // 0 = Domingo, 1 = Segunda, ...
    const diffParaSegunda = diaSemana === 0 ? -6 : 1 - diaSemana;

    const inicioSemana = new Date(agora);
    inicioSemana.setDate(agora.getDate() + diffParaSegunda);
    inicioSemana.setHours(0, 0, 0, 0);

    const fimSemana = new Date(inicioSemana);
    fimSemana.setDate(inicioSemana.getDate() + 6);
    fimSemana.setHours(23, 59, 59, 999);

    return dataItem >= inicioSemana && dataItem <= fimSemana;
  }

  // 2. Hoje: 00:00:00 até 23:59:59
  if (filtroPeriodo === 'HOJE') {
    const inicioHoje = new Date(agora);
    inicioHoje.setHours(0, 0, 0, 0);

    const fimHoje = new Date(agora);
    fimHoje.setHours(23, 59, 59, 999);

    return dataItem >= inicioHoje && dataItem <= fimHoje;
  }

  // 3. Deste Mês: 1º dia 00:00:00 até último dia 23:59:59
  if (filtroPeriodo === 'MES') {
    const inicioMes = new Date(agora.getFullYear(), agora.getMonth(), 1, 0, 0, 0, 0);
    const fimMes = new Date(agora.getFullYear(), agora.getMonth() + 1, 0, 23, 59, 59, 999);

    return dataItem >= inicioMes && dataItem <= fimMes;
  }

  // 4. Período Personalizado ou Datas Manuais
  if (filtroPeriodo === 'PERSONALIZADO' || dataInicio || dataFim) {
    if (dataInicio) {
      const [y, m, d] = dataInicio.split('-');
      const dtIni = new Date(Number(y), Number(m) - 1, Number(d), 0, 0, 0, 0);
      if (dataItem < dtIni) return false;
    }
    if (dataFim) {
      const [y, m, d] = dataFim.split('-');
      const dtFim = new Date(Number(y), Number(m) - 1, Number(d), 23, 59, 59, 999);
      if (dataItem > dtFim) return false;
    }
    return true;
  }

  return true;
};

/**
 * Avalia se o item atende ao critério de Origem.
 */
export const checarOrigem = (item, filtroOrigem, customGetOrigemFn) => {
  if (!filtroOrigem || filtroOrigem === 'TODOS') return true;
  const diretoria = isComprasDiretoria(item, customGetOrigemFn);
  if (filtroOrigem === 'COMPRAS_DIRETORIA') return diretoria;
  if (filtroOrigem === 'ALMOXARIFADO') return !diretoria;
  return true;
};

/**
 * Função mestre para aplicar os filtros combinados num único item (Status + Origem + Data).
 */
export const aplicarFiltroCompras = (item, filtros = {}, opcoes = {}) => {
  const {
    filtroStatus = 'ATIVAS',
    filtroOrigem = 'TODOS',
    filtroPeriodo = 'TODAS',
    dataInicio = '',
    dataFim = ''
  } = filtros;
  
  // 1. Checa Status (Ativas vs Canceladas)
  if (!checarStatus(item, filtroStatus)) {
    return false;
  }

  // 2. Checa Data
  const dt = extrairDataItem(item, opcoes.getData);
  if (!checarPeriodo(dt, filtroPeriodo, dataInicio, dataFim)) {
    return false;
  }

  // 3. Checa Origem
  if (!checarOrigem(item, filtroOrigem, opcoes.getOrigem)) {
    return false;
  }

  return true;
};

/**
 * Calcula os contadores (Total, Diretoria, Almoxarifado, Canceladas, Ativas) considerando o filtro de data ativo.
 */
export const calcularContadoresCompras = (lista = [], filtros = {}, opcoes = {}) => {
  const { filtroPeriodo = 'TODAS', dataInicio = '', dataFim = '', filtroStatus = 'ATIVAS' } = filtros;

  // Filtra primeiro pela data para que a contagem mostre os totais disponíveis no período
  const itensNaData = lista.filter(item => {
    const dt = extrairDataItem(item, opcoes.getData);
    return checarPeriodo(dt, filtroPeriodo, dataInicio, dataFim);
  });

  const canceladas = itensNaData.filter(i => isItemCancelado(i)).length;
  const itensAtivos = itensNaData.filter(i => !isItemCancelado(i));
  const ativas = itensAtivos.length;

  // Se o filtroStatus estiver em CANCELADAS, os contadores de diretoria e almoxarifado contam as canceladas
  const baseParaOrigem = filtroStatus === 'CANCELADAS' 
    ? itensNaData.filter(i => isItemCancelado(i)) 
    : itensAtivos;

  const diretoria = baseParaOrigem.filter(i => isComprasDiretoria(i, opcoes.getOrigem)).length;
  const almoxarifado = baseParaOrigem.filter(i => !isComprasDiretoria(i, opcoes.getOrigem)).length;

  return {
    total: baseParaOrigem.length,
    diretoria,
    almoxarifado,
    canceladas,
    ativas
  };
};
