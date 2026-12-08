import React, { useState, useRef, useMemo } from 'react';
import {
  X,
  UploadCloud,
  FileText,
  Image as ImageIcon,
  Loader2,
  FileCheck2,
  Trash2,
  Building2,
  ShieldAlert,
  Sparkles,
  Info,
  AlertTriangle,
  CheckCircle2,
  ArrowLeft,
  Check
} from 'lucide-react';
import {
  parseQuantidadePorUnidade,
  sanitizarTextoQuantidade
} from '../../../../utils/classificadorUnidades';
import { obterOpcoesEmbalagem } from '../../../../utils/cotacoesHelper';
import styles from './AssistenteIAOrcamento.module.css';

const parseNumeroFlexivel = (valor) => {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  if (valor === undefined || valor === null) return 0;
  const limpo = String(valor)
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .replace(/[^\d.,]/g, '');
  if (!limpo) return 0;

  const temVirgula = limpo.includes(',');
  const temPonto = limpo.includes('.');
  if (temVirgula && temPonto) {
    const ultimaVirgula = limpo.lastIndexOf(',');
    const ultimoPonto = limpo.lastIndexOf('.');
    const norm = ultimaVirgula > ultimoPonto
      ? limpo.replace(/\./g, '').replace(',', '.')
      : limpo.replace(/,/g, '');
    const num = Number(norm);
    return Number.isFinite(num) ? num : 0;
  }

  if (temVirgula) {
    const numVirgulas = (limpo.match(/,/g) || []).length;
    const norm = numVirgulas > 1 ? limpo.replace(/,/g, '') : limpo.replace(',', '.');
    const num = Number(norm);
    return Number.isFinite(num) ? num : 0;
  }

  if (temPonto) {
    const numPontos = (limpo.match(/\./g) || []).length;
    const norm = numPontos > 1 ? limpo.replace(/\./g, '') : limpo;
    const num = Number(norm);
    return Number.isFinite(num) ? num : 0;
  }

  const num = Number(limpo);
  return Number.isFinite(num) ? num : 0;
};

const apenasDigitos = (val) => String(val || '').replace(/\D/g, '');

const formatarMoeda = (val) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(val) || 0);

const validarCpf = (valor) => {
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
};

const validarCnpj = (valor) => {
  let cnpj = apenasDigitos(valor);
  if (cnpj.length === 13) cnpj = cnpj.padStart(14, '0');
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;

  const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  let soma1 = 0;
  for (let i = 0; i < 12; i++) soma1 += Number(cnpj[i]) * pesos1[i];
  const resto1 = soma1 % 11;
  const dig1 = resto1 < 2 ? 0 : 11 - resto1;
  if (dig1 !== Number(cnpj[12])) return false;

  let soma2 = 0;
  for (let i = 0; i < 13; i++) soma2 += Number(cnpj[i]) * pesos2[i];
  const resto2 = soma2 % 11;
  const dig2 = resto2 < 2 ? 0 : 11 - resto2;
  return dig2 === Number(cnpj[13]);
};

const validarCpfCnpj = (valor) => {
  const d = apenasDigitos(valor);
  if (d.length === 14 && validarCnpj(d)) return { valido: true, tipo: 'CNPJ', digitos: d };
  if (d.length === 13 && validarCnpj(d.padStart(14, '0'))) return { valido: true, tipo: 'CNPJ', digitos: d.padStart(14, '0') };
  if (d.length === 11 && validarCpf(d)) return { valido: true, tipo: 'CPF', digitos: d };
  return { valido: false, tipo: null, digitos: d };
};

const formatarCnpjCpf = (val) => {
  const d = apenasDigitos(val);
  if (d.length === 14) {
    return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  }
  if (d.length === 11) {
    return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  }
  return val || '';
};

const formatarRaizCnpj = (raiz8) => {
  const d = apenasDigitos(raiz8);
  if (d.length === 8) {
    return d.replace(/^(\d{2})(\d{3})(\d{3})$/, '$1.$2.$3');
  }
  return d;
};

const obterRaizCnpj = (val) => {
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
};

const DOCS_EMPRESA_IGNORAR = new Set([
  '04203722000191',
  '042033722000191',
  '04203372291',
  '04203722',
  '04203372'
]);

const ehDocumentoProprioEmpresa = (doc) => {
  const d = apenasDigitos(doc);
  if (!d) return false;
  if (DOCS_EMPRESA_IGNORAR.has(d)) return true;
  if (d.length === 14 && DOCS_EMPRESA_IGNORAR.has(d.substring(0, 8))) return true;
  if (d.length === 13 && DOCS_EMPRESA_IGNORAR.has(d.padStart(14, '0').substring(0, 8))) return true;
  return false;
};

