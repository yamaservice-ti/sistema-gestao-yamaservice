/**
 * Utilitário de Formatação e Validação de Odômetro (KM) e Horímetro (Horas)
 * Padrão Brasileiro: Ponto (.) para milhares e vírgula (,) para decimais.
 */

/**
 * Normaliza placa ou identificador de equipamento (remove hífens, espaços e caracteres especiais).
 * Ex: "ABC-1234" -> "ABC1234", "tra-001" -> "TRA001"
 */
export const normalizarIdentificadorFrota = (valor) => {
  if (!valor) return '';
  return String(valor).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
};

/**
 * Converte qualquer entrada para número puro de forma segura (algoritmo canônico unificado).
 * Retorna null (ou 0 se aceitarZero for true) para valores nulos, vazios ou inválidos.
 * 
 * @param {any} valor - Valor de entrada (string, number, etc.)
 * @param {boolean} aceitarZero - Se true, permite 0 (para kmRodado). Se false, exige > 0.
 * @returns {number|null}
 */
export const parseOdometroNumero = (valor, aceitarZero = false) => {
  if (valor === null || valor === undefined) return null;
  
  if (typeof valor === 'number') {
    if (isNaN(valor) || !isFinite(valor)) return null;
    if (valor < 0) return null;
    if (!aceitarZero && valor === 0) return null;
    return valor;
  }

  let str = String(valor).trim();
  if (!str || str.toUpperCase() === 'NAN') return null;

  // Remove caracteres de unidade (km, h, hrs, KM), mantendo dígitos, pontos, vírgulas e sinal
  str = str.replace(/[^\d.,-]/g, '');
  if (!str || str === '-') return null;

  if (str.includes(',')) {
    // Padrão brasileiro: a vírgula é o separador decimal inequívoco.
    // Todos os pontos que antecedem a vírgula são de milhar e devem ser removidos.
    str = str.replace(/\./g, '').replace(',', '.');
  } else if (str.includes('.')) {
    const partes = str.split('.');
    if (partes.length > 2) {
      // Mais de um ponto: todos são separadores de milhar (ex: 1.250.500)
      str = partes.join('');
    } else if (partes.length === 2) {
      // Ponto único:
      // Se tiver exatamente 3 dígitos após o ponto (ex: 630.623), é milhar
      // Se tiver 1 ou 2 dígitos (ex: 630623.4 ou 1250.5), é decimal técnico
      if (partes[1].length === 3) {
        str = partes.join('');
      }
      // Caso contrário, preserva o ponto como decimal
    }
  }

  const num = parseFloat(str);
  if (isNaN(num) || !isFinite(num) || num < 0) return null;
  if (!aceitarZero && num === 0) return null;

  return num;
};

/**
 * Converte qualquer entrada para número limpo (compatibilidade com código existente).
 * Retorna '' quando inválido, ou number quando válido.
 */
export const limparNumeroOdometro = (valor, aceitarZero = false) => {
  const n = parseOdometroNumero(valor, aceitarZero);
  return n === null ? '' : n;
};

/**
 * Formata um número no padrão BR com separador de milhares (.) e decimais (,)
 * Ex: 3337273 -> "3.337.273"
 * Ex: 1250.5 -> "1.250,5"
 */
export const formatarNumeroBR = (valor, decimais = null) => {
  if (valor === null || valor === undefined || valor === '') return '';
  const num = typeof valor === 'number' ? valor : parseOdometroNumero(valor, true);
  if (num === null || isNaN(num)) return '';

  const casasDecimais = decimais !== null 
    ? decimais 
    : (num % 1 !== 0 ? 1 : 0);

  return num.toLocaleString('pt-BR', {
    minimumFractionDigits: casasDecimais,
    maximumFractionDigits: casasDecimais
  });
};

/**
 * Formata o valor com a unidade de medição apropriada (km ou h)
 * Ex: (3337273, 'KM') -> "3.337.273 km"
 * Ex: (1250.5, 'Horas') -> "1.250,5 h"
 */
export const formatarOdometroDisplay = (valor, tipoMedicao = 'KM') => {
  const formatado = formatarNumeroBR(valor);
  if (!formatado) return '';
  
  const isHoras = String(tipoMedicao).toUpperCase().includes('HORA');
  return `${formatado} ${isHoras ? 'h' : 'km'}`;
};

/**
 * Detecta se o número informado é uma sequência repetida de "chute" (ex: 11111, 222222, 999999)
 * Considera inválido quando a parte inteira tem 5 ou mais dígitos todos idênticos.
 */
export const isSequenciaRepetidaOdometro = (valor) => {
  const num = typeof valor === 'number' ? valor : parseOdometroNumero(valor);
  if (num === null || isNaN(num) || num <= 0) return false;
  const parteInteira = String(Math.floor(Math.abs(num)));
  if (parteInteira.length < 5) return false;
  return /^(\d)\1+$/.test(parteInteira);
};

