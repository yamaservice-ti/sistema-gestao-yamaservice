import express from 'express';
import multer from 'multer';
import { extrairPrecosDeDocumento, transcreverPdfComIA } from '../services/openaiService.js';
import { PDFParse } from 'pdf-parse';
import {
  conferirDocumentoFornecedor,
  extrairDocumentosValidosDoTexto
} from '../utils/documentoValidator.js';

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }
});

function parseJsonSeguro(valor, fallback = null) {
  if (!valor) return fallback;
  if (typeof valor === 'object') return valor;
  try {
    return JSON.parse(valor);
  } catch {
    return fallback;
  }
}

// Rota multimodal principal: recebe PDF ou Imagem e processa diretamente via Gemini 2.5
router.post('/upload', upload.single('documento'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ erro: 'Nenhum arquivo enviado.' });
    }

    const tipoDocumento = req.body.tipoDocumento === 'imagem' ? 'imagem' : 'pdf';
    const itensRequisicao = parseJsonSeguro(req.body.itensRequisicao, []);
    const fornEsperado = parseJsonSeguro(req.body.fornEsperado, null);
    const usarPro = req.body.usarPro === 'true' || req.body.usarPro === true;

    console.log(`[IA Orçamento] Processando ${tipoDocumento.toUpperCase()} (${req.file.originalname}) via Gemini Multimodal Nativo (${usarPro ? 'Pro' : 'Flash'})...`);

    const jsonExtraido = await extrairPrecosDeDocumento(
      req.file.buffer,
      tipoDocumento,
      req.file.mimetype,
      Array.isArray(itensRequisicao) ? itensRequisicao : [],
      { usarPro }
    );

    const cnpjDetectado = jsonExtraido?.cnpjEmitente || jsonExtraido?.cnpj || null;
    const validacaoDocumento = fornEsperado?.cnpj
      ? conferirDocumentoFornecedor(fornEsperado.cnpj, cnpjDetectado)
      : { compativel: true, motivo: 'Sem CNPJ esperado informado na requisição.' };

    res.json({
      sucesso: true,
      mensagem: 'Dados extraídos com sucesso pela IA multimodal.',
      dados: jsonExtraido,
      validacaoDocumento
    });
  } catch (erro) {
    console.error('[IA Orçamento] Erro ao processar documento:', erro);
    res.status(500).json({ erro: 'Erro interno ao processar documento com IA.', detalhes: erro.message });
  }
});

// Rota legada preservada para pré-visualização rápida ou texto de fallback
router.post('/extrair-texto-pdf', upload.single('documento'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ erro: 'Nenhum arquivo enviado.' });
    }

    console.log(`[IA Orçamento] Extraindo texto do PDF (${req.file.originalname}) localmente...`);

    let textoExtraido = '';
    try {
      const parser = new PDFParse({ data: req.file.buffer });
      const result = await parser.getText();
      await parser.destroy();
      textoExtraido = result.text;
    } catch {
      const pdf = (await import('pdf-parse')).default;
      const result = await pdf(req.file.buffer);
      textoExtraido = result.text;
    }

    const textoLimpo = (textoExtraido || '').replace(/--\s*\d+\s*of\s*\d+\s*--/g, '').trim();
    if (textoLimpo.length < 30) {
      console.log('[IA Orçamento] PDF sem camada de texto. Aplicando OCR via Gemini...');
      textoExtraido = await transcreverPdfComIA(req.file.buffer);
    }

    const documentosValidos = extrairDocumentosValidosDoTexto(textoExtraido);

    res.json({
      sucesso: true,
      texto: textoExtraido,
      documentosValidos
    });
  } catch (erro) {
    console.error('[IA Orçamento] Erro ao extrair texto do PDF:', erro);
    res.status(500).json({ erro: 'Erro ao ler o arquivo PDF.', detalhes: erro.message });
  }
});

// Rota de retrocompatibilidade para texto colado manualmente
router.post('/texto', async (req, res) => {
  try {
    const { texto, fornId, itensRequisicao, fornEsperado, usarPro } = req.body;

    if (!texto || texto.trim() === '') {
      return res.status(400).json({ erro: 'Nenhum texto fornecido.' });
    }

    console.log(`[IA Orçamento] Processando texto manual (Forn ID: ${fornId})...`);

    const bufferFake = Buffer.from(texto, 'utf-8');
    const jsonExtraido = await extrairPrecosDeDocumento(
      bufferFake,
      'pdf_texto_cru',
      undefined,
      Array.isArray(itensRequisicao) ? itensRequisicao : [],
      { usarPro: Boolean(usarPro) }
    );

    const cnpjDetectado = jsonExtraido?.cnpjEmitente || jsonExtraido?.cnpj || null;
    const validacaoDocumento = fornEsperado?.cnpj
      ? conferirDocumentoFornecedor(fornEsperado.cnpj, cnpjDetectado)
      : { compativel: true, motivo: 'Sem CNPJ esperado informado na requisição.' };

    res.json({
      sucesso: true,
      mensagem: 'Dados extraídos com sucesso pela IA.',
      dados: jsonExtraido,
      validacaoDocumento
    });
  } catch (erro) {
    console.error('[IA Orçamento] Erro ao processar texto:', erro);
    res.status(500).json({ erro: 'Erro interno ao processar texto com IA.', detalhes: erro.message });
  }
});

// Rota para Chat Global do Consultor IA
router.post('/chat-global', async (req, res) => {
  try {
    const { contexto, historico } = req.body;
    const { conversarComIAGlobal } = await import('../services/openaiService.js');
    const respostaIA = await conversarComIAGlobal(contexto, historico);

    res.json({
      sucesso: true,
      resposta: respostaIA
    });
  } catch (erro) {
    console.error('[IA Orçamento] Erro no Chat Global:', erro);
    res.status(500).json({ erro: erro.message });
  }
});

export default router;
