import React, { useState, useEffect, useRef, useMemo } from 'react';
import { X, Bot, Send, User, Loader2, Sparkles, DollarSign, Zap, PackageOpen, ChevronRight, CheckCircle, Printer, Check, RefreshCw } from 'lucide-react';
import styles from './index.module.css';
import logoYamaguchi from '../../../../assets/kazunorio.png';
import {
  calcularSubtotalOpcao,
  obterPrecoUnitarioEquivalente,
  obterCapacidadeEfetiva,
  calcularQtdEmbalagens
} from '../../../../utils/cotacoesHelper';

// Monta o prompt do especialista e dados completos da requisição
export const montarPromptContexto = (req, textosCotacoes, fornecedores) => {
  if (!req || !req.itens) return '';

  const formatMoeda = (val) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);

  // 1. Textos colados dos PDFs por fornecedor
  const orcamentosTextos = [];
  Object.keys(textosCotacoes || {}).forEach(key => {
    if (key.startsWith(`${req.id}_`)) {
      const fornId = key.split('_')[1];
      const forn = fornecedores?.find(f => String(f.codigo_cliente_omie) === String(fornId));
      const fornNome = forn ? (forn.nome_fantasia || forn.razao_social) : `Fornecedor ID ${fornId}`;
      orcamentosTextos.push(`--- Proposta em Texto/PDF de: ${fornNome} ---\n${textosCotacoes[key]}`);
    }
  });

  const itensAtivos = (req.itens || []).filter(i => !i?.oculto && !i?.oculto_orcamento);

  // 2. Itens, propostas registradas e histórico anterior
  const historicoItens = itensAtivos.map(item => {
    let texto = `* Item: ${item.descricao} (Qtd necessária: ${item.quantidade} ${item.unidade || 'UN'})\n`;

    // Histórico de compras anteriores / Preço cadastrado na Omie
    const precoHistorico = item.ultimo_preco_pago || item.preco_medio_historico || item.valor_unitario || item.valorUnitario;
    if (precoHistorico && Number(precoHistorico) > 0) {
      texto += `  - Referência Histórica (Preço Omie): R$ ${precoHistorico}\n`;
    }

    // Cotações registradas no sistema (PDFs lidos pela IA, links externos ou inserção manual)
    const cotacoesValidas = item.cotacoes?.filter(c => c.valorUnitario && Number(c.valorUnitario) > 0) || [];
    if (cotacoesValidas.length > 0) {
      texto += `  - Propostas ativas dos fornecedores no sistema:\n`;
      cotacoesValidas.forEach(cot => {
        const forn = fornecedores?.find(f => String(f.codigo_cliente_omie) === String(cot.fornecedorId));
        const fornNome = forn ? (forn.nome_fantasia || forn.razao_social) : `Forn. ${cot.fornecedorId}`;
        const canal = cot.origem === 'pdf' ? 'via Proposta PDF' : (cot.origem === 'portal' ? 'via Link do Fornecedor' : 'via Sistema');
        const tipo = cot.tipoUnidade || 'Unidade';
        const capacidade = obterCapacidadeEfetiva(tipo, cot.quantidadePacote);
        const precoEquivalente = obterPrecoUnitarioEquivalente(cot);
        const rotuloEmb = tipo !== 'Unidade' && capacidade > 1
          ? ` por ${tipo} (${capacidade} ${item.unidade || 'UN'}) [Equivalente a ${formatMoeda(precoEquivalente)}/${item.unidade || 'UN'}]`
          : ` por ${item.unidade || 'UN'}`;
        const descTexto = Number(cot.desconto) > 0 ? ` | Desc. Item: ${cot.desconto}%` : '';
        const descGeralTexto = Number(cot.descontoGeral) > 0 ? ` | Desc. Global: ${cot.descontoGeral}%` : '';
        texto += `    * ${fornNome}: ${formatMoeda(cot.valorUnitario)}${rotuloEmb} (${canal})${descTexto}${descGeralTexto} | Prazo: ${cot.previsaoDias || 'N/I'} dias | Marca: ${cot.marca || 'Não informada'}\n`;
      });
    } else {
      texto += `  - (Nenhuma cotação com valor preenchido no momento)\n`;
    }
    return texto;
  }).join('\n');

  // Cálculo Matemático Exato dos Cenários (garante que a IA bata 100% com o orçamento manual)
  let menorCustoItens = [];
  let totalMenorCusto = 0;

  let maiorRapidezItens = [];
  let totalMaiorRapidez = 0;

  const fornecedoresCompletosMap = {};

  itensAtivos.forEach(item => {
    const cotacoesValidas = (item.cotacoes || []).filter(c => c.valorUnitario && Number(c.valorUnitario) > 0);
    const baseQtd = Number(item.quantidade) || 1;

    const calcularSubtotalReal = (c, qtd) => {
      return calcularSubtotalOpcao(c, qtd);
    };

    // Track para fornecedor completo
    cotacoesValidas.forEach(c => {
      const fKey = String(c.fornecedorId);
      if (!fornecedoresCompletosMap[fKey]) {
        fornecedoresCompletosMap[fKey] = { fornId: fKey, count: 0, total: 0, itens: [] };
      }
      fornecedoresCompletosMap[fKey].count += 1;
      const sub = calcularSubtotalReal(c, baseQtd);
      fornecedoresCompletosMap[fKey].total += sub;
      fornecedoresCompletosMap[fKey].itens.push({ item, cot: c, sub });
    });

    if (cotacoesValidas.length > 0) {
      // Menor preço (calcula pelo subtotal para ser fiel ao pacote/desconto)
      const menorCot = [...cotacoesValidas].sort((a, b) => calcularSubtotalReal(a, baseQtd) - calcularSubtotalReal(b, baseQtd))[0];
      const subMenor = calcularSubtotalReal(menorCot, baseQtd);
      totalMenorCusto += subMenor;
      menorCustoItens.push({ item, cot: menorCot, sub: subMenor });

      // Menor prazo
      const maisRapidaCot = [...cotacoesValidas].sort((a, b) => (Number(a.previsaoDias) || 99) - (Number(b.previsaoDias) || 99))[0];
      const subRapida = calcularSubtotalReal(maisRapidaCot, baseQtd);
      totalMaiorRapidez += subRapida;
      maiorRapidezItens.push({ item, cot: maisRapidaCot, sub: subRapida });
    }
  });

  const formatarLinhasCenario = (itensArray) => {
    return itensArray.map(({ item, cot, sub }) => {
      const forn = fornecedores?.find(f => String(f.codigo_cliente_omie) === String(cot.fornecedorId));
      const fornNome = forn ? (forn.nome_fantasia || forn.razao_social) : `Fornecedor ${cot.fornecedorId}`;
      const qtd = Number(item.quantidade) || 1;
      const vUnit = Number(cot.valorUnitario);
      return `${fornNome} | ${item.descricao} | ${qtd} un | ${formatMoeda(vUnit)} | ${formatMoeda(sub)} | ${cot.previsaoDias || 'N/I'} dias`;
    }).join('\n');
  };

  // Fornecedor único que tem todos os itens
  const listaCompletos = Object.values(fornecedoresCompletosMap)
    .filter(f => f.count === itensAtivos.length)
    .sort((a, b) => a.total - b.total);
  const melhorUnico = listaCompletos[0];

  return `
Você é um Especialista Sênior em Gestão de Compras e Suprimentos corporativos da Kazunori Yamaguchi (Yamaves).
Você está avaliando a Requisição #${String(req.numero_requisicao || req.id).slice(-6)}.

DADOS ATUAIS DA REQUISIÇÃO E PROPOSTAS REGISTRADAS NO SISTEMA (LINKS, PDFs OU PLANILHAS):
${historicoItens}

CÁLCULO MATEMÁTICO REAL DO SISTEMA (UTILIZE ESTES VALORES EXATOS NOS CENÁRIOS):
* Opção 1 - MENOR CUSTO REAL (Menores preços por item / Split ótimo entre fornecedores):
  Total Calculado: ${formatMoeda(totalMenorCusto)}
  Composição:
${formatarLinhasCenario(menorCustoItens)}

* Opção 2 - MAIOR RAPIDEZ (Urgência - Menor prazo de entrega):
  Total Calculado: ${formatMoeda(totalMaiorRapidez)}
  Composição:
${formatarLinhasCenario(maiorRapidezItens)}

${melhorUnico ? `* Opção 3 - COMPRA ÚNICA 100% DOS ITENS (${fornecedores?.find(f => String(f.codigo_cliente_omie) === String(melhorUnico.fornId))?.nome_fantasia || 'Fornecedor Único'}):
  Total Calculado: ${formatMoeda(melhorUnico.total)}
  Composição:
${formatarLinhasCenario(melhorUnico.itens)}` : ''}

DOCUMENTOS E TEXTOS ORIGINAIS DAS PROPOSTAS EM PDF:
${orcamentosTextos.length > 0 ? orcamentosTextos.join('\n\n') : '(Nenhum orçamento em texto/PDF anexado)'}

SUA MISSÃO:
1. Avaliar o TCO (Custo Total de Aquisição), prazos de entrega e marcas cotadas.
2. Apresentar os 3 cenários claros de tomada de decisão para o comprador usando EXATAMENTE os seguintes títulos:
   - "Menor Custo"
   - "Maior Rapidez (Urgência)"
   - "Mix (Split de Fornecedores)"

REGRAS MATEMÁTICAS INEGOCIÁVEIS:
1. O Cenário "Menor Custo" DEVE usar o valor exato pré-calculado ${formatMoeda(totalMenorCusto)} e a composição da Opção 1.
2. O Cenário "Maior Rapidez (Urgência)" DEVE usar o valor exato pré-calculado ${formatMoeda(totalMaiorRapidez)} e a composição da Opção 2.
3. O Cenário "Mix (Split de Fornecedores)" DEVE usar ${melhorUnico ? `a opção de pacote de fornecedor único no valor de ${formatMoeda(melhorUnico.total)} (para unificar frete e faturamento) OU a estratégia de split ótimo de ${formatMoeda(totalMenorCusto)}` : `a estratégia ótima de ${formatMoeda(totalMenorCusto)}`}.
4. É RIGOROSAMENTE PROIBIDO inventar valores, somar adicionais, pacotes extras ou linhas fictícias! Cada cenário deve ter EXATAMENTE os produtos solicitados na Requisição.
5. O total exibido em total="..." DEVE bater centavo por centavo com a soma dos subtotais dos itens listados dentro do [CENARIO].

ESTILO DE COMUNICAÇÃO:
- Análise inicial curta e direta (máximo 1 linha por item).
- Sem parágrafos longos, direto ao ponto.

REGRA OBRIGATÓRIA DE FORMATAÇÃO:
Você DEVE OBRIGATORIAMENTE usar as tags especiais [CENARIO] ... [/CENARIO] para que o sistema consiga renderizar os botões interativos na tela.
Formato exato:
[CENARIO titulo="Menor Custo" total="${formatMoeda(totalMenorCusto)}" icone="DollarSign" estrategia="Explicação sucinta."]
Fornecedor A | Produto X | 10 un | R$ 10,00 | R$ 100,00 | 5 dias
Fornecedor B | Produto Y | 5 un | R$ 20,00 | R$ 100,00 | 2 dias
[/CENARIO]

Após gerar as tags [CENARIO], finalize com 1 pergunta estratégica para o comprador.
`;
};

