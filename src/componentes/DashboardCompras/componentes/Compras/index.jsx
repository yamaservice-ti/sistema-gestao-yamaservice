import { useState, useEffect } from 'react';
import { ShoppingCart, CheckCircle2, Factory, ChevronDown, ChevronRight, ExternalLink, Clock, FileCheck, ArrowRight, PackagePlus, RefreshCw, Printer, Download, FileText, AlertTriangle, Tag, Package, Percent } from 'lucide-react';
import html2pdf from 'html2pdf.js';
import logoYamaguchi from '../../../../assets/kazunorio.png';
import styles from './Compras.module.css';
import CabecalhoCardRequisicao from '../CabecalhoCardRequisicao/CabecalhoCardRequisicao';
import { imprimirParecerCotacao } from '../../../../utils/impressaoParecerCotacao';
import { formatarQuantidadeComUnidade } from '../../../../utils/classificadorUnidades';
import { detectarMarca } from '../../../../utils/cotacoesHelper';
import useFiltroCompras from '../../../../hooks/useFiltroCompras';

// Helpers para separação limpa de descrição, código interno e observações da cotação
const extrairDetalhesProduto = (descRaw, codigoItemRaw, codigoRaw, itensRequisicao = [], produtos = []) => {
  let descricao = String(descRaw || '').trim();
  let codigoInterno = null;

  // 1. Se codigoRaw já for um código PRD oficial (ex: "PRD00003")
  if (codigoRaw && String(codigoRaw).toUpperCase().startsWith('PRD')) {
    codigoInterno = String(codigoRaw).toUpperCase().trim();
  }

  // 2. Detecta se a descrição termina com -PRD00000 ou similar (ex: "TREONINA-PRD00003")
  const matchPrd = descricao.match(/^(.*?)(?:[\s]*[-–—/|()[\]]+[\s]*|[\s]+)(PRD\d+|PRD-[A-Z0-9]+)[\s)\]]*$/i);
  if (matchPrd) {
    descricao = matchPrd[1].trim();
    if (!codigoInterno) {
      codigoInterno = matchPrd[2].trim().toUpperCase();
    }
  }

  // 3. Se codigoItemRaw for PRD
  if (!codigoInterno && codigoItemRaw && String(codigoItemRaw).toUpperCase().startsWith('PRD')) {
    codigoInterno = String(codigoItemRaw).toUpperCase().trim();
  }

  // 4. Busca nos itens da requisição original (req.itens) por código PRD
  if (!codigoInterno && Array.isArray(itensRequisicao)) {
    const itemReqOrig = itensRequisicao.find(it => {
      const codIt = String(it.codigo || '').toUpperCase().trim();
      const descIt = String(it.descricao || '').toLowerCase().trim();
      const descAtual = descricao.toLowerCase().trim();
      const codItem = String(codigoItemRaw || '').trim();
      const codR = String(codigoRaw || '').trim();

      if (codIt && codIt.startsWith('PRD') && (codIt === codR.toUpperCase() || codIt === codItem.toUpperCase())) {
        return true;
      }
      if (descIt && descAtual && (descIt === descAtual || descAtual.includes(descIt) || descIt.includes(descAtual))) {
        return true;
      }
      return false;
    });

    if (itemReqOrig && itemReqOrig.codigo && String(itemReqOrig.codigo).toUpperCase().startsWith('PRD')) {
      codigoInterno = String(itemReqOrig.codigo).toUpperCase().trim();
    }
  }

  // 5. Busca no catálogo geral de produtos da Omie (/api/produtos)
  if (!codigoInterno && Array.isArray(produtos) && produtos.length > 0) {
    const codItem = String(codigoItemRaw || '').trim();
    const codR = String(codigoRaw || '').trim();
    const descAtual = descricao.toLowerCase().trim();

    const prodEncontrado = produtos.find(p => {
      const pCodOmie = String(p.codigo_produto || p.nCodProd || p.id || '').trim();
      const pCodInt = String(p.codigo || '').toUpperCase().trim();

      if (codItem && pCodOmie && pCodOmie === codItem) return true;
      if (codR && pCodOmie && pCodOmie === codR) return true;
      if (codR && pCodInt && pCodInt === codR.toUpperCase()) return true;

      const pDesc = String(p.descricao || '').toLowerCase().trim();
      if (pDesc && descAtual && (pDesc === descAtual || descAtual.startsWith(pDesc) || pDesc.startsWith(descAtual))) {
        return true;
      }
      return false;
    });

    if (prodEncontrado && prodEncontrado.codigo && String(prodEncontrado.codigo).toUpperCase().startsWith('PRD')) {
      codigoInterno = String(prodEncontrado.codigo).toUpperCase().trim();
    }
  }

  // 6. Blindagem final para que NUNCA apareça o ID numérico longo da Omie na coluna CÓDIGO
  let codigoPrdExibicao = codigoInterno;
  if (!codigoPrdExibicao) {
    if (codigoRaw && String(codigoRaw).toUpperCase().startsWith('PRD')) {
      codigoPrdExibicao = String(codigoRaw).toUpperCase().trim();
    } else if (codigoItemRaw && String(codigoItemRaw).toUpperCase().startsWith('PRD')) {
      codigoPrdExibicao = String(codigoItemRaw).toUpperCase().trim();
    } else {
      // Se não tiver PRD cadastrado e o código for numérico longo da Omie, oculta o número longo e exibe padrão PRD
      codigoPrdExibicao = 'PRD -';
    }
  }

  return {
    descricao: descricao || descRaw || '-',
    codigoPrdExibicao,
    codigoInterno
  };
};

const dissecarObservacoes = (obsRaw) => {
  const padrao = { marca: null, prazo: null, cotacao: null, parcial: null, desconto: null, ipiObs: 0, stObs: 0, outros: [] };
  if (!obsRaw) return padrao;
  const str = String(obsRaw).trim();
  if (!str) return padrao;

  const partes = str.split(/\s*\|\s*/).map(p => p.trim()).filter(Boolean);

  let marca = null;
  let prazo = null;
  let cotacao = null;
  let parcial = null;
  const outrosDescontos = [];
  let ipiObs = 0;
  let stObs = 0;
  const outros = [];

  const extrairMoedaObs = (txt) => {
    const m = String(txt || '').match(/([\d.,]+)/);
    if (!m) return 0;
    const raw = m[1];
    const norm = raw.includes(',') && raw.includes('.')
      ? (raw.lastIndexOf(',') > raw.lastIndexOf('.') ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, ''))
      : raw.replace(',', '.');
    return Number(norm) || 0;
  };

  partes.forEach(parte => {
    // 1. Marca
    if (/^marca:\s*/i.test(parte)) {
      marca = parte.replace(/^marca:\s*/i, '').trim();
      return;
    }
    // 2. Prazo de entrega
    if (/^prazo:\s*/i.test(parte)) {
      prazo = parte.replace(/^prazo:\s*/i, '').trim();
      return;
    }
    // 3. Fornecido em (Cotação / Embalagem)
    if (/^fornecido em\s*/i.test(parte)) {
      const valor = parte.replace(/^fornecido em\s*/i, '').trim();
      cotacao = `Fornecido em: ${valor}`;
      return;
    }
    // 4. Tipo de embalagem simples (Emb: ...)
    if (/^emb:\s*/i.test(parte)) {
      const valor = parte.replace(/^emb:\s*/i, '').trim();
      cotacao = `Emb: ${valor}`;
      return;
    }
    // 5. Atendimento parcial
    if (/^atendimento parcial:\s*/i.test(parte)) {
      parcial = parte.replace(/^atendimento parcial:\s*/i, '').trim();
      return;
    }
    // 6. Descontos
    if (/^desc\./i.test(parte)) {
      outrosDescontos.push(parte);
      return;
    }
    // 7. Impostos (IPI / ST)
    if (/^ipi:\s*/i.test(parte)) {
      ipiObs += extrairMoedaObs(parte);
      return;
    }
    if (/^st:\s*/i.test(parte)) {
      stObs += extrairMoedaObs(parte);
      return;
    }

    outros.push(parte);
  });

  const desconto = outrosDescontos.join(' + ');
  return { marca, prazo, cotacao, parcial, desconto, ipiObs, stObs, outros };
};

