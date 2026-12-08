/**
 * Validação matemática real (Módulo 11) e conciliação soberana por Raiz de CNPJ.
 * Evita falsos positivos com telefones (11 dígitos), CEPs e Inscrições Estaduais.
 */

export const DOCS_EMPRESA_IGNORAR = new Set([
  '04203722000191',
  '042033722000191',
  '04203372291',
  '04203722',
  '04203372'
]);

export const apenasDigitos = (val) => String(val || '').replace(/\D/g, '');

export function validarCpf(valor) {
  const cpf = apenasDigitos(valor);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;

  let soma = 0;
  for (let i = 0; i < 9; i++) {
    soma += Number(cpf[i]) * (10 - i);
  }
  let dig1 = (soma * 10) % 11;
  if (dig1 === 10) dig1 = 0;
  if (dig1 !== Number(cpf[9])) return false;

  soma = 0;
  for (let i = 0; i < 10; i++) {
    soma += Number(cpf[i]) * (11 - i);
  }
  let dig2 = (soma * 10) % 11;
  if (dig2 === 10) dig2 = 0;
  return dig2 === Number(cpf[10]);
}

export function validarCnpj(valor) {
  let cnpj = apenasDigitos(valor);
  if (cnpj.length === 13) {
    cnpj = cnpj.padStart(14, '0');
  }
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;

  const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  let soma1 = 0;
  for (let i = 0; i < 12; i++) {
    soma1 += Number(cnpj[i]) * pesos1[i];
  }
  const resto1 = soma1 % 11;
  const dig1 = resto1 < 2 ? 0 : 11 - resto1;
  if (dig1 !== Number(cnpj[12])) return false;

  let soma2 = 0;
  for (let i = 0; i < 13; i++) {
    soma2 += Number(cnpj[i]) * pesos2[i];
  }
  const resto2 = soma2 % 11;
  const dig2 = resto2 < 2 ? 0 : 11 - resto2;
  return dig2 === Number(cnpj[13]);
}

export function validarCpfCnpj(valor) {
  const d = apenasDigitos(valor);
  if (d.length === 14 && validarCnpj(d)) {
    return { valido: true, tipo: 'CNPJ', digitos: d };
  }
  if (d.length === 13 && validarCnpj(d.padStart(14, '0'))) {
    return { valido: true, tipo: 'CNPJ', digitos: d.padStart(14, '0') };
  }
  if (d.length === 11 && validarCpf(d)) {
    return { valido: true, tipo: 'CPF', digitos: d };
  }
  return { valido: false, tipo: null, digitos: d };
}

export function obterRaizCnpj(val) {
  if (!val) return '';
  const str = String(val).trim();
  if (str.includes('/')) {
    const antesDaBarra = apenasDigitos(str.split('/')[0]);
    if (antesDaBarra.length >= 7 && antesDaBarra.length <= 8) {
      return antesDaBarra.padStart(8, '0');
    }
  }
  const d = apenasDigitos(str);
  if (d.length === 14) return d.substring(0, 8);
  if (d.length === 13) return d.padStart(14, '0').substring(0, 8);
  if (d.length === 8) return d;
  return '';
}

export function ehDocumentoProprioEmpresa(doc) {
  const d = apenasDigitos(doc);
  if (!d) return false;
  if (DOCS_EMPRESA_IGNORAR.has(d)) return true;
  if (d.length === 14 && DOCS_EMPRESA_IGNORAR.has(d.substring(0, 8))) return true;
  if (d.length === 13 && DOCS_EMPRESA_IGNORAR.has(d.padStart(14, '0').substring(0, 8))) return true;
  return false;
}

export function extrairDocumentosValidosDoTexto(texto, docEsperado = '') {
  if (!texto) return [];
  const candidatos = [];

  const regexCnpjFlexivel = /\b\d{2}\s*\.?\s*\d{3}\s*\.?\s*\d{3}\s*[\/\\]\s*\d{4}\s*-\s*\d{2}\b/g;
  const regexCpfFormatado = /\b\d{3}\s*\.?\s*\d{3}\s*\.?\s*\d{3}\s*-\s*\d{2}\b/g;
  (texto.match(regexCnpjFlexivel) || []).forEach(m => candidatos.push(m));
  (texto.match(regexCpfFormatado) || []).forEach(m => candidatos.push(m));

  const regexComLabel = /(?:CNPJ|CPF|C\.P\.F|C\.N\.P\.J)[\s.:ºo\-\/]*([\d.\-\/\s]{11,22})/gi;
  let matchLabel;
  while ((matchLabel = regexComLabel.exec(texto)) !== null) {
    candidatos.push(matchLabel[1]);
  }

  const regexNumerosPuros = /\b\d{14}\b|\b\d{11}\b/g;
  (texto.match(regexNumerosPuros) || []).forEach(m => candidatos.push(m));

  const validos = [];
  for (const cand of candidatos) {
    const res = validarCpfCnpj(cand);
    if (res.valido) {
      validos.push(res.digitos);
    }
  }

  const unicos = [...new Set(validos)];
  const raizEsp = obterRaizCnpj(docEsperado);
  const limpoEsperado = apenasDigitos(docEsperado);

  const filtrados = unicos.filter(d => {
    if (raizEsp && obterRaizCnpj(d) === raizEsp) return true;
    if (limpoEsperado && d === limpoEsperado) return true;
    return !ehDocumentoProprioEmpresa(d);
  });

  return filtrados.length > 0 ? filtrados : unicos;
}

/**
 * Validação soberana de fornecedor: compara por Raiz de 8 dígitos (CNPJ) ou CPF exato.
 * Ignora divergência de Nome Fantasia / Razão Social quando o CNPJ/Raiz confere.
 */
export function conferirDocumentoFornecedor(docEsperadoRaw, docDetectadoRaw) {
  const esperadoCheck = validarCpfCnpj(docEsperadoRaw);
  const detectadoCheck = validarCpfCnpj(docDetectadoRaw);

  if (!esperadoCheck.valido) {
    return { compativel: true, motivo: 'Fornecedor sem CNPJ/CPF válido cadastrado para comparação.' };
  }
  if (!detectadoCheck.valido) {
    return { compativel: true, motivo: 'Documento sem CNPJ/CPF válido identificado para confronto.' };
  }
  if (ehDocumentoProprioEmpresa(detectadoCheck.digitos) && detectadoCheck.digitos !== esperadoCheck.digitos) {
    return { compativel: true, motivo: 'Documento detectado pertence à empresa compradora e foi ignorado.' };
  }

  if (esperadoCheck.tipo === 'CPF' || detectadoCheck.tipo === 'CPF') {
    const ok = esperadoCheck.digitos === detectadoCheck.digitos;
    return {
      compativel: ok,
      motivo: ok ? 'CPF confere exatamente.' : 'CPF divergente do fornecedor selecionado.'
    };
  }

  const raizEsp = obterRaizCnpj(esperadoCheck.digitos);
  const raizDet = obterRaizCnpj(detectadoCheck.digitos);
  const ok = Boolean(raizEsp && raizDet && raizEsp === raizDet);
  return {
    compativel: ok,
    motivo: ok
      ? 'Raiz de CNPJ (8 dígitos) compatível com o fornecedor cadastrado.'
      : 'Raiz de CNPJ divergente do fornecedor selecionado.'
  };
}

