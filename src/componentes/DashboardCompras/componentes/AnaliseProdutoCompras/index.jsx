import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  BarChart2,
  X,
  TrendingDown,
  TrendingUp,
  Award,
  Truck,
  Layers,
  Package,
  FileText,
  Globe,
  Table,
  AlertTriangle,
  CheckCircle2,
  Search,
  Copy,
  Check,
  Building,
  Clock,
  Tag,
  History
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
  ReferenceLine
} from 'recharts';
import {
  deduplicarCotacoes,
  obterPrecoUnitarioEquivalente,
  calcularSubtotalOpcao,
  calcularQtdEmbalagens,
  obterCapacidadeEfetiva,
  obterDetalhesCotacaoItem,
  obterDescontoGlobalFornecedor,
  extrairDescontosLinhaCotacao,
  formatarDescontoItemTexto
} from '../../../../utils/cotacoesHelper';
import { formatarQuantidadeComUnidade } from '../../../../utils/classificadorUnidades';
import styles from './AnaliseProdutoCompras.module.css';

const formatarMoeda = (valor) => {
  const num = Number(valor);
  if (!Number.isFinite(num)) return 'R$ 0,00';
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(num);
};

const formatarDataCurta = (dataStr) => {
  if (!dataStr) return '';
  try {
    if (/^\d{2}\/\d{2}\/\d{4}/.test(String(dataStr))) return String(dataStr).slice(0, 10);
    const d = new Date(dataStr);
    if (isNaN(d.getTime())) return String(dataStr);
    return d.toLocaleDateString('pt-BR');
  } catch {
    return String(dataStr);
  }
};

const normalizarTextoComparacao = (str) =>
  String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();

const UNITARIOS_SIMPLES = [
  'Unidade', 'Peça', 'Litro', 'Metro', 'Quilo',
  'UN', 'UND', 'PC', 'PÇ', 'L', 'LT', 'M', 'MT', 'KG'
];

const CustomTooltipGeral = ({ active, payload }) => {
  if (!active || !payload || !payload.length) return null;
  const d = payload[0].payload;
  return (
    <div className={styles.customTooltip}>
      <div className={styles.tooltipTitle}>{d.nomeCompleto}</div>
      <div className={styles.tooltipRow}>
        <span>Produtos:</span>
        <strong>{formatarMoeda(d.totalProdutos)}</strong>
      </div>
      {d.totalImpostos > 0 && (
        <div className={styles.tooltipRow}>
          <span>Impostos (IPI/ST):</span>
          <strong style={{ color: 'var(--cor-destaque)' }}>{formatarMoeda(d.totalImpostos)}</strong>
        </div>
      )}
      {d.frete > 0 && (
        <div className={styles.tooltipRow}>
          <span>Frete{d.tipoFrete ? ` (${d.tipoFrete})` : ''}:</span>
          <strong>{formatarMoeda(d.frete)}</strong>
        </div>
      )}
      <div className={styles.tooltipRow}>
        <span>Total Líquido:</span>
        <strong>{formatarMoeda(d.valorTotal)}</strong>
      </div>
      {(d.descontoGeral > 0 || d.totalDescontos > 0) && (
        <div className={styles.tooltipRow}>
          <span>{d.descontoGlobalConfig?.tipo === 'valor' ? 'Descontos (inc. Global R$):' : 'Descontos:'}</span>
          <strong style={{ color: 'var(--cor-sucesso)' }}>
            {d.totalDescontos > 0 ? `-${formatarMoeda(d.totalDescontos)}` : `-${d.descontoGeral}%`}
            {d.descontoGeral > 0 && d.totalDescontos > 0 ? ` (-${d.descontoGeral}% glob)` : ''}
          </strong>
        </div>
      )}
      <div className={styles.tooltipRow}>
        <span>Cobertura:</span>
        <strong>{d.itensCotados}/{d.totalItensReq} peças ({d.coberturaPct}%)</strong>
      </div>
      <div className={styles.tooltipRow}>
        <span>Prazo Médio:</span>
        <strong>{d.prazoMedio > 0 ? `${d.prazoMedio} dias` : 'Não informado'}</strong>
      </div>
    </div>
  );
};