const prepararItemPedidoExibicao = (item, pedido, req, produtos) => {
  const { descricao, codigoPrdExibicao } = extrairDetalhesProduto(item.descricao, item.codigo_item, item.codigo, req.itens, produtos);
  const { marca, prazo, cotacao, parcial, desconto, ipiObs, stObs, outros } = dissecarObservacoes(item.observacao);

  const norm = (v) => String(v || '').trim().toUpperCase();
  const itemReq = (req.itens || []).find(ir =>
    (norm(ir.codigo) && (norm(ir.codigo) === norm(item.codigo) || norm(ir.codigo) === norm(item.codigo_item))) ||
    (norm(ir.codigo_produto) && norm(ir.codigo_produto) === norm(item.codigo_produto)) ||
    (norm(ir.descricao) && norm(ir.descricao) === norm(item.descricao))
  );
  const cotForn = (itemReq?.cotacoes || []).find(c => String(c.fornecedorId) === String(pedido.fornecedorId));

  const codForn = String(item.codigo_fornecedor || item.codigoFornecedor || cotForn?.codigoFornecedor || '').trim();
  const descForn = String(item.descricao_fornecedor || item.descricaoFornecedor || cotForn?.descricaoFornecedor || '').trim();

  let marcaFinal = marca || cotForn?.marca || itemReq?.marca || '';
  if (!marcaFinal) {
    const marcaDet = detectarMarca(cotForn || item, itemReq);
    if (marcaDet && marcaDet !== '-') marcaFinal = marcaDet;
  }

  const valorDescontoItem = Number(item.valor_desconto_item ?? 0) || 0;
  const valorDescontoGeral = Number(item.valor_desconto_geral ?? 0) || 0;
  const valorDescontoTotalItem = Number(item.valor_desconto ?? (valorDescontoItem + valorDescontoGeral)) || 0;
  const valorIpi = Number(item.valor_ipi ?? item.valorIpi ?? cotForn?.valorIpi ?? ipiObs ?? 0) || 0;
  const valorSt = Number(item.valor_st ?? item.valorSt ?? cotForn?.valorSt ?? stObs ?? 0) || 0;
  const valorImposto = Number((Number(item.valor_imposto ?? cotForn?.valorImposto ?? 0) || (valorIpi + valorSt)).toFixed(2));
  const subtotalProdutos = Number(((Number(item.quantidade) || 0) * (Number(item.valor_unitario) || 0)).toFixed(2));
  const subtotalComImposto = Number((subtotalProdutos + valorImposto).toFixed(2));

  return {
    descricao,
    codigoPrdExibicao,
    codForn,
    descForn,
    marcaFinal,
    prazo,
    cotacao,
    parcial,
    desconto,
    valorDescontoTotalItem,
    outros,
    valorIpi: Number(valorIpi.toFixed(2)),
    valorSt: Number(valorSt.toFixed(2)),
    valorImposto,
    subtotalProdutos,
    subtotalComImposto
  };
};

const calcularTotaisPedidoExibicao = (req, pedido, itensPreparados) => {
  const totalQtdPecas = (pedido.itens || []).reduce((acc, i) => acc + (Number(i.quantidade) || 0), 0);
  const totalProdutos = pedido.valorProdutos !== undefined && Number(pedido.valorProdutos) > 0
    ? Number(Number(pedido.valorProdutos).toFixed(2))
    : Number(itensPreparados.reduce((acc, it) => acc + it.subtotalProdutos, 0).toFixed(2));
  const somaDescItensPrep = Number(itensPreparados.reduce((acc, it) => acc + (it.valorDescontoTotalItem || 0), 0).toFixed(2));
  const totalDescontoItem = Number(Number(pedido.valorDescontoItem ?? 0).toFixed(2));
  const totalDescontoGeral = Number(Number(pedido.valorDescontoGeral ?? 0).toFixed(2));
  const totalDescontos = pedido.valorDescontos !== undefined
    ? Number(Number(pedido.valorDescontos).toFixed(2))
    : (totalDescontoItem + totalDescontoGeral > 0
      ? Number((totalDescontoItem + totalDescontoGeral).toFixed(2))
      : somaDescItensPrep);
  const totalProdutosBruto = Number(pedido.valorProdutosBruto || (totalProdutos + totalDescontos)) || totalProdutos;
  const totalIpi = Number(itensPreparados.reduce((acc, it) => acc + it.valorIpi, 0).toFixed(2));
  const totalSt = Number(itensPreparados.reduce((acc, it) => acc + it.valorSt, 0).toFixed(2));
  const totalImpostos = Number((totalIpi + totalSt).toFixed(2));
  const totalFrete = Number(Number(pedido.valorFrete ?? pedido.frete ?? req.fretes_por_fornecedor?.[String(pedido.fornecedorId)] ?? 0).toFixed(2));
  const totalCalculado = Number((totalProdutos + totalImpostos + totalFrete).toFixed(2));
  const totalGeral = totalCalculado > 0 ? totalCalculado : (Number(pedido.valorTotal) || 0);

  return {
    totalQtdPecas,
    totalProdutosBruto: Number(totalProdutosBruto.toFixed(2)),
    totalDescontoItem,
    totalDescontoGeral,
    totalDescontos,
    totalProdutos,
    totalIpi,
    totalSt,
    totalImpostos,
    totalFrete,
    totalGeral
  };
};