const extrairDocumentosValidosDoTexto = (texto, docEsperado = '') => {
  if (!texto) return [];
  const candidatos = [];

  const regexCnpjFlexivel = /\b\d{2}\s*\.?\s*\d{3}\s*\.?\s*\d{3}\s*[/\\]\s*\d{4}\s*-\s*\d{2}\b/g;
  const regexCpfFormatado = /\b\d{3}\s*\.?\s*\d{3}\s*\.?\s*\d{3}\s*-\s*\d{2}\b/g;
  (texto.match(regexCnpjFlexivel) || []).forEach(m => candidatos.push(m));
  (texto.match(regexCpfFormatado) || []).forEach(m => candidatos.push(m));

  const regexComLabel = /(?:CNPJ|CPF|C\.P\.F|C\.N\.P\.J)[\s.:ºo\-/]*([\d.\-/\s]{11,22})/gi;
  let matchLabel;
  while ((matchLabel = regexComLabel.exec(texto)) !== null) {
    candidatos.push(matchLabel[1]);
  }

  const regexNumerosPuros = /\b\d{14}\b|\b\d{11}\b/g;
  (texto.match(regexNumerosPuros) || []).forEach(m => candidatos.push(m));

  const validos = [];
  for (const cand of candidatos) {
    const check = validarCpfCnpj(cand);
    if (check.valido) validos.push(check.digitos);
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
};

// Alterar para true ao ativar plano pago do Gemini Pro
const EXIBIR_OPCAO_GEMINI_PRO = false;

const AssistenteIAOrcamento = ({
  isOpen,
  onClose,
  reqId,
  fornId,
  fornNome,
  fornCnpj,
  tipo,
  itensRequisicao,
  onTextSaved,
  onPrecosExtraidos
}) => {
  const [file, setFile] = useState(null);
  const [textoColado, setTextoColado] = useState('');
  const [modoTextoManual, setModoTextoManual] = useState(false);
  const [usarPro, setUsarPro] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Fase 2: Controle de etapa ('upload' -> 'revisao') e Grade de Conferência Rápida
  const [etapa, setEtapa] = useState('upload');
  const [itensRevisao, setItensRevisao] = useState([]);
  const [metaRevisao, setMetaRevisao] = useState({
    fornecedorDetectado: '',
    cnpjDetectado: '',
    cotacaoInformal: false,
    divergenciaForcada: false,
    valorFrete: 0,
    tipoFrete: '',
    tipoDescontoGeral: 'percentual',
    valorDescontoGeral: '',
    totalGeralPdf: 0,
    textoOriginalExtraido: ''
  });

  const [alertaDivergencia, setAlertaDivergencia] = useState({ aberto: false, dadosPendentes: null });
  const fileInputRef = useRef(null);

  React.useEffect(() => {
    if (isOpen) {
      setFile(null);
      setTextoColado('');
      setModoTextoManual(false);
      setUsarPro(false);
      setIsProcessing(false);
      setEtapa('upload');
      setItensRevisao([]);
      setMetaRevisao({
        fornecedorDetectado: '',
        cnpjDetectado: '',
        cotacaoInformal: false,
        divergenciaForcada: false,
        valorFrete: 0,
        tipoFrete: '',
        tipoDescontoGeral: 'percentual',
        valorDescontoGeral: '',
        totalGeralPdf: 0,
        textoOriginalExtraido: ''
      });
      setAlertaDivergencia({ aberto: false, dadosPendentes: null });
    }
  }, [isOpen, fornId, reqId]);

  const docEsperadoCheck = useMemo(() => validarCpfCnpj(fornCnpj), [fornCnpj]);
  const docEsperado = apenasDigitos(fornCnpj);
  const raizEsperada = useMemo(() => obterRaizCnpj(fornCnpj), [fornCnpj]);
  const isCpf = docEsperado.length === 11 && !String(fornCnpj || '').includes('/');
  const isCnpj = Boolean(raizEsperada) && !isCpf;
  const tipoDocEsperado = isCpf ? 'CPF' : 'CNPJ';

  const docsNoTextoManual = useMemo(
    () => extrairDocumentosValidosDoTexto(textoColado, fornCnpj),
    [textoColado, fornCnpj]
  );

  const calcularLinhaRevisao = (item) => {
    const qtdParsed = parseQuantidadePorUnidade(item.quantidadeCotada, item.unidadeRequisicao);
    const qtd = Number.isFinite(qtdParsed) ? qtdParsed : 0;
    const unit = parseNumeroFlexivel(item.valorUnitario);
    const base = Math.max(0, qtd * unit);
    const tipoDesc = item.tipoDesconto === 'valor' ? 'valor' : 'percentual';
    const descNum = Math.max(0, parseNumeroFlexivel(item.valorDescontoInput));
    const descPct = tipoDesc === 'percentual' ? Math.min(100, descNum) : 0;
    const descValor = tipoDesc === 'valor' ? descNum : 0;
    const produtosLiquido = Math.max(0, (base * (1 - descPct / 100)) - descValor);
    const descontoAbatido = Math.max(0, base - produtosLiquido);
    const ipi = Math.max(0, parseNumeroFlexivel(item.valorIpi));
    const st = Math.max(0, parseNumeroFlexivel(item.valorSt));
    const subtotal = produtosLiquido + ipi + st;
    return {
      qtd,
      unit,
      base,
      tipoDesc,
      descPct,
      descValor,
      produtosLiquido,
      descontoAbatido,
      ipi,
      st,
      subtotal
    };
  };

  const somaProdutosBrutosRevisao = useMemo(() => {
    return Number(
      itensRevisao
        .reduce((acc, item) => acc + calcularLinhaRevisao(item).base, 0)
        .toFixed(2)
    );
  }, [itensRevisao]);

  const somaDescontosItensRevisao = useMemo(() => {
    return Number(
      itensRevisao
        .reduce((acc, item) => acc + calcularLinhaRevisao(item).descontoAbatido, 0)
        .toFixed(2)
    );
  }, [itensRevisao]);

  const somaProdutosAposDescItemRevisao = useMemo(() => {
    return Number(Math.max(0, somaProdutosBrutosRevisao - somaDescontosItensRevisao).toFixed(2));
  }, [somaProdutosBrutosRevisao, somaDescontosItensRevisao]);

  const valorDescontoGeralCalculado = useMemo(() => {
    const valInput = Math.max(0, parseNumeroFlexivel(metaRevisao.valorDescontoGeral));
    if (valInput <= 0 || somaProdutosAposDescItemRevisao <= 0) return 0;
    if (metaRevisao.tipoDescontoGeral === 'valor') {
      return Number(Math.min(valInput, somaProdutosAposDescItemRevisao).toFixed(2));
    }
    const pct = Math.min(100, valInput);
    return Number((somaProdutosAposDescItemRevisao * (pct / 100)).toFixed(2));
  }, [metaRevisao.tipoDescontoGeral, metaRevisao.valorDescontoGeral, somaProdutosAposDescItemRevisao]);

  const somaProdutosRevisao = useMemo(() => {
    return Number(Math.max(0, somaProdutosAposDescItemRevisao - valorDescontoGeralCalculado).toFixed(2));
  }, [somaProdutosAposDescItemRevisao, valorDescontoGeralCalculado]);

  const somaImpostosRevisao = useMemo(() => {
    return Number(
      itensRevisao
        .reduce((acc, item) => acc + parseNumeroFlexivel(item.valorIpi) + parseNumeroFlexivel(item.valorSt), 0)
        .toFixed(2)
    );
  }, [itensRevisao]);

  const somaRecalculadaItens = useMemo(() => {
    const freteNum = parseNumeroFlexivel(metaRevisao.valorFrete);
    return Number((somaProdutosRevisao + somaImpostosRevisao + freteNum).toFixed(2));
  }, [somaProdutosRevisao, somaImpostosRevisao, metaRevisao.valorFrete]);

  const diferencaTotais = useMemo(() => {
    const totalPdf = Number(metaRevisao.totalGeralPdf) || 0;
    if (totalPdf <= 0) return 0;
    return Number((somaRecalculadaItens - totalPdf).toFixed(2));
  }, [somaRecalculadaItens, metaRevisao.totalGeralPdf]);

  const contagemVinculos = useMemo(() => {
    const mapa = {};
    itensRevisao.forEach(item => {
      if (item.itemIndex !== '' && item.itemIndex !== null && item.itemIndex !== undefined) {
        const chave = String(item.itemIndex);
        mapa[chave] = (mapa[chave] || 0) + 1;
      }
    });
    return mapa;
  }, [itensRevisao]);

  const confereDocumento = (doc) => {
    const check = validarCpfCnpj(doc);
    if (!docEsperado || !check.valido) return true;

    if (isCpf || check.tipo === 'CPF') {
      return check.digitos === docEsperado;
    }
    if (isCnpj && raizEsperada) {
      const raizDoc = obterRaizCnpj(check.digitos);
      return Boolean(raizDoc && raizDoc === raizEsperada);
    }
    return check.digitos === docEsperado;
  };

  if (!isOpen) return null;

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileSelection(e.dataTransfer.files[0]);
    }
  };

  const handleFileInput = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFileSelection(e.target.files[0]);
    }
  };

  const handleFileSelection = (selectedFile) => {
    if (tipo === 'pdf' && selectedFile.type !== 'application/pdf') {
      alert('Por favor, selecione um arquivo PDF.');
      return;
    }
    if (tipo === 'imagem' && !selectedFile.type.startsWith('image/')) {
      alert('Por favor, selecione um arquivo de imagem (PNG, JPG, etc).');
      return;
    }
    setFile(selectedFile);
    setModoTextoManual(false);
  };

  const clearFile = () => {
    setFile(null);
    setTextoColado('');
    setEtapa('upload');
    setItensRevisao([]);
    setAlertaDivergencia({ aberto: false, dadosPendentes: null });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const prepararTelaRevisao = (dadosBrutos, docDetectadoFinal, textoOriginalExtraido, divergenciaForcada = false) => {
    const itensExtraidos = dadosBrutos?.itens || (Array.isArray(dadosBrutos) ? dadosBrutos : []);
    const prazoPadrao = Number.isFinite(Number(dadosBrutos?.prazoEntregaDias))
      ? Number(dadosBrutos.prazoEntregaDias)
      : 2;

    const normalizar = (itensExtraidos || []).map((item, idx) => {
      let reqIdxMatch = -1;
      if (Array.isArray(itensRequisicao) && itensRequisicao.length > 0) {
        reqIdxMatch = itensRequisicao.findIndex(r =>
          item.codigo && r.codigo && String(r.codigo).trim().toUpperCase() === String(item.codigo).trim().toUpperCase()
        );
        if (reqIdxMatch === -1 && item.itemIndex !== undefined && item.itemIndex !== null) {
          const idxNum = Number(item.itemIndex);
          if (Number.isInteger(idxNum) && idxNum >= 0 && idxNum < itensRequisicao.length) {
            reqIdxMatch = idxNum;
          }
        }
        if (reqIdxMatch === -1 && idx < itensRequisicao.length) {
          reqIdxMatch = idx;
        }
      }
      const reqMatch = reqIdxMatch >= 0 ? itensRequisicao[reqIdxMatch] : null;

      const qtdCotada = item.quantidadeCotada !== undefined && item.quantidadeCotada !== null
        ? (Number(item.quantidadeCotada) || 0)
        : (Number(item.quantidade) || Number(reqMatch?.quantidade) || 0);
      const valorUnit = item.valorUnitario !== undefined && item.valorUnitario !== null
        ? (Number(item.valorUnitario) || 0)
        : 0;
      const tipoUnidade = item.tipoUnidade || 'Unidade';
      const qtdPacote = Number(item.quantidadePacote) > 0 ? Number(item.quantidadePacote) : 1;
      const previsaoDias = item.previsaoDias !== undefined && item.previsaoDias !== null
        ? (Number(item.previsaoDias) || 0)
        : prazoPadrao;

      const tipoDescItemRaw = String(item.tipoDesconto || '').trim().toLowerCase();
      const descPctItem = Math.max(0, Math.min(100, Number(item.desconto) || 0));
      const descValItem = Math.max(0, Number(item.valorDesconto) || 0);
      const tipoDescItemFinal = tipoDescItemRaw === 'valor' || (descValItem > 0 && descPctItem === 0)
        ? 'valor'
        : 'percentual';
      const valDescExibicao = tipoDescItemFinal === 'valor' ? descValItem : descPctItem;

      return {
        _rowKey: `${item.codigo || 'IT'}_${idx}`,
        itemIndex: reqIdxMatch >= 0 ? reqIdxMatch : (item.itemIndex ?? ''),
        codigo: reqMatch?.codigo || item.codigo || '',
        descricao: reqMatch?.descricao || item.descricao || '',
        descricaoRequisicao: reqMatch?.descricao || item.descricao || '',
        unidadeRequisicao: reqMatch?.unidade || 'UN',
        quantidadeRequisitada: Number(reqMatch?.quantidade) || 0,
        codigoFornecedor: item.codigoFornecedor || item.codigo_fornecedor || '',
        descricaoFornecedor: item.descricaoFornecedor || item.descricao_fornecedor || item.descricaoOriginal || item.descricao || '',
        quantidadeCotada: qtdCotada,
        tipoUnidade,
        quantidadePacote: qtdPacote,
        valorUnitario: valorUnit,
        tipoDesconto: tipoDescItemFinal,
        valorDescontoInput: valDescExibicao > 0 ? String(valDescExibicao) : '',
        valorIpi: Number(item.valorIpi) || 0,
        valorSt: Number(item.valorSt) || 0,
        valorTotalOriginalDoc: Number(item.valorTotal) || 0,
        marca: item.marca || '',
        previsaoDias,
        confianca: item.confianca !== undefined && item.confianca !== null ? Number(item.confianca) : 100,
        alerta: item.alerta || (valorUnit <= 0 ? 'PRECO_NAO_INFORMADO' : null),
        conferenciaLinha: item.conferenciaLinha || null
      };
    });

    const tipoDescGeralBruto = String(dadosBrutos?.tipoDescontoGeral || '').trim().toLowerCase();
    const descGeralPctBruto = Math.max(0, Math.min(100, Number(dadosBrutos?.descontoGeral) || 0));
    const descGeralValorBruto = Math.max(0, Number(dadosBrutos?.valorDescontoGeral) || 0);
    const tipoDescGeralNorm = tipoDescGeralBruto === 'valor' || (descGeralValorBruto > 0 && descGeralPctBruto === 0)
      ? 'valor'
      : 'percentual';
    const valDescGeralExib = tipoDescGeralNorm === 'valor' ? descGeralValorBruto : descGeralPctBruto;

    setItensRevisao(normalizar);
    setMetaRevisao({
      fornecedorDetectado: dadosBrutos?.fornecedor || '',
      cnpjDetectado: docDetectadoFinal || '',
      cotacaoInformal: !docDetectadoFinal,
      divergenciaForcada,
      valorFrete: Number(dadosBrutos?.valorFrete) || 0,
      tipoFrete: dadosBrutos?.tipoFrete || '',
      tipoDescontoGeral: tipoDescGeralNorm,
      valorDescontoGeral: valDescGeralExib > 0 ? String(valDescGeralExib) : '',
      totalGeralPdf: Number(dadosBrutos?.valorTotalGeral) || 0,
      textoOriginalExtraido
    });
    setEtapa('revisao');
  };

  const handleProcessarIA = async () => {
    if (modoTextoManual) {
      if (!textoColado.trim()) return;
    } else if (!file) {
      return;
    }

    setIsProcessing(true);

    try {
      let response;

      if (modoTextoManual) {
        if (onTextSaved) {
          onTextSaved(reqId, fornId, textoColado);
        }
        response = await fetch('/api/ia-orcamento/texto', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            texto: textoColado,
            fornId,
            reqId,
            itensRequisicao,
            fornEsperado: { nome: fornNome, cnpj: fornCnpj },
            usarPro
          })
        });
      } else {
        const formData = new FormData();
        formData.append('documento', file);
        formData.append('tipoDocumento', tipo === 'imagem' ? 'imagem' : 'pdf');
        formData.append('fornId', fornId || '');
        formData.append('reqId', reqId || '');
        formData.append('usarPro', String(usarPro));
        formData.append('fornEsperado', JSON.stringify({ nome: fornNome, cnpj: fornCnpj }));
        if (itensRequisicao) {
          formData.append('itensRequisicao', JSON.stringify(itensRequisicao));
        }

        response = await fetch('/api/ia-orcamento/upload', {
          method: 'POST',
          body: formData
        });
      }

      const responseText = await response.text();
      let data = {};
      try {
        data = JSON.parse(responseText);
      } catch {
        data = { erro: 'O servidor não retornou um formato JSON válido.' };
      }

      if (response.ok) {
        const dadosBrutos = data.dados || {};
        const textoOriginalExtraido = dadosBrutos.textoOriginalExtraido || textoColado || '';
        const docIA = dadosBrutos.cnpjEmitente || dadosBrutos.cnpj || '';
        const checkIA = validarCpfCnpj(docIA);
        const nomeIA = dadosBrutos.fornecedor;

        let docDetectadoFinal = checkIA.valido && !ehDocumentoProprioEmpresa(checkIA.digitos)
          ? checkIA.digitos
          : '';

        if (!docDetectadoFinal && modoTextoManual && docsNoTextoManual.length > 0) {
          docDetectadoFinal = docsNoTextoManual[0];
        }

        let ehOutroFornecedor = false;
        if (docEsperadoCheck.valido && docDetectadoFinal) {
          const checkBackend = data.validacaoDocumento;
          if (checkBackend && checkBackend.compativel === false) {
            ehOutroFornecedor = true;
          } else if (!confereDocumento(docDetectadoFinal)) {
            ehOutroFornecedor = true;
          }
        }

        if (ehOutroFornecedor) {
          setIsProcessing(false);
          const rotuloEsperado = isCpf ? 'CPF' : 'CNPJ';
          const rotuloDetectado = docDetectadoFinal.length === 11 ? 'CPF' : 'CNPJ';
          setAlertaDivergencia({
            aberto: true,
            fornNome,
            fornDoc: formatarCnpjCpf(fornCnpj),
            rotuloEsperado,
            nomeDetectado: nomeIA || 'Fornecedor identificado no documento',
            docDetectado: formatarCnpjCpf(docDetectadoFinal),
            rotuloDetectado,
            dadosPendentes: {
              dadosBrutos,
              docDetectadoFinal,
              textoOriginalExtraido
            }
          });
          return;
        }

        // Válvula de Escape 2 + Fase 2: Entra direto na Grade de Conferência Rápida
        prepararTelaRevisao(dadosBrutos, docDetectadoFinal, textoOriginalExtraido, false);
      } else {
        alert(`Erro na extração: ${data.erro || 'Falha ao conectar com a API.'}`);
      }
    } catch (error) {
      console.error('Erro no processamento da IA:', error);
      alert('Erro ao tentar comunicar com o servidor da IA.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Válvula de Escape 1: Nunca bloqueia; aplicar mesmo assim leva para a revisão editável
  const handleConfirmarDivergenciaMesmoAssim = () => {
    if (alertaDivergencia.dadosPendentes) {
      const { dadosBrutos, docDetectadoFinal, textoOriginalExtraido } = alertaDivergencia.dadosPendentes;
      prepararTelaRevisao(dadosBrutos, docDetectadoFinal, textoOriginalExtraido, true);
    }
    setAlertaDivergencia({ aberto: false, dadosPendentes: null });
  };

  const handleDescartarDivergencia = () => {
    setAlertaDivergencia({ aberto: false, dadosPendentes: null });
    clearFile();
  };

  const atualizarItemRevisao = (idx, campo, valor) => {
    setItensRevisao(prev =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const atualizado = { ...item, [campo]: valor };
        if (campo === 'valorUnitario' && parseNumeroFlexivel(valor) > 0 && atualizado.alerta === 'PRECO_NAO_INFORMADO') {
          atualizado.alerta = null;
        }
        return atualizado;
      })
    );
  };

  const reatribuirItemRequisicao = (idxLinha, novoReqIdxStr) => {
    setItensRevisao(prev =>
      prev.map((item, i) => {
        if (i !== idxLinha) return item;
        if (novoReqIdxStr === '' || novoReqIdxStr === null || novoReqIdxStr === undefined) {
          return {
            ...item,
            itemIndex: '',
            codigo: '',
            descricao: '',
            descricaoRequisicao: 'Sem vínculo (ignorar item)',
            unidadeRequisicao: 'UN',
            quantidadeRequisitada: 0
          };
        }
        const novoIdx = Number(novoReqIdxStr);
        const reqAlvo = Array.isArray(itensRequisicao) ? itensRequisicao[novoIdx] : null;
        if (!reqAlvo) return item;
        return {
          ...item,
          itemIndex: novoIdx,
          codigo: reqAlvo.codigo || '',
          descricao: reqAlvo.descricao || '',
          descricaoRequisicao: reqAlvo.descricao || '',
          unidadeRequisicao: reqAlvo.unidade || 'UN',
          quantidadeRequisitada: Number(reqAlvo.quantidade) || 0
        };
      })
    );
  };

  const handleConfirmarEAplicarRevisao = async () => {
    if (isSaving) return;

    const itensVinculados = itensRevisao.filter(
      item =>
        (item.itemIndex !== '' && item.itemIndex !== null && item.itemIndex !== undefined) ||
        Boolean(String(item.codigo || '').trim())
    );

    const itensComPrecoEDuplicado = itensVinculados.filter(item => {
      const unit = parseNumeroFlexivel(item.valorUnitario);
      return unit > 0 && item.itemIndex !== '' && (contagemVinculos[String(item.itemIndex)] || 0) > 1;
    });
    if (itensComPrecoEDuplicado.length > 0) {
      alert('Existem duas ou mais linhas com preço vinculadas ao mesmo item da requisição. Ajuste o vínculo ou defina "Sem vínculo" antes de confirmar.');
      return;
    }

    const itensProntos = itensVinculados.map(item => {
      const calc = calcularLinhaRevisao(item);
      const ipi = Number(calc.ipi.toFixed(2));
      const st = Number(calc.st.toFixed(2));
      const impostoLinha = Number((ipi + st).toFixed(2));
      const descPctFinal = calc.descPct > 0 ? Number(calc.descPct.toFixed(4)) : 0;
      const descValFinal = calc.descValor > 0 ? Number(calc.descValor.toFixed(2)) : 0;
      const temDescontoLinha = descPctFinal > 0 || descValFinal > 0;
      const total = Number(calc.subtotal.toFixed(2));
      return {
        vinculoExplicito: true,
        itemIndex: item.itemIndex,
        codigo: item.codigo,
        codigoFornecedor: item.codigoFornecedor ? String(item.codigoFornecedor).trim() : '',
        descricao: item.descricao,
        descricaoFornecedor: item.descricaoFornecedor,
        quantidadeCotada: calc.qtd,
        quantidade: calc.qtd,
        tipoUnidade: item.tipoUnidade || 'Unidade',
        quantidadePacote: Number(item.quantidadePacote) > 0 ? Number(item.quantidadePacote) : 1,
        valorUnitario: calc.unit,
        tipoDesconto: temDescontoLinha ? calc.tipoDesc : '',
        desconto: descPctFinal,
        valorDesconto: descValFinal,
        valorIpi: ipi,
        valorSt: st,
        valorImposto: impostoLinha,
        valorTotal: total,
        marca: item.marca || '',
        previsaoDias: Number(item.previsaoDias) || 0
      };
    });

    if (!itensProntos.some(i => i.valorUnitario > 0)) {
      alert('Nenhum item vinculado possui preço unitário maior que zero para aplicar nesta cotação.');
      return;
    }

    setIsSaving(true);
    try {
      const textoExtraido = tipo === 'pdf' ? (metaRevisao.textoOriginalExtraido || '') : '';
      const freteFinal = Number(parseNumeroFlexivel(metaRevisao.valorFrete).toFixed(2));
      const tipoDescGeralFinal = metaRevisao.tipoDescontoGeral === 'valor' ? 'valor' : 'percentual';
      const valDescGeralInput = Math.max(0, parseNumeroFlexivel(metaRevisao.valorDescontoGeral));
      const valDescGeralFinal = tipoDescGeralFinal === 'valor'
        ? Number(valDescGeralInput.toFixed(2))
        : Number(Math.min(100, valDescGeralInput).toFixed(4));
      if (onPrecosExtraidos) {
        // Gravação atômica única (itens + textosCotacoes + fretes_por_fornecedor + descontos_por_fornecedor) sem corrida entre PUTs
        await onPrecosExtraidos(reqId, fornId, itensProntos, textoExtraido, {
          valorFrete: freteFinal,
          tipoFrete: metaRevisao.tipoFrete || '',
          tipoDescontoGeral: valDescGeralFinal > 0 ? tipoDescGeralFinal : '',
          valorDescontoGeral: valDescGeralFinal
        });
      } else if (tipo === 'pdf' && onTextSaved && textoExtraido) {
        await onTextSaved(reqId, fornId, textoExtraido);
      }
      onClose();
    } catch (err) {
      alert(`Erro ao aplicar preços da cotação: ${err?.message || 'Verifique a conexão e tente novamente.'}`);
    } finally {
      setIsSaving(false);
    }
  };

  const getIcon = () => (tipo === 'pdf' ? <FileText size={20} /> : <ImageIcon size={20} />);
  const acceptAttr = tipo === 'pdf' ? 'application/pdf' : 'image/*';
  const podeProcessar = modoTextoManual ? Boolean(textoColado.trim()) : Boolean(file);

  const obterStatusVisualLinha = (item) => {
    const temVinculo = item.itemIndex !== '' && item.itemIndex !== null && item.itemIndex !== undefined;
    if (!temVinculo && !item.codigo) {
      return {
        classe: styles.badgeStatusZero,
        texto: 'Ignorado'
      };
    }

    if (temVinculo && (contagemVinculos[String(item.itemIndex)] || 0) > 1) {
      return {
        classe: styles.badgeStatusWarn,
        texto: 'Vínculo Duplicado'
      };
    }

    const calc = calcularLinhaRevisao(item);
    const unit = calc.unit;
    const subtotalAtual = Number(calc.subtotal.toFixed(2));

    if (unit <= 0 || item.alerta === 'NAO_ENCONTRADO' || item.alerta === 'PRECO_NAO_INFORMADO') {
      return {
        classe: styles.badgeStatusZero,
        texto: item.alerta === 'NAO_ENCONTRADO' ? 'Não Cotado' : 'Sem Preço'
      };
    }

    const totalPdfLinha = Number(item.valorTotalOriginalDoc) || 0;
    const matematicaBateu = totalPdfLinha <= 0 || Math.abs(subtotalAtual - totalPdfLinha) <= 0.15;
    const confiancaAlta = (Number(item.confianca) || 0) >= 75;

    if (matematicaBateu && confiancaAlta && item.alerta !== 'DIVERGENCIA_QTD' && item.alerta !== 'UNIDADE_DIFERENTE') {
      return {
        classe: styles.badgeStatusOk,
        texto: `OK (${item.confianca || 100}%)`
      };
    }

    return {
      classe: styles.badgeStatusWarn,
      texto: !matematicaBateu ? 'Conferir Valor' : 'Conferir'
    };
  };

  return (
    <div className={styles.modalOverlay} onClick={!isProcessing && !alertaDivergencia.aberto ? onClose : undefined}>
      <div
        className={`${styles.modalContent} ${etapa === 'revisao' ? styles.modalContentWide : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.header}>
          <h3>
            <Building2 size={22} color="var(--cor-destaque)" />
            {etapa === 'revisao'
              ? 'Conferência / Revisão da Proposta'
              : 'Assistente de Leitura de Propostas (IA)'}
          </h3>
          <button className={styles.closeBtn} onClick={onClose} disabled={isProcessing}>
            <X size={24} />
          </button>
        </div>

        <div className={`${styles.body} ${etapa === 'revisao' ? styles.bodyScrollable : ''}`}>
          <div>
            <p style={{ margin: '0 0 4px', fontWeight: 'bold', color: 'var(--cor-texto-principal)', fontSize: '1rem' }}>
              Fornecedor: {fornNome}
            </p>
            {fornCnpj && (
              <p style={{ margin: '0 0 8px', fontSize: '0.82rem', color: 'var(--cor-texto-secundario)', fontFamily: 'monospace' }}>
                {tipoDocEsperado} Cadastrado: <strong>{formatarCnpjCpf(fornCnpj)}</strong>
                {isCnpj && raizEsperada && (
                  <span style={{ marginLeft: '8px', color: 'var(--cor-destaque)', fontWeight: 700 }}>
                    (Raiz soberana: {formatarRaizCnpj(raizEsperada)}/*)
                  </span>
                )}
              </p>
            )}
            {etapa === 'upload' && (
              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--cor-texto-secundario)' }}>
                {tipo === 'pdf'
                  ? 'O PDF será analisado visualmente pela IA Multimodal (suporta propostas formais, escaneamentos e cotações informais sem CNPJ).'
                  : 'Envie a foto ou imagem da cotação para leitura visual e conferência antes de aplicar.'}
              </p>
            )}
          </div>

          {etapa === 'upload' && !isProcessing && (
            <>
              {tipo === 'pdf' && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setModoTextoManual(!modoTextoManual);
                      setAlertaDivergencia({ aberto: false, dadosPendentes: null });
                    }}
                    style={{
                      background: 'transparent',
                      border: '1px solid var(--cor-borda-cartao)',
                      borderRadius: '6px',
                      padding: '5px 10px',
                      fontSize: '0.78rem',
                      color: 'var(--cor-texto-secundario)',
                      cursor: 'pointer'
                    }}
                  >
                    {modoTextoManual ? 'Voltar para Envio de PDF' : 'Ou colar texto manualmente'}
                  </button>

                  {EXIBIR_OPCAO_GEMINI_PRO && (
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: 'var(--cor-texto-secundario)', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={usarPro}
                        onChange={(e) => setUsarPro(e.target.checked)}
                      />
                      <Sparkles size={13} color="var(--cor-destaque)" />
                      <span>Modo Alta Precisão (Gemini Pro)</span>
                    </label>
                  )}
                </div>
              )}

              {modoTextoManual ? (
                <div>
                  <p style={{ margin: '0 0 6px', fontSize: '0.82rem', color: 'var(--cor-texto-secundario)' }}>
                    Cole abaixo o texto da cotação recebida por e-mail ou WhatsApp:
                  </p>
                  <textarea
                    className={styles.textAreaPDF}
                    value={textoColado}
                    onChange={(e) => setTextoColado(e.target.value)}
                    placeholder="Cole os itens, valores e condições aqui..."
                    style={{
                      width: '100%',
                      height: '180px',
                      padding: '10px',
                      borderRadius: '8px',
                      border: '1px solid var(--cor-borda-cartao)',
                      background: 'var(--cor-fundo-secundario)',
                      color: 'var(--cor-texto-principal)',
                      resize: 'none',
                      fontSize: '0.8rem',
                      fontFamily: 'monospace'
                    }}
                  />
                </div>
              ) : !file ? (
                <div
                  className={styles.dropzone}
                  style={isDragging ? { background: 'var(--cor-fundo-sutil-forte)' } : undefined}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <UploadCloud size={44} color="var(--cor-destaque)" />
                  <p>Arraste e solte o {tipo === 'pdf' ? 'PDF' : 'arquivo'} aqui</p>
                  <span>ou clique para selecionar do computador</span>
                  <input
                    type="file"
                    accept={acceptAttr}
                    style={{ display: 'none' }}
                    ref={fileInputRef}
                    onChange={handleFileInput}
                  />
                </div>
              ) : (
                <div className={styles.fileInfo}>
                  <FileCheck2 size={24} color="var(--cor-sucesso)" />
                  <div className={styles.fileName}>{file.name}</div>
                  <button className={styles.removeFile} onClick={clearFile} title="Remover Arquivo">
                    <Trash2 size={18} />
                  </button>
                </div>
              )}
            </>
          )}

          {isProcessing && (
            <div className={styles.processingBox}>
              <Loader2 size={44} className="spin" />
              <div className={styles.processingText}>Analisando documento com IA Yamaservice...</div>
              <p style={{ fontSize: '0.85rem', color: 'var(--cor-texto-secundario)', margin: 0, textAlign: 'center' }}>
                Lendo layout visual da tabela, conferindo {tipoDocEsperado} pela raiz e preparando grade de revisão.<br />
                Por favor, aguarde alguns instantes.
              </p>
            </div>
          )}

          {/* Fase 2: Grade de Conferência Rápida (Human-in-the-Loop) */}
          {etapa === 'revisao' && !isProcessing && (
            <>
              {metaRevisao.cotacaoInformal && (
                <div className={styles.infoInformalBanner}>
                  <Info size={18} color="#3b82f6" style={{ flexShrink: 0 }} />
                  <span>
                    CNPJ não localizado no documento (cotação informal). Os itens extraídos foram liberados para conferência e ajuste manual abaixo.
                  </span>
                </div>
              )}

              {metaRevisao.divergenciaForcada && (
                <div className={styles.alertaDivergenciaSuaveBanner}>
                  <AlertTriangle size={18} color="var(--cor-destaque)" style={{ flexShrink: 0 }} />
                  <span>
                    Aplicação forçada pelo usuário: documento emitido por <strong>{metaRevisao.fornecedorDetectado || 'outro fornecedor'}</strong> ({formatarCnpjCpf(metaRevisao.cnpjDetectado)}). Revise os preços antes de confirmar.
                  </span>
                </div>
              )}

              <div className={styles.revisaoScrollWrapper}>
                <table className={styles.revisaoTabela}>
                  <thead>
                    <tr>
                      <th style={{ minWidth: '380px' }}>Item Requisitado vs Documento</th>
                      <th style={{ width: '86px' }}>Qtd. Cotada</th>
                      <th style={{ width: '185px' }}>Embalagem e Capacidade</th>
                      <th style={{ width: '112px' }}>Valor Unit. (R$)</th>
                      <th style={{ width: '132px' }}>Desc. Item</th>
                      <th style={{ width: '148px' }}>IPI / ST (R$)</th>
                      <th style={{ width: '118px', textAlign: 'right' }}>Subtotal</th>
                      <th style={{ width: '122px' }}>Marca</th>
                      <th style={{ width: '74px' }}>Prazo (d)</th>
                      <th style={{ width: '118px', textAlign: 'center' }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {itensRevisao.map((item, idx) => {
                      const calcLinha = calcularLinhaRevisao(item);
                      const subtotalLinha = calcLinha.subtotal;
                      const totalDocLinha = Number(item.valorTotalOriginalDoc) || 0;
                      const divergeDoc = totalDocLinha > 0 && Math.abs(subtotalLinha - totalDocLinha) > 0.15;
                      const statusVisual = obterStatusVisualLinha(item);
                      const ehVinculoDuplicado =
                        item.itemIndex !== '' &&
                        item.itemIndex !== null &&
                        item.itemIndex !== undefined &&
                        (contagemVinculos[String(item.itemIndex)] || 0) > 1;

                      return (
                        <tr key={item._rowKey}>
                          <td>
                            {Array.isArray(itensRequisicao) && itensRequisicao.length > 0 ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                                  <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--cor-texto-secundario)', whiteSpace: 'nowrap' }}>
                                    Req:
                                  </span>
                                  <select
                                    className={styles.revisaoSelect}
                                    style={{
                                      flex: 1,
                                      minWidth: 0,
                                      maxWidth: '100%',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      fontSize: '0.77rem',
                                      fontWeight: 700,
                                      padding: '4px 6px',
                                      borderColor: ehVinculoDuplicado ? 'var(--cor-erro)' : undefined
                                    }}
                                    title="Item da requisição vinculado a esta linha do PDF (altere caso a IA tenha trocado duas linhas)"
                                    value={item.itemIndex !== '' && item.itemIndex !== null && item.itemIndex !== undefined ? String(item.itemIndex) : ''}
                                    onChange={(e) => reatribuirItemRequisicao(idx, e.target.value)}
                                  >
                                    <option value="">Sem vínculo (ignorar esta linha)</option>
                                    {itensRequisicao.map((reqIt, rIdx) => (
                                      <option key={`${reqIt.codigo || 'IT'}_${rIdx}`} value={String(rIdx)}>
                                        {reqIt.codigo ? `[${reqIt.codigo}] ` : `#${rIdx + 1} `}
                                        {reqIt.descricao} ({reqIt.quantidade} {reqIt.unidade || 'UN'})
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>
                            ) : (
                              <div style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--cor-texto-principal)' }}>
                                {item.codigo ? `[${item.codigo}] ` : ''}{item.descricaoRequisicao || item.descricao}
                                {item.quantidadeRequisitada > 0 && (
                                  <span style={{ fontWeight: 500, fontSize: '0.73rem', color: 'var(--cor-texto-secundario)', marginLeft: '6px' }}>
                                    (Pedida: {item.quantidadeRequisitada} {item.unidadeRequisicao})
                                  </span>
                                )}
                              </div>
                            )}
                            <div className={styles.revisaoItemFornGrid}>
                              <div>
                                <span className={styles.revisaoFieldLabel}>Cód. Forn.</span>
                                <input
                                  type="text"
                                  className={styles.revisaoInput}
                                  style={{ fontSize: '0.77rem', padding: '4px 8px' }}
                                  placeholder="Ex: 4119-120-0602"
                                  value={item.codigoFornecedor || ''}
                                  onChange={(e) => atualizarItemRevisao(idx, 'codigoFornecedor', e.target.value)}
                                />
                              </div>
                              <div>
                                <span className={styles.revisaoFieldLabel}>Descrição do Fornecedor (PDF)</span>
                                <input
                                  type="text"
                                  className={styles.revisaoInput}
                                  style={{ fontSize: '0.77rem', padding: '4px 8px' }}
                                  placeholder="Descrição original do fornecedor..."
                                  value={item.descricaoFornecedor || ''}
                                  onChange={(e) => atualizarItemRevisao(idx, 'descricaoFornecedor', e.target.value)}
                                />
                              </div>
                            </div>
                          </td>

                          <td>
                            <input
                              type="text"
                              inputMode="decimal"
                              className={styles.revisaoInput}
                              value={item.quantidadeCotada}
                              onChange={(e) => atualizarItemRevisao(idx, 'quantidadeCotada', sanitizarTextoQuantidade(e.target.value))}
                            />
                          </td>

                          <td>
                            <div style={{ display: 'flex', gap: '4px', alignItems: 'center', minWidth: 0 }}>
                              <select
                                className={styles.revisaoSelect}
                                style={{
                                  flex: 1.4,
                                  minWidth: 0,
                                  maxWidth: '100%',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis'
                                }}
                                value={item.tipoUnidade || 'Unidade'}
                                onChange={(e) => atualizarItemRevisao(idx, 'tipoUnidade', e.target.value)}
                              >
                                {obterOpcoesEmbalagem(item.tipoUnidade || 'Unidade').map(t => (
                                  <option key={t} value={t}>{t}</option>
                                ))}
                              </select>
                              <input
                                type="number"
                                step="any"
                                min="1"
                                title="Capacidade interna por embalagem (ex: 20 para balde 20L, 1 para unidade)"
                                className={styles.revisaoInput}
                                style={{ width: '58px' }}
                                value={item.quantidadePacote}
                                onChange={(e) => atualizarItemRevisao(idx, 'quantidadePacote', e.target.value)}
                              />
                            </div>
                          </td>

                          <td>
                            <input
                              type="text"
                              inputMode="decimal"
                              className={styles.revisaoInput}
                              value={item.valorUnitario}
                              onChange={(e) => atualizarItemRevisao(idx, 'valorUnitario', sanitizarTextoQuantidade(e.target.value))}
                            />
                          </td>

                          <td>
                            <div className={styles.revisaoDescontoRow}>
                              <select
                                className={styles.revisaoSelect}
                                style={{ width: '54px', padding: '4px 3px', fontSize: '0.75rem', fontWeight: 700, flexShrink: 0 }}
                                title="Tipo do desconto específico deste item"
                                value={item.tipoDesconto || 'percentual'}
                                onChange={(e) => atualizarItemRevisao(idx, 'tipoDesconto', e.target.value)}
                              >
                                <option value="percentual">%</option>
                                <option value="valor">R$</option>
                              </select>
                              <input
                                type="text"
                                inputMode="decimal"
                                placeholder="0"
                                title={item.tipoDesconto === 'valor' ? 'Desconto em R$ nesta linha' : 'Desconto percentual (%) nesta linha'}
                                className={styles.revisaoInput}
                                style={{ padding: '4px 6px', fontSize: '0.78rem' }}
                                value={item.valorDescontoInput ?? ''}
                                onChange={(e) => atualizarItemRevisao(idx, 'valorDescontoInput', sanitizarTextoQuantidade(e.target.value))}
                              />
                            </div>
                            {calcLinha.descontoAbatido > 0 && (
                              <div className={styles.revisaoDescontoHint}>
                                -{formatarMoeda(calcLinha.descontoAbatido)}
                              </div>
                            )}
                          </td>

                          <td>
                            <div className={styles.revisaoImpostosGrid}>
                              <div className={styles.revisaoImpostoRow}>
                                <span className={styles.revisaoImpostoTag}>IPI:</span>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  title="Valor de IPI da linha (R$)"
                                  className={styles.revisaoInput}
                                  style={{ padding: '4px 7px', fontSize: '0.77rem' }}
                                  value={item.valorIpi}
                                  onChange={(e) => atualizarItemRevisao(idx, 'valorIpi', sanitizarTextoQuantidade(e.target.value))}
                                />
                              </div>
                              <div className={styles.revisaoImpostoRow}>
                                <span className={styles.revisaoImpostoTag}>ST:</span>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  title="Valor de ICMS-ST da linha (R$)"
                                  className={styles.revisaoInput}
                                  style={{ padding: '4px 7px', fontSize: '0.77rem' }}
                                  value={item.valorSt}
                                  onChange={(e) => atualizarItemRevisao(idx, 'valorSt', sanitizarTextoQuantidade(e.target.value))}
                                />
                              </div>
                            </div>
                          </td>

                          <td style={{ textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap' }}>
                            <div>{formatarMoeda(subtotalLinha)}</div>
                            {totalDocLinha > 0 && (
                              <div
                                style={{
                                  fontSize: '0.68rem',
                                  fontWeight: divergeDoc ? 700 : 500,
                                  color: divergeDoc ? 'var(--cor-erro)' : 'var(--cor-texto-secundario)',
                                  marginTop: '2px'
                                }}
                                title={divergeDoc ? 'Subtotal recalculado diverge do valor impresso no documento' : 'Valor impresso na proposta do fornecedor'}
                              >
                                Doc: {formatarMoeda(totalDocLinha)}{divergeDoc ? ' (!)' : ''}
                              </div>
                            )}
                          </td>

                          <td>
                            <input
                              type="text"
                              className={styles.revisaoInput}
                              placeholder="Marca"
                              value={item.marca}
                              onChange={(e) => atualizarItemRevisao(idx, 'marca', e.target.value)}
                            />
                          </td>

                          <td>
                            <input
                              type="number"
                              min="0"
                              className={styles.revisaoInput}
                              value={item.previsaoDias}
                              onChange={(e) => atualizarItemRevisao(idx, 'previsaoDias', e.target.value)}
                            />
                          </td>

                          <td style={{ textAlign: 'center' }}>
                            <span className={statusVisual.classe}>
                              {statusVisual.classe === styles.badgeStatusOk && <CheckCircle2 size={12} />}
                              {statusVisual.classe === styles.badgeStatusWarn && <AlertTriangle size={12} />}
                              {statusVisual.classe === styles.badgeStatusZero && <ShieldAlert size={12} />}
                              {statusVisual.texto}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className={styles.revisaoResumoTotais}>
                <div className={styles.revisaoTotaisGrupo}>
                  <div className={styles.revisaoTotalCard}>
                    <span>{somaDescontosItensRevisao > 0 ? 'Produtos Brutos' : 'Subtotal Produtos'}</span>
                    <strong>{formatarMoeda(somaProdutosBrutosRevisao)}</strong>
                  </div>
                  {somaDescontosItensRevisao > 0 && (
                    <div className={styles.revisaoTotalCard}>
                      <span>Desc. Itens</span>
                      <strong style={{ color: 'var(--cor-sucesso)' }}>-{formatarMoeda(somaDescontosItensRevisao)}</strong>
                    </div>
                  )}
                  <div className={styles.revisaoTotalCard}>
                    <span>Desconto Geral (% / R$)</span>
                    <div className={styles.revisaoFreteRow}>
                      <select
                        className={styles.revisaoSelect}
                        style={{ width: '58px', fontWeight: 700, padding: '4px 4px' }}
                        title="Modalidade do desconto geral da proposta (% ou R$)"
                        value={metaRevisao.tipoDescontoGeral || 'percentual'}
                        onChange={(e) => setMetaRevisao(prev => ({ ...prev, tipoDescontoGeral: e.target.value }))}
                      >
                        <option value="percentual">%</option>
                        <option value="valor">R$</option>
                      </select>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="0"
                        className={styles.revisaoInput}
                        style={{ width: '92px', fontWeight: 700, padding: '4px 7px' }}
                        value={metaRevisao.valorDescontoGeral}
                        onChange={(e) => setMetaRevisao(prev => ({ ...prev, valorDescontoGeral: sanitizarTextoQuantidade(e.target.value) }))}
                      />
                    </div>
                    {valorDescontoGeralCalculado > 0 && (
                      <div className={styles.revisaoDescontoHint}>
                        -{formatarMoeda(valorDescontoGeralCalculado)} nos produtos
                      </div>
                    )}
                  </div>
                  <div className={styles.revisaoTotalCard}>
                    <span>Impostos (IPI/ST)</span>
                    <strong style={{ color: somaImpostosRevisao > 0 ? 'var(--cor-destaque)' : undefined }}>
                      {formatarMoeda(somaImpostosRevisao)}
                    </strong>
                  </div>
                  <div className={styles.revisaoTotalCard}>
                    <span>Frete Destacado (R$ / Modalidade)</span>
                    <div className={styles.revisaoFreteRow}>
                      <input
                        type="text"
                        inputMode="decimal"
                        className={styles.revisaoInput}
                        style={{ width: '96px', fontWeight: 700, padding: '4px 7px' }}
                        value={metaRevisao.valorFrete}
                        onChange={(e) => setMetaRevisao(prev => ({ ...prev, valorFrete: sanitizarTextoQuantidade(e.target.value) }))}
                      />
                      <select
                        className={styles.revisaoSelect}
                        style={{ width: '88px', fontWeight: 700, padding: '4px 6px' }}
                        title="Modalidade de frete (CIF / FOB)"
                        value={metaRevisao.tipoFrete || ''}
                        onChange={(e) => setMetaRevisao(prev => ({ ...prev, tipoFrete: e.target.value }))}
                      >
                        <option value="">Tipo</option>
                        <option value="CIF">CIF</option>
                        <option value="FOB">FOB</option>
                      </select>
                    </div>
                  </div>
                  <div className={styles.revisaoTotalCard}>
                    <span>Total Geral lido do PDF</span>
                    <strong>{metaRevisao.totalGeralPdf > 0 ? formatarMoeda(metaRevisao.totalGeralPdf) : 'Não informado'}</strong>
                  </div>
                  <div className={styles.revisaoTotalCard}>
                    <span>Soma Recalculada (- Desc. + Imp. + Frete)</span>
                    <strong style={{ color: 'var(--cor-destaque)' }}>{formatarMoeda(somaRecalculadaItens)}</strong>
                  </div>
                </div>

                {metaRevisao.totalGeralPdf > 0 && (
                  <div>
                    {Math.abs(diferencaTotais) <= 0.15 ? (
                      <span className={styles.badgeStatusOk}>
                        <CheckCircle2 size={14} /> Totais Conferem
                      </span>
                    ) : (
                      <span className={styles.badgeStatusWarn}>
                        <AlertTriangle size={14} /> Diferença de {formatarMoeda(diferencaTotais)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {!isProcessing && (
          <div className={styles.footer}>
            {etapa === 'upload' ? (
              <>
                <button className={styles.btnCancel} onClick={onClose}>Cancelar</button>
                <button
                  className={styles.btnSubmit}
                  onClick={handleProcessarIA}
                  disabled={!podeProcessar}
                >
                  {getIcon()}
                  Extrair Preços com IA
                </button>
              </>
            ) : (
              <>
                <button className={styles.btnCancel} onClick={clearFile}>
                  Descartar
                </button>
                <button
                  className={styles.btnCancel}
                  onClick={() => setEtapa('upload')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <ArrowLeft size={15} /> Voltar
                </button>
                <button
                  className={styles.btnSubmit}
                  onClick={handleConfirmarEAplicarRevisao}
                  disabled={itensRevisao.length === 0 || isSaving}
                >
                  {isSaving ? <Loader2 size={18} className="spin" /> : <Check size={18} />}
                  {isSaving ? 'Salvando Cotações...' : 'Confirmar e Aplicar Preços'}
                </button>
              </>
            )}
          </div>
        )}

        {/* Válvula de Escape 1: Alerta NÃO é bloqueio — botão Aplicar Mesmo Assim sempre ativo */}
        {alertaDivergencia.aberto && (
          <div className={styles.modalDivergenciaOverlay}>
            <div className={styles.modalDivergenciaCard}>
              <div className={styles.alertaHeader}>
                <ShieldAlert size={24} color="var(--cor-erro)" />
                <h4>Atenção: Este PDF é de Outro Fornecedor!</h4>
              </div>
              <div className={styles.alertaCorpo}>
                <p>A raiz do documento lido diverge do fornecedor desta coluna:</p>
                <div className={styles.blocoComparacao}>
                  <div className={styles.cardEsperado}>
                    <span className={styles.tagOrigem}>Fornecedor Selecionado na Coluna</span>
                    <strong>{alertaDivergencia.fornNome}</strong>
                    <span>{alertaDivergencia.rotuloEsperado || 'Documento'}: {alertaDivergencia.fornDoc || 'Não cadastrado'}</span>
                  </div>
                  <div className={styles.cardDetectado}>
                    <span className={styles.tagDestino}>Fornecedor Identificado no PDF</span>
                    <strong>{alertaDivergencia.nomeDetectado}</strong>
                    <span>{alertaDivergencia.rotuloDetectado || 'Documento'}: {alertaDivergencia.docDetectado || 'Não identificado'}</span>
                  </div>
                </div>
                <p className={styles.textoPerigo}>
                  Aviso: Este alerta não impede a importação. Você pode escolher outro arquivo ou clicar em "Aplicar Mesmo Assim" para revisar e importar os preços nesta coluna.
                </p>
              </div>
              <div className={styles.alertaAcoes}>
                <button
                  type="button"
                  className={styles.btnDescartarAlerta}
                  onClick={handleDescartarDivergencia}
                >
                  Escolher Outro Arquivo
                </button>
                <button
                  type="button"
                  className={styles.btnForcarAplicacao}
                  onClick={handleConfirmarDivergenciaMesmoAssim}
                >
                  Aplicar Mesmo Assim
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      <style>{`
        .spin { animation: spin 1s linear infinite; }
        @keyframes spin { 100% { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
};

export default AssistenteIAOrcamento;