const ChatConsultorGlobal = ({
  isOpen,
  onClose,
  req,
  requisicoes = [],
  onMudarReq,
  textosCotacoes,
  fornecedores,
  onSelecionarVencedor,
  onAprovar
}) => {
  // Histórico de mensagens isolado por ID da requisição: { [reqId]: [ { role, content } ] }
  const [historicoPorReq, setHistoricoPorReq] = useState({});
  const [digitando, setDigitando] = useState('');
  const [isProcessando, setIsProcessando] = useState(false);
  const [cenarioDetalhe, setCenarioDetalhe] = useState(null);
  const scrollRef = useRef(null);

  const reqId = req?.id;

  const [salvandoArquivo, setSalvandoArquivo] = useState(false);

  const salvarCotacaoNoArquivo = async () => {
    if (!cenarioDetalhe || !cenarioDetalhe.detalhes) return;
    setSalvandoArquivo(true);

    const tabelaArray = [];
    cenarioDetalhe.detalhes.split('\n').filter(line => line.trim()).forEach(line => {
      const colunas = line.split('|').map(c => c.trim());
      if (colunas.length >= 4) {
        let col4 = colunas[4] || '';
        let col5 = colunas[5] || '';
        let valorTotal = '';
        let prazo = '';
        if (col4.includes('dia') || col4.includes('d') || (!col4.includes('R$') && col5.includes('R$'))) {
          prazo = col4;
          valorTotal = col5;
        } else {
          valorTotal = col4;
          prazo = col5;
        }
        if (!prazo || prazo === '-') prazo = '2 dias';
        tabelaArray.push([colunas[0], colunas[1], colunas[2], colunas[3], valorTotal, prazo]);
      }
    });

    try {
      const res = await fetch('/api/cotacoes-arquivadas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requisicao_id: String(reqId),
          fornecedor_id: 'VARIOS',
          fornecedor_nome: cenarioDetalhe.titulo,
          tipo_arquivamento: 'SALVO_USUARIO',
          dados_json: { titulo: cenarioDetalhe.titulo, resumo: cenarioDetalhe.estrategia, tabela: tabelaArray },
          texto_original_pdf: '',
          usuario_salvamento: 'Comprador (IA)'
        })
      });
      if (res.ok) {
        alert('Cotação salva com sucesso na Biblioteca de Orçamentos!');
      } else {
        alert('Erro ao salvar cotação no arquivo.');
      }
    } catch (e) {
      console.error(e);
      alert('Erro de conexão ao salvar cotação.');
    } finally {
      setSalvandoArquivo(false);
    }
  };
  const mensagens = useMemo(() => {
    return (reqId && historicoPorReq[reqId]) || [];
  }, [reqId, historicoPorReq]);

  const promptContextoCompleto = useMemo(() => {
    return montarPromptContexto(req, textosCotacoes, fornecedores);
  }, [req, textosCotacoes, fornecedores]);

  const iniciarAnaliseParaReq = async (reqAlvo) => {
    if (!reqAlvo || !reqAlvo.id) return;
    const targetReqId = reqAlvo.id;

    setIsProcessando(true);
    setHistoricoPorReq(prev => ({
      ...prev,
      [targetReqId]: [{ role: 'system_init', content: 'Analisando itens, cotações e propostas em PDF...' }]
    }));

    try {
      const contexto = montarPromptContexto(reqAlvo, textosCotacoes, fornecedores);
      const response = await fetch('/api/ia-orcamento/chat-global', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contexto,
          historico: [{ role: 'user', content: 'Faça a análise padrão. Lembre-se: Você DEVE usar exatamente os 3 títulos obrigatórios para os cenários: "Menor Custo", "Maior Rapidez (Urgência)" e "Mix (Split de Fornecedores)".' }]
        })
      });

      const data = await response.json();

      if (response.ok) {
        setHistoricoPorReq(prev => ({
          ...prev,
          [targetReqId]: [
            { role: 'assistant', content: data.resposta }
          ]
        }));
      } else {
        setHistoricoPorReq(prev => ({
          ...prev,
          [targetReqId]: [
            { role: 'assistant', content: `Erro na análise: ${data.erro || 'Não foi possível gerar a resposta.'}` }
          ]
        }));
      }
    } catch (error) {
      setHistoricoPorReq(prev => ({
        ...prev,
        [targetReqId]: [
          { role: 'assistant', content: 'Desculpe, ocorreu um erro de conexão com o Consultor IA.' }
        ]
      }));
    } finally {
      setIsProcessando(false);
    }
  };

  const reanalisarReqAtual = () => {
    if (req && !isProcessando) {
      iniciarAnaliseParaReq(req);
    }
  };

  const ultimoContextoRef = useRef({});

  useEffect(() => {
    if (isOpen && req && req.id) {
      const contextoAtual = montarPromptContexto(req, textosCotacoes, fornecedores);
      const contextoAnterior = ultimoContextoRef.current[req.id];
      const msgs = historicoPorReq[req.id];

      // Se é a primeira abertura OU se novas cotações/PDFs foram adicionados:
      if (!msgs || msgs.length === 0 || (contextoAnterior && contextoAnterior !== contextoAtual)) {
        ultimoContextoRef.current[req.id] = contextoAtual;
        iniciarAnaliseParaReq(req);
      }
    }
  }, [isOpen, req, textosCotacoes, fornecedores]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [mensagens]);

  const handleEnviarMensagem = async (e, textOverride = null) => {
    if (e) e.preventDefault();
    if (!req || !req.id || isProcessando) return;
    const targetReqId = req.id;
    const textoUsuario = textOverride !== null ? textOverride : digitando.trim();
    if (!textoUsuario) return;

    const msgsAtuais = historicoPorReq[targetReqId] || [];
    const novasMensagens = [...msgsAtuais, { role: 'user', content: textoUsuario }];

    setHistoricoPorReq(prev => ({
      ...prev,
      [targetReqId]: novasMensagens
    }));
    setDigitando('');
    setIsProcessando(true);

    try {
      const contexto = montarPromptContexto(req, textosCotacoes, fornecedores);
      const response = await fetch('/api/ia-orcamento/chat-global', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contexto,
          historico: novasMensagens
        })
      });

      const data = await response.json();
      if (response.ok) {
        setHistoricoPorReq(prev => ({
          ...prev,
          [targetReqId]: [...novasMensagens, { role: 'assistant', content: data.resposta }]
        }));
      } else {
        setHistoricoPorReq(prev => ({
          ...prev,
          [targetReqId]: [...novasMensagens, { role: 'assistant', content: `Erro na IA: ${data.erro}` }]
        }));
      }
    } catch (error) {
      setHistoricoPorReq(prev => ({
        ...prev,
        [targetReqId]: [...novasMensagens, { role: 'assistant', content: 'Erro de comunicação com o servidor.' }]
      }));
    } finally {
      setIsProcessando(false);
    }
  };


  const handlePrint = () => {
    if (!cenarioDetalhe) return;

    const printWindow = window.open('', '_blank', 'height=850,width=1150');
    if (!printWindow) {
      alert("⚠️ O navegador bloqueou o pop-up de impressão. Por favor, permita pop-ups para este site.");
      return;
    }

    const formatMoeda = (val) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(val) || 0);

    const itensCenario = [];
    const fornecedoresResumoMap = {};
    let maiorPrazoNum = 0;

    (cenarioDetalhe.detalhes || '').split('\n').filter(line => line.trim()).forEach((line, idx) => {
      const colunas = line.split('|').map(c => c.trim());
      if (colunas.length >= 4) {
        const fornecedor = colunas[0];
        const produto = colunas[1];
        const qtd = colunas[2];
        const precoUnit = colunas[3];

        let col4 = colunas[4] || '';
        let col5 = colunas[5] || '';
        let valorTotal = '';
        let prazo = '';

        if (col4.includes('dia') || col4.includes('d') || (!col4.includes('R$') && col5.includes('R$'))) {
          prazo = col4;
          valorTotal = col5;
        } else {
          valorTotal = col4;
          prazo = col5;
        }
        if (!prazo || prazo === '-') prazo = '2 dias';

        const prazoNum = parseInt(prazo.replace(/\D/g, ''), 10) || 0;
        if (prazoNum > maiorPrazoNum) maiorPrazoNum = prazoNum;

        const valorTotalNum = parseFloat(valorTotal.replace('R$', '').replace(/\./g, '').replace(',', '.').trim()) || 0;

        if (!fornecedoresResumoMap[fornecedor]) {
          const fObj = fornecedores?.find(f => {
            const fNome = (f.nome_fantasia || f.razao_social || '').trim().toLowerCase();
            const fornecT = fornecedor.trim().toLowerCase();
            return fNome === fornecT || fNome.includes(fornecT) || fornecT.includes(fNome);
          });
          fornecedoresResumoMap[fornecedor] = {
            nome: fObj ? (fObj.nome_fantasia || fObj.razao_social) : fornecedor,
            cnpj: fObj?.cnpj_cpf || 'Cadastrado no Sistema',
            qtdItens: 0,
            total: 0,
            prazoMax: 0
          };
        }
        fornecedoresResumoMap[fornecedor].qtdItens += 1;
        fornecedoresResumoMap[fornecedor].total += valorTotalNum;
        if (prazoNum > fornecedoresResumoMap[fornecedor].prazoMax) {
          fornecedoresResumoMap[fornecedor].prazoMax = prazoNum;
        }

        const matchCod = produto.match(/(PRD\d+|PRD[A-Z0-9]+)/i);
        const reqItem = (req?.itens || []).find((it, itIdx) => {
          const descIt = (it.descricao || '').trim().toLowerCase();
          const descProd = produto.trim().toLowerCase();
          const codIt = String(it.codigo || '').trim().toLowerCase();
          if (codIt && descProd.includes(codIt)) return true;
          if (descIt === descProd || descProd.includes(descIt) || descIt.includes(descProd)) return true;
          return itIdx === idx;
        }) || (req?.itens && req.itens[idx]);

        const codigo = reqItem?.codigo || (matchCod ? matchCod[1].toUpperCase() : '-');
        const marcaDetectada = produto.match(/WEG|METALTEX|CLAMPER|BRUM|SCHNEIDER|SIEMENS|ABB/i)?.[0]?.toUpperCase();
        const marca = reqItem?.marca || marcaDetectada || 'Original / Homologada';

        itensCenario.push({
          idx: idx + 1,
          fornecedor,
          codigo,
          descricao: produto,
          marca,
          qtd,
          precoUnit,
          valorTotal,
          prazo
        });
      }
    });

    const listaFornecedores = Object.values(fornecedoresResumoMap);
    const dataHoraAtual = `${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
    const numReq = req?.numero_requisicao || req?.id || '498412';
    const osNumero = req?.numero_os || req?.os_codigo || req?.osId || req?.ordem_servico || 'N/A';

    printWindow.document.write(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <base href="${window.location.origin}/" />
  <title>Parecer de Cotação - Req. #${numReq} - Kazunori Yamaguchi</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 8mm 10mm 10mm 10mm;
    }
    @media print {
      body {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .no-print { display: none !important; }
      .page-break-avoid { page-break-inside: avoid; }
    }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      margin: 0;
      padding: 0;
      color: #0f172a;
      background: #fff;
      font-size: 9.5px;
      line-height: 1.35;
      font-variant-numeric: tabular-nums;
    }
    .doc-container {
      width: 100%;
      max-width: 100%;
      margin: 0 auto;
    }
    /* CABEÇALHO INDUSTRIAL */
    .header-box {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-bottom: 8px;
      border-bottom: 2.5px solid #0f172a;
      margin-bottom: 8px;
    }
    .logo-container {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .logo-container img {
      max-height: 52px;
      max-width: 160px;
      object-fit: contain;
    }
    .empresa-info {
      text-align: right;
      font-size: 8.5px;
      color: #334155;
      line-height: 1.3;
    }
    .empresa-nome {
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
      letter-spacing: -0.3px;
      text-transform: uppercase;
      margin-bottom: 1px;
    }
    .empresa-sub {
      font-weight: 700;
      color: #ea580c;
      font-size: 9.5px;
      margin-bottom: 2px;
    }

    /* BARRA DE TÍTULO OFICIAL */
    .title-banner {
      background: #0f172a;
      color: #fff;
      padding: 6px 12px;
      border-radius: 4px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 8px;
    }
    .title-banner h1 {
      margin: 0;
      font-size: 13px;
      font-weight: 800;
      letter-spacing: 0.5px;
      text-transform: uppercase;
    }
    .title-banner .doc-meta {
      font-size: 9px;
      font-weight: 600;
      color: #cbd5e1;
      text-align: right;
    }

    /* GRID DE INFORMAÇÕES OPERACIONAIS */
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 5px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: 6px 8px;
      margin-bottom: 8px;
    }
    .meta-cell {
      display: flex;
      flex-direction: column;
    }
    .meta-label {
      font-size: 7.5px;
      font-weight: 700;
      color: #64748b;
      text-transform: uppercase;
      margin-bottom: 1px;
    }
    .meta-value {
      font-size: 9.5px;
      font-weight: 600;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* CARDS DE RESUMO EXECUTIVO */
    .summary-grid {
      display: grid;
      grid-template-columns: 1.4fr 1fr 1fr;
      gap: 6px;
      margin-bottom: 8px;
    }
    .summary-card {
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: 6px 10px;
      background: #fff;
    }
    .summary-card.highlight {
      background: #f0fdf4;
      border-color: #86efac;
    }
    .summary-label {
      font-size: 8px;
      font-weight: 700;
      text-transform: uppercase;
      color: #475569;
      margin-bottom: 2px;
    }
    .summary-val {
      font-size: 15px;
      font-weight: 800;
      color: #0f172a;
      line-height: 1.1;
    }
    .summary-val.green {
      color: #15803d;
    }
    .summary-sub {
      font-size: 7.5px;
      color: #64748b;
      margin-top: 2px;
      font-weight: 500;
    }

    /* SEÇÃO DE TABELA DE ITENS */
    .section-title {
      font-size: 10px;
      font-weight: 800;
      text-transform: uppercase;
      color: #0f172a;
      margin: 8px 0 4px 0;
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1.5px solid #cbd5e1;
      padding-bottom: 2px;
    }
    .section-title span {
      font-size: 8.5px;
      font-weight: 600;
      color: #64748b;
      text-transform: none;
    }
    table.data-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 8px;
      font-size: 8.5px;
    }
    table.data-table th {
      background: #1e293b;
      color: #ffffff;
      padding: 4px 5px;
      text-align: left;
      font-size: 8px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.3px;
      border: 1px solid #1e293b;
    }
    table.data-table td {
      padding: 4px 5px;
      border: 1px solid #cbd5e1;
      color: #0f172a;
      vertical-align: middle;
    }
    table.data-table tr:nth-child(even) td {
      background: #f8fafc;
    }
    .col-idx { width: 20px; text-align: center; font-weight: bold; }
    .col-code { width: 68px; font-family: monospace; font-size: 8.5px; font-weight: bold; color: #0284c7; white-space: nowrap; }
    .col-desc { font-weight: 600; }
    .col-marca { width: 75px; color: #475569; }
    .col-qtd { width: 50px; text-align: center; font-weight: bold; white-space: nowrap; }
    .col-forn { width: 140px; font-weight: 600; }
    .col-unit { width: 72px; text-align: right; white-space: nowrap; }
    .col-prazo { width: 50px; text-align: center; font-size: 8px; white-space: nowrap; }
    .col-subtotal { width: 84px; text-align: right; font-weight: 800; color: #0f172a; white-space: nowrap; }

    /* TABELA DE FORNECEDORES */
    table.forn-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 8px;
      font-size: 8.5px;
    }
    table.forn-table th {
      background: #334155;
      color: #ffffff;
      padding: 3px 5px;
      font-size: 7.5px;
      font-weight: 700;
      text-transform: uppercase;
      border: 1px solid #334155;
    }
    table.forn-table td {
      padding: 3px 5px;
      border: 1px solid #cbd5e1;
      color: #0f172a;
    }

    /* ESTRATÉGIA IA E PARECER */
    .estrategia-box {
      background: #f8fafc;
      border-left: 3px solid #ea580c;
      padding: 6px 10px;
      margin-bottom: 8px;
      font-size: 8.5px;
      color: #334155;
      line-height: 1.35;
    }
    .estrategia-box strong {
      color: #0f172a;
      text-transform: uppercase;
    }

    /* ASSINATURAS E GOVERNANÇA */
    .signatures-box {
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: 8px 10px;
      background: #fff;
      margin-top: 6px;
    }
    .signatures-title {
      font-size: 8.5px;
      font-weight: 800;
      color: #0f172a;
      text-transform: uppercase;
      text-align: center;
      margin-bottom: 8px;
      letter-spacing: 0.5px;
    }
    .signatures-grid {
      display: grid;
      grid-template-columns: 1fr 1.3fr;
      gap: 30px;
    }
    .signature-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
    }
    .signature-line {
      width: 100%;
      border-bottom: 1px solid #475569;
      height: 30px;
      margin-bottom: 4px;
    }
    .signature-name {
      font-size: 8.5px;
      font-weight: 700;
      color: #0f172a;
    }
    .signature-role {
      font-size: 7.5px;
      color: #64748b;
      margin-bottom: 2px;
    }
    .signature-date {
      font-size: 7.5px;
      color: #475569;
      font-weight: 600;
    }
    .decision-boxes {
      display: flex;
      justify-content: center;
      gap: 8px;
      font-size: 8px;
      font-weight: bold;
      color: #0f172a;
      margin-bottom: 2px;
    }

    /* RODAPÉ AUDITORIA */
    .footer-audit {
      margin-top: 8px;
      padding-top: 4px;
      border-top: 1px dashed #cbd5e1;
      display: flex;
      justify-content: space-between;
      font-size: 7.5px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <div class="doc-container">
    
    <!-- CABEÇALHO INDUSTRIAL OFICIAL -->
    <div class="header-box">
      <div class="logo-container">
        <img src="${logoYamaguchi}" alt="Logo Kazunori Yamaguchi" onerror="this.style.display='none'" />
      </div>
      <div class="empresa-info">
        <div class="empresa-nome">KAZUNORI YAMAGUCHI</div>
        <div class="empresa-sub">Complexo Industrial Agroavícola • Yamaves</div>
        <div><strong>CPF:</strong> 042.033.722-91 &nbsp;|&nbsp; <strong>Inscrição Estadual:</strong> 151832340</div>
        <div>Rodovia PA-140, KM 19, S/N - Zona Rural • Santo Antônio do Tauá - PA • CEP: 68786-000</div>
        <div>Telefone: (91) 3775-1499 &nbsp;|&nbsp; Departamento de Suprimentos & Almoxarifado Central</div>
      </div>
    </div>

    <!-- BARRA DE TÍTULO OFICIAL -->
    <div class="title-banner">
      <div>
        <h1>PARECER DE COTAÇÃO & AUTORIZAÇÃO DE FORNECIMENTO</h1>
        <div style="font-size: 8.5px; color: #94a3b8; font-weight: normal; margin-top: 1px;">Cenário Estratégico Homologado: <strong>${cenarioDetalhe.titulo}</strong> • Parecer Oficial para Diretoria</div>
      </div>
      <div class="doc-meta">
        <div>PROTOCOLO: REQ #${numReq}</div>
        <div>EMISSÃO: ${dataHoraAtual}</div>
      </div>
    </div>

    <!-- GRID METADADOS OPERACIONAIS -->
    <div class="meta-grid">
      <div class="meta-cell">
        <span class="meta-label">Ordem de Serviço (O.S.)</span>
        <span class="meta-value">${osNumero !== 'N/A' ? `O.S. #${osNumero}` : 'Almoxarifado / Estoque'}</span>
      </div>
      <div class="meta-cell">
        <span class="meta-label">Solicitante Responsável</span>
        <span class="meta-value">${req?.solicitante || 'Almoxarifado Central'}</span>
      </div>
      <div class="meta-cell">
        <span class="meta-label">Centro de Custo / Setor</span>
        <span class="meta-value">${req?.departamento || req?.setor || 'Oficina / Manutenção Industrial'}</span>
      </div>
      <div class="meta-cell">
        <span class="meta-label">Categoria de Compra</span>
        <span class="meta-value">${req?.categoriaCompra || 'Material de Consumo e Peças'}</span>
      </div>
    </div>

    <!-- CARDS DE RESUMO EXECUTIVO -->
    <div class="summary-grid">
      <div class="summary-card highlight">
        <div class="summary-label">Total do Investimento (Homologado)</div>
        <div class="summary-val green">${cenarioDetalhe.total}</div>
        <div class="summary-sub">Otimização calculada pelo Consultor de Inteligência de Suprimentos</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">Cenário Estratégico</div>
        <div class="summary-val" style="font-size: 13px; color: #ea580c;">${cenarioDetalhe.titulo}</div>
        <div class="summary-sub">${itensCenario.length} itens contemplados no fechamento</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">Fornecedores no Rateio</div>
        <div class="summary-val">${listaFornecedores.length} Fornecedor(es)</div>
        <div class="summary-sub">Prazo Máximo de Entrega: ${maiorPrazoNum > 0 ? `${maiorPrazoNum} dias` : 'Pronta entrega'}</div>
      </div>
    </div>

    <!-- ESTRATÉGIA COMERCIAL DA IA & PARECER DE SUPRIMENTOS -->
    <div class="estrategia-box page-break-avoid">
      <strong>Racional Estratégico da Compra:</strong> "${cenarioDetalhe.estrategia}"
      <div style="margin-top: 4px; font-size: 8px; color: #475569; line-height: 1.3;">
        <strong>Parecer do Consultor de Suprimentos:</strong> Declaramos que a presente análise e rateio ótimo foram estruturados conforme as diretrizes operacionais e de governança da Kazunori Yamaguchi, priorizando marcas originais homologadas, prazos industriais compatíveis e máxima economicidade global. Encaminha-se à consideração da Diretoria Executiva para deliberação e autorização de desembolso.
      </div>
    </div>

    <!-- TABELA DE ITENS COTADOS -->
    <div class="section-title">
      Composição Detalhada dos Itens Homologados
      <span>${itensCenario.length} item(ns)</span>
    </div>

    <table class="data-table">
      <thead>
        <tr>
          <th class="col-idx">#</th>
          <th class="col-code">CÓD. OMIE</th>
          <th class="col-desc">PEÇA / PRODUTO</th>
          <th class="col-marca">MARCA</th>
          <th class="col-qtd">QTD</th>
          <th class="col-forn">FORNECEDOR SELECIONADO</th>
          <th class="col-unit">PREÇO UNIT.</th>
          <th class="col-prazo">PRAZO</th>
          <th class="col-subtotal">VALOR TOTAL</th>
        </tr>
      </thead>
      <tbody>
        ${itensCenario.map(it => `
          <tr>
            <td class="col-idx">${it.idx}</td>
            <td class="col-code">${it.codigo}</td>
            <td class="col-desc">${it.descricao}</td>
            <td class="col-marca">${it.marca}</td>
            <td class="col-qtd">${it.qtd}</td>
            <td class="col-forn">${it.fornecedor}</td>
            <td class="col-unit">${it.precoUnit}</td>
            <td class="col-prazo">${it.prazo}</td>
            <td class="col-subtotal">${it.valorTotal}</td>
          </tr>
        `).join('')}
      </tbody>
      <tfoot>
        <tr style="background: #f1f5f9; font-weight: bold;">
          <td colspan="8" style="text-align: right; padding: 6px; font-size: 9.5px; text-transform: uppercase;">Investimento Total Geral:</td>
          <td class="col-subtotal" style="font-size: 10px; color: #15803d; border-top: 2px solid #0f172a;">${cenarioDetalhe.total}</td>
        </tr>
      </tfoot>
    </table>

    <!-- QUADRO DE FORNECEDORES -->
    ${listaFornecedores.length > 0 ? `
      <div class="section-title page-break-avoid">
        Distribuição de Faturamento por Fornecedor (Pedidos a Emitir no ERP Omie)
      </div>
      <table class="forn-table page-break-avoid">
        <thead>
          <tr>
            <th style="text-align: left;" width="38%">RAZÃO SOCIAL / FORNECEDOR</th>
            <th style="text-align: left;" width="22%">CNPJ / CPF</th>
            <th style="text-align: center;" width="10%">ITENS</th>
            <th style="text-align: center;" width="12%">PRAZO MÁX</th>
            <th style="text-align: right;" width="18%">TOTAL A FATURAR</th>
          </tr>
        </thead>
        <tbody>
          ${listaFornecedores.map(f => `
            <tr>
              <td><strong>${f.nome}</strong></td>
              <td>${f.cnpj}</td>
              <td style="text-align: center;">${f.qtdItens} item(ns)</td>
              <td style="text-align: center;">${f.prazoMax > 0 ? `${f.prazoMax} dias` : 'Pronta entrega'}</td>
              <td style="text-align: right; font-weight: bold; color: #15803d;">${formatMoeda(f.total)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    ` : ''}

    <!-- ALÇADAS DE APROVAÇÃO & GOVERNANÇA CORPORATIVA -->
    <div class="signatures-box page-break-avoid">
      <div class="signatures-title">ALÇADAS DE APROVAÇÃO & GOVERNANÇA CORPORATIVA</div>
      <div class="signatures-grid">
        <div class="signature-col">
          <div class="signature-line"></div>
          <div class="signature-name">COMPRADOR / SUPRIMENTOS</div>
          <div class="signature-role">Parecer Técnico Comercial</div>
          <div class="signature-date">Data: ____/____/2026</div>
        </div>
        <div class="signature-col signature-director">
          <div class="decision-boxes">
            <span>[&nbsp;&nbsp;] APROVADO</span>
            <span>[&nbsp;&nbsp;] REPROVADO</span>
            <span>[&nbsp;&nbsp;] REVISAR</span>
          </div>
          <div class="signature-line"></div>
          <div class="signature-name">DIRETORIA EXECUTIVA / PRESIDÊNCIA</div>
          <div class="signature-role">Autorização Oficial de Compra e Desembolso</div>
          <div class="signature-date">Data: ____/____/2026</div>
        </div>
      </div>
    </div>

    <!-- RODAPÉ DE AUDITORIA -->
    <div class="footer-audit page-break-avoid">
      <div>Autenticação Eletrônica: YAMA-COT-${numReq}-${Date.now().toString(36).toUpperCase()} • Sistema Almoxarifado Central Yamaves</div>
      <div>Documento para uso interno • Folha 1 de 1</div>
    </div>

  </div>

  <script>
    window.addEventListener('load', function() {
      setTimeout(function() {
        window.focus();
        window.print();
      }, 350);
    });
  </script>
</body>
</html>`);

    printWindow.document.close();
  };

  const renderMensagemConteudo = (content, isUser) => {
    const cenarioRegex = /\[CENARIO titulo="(.*?)" total="(.*?)" icone="(.*?)" estrategia="(.*?)"\]([\s\S]*?)\[\/CENARIO\]/g;
    const parts = [];
    let lastIndex = 0;
    let match;

    while ((match = cenarioRegex.exec(content)) !== null) {
      if (match.index > lastIndex) {
        parts.push({ type: 'text', content: content.substring(lastIndex, match.index) });
      }
      parts.push({
        type: 'cenario',
        titulo: match[1],
        total: match[2],
        icone: match[3],
        estrategia: match[4],
        detalhes: match[5].trim()
      });
      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < content.length) {
      parts.push({ type: 'text', content: content.substring(lastIndex) });
    }

    if (parts.length === 0) {
      parts.push({ type: 'text', content });
    }

    return parts.map((part, index) => {
      if (part.type === 'text') {
        return (
          <div key={index}>
            {part.content.split('\n').map((line, i) => {
              const bParts = line.split(/(\*\*.*?\*\*)/g);
              return (
                <p key={i} style={{ margin: '0 0 6px', lineHeight: '1.45' }}>
                  {bParts.map((bPart, j) => {
                    if (bPart.startsWith('**') && bPart.endsWith('**')) {
                      return <strong key={j} style={{ color: isUser ? 'var(--cor-texto-inverso)' : 'var(--cor-texto-principal)' }}>{bPart.slice(2, -2)}</strong>;
                    }
                    return <span key={j}>{bPart}</span>;
                  })}
                </p>
              );
            })}
          </div>
        );
      } else {
        const IconComponent = part.icone === 'DollarSign' ? DollarSign : (part.icone === 'Zap' ? Zap : PackageOpen);
        return (
          <div
            key={index}
            onClick={() => setCenarioDetalhe(part)}
            style={{
              background: 'var(--cor-fundo-secundario)',
              border: '1px solid var(--cor-borda-cartao)',
              borderRadius: '8px',
              padding: '12px 16px',
              marginTop: '10px',
              marginBottom: '10px',
              cursor: 'pointer',
              transition: 'all 0.2s',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              position: 'relative',
              overflow: 'hidden'
            }}
            onMouseOver={(e) => {
              e.currentTarget.style.borderColor = 'var(--cor-destaque)';
              e.currentTarget.style.boxShadow = '0 4px 10px -2px var(--cor-fundo-sutil-forte)';
            }}
            onMouseOut={(e) => {
              e.currentTarget.style.borderColor = 'var(--cor-borda-cartao)';
              e.currentTarget.style.boxShadow = 'none';
            }}
          >
            <div style={{ position: 'absolute', top: 0, left: 0, width: '4px', height: '100%', background: 'var(--cor-destaque)' }}></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--cor-texto-principal)', fontWeight: 'bold' }}>
                <div style={{ background: 'var(--cor-fundo-sutil)', padding: '6px', borderRadius: '6px', color: 'var(--cor-destaque)' }}>
                  <IconComponent size={18} />
                </div>
                {part.titulo}
              </div>
              <div style={{ fontWeight: 'bold', color: 'var(--cor-destaque)', fontSize: '1.1rem' }}>
                {part.total}
              </div>
            </div>
            <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--cor-texto-secundario)', paddingRight: '20px' }}>{part.estrategia}</p>
            <div style={{ position: 'absolute', bottom: '15px', right: '15px', color: 'var(--cor-texto-secundario)' }}>
              <ChevronRight size={18} />
            </div>
          </div>
        );
      }
    });
  };

  if (!isOpen) return null;

  return (
    <div className={styles.overlay}>
      <div className={styles.modal}>
        <div className={styles.header}>
          <div className={styles.titleArea}>
            <img src={logoYamaguchi} alt="Logo Yamaguchi" style={{ height: '36px', marginRight: '15px', objectFit: 'contain' }} />
            <div className={styles.iconWrapper}>
              <Sparkles size={22} color="#fff" />
            </div>
            <div>
              <h3>Agente Compras (IA)</h3>
              <p>Consultoria e Decisão Estratégica</p>
            </div>
          </div>

          <div className={styles.headerActions}>
            {requisicoes && requisicoes.length > 0 && (
              <div className={styles.selectorContainer}>
                <span className={styles.selectorLabel}>Requisição:</span>
                <select
                  value={req?.id || ''}
                  onChange={(e) => {
                    const escolhida = requisicoes.find(r => String(r.id) === String(e.target.value));
                    if (escolhida && onMudarReq) {
                      onMudarReq(escolhida);
                    }
                  }}
                  className={styles.reqDropdown}
                >
                  {requisicoes.map(r => {
                    const numReq = String(r.numero_requisicao || r.id).slice(-6);
                    const qtdItens = r.itens?.length || 0;
                    return (
                      <option key={r.id} value={r.id}>
                        #{numReq} ({qtdItens} {qtdItens === 1 ? 'item' : 'itens'})
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            {req && (
              <button
                type="button"
                className={styles.btnReanalisar}
                onClick={reanalisarReqAtual}
                disabled={isProcessando}
                title="Recalcular cenários e atualizar análise desta requisição"
              >
                <RefreshCw size={14} className={isProcessando ? 'spin' : ''} />
                <span>Reanalisar</span>
              </button>
            )}

            <button className={styles.closeBtn} onClick={onClose} title="Fechar assistente">
              <X size={24} />
            </button>
          </div>
        </div>

        <div className={styles.chatArea} ref={scrollRef}>
          {!req ? (
            <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--cor-texto-secundario)', margin: 'auto' }}>
              <PackageOpen size={48} style={{ margin: '0 auto 16px', opacity: 0.6, color: '#0ea5e9' }} />
              <h3 style={{ color: 'var(--cor-texto-principal)', marginBottom: '8px' }}>Selecione uma Requisição</h3>
              <p>Escolha uma requisição no seletor acima para iniciar a consultoria com a IA.</p>
            </div>
          ) : (
            <>
              {mensagens.map((msg, index) => {
                const isUser = msg.role === 'user';
                return (
                  <div key={index} className={isUser ? styles.msgWrapperUser : styles.msgWrapperAssistant}>
                    {!isUser && <div className={styles.avatarAssistant}><Bot size={18} /></div>}
                    <div className={isUser ? styles.bubbleUser : styles.bubbleAssistant}>
                      {renderMensagemConteudo(msg.content, isUser)}
                    </div>
                    {isUser && <div className={styles.avatarUser}><User size={18} /></div>}
                  </div>
                );
              })}

              {mensagens.length === 1 && !isProcessando && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '16px', padding: '0 10px', animation: 'fadeIn 0.5s' }}>
                  <button onClick={() => handleEnviarMensagem(null, 'Por favor, foque no Menor Preço possível.')} style={{ background: 'var(--cor-fundo-sutil)', border: '1px solid var(--cor-destaque)', color: 'var(--cor-destaque)', padding: '8px 14px', borderRadius: '20px', fontSize: '0.85rem', fontWeight: 'bold', cursor: 'pointer', transition: 'all 0.2s' }} onMouseOver={e => { e.currentTarget.style.background = 'var(--cor-destaque)'; e.currentTarget.style.color = 'var(--cor-texto-inverso)'; }} onMouseOut={e => { e.currentTarget.style.background = 'var(--cor-fundo-sutil)'; e.currentTarget.style.color = 'var(--cor-destaque)'; }}>💰 Focar no Menor Preço</button>
                  <button onClick={() => handleEnviarMensagem(null, 'Por favor, priorize marcas originais e de primeira linha.')} style={{ background: 'var(--cor-fundo-sutil)', border: '1px solid var(--cor-destaque)', color: 'var(--cor-destaque)', padding: '8px 14px', borderRadius: '20px', fontSize: '0.85rem', fontWeight: 'bold', cursor: 'pointer', transition: 'all 0.2s' }} onMouseOver={e => { e.currentTarget.style.background = 'var(--cor-destaque)'; e.currentTarget.style.color = 'var(--cor-texto-inverso)'; }} onMouseOut={e => { e.currentTarget.style.background = 'var(--cor-fundo-sutil)'; e.currentTarget.style.color = 'var(--cor-destaque)'; }}>🏆 Priorizar Marcas Originais</button>
                  <button onClick={() => handleEnviarMensagem(null, 'Tenho urgência! Priorize o fornecedor com a entrega mais rápida.')} style={{ background: 'var(--cor-fundo-sutil)', border: '1px solid var(--cor-destaque)', color: 'var(--cor-destaque)', padding: '8px 14px', borderRadius: '20px', fontSize: '0.85rem', fontWeight: 'bold', cursor: 'pointer', transition: 'all 0.2s' }} onMouseOver={e => { e.currentTarget.style.background = 'var(--cor-destaque)'; e.currentTarget.style.color = 'var(--cor-texto-inverso)'; }} onMouseOut={e => { e.currentTarget.style.background = 'var(--cor-fundo-sutil)'; e.currentTarget.style.color = 'var(--cor-destaque)'; }}>⚡ Urgência (Rapidez)</button>
                  <button onClick={() => handleEnviarMensagem(null, 'Faça a análise padrão mostrando cenários variados de Custo, Rapidez e Equilíbrio.')} style={{ background: 'var(--cor-fundo-sutil)', border: '1px solid var(--cor-destaque)', color: 'var(--cor-destaque)', padding: '8px 14px', borderRadius: '20px', fontSize: '0.85rem', fontWeight: 'bold', cursor: 'pointer', transition: 'all 0.2s' }} onMouseOver={e => { e.currentTarget.style.background = 'var(--cor-destaque)'; e.currentTarget.style.color = 'var(--cor-texto-inverso)'; }} onMouseOut={e => { e.currentTarget.style.background = 'var(--cor-fundo-sutil)'; e.currentTarget.style.color = 'var(--cor-destaque)'; }}>⚖️ Análise Padrão</button>
                </div>
              )}

              {isProcessando && mensagens.length > 0 && (
                <div className={styles.msgWrapperAssistant}>
                  <div className={styles.avatarAssistant}><Bot size={18} /></div>
                  <div className={styles.bubbleAssistant}>
                    <Loader2 size={16} className="spin" /> Analisando propostas...
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <form className={styles.inputArea} onSubmit={handleEnviarMensagem}>
          <input
            type="text"
            placeholder="Ex: 'Prefiro prazo rápido' ou 'O que acha do frete?'..."
            value={digitando}
            onChange={(e) => setDigitando(e.target.value)}
            disabled={isProcessando}
          />
          <button type="submit" disabled={!digitando.trim() || isProcessando}>
            <Send size={20} />
          </button>
        </form>
      </div>

      {/* Modal de Detalhes do Cenário */}
      {cenarioDetalhe && (
        <div
          style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.8)', zIndex: 10001, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
          onClick={() => setCenarioDetalhe(null)}
        >
          <div
            style={{
              background: 'var(--cor-fundo-cartao)',
              width: '1420px',
              maxWidth: '98vw',
              height: '94vh',
              maxHeight: '94vh',
              borderRadius: '14px',
              boxShadow: '0 30px 60px -15px rgba(0,0,0,0.6)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              position: 'relative',
              border: '1px solid var(--cor-borda-cartao)'
            }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{ height: '6px', background: 'var(--cor-destaque)', flexShrink: 0 }}></div>

            <div id="print-area-modal" style={{ flex: 1, overflowY: 'auto', padding: '24px 34px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid var(--cor-borda-cartao)', paddingBottom: '16px', marginBottom: '18px', gap: '15px' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '4px' }}>
                    <h2 style={{ margin: 0, color: 'var(--cor-texto-principal)', fontSize: '1.4rem', fontWeight: '900', textTransform: 'uppercase', letterSpacing: '-0.3px' }}>
                      Carta de Cotação Nº {String(req?.numero_requisicao || req?.id).slice(-6)}
                    </h2>
                    <span style={{ background: 'var(--cor-fundo-sutil-forte)', color: 'var(--cor-destaque)', padding: '3px 12px', borderRadius: '6px', fontSize: '0.82rem', fontWeight: '800', border: '1px solid var(--cor-borda-cartao)' }}>
                      {cenarioDetalhe.titulo}
                    </span>
                  </div>
                  <p style={{ margin: 0, color: 'var(--cor-texto-secundario)', fontSize: '0.9rem' }}>
                    Cenário Estratégico Homologado pelo Consultor IA de Suprimentos
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '24px' }}>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '0.78rem', color: 'var(--cor-texto-secundario)', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Investimento Total</div>
                    <div className="total" style={{ fontSize: '1.9rem', fontWeight: '900', color: 'var(--cor-sucesso)', lineHeight: 1.1 }}>{cenarioDetalhe.total}</div>
                  </div>
                  <button
                    onClick={() => setCenarioDetalhe(null)}
                    style={{ background: 'var(--cor-fundo-secundario)', border: '1px solid var(--cor-borda-cartao)', borderRadius: '8px', width: '38px', height: '38px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--cor-texto-secundario)', transition: 'all 0.2s' }}
                    onMouseOver={e => { e.currentTarget.style.color = 'var(--cor-destaque)'; e.currentTarget.style.borderColor = 'var(--cor-destaque)'; }}
                    onMouseOut={e => { e.currentTarget.style.color = 'var(--cor-texto-secundario)'; e.currentTarget.style.borderColor = 'var(--cor-borda-cartao)'; }}
                    title="Fechar modal"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              <div style={{ marginBottom: '22px' }}>
                <h4 style={{ margin: '0 0 8px 0', color: 'var(--cor-texto-principal)', fontSize: '0.85rem', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Estratégia Recomendada</h4>
                <div className="resumo" style={{ background: 'var(--cor-fundo-secundario)', borderLeft: '4px solid var(--cor-destaque)', padding: '12px 18px', color: 'var(--cor-texto-principal)', fontSize: '0.95rem', fontStyle: 'italic', lineHeight: '1.5', borderRadius: '0 8px 8px 0' }}>
                  "{cenarioDetalhe.estrategia}"
                </div>
              </div>

              <div style={{ marginBottom: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <h4 style={{ margin: 0, color: 'var(--cor-texto-principal)', fontSize: '0.85rem', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Composição dos Itens</h4>
                  <span style={{ fontSize: '0.82rem', color: 'var(--cor-texto-secundario)', fontWeight: '600' }}>
                    {cenarioDetalhe.detalhes.split('\n').filter(line => line.trim()).length} item(ns) cotado(s)
                  </span>
                </div>

                {/* Visualização de Tela (Tabela Organizada por Fornecedor, Peça, Qtd/Litro, Preço Unitário e Total) */}
                <div className="hideOnPrint" style={{ border: '1px solid var(--cor-borda-cartao)', borderRadius: '8px', overflow: 'hidden', background: 'var(--cor-fundo-cartao)', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.92rem' }}>
                    <thead>
                      <tr style={{ background: 'var(--cor-fundo-secundario)', borderBottom: '2px solid var(--cor-borda-cartao)', textAlign: 'left' }}>
                        <th style={{ padding: '12px 16px', color: 'var(--cor-texto-secundario)', fontWeight: '700', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.5px', width: '23%' }}>Fornecedor</th>
                        <th style={{ padding: '12px 16px', color: 'var(--cor-texto-secundario)', fontWeight: '700', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.5px', width: '35%' }}>Peça / Produto</th>
                        <th style={{ padding: '12px 16px', color: 'var(--cor-texto-secundario)', fontWeight: '700', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.5px', textAlign: 'center', width: '8%', whiteSpace: 'nowrap' }}>Qtd / Litro</th>
                        <th style={{ padding: '12px 16px', color: 'var(--cor-texto-secundario)', fontWeight: '700', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.5px', textAlign: 'right', width: '11%', whiteSpace: 'nowrap' }}>Preço Unit.</th>
                        <th style={{ padding: '12px 16px', color: 'var(--cor-texto-secundario)', fontWeight: '700', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.5px', textAlign: 'center', width: '8%', whiteSpace: 'nowrap' }}>Prazo</th>
                        <th style={{ padding: '12px 16px', color: 'var(--cor-texto-secundario)', fontWeight: '700', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.5px', textAlign: 'right', width: '15%', whiteSpace: 'nowrap' }}>Valor Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cenarioDetalhe.detalhes.split('\n').filter(line => line.trim()).map((line, idx) => {
                        const colunas = line.split('|').map(c => c.trim());
                        if (colunas.length < 5) {
                          return (
                            <tr key={idx} style={{ borderBottom: '1px solid var(--cor-borda-cartao)' }}>
                              <td colSpan={6} style={{ padding: '12px 16px', color: 'var(--cor-texto-principal)' }}>
                                {line.replace(/^-\s*/, '')}
                              </td>
                            </tr>
                          );
                        }

                        const fornecedor = colunas[0];
                        const produto = colunas[1];
                        const qtd = colunas[2];
                        const precoUnit = colunas[3];

                        let col4 = colunas[4] || '';
                        let col5 = colunas[5] || '';
                        let valorTotal = '';
                        let prazo = '';

                        if (col4.includes('dia') || col4.includes('d') || (!col4.includes('R$') && col5.includes('R$'))) {
                          prazo = col4;
                          valorTotal = col5;
                        } else {
                          valorTotal = col4;
                          prazo = col5;
                        }
                        if (!prazo || prazo === '-') prazo = '2 dias';

                        return (
                          <tr
                            key={idx}
                            style={{
                              borderBottom: '1px solid var(--cor-borda-cartao)',
                              background: idx % 2 === 0 ? 'var(--cor-fundo-cartao)' : 'var(--cor-fundo-secundario)',
                              transition: 'background 0.15s ease'
                            }}
                          >
                            <td style={{ padding: '14px 16px', fontWeight: '700', color: 'var(--cor-texto-principal)' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <CheckCircle size={16} color="var(--cor-sucesso)" />
                                <span>{fornecedor}</span>
                              </div>
                            </td>
                            <td style={{ padding: '14px 16px', color: 'var(--cor-texto-principal)', fontWeight: '600' }}>
                              {produto}
                            </td>
                            <td style={{ padding: '14px 16px', textAlign: 'center', color: 'var(--cor-texto-principal)', fontWeight: '700', whiteSpace: 'nowrap' }}>
                              <span style={{ background: 'var(--cor-fundo-sutil-forte)', padding: '4px 12px', borderRadius: '6px', fontSize: '0.88rem', border: '1px solid var(--cor-borda-cartao)' }}>
                                {qtd}
                              </span>
                            </td>
                            <td style={{ padding: '14px 16px', textAlign: 'right', color: 'var(--cor-texto-secundario)', fontWeight: '600', whiteSpace: 'nowrap' }}>
                              {precoUnit}
                            </td>
                            <td style={{ padding: '14px 16px', textAlign: 'center', color: 'var(--cor-texto-secundario)', fontSize: '0.88rem', fontWeight: '500', whiteSpace: 'nowrap' }}>
                              {prazo}
                            </td>
                            <td style={{ padding: '14px 18px', textAlign: 'right', fontWeight: '800', color: 'var(--cor-sucesso)', fontSize: '1.05rem', whiteSpace: 'nowrap' }}>
                              {valorTotal}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div style={{ padding: '16px 34px', background: 'var(--cor-fundo-secundario)', borderTop: '1px solid var(--cor-borda-cartao)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
              <button
                onClick={handlePrint}
                style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--cor-fundo-cartao)', color: 'var(--cor-texto-principal)', border: '1px solid var(--cor-borda-cartao)', padding: '10px 22px', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer', fontSize: '0.92rem', transition: 'all 0.2s' }}
                onMouseOver={e => e.currentTarget.style.background = 'var(--cor-fundo-sutil)'} onMouseOut={e => e.currentTarget.style.background = 'var(--cor-fundo-cartao)'}
              >
                <Printer size={18} /> Imprimir Cotação
              </button>

              <div style={{ display: 'flex', gap: '12px' }}>
                <button
                  onClick={() => setCenarioDetalhe(null)}
                  style={{ background: 'transparent', color: 'var(--cor-texto-secundario)', border: '1px solid var(--cor-borda-cartao)', padding: '10px 20px', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer', fontSize: '0.92rem', transition: 'all 0.2s' }}
                  onMouseOver={e => { e.currentTarget.style.color = 'var(--cor-texto-principal)'; e.currentTarget.style.background = 'var(--cor-fundo-sutil)'; }}
                  onMouseOut={e => { e.currentTarget.style.color = 'var(--cor-texto-secundario)'; e.currentTarget.style.background = 'transparent'; }}
                >
                  Fechar
                </button>
                <button
                  onClick={salvarCotacaoNoArquivo}
                  disabled={salvandoArquivo}
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--cor-destaque)', color: 'var(--cor-texto-inverso)', border: 'none', padding: '10px 22px', borderRadius: '8px', fontWeight: 'bold', cursor: salvandoArquivo ? 'not-allowed' : 'pointer', fontSize: '0.92rem', transition: 'all 0.2s', opacity: salvandoArquivo ? 0.6 : 1 }}
                  onMouseOver={e => !salvandoArquivo && (e.currentTarget.style.filter = 'brightness(1.1)')}
                  onMouseOut={e => !salvandoArquivo && (e.currentTarget.style.filter = 'brightness(1)')}
                >
                  <Check size={18} /> {salvandoArquivo ? 'Salvando...' : 'Salvar no Arquivo'}
                </button>
                <button
                  onClick={() => {
                    alert('As peças deste cenário foram selecionadas. Vá até a tabela e clique em "Gerar Pedido" para concluir na Omie.');
                    setCenarioDetalhe(null);
                  }}
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--cor-sucesso)', color: 'var(--cor-texto-inverso)', border: 'none', padding: '10px 22px', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer', fontSize: '0.92rem', transition: 'all 0.2s' }}
                  onMouseOver={e => e.currentTarget.style.opacity = '0.9'} onMouseOut={e => e.currentTarget.style.opacity = '1'}
                >
                  <Check size={18} /> Salvar / Selecionar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ChatConsultorGlobal;