const AnaliseProdutoCompras = ({
  requisicao,
  fornecedores = [],
  textosCotacoes = {},
  onClose
}) => {
  const [abaAtiva, setAbaAtiva] = useState('peca-a-peca');
  const [pecaSelecionada, setPecaSelecionada] = useState('TODAS');
  const [buscaPeca, setBuscaPeca] = useState('');
  const [buscaTextoPdf, setBuscaTextoPdf] = useState('');
  const [copiadoFornId, setCopiadoFornId] = useState(null);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && onClose) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const mapaFornecedores = useMemo(() => {
    const map = new Map();
    (fornecedores || []).forEach((f) => {
      const id = String(f.codigo_cliente_omie || f.id || f.codigo || '');
      if (id) {
        map.set(id, {
          nome: f.nome_fantasia || f.razao_social || `Fornecedor #${id}`,
          razaoSocial: f.razao_social || '',
          cnpj: f.cnpj_cpf || ''
        });
      }
    });
    return map;
  }, [fornecedores]);

  const obterInfoFornecedor = useCallback((fornId) => {
    const key = String(fornId || '');
    if (mapaFornecedores.has(key)) return mapaFornecedores.get(key);
    return { nome: `Fornecedor #${key}`, razaoSocial: '', cnpj: '' };
  }, [mapaFornecedores]);

  const desmarcadosSet = useMemo(() => {
    return new Set((requisicao?.fornecedores_desmarcados || []).map(String));
  }, [requisicao]);

  // Processamento central dos itens e cotações
  const dadosAnalise = useMemo(() => {
    const itens = (Array.isArray(requisicao?.itens) ? requisicao.itens : []).filter(
      (i) => !i?.oculto && !i?.oculto_orcamento
    );
    const totalItensReq = itens.length;
    const resumoFornMap = new Map();

    let somaMelhorMixItens = 0;
    const fornecedoresNoMixSet = new Set();
    let itensComCotacaoNoMix = 0;
    let somaReferenciaHistorica = 0;
    let itensComReferenciaHistorica = 0;

    const pecasDetalhadas = itens.map((item, idx) => {
      const qtdPedida = Number(item.quantidade) || 1;
      const unidadeBase = item.unidade || 'UN';
      const cotacoesUnicas = deduplicarCotacoes(item.cotacoes || []);

      let refHistValor = Number(item.ultimoPreco || item.valorEstimado || 0);
      let refHistData = '';
      let refHistPedido = '';

      const ofertasValidas = [];

      cotacoesUnicas.forEach((cot) => {
        if (!cot || !cot.fornecedorId) return;
        const fornId = String(cot.fornecedorId);
        const isDesmarcado = desmarcadosSet.has(fornId);

        if (Number(cot.valorHistoricoReferencia) > 0 && refHistValor <= 0) {
          refHistValor = Number(cot.valorHistoricoReferencia);
          refHistData = cot.dataCompra || '';
          refHistPedido = cot.numeroPedidoOmie || '';
        } else if (Number(cot.valorHistoricoReferencia) > 0 && !refHistData) {
          refHistData = cot.dataCompra || '';
          refHistPedido = cot.numeroPedidoOmie || '';
        }

        const valorUnit = Number(cot.valorUnitario) || 0;
        if (valorUnit <= 0 || isDesmarcado) return;

        const fornInfo = obterInfoFornecedor(fornId);
        const dgForn = obterDescontoGlobalFornecedor(requisicao, fornId);
        const cotEfetiva = {
          ...cot,
          descontoGeral: dgForn.tipo === 'percentual' ? dgForn.valor : 0
        };
        const det = obterDetalhesCotacaoItem(cotEfetiva, qtdPedida, unidadeBase);
        const tipo = det.tipoUnidade;
        const capacidade = det.capacidade;
        const isEmbalagem = det.isEmbalagem;
        const qtdEmbalagens = det.qtdComprar;
        const precoEquivalente = det.precoUnitarioEquivalente;
        const subtotal = det.subtotal;
        const { descPct: descItem, descValor: valorDescItem } = extrairDescontosLinhaCotacao(cotEfetiva);
        const descGeral = dgForn.tipo === 'percentual' ? dgForn.valor : 0;
        const descTextoLinha = formatarDescontoItemTexto(cotEfetiva);
        const prazo = Number(cot.previsaoDias) > 0 ? Number(cot.previsaoDias) : 0;
        const qtdCotadaNum = Number(cot.quantidadeCotada) > 0 ? Number(cot.quantidadeCotada) : 0;
        const isParcial = det.isParcial;
        const freteForn = Math.max(
          0,
          Number(requisicao?.fretes_por_fornecedor?.[fornId] ?? cot.frete ?? 0) || 0
        );
        const tipoFreteForn = String(
          requisicao?.tipos_frete_por_fornecedor?.[fornId] || cot.tipoFrete || ''
        ).trim().toUpperCase();

        ofertasValidas.push({
          id: cot.id || `${fornId}_${idx}`,
          fornecedorId: fornId,
          fornecedorNome: fornInfo.nome,
          fornecedorCnpj: fornInfo.cnpj,
          valorUnitarioBruto: valorUnit,
          precoEquivalente,
          subtotalAposDescItem: det.subtotalAposDescItem,
          subtotalProdutos: det.subtotalProdutos,
          valorDescontoItem: det.valorDescontoItem,
          valorDescontoGeral: det.valorDescontoGeral,
          valorIpi: det.valorIpi,
          valorSt: det.valorSt,
          valorImposto: det.valorImposto,
          subtotal,
          tipoUnidade: tipo,
          capacidade,
          isEmbalagem,
          qtdEmbalagens,
          qtdAtendida: det.qtdAtendida,
          quantidadeCotada: qtdCotadaNum,
          isParcial,
          desconto: descItem,
          valorDesconto: valorDescItem,
          descTexto: descTextoLinha,
          descontoGeral: descGeral,
          descontoGlobalConfig: dgForn,
          marca: String(cot.marca || '').trim(),
          codigoFornecedor: String(cot.codigoFornecedor || '').trim(),
          descricaoFornecedor: String(cot.descricaoFornecedor || '').trim(),
          previsaoDias: prazo,
          frete: freteForn,
          tipoFrete: tipoFreteForn,
          condicaoPagamento: String(cot.condicaoPagamento || '').trim(),
          origem: cot.origem || 'sistema',
          dataCotacao: cot.dataCotacao || '',
          valorHistoricoReferencia: Number(cot.valorHistoricoReferencia) || refHistValor || 0,
          dataCompra: cot.dataCompra || refHistData || '',
          numeroPedidoOmie: cot.numeroPedidoOmie || refHistPedido || ''
        });

        // Acumula no resumo global do fornecedor (soma frete e desconto global R$ uma unica vez por fornecedor)
        if (!resumoFornMap.has(fornId)) {
          resumoFornMap.set(fornId, {
            fornId,
            nome: fornInfo.nome,
            cnpj: fornInfo.cnpj,
            itensCotados: 0,
            totalProdutosBruto: 0,
            totalProdutosAposDescItem: 0,
            totalDescontoItem: 0,
            totalDescontoGeralItens: 0,
            totalProdutos: 0,
            totalIpi: 0,
            totalSt: 0,
            totalImpostos: 0,
            frete: freteForn,
            tipoFrete: tipoFreteForn,
            descontoGlobalConfig: dgForn,
            descontoGeral: descGeral,
            prazos: [],
            origensSet: new Set()
          });
        }
        const rForn = resumoFornMap.get(fornId);
        rForn.itensCotados += 1;
        rForn.totalProdutosBruto += det.valorProdutosBruto;
        rForn.totalProdutosAposDescItem += det.subtotalAposDescItem;
        rForn.totalDescontoItem += det.valorDescontoItem;
        rForn.totalDescontoGeralItens += det.valorDescontoGeral;
        rForn.totalProdutos += det.subtotalProdutos;
        rForn.totalIpi += det.valorIpi;
        rForn.totalSt += det.valorSt;
        rForn.totalImpostos += det.valorImposto;
        if (freteForn > rForn.frete) rForn.frete = freteForn;
        if (tipoFreteForn && !rForn.tipoFrete) rForn.tipoFrete = tipoFreteForn;
        if (descGeral > rForn.descontoGeral) rForn.descontoGeral = descGeral;
        if (prazo > 0) rForn.prazos.push(prazo);
        rForn.origensSet.add(cot.origem || 'sistema');
      });

      // Ordena ofertas da peça pelo menor custo total efetivo (desempatando pelo preço unitário equivalente)
      ofertasValidas.sort((a, b) => {
        const custoA = a.isParcial && a.quantidadeCotada > 0 ? (a.subtotal / a.quantidadeCotada) * qtdPedida : a.subtotal;
        const custoB = b.isParcial && b.quantidadeCotada > 0 ? (b.subtotal / b.quantidadeCotada) * qtdPedida : b.subtotal;
        if (Math.abs(custoA - custoB) > 0.009) return custoA - custoB;
        return a.precoEquivalente - b.precoEquivalente;
      });

      const menorOferta = ofertasValidas.length > 0 ? ofertasValidas[0] : null;
      const maiorOferta = ofertasValidas.length > 0 ? ofertasValidas[ofertasValidas.length - 1] : null;

      if (menorOferta) {
        somaMelhorMixItens += menorOferta.subtotal;
        fornecedoresNoMixSet.add(menorOferta.fornecedorId);
        itensComCotacaoNoMix += 1;
      }

      if (refHistValor > 0) {
        somaReferenciaHistorica += refHistValor * qtdPedida;
        itensComReferenciaHistorica += 1;
      }

      return {
        codigo: item.codigo || `ITEM-${idx + 1}`,
        descricao: item.descricao || 'Peça sem descrição',
        quantidade: qtdPedida,
        unidade: unidadeBase,
        marcaReferencia: item.marca || '',
        refHistValor,
        refHistData,
        refHistPedido,
        ofertas: ofertasValidas,
        menorOferta,
        maiorOferta
      };
    });

    const freteMelhorMix = Array.from(fornecedoresNoMixSet).reduce(
      (acc, fId) => acc + Math.max(0, Number(requisicao?.fretes_por_fornecedor?.[fId] || 0)),
      0
    );
    const descontoGlobalFixoMix = Array.from(fornecedoresNoMixSet).reduce((acc, fId) => {
      const dg = obterDescontoGlobalFornecedor(requisicao, fId);
      if (dg.tipo === 'valor' && dg.valor > 0) {
        const baseMixForn = pecasDetalhadas.reduce(
          (s, p) => (p.menorOferta?.fornecedorId === fId ? s + (p.menorOferta.subtotalAposDescItem || 0) : s),
          0
        );
        return acc + Math.min(dg.valor, baseMixForn);
      }
      return acc;
    }, 0);
    const somaMelhorMix = Number(Math.max(0, somaMelhorMixItens - descontoGlobalFixoMix + freteMelhorMix).toFixed(2));

    // Monta ranking de fornecedores
    const listaFornecedores = Array.from(resumoFornMap.values()).map((f) => {
      const dg = f.descontoGlobalConfig || { tipo: 'percentual', valor: 0 };
      let totalDescontoGeral = f.totalDescontoGeralItens;
      let totalProdutos = f.totalProdutos;
      if (dg.tipo === 'valor' && dg.valor > 0 && f.totalProdutosAposDescItem > 0) {
        totalDescontoGeral = Math.min(dg.valor, f.totalProdutosAposDescItem);
        totalProdutos = Math.max(0, f.totalProdutosAposDescItem - totalDescontoGeral);
      }
      totalProdutos = Number(totalProdutos.toFixed(2));
      totalDescontoGeral = Number(totalDescontoGeral.toFixed(2));
      const totalDescontoItem = Number(f.totalDescontoItem.toFixed(2));
      const totalDescontos = Number((totalDescontoItem + totalDescontoGeral).toFixed(2));
      const totalProdutosBruto = Number(f.totalProdutosBruto.toFixed(2));
      const totalIpi = Number(f.totalIpi.toFixed(2));
      const totalSt = Number(f.totalSt.toFixed(2));
      const totalImpostos = Number(f.totalImpostos.toFixed(2));
      const frete = Number((f.frete || 0).toFixed(2));
      const valorBruto = Number((totalProdutosBruto + totalImpostos + frete).toFixed(2));
      const valorTotal = Number((totalProdutos + totalImpostos + frete).toFixed(2));
      const prazoMedio = f.prazos.length > 0
        ? Math.round(f.prazos.reduce((acc, p) => acc + p, 0) / f.prazos.length)
        : 0;
      const coberturaPct = totalItensReq > 0 ? Math.round((f.itensCotados / totalItensReq) * 100) : 0;

      return {
        ...f,
        totalProdutosBruto,
        totalDescontoItem,
        totalDescontoGeral,
        totalDescontos,
        totalProdutos,
        totalIpi,
        totalSt,
        totalImpostos,
        frete,
        valorBruto,
        totalItensReq,
        coberturaPct,
        valorTotal,
        prazoMedio,
        origens: Array.from(f.origensSet),
        nomeCurto: f.nome.length > 22 ? f.nome.slice(0, 20) + '...' : f.nome,
        nomeCompleto: f.nome
      };
    });

    // Ordena: maior cobertura primeiro, depois menor valorTotal
    listaFornecedores.sort((a, b) => {
      if (b.itensCotados !== a.itensCotados) return b.itensCotados - a.itensCotados;
      return a.valorTotal - b.valorTotal;
    });

    // Define cores semânticas para o gráfico geral respeitando empate
    const minVal = listaFornecedores.length > 0 ? Math.min(...listaFornecedores.map(f => f.valorTotal)) : 0;
    const maxVal = listaFornecedores.length > 0 ? Math.max(...listaFornecedores.map(f => f.valorTotal)) : 0;

    listaFornecedores.forEach((f, idx) => {
      if (idx === 0 || (Math.abs(f.valorTotal - minVal) < 0.01 && f.itensCotados === listaFornecedores[0].itensCotados)) {
        f.corBarra = '#10b981'; // Verde (Mais em conta / Melhor cobertura)
      } else if (Math.abs(f.valorTotal - maxVal) < 0.01 && maxVal - minVal > 0.01 && listaFornecedores.length > 1) {
        f.corBarra = '#ef4444'; // Vermelho (Mais caro apenas quando estritamente maior que o menor)
      } else {
        f.corBarra = '#f59e0b'; // Laranja (Intermediário)
      }
    });

    const melhorFornecedorUnico = listaFornecedores.length > 0 ? listaFornecedores[0] : null;
    const fornecedorMaisCaroMesmaCobertura = listaFornecedores.length > 1
      ? [...listaFornecedores]
          .filter(f => f.itensCotados === melhorFornecedorUnico.itensCotados)
          .sort((a, b) => b.valorTotal - a.valorTotal)[0] || listaFornecedores[listaFornecedores.length - 1]
      : null;

    const comPrazo = listaFornecedores.filter(f => f.prazoMedio > 0);
    comPrazo.sort((a, b) => a.prazoMedio - b.prazoMedio);
    const fornecedorMaisRapido = comPrazo.length > 0 ? comPrazo[0] : null;

    return {
      totalItensReq,
      pecasDetalhadas,
      listaFornecedores,
      somaMelhorMix,
      freteMelhorMix,
      itensComCotacaoNoMix,
      melhorFornecedorUnico,
      fornecedorMaisCaroMesmaCobertura,
      fornecedorMaisRapido,
      somaReferenciaHistorica,
      itensComReferenciaHistorica
    };
  }, [requisicao, desmarcadosSet, obterInfoFornecedor]);

  // Textos brutos de propostas (PDF/Portal/IA)
  const propostasTextos = useMemo(() => {
    const combinados = {
      ...(requisicao?.textosCotacoes || {}),
      ...(textosCotacoes || {})
    };
    const prefixo = `${requisicao?.id}_`;
    const lista = [];

    Object.entries(combinados).forEach(([chave, texto]) => {
      if (!texto || !String(texto).trim()) return;
      if (chave.startsWith(prefixo)) {
        const fornId = chave.slice(prefixo.length);
        const info = obterInfoFornecedor(fornId);
        lista.push({
          fornId,
          nome: info.nome,
          cnpj: info.cnpj,
          texto: String(texto).trim()
        });
      }
    });

    return lista;
  }, [requisicao, textosCotacoes, obterInfoFornecedor]);

  const pecasFiltradas = useMemo(() => {
    return dadosAnalise.pecasDetalhadas.filter((p) => {
      if (pecaSelecionada !== 'TODAS' && p.codigo !== pecaSelecionada) return false;
      if (!buscaPeca.trim()) return true;
      const t = buscaPeca.toLowerCase();
      const bateItem = p.codigo.toLowerCase().includes(t) || p.descricao.toLowerCase().includes(t);
      const bateOferta = p.ofertas.some(
        (o) =>
          o.fornecedorNome.toLowerCase().includes(t) ||
          o.marca.toLowerCase().includes(t) ||
          (o.codigoFornecedor || '').toLowerCase().includes(t) ||
          o.descricaoFornecedor.toLowerCase().includes(t)
      );
      return bateItem || bateOferta;
    });
  }, [dadosAnalise.pecasDetalhadas, pecaSelecionada, buscaPeca]);

  const copiarTextoProposta = (fornId, texto) => {
    navigator.clipboard.writeText(texto);
    setCopiadoFornId(fornId);
    setTimeout(() => setCopiadoFornId(null), 2000);
  };

  const renderBadgeOrigem = (origem) => {
    const o = String(origem || '').toLowerCase();
    if (o === 'pdf' || o === 'ia') {
      return (
        <span className={styles.badgeOrigemPdf} title="Extraído via Assistente IA de PDF ou Texto">
          <FileText size={11} /> PDF / IA
        </span>
      );
    }
    if (o === 'portal') {
      return (
        <span className={styles.badgeOrigemPortal} title="Preenchido diretamente pelo Fornecedor via Link">
          <Globe size={11} /> Link Portal
        </span>
      );
    }
    return (
      <span className={styles.badgeOrigemPlanilha} title="Digitado ou ajustado na Planilha do Sistema">
        <Table size={11} /> Planilha
      </span>
    );
  };

  if (!requisicao) return null;

  const {
    totalItensReq,
    listaFornecedores,
    somaMelhorMix,
    freteMelhorMix,
    itensComCotacaoNoMix,
    melhorFornecedorUnico,
    fornecedorMaisCaroMesmaCobertura,
    fornecedorMaisRapido,
    somaReferenciaHistorica,
    itensComReferenciaHistorica
  } = dadosAnalise;

  const economiaMixVsMaisCaro =
    fornecedorMaisCaroMesmaCobertura && somaMelhorMix > 0 && fornecedorMaisCaroMesmaCobertura.valorTotal - somaMelhorMix > 0.01
      ? fornecedorMaisCaroMesmaCobertura.valorTotal - somaMelhorMix
      : 0;

  const economiaCalculadaPrincipal =
    economiaMixVsMaisCaro > 0
      ? economiaMixVsMaisCaro
      : somaReferenciaHistorica > 0 && somaReferenciaHistorica - somaMelhorMix > 0.01
        ? somaReferenciaHistorica - somaMelhorMix
        : 0;

  return (
    <div className={styles.modalOverlay} onClick={onClose}>
      <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
        {/* Cabeçalho */}
        <header className={styles.modalHeader}>
          <div className={styles.headerLeft}>
            <div className={styles.headerIconBox}>
              <BarChart2 size={20} />
            </div>
            <div className={styles.headerTitleGroup}>
              <h2>
                Análise Comparativa de Cotações
                <span className={styles.reqBadge}>
                  Req #{String(requisicao.id).slice(-6)}
                </span>
              </h2>
              <div className={styles.headerMetaList}>
                {requisicao.solicitante && (
                  <span className={styles.headerMetaItem}>
                    Solicitante: <strong>{requisicao.solicitante}</strong>
                  </span>
                )}
                {(requisicao.setor || requisicao.departamento) && (
                  <span className={styles.headerMetaItem}>
                    Setor: <strong>{requisicao.setor || requisicao.departamento}</strong>
                  </span>
                )}
                {(requisicao.placa || requisicao.veiculo || requisicao.centroCusto) && (
                  <span className={styles.headerMetaItem}>
                    Destino/Frota: <strong>{requisicao.placa || requisicao.veiculo || requisicao.centroCusto}</strong>
                  </span>
                )}
                <span className={styles.headerMetaItem}>
                  <Package size={13} /> <strong>{totalItensReq}</strong> peça(s)
                </span>
                <span className={styles.headerMetaItem}>
                  <Building size={13} /> <strong>{listaFornecedores.length}</strong> fornecedor(es) com preço
                </span>
              </div>
            </div>
          </div>

          <button type="button" className={styles.btnClose} onClick={onClose} title="Fechar (ESC)">
            Fechar <X size={15} />
          </button>
        </header>

        {/* Navegação de Abas (Padrão: Decisão Rápida — Peça a Peça) */}
        <nav className={styles.tabsBar}>
          <button
            type="button"
            className={`${styles.tabBtn} ${abaAtiva === 'peca-a-peca' ? styles.tabBtnActive : ''}`}
            onClick={() => setAbaAtiva('peca-a-peca')}
          >
            <Layers size={15} />
            Decisão Rápida — Peça a Peça
            <span className={styles.tabBadge}>{totalItensReq}</span>
          </button>

          <button
            type="button"
            className={`${styles.tabBtn} ${abaAtiva === 'visao-geral' ? styles.tabBtnActive : ''}`}
            onClick={() => setAbaAtiva('visao-geral')}
          >
            <BarChart2 size={15} />
            Gráficos Globais e Ranking
            <span className={styles.tabBadge}>{listaFornecedores.length}</span>
          </button>

          <button
            type="button"
            className={`${styles.tabBtn} ${abaAtiva === 'propostas-originais' ? styles.tabBtnActive : ''}`}
            onClick={() => setAbaAtiva('propostas-originais')}
          >
            <FileText size={15} />
            Propostas Originais (PDF / Texto)
            <span className={styles.tabBadge}>{propostasTextos.length}</span>
          </button>
        </nav>

        {/* Conteúdo das Abas */}
        <div className={styles.modalBody}>
          {/* ABA 1 (PADRÃO): DECISÃO RÁPIDA — PEÇA A PEÇA */}
          {abaAtiva === 'peca-a-peca' && (
            <>
              {/* Faixa Resumo Compacta em 1 Linha */}
              <div className={styles.compactKpiStrip}>
                <div className={`${styles.compactKpiItem} ${styles.kpiCardSuccess}`}>
                  <div className={styles.compactKpiLabel}>
                    <span>Melhor Mix (Item a Item)</span>
                    <TrendingDown size={13} color="var(--cor-sucesso)" />
                  </div>
                  <div className={styles.compactKpiMain}>
                    <span className={`${styles.compactKpiValue} ${styles.kpiValueSuccess}`}>
                      {somaMelhorMix > 0 ? formatarMoeda(somaMelhorMix) : 'Aguardando'}
                    </span>
                    <span className={styles.compactKpiSub}>
                      ({itensComCotacaoNoMix}/{totalItensReq} peças cotadas)
                    </span>
                  </div>
                </div>

                <div className={`${styles.compactKpiItem} ${styles.kpiCardHighlight}`}>
                  <div className={styles.compactKpiLabel}>
                    <span>Melhor Fornecedor Único</span>
                    <Award size={13} color="var(--cor-destaque)" />
                  </div>
                  <div className={styles.compactKpiMain}>
                    <span className={`${styles.compactKpiValue} ${styles.kpiValueHighlight}`}>
                      {melhorFornecedorUnico ? formatarMoeda(melhorFornecedorUnico.valorTotal) : '—'}
                    </span>
                    <span className={styles.compactKpiSub} title={melhorFornecedorUnico?.nome || ''}>
                      {melhorFornecedorUnico
                        ? `${melhorFornecedorUnico.nome} (${melhorFornecedorUnico.itensCotados}/${totalItensReq})`
                        : 'Sem ofertas'}
                    </span>
                  </div>
                </div>

                <div className={`${styles.compactKpiItem} ${styles.kpiCardInfo}`}>
                  <div className={styles.compactKpiLabel}>
                    <span>Mais Rápido</span>
                    <Truck size={13} color="#3b82f6" />
                  </div>
                  <div className={styles.compactKpiMain}>
                    <span className={styles.compactKpiValue}>
                      {fornecedorMaisRapido ? `${fornecedorMaisRapido.prazoMedio} dia(s)` : 'Não inf.'}
                    </span>
                    <span className={styles.compactKpiSub} title={fornecedorMaisRapido?.nome || ''}>
                      {fornecedorMaisRapido ? fornecedorMaisRapido.nome : 'Sem prazo'}
                    </span>
                  </div>
                </div>

                <div className={`${styles.compactKpiItem} ${styles.kpiCardEconomy}`}>
                  <div className={styles.compactKpiLabel}>
                    <span>Economia Identificada</span>
                    <CheckCircle2 size={13} color="#10b981" />
                  </div>
                  <div className={styles.compactKpiMain}>
                    <span className={`${styles.compactKpiValue} ${styles.kpiValueSuccess}`}>
                      {formatarMoeda(economiaCalculadaPrincipal)}
                    </span>
                    <span className={styles.compactKpiSub}>
                      {economiaMixVsMaisCaro > 0 && fornecedorMaisCaroMesmaCobertura
                        ? `vs. ${fornecedorMaisCaroMesmaCobertura.nome}`
                        : itensComReferenciaHistorica > 0
                          ? `Ref. Hist.: ${formatarMoeda(somaReferenciaHistorica)}`
                          : 'Comparativo direto'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Barra de Busca + Filtro Rápido Opcional */}
              <div className={styles.pecasFilterBar}>
                <div className={styles.searchBox}>
                  <Search size={15} color="var(--cor-texto-secundario)" />
                  <input
                    type="text"
                    value={buscaPeca}
                    onChange={(e) => setBuscaPeca(e.target.value)}
                    placeholder="Buscar por código, peça, marca, descrição original do PDF ou fornecedor..."
                  />
                  {buscaPeca && (
                    <button
                      type="button"
                      onClick={() => setBuscaPeca('')}
                      style={{ background: 'none', border: 'none', color: 'var(--cor-texto-secundario)', cursor: 'pointer' }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div className={styles.pecasSelectGroup}>
                  <Layers size={15} color="var(--cor-destaque)" />
                  <select
                    value={pecaSelecionada}
                    onChange={(e) => setPecaSelecionada(e.target.value)}
                    className={styles.selectInput}
                  >
                    <option value="TODAS">Exibir Todas as Peças ({totalItensReq})</option>
                    {dadosAnalise.pecasDetalhadas.map((p) => (
                      <option key={p.codigo} value={p.codigo}>
                        {p.codigo} — {p.descricao} ({p.ofertas.length} oferta{p.ofertas.length === 1 ? '' : 's'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Exibição de TODAS as Peças em Cards Verticais */}
              {pecasFiltradas.map((peca) => {
                const { menorOferta, maiorOferta, ofertas } = peca;
                const obterCustoEfetivoOferta = (of) => {
                  if (!of) return 0;
                  if (of.isParcial && of.qtdAtendida > 0) {
                    return (of.subtotal / of.qtdAtendida) * peca.quantidade;
                  }
                  if (of.isParcial && of.quantidadeCotada > 0) {
                    return (of.subtotal / of.quantidadeCotada) * peca.quantidade;
                  }
                  return of.subtotal;
                };
                const minCusto = menorOferta ? obterCustoEfetivoOferta(menorOferta) : 0;
                const maxCusto = maiorOferta ? obterCustoEfetivoOferta(maiorOferta) : 0;
                const empateTotal = ofertas.length > 1 && Math.abs(maxCusto - minCusto) < 0.01;
                const qtdEmpatadosMenor = ofertas.filter((x) => Math.abs(obterCustoEfetivoOferta(x) - minCusto) < 0.01).length;
                const variacaoPct =
                  !empateTotal && minCusto > 0 && maxCusto > minCusto
                    ? Math.round(((maxCusto - minCusto) / minCusto) * 100)
                    : 0;

                return (
                  <div key={peca.codigo} className={styles.itemCard}>
                    {/* Cabeçalho da Peça */}
                    <div className={styles.itemHeader}>
                      <div className={styles.itemTitleBox}>
                        <div className={styles.itemCodeRow}>
                          <span className={styles.codeBadge}>{peca.codigo}</span>
                          <span className={styles.qtdBadge}>
                            Qtd. Solicitada: {formatarQuantidadeComUnidade(peca.quantidade, peca.unidade)}
                          </span>
                          {peca.marcaReferencia && (
                            <span className={styles.refHistBadge}>
                              Ref. Marca: {peca.marcaReferencia}
                            </span>
                          )}
                          {peca.refHistValor > 0 && (
                            <span className={styles.refHistBadge}>
                              <History size={12} />
                              Últ. Compra: {formatarMoeda(peca.refHistValor)}/{peca.unidade}
                              {peca.refHistData ? ` (${formatarDataCurta(peca.refHistData)})` : ''}
                              {peca.refHistPedido ? ` • Ped. #${peca.refHistPedido}` : ''}
                            </span>
                          )}
                        </div>
                        <h4 className={styles.itemName}>{peca.descricao}</h4>
                      </div>

                      <div className={styles.itemStatsRight}>
                        {menorOferta ? (
                          <>
                            <div className={styles.statPill}>
                              <span className={styles.statPillLabel}>Menor Preço Unit.</span>
                              <span className={styles.statPillValue} style={{ color: 'var(--cor-sucesso)' }}>
                                {formatarMoeda(menorOferta.precoEquivalente)}/{peca.unidade}
                              </span>
                            </div>
                            <div className={styles.statPill}>
                              <span className={styles.statPillLabel}>Menor Subtotal</span>
                              <span className={styles.statPillValue} style={{ color: 'var(--cor-sucesso)' }}>
                                {formatarMoeda(menorOferta.subtotal)}
                              </span>
                            </div>
                            {ofertas.length > 1 && (
                              <div className={styles.statPill}>
                                <span className={styles.statPillLabel}>
                                  {empateTotal ? 'Comparativo' : 'Amplitude'}
                                </span>
                                <span
                                  className={styles.statPillValue}
                                  style={{ color: empateTotal ? '#34d399' : '#fbbf24' }}
                                >
                                  {empateTotal ? 'Empate (0%)' : `+${variacaoPct}%`}
                                </span>
                              </div>
                            )}
                          </>
                        ) : (
                          <span className={styles.badgeHighPrice}>Sem Ofertas Válidas</span>
                        )}
                      </div>
                    </div>

                    {/* Lista Limpa de Fornecedores em Grid (SEM scroll horizontal) */}
                    {ofertas.length > 0 ? (
                      <div className={styles.offersList}>
                        {ofertas.map((of, idxOf) => {
                          const custoOf = obterCustoEfetivoOferta(of);
                          const isMenor = Math.abs(custoOf - minCusto) < 0.01;
                          const isMaior =
                            !empateTotal &&
                            custoOf > minCusto &&
                            Math.abs(custoOf - maxCusto) < 0.01;

                          const diffParaMenorPct =
                            !empateTotal && minCusto > 0 && custoOf > minCusto
                              ? Math.round(((custoOf - minCusto) / minCusto) * 100)
                              : 0;
                          const diffParaMenorSubtotal =
                            !empateTotal && menorOferta && of.subtotal > menorOferta.subtotal
                              ? of.subtotal - menorOferta.subtotal
                              : 0;

                          let rowStateClass = styles.offerRowMid;
                          let corBarra = '#f59e0b';
                          if (empateTotal) {
                            rowStateClass = styles.offerRowTie;
                            corBarra = '#10b981';
                          } else if (isMenor) {
                            rowStateClass = styles.offerRowBest;
                            corBarra = '#10b981';
                          } else if (isMaior) {
                            rowStateClass = styles.offerRowWorst;
                            corBarra = '#ef4444';
                          }

                          const refHist = of.valorHistoricoReferencia || peca.refHistValor || 0;
                          const diffHistPct =
                            refHist > 0
                              ? Math.round(((of.precoEquivalente - refHist) / refHist) * 100)
                              : null;

                          const temDescForn = Boolean(of.descricaoFornecedor);
                          const isDescDiferente =
                            temDescForn &&
                            normalizarTextoComparacao(of.descricaoFornecedor) !==
                              normalizarTextoComparacao(peca.descricao);

                          const barWidthPct =
                            maxCusto > 0
                              ? Math.max(15, Math.min(100, Math.round((custoOf / maxCusto) * 100)))
                              : 100;

                          return (
                            <div
                              key={of.id}
                              className={`${styles.offerRowCard} ${rowStateClass}`}
                            >
                              {/* 1. Fornecedor, Ranking e Origem */}
                              <div className={styles.offerColSupplier}>
                                <div className={styles.supplierTitleRow}>
                                  <span className={styles.rankCircle}>
                                    {empateTotal || (isMenor && qtdEmpatadosMenor > 1)
                                      ? '1º='
                                      : `${idxOf + 1}º`}
                                  </span>
                                  <span className={styles.supplierNameText}>
                                    {of.fornecedorNome}
                                  </span>
                                </div>

                                <div className={styles.supplierBadgesRow}>
                                  {empateTotal ? (
                                    <span className={styles.badgeTiePrice}>
                                      Empate — Mesmo Preço
                                    </span>
                                  ) : isMenor ? (
                                    <span className={styles.badgeBestPrice}>
                                      {qtdEmpatadosMenor > 1 ? 'Empate Menor Preço' : 'Mais Barato'}
                                    </span>
                                  ) : isMaior ? (
                                    <span className={styles.badgeHighPrice}>
                                      Mais Caro (+{diffParaMenorPct}%)
                                    </span>
                                  ) : (
                                    <span className={styles.badgeMidPrice}>
                                      +{diffParaMenorPct}% vs. menor
                                    </span>
                                  )}

                                  {renderBadgeOrigem(of.origem)}
                                </div>

                                {of.fornecedorCnpj && (
                                  <span className={styles.supplierCnpjText}>
                                    CNPJ: {of.fornecedorCnpj}
                                  </span>
                                )}
                              </div>

                              {/* 2. Produto Ofertado (Marca + Cód. Fornecedor + Nome no PDF / Fornecedor) */}
                              <div className={styles.offerColProduct}>
                                <div className={styles.brandLine}>
                                  <Tag size={12} color="var(--cor-destaque)" />
                                  <span>Marca:</span>
                                  <strong>
                                    {of.marca || (
                                      <span style={{ color: 'var(--cor-texto-secundario)', fontWeight: 500 }}>
                                        Não informada
                                      </span>
                                    )}
                                  </strong>
                                  {of.codigoFornecedor && (
                                    <span className={styles.codFornBadge} title="Código de catálogo do fornecedor">
                                      Cód. Forn: {of.codigoFornecedor}
                                    </span>
                                  )}
                                </div>

                                {temDescForn ? (
                                  isDescDiferente ? (
                                    <div className={styles.pdfDescDiffBox}>
                                      <span className={styles.pdfDescDiffTag}>
                                        <FileText size={11} /> Nome no PDF / Substituto
                                      </span>
                                      <span className={styles.pdfDescText}>
                                        &ldquo;{of.descricaoFornecedor}&rdquo;
                                      </span>
                                    </div>
                                  ) : (
                                    <div className={styles.pdfDescSameBox}>
                                      No PDF: &ldquo;{of.descricaoFornecedor}&rdquo;
                                    </div>
                                  )
                                ) : (
                                  <div className={styles.pdfDescSameBox}>
                                    Conforme descrição do sistema
                                  </div>
                                )}
                              </div>

                              {/* 3. Condições, Embalagem e Entrega */}
                              <div className={styles.offerColConditions}>
                                {of.isEmbalagem ? (
                                  <div className={styles.packConversionBox}>
                                    <strong>
                                      {of.qtdEmbalagens}x {of.tipoUnidade} (c/ {of.capacidade} {peca.unidade})
                                    </strong>
                                    <span>
                                      Total entregue: {of.qtdEmbalagens * of.capacidade} {peca.unidade} •{' '}
                                      {formatarMoeda(of.valorUnitarioBruto)}/{of.tipoUnidade}
                                    </span>
                                  </div>
                                ) : (
                                  <div className={styles.condMetaRow}>
                                    <span>
                                      Unidade: <strong>{of.tipoUnidade}</strong>
                                    </span>
                                    {of.quantidadeCotada > 0 && (
                                      <span>
                                        • Qtd. Cotada: <strong>{of.quantidadeCotada}</strong>
                                      </span>
                                    )}
                                  </div>
                                )}

                                {of.isParcial && (
                                  <div>
                                    <span className={styles.badgeParcial}>
                                      <AlertTriangle size={11} /> Entrega Parcial ({of.qtdAtendida} de {peca.quantidade} {peca.unidade})
                                    </span>
                                  </div>
                                )}

                                <div className={styles.condMetaRow}>
                                  <span>
                                    <Clock size={11} style={{ marginRight: '3px', verticalAlign: 'middle' }} />
                                    Prazo: <strong>{of.previsaoDias > 0 ? `${of.previsaoDias}d` : 'A definir'}</strong>
                                  </span>

                                  {(of.descTexto || of.descontoGlobalConfig?.valor > 0) && (
                                    <span style={{ color: 'var(--cor-sucesso)', fontWeight: 700 }}>
                                      {of.descTexto ? `${of.descTexto} item ` : ''}
                                      {of.descontoGlobalConfig?.valor > 0
                                        ? (of.descontoGlobalConfig.tipo === 'valor'
                                            ? `-${formatarMoeda(of.descontoGlobalConfig.valor)} global`
                                            : `-${of.descontoGlobalConfig.valor}% global`)
                                        : ''}
                                    </span>
                                  )}

                                  {of.valorImposto > 0 && (
                                    <span
                                      className={styles.taxBadgeItem}
                                      title={`IPI: ${formatarMoeda(of.valorIpi)} | ST: ${formatarMoeda(of.valorSt)}`}
                                    >
                                      Imp: {formatarMoeda(of.valorImposto)}
                                    </span>
                                  )}

                                  {(of.frete > 0 || of.tipoFrete) && (
                                    <span title="Frete global da proposta do fornecedor (não somado por peça)">
                                      Frete Global F.:{' '}
                                      <strong>
                                        {of.frete > 0 ? formatarMoeda(of.frete) : 'R$ 0,00'}
                                        {of.tipoFrete ? ` (${of.tipoFrete})` : ''}
                                      </strong>
                                    </span>
                                  )}

                                  {of.condicaoPagamento && (
                                    <span>
                                      Pgto: <strong>{of.condicaoPagamento}</strong>
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* 4. Decisão de Preço + Barra Visual Proporcional */}
                              <div className={styles.offerColPricing}>
                                <div className={styles.priceMainRow}>
                                  <div>
                                    <span
                                      className={styles.unitEquivPrice}
                                      style={{
                                        color: isMenor ? 'var(--cor-sucesso)' : 'var(--cor-texto-principal)'
                                      }}
                                    >
                                      {formatarMoeda(of.precoEquivalente)}
                                    </span>
                                    <span className={styles.unitEquivUnit}>/{peca.unidade}</span>
                                  </div>

                                  <span className={styles.subtotalPrice}>
                                    Total: {formatarMoeda(of.subtotal)}
                                  </span>
                                </div>

                                {of.valorImposto > 0 && (
                                  <div className={styles.priceBreakdownSub}>
                                    Prod: {formatarMoeda(of.subtotalProdutos)} + Imp: {formatarMoeda(of.valorImposto)}
                                  </div>
                                )}

                                <div className={styles.priceBarTrack}>
                                  <div
                                    className={styles.priceBarFill}
                                    style={{
                                      width: `${barWidthPct}%`,
                                      backgroundColor: corBarra
                                    }}
                                  />
                                </div>

                                <div className={styles.priceCompareFooter}>
                                  {empateTotal ? (
                                    <span style={{ color: '#34d399', fontWeight: 700 }}>
                                      Preços idênticos entre fornecedores
                                    </span>
                                  ) : isMenor ? (
                                    <span style={{ color: 'var(--cor-sucesso)', fontWeight: 700 }}>
                                      Melhor opção para esta peça
                                    </span>
                                  ) : (
                                    <span style={{ color: isMaior ? 'var(--cor-erro)' : '#fbbf24', fontWeight: 600 }}>
                                      +{formatarMoeda(diffParaMenorSubtotal)} (+{diffParaMenorPct}%) vs. menor
                                    </span>
                                  )}

                                  {refHist > 0 && diffHistPct !== null && (
                                    <span
                                      style={{
                                        fontWeight: 700,
                                        color: diffHistPct <= 0 ? 'var(--cor-sucesso)' : 'var(--cor-erro)',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '2px'
                                      }}
                                      title={`Referência Histórica: ${formatarMoeda(refHist)}`}
                                    >
                                      {diffHistPct <= 0 ? <TrendingDown size={11} /> : <TrendingUp size={11} />}
                                      {diffHistPct > 0 ? `+${diffHistPct}%` : `${diffHistPct}%`} vs. hist.
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className={styles.emptyState} style={{ padding: '14px' }}>
                        <span>Nenhum fornecedor ativo ofertou preço para esta peça.</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}

          {/* ABA 2: GRÁFICOS GLOBAIS E RANKING */}
          {abaAtiva === 'visao-geral' && (
            <>
              {/* KPIs Superiores */}
              <div className={styles.kpiGrid}>
                <div className={`${styles.kpiCard} ${styles.kpiCardSuccess}`}>
                  <div className={styles.kpiHeader}>
                    <span>Melhor Cenário Mix (Item a Item)</span>
                    <TrendingDown size={16} color="var(--cor-sucesso)" />
                  </div>
                  <div className={`${styles.kpiValue} ${styles.kpiValueSuccess}`}>
                    {somaMelhorMix > 0 ? formatarMoeda(somaMelhorMix) : 'Aguardando'}
                  </div>
                  <div className={styles.kpiSub}>
                    Menor preço combinando fornecedores ({itensComCotacaoNoMix}/{totalItensReq} peças cotadas)
                    {freteMelhorMix > 0 ? ` • +${formatarMoeda(freteMelhorMix)} frete(s)` : ''}
                  </div>
                </div>

                <div className={`${styles.kpiCard} ${styles.kpiCardHighlight}`}>
                  <div className={styles.kpiHeader}>
                    <span>Melhor Fornecedor Único</span>
                    <Award size={16} color="var(--cor-destaque)" />
                  </div>
                  <div className={`${styles.kpiValue} ${styles.kpiValueHighlight}`}>
                    {melhorFornecedorUnico ? formatarMoeda(melhorFornecedorUnico.valorTotal) : '—'}
                  </div>
                  <div className={styles.kpiSub}>
                    {melhorFornecedorUnico ? (
                      <>
                        <strong>{melhorFornecedorUnico.nome}</strong> ({melhorFornecedorUnico.itensCotados}/{totalItensReq} peças)
                        {melhorFornecedorUnico.valorTotal - somaMelhorMix > 0.01 && somaMelhorMix > 0 && (
                          <span> • +{formatarMoeda(melhorFornecedorUnico.valorTotal - somaMelhorMix)} vs. Mix</span>
                        )}
                      </>
                    ) : (
                      'Nenhum fornecedor cotou ainda'
                    )}
                  </div>
                </div>

                <div className={`${styles.kpiCard} ${styles.kpiCardInfo}`}>
                  <div className={styles.kpiHeader}>
                    <span>Fornecedor Mais Rápido</span>
                    <Truck size={16} color="#3b82f6" />
                  </div>
                  <div className={styles.kpiValue}>
                    {fornecedorMaisRapido ? `${fornecedorMaisRapido.prazoMedio} dia(s)` : 'Não informado'}
                  </div>
                  <div className={styles.kpiSub}>
                    {fornecedorMaisRapido
                      ? `${fornecedorMaisRapido.nome} (${formatarMoeda(fornecedorMaisRapido.valorTotal)})`
                      : 'Prazos não preenchidos nas propostas'}
                  </div>
                </div>

                <div className={`${styles.kpiCard} ${styles.kpiCardEconomy}`}>
                  <div className={styles.kpiHeader}>
                    <span>Economia Máxima Identificada</span>
                    <CheckCircle2 size={16} color="#10b981" />
                  </div>
                  <div className={`${styles.kpiValue} ${styles.kpiValueSuccess}`}>
                    {formatarMoeda(economiaCalculadaPrincipal)}
                  </div>
                  <div className={styles.kpiSub}>
                    {economiaMixVsMaisCaro > 0 && fornecedorMaisCaroMesmaCobertura
                      ? `Economia do Mix vs. ${fornecedorMaisCaroMesmaCobertura.nome}`
                      : itensComReferenciaHistorica > 0
                        ? `Ref. Histórica acumulada: ${formatarMoeda(somaReferenciaHistorica)}`
                        : 'Aguardando múltiplas propostas para comparar'}
                  </div>
                </div>
              </div>

              {/* Gráfico Comparativo Global por Fornecedor */}
              <div className={styles.sectionCard}>
                <div className={styles.sectionHeader}>
                  <h3 className={styles.sectionTitle}>
                    <BarChart2 size={18} color="var(--cor-destaque)" />
                    Comparativo Geral de Valor Total por Fornecedor
                  </h3>
                  <div className={styles.chartLegend}>
                    <span className={styles.legendItem}>
                      <span className={styles.legendDot} style={{ backgroundColor: '#10b981' }} />
                      Mais em Conta (Melhor Cobertura)
                    </span>
                    <span className={styles.legendItem}>
                      <span className={styles.legendDot} style={{ backgroundColor: '#f59e0b' }} />
                      Intermediário
                    </span>
                    <span className={styles.legendItem}>
                      <span className={styles.legendDot} style={{ backgroundColor: '#ef4444' }} />
                      Mais Caro
                    </span>
                  </div>
                </div>

                {listaFornecedores.length > 0 ? (
                  <div className={styles.chartBox}>
                    <ResponsiveContainer width="100%" height="100%" minWidth={100} minHeight={180} initialDimension={{ width: 400, height: 280 }} debounce={50}>
                      <BarChart
                        data={listaFornecedores}
                        margin={{ top: 16, right: 24, left: 16, bottom: 20 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
                        <XAxis
                          dataKey="nomeCurto"
                          tick={{ fill: 'var(--cor-texto-secundario)', fontSize: 12 }}
                          axisLine={{ stroke: 'var(--cor-borda-cartao)' }}
                        />
                        <YAxis
                          tick={{ fill: 'var(--cor-texto-secundario)', fontSize: 11 }}
                          axisLine={{ stroke: 'var(--cor-borda-cartao)' }}
                          tickFormatter={(v) => `R$ ${Number(v).toLocaleString('pt-BR')}`}
                        />
                        <Tooltip content={<CustomTooltipGeral />} cursor={{ fill: 'rgba(255, 255, 255, 0.04)' }} />
                        {somaMelhorMix > 0 && (
                          <ReferenceLine
                            y={somaMelhorMix}
                            stroke="#10b981"
                            strokeDasharray="4 4"
                            label={{
                              value: `Mix Ideal: ${formatarMoeda(somaMelhorMix)}`,
                              fill: '#10b981',
                              fontSize: 11,
                              position: 'insideTopRight'
                            }}
                          />
                        )}
                        <Bar dataKey="valorTotal" radius={[6, 6, 0, 0]} maxBarSize={64}>
                          {listaFornecedores.map((entry) => (
                            <Cell key={entry.fornId} fill={entry.corBarra} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className={styles.emptyState}>
                    <AlertTriangle size={28} />
                    <p>Nenhuma proposta com preço válido foi registrada nesta requisição ainda.</p>
                  </div>
                )}

                {/* Tabela Resumo de Fornecedores */}
                {listaFornecedores.length > 0 && (
                  <div className={styles.tableWrapper}>
                    <table className={styles.dataTable}>
                      <thead>
                        <tr>
                          <th>Posição / Fornecedor</th>
                          <th>Canal de Entrada</th>
                          <th>Cobertura de Itens</th>
                          <th>Prazo Médio</th>
                          <th>Produtos</th>
                          <th>Impostos (IPI/ST)</th>
                          <th>Frete</th>
                          <th>Desc. Global</th>
                          <th>Total Líquido</th>
                          <th>Diferença p/ Mix</th>
                        </tr>
                      </thead>
                      <tbody>
                        {listaFornecedores.map((f, idx) => {
                          const difMix = f.valorTotal - somaMelhorMix;
                          return (
                            <tr key={f.fornId} className={idx === 0 ? styles.rowBest : ''}>
                              <td>
                                <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                  <span>{idx + 1}º — {f.nome}</span>
                                  {idx === 0 && (
                                    <span className={styles.badgeBestPrice}>Melhor Opção Global</span>
                                  )}
                                </div>
                                {f.cnpj && (
                                  <div style={{ fontSize: '0.72rem', color: 'var(--cor-texto-secundario)' }}>
                                    CNPJ: {f.cnpj}
                                  </div>
                                )}
                              </td>
                              <td>
                                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                  {f.origens.map((orig) => (
                                    <React.Fragment key={orig}>{renderBadgeOrigem(orig)}</React.Fragment>
                                  ))}
                                </div>
                              </td>
                              <td>
                                <strong>{f.itensCotados}/{f.totalItensReq}</strong> peças ({f.coberturaPct}%)
                              </td>
                              <td>
                                {f.prazoMedio > 0 ? `${f.prazoMedio} dia(s)` : '—'}
                              </td>
                              <td>{formatarMoeda(f.totalProdutos)}</td>
                              <td
                                title={
                                  f.totalImpostos > 0
                                    ? `IPI: ${formatarMoeda(f.totalIpi)} | ST: ${formatarMoeda(f.totalSt)}`
                                    : 'Sem impostos destacados'
                                }
                              >
                                {f.totalImpostos > 0 ? (
                                  <span style={{ color: 'var(--cor-destaque)', fontWeight: 700 }}>
                                    {formatarMoeda(f.totalImpostos)}
                                  </span>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td>
                                {f.frete > 0 ? (
                                  <span>
                                    {formatarMoeda(f.frete)}
                                    {f.tipoFrete ? ` (${f.tipoFrete})` : ''}
                                  </span>
                                ) : (
                                  f.tipoFrete || '—'
                                )}
                              </td>
                                <td>
                                {f.descontoGlobalConfig?.valor > 0 ? (
                                  <span style={{ color: 'var(--cor-sucesso)', fontWeight: 700 }}>
                                    {f.descontoGlobalConfig.tipo === 'valor'
                                      ? `-${formatarMoeda(f.descontoGlobalConfig.valor)}`
                                      : `-${f.descontoGlobalConfig.valor}%`}
                                  </span>
                                ) : f.totalDescontos > 0 ? (
                                  <span style={{ color: 'var(--cor-sucesso)', fontWeight: 700 }}>
                                    -{formatarMoeda(f.totalDescontos)}
                                  </span>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td style={{ fontWeight: 800, fontSize: '0.9rem' }}>
                                {formatarMoeda(f.valorTotal)}
                              </td>
                              <td>
                                {f.itensCotados === totalItensReq && somaMelhorMix > 0 ? (
                                  difMix <= 0.05 ? (
                                    <span style={{ color: 'var(--cor-sucesso)', fontWeight: 700 }}>
                                      Igual ao Mix
                                    </span>
                                  ) : (
                                    <span style={{ color: 'var(--cor-texto-secundario)' }}>
                                      +{formatarMoeda(difMix)}
                                    </span>
                                  )
                                ) : (
                                  <span style={{ fontSize: '0.75rem', color: 'var(--cor-texto-secundario)' }}>
                                    Cotação parcial ({f.itensCotados}/{totalItensReq})
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {/* ABA 3: PROPOSTAS ORIGINAIS (PDF / TEXTO) */}
          {abaAtiva === 'propostas-originais' && (
            <>
              <div className={styles.pecasFilterBar}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '0.88rem' }}>
                  <FileText size={16} color="var(--cor-destaque)" />
                  Textos Integrais Capturados dos PDFs / Propostas dos Fornecedores
                </div>

                <div className={styles.searchBox}>
                  <Search size={15} color="var(--cor-texto-secundario)" />
                  <input
                    type="text"
                    value={buscaTextoPdf}
                    onChange={(e) => setBuscaTextoPdf(e.target.value)}
                    placeholder="Buscar termo no texto dos PDFs (ex: frete, validade, PIX)..."
                  />
                  {buscaTextoPdf && (
                    <button
                      type="button"
                      onClick={() => setBuscaTextoPdf('')}
                      style={{ background: 'none', border: 'none', color: 'var(--cor-texto-secundario)', cursor: 'pointer' }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>

              {propostasTextos.length > 0 ? (
                <div className={styles.propostasGrid}>
                  {propostasTextos
                    .filter((p) => {
                      if (!buscaTextoPdf.trim()) return true;
                      const t = buscaTextoPdf.toLowerCase();
                      return p.nome.toLowerCase().includes(t) || p.texto.toLowerCase().includes(t);
                    })
                    .map((prop) => (
                      <div key={prop.fornId} className={styles.propostaCard}>
                        <div className={styles.propostaHeader}>
                          <div className={styles.propostaTitle}>
                            <FileText size={16} color="var(--cor-destaque)" />
                            <div>
                              <div>{prop.nome}</div>
                              {prop.cnpj && (
                                <div style={{ fontSize: '0.72rem', fontWeight: 400, color: 'var(--cor-texto-secundario)' }}>
                                  CNPJ: {prop.cnpj}
                                </div>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            className={styles.btnCopy}
                            onClick={() => copiarTextoProposta(prop.fornId, prop.texto)}
                          >
                            {copiadoFornId === prop.fornId ? (
                              <>
                                <Check size={13} color="var(--cor-sucesso)" /> Copiado
                              </>
                            ) : (
                              <>
                                <Copy size={13} /> Copiar Texto
                              </>
                            )}
                          </button>
                        </div>

                        <pre className={styles.propostaPre}>{prop.texto}</pre>
                      </div>
                    ))}
                </div>
              ) : (
                <div className={styles.emptyState}>
                  <FileText size={30} />
                  <p style={{ margin: 0, fontWeight: 700, color: 'var(--cor-texto-principal)' }}>
                    Nenhum texto original de PDF ou proposta foi armazenado nesta requisição
                  </p>
                  <span style={{ fontSize: '0.8rem', maxWidth: '520px' }}>
                    Quando um orçamento é importado via Assistente de IA (PDF ou Texto), a transcrição integral do documento fica salva aqui para auditoria rápida.
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default AnaliseProdutoCompras;