const Compras = ({ setView, filtros, onAtualizarContadores }) => {
  const [requisicoes, setRequisicoes] = useState([]);
  const [fornecedores, setFornecedores] = useState([]);
  const [produtos, setProdutos] = useState([]);
  const [loading, setLoading] = useState(true);

  const requisicoesFiltradas = useFiltroCompras(requisicoes, filtros, onAtualizarContadores);
  const [assinaturaOficial, setAssinaturaOficial] = useState(null);
  const [expandido, setExpandido] = useState(null);
  const [concluindoId, setConcluindoId] = useState(null);
  const [reenviandoId, setReenviandoId] = useState(null);
  const [gerandoPdfId, setGerandoPdfId] = useState(null);

  useEffect(() => {
    fetchDados();
    const timer = setInterval(() => {
      fetchDados();
    }, 4000);
    return () => clearInterval(timer);
  }, []);

  const fetchDados = async () => {
    try {
      const [resReq, resForn, resAssinatura, resProd] = await Promise.all([
        fetch('/api/requisicoes'),
        fetch('/api/fornecedores'),
        fetch('/api/diretoria/assinatura'),
        fetch('/api/produtos')
      ]);
      const dataReq = await resReq.json();
      const dataForn = await resForn.json();

      if (resProd && resProd.ok) {
        const dataProd = await resProd.json();
        if (Array.isArray(dataProd)) {
          setProdutos(dataProd);
        }
      }

      if (resAssinatura.ok) {
        const dataAss = await resAssinatura.json();
        if (dataAss && dataAss.assinatura) {
          setAssinaturaOficial(dataAss);
          try {
            localStorage.setItem('assinatura_diretoria', dataAss.assinatura);
            if (dataAss.nome) localStorage.setItem('nome_diretor_aprovador', dataAss.nome);
          } catch {
            // Ignora falhas de acesso ao localStorage
          }
        }
      }

      // Filtrar apenas pedidos em aberto gerados
      const requisicoesFiltradas = dataReq.filter(r => r.status_compras === 'pedido_gerado');

      setRequisicoes(requisicoesFiltradas);
      setFornecedores(dataForn);
      setLoading(false);
    } catch (error) {
      console.error('Erro ao buscar dados:', error);
      setLoading(false);
    }
  };

  const getNomeFornecedor = (id) => {
    const f = fornecedores.find(f => f.codigo_cliente_omie == id);
    if (!f) return 'Fornecedor Desconhecido';
    return f.nome_fantasia || f.razao_social || 'Fornecedor Sem Nome';
  };

  // Gerador Oficial de Pedido de Compra (PDF) para envio ao fornecedor
  const gerarPdfPedido = async (req, pedido) => {
    if (!pedido || !pedido.itens || pedido.itens.length === 0) {
      alert('Este pedido não possui itens cadastrados para geração do PDF.');
      return;
    }

    const fornId = pedido.fornecedorId;
    const fornecedorObj = fornecedores.find(f => String(f.codigo_cliente_omie) === String(fornId)) || {};
    const fornNome = fornecedorObj.nome_fantasia || fornecedorObj.razao_social || getNomeFornecedor(fornId);
    const fornCnpj = fornecedorObj.cnpj_cpf || 'Não informado';
    const fornTelefone = [fornecedorObj.telefone1_ddd, fornecedorObj.telefone1_numero].filter(Boolean).join(' ') || fornecedorObj.telefone || 'Não informado';
    const fornEmail = fornecedorObj.email || 'Não informado';
    const fornCidadeUf = [fornecedorObj.cidade, fornecedorObj.estado].filter(Boolean).join(' - ') || 'Não informado';
    const fornEndereco = [fornecedorObj.endereco, fornecedorObj.endereco_numero, fornecedorObj.bairro].filter(Boolean).join(', ') || '';

    const numPedidoOmie = String(pedido.numeroPedido || '').startsWith('ERRO') ? 'Em Processamento' : pedido.numeroPedido;
    const reqIdCurto = String(req.id || '').split('-')[0];
    const dataEmissao = new Date().toLocaleDateString('pt-BR');
    const horaEmissao = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const dataEntrega = req.sugestaoEntrega ? new Date(req.sugestaoEntrega + 'T12:00:00').toLocaleDateString('pt-BR') : 'A Combinar';

    const formatBrl = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0);
    const itensPreparadosPdf = (pedido.itens || []).map(item => ({
      item,
      prep: prepararItemPedidoExibicao(item, pedido, req, produtos)
    }));
    const totaisPdf = calcularTotaisPedidoExibicao(req, pedido, itensPreparadosPdf.map(x => x.prep));
    const totalQtdPecas = totaisPdf.totalQtdPecas;
    const valorTotalFormatado = formatBrl(totaisPdf.totalGeral);

    const assinaturaDiretoria = req.assinatura_diretoria
      || assinaturaOficial?.assinatura
      || (typeof localStorage !== 'undefined' ? localStorage.getItem('assinatura_diretoria') : null);
    const nomeDiretor = req.diretor_aprovador
      || req.diretorAprovador
      || assinaturaOficial?.nome
      || (typeof localStorage !== 'undefined' ? localStorage.getItem('nome_diretor_aprovador') : '')
      || 'Kazunori Yamaguchi';
    const dataHomologacao = req.data_aprovacao_diretoria
      ? new Date(req.data_aprovacao_diretoria).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
      : `${dataEmissao} às ${horaEmissao}`;

    // Pré-decodificação garantida de imagens antes da renderização do html2pdf no Google Chrome
    if (assinaturaDiretoria && String(assinaturaDiretoria).startsWith('data:image')) {
      await new Promise((resolve) => {
        const preImg = new Image();
        preImg.onload = preImg.onerror = () => resolve();
        preImg.src = assinaturaDiretoria;
      });
    }
    if (logoYamaguchi) {
      await new Promise((resolve) => {
        const lImg = new Image();
        lImg.onload = lImg.onerror = () => resolve();
        lImg.src = logoYamaguchi;
      });
    }

    const opt = {
      margin: [10, 10, 10, 10],
      filename: `Pedido_Compra_${numPedidoOmie || reqIdCurto}_${fornNome.replace(/\s+/g, '_').substring(0, 30)}.pdf`,
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: { scale: 2, useCORS: true, allowTaint: true, logging: false },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
    };

    const element = document.createElement('div');
    element.innerHTML = `
      <div style="font-family: Arial, Helvetica, sans-serif; color: #1e293b; padding: 10px; font-size: 11px; line-height: 1.4;">
        
        <!-- Cabeçalho Kazunori Yamaguchi -->
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #ea580c; padding-bottom: 12px; margin-bottom: 14px;">
          <div style="display: flex; align-items: center; gap: 14px;">
            <img src="${logoYamaguchi}" alt="Logo Yamaguchi" style="width: 75px; height: 75px; object-fit: contain;" />
            <div>
              <div style="font-size: 16px; font-weight: 800; color: #ea580c; letter-spacing: 0.5px;">KAZUNORI YAMAGUCHI</div>
              <div style="font-size: 9.5px; color: #475569; margin-top: 2px;">
                <strong>CPF:</strong> 042.033.722-91 &nbsp;|&nbsp; <strong>Inscr. Estadual:</strong> 151832340<br/>
                Rodovia PA-140 KM-19, 0 - Yamaves - Zona Rural<br/>
                Santo Antônio do Tauá - PA - CEP: 68786-000 &nbsp;|&nbsp; Tel: (91) 3775-1499
              </div>
            </div>
          </div>
          <div style="text-align: right; background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px;">
            <div style="font-size: 10px; text-transform: uppercase; font-weight: 700; color: #64748b;">Ordem de Fornecimento</div>
            <div style="font-size: 15px; font-weight: 800; color: #0f172a;">PEDIDO Nº ${numPedidoOmie || reqIdCurto}</div>
            <div style="font-size: 9.5px; color: #64748b; margin-top: 2px;">Req. Interna: #${reqIdCurto}</div>
          </div>
        </div>

        <!-- Box de Dados do Pedido e Fornecedor -->
        <div style="display: flex; gap: 12px; margin-bottom: 14px;">
          <!-- Fornecedor -->
          <div style="flex: 1.2; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; background-color: #f8fafc;">
            <div style="font-size: 10px; font-weight: 700; text-transform: uppercase; color: #ea580c; margin-bottom: 4px; border-bottom: 1px solid #e2e8f0; padding-bottom: 3px;">
              Dados do Fornecedor Vencedor
            </div>
            <div style="font-size: 12px; font-weight: 700; color: #0f172a;">${fornNome}</div>
            <div style="font-size: 10px; color: #334155; margin-top: 2px;"><strong>CNPJ/CPF:</strong> ${fornCnpj}</div>
            <div style="font-size: 10px; color: #334155;"><strong>Telefone:</strong> ${fornTelefone} &nbsp;|&nbsp; <strong>E-mail:</strong> ${fornEmail}</div>
            <div style="font-size: 10px; color: #334155;"><strong>Cidade/UF:</strong> ${fornCidadeUf} ${fornEndereco ? `&nbsp;|&nbsp; ${fornEndereco}` : ''}</div>
          </div>

          <!-- Informações de Entrega e Controle -->
          <div style="flex: 0.8; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; background-color: #f8fafc;">
            <div style="font-size: 10px; font-weight: 700; text-transform: uppercase; color: #ea580c; margin-bottom: 4px; border-bottom: 1px solid #e2e8f0; padding-bottom: 3px;">
              Controle & Entrega
            </div>
            <div style="font-size: 10px; color: #334155;"><strong>Emissão:</strong> ${dataEmissao} às ${horaEmissao}</div>
            <div style="font-size: 10px; color: #334155;"><strong>Previsão de Entrega:</strong> <span style="font-weight: 700; color: #0f172a;">${dataEntrega}</span></div>
            <div style="font-size: 10px; color: #334155;"><strong>Categoria:</strong> ${req.categoriaCompra || 'Reposição / Uso e Consumo'}</div>
            <div style="font-size: 10px; color: #334155;"><strong>Projeto / Destino:</strong> ${req.projetoDestino || req.projeto || 'Geral'}</div>
          </div>
        </div>

        <!-- Tabela de Itens Exclusivos deste Fornecedor -->
        <div style="margin-bottom: 14px;">
          <div style="font-size: 11px; font-weight: 700; color: #0f172a; margin-bottom: 6px; text-transform: uppercase;">
            Relação de Produtos Aprovados para Fornecimento (${pedido.itens?.length || 0} ${pedido.itens?.length === 1 ? 'item' : 'itens'})
          </div>
          <table style="width: 100%; border-collapse: collapse; font-size: 9.2px;">
            <thead>
              <tr style="background-color: #0f172a; color: #ffffff;">
                <th style="padding: 6px 6px; text-align: center; border: 1px solid #0f172a;" width="4%">#</th>
                <th style="padding: 6px 6px; text-align: left; border: 1px solid #0f172a;" width="10%">Código</th>
                <th style="padding: 6px 6px; text-align: left; border: 1px solid #0f172a;" width="24%">Descrição do Produto</th>
                <th style="padding: 6px 6px; text-align: left; border: 1px solid #0f172a;" width="18%">Cotação</th>
                <th style="padding: 6px 6px; text-align: left; border: 1px solid #0f172a;" width="9%">Marca</th>
                <th style="padding: 6px 6px; text-align: center; border: 1px solid #0f172a;" width="6%">Prazo</th>
                <th style="padding: 6px 6px; text-align: center; border: 1px solid #0f172a;" width="7%">Qtd</th>
                <th style="padding: 6px 6px; text-align: right; border: 1px solid #0f172a;" width="7%">Preço Unit.</th>
                <th style="padding: 6px 6px; text-align: right; border: 1px solid #0f172a;" width="8%">Imposto</th>
                <th style="padding: 6px 6px; text-align: right; border: 1px solid #0f172a;" width="7%">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              ${itensPreparadosPdf.map(({ item, prep }, index) => {
      const {
        descricao: descPdf,
        codigoPrdExibicao: codPdf,
        codForn: codFornPdf,
        descForn: descFornPdf,
        marcaFinal: marcaFinalPdf,
        prazo: prazoPdf,
        cotacao: cotPdf,
        desconto: descontoPdf,
        valorIpi,
        valorSt,
        valorImposto,
        subtotalComImposto: subTotalItem
      } = prep;

      const impostoCelulaPdf = valorImposto > 0
        ? [
            valorIpi > 0 ? `IPI: ${formatBrl(valorIpi)}` : '',
            valorSt > 0 ? `ST: ${formatBrl(valorSt)}` : ''
          ].filter(Boolean).join('<br/>')
        : '-';

      return `
                  <tr style="background-color: ${index % 2 === 0 ? '#ffffff' : '#f8fafc'};">
                    <td style="padding: 5px 5px; text-align: center; border: 1px solid #e2e8f0; font-weight: 700;">${index + 1}</td>
                    <td style="padding: 5px 5px; text-align: left; border: 1px solid #e2e8f0; font-family: monospace;">
                      ${codFornPdf ? `
                        <div style="font-weight: 800; color: #ea580c; font-size: 9.5px;">${codFornPdf}</div>
                        <div style="font-size: 7.5px; color: #64748b; font-weight: 500;">Ref: ${codPdf}</div>
                      ` : `
                        <div style="font-weight: 700; color: #ea580c;">${codPdf}</div>
                      `}
                    </td>
                    <td style="padding: 5px 5px; text-align: left; border: 1px solid #e2e8f0;">
                      ${descFornPdf ? `
                        <div style="font-weight: 700; color: #0f172a; line-height: 1.25;">${descFornPdf}</div>
                        ${descFornPdf.toUpperCase() !== descPdf.toUpperCase() ? `
                          <div style="font-size: 7.5px; color: #64748b; margin-top: 2px;">Ref. Almox: ${descPdf}</div>
                        ` : ''}
                      ` : `
                        <div style="font-weight: 600; color: #0f172a;">${descPdf}</div>
                      `}
                    </td>
                    <td style="padding: 5px 5px; text-align: left; border: 1px solid #e2e8f0; font-size: 8.2px; color: #ea580c;">
                      ${cotPdf || '-'}
                      ${descontoPdf ? `<div style="font-size: 7.5px; color: #15803d; font-weight: 700; margin-top: 2px;">${descontoPdf}</div>` : ''}
                    </td>
                    <td style="padding: 5px 5px; text-align: left; border: 1px solid #e2e8f0; font-weight: 600; color: #334155;">${marcaFinalPdf || '-'}</td>
                    <td style="padding: 5px 5px; text-align: center; border: 1px solid #e2e8f0; color: #0284c7; font-weight: 600;">${prazoPdf || '-'}</td>
                    <td style="padding: 5px 5px; text-align: center; border: 1px solid #e2e8f0; font-weight: 700;">${formatarQuantidadeComUnidade(item.quantidade, item.unidade || item.tipoUnidade)}</td>
                    <td style="padding: 5px 5px; text-align: right; border: 1px solid #e2e8f0;">
                      ${formatBrl(item.valor_unitario || 0)}
                    </td>
                    <td style="padding: 5px 5px; text-align: right; border: 1px solid #e2e8f0; color: ${valorImposto > 0 ? '#b45309' : '#64748b'}; font-weight: ${valorImposto > 0 ? '700' : '400'}; font-size: 8.5px;">
                      ${impostoCelulaPdf}
                    </td>
                    <td style="padding: 5px 5px; text-align: right; border: 1px solid #e2e8f0; font-weight: 700;">
                      ${formatBrl(subTotalItem)}
                    </td>
                  </tr>
                `;
    }).join('')}
            </tbody>
            <tfoot>
              ${totaisPdf.totalDescontos > 0 ? `
                <tr style="background-color: #f0fdf4; font-weight: 600; font-size: 9.2px;">
                  <td colspan="7" style="padding: 5px 8px; text-align: right; border: 1px solid #cbd5e1; color: #475569;">
                    PRODS. BRUTOS: <strong>${formatBrl(totaisPdf.totalProdutosBruto)}</strong> &nbsp;|&nbsp; <span style="color: #15803d;">DESCONTOS APLICADOS:</span>
                  </td>
                  <td colspan="3" style="padding: 5px 6px; text-align: right; border: 1px solid #cbd5e1; font-weight: 800; color: #15803d;">
                    -${formatBrl(totaisPdf.totalDescontos)}
                  </td>
                </tr>
              ` : ''}
              <tr style="background-color: #f8fafc; font-weight: 600; font-size: 9.5px;">
                <td colspan="6" style="padding: 6px 8px; text-align: right; border: 1px solid #cbd5e1; color: #475569;">SUBTOTAL PRODUTOS / IMPOSTOS:</td>
                <td style="padding: 6px; text-align: center; border: 1px solid #cbd5e1;">${totalQtdPecas}</td>
                <td style="padding: 6px; text-align: right; border: 1px solid #cbd5e1;">${formatBrl(totaisPdf.totalProdutos)}</td>
                <td style="padding: 6px; text-align: right; border: 1px solid #cbd5e1; color: ${totaisPdf.totalImpostos > 0 ? '#b45309' : '#64748b'}; font-weight: 700;">${formatBrl(totaisPdf.totalImpostos)}</td>
                <td style="padding: 6px; text-align: right; border: 1px solid #cbd5e1; font-weight: 700;">${formatBrl(totaisPdf.totalProdutos + totaisPdf.totalImpostos)}</td>
              </tr>
              ${totaisPdf.totalFrete > 0 ? `
                <tr style="background-color: #f8fafc; font-weight: 600; font-size: 9.5px;">
                  <td colspan="9" style="padding: 5px 8px; text-align: right; border: 1px solid #cbd5e1; color: #475569;">FRETE DESTACADO:</td>
                  <td style="padding: 5px 6px; text-align: right; border: 1px solid #cbd5e1; font-weight: 700;">${formatBrl(totaisPdf.totalFrete)}</td>
                </tr>
              ` : ''}
              <tr style="background-color: #f1f5f9; font-weight: 700;">
                <td colspan="9" style="padding: 8px; text-align: right; border: 1px solid #cbd5e1; font-size: 10.5px;">
                  VALOR TOTAL DO PEDIDO (PRODUTOS + IMPOSTOS${totaisPdf.totalFrete > 0 ? ' + FRETE' : ''}):
                </td>
                <td style="padding: 8px; text-align: right; border: 1px solid #cbd5e1; font-size: 12px; color: #ea580c; font-weight: 800;">
                  ${valorTotalFormatado}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <!-- Instruções de Faturamento e Entrega -->
        <div style="border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; background-color: #f8fafc; margin-bottom: 25px;">
          <div style="font-size: 10px; font-weight: 700; text-transform: uppercase; color: #0f172a; margin-bottom: 4px;">
            Instruções Obrigatórias de Faturamento & Entrega
          </div>
          <div style="font-size: 9.5px; color: #334155; line-height: 1.5;">
            1. <strong>Local de Entrega:</strong> Rodovia PA-140 KM-19, 0 - Yamaves - Zona Rural, Santo Antônio do Tauá - PA, CEP: 68786-000.<br/>
            2. <strong>Dados de Faturamento:</strong> Emitir Nota Fiscal Eletrônica (NF-e) em nome de <strong>KAZUNORI YAMAGUCHI</strong>, CPF: <strong>042.033.722-91</strong><br/>
            3. <strong>Obrigatoriedade:</strong> É indispensável constar no campo <em>Informações Complementares</em> da NF-e o número deste Pedido de Compra (<strong>Nº ${numPedidoOmie || reqIdCurto}</strong>) e da Requisição (<strong>#${reqIdCurto}</strong>).<br/>
            4. Somente entregar mercadorias acompanhadas da respectiva NF-e e deste Pedido de Compra.
          </div>
        </div>

        <!-- Assinaturas e Homologação Oficial -->
        <div style="display: flex; justify-content: space-between; align-items: flex-end; margin-top: 30px; gap: 20px;">
          <!-- Assinatura da Diretoria Executiva -->
          <div style="flex: 1; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; background-color: #f8fafc; text-align: center;">
            <div style="display: inline-block; background-color: #dcfce7; color: #166534; font-size: 8.5px; font-weight: 800; padding: 2px 8px; border-radius: 4px; border: 1px solid #86efac; margin-bottom: 6px; text-transform: uppercase;">
              Homologado Eletronicamente pela Diretoria
            </div>
            
            <div style="height: 48px; display: flex; align-items: center; justify-content: center; margin-bottom: 4px;">
              ${assinaturaDiretoria
        ? `<img src="${assinaturaDiretoria}" alt="Assinatura Diretor" style="max-height: 46px; max-width: 170px; object-fit: contain;" />`
        : `<div style="font-size: 13px; font-style: italic; color: #334155; font-weight: 700;">${nomeDiretor}</div>`}
            </div>

            <div style="border-top: 1px solid #0f172a; padding-top: 5px;">
              <div style="font-size: 10.5px; font-weight: 800; color: #0f172a;">${nomeDiretor.toUpperCase()}</div>
              <div style="font-size: 8.5px; color: #475569; font-weight: 600;">Diretoria Executiva / Presidência</div>
              <div style="font-size: 7.5px; color: #64748b; margin-top: 2px;">Autorizado e homologado digitalmente em ${dataHomologacao}</div>
            </div>
          </div>

          <!-- De Acordo do Fornecedor Vencedor -->
          <div style="flex: 1; border: 1px dashed #cbd5e1; border-radius: 6px; padding: 10px; background-color: #ffffff; text-align: center;">
            <div style="font-size: 8.5px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-bottom: 6px;">
              Aceite Formal do Fornecedor
            </div>
            
            <div style="height: 48px; display: flex; align-items: flex-end; justify-content: center; margin-bottom: 4px;">
              <span style="font-size: 8.5px; color: #94a3b8; font-style: italic;">Assinatura / Carimbo do Fornecedor</span>
            </div>

            <div style="border-top: 1px solid #0f172a; padding-top: 5px;">
              <div style="font-size: 10.5px; font-weight: 800; color: #0f172a;">${fornNome.substring(0, 32).toUpperCase()}</div>
              <div style="font-size: 8.5px; color: #475569;">De Acordo Comercial & Prazos</div>
              <div style="font-size: 7.5px; color: #64748b; margin-top: 2px;">Data: _____/_____/2026</div>
            </div>
          </div>
        </div>

        <div style="text-align: center; margin-top: 25px; font-size: 8.5px; color: #94a3b8;">
          Documento gerado automaticamente pelo Sistema de Gestão Yamaservice em ${dataEmissao} às ${horaEmissao}
        </div>

      </div>
    `;

    await html2pdf().set(opt).from(element).save();
  };

  // Baixa os PDFs de todos os fornecedores separadamente em sequência
  const gerarTodosPdfsRequisicao = async (req) => {
    if (!req.pedidos_omie || req.pedidos_omie.length === 0) {
      alert('Esta requisição não possui pedidos gerados.');
      return;
    }

    setGerandoPdfId(req.id);
    try {
      for (let i = 0; i < req.pedidos_omie.length; i++) {
        const pedido = req.pedidos_omie[i];
        gerarPdfPedido(req, pedido);
        if (i < req.pedidos_omie.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 800));
        }
      }
    } finally {
      setGerandoPdfId(null);
    }
  };

  const handleAvancarEntradaEstoque = async (reqId) => {
    const reqAlvo = requisicoes.find(r => r.id === reqId);
    const pedidosReq = Array.isArray(reqAlvo?.pedidos_omie) ? reqAlvo.pedidos_omie : [];
    const pedidosInvalidos = pedidosReq.filter(p =>
      !p.numeroPedido ||
      String(p.numeroPedido).trim() === '' ||
      String(p.numeroPedido).toUpperCase().startsWith('ERRO') ||
      String(p.numeroPedido).toUpperCase().startsWith('PED-') ||
      p.resultado_omie?.erro === true ||
      p.erro === true
    );

    if (pedidosReq.length === 0 || pedidosInvalidos.length > 0) {
      const listaPendentes = pedidosInvalidos.map(p => `${getNomeFornecedor(p.fornecedorId)} (${p.numeroPedido || 'Sem código'})`).join(', ');
      alert(`Avanço bloqueado: Todos os pedidos precisam estar sincronizados com código válido na Omie antes de avançar para a Entrada no Estoque.\n\nPendentes: ${listaPendentes || 'Nenhum pedido gerado'}`);
      return;
    }

    setConcluindoId(reqId);
    try {
      const response = await fetch(`/api/requisicoes/${reqId}/simular-nfe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });

      if (!response.ok) {
        const errSim = await response.json().catch(() => ({}));
        if (response.status === 400) {
          throw new Error(errSim.message || 'Não é possível avançar pedidos com erro ou sem código Omie válido.');
        }

        // Fallback apenas se a rota simular-nfe não estiver disponível, validando rigorosamente o retorno
        const resAvancar = await fetch(`/api/requisicoes/${reqId}/avancar-etapa`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ novoStatus: 'concluido' })
        });
        if (!resAvancar.ok) {
          const errAvancar = await resAvancar.json().catch(() => ({}));
          throw new Error(errAvancar.message || 'Falha ao avançar para Entrada no Estoque.');
        }
      }

      window.dispatchEvent(new CustomEvent('compras_contadores_atualizados'));
      alert('Pedido enviado com sucesso para a Entrada no Estoque! O Almoxarifado já pode conferir e receber os produtos.');
      if (setView) {
        setView('entrada');
      } else {
        fetchDados();
      }
    } catch (error) {
      console.error(error);
      alert(error.message || 'Ocorreu um erro ao avançar para a entrada no estoque.');
    } finally {
      setConcluindoId(null);
    }
  };

  const handleDespacharCombustivel = async (reqId) => {
    const reqAlvo = requisicoes.find(r => r.id === reqId);
    const pedidosReq = Array.isArray(reqAlvo?.pedidos_omie) ? reqAlvo.pedidos_omie : [];
    const pedidosInvalidos = pedidosReq.filter(p =>
      !p.numeroPedido ||
      String(p.numeroPedido).trim() === '' ||
      String(p.numeroPedido).toUpperCase().startsWith('ERRO') ||
      String(p.numeroPedido).toUpperCase().startsWith('PED-') ||
      p.resultado_omie?.erro === true ||
      p.erro === true
    );

    if (pedidosReq.length === 0 || pedidosInvalidos.length > 0) {
      const listaPendentes = pedidosInvalidos.map(p => `${getNomeFornecedor(p.fornecedorId)} (${p.numeroPedido || 'Sem código'})`).join(', ');
      alert(`Despacho bloqueado: Todos os pedidos precisam estar sincronizados com código válido na Omie.\n\nPendentes: ${listaPendentes || 'Nenhum pedido gerado'}`);
      return;
    }

    setConcluindoId(reqId);
    try {
      const response = await fetch(`/api/requisicoes/${reqId}/despachar-combustivel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || 'Falha ao despachar o pedido de combustível.');
      }

      window.dispatchEvent(new CustomEvent('compras_contadores_atualizados'));
      alert('Pedido despachado! A carga já aparece como "Aguardando Descarga" para o Almoxarifado receber e informar a Nota Fiscal.');
      if (setView) {
        setView('combustivel');
      } else {
        fetchDados();
      }
    } catch (error) {
      console.error(error);
      alert(error.message || 'Ocorreu um erro ao despachar o combustível.');
    } finally {
      setConcluindoId(null);
    }
  };

  const handleReenviarOmie = async (reqId) => {
    if (reenviandoId) return;
    setReenviandoId(reqId);
    try {
      const res = await fetch(`/api/requisicoes/${reqId}/reenviar-omie`, {
        method: 'POST'
      });
      const data = await res.json().catch(() => ({}));
      await fetchDados();
      window.dispatchEvent(new CustomEvent('compras_contadores_atualizados'));
      if (!res.ok || data.erro) {
        throw new Error(data.message || 'Falha ao sincronizar pedido com a Omie.');
      }
      alert(data.message || 'Pedido sincronizado com sucesso na Omie!');
    } catch (error) {
      alert('Não foi possível sincronizar com a Omie:\n\n' + error.message);
    } finally {
      setReenviandoId(null);
    }
  };

  const toggleExpand = (id) => {
    setExpandido(expandido === id ? null : id);
  };

  if (loading) {
    return <div className={styles.loading}>Buscando pedidos sincronizados na Omie...</div>;
  }

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.headerTitle}>
          <div className={styles.iconHighlight}>
            <ShoppingCart size={28} />
          </div>
          <div>
            <h2>Compras e Pedidos</h2>
            <p>Pedidos de compra oficialmente gerados na Omie</p>
          </div>
        </div>
      </header>

      {requisicoesFiltradas.length === 0 ? (
        <div className={styles.empty}>
          <CheckCircle2 size={48} color="var(--cor-sucesso)" style={{ marginBottom: '16px' }} />
          <h3>Tudo limpo!</h3>
          <p>
            {requisicoes.length === 0
              ? 'Não há nenhum novo Pedido de Compra pendente de visualização.'
              : 'Nenhum pedido de compra corresponde aos filtros de origem ou data selecionados.'}
          </p>
        </div>
      ) : (
        <div className={styles.lista}>
          {requisicoesFiltradas.map(req => {
            const isExpanded = expandido === req.id;
            const pedidos = req.pedidos_omie || [];
            const pedidosInvalidos = pedidos.filter(p =>
              !p.numeroPedido ||
              String(p.numeroPedido).trim() === '' ||
              String(p.numeroPedido).toUpperCase().startsWith('ERRO') ||
              String(p.numeroPedido).toUpperCase().startsWith('PED-') ||
              p.resultado_omie?.erro === true ||
              p.erro === true
            );
            const temErro = pedidosInvalidos.length > 0;
            const temSucesso = pedidos.some(p =>
              p.numeroPedido &&
              !String(p.numeroPedido).toUpperCase().startsWith('ERRO') &&
              !String(p.numeroPedido).toUpperCase().startsWith('PED-') &&
              !p.resultado_omie?.erro &&
              !p.erro
            );
            const semPedidos = pedidos.length === 0;
            const bloqueadoAvancar = semPedidos || temErro;
            const resumoPedidosPendentes = semPedidos
              ? 'Nenhum pedido gerado na Omie'
              : pedidosInvalidos.map(p => `${getNomeFornecedor(p.fornecedorId)} (${p.numeroPedido || 'Sem código'})`).join(', ');

            const dataAprovacaoFormatada = (() => {
              const dt = req.historico_status?.find(h => h.status === 'pedido_gerado')?.data || req.dataAprovacao || req.data;
              try {
                return dt ? new Date(dt).toLocaleDateString('pt-BR') : '-';
              } catch {
                return '-';
              }
            })();

            return (
              <div key={req.id} className={`${styles.card} ${isExpanded ? styles.expanded : ''} ${temErro ? styles.cardComErro : ''}`}>
                <CabecalhoCardRequisicao
                  req={req}
                  onClickHeader={() => toggleExpand(req.id)}
                  chipsAdicionais={
                    <>
                      <span className={styles.reqChip || ''} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.76rem', color: 'var(--cor-texto-secundario)', background: 'var(--cor-fundo-sutil)', padding: '2px 8px', borderRadius: '5px', border: '1px solid var(--cor-borda-cartao)' }} title="Data da Aprovação">
                        <CheckCircle2 size={12} style={{ color: 'var(--cor-sucesso)' }} />
                        <span>Aprovação: <strong style={{ color: 'var(--cor-texto-principal)' }}>{dataAprovacaoFormatada}</strong></span>
                      </span>
                    </>
                  }
                  badgeExtra={
                    temErro && !temSucesso ? (
                      <span className={styles.badgeErroOmie} title="Falha ao gerar o pedido na Omie">
                        <AlertTriangle size={14} /> Erro Omie
                      </span>
                    ) : temErro && temSucesso ? (
                      <span className={styles.badgeParcialOmie} title="Alguns pedidos foram sincronizados e outros falharam na Omie">
                        <AlertTriangle size={14} /> Sincronização Parcial
                      </span>
                    ) : semPedidos ? (
                      <span className={styles.badgeErroOmie} title="Nenhum pedido Omie gerado para esta requisição">
                        <AlertTriangle size={14} /> Sem Pedido Omie
                      </span>
                    ) : req.status_compras === 'aguardando_nfe' ? (
                      <span className={styles.badgeAguardandoNfe}>
                        <Clock size={14} /> Aguardando NFe...
                      </span>
                    ) : (
                      <span className={styles.badgeSincronizado}>
                        <CheckCircle2 size={14} /> Sincronizado Omie
                      </span>
                    )
                  }
                  acoesDireita={isExpanded ? <ChevronDown size={20} className={styles.chevronIcon} /> : <ChevronRight size={20} className={styles.chevronIcon} />}
                />

                {isExpanded && (
                  <div className={styles.cardBody}>
                    <div className={styles.pedidosTituloRow}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <h4 className={styles.pedidosTitulo}>Pedidos Gerados para esta Requisição:</h4>
                        <span className={(req.pedidos_omie && req.pedidos_omie.length > 1) ? styles.badgeCompraMista : styles.badgeCompraExclusiva}>
                          {(req.pedidos_omie && req.pedidos_omie.length > 1)
                            ? `Compra Mista (${req.pedidos_omie.length} Fornecedores)`
                            : 'Compra Exclusiva (1 Fornecedor)'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className={styles.btnImprimirParecer}
                          onClick={() => {
                            const mapaVencedores = { ...(req.vencedores || req.vencedores_pre_aprovados || {}) };
                            if (req.pedidos_omie && req.pedidos_omie.length > 0) {
                              req.pedidos_omie.forEach(p => {
                                (p.itens || []).forEach(it => {
                                  const cId = it.cotacaoId || it.id || p.fornecedorId;
                                  if (it.codigo) mapaVencedores[it.codigo] = cId;
                                  if (it.id) mapaVencedores[it.id] = cId;
                                });
                              });
                            }

                            imprimirParecerCotacao(req, {
                              fornecedores,
                              vencedoresItem: mapaVencedores,
                              pedidos_omie: req.pedidos_omie,
                              assinatura: req.assinatura_diretoria || assinaturaOficial?.assinatura || (typeof localStorage !== 'undefined' ? localStorage.getItem('assinatura_diretoria') : null),
                              nomeDiretor: req.diretor_aprovador || assinaturaOficial?.nome || (typeof localStorage !== 'undefined' ? localStorage.getItem('nome_diretor_aprovador') : '') || 'Kazunori Yamaguchi'
                            });
                          }}
                          title="Visualizar ou imprimir o Parecer de Cotação homologado e assinado pela Diretoria"
                        >
                          <FileText size={15} />
                          <span>Parecer Assinado da Diretoria</span>
                        </button>
                        {req.pedidos_omie && req.pedidos_omie.length > 1 && (
                          <button
                            type="button"
                            className={styles.btnImprimirTodos}
                            onClick={() => gerarTodosPdfsRequisicao(req)}
                            disabled={gerandoPdfId === req.id}
                            title="Baixar os pedidos de compra separados em PDF para cada fornecedor"
                          >
                            <Download size={15} />
                            <span>{gerandoPdfId === req.id ? 'Baixando PDFs...' : `Baixar Todos os Pedidos (${req.pedidos_omie.length} PDFs)`}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className={styles.pedidosGrid}>
                      {req.pedidos_omie && req.pedidos_omie.length > 0 ? (
                        req.pedidos_omie.map((pedido, idx) => {
                          const itensPreparadosTela = (pedido.itens || []).map(item => ({
                            item,
                            prep: prepararItemPedidoExibicao(item, pedido, req, produtos)
                          }));
                          const totaisTela = calcularTotaisPedidoExibicao(req, pedido, itensPreparadosTela.map(x => x.prep));
                          const formatMoedaTela = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0);

                          return (
                          <div key={idx} className={styles.pedidoCard}>
                            {/* Cabeçalho do Pedido */}
                            <div className={styles.pedidoHeader}>
                              <div className={styles.pedidoHeaderFornecedor}>
                                <div className={styles.iconFactoryWrapper}>
                                  <Factory size={16} />
                                </div>
                                <div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                    <h3 className={styles.fornecedorTitulo}>{getNomeFornecedor(pedido.fornecedorId)}</h3>
                                    <span className={styles.badgeQtdItensForn}>
                                      {pedido.itens ? `${pedido.itens.length} ${pedido.itens.length === 1 ? 'item' : 'itens'}` : '0 itens'}
                                    </span>
                                  </div>
                                  <p className={styles.fornecedorSubLabel}>Fornecedor Homologado</p>
                                </div>
                              </div>

                              <div className={styles.pedidoAcoesTop}>
                                <button
                                  type="button"
                                  className={styles.btnImprimirPedido}
                                  onClick={() => gerarPdfPedido(req, pedido)}
                                  title="Baixar Pedido de Compra Oficial (PDF) com os itens exclusivos deste fornecedor"
                                >
                                  <Printer size={14} />
                                  <span>Imprimir Pedido (PDF)</span>
                                </button>

                                <div className={styles.pedidoOmieBox}>
                                  <p className={styles.pedidoOmieLabel}>Pedido Omie</p>
                                  <div className={styles.pedidoOmieNumeroRow}>
                                    <span
                                      className={String(pedido.numeroPedido).startsWith('ERRO') ? styles.pedidoOmieErro : styles.pedidoOmieNumero}
                                      title={pedido.nCodPed ? `ID Técnico Omie: ${pedido.nCodPed}` : undefined}
                                    >
                                      {String(pedido.numeroPedido).startsWith('ERRO') || String(pedido.numeroPedido).startsWith('Nº')
                                        ? pedido.numeroPedido
                                        : `Nº ${pedido.numeroPedido}`}
                                    </span>
                                    {!String(pedido.numeroPedido).startsWith('ERRO') && (
                                      <ExternalLink size={14} style={{ cursor: 'pointer', color: 'var(--cor-destaque)' }} title="Consultar Pedido na Omie" />
                                    )}
                                  </div>
                                  {(!pedido.numeroPedido || String(pedido.numeroPedido).toUpperCase().startsWith('ERRO') || String(pedido.numeroPedido).toUpperCase().startsWith('PED-') || pedido.resultado_omie?.erro === true || pedido.erro === true) && (
                                    <button
                                      type="button"
                                      onClick={() => handleReenviarOmie(req.id)}
                                      className={styles.btnReenviarOmie}
                                      disabled={reenviandoId === req.id}
                                      style={{ opacity: reenviandoId === req.id ? 0.7 : 1, cursor: reenviandoId === req.id ? 'wait' : 'pointer' }}
                                    >
                                      <RefreshCw size={14} className={reenviandoId === req.id ? styles.spin : ''} />
                                      {reenviandoId === req.id ? 'Sincronizando...' : 'Sincronizar Novamente'}
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>

                            {(!pedido.numeroPedido || String(pedido.numeroPedido).toUpperCase().startsWith('ERRO') || String(pedido.numeroPedido).toUpperCase().startsWith('PED-') || pedido.resultado_omie?.erro === true || pedido.erro === true) && (
                              <div className={styles.alertaMotivoErroOmie}>
                                <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                                <div>
                                  <strong>Motivo da falha na Omie:</strong>{' '}
                                  <span>{pedido.motivoErro || pedido.resultado_omie?.mensagem || 'Pedido ainda não sincronizado com a Omie. Clique em Sincronizar Novamente.'}</span>
                                </div>
                              </div>
                            )}

                            {/* Tabela de Itens Organizada */}
                            {pedido.itens && pedido.itens.length > 0 && (
                              <div className={styles.tabelaContainerCompacta}>
                                <table className={styles.tabelaCompacta}>
                                  <thead>
                                    <tr>
                                      <th style={{ width: '40px', textAlign: 'center' }}>#</th>
                                      <th style={{ width: '105px', textAlign: 'center' }}>Código</th>
                                      <th style={{ textAlign: 'left' }}>Descrição do Produto</th>
                                      <th style={{ minWidth: '240px', textAlign: 'left' }}>Cotação</th>
                                      <th style={{ width: '110px', textAlign: 'center' }}>Marca</th>
                                      <th style={{ width: '85px', textAlign: 'center' }}>Prazo</th>
                                      <th style={{ width: '80px', textAlign: 'center' }}>Qtd</th>
                                      <th style={{ width: '100px', textAlign: 'right' }}>Preço Unit.</th>
                                      <th style={{ width: '115px', textAlign: 'right' }}>Imposto (IPI/ST)</th>
                                      <th style={{ width: '110px', textAlign: 'right' }}>Subtotal</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {itensPreparadosTela.map(({ item, prep }, i) => {
                                      const {
                                        descricao,
                                        codigoPrdExibicao,
                                        codForn: codFornTela,
                                        descForn: descFornTela,
                                        marcaFinal: marcaFinalTela,
                                        prazo,
                                        cotacao,
                                        parcial,
                                        desconto,
                                        outros,
                                        valorIpi,
                                        valorSt,
                                        valorImposto,
                                        subtotalComImposto: subtotal
                                      } = prep;

                                      return (
                                        <tr key={i}>
                                          {/* 1. # */}
                                          <td style={{ textAlign: 'center', color: 'var(--cor-texto-secundario)', fontSize: '0.74rem', fontWeight: 700 }}>
                                            {i + 1}
                                          </td>

                                          {/* 2. Código */}
                                          <td style={{ textAlign: 'center' }}>
                                            <div className={styles.colunaCodigo}>
                                              {codFornTela ? (
                                                <>
                                                  <span
                                                    className={styles.badgeCodigoPrd}
                                                    title={`Código no Fornecedor: ${codFornTela}`}
                                                  >
                                                    {codFornTela}
                                                  </span>
                                                  <span style={{ fontSize: '0.67rem', color: 'var(--cor-texto-secundario)', marginTop: '2px' }}>
                                                    Ref: {codigoPrdExibicao}
                                                  </span>
                                                </>
                                              ) : (
                                                <span
                                                  className={styles.badgeCodigoPrd}
                                                  title={item.codigo_item ? `ID Omie: ${item.codigo_item}` : 'Código do Produto'}
                                                >
                                                  {codigoPrdExibicao}
                                                </span>
                                              )}
                                            </div>
                                          </td>

                                          {/* 3. Descrição do Produto */}
                                          <td>
                                            <div className={styles.descContainerCell}>
                                              <span className={styles.descTextoPrincipal} title={descFornTela || descricao}>
                                                {descFornTela || descricao}
                                              </span>
                                              {descFornTela && descFornTela.toUpperCase() !== descricao.toUpperCase() && (
                                                <span style={{ fontSize: '0.71rem', color: 'var(--cor-texto-secundario)', marginTop: '2px', display: 'block' }}>
                                                  Ref. Almox: {descricao}
                                                </span>
                                              )}
                                              {outros.length > 0 && (
                                                <div className={styles.chipsDetalhesRow}>
                                                  {outros.map((out, oIdx) => (
                                                    <span key={oIdx} className={`${styles.chipBase} ${styles.chipGeral}`}>
                                                      {out}
                                                    </span>
                                                  ))}
                                                </div>
                                              )}
                                            </div>
                                          </td>

                                          {/* 4. Cotação */}
                                          <td>
                                            <div className={styles.colunaCotacao}>
                                              {cotacao ? (
                                                <span className={styles.badgeCotacao} title={cotacao}>
                                                  <Package size={12} className={styles.chipIcon} />
                                                  <span>{cotacao}</span>
                                                </span>
                                              ) : (
                                                <span className={styles.textoVazio}>-</span>
                                              )}
                                              {parcial && (
                                                <span className={`${styles.chipBase} ${styles.chipParcial}`} title={`Atendimento Parcial: ${parcial}`}>
                                                  <AlertTriangle size={11} className={styles.chipIcon} />
                                                  <strong className={styles.chipValor}>{parcial}</strong>
                                                </span>
                                              )}
                                              {desconto && (
                                                <span className={`${styles.chipBase} ${styles.chipDesconto}`} title={`Desconto: ${desconto}`}>
                                                  <Percent size={11} className={styles.chipIcon} />
                                                  <strong className={styles.chipValor}>{desconto}</strong>
                                                </span>
                                              )}
                                            </div>
                                          </td>

                                          {/* 5. Marca */}
                                          <td style={{ textAlign: 'center' }}>
                                            {marcaFinalTela ? (
                                              <span className={styles.badgeMarca} title={`Marca: ${marcaFinalTela}`}>
                                                <Tag size={12} className={styles.chipIcon} />
                                                <span>{marcaFinalTela}</span>
                                              </span>
                                            ) : (
                                              <span className={styles.textoVazio}>-</span>
                                            )}
                                          </td>

                                          {/* 6. Prazo */}
                                          <td style={{ textAlign: 'center' }}>
                                            {prazo ? (
                                              <span className={styles.badgePrazo} title={`Prazo: ${prazo}`}>
                                                <Clock size={12} className={styles.chipIcon} />
                                                <span>{prazo}</span>
                                              </span>
                                            ) : (
                                              <span className={styles.textoVazio}>-</span>
                                            )}
                                          </td>

                                          {/* 7. Qtd */}
                                          <td style={{ textAlign: 'center' }}>
                                            <div className={styles.qtdContainer}>
                                              <strong className={styles.qtdTexto}>
                                                {formatarQuantidadeComUnidade(item.quantidade, item.unidade || item.tipoUnidade)}
                                              </strong>
                                            </div>
                                          </td>

                                          {/* 8. Preço Unit. */}
                                          <td style={{ textAlign: 'right' }}>
                                            <span className={styles.precoUnitTexto}>
                                              {formatMoedaTela(item.valor_unitario || 0)}
                                            </span>
                                          </td>

                                          {/* 9. Imposto (IPI / ST) */}
                                          <td style={{ textAlign: 'right' }}>
                                            {valorImposto > 0 ? (
                                              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px', fontSize: '0.75rem', fontWeight: 700, color: 'var(--cor-destaque)' }}>
                                                {valorIpi > 0 && <span>IPI: {formatMoedaTela(valorIpi)}</span>}
                                                {valorSt > 0 && <span>ST: {formatMoedaTela(valorSt)}</span>}
                                              </div>
                                            ) : (
                                              <span className={styles.textoVazio}>-</span>
                                            )}
                                          </td>

                                          {/* 10. Subtotal */}
                                          <td style={{ textAlign: 'right' }}>
                                            <span className={styles.subtotalTexto}>
                                              {formatMoedaTela(subtotal)}
                                            </span>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            )}

                            {/* Rodapé do Pedido (Valor Total e Vinculação) */}
                            <div className={styles.pedidoRodape}>
                              <div>
                                {pedido.nota_fiscal_vinculada ? (
                                  <div className={styles.nfeVinculadaOk}>
                                    <FileCheck size={16} /> NF-e Vinculada: {
                                      pedido.nota_fiscal_vinculada.chaveAcesso && !pedido.nota_fiscal_vinculada.chaveAcesso.startsWith('352609')
                                        ? (pedido.nota_fiscal_vinculada.numeroNF || pedido.nota_fiscal_vinculada.chaveAcesso.substring(25, 34))
                                        : (pedido.nota_fiscal_vinculada.numeroNF || 'Vinculada')
                                    }
                                  </div>
                                ) : (
                                  <div className={styles.nfeVinculadaPendente}>Nenhuma NF-e vinculada</div>
                                )}
                              </div>
                              <div style={{ textAlign: 'right', display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                {(totaisTela.totalDescontos > 0 || totaisTela.totalImpostos > 0 || totaisTela.totalFrete > 0) && (
                                  <div style={{ display: 'flex', gap: '12px', fontSize: '0.78rem', color: 'var(--cor-texto-secundario)', flexWrap: 'wrap' }}>
                                    {totaisTela.totalDescontos > 0 && (
                                      <span>Bruto: <strong style={{ color: 'var(--cor-texto-principal)' }}>{formatMoedaTela(totaisTela.totalProdutosBruto)}</strong></span>
                                    )}
                                    {totaisTela.totalDescontos > 0 && (
                                      <span>Descontos: <strong style={{ color: 'var(--cor-sucesso)' }}>-{formatMoedaTela(totaisTela.totalDescontos)}</strong></span>
                                    )}
                                    <span>Produtos: <strong style={{ color: 'var(--cor-texto-principal)' }}>{formatMoedaTela(totaisTela.totalProdutos)}</strong></span>
                                    {totaisTela.totalImpostos > 0 && (
                                      <span>Impostos (IPI/ST): <strong style={{ color: 'var(--cor-destaque)' }}>{formatMoedaTela(totaisTela.totalImpostos)}</strong></span>
                                    )}
                                    {totaisTela.totalFrete > 0 && (
                                      <span>Frete: <strong style={{ color: 'var(--cor-texto-principal)' }}>{formatMoedaTela(totaisTela.totalFrete)}</strong></span>
                                    )}
                                  </div>
                                )}
                                <div>
                                  <span className={styles.pedidoTotalLabel}>Total do Pedido:</span>
                                  <span className={styles.pedidoTotalValor}>
                                    {formatMoedaTela(totaisTela.totalGeral)}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                        })
                      ) : (
                        <div className={styles.semPedidosAviso}>
                          Nenhum número de pedido retornado (Simulação).
                        </div>
                      )}
                    </div>

                    <div className={styles.cardFooterAcoes}>
                      {bloqueadoAvancar && (
                        <div className={styles.alertaBloqueioAvanco}>
                          <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                          <span>
                            <strong>Avanço bloqueado:</strong> Sincronize os pedidos pendentes na Omie antes de avançar para Entrada no Estoque ({resumoPedidosPendentes}).
                          </span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => (req.eh_combustivel === true ? handleDespacharCombustivel(req.id) : handleAvancarEntradaEstoque(req.id))}
                        disabled={concluindoId === req.id || bloqueadoAvancar}
                        className={styles.btnEntradaDireta}
                        title={
                          bloqueadoAvancar
                            ? `Bloqueado: sincronize os pedidos pendentes na Omie antes de avançar (${resumoPedidosPendentes})`
                            : (req.eh_combustivel === true ? 'Despachar este pedido para o Recebimento de Combustível' : 'Avançar este pedido para a etapa de Entrada no Estoque')
                        }
                      >
                        <PackagePlus size={18} />
                        {concluindoId === req.id
                          ? (req.eh_combustivel === true ? 'Despachando...' : 'Processando Entrada...')
                          : bloqueadoAvancar
                            ? 'Sincronização Omie Pendente'
                            : (req.eh_combustivel === true ? 'Despachar para Recebimento de Combustível' : 'Avançar para Entrada no Estoque')}
                        <ArrowRight size={16} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default Compras;
