import dotenv from 'dotenv';
import { PDFParse } from 'pdf-parse';
import {
  validarCpfCnpj,
  ehDocumentoProprioEmpresa
} from '../utils/documentoValidator.js';

dotenv.config();

// Cadeia otimizada por velocidade e disponibilidade real no Plano Gratuito e Pago
const MODELOS_GEMINI_PADRAO = [
  { nome: 'gemini-3-flash-preview', thinkingZero: true },
  { nome: 'gemini-3.1-flash-lite', thinkingZero: false },
  { nome: 'gemini-flash-lite-latest', thinkingZero: false },
  { nome: 'gemini-3.5-flash-lite', thinkingZero: false }
];

const MODELOS_GEMINI_PRO = [
  { nome: 'gemini-3-flash-preview', thinkingZero: true },
  { nome: 'gemini-3.1-pro-preview', thinkingZero: false },
  { nome: 'gemini-3.1-flash-lite', thinkingZero: false },
  { nome: 'gemini-flash-lite-latest', thinkingZero: false }
];

const SCHEMA_EXTRACAO_ORCAMENTO = {
  type: 'OBJECT',
  properties: {
    fornecedor: {
      type: 'STRING',
      nullable: true,
      description: 'Nome ou razão social do fornecedor emitente da proposta (não confundir com YamaService / Kazunori Yamaguchi). Retornar null se for cotação informal sem cabeçalho.'
    },
    cnpjEmitente: {
      type: 'STRING',
      nullable: true,
      description: 'CNPJ (14 dígitos) ou CPF (11 dígitos) do fornecedor emitente. Retornar null se for cotação informal ou não existir.'
    },
    cnpjDestinatario: {
      type: 'STRING',
      nullable: true,
      description: 'CNPJ ou CPF do comprador/cliente destinatário (ex: YamaService / Kazunori Yamaguchi), se presente.'
    },
    prazoEntregaDias: {
      type: 'INTEGER',
      nullable: true,
      description: 'Prazo de entrega em dias inteiros. Se imediato/pronta entrega, usar 0. Se não informado, usar 2.'
    },
    valorFrete: {
      type: 'NUMBER',
      nullable: true,
      description: 'Valor total do frete destacado em Reais. Retornar 0 se não houver frete.'
    },
    tipoFrete: {
      type: 'STRING',
      nullable: true,
      description: 'Modalidade do frete se informada na proposta (ex: CIF, FOB).'
    },
    valorIpiTotal: {
      type: 'NUMBER',
      nullable: true,
      description: 'Total de IPI destacado no cabeçalho/rodapé da proposta em Reais. Retornar 0 se não houver.'
    },
    valorStTotal: {
      type: 'NUMBER',
      nullable: true,
      description: 'Total de ICMS-ST destacado no cabeçalho/rodapé da proposta em Reais. Retornar 0 se não houver.'
    },
    subtotalProdutos: {
      type: 'NUMBER',
      nullable: true,
      description: 'Soma subtotal dos produtos (antes de desconto geral de rodapé, impostos IPI/ST e frete) conforme impresso no documento.'
    },
    tipoDescontoGeral: {
      type: 'STRING',
      nullable: true,
      enum: ['percentual', 'valor'],
      description: "Modalidade do desconto geral concedido sobre toda a proposta no cabeçalho/rodapé ('percentual' para % ou 'valor' para R$). Retornar null se não houver desconto geral."
    },
    descontoGeral: {
      type: 'NUMBER',
      nullable: true,
      description: 'Percentual (%) de desconto geral concedido sobre toda a proposta no cabeçalho/rodapé (0 a 100). Retornar 0 se não houver ou se o desconto for em R$.'
    },
    valorDescontoGeral: {
      type: 'NUMBER',
      nullable: true,
      description: 'Valor fixo em Reais (R$) de desconto geral concedido no cabeçalho/rodapé sobre toda a proposta. Retornar 0 se não houver ou se o desconto for apenas em %.'
    },
    valorTotalGeral: {
      type: 'NUMBER',
      nullable: true,
      description: 'Valor total geral final líquido da proposta/nota em Reais (produtos líquidos após descontos + IPI + ST + frete).'
    },
    conferenciaGeral: {
      type: 'OBJECT',
      properties: {
        somaItens: { type: 'NUMBER' },
        somaComFrete: { type: 'NUMBER' },
        diferencaParaTotalDocumento: { type: 'NUMBER' },
        bateu: { type: 'BOOLEAN' }
      },
      required: ['somaItens', 'somaComFrete', 'diferencaParaTotalDocumento', 'bateu']
    },
    itens: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          itemIndex: { type: 'INTEGER', nullable: true },
          codigo: { type: 'STRING', nullable: true },
          codigoFornecedor: {
            type: 'STRING',
            nullable: true,
            description: 'Código ou SKU de catálogo/referência do produto no fornecedor (ex: 482870, 89435). Retornar null se não houver código visível na proposta.'
          },
          descricao: { type: 'STRING' },
          descricaoFornecedor: {
            type: 'STRING',
            nullable: true,
            description: 'Descrição completa e exata do produto como impressa no orçamento do fornecedor (ex: DISCO CORTE INOX 115X1,0X22,23MM STD - BOSCH).'
          },
          tipoUnidade: { type: 'STRING', nullable: true },
          quantidadeCotada: { type: 'NUMBER', nullable: true },
          quantidadePacote: { type: 'NUMBER', nullable: true },
          valorUnitario: {
            type: 'NUMBER',
            nullable: true,
            description: 'Preço unitário bruto do produto/embalagem cotada (antes de desconto da linha/geral e antes de IPI/ST) quando o documento explicitar desconto na linha; ou preço unitário líquido quando não houver coluna de desconto. Se estiver por peça solta mas a Qtd. for embalagens, ajuste pela embalagem.'
          },
          tipoDesconto: {
            type: 'STRING',
            nullable: true,
            enum: ['percentual', 'valor'],
            description: "Modalidade do desconto específico destacado nesta linha ('percentual' para % ou 'valor' para R$). Retornar null se não houver desconto explícito nesta linha."
          },
          desconto: {
            type: 'NUMBER',
            nullable: true,
            description: 'Percentual (%) de desconto específico desta linha (0 a 100). Retornar 0 se não houver.'
          },
          valorDesconto: {
            type: 'NUMBER',
            nullable: true,
            description: 'Valor total em Reais (R$) de desconto concedido especificamente nesta linha (não confundir com desconto geral do rodapé). Retornar 0 se não houver.'
          },
          valorProdutos: {
            type: 'NUMBER',
            nullable: true,
            description: 'Subtotal líquido dos produtos da linha APÓS desconto da linha e ANTES de desconto geral de rodapé, IPI e ST (ex: coluna VALOR = 206.22).'
          },
          valorIpi: {
            type: 'NUMBER',
            nullable: true,
            description: 'Valor em Reais de IPI destacado nesta linha (ex: 10.72 ou 3.93). Retornar 0 se isento/não destacado.'
          },
          valorSt: {
            type: 'NUMBER',
            nullable: true,
            description: 'Valor em Reais de ICMS-ST / Substituição Tributária destacado nesta linha. Retornar 0 se não destacado.'
          },
          valorTotal: {
            type: 'NUMBER',
            nullable: true,
            description: 'Valor TOTAL final da linha em Reais INCLUINDO IPI e ST destacados na linha (ex: 206.22 + 10.72 = 216.95).'
          },
          quantidade: { type: 'NUMBER', nullable: true },
          marca: {
            type: 'STRING',
            nullable: true,
            description: 'Marca ou fabricante ofertado pelo fornecedor (ex: BOSCH, CISER, WORKER, DE TONI, NORTON). Se estiver contida no texto do item como "PRODUTO - MARCA", extraia a marca aqui.'
          },
          previsaoDias: { type: 'INTEGER', nullable: true },
          confianca: { type: 'INTEGER' },
          alerta: {
            type: 'STRING',
            nullable: true,
            enum: ['DIVERGENCIA_QTD', 'UNIDADE_DIFERENTE', 'NAO_ENCONTRADO', 'DIVERGENCIA_CALCULO', 'PRECO_NAO_INFORMADO']
          },
          conferenciaLinha: {
            type: 'OBJECT',
            properties: {
              calculado: { type: 'NUMBER' },
              impresso: { type: 'NUMBER' },
              bateu: { type: 'BOOLEAN' }
            },
            required: ['calculado', 'impresso', 'bateu']
          }
        },
        required: [
          'descricao',
          'confianca',
          'conferenciaLinha'
        ]
      }
    }
  },
  required: [
    'conferenciaGeral',
    'itens'
  ]
};

