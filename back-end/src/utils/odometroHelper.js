/**
 * Utilitário Canônico de Validação e Conversão de Odômetro (KM) e Horímetro (Horas)
 * Back-end - Suporta padrão brasileiro (PT-BR) e padrão numérico decimal técnico.
 */

/**
 * Normaliza placa ou identificador de equipamento (remove hífens, espaços e caracteres especiais).
 * Ex: "ABC-1234" -> "ABC1234", "tra-001" -> "TRA001"
 * @param {any} valor
 * @returns {string}
 */
export function normalizarIdentificadorFrota(valor) {
  if (!valor) return '';
  return String(valor).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Busca um veículo em frota_veiculos comparando a placa de forma normalizada (com ou sem hífen/espaço).
 * @param {object} conn - Conexão ou transação do banco (db ou tx)
 * @param {string} placaRef - Placa ou código informado
 * @returns {Promise<object|null>}
 */
export async function buscarVeiculoPorPlacaNormalizada(conn, placaRef) {
  const norm = normalizarIdentificadorFrota(placaRef);
  if (!norm || !conn) return null;

  let vRow = await conn.get(
    `SELECT * FROM frota_veiculos WHERE REPLACE(REPLACE(UPPER(TRIM(placa)), '-', ''), ' ', '') = ?`,
    [norm]
  );

  if (!vRow) {
    const allRows = await conn.all(`SELECT * FROM frota_veiculos`);
    vRow = (allRows || []).find(r => normalizarIdentificadorFrota(r.placa) === norm) || null;
  }

  return vRow || null;
}

/**
 * Converte entradas de KM / Horímetro para Number puro de forma segura.
 * Retorna null para valores nulos, vazios, inválidos ou NaN.
 * @param {any} valor - Valor de entrada (string, number, etc.)
 * @param {boolean} aceitarZero - Se true, permite 0 (usado para kmRodado). Se false, exige > 0.
 * @returns {number|null}
 */
export function parseOdometroNumero(valor, aceitarZero = false) {
  if (valor === null || valor === undefined) return null;
  
  if (typeof valor === 'number') {
    if (isNaN(valor) || !isFinite(valor)) return null;
    if (valor < 0) return null;
    if (!aceitarZero && valor === 0) return null;
    return valor;
  }

  let str = String(valor).trim();
  if (!str || str.toUpperCase() === 'NAN') return null;

  // Remove caracteres de texto/unidade (ex: 'km', 'h', 'hrs', 'KM'), mantendo dígitos, pontos, vírgulas e sinal
  str = str.replace(/[^\d.,-]/g, '');
  if (!str || str === '-') return null;

  if (str.includes(',')) {
    // Padrão brasileiro: a vírgula é o separador decimal inequívoco.
    // Todos os pontos que antecedem a vírgula são separadores de milhar e devem ser removidos.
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
}

/**
 * Validação de Salto Absurdo de Odômetro:
 * Detecta aumentos desproporcionais ou causados por falta de vírgula (ex: 630.623 vira 6.306.234).
 * Só aciona se ultimoKmValido > 100 para não travar correção de registros 1 ou 0.
 * 
 * @param {number} novoKm - Novo odômetro informado
 * @param {number} ultimoKmValido - Último odômetro conhecido
 * @param {boolean} isMaquina - Se true, usa limite de horas (1.000 h). Se false, km (50.000 km).
 * @returns {{ bloqueado: boolean, mensagem?: string, diferenca?: number }}
 */
export function validarSaltoAbsurdoOdometro(novoKm, ultimoKmValido, isMaquina = false) {
  const nKm = typeof novoKm === 'number' ? novoKm : parseOdometroNumero(novoKm);
  const uKm = typeof ultimoKmValido === 'number' ? ultimoKmValido : parseOdometroNumero(ultimoKmValido);

  if (!nKm || !uKm || uKm <= 100) {
    return { bloqueado: false };
  }

  const limiteSalto = isMaquina ? 1000 : 50000;
  const diferenca = nKm - uKm;

  // Dispara se a diferença exceder o limite OU se for >= 5x o valor anterior
  if (diferenca > limiteSalto || nKm >= (uKm * 5)) {
    const unidade = isMaquina ? 'horas' : 'km';
    return {
      bloqueado: true,
      diferenca,
      limiteSalto,
      mensagem: `Atenção: O odômetro/horímetro informado (${nKm.toLocaleString('pt-BR')} ${unidade}) representa um salto de ${Math.round(diferenca).toLocaleString('pt-BR')} ${unidade} em relação ao último registro (${uKm.toLocaleString('pt-BR')} ${unidade}). Verifique se não houve falta de vírgula decimal (ex: o dígito vermelho foi digitado junto) ou confirmação consciente do lançamento.`
    };
  }

  return { bloqueado: false };
}