/**
 * Validação de Salto Absurdo no Front-end:
 * Só aciona se ultimoKmValido > 100 (para não bloquear correções de 1 ou 0).
 */
export const validarSaltoAbsurdoOdometro = (novoKm, ultimoKmValido, isMaquina = false) => {
  const nKm = typeof novoKm === 'number' ? novoKm : parseOdometroNumero(novoKm);
  const uKm = typeof ultimoKmValido === 'number' ? ultimoKmValido : parseOdometroNumero(ultimoKmValido);

  if (!nKm || !uKm || uKm <= 100) {
    return { bloqueado: false };
  }

  const limiteSalto = isMaquina ? 1000 : 50000;
  const diferenca = nKm - uKm;

  if (diferenca > limiteSalto || nKm >= (uKm * 5)) {
    const unidade = isMaquina ? 'horas' : 'km';
    return {
      bloqueado: true,
      alertaSalto: true,
      diferenca,
      limiteSalto,
      mensagem: `Atenção: O odômetro/horímetro informado (${formatarNumeroBR(nKm)} ${unidade}) representa um salto de +${formatarNumeroBR(Math.round(diferenca))} ${unidade} em relação ao último registro (${formatarNumeroBR(uKm)} ${unidade}). Verifique se não houve omissão da vírgula decimal (ex: o décimo em vermelho digitado sem vírgula).`
    };
  }

  return { bloqueado: false };
};

/**
 * Validação Anti-Retrocesso e Consistência de Odômetro:
 * Garante que o odômetro não sofra retrocesso silencioso, bloqueia sequências repetidas
 * e avisa/bloqueia saltos absurdos de falta de vírgula.
 */
export const validarAntiRetrocessoKM = (novoValor, valorAnterior, tipoMedicao = 'KM') => {
  const novoNum = parseOdometroNumero(novoValor);
  const anteriorNum = parseOdometroNumero(valorAnterior);

  if (novoNum !== null && isSequenciaRepetidaOdometro(novoNum)) {
    return {
      valido: false,
      retrocedeu: false,
      bloqueado: true,
      mensagem: `Valor inválido (${formatarNumeroBR(novoNum)}): não é permitido informar sequência de dígitos repetidos (ex: 222.222). Digite a leitura real do painel.`,
      diferenca: 0,
      valorNumerico: novoNum
    };
  }

  // Se o novo valor estiver vazio ou não houver registro anterior válido, não bloqueia
  if (novoNum === null || anteriorNum === null || anteriorNum <= 0) {
    return {
      valido: true,
      retrocedeu: false,
      bloqueado: false,
      mensagem: '',
      diferenca: 0,
      valorNumerico: typeof novoNum === 'number' ? novoNum : 0
    };
  }

  const isHoras = String(tipoMedicao).toUpperCase().includes('HORA');
  const unidade = isHoras ? 'horas' : 'km';
  const limiteAviso = isHoras ? 500 : 5000;

  // Verificação de Salto Absurdo (só aciona se anteriorNum > 100)
  const saltoCheck = validarSaltoAbsurdoOdometro(novoNum, anteriorNum, isHoras);
  if (saltoCheck.bloqueado) {
    return {
      valido: false,
      retrocedeu: false,
      bloqueado: true,
      alertaSalto: true,
      mensagem: saltoCheck.mensagem,
      diferenca: saltoCheck.diferenca,
      valorNumerico: novoNum
    };
  }

  if (novoNum < anteriorNum) {
    const dif = anteriorNum - novoNum;
    return {
      valido: false,
      retrocedeu: true,
      bloqueado: false,
      mensagem: `Atenção: O ${isHoras ? 'horímetro' : 'KM'} informado (${formatarNumeroBR(novoNum)} ${unidade}) é menor que o atual da frota (${formatarNumeroBR(anteriorNum)} ${unidade}). Ele será salvo apenas no histórico desta O.S.`,
      diferenca: dif,
      valorNumerico: novoNum
    };
  }

  if (novoNum > anteriorNum) {
    const dif = novoNum - anteriorNum;
    if (anteriorNum > 100 && dif > limiteAviso) {
      return {
        valido: true,
        retrocedeu: false,
        bloqueado: false,
        aviso: true,
        mensagem: `Atenção: Salto elevado de +${formatarNumeroBR(dif)} ${unidade} em relação ao atual (${formatarNumeroBR(anteriorNum)} ${unidade}). Verifique se a leitura no painel está correta.`,
        diferenca: dif,
        valorNumerico: novoNum
      };
    }
  }

  return {
    valido: true,
    retrocedeu: false,
    bloqueado: false,
    mensagem: '',
    diferenca: novoNum - anteriorNum,
    valorNumerico: novoNum
  };
};