async function extrairTextoLocalPdf(buffer) {
  try {
    const parser = new PDFParse({ data: buffer });
    const result = await parser.getText();
    await parser.destroy();
    return result?.text || '';
  } catch {
    try {
      const pdf = (await import('pdf-parse')).default;
      const result = await pdf(buffer);
      return result?.text || '';
    } catch {
      return '';
    }
  }
}

async function chamarGeminiComFallback(basePayload, opcoes = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === '') {
    throw new Error('GEMINI_API_KEY não configurada no arquivo .env! Configure a variável GEMINI_API_KEY no arquivo .env do servidor.');
  }

  const modelos = opcoes.usarPro ? MODELOS_GEMINI_PRO : MODELOS_GEMINI_PADRAO;
  const timeoutMs = Number(opcoes.timeoutMs) || 25000;

  let ultimoErro = null;
  for (const cfg of modelos) {
    const modelo = typeof cfg === 'string' ? cfg : cfg.nome;
    const aplicarThinkingZero = typeof cfg === 'object' && cfg.thinkingZero && basePayload.generationConfig;

    const payloadModelo = {
      ...basePayload,
      generationConfig: basePayload.generationConfig
        ? {
            ...basePayload.generationConfig,
            ...(aplicarThinkingZero ? { thinkingConfig: { thinkingBudget: 0 } } : {})
          }
        : undefined
    };

    for (let tentativa = 1; tentativa <= 2; tentativa++) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${apiKey}`;
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payloadModelo),
          signal: AbortSignal.timeout(timeoutMs)
        });

        if (response.ok) {
          return await response.json();
        }

        const errTxt = await response.text();
        if (response.status === 503 && tentativa < 2) {
          console.warn(`[Gemini] Modelo ${modelo} ocupado (503). Aguardando 1s...`);
          await new Promise(r => setTimeout(r, 1000));
          continue;
        }

        let parsedMsg = errTxt;
        try {
          const parsed = JSON.parse(errTxt);
          if (parsed?.error?.message) parsedMsg = parsed.error.message;
        } catch (_) {}

        ultimoErro = new Error(`Erro na API do Gemini (${modelo}) HTTP ${response.status}: ${parsedMsg}`);
        console.warn(`[Gemini] Modelo ${modelo} retornou status ${response.status}. Tentando próximo...`);
        break;
      } catch (err) {
        ultimoErro = err;
        console.warn(`[Gemini] Falha/Timeout no modelo ${modelo}: ${err.message}. Tentando próximo...`);
        break;
      }
    }
  }

  throw ultimoErro || new Error('Todos os modelos do Gemini falharam.');
}

function construirPromptExtracao(itensRequisicao = []) {
  let promptTexto = `Papel: Você é um auditor financeiro especialista em cotações comerciais da YamaService (Kazunori Yamaguchi).

Objetivo: Extraia os dados da cotação rigorosamente no schema JSON configurado, de forma objetiva e precisa.

Regras de Identificação de Empresa, CNPJ e Propostas Informais:
1. Diferencie EMITENTE (Fornecedor) de DESTINATÁRIO (YamaService / Kazunori Yamaguchi, CNPJ raiz 04.203.372 ou 04.203.722).
2. Leia CNPJ/CPF mesmo dentro de logotipo, cabeçalho em imagem, carimbo ou rodapé sem pontuação.
3. Preencha "cnpjEmitente" APENAS com o CNPJ/CPF do fornecedor emitente (nunca o da YamaService). Se for proposta informal (WhatsApp/sem CNPJ), retorne "cnpjEmitente": null e extraia todos os itens normalmente.

Regras de Extração de Itens, Descontos, Impostos (IPI/ST), Frete, Embalagens e Conferência:
1. Leia cada linha da tabela mantendo o alinhamento exato da linha: Código do Fornecedor (SKU/Ref do fornecedor em "codigoFornecedor"), Descrição Completa do Fornecedor em "descricaoFornecedor", Marca ofertada (inclusive de sufixos "- MARCA" como "- BOSCH", "- CISER", "- WORKER", "- DE TONI" ou coluna própria em "marca"), Embalagem/Unidade ("tipoUnidade"), Capacidade ("quantidadePacote"), Quantidade ("quantidadeCotada"), Preço Unitário Líquido dos produtos, IPI, ST e Valor Total Final.
2. REGRA DE OURO PARA DESCONTOS (POR ITEM E GERAL), IPI E ST:
   - Se uma linha explicitar Preço Unitário + coluna de Desconto (% ou R$) + Total da linha: extraia o "valorUnitario" BRUTO da tabela, preencha "tipoDesconto" ("percentual" ou "valor"), "desconto" (%) ou "valorDesconto" (R$), coloque em "valorProdutos" o líquido da linha (após o desconto do item, antes de IPI/ST) e em "valorTotal" o total final da linha com IPI/ST.
   - Se a linha trouxer apenas Valor Líquido sem coluna/indicação de % ou R$ de desconto, use o valor líquido em "valorUnitario" e retorne desconto: 0 e valorDesconto: 0.
   - Se a proposta tiver DESCONTO GERAL no cabeçalho ou rodapé (ex.: "Desconto Comercial: 5%" ou "Desconto no Total: R$ 150,00"): extraia em "tipoDescontoGeral" ("percentual" ou "valor") e em "descontoGeral" (%) ou "valorDescontoGeral" (R$). NÃO dilua manualmente o desconto do rodapé dentro dos itens quando ele estiver destacado apenas no rodapé, e extraia o "valorTotalGeral" final já com o desconto aplicado.
   - Se houver colunas de impostos destacados por linha (ex.: "VALOR" = 206.22, "IPI" = 10.72, "ST" = 0.00, "TOTAL" = 216.95), preencha: "valorProdutos" = 206.22, "valorIpi" = 10.72, "valorSt" = 0, e "valorTotal" = 216.95 (TOTAL final com impostos).
   - Se "valorProdutos" divergir do preço por embalagem (ex.: preço exibido por peça unitária enquanto a Qtd. está em caixas/embalagens), informe o "valorUnitario" correspondente à embalagem cotada (sem imposto embutido).
3. FRETE E TOTAIS GERAIS: Extraia sempre "valorFrete" do cabeçalho ou rodapé (ex.: "Valor do Frete: R$ 150,00" -> 150.00; se CIF/Grátis/R$ 0,00 -> 0), além de "valorIpiTotal", "valorStTotal", "subtotalProdutos", desconto geral ("tipoDescontoGeral", "descontoGeral", "valorDescontoGeral") e "valorTotalGeral" (total final líquido da nota/pedido).
4. ITENS SEM PREÇO / "SOB CONSULTA" / "A COMBINAR": Retorne valorUnitario: 0, valorProdutos: 0, valorIpi: 0, valorSt: 0, valorTotal: 0 e alerta: "PRECO_NAO_INFORMADO".
5. NUNCA confunda quantidade de embalagens faturadas ("quantidadeCotada", ex: 2 baldes ou 16 CXC) com capacidade interna ("quantidadePacote", ex: 20 litros -> tipoUnidade: "Balde", quantidadeCotada: 2, quantidadePacote: 20; ou 16 CXC/50 -> tipoUnidade: "CXC", quantidadeCotada: 16, quantidadePacote: 50). Se a coluna EMB indicar "PEC / 1" mas a descrição explicitar "50PC" ou "c/ 50", use quantidadePacote: 50. Unidade simples tem quantidadePacote: 1.
6. Prazo de Entrega em dias inteiros ("IMEDIATO"/"PRONTA ENTREGA" = 0; não informado = 2).
7. Preencha conferenciaLinha (((qtd * unit) - descontoItem) + ipi + st = valorTotal) e conferenciaGeral ((somaItens - descontoGeral) + frete = valorTotalGeral).`;

  if (Array.isArray(itensRequisicao) && itensRequisicao.length > 0) {
    const lista = itensRequisicao
      .map((i, idx) => `- itemIndex: ${idx} | codigo: ${i.codigo} | descricao: ${i.descricao} | quantidade: ${i.quantidade} | unidade: ${i.unidade || 'UN'}`)
      .join('\n');
    promptTexto += `

CONCILIAÇÃO OBRIGATÓRIA COM A REQUISIÇÃO:
${lista}
- Vincule cada item da requisição acima à linha exata da proposta (atenção a modelos próximos: FS 160 vs FS 161, 4119 vs 4147, múltiplos "NOVO").
- Copie "itemIndex", "codigo" e "descricao" da requisição.
- Preencha "codigoFornecedor" com o código/SKU próprio do catálogo do fornecedor (ex: 482870, 89435) ou null se não constar.
- Preencha "descricaoFornecedor" rigorosamente com o texto impresso na proposta do fornecedor (ex: "DISCO CORTE INOX 115X1,0X22,23MM STD - BOSCH").
- Preencha "marca" com a marca/fabricante ofertado pelo fornecedor. Se a marca constar no final da descrição após hífen ou traço (ex: "BARRA ROSCADA 1M - CISER"), extraia "CISER" no campo "marca".
- Item sem preço ("Sob Consulta"/"A Combinar"): valorUnitario: 0, valorTotal: 0, alerta: "PRECO_NAO_INFORMADO".
- Item ausente na proposta: valorUnitario: 0, valorTotal: 0, quantidadeCotada: 0, quantidadePacote: 1, alerta: "NAO_ENCONTRADO", confianca: 0.`;
  }

  return promptTexto;
}

function posProcessarResultadoIA(jsonConvertido, fallbackTexto = '') {
  if (!jsonConvertido || typeof jsonConvertido !== 'object') {
    throw new Error('Resposta JSON inválida retornada pela IA.');
  }

  const checkEmitente = validarCpfCnpj(jsonConvertido.cnpjEmitente || jsonConvertido.cnpj);
  const checkDestinatario = validarCpfCnpj(jsonConvertido.cnpjDestinatario);

  let cnpjEmitenteLimpo = null;
  if (checkEmitente.valido && !ehDocumentoProprioEmpresa(checkEmitente.digitos)) {
    cnpjEmitenteLimpo = checkEmitente.digitos;
  }

  const cnpjDestinatarioLimpo = checkDestinatario.valido ? checkDestinatario.digitos : null;

  jsonConvertido.fornecedor = (jsonConvertido.fornecedor || '').trim() || 'Fornecedor (Cotação Informal)';
  jsonConvertido.cnpjEmitente = cnpjEmitenteLimpo;
  jsonConvertido.cnpjDestinatario = cnpjDestinatarioLimpo;
  jsonConvertido.cnpj = cnpjEmitenteLimpo;
  jsonConvertido.cotacaoInformal = !cnpjEmitenteLimpo;
  jsonConvertido.prazoEntregaDias = Number.isFinite(Number(jsonConvertido.prazoEntregaDias))
    ? Number(jsonConvertido.prazoEntregaDias)
    : 2;
  jsonConvertido.valorFrete = Number(jsonConvertido.valorFrete) || 0;
  jsonConvertido.tipoFrete = jsonConvertido.tipoFrete ? String(jsonConvertido.tipoFrete).trim() : null;

  let somaProdutosReal = 0;
  let somaIpiItens = 0;
  let somaStItens = 0;
  let somaItensReal = 0;
  const prazoDefault = jsonConvertido.prazoEntregaDias;

  const itensNormalizados = Array.isArray(jsonConvertido.itens)
    ? jsonConvertido.itens.map((item) => {
        const qtdCotada = Number(item.quantidadeCotada ?? item.quantidade) || 0;
        let valorUnit = item.valorUnitario !== null && item.valorUnitario !== undefined
          ? (Number(item.valorUnitario) || 0)
          : 0;
        const valorIpi = Math.max(0, Number(item.valorIpi) || 0);
        const valorSt = Math.max(0, Number(item.valorSt) || 0);
        const impostoLinha = Number((valorIpi + valorSt).toFixed(2));
        const valorProdutosDoc = item.valorProdutos !== null && item.valorProdutos !== undefined
          ? (Number(item.valorProdutos) || 0)
          : 0;
        const valorTotalDoc = item.valorTotal !== null && item.valorTotal !== undefined
          ? (Number(item.valorTotal) || 0)
          : 0;

        const tipoDescRaw = String(item.tipoDesconto || '').trim().toLowerCase();
        let descPct = tipoDescRaw === 'valor' ? 0 : Math.max(0, Math.min(100, Number(item.desconto) || 0));
        let descValor = tipoDescRaw === 'percentual' ? 0 : Math.max(0, Number(item.valorDesconto) || 0);
        if (!tipoDescRaw && descPct > 0 && descValor > 0) {
          // Quando a IA devolve ambos equivalentes sem especificar tipo, prioriza percentual
          descValor = 0;
        }
        const tipoDesconto = descValor > 0 ? 'valor' : (descPct > 0 ? 'percentual' : null);

        // Base de produtos antes dos impostos para ajustar valorUnitario (embalagem vs unitário) sem incorporar IPI/ST no unitário
        const baseProdutosDoc = valorProdutosDoc > 0
          ? valorProdutosDoc
          : (valorTotalDoc > 0 && impostoLinha > 0 && valorTotalDoc > impostoLinha
              ? Number((valorTotalDoc - impostoLinha).toFixed(2))
              : valorTotalDoc);

        const fatorDescItem = Math.max(0.0001, 1 - (descPct / 100));
        if (qtdCotada > 0 && baseProdutosDoc > 0 && valorUnit > 0) {
          const calcAposDesc = Number(Math.max(0, ((qtdCotada * valorUnit) * (1 - descPct / 100)) - descValor).toFixed(2));
          if (Math.abs(calcAposDesc - baseProdutosDoc) > 0.05) {
            if (descPct === 0 && descValor === 0) {
              valorUnit = Number((baseProdutosDoc / qtdCotada).toFixed(4));
            } else if (descPct < 100) {
              valorUnit = Number((((baseProdutosDoc + descValor) / fatorDescItem) / qtdCotada).toFixed(4));
            }
          }
        } else if (qtdCotada > 0 && baseProdutosDoc > 0 && valorUnit <= 0) {
          valorUnit = descPct < 100
            ? Number((((baseProdutosDoc + descValor) / fatorDescItem) / qtdCotada).toFixed(4))
            : Number((baseProdutosDoc / qtdCotada).toFixed(4));
        }

        const semPreco = valorUnit <= 0;
        const brutoLinhaCalc = semPreco ? 0 : Number((qtdCotada * valorUnit).toFixed(2));
        const aposDescCalc = semPreco
          ? 0
          : Number(Math.max(0, ((qtdCotada * valorUnit) * (1 - descPct / 100)) - descValor).toFixed(2));
        const subtotalProdutosLinha = semPreco
          ? 0
          : (baseProdutosDoc > 0 ? baseProdutosDoc : aposDescCalc);
        const totalLinha = semPreco
          ? 0
          : (valorTotalDoc > 0
              ? Math.max(valorTotalDoc, Number((subtotalProdutosLinha + impostoLinha).toFixed(2)) - 0.05 > valorTotalDoc ? Number((subtotalProdutosLinha + impostoLinha).toFixed(2)) : valorTotalDoc)
              : Number((subtotalProdutosLinha + impostoLinha).toFixed(2)));

        somaProdutosReal += subtotalProdutosLinha;
        somaIpiItens += semPreco ? 0 : valorIpi;
        somaStItens += semPreco ? 0 : valorSt;
        somaItensReal += totalLinha;

        const calculado = Number((aposDescCalc + (semPreco ? 0 : impostoLinha)).toFixed(2));
        const bateuLinha = semPreco ? true : Math.abs(calculado - totalLinha) <= 0.05;

        let alertaFinal = item.alerta || null;
        if (semPreco && alertaFinal !== 'NAO_ENCONTRADO') {
          alertaFinal = 'PRECO_NAO_INFORMADO';
        }

        const codFornLimpo = item.codigoFornecedor ? String(item.codigoFornecedor).trim() : null;
        const descFornLimpa = item.descricaoFornecedor ? String(item.descricaoFornecedor).trim() : (item.descricao ? String(item.descricao).trim() : '');
        const marcaLimpa = item.marca ? String(item.marca).trim() : '';

        return {
          ...item,
          codigoFornecedor: codFornLimpo,
          descricaoFornecedor: descFornLimpa,
          marca: marcaLimpa,
          tipoUnidade: item.tipoUnidade || 'Unidade',
          quantidadeCotada: qtdCotada,
          quantidade: qtdCotada || Number(item.quantidade) || 0,
          quantidadePacote: Number(item.quantidadePacote) > 0 ? Number(item.quantidadePacote) : 1,
          valorUnitario: valorUnit,
          tipoDesconto,
          desconto: semPreco ? 0 : Number(descPct.toFixed(4)),
          valorDesconto: semPreco ? 0 : Number(descValor.toFixed(2)),
          valorProdutosBruto: brutoLinhaCalc,
          valorProdutos: subtotalProdutosLinha,
          valorIpi: semPreco ? 0 : Number(valorIpi.toFixed(2)),
          valorSt: semPreco ? 0 : Number(valorSt.toFixed(2)),
          valorImposto: semPreco ? 0 : impostoLinha,
          valorTotal: totalLinha,
          previsaoDias: item.previsaoDias !== null && item.previsaoDias !== undefined && !isNaN(Number(item.previsaoDias))
            ? Number(item.previsaoDias)
            : prazoDefault,
          alerta: alertaFinal,
          status: semPreco ? 'preço_não_informado' : 'preco_informado',
          conferenciaLinha: {
            calculado,
            impresso: totalLinha,
            bateu: bateuLinha
          }
        };
      })
    : [];

  const frete = jsonConvertido.valorFrete;
  const tipoDescGeralRaw = String(jsonConvertido.tipoDescontoGeral || '').trim().toLowerCase();
  let descGeralPct = tipoDescGeralRaw === 'valor'
    ? 0
    : Math.max(0, Math.min(100, Number(jsonConvertido.descontoGeral) || 0));
  let descGeralValor = tipoDescGeralRaw === 'percentual'
    ? 0
    : Math.max(0, Number(jsonConvertido.valorDescontoGeral) || 0);
  if (!tipoDescGeralRaw && descGeralPct > 0 && descGeralValor > 0) {
    descGeralValor = 0;
  }
  const tipoDescontoGeralFinal = descGeralValor > 0 ? 'valor' : (descGeralPct > 0 ? 'percentual' : null);
  const descontoGeralAbatido = tipoDescontoGeralFinal === 'valor'
    ? Math.min(descGeralValor, somaProdutosReal)
    : Number((somaProdutosReal * (descGeralPct / 100)).toFixed(2));

  const totalGeralDoc = Number(jsonConvertido.valorTotalGeral) || 0;
  const somaComFrete = Number((Math.max(0, somaItensReal - descontoGeralAbatido) + frete).toFixed(2));
  const diffGeral = totalGeralDoc > 0 ? Number((somaComFrete - totalGeralDoc).toFixed(2)) : 0;

  jsonConvertido.itens = itensNormalizados;
  jsonConvertido.tipoDescontoGeral = tipoDescontoGeralFinal;
  jsonConvertido.descontoGeral = Number(descGeralPct.toFixed(4));
  jsonConvertido.valorDescontoGeral = Number(descGeralValor.toFixed(2));
  jsonConvertido.valorIpiTotal = Number(jsonConvertido.valorIpiTotal) || Number(somaIpiItens.toFixed(2));
  jsonConvertido.valorStTotal = Number(jsonConvertido.valorStTotal) || Number(somaStItens.toFixed(2));
  jsonConvertido.subtotalProdutos = Number(jsonConvertido.subtotalProdutos) || Number(somaProdutosReal.toFixed(2));
  jsonConvertido.valorTotalGeral = totalGeralDoc > 0 ? totalGeralDoc : somaComFrete;
  jsonConvertido.conferenciaGeral = {
    somaItens: Number(somaItensReal.toFixed(2)),
    somaComFrete,
    diferencaParaTotalDocumento: diffGeral,
    bateu: totalGeralDoc > 0 ? Math.abs(diffGeral) <= 0.15 : true
  };

  if (fallbackTexto) {
    jsonConvertido.textoOriginalExtraido = fallbackTexto;
  } else {
    const resumoItens = itensNormalizados
      .map(i => `${i.codigo || '-'} | ${i.descricaoFornecedor || i.descricao} | Qtd: ${i.quantidadeCotada} | Unit: ${i.valorUnitario} | Total: ${i.valorTotal}`)
      .join('\n');
    jsonConvertido.textoOriginalExtraido = `Fornecedor: ${jsonConvertido.fornecedor}${cnpjEmitenteLimpo ? ` | CNPJ: ${cnpjEmitenteLimpo}` : ''}\n${resumoItens}`;
  }

  return jsonConvertido;
}

export const transcreverPdfComIA = async (buffer) => {
  const payload = {
    contents: [{
      parts: [
        { text: 'Transcreva TODO o texto deste documento exatamente como aparece com colunas separadas por " | ".' },
        { inlineData: { mimeType: 'application/pdf', data: buffer.toString('base64') } }
      ]
    }],
    generationConfig: { temperature: 0 }
  };
  const json = await chamarGeminiComFallback(payload, { timeoutMs: 30000 });
  const responseParts = json.candidates?.[0]?.content?.parts || [];
  return responseParts.filter(p => p.text && !p.thought).map(p => p.text).join('\n') || responseParts[0]?.text || '';
};

export const extrairPrecosDeDocumento = async (buffer, tipo, mimetype, itensRequisicao = [], opcoes = {}) => {
  try {
    const promptTexto = construirPromptExtracao(itensRequisicao);
    let parts = [];
    let textoFallback = '';
    let modoUsado = tipo;

    if (tipo === 'pdf') {
      // Extrai texto localmente apenas como metadado/histórico (textoOriginalExtraido) e envia o PDF visualmente ao Gemini
      // para preservar 100% do alinhamento de colunas em layouts tabulares complexos (ex.: ION Sistemas, ERPs) mesmo no modelo padrão.
      const textoPdfLocal = await extrairTextoLocalPdf(buffer);
      const textoLimpo = textoPdfLocal.replace(/--\s*\d+\s*of\s*\d+\s*--/g, '').trim();

      modoUsado = 'pdf_multimodal_visual';
      textoFallback = textoLimpo;
      parts = [
        { text: promptTexto },
        {
          inlineData: {
            mimeType: 'application/pdf',
            data: buffer.toString('base64')
          }
        }
      ];
      console.log(`[Gemini Multimodal] Enviando PDF visual (${buffer.length} bytes, texto auxiliar: ${textoLimpo.length} chars) com modelo ${opcoes.usarPro ? 'Pro' : 'Padrão'}.`);
    } else if (tipo === 'imagem') {
      parts = [
        { text: promptTexto },
        {
          inlineData: {
            mimeType: mimetype || 'image/jpeg',
            data: buffer.toString('base64')
          }
        }
      ];
    } else if (tipo === 'pdf_texto_cru') {
      textoFallback = buffer.toString('utf-8');
      parts = [{ text: `${promptTexto}\n\nTexto da Cotação Informado:\n${textoFallback}` }];
    } else {
      throw new Error(`Tipo de documento não suportado: ${tipo}`);
    }

    const payload = {
      contents: [{ parts }],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: SCHEMA_EXTRACAO_ORCAMENTO
      }
    };

    const jsonRes = await chamarGeminiComFallback(payload, {
      usarPro: Boolean(opcoes.usarPro),
      timeoutMs: modoUsado === 'pdf_multimodal_visual' ? 45000 : 25000
    });

    const responseParts = jsonRes.candidates?.[0]?.content?.parts || [];
    let respostaString = responseParts
      .filter(p => p.text && !p.thought)
      .map(p => p.text)
      .join('') || responseParts[0]?.text || '';

    respostaString = respostaString
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();

    const jsonConvertido = JSON.parse(respostaString);
    return posProcessarResultadoIA(jsonConvertido, textoFallback);
  } catch (erro) {
    console.error('[OpenAI/Gemini Service] Erro ao extrair dados:', erro);
    throw erro;
  }
};

export const conversarComIAGlobal = async (contexto, historico) => {
  try {
    const contents = [];

    if (contexto) {
      contents.push({ role: 'user', parts: [{ text: `[INSTRUÇÕES DO SISTEMA E CONTEXTO]\n${contexto}\n\n[FIM DAS INSTRUÇÕES]` }] });
      contents.push({ role: 'model', parts: [{ text: 'Entendido. Estou pronto para ajudar com base nestas instruções e dados.' }] });
    }

    if (historico && historico.length > 0) {
      const historicoMapeado = historico.map(msg => ({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }]
      }));
      contents.push(...historicoMapeado);
    } else if (!contexto) {
      contents.push({ role: 'user', parts: [{ text: 'Olá' }] });
    }

    const payload = { contents };
    const jsonRes = await chamarGeminiComFallback(payload, { timeoutMs: 25000 });
    const responseParts = jsonRes.candidates?.[0]?.content?.parts || [];
    return responseParts.filter(p => p.text && !p.thought).map(p => p.text).join('\n') || responseParts[0]?.text || '';
  } catch (erro) {
    console.error('[OpenAI/Gemini Service] Erro no Chat Global:', erro);
    throw erro;
  }
};
