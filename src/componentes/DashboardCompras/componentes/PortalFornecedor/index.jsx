import React, { useState, useEffect } from 'react';
import { PackageSearch, AlertCircle, CheckCircle2, Send, ShieldCheck, Check } from 'lucide-react';
import { 
  obterTipoUnidade, 
  obterRotuloUnidade, 
  formatarQuantidadeComUnidade, 
  TIPO_UNIDADE 
} from '../../../../utils/classificadorUnidades';
import { 
  obterOpcoesEmbalagem,
  isTipoUnitarioSimples,
  calcularQtdEmbalagens, 
  obterCapacidadeEfetiva, 
  CAPACIDADES_FIXAS 
} from '../../../../utils/cotacoesHelper';
import logoYamaguchi from '../../../../assets/kazunorio.png';
import styles from './PortalFornecedor.module.css';

const ROTULOS_EMBALAGEM_PORTAL = {
  UN: 'UN (Unidade)',
  UND: 'UND (Unidade)',
  PC: 'PC (Peça)',
  'PÇ': 'PÇ (Peça)',
  CX: 'CX (Caixa)',
  CXB: 'CXB (Caixa Box)',
  CXC: 'CXC (Caixa Fechada)',
  CXD: 'CXD (Caixa Display)',
  PEC: 'PEC (Pacote)',
  PCT: 'PCT (Pacote)',
  SC: 'SC (Saco)',
  SCA: 'SCA (Saco)',
  FD: 'FD (Fardo)',
  BD: 'BD (Balde)',
  BL: 'BL (Balde)',
  GL: 'GL (Galão)',
  TB: 'TB (Tambor)',
  L: 'L (Litro)',
  LT: 'LT (Litro)',
  M: 'M (Metro)',
  MT: 'MT (Metro)',
  KG: 'KG (Quilo)',
  RL: 'RL (Rolo)',
  BR: 'BR (Barra)',
  BB: 'BB (Bombona)',
  KT: 'KT (Kit)',
  JG: 'JG (Jogo)',
  PAR: 'PAR (Par)',
  Cento: 'Cento (100 un)',
  Milheiro: 'Milheiro (1000 un)',
  Dúzia: 'Dúzia (12 un)',
  Par: 'Par (2 un)'
};

const formatarOpcaoEmbalagem = (sigla) => ROTULOS_EMBALAGEM_PORTAL[sigla] || sigla;

const obterCapacidadeFixaPorTipo = (tipo) => {
  if (!tipo) return 0;
  if (CAPACIDADES_FIXAS[tipo]) return CAPACIDADES_FIXAS[tipo];
  const keyMatch = Object.keys(CAPACIDADES_FIXAS).find(
    (k) => k.toLowerCase() === String(tipo).trim().toLowerCase()
  );
  return keyMatch ? CAPACIDADES_FIXAS[keyMatch] : 0;
};

const exigeQtdInterna = (tipo) => {
  if (!tipo) return false;
  if (isTipoUnitarioSimples(tipo)) return false;
  if (obterCapacidadeFixaPorTipo(tipo) > 0) return false;
  return true;
};

const calcularQtdComprar = (qtdSolicitada, tipo, qtdInterna) => {
  return calcularQtdEmbalagens(qtdSolicitada, tipo, qtdInterna);
};

const obterRotuloPreco = (tipo, qtdInterna, unidade, valorUnitario) => {
  const rotuloUn = obterRotuloUnidade(unidade);
  const ehUnitario = isTipoUnitarioSimples(tipo);
  const capacidade = ehUnitario ? 1 : obterCapacidadeEfetiva(tipo, qtdInterna);

  let rotuloBase = `por ${tipo}`;
  if (!ehUnitario) {
    rotuloBase = `por ${tipo} (${capacidade} ${rotuloUn})`;
  }

  const preco = Number(valorUnitario) || 0;
  if (preco > 0 && capacidade > 1 && !ehUnitario) {
    const unitarioEquivalente = preco / capacidade;
    const formatado = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(unitarioEquivalente);
    return `${rotuloBase} • ${formatado}/${rotuloUn}`;
  }

  return rotuloBase;
};

const PortalFornecedor = ({ token }) => {
  const [dados, setDados] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [cotacoes, setCotacoes] = useState({});
  const [tipoDescontoGeral, setTipoDescontoGeral] = useState('percentual');
  const [descontoGeral, setDescontoGeral] = useState('');
  const [valorFrete, setValorFrete] = useState('');
  const [tipoFrete, setTipoFrete] = useState('');
  const [condicaoPagamento, setCondicaoPagamento] = useState('');
  const [sucesso, setSucesso] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [errosValidacao, setErrosValidacao] = useState({});
  const [mensagemAlerta, setMensagemAlerta] = useState('');

  useEffect(() => {
    const fetchDados = async () => {
      try {
        const response = await fetch(`/api/cotacao-externa/${token}`);
        if (!response.ok) {
          const errData = await response.json();
          throw new Error(errData.message || 'Erro ao carregar dados');
        }
        const data = await response.json();
        setDados(data);

        const stateInicial = {};
        data.itens.forEach(item => {
          const tipoUn = obterTipoUnidade(item.unidade);
          let defaultTipo = 'Unidade';
          if (tipoUn === TIPO_UNIDADE.LIQUIDO) defaultTipo = 'Litro';
          else if (tipoUn === TIPO_UNIDADE.METRO) defaultTipo = 'Metro';
          else if (tipoUn === TIPO_UNIDADE.PESO) defaultTipo = 'Quilo';

          stateInicial[item.codigo] = { 
            valorUnitario: '', 
            previsaoDias: '', 
            marca: '', 
            codigoFornecedor: '',
            descricaoFornecedor: '',
            valorIpi: '',
            valorSt: '',
            tipoUnidade: defaultTipo, 
            quantidadePacote: '', 
            temQtdMenor: false,
            quantidadeCotada: '', 
            tipoDesconto: 'percentual',
            desconto: '',
            valorDesconto: '',
            naoPossui: false
          };
        });
        setCotacoes(stateInicial);

      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchDados();
  }, [token]);

  const handleChange = (codigo, campo, valor) => {
    let valorTratado = valor;
    if (
      campo === 'valorUnitario' ||
      campo === 'desconto' ||
      campo === 'valorDesconto' ||
      campo === 'quantidadeCotada' ||
      campo === 'valorIpi' ||
      campo === 'valorSt'
    ) {
      if (typeof valor === 'string') {
        valorTratado = valor.replace(',', '.');
        valorTratado = valorTratado.replace(/[^0-9.]/g, '');
      }
    }

    // Limpa erro específico do campo editado
    setErrosValidacao(prev => {
      if (!prev[codigo]) return prev;
      const copia = { ...prev };
      if (campo === 'naoPossui' && valor === true) {
        delete copia[codigo];
      } else if (copia[codigo] && copia[codigo][campo]) {
        const subCopia = { ...copia[codigo] };
        delete subCopia[campo];
        if (Object.keys(subCopia).length === 0) {
          delete copia[codigo];
        } else {
          copia[codigo] = subCopia;
        }
      }
      return copia;
    });

    setCotacoes(prev => {
      const itemAtual = prev[codigo] || {};
      const atualizacao = { ...itemAtual, [campo]: valorTratado };

      if (campo === 'temQtdMenor') {
        if (!valorTratado) {
          atualizacao.quantidadeCotada = '';
        }
      }

      if (campo === 'tipoDesconto') {
        atualizacao.tipoDesconto = valorTratado === 'valor' ? 'valor' : 'percentual';
        if (atualizacao.tipoDesconto === 'valor') {
          if (!atualizacao.valorDesconto && itemAtual.desconto) {
            atualizacao.valorDesconto = itemAtual.desconto;
          }
          atualizacao.desconto = '';
        } else {
          if (!atualizacao.desconto && itemAtual.valorDesconto) {
            atualizacao.desconto = itemAtual.valorDesconto;
          }
          atualizacao.valorDesconto = '';
        }
      } else if (campo === 'desconto') {
        atualizacao.valorDesconto = '';
      } else if (campo === 'valorDesconto') {
        atualizacao.desconto = '';
      }

      if (campo === 'tipoUnidade') {
        const capFixa = obterCapacidadeFixaPorTipo(valor);
        if (capFixa > 0) {
          atualizacao.quantidadePacote = String(capFixa);
        } else if (!exigeQtdInterna(valor)) {
          atualizacao.quantidadePacote = '';
        }
      }

      return {
        ...prev,
        [codigo]: atualizacao
      };
    });
  };

  const sanitizarDecimalSimples = (valor) => {
    const norm = String(valor || '').replace(',', '.').replace(/[^0-9.]/g, '');
    return norm;
  };

  const handleDescontoGeralChange = (valor) => {
    setDescontoGeral(sanitizarDecimalSimples(valor));
  };

  const handleFreteChange = (valor) => {
    setValorFrete(sanitizarDecimalSimples(valor));
  };

  const handleEnviar = async () => {
    let erros = [];
    const novosErrosValidacao = {};
    let primeiroCodigoComErro = null;

    dados.itens.forEach((item, index) => {
      const cot = cotacoes[item.codigo] || {};
      
      if (!cot.naoPossui) {
        const itemErros = {};

        if (!cot.valorUnitario || Number(cot.valorUnitario) <= 0) {
          itemErros.valorUnitario = true;
          erros.push(`Item #${index + 1} (${item.codigo}): informe o Preço Ofertado.`);
        }
        if (!cot.marca || cot.marca.trim() === '') {
          itemErros.marca = true;
          erros.push(`Item #${index + 1} (${item.codigo}): informe a Marca/Fabricante.`);
        }
        if (!cot.previsaoDias || cot.previsaoDias.toString().trim() === '') {
          itemErros.previsaoDias = true;
          erros.push(`Item #${index + 1} (${item.codigo}): informe o Prazo de Entrega.`);
        }
        if (exigeQtdInterna(cot.tipoUnidade) && (!cot.quantidadePacote || Number(cot.quantidadePacote) <= 0)) {
          itemErros.quantidadePacote = true;
          erros.push(`Item #${index + 1} (${item.codigo}): informe a quantidade por ${cot.tipoUnidade}.`);
        }
        if (cot.temQtdMenor && (!cot.quantidadeCotada || Number(cot.quantidadeCotada) <= 0)) {
          itemErros.quantidadeCotada = true;
          erros.push(`Item #${index + 1} (${item.codigo}): você marcou "Tenho menos", informe a quantidade que possui.`);
        }

        if (Object.keys(itemErros).length > 0) {
          novosErrosValidacao[item.codigo] = itemErros;
          if (!primeiroCodigoComErro) {
            primeiroCodigoComErro = item.codigo;
          }
        }
      }
    });

    if (erros.length > 0) {
      setErrosValidacao(novosErrosValidacao);
      setMensagemAlerta(`Atenção: existem ${erros.length} campo(s) obrigatório(s) pendente(s). Preencha os campos em destaque ou marque "Não tenho" para itens indisponíveis.`);
      
      // Auto-scroll suave até o primeiro item com pendência
      if (primeiroCodigoComErro) {
        setTimeout(() => {
          const el = document.getElementById(`card-${primeiroCodigoComErro}`) || document.getElementById(`row-${primeiroCodigoComErro}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }, 120);
      }
      return;
    }

    setErrosValidacao({});
    setMensagemAlerta('');

    const cotacoesPreenchidas = {};
    Object.keys(cotacoes).forEach(codigo => {
      if (!cotacoes[codigo].naoPossui && Number(cotacoes[codigo].valorUnitario) > 0) {
        const cot = cotacoes[codigo];
        const itemObj = dados?.itens?.find(i => i.codigo === codigo);
        const tipo = cot.tipoUnidade || 'Unidade';
        const ehUnit = isTipoUnitarioSimples(tipo);
        const cap = ehUnit ? 1 : obterCapacidadeEfetiva(tipo, cot.quantidadePacote);
        const qtdPedida = Number(itemObj?.quantidade) || 1;
        const qtdNecessaria = itemObj ? calcularQtdComprar(qtdPedida, tipo, cap) : 1;
        const qtdInformada = Number(cot.quantidadeCotada) || 0;
        const qtdAtendidaInformada = qtdInformada > 0 ? (ehUnit ? qtdInformada : qtdInformada * cap) : 0;
        const possuiMenor = Boolean(cot.temQtdMenor) && qtdInformada > 0 && qtdAtendidaInformada < qtdPedida;

        cotacoesPreenchidas[codigo] = {
          ...cot,
          codigoFornecedor: String(cot.codigoFornecedor || '').trim(),
          descricaoFornecedor: String(cot.descricaoFornecedor || '').trim(),
          tipoDesconto: cot.tipoDesconto === 'valor' ? 'valor' : 'percentual',
          desconto: cot.tipoDesconto === 'valor' ? 0 : (Number(cot.desconto) || 0),
          valorDesconto: cot.tipoDesconto === 'valor' ? (Number(cot.valorDesconto) || 0) : 0,
          valorIpi: Math.max(0, Number(cot.valorIpi) || 0),
          valorSt: Math.max(0, Number(cot.valorSt) || 0),
          temQtdMenor: possuiMenor,
          quantidadeCotada: possuiMenor ? qtdInformada : '',
          quantidadeEmbalagens: possuiMenor ? qtdInformada : qtdNecessaria
        };
      }
    });

    setEnviando(true);
    try {
      const valDescGeralNum = tipoDescontoGeral === 'valor'
        ? Math.max(0, Number(descontoGeral) || 0)
        : Math.max(0, Math.min(100, Number(descontoGeral) || 0));
      const response = await fetch(`/api/cotacao-externa/${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cotacoes: cotacoesPreenchidas,
          tipoDescontoGeral,
          descontoGeral: tipoDescontoGeral === 'percentual' ? valDescGeralNum : 0,
          valorDescontoGeral: tipoDescontoGeral === 'valor' ? valDescGeralNum : 0,
          valorFrete: Number(valorFrete) || 0,
          tipoFrete: tipoFrete || '',
          condicaoPagamento: condicaoPagamento.trim()
        })
      });

      if (!response.ok) throw new Error('Erro ao enviar cotação');

      setSucesso(true);
    } catch (err) {
      alert('Ocorreu um erro ao enviar sua cotação. Tente novamente.');
      console.error(err);
    } finally {
      setEnviando(false);
    }
  };

  const calcularTotais = () => {
    let totalProdutosBaseBruto = 0;
    let totalDescontosItens = 0;
    let totalProdutosAposDescItem = 0;
    let totalIpi = 0;
    let totalSt = 0;

    (dados?.itens || []).forEach(item => {
      const cot = cotacoes[item.codigo];
      if (!cot || cot.naoPossui) return;
      const preco = Number(cot.valorUnitario) || 0;
      const tipo = cot.tipoUnidade || 'Unidade';
      const qtdInterna = Number(cot.quantidadePacote) || 1;

      const qtdNecessaria = calcularQtdComprar(item.quantidade, tipo, qtdInterna);
      const qtdEfetiva = (cot.temQtdMenor && Number(cot.quantidadeCotada) > 0)
        ? Number(cot.quantidadeCotada)
        : qtdNecessaria;

      const baseLinha = preco * qtdEfetiva;
      const isDescValor = cot.tipoDesconto === 'valor';
      const descPctItem = isDescValor ? 0 : Math.max(0, Math.min(100, Number(cot.desconto) || 0));
      const descValItem = isDescValor ? Math.max(0, Number(cot.valorDesconto) || 0) : 0;
      const subtotalItem = Math.max(0, baseLinha * (1 - descPctItem / 100) - descValItem);
      totalProdutosBaseBruto += Math.max(0, baseLinha);
      totalDescontosItens += Math.max(0, baseLinha - subtotalItem);
      totalProdutosAposDescItem += subtotalItem;
      totalIpi += Math.max(0, Number(cot.valorIpi) || 0);
      totalSt += Math.max(0, Number(cot.valorSt) || 0);
    });

    const isDescGeralValor = tipoDescontoGeral === 'valor';
    const descGeralInput = Math.max(0, Number(descontoGeral) || 0);
    const descGeralPct = isDescGeralValor ? 0 : Math.min(100, descGeralInput);
    const valorDescontoGeral = isDescGeralValor
      ? Math.min(descGeralInput, totalProdutosAposDescItem)
      : Math.max(0, totalProdutosAposDescItem * (descGeralPct / 100));
    const totalProdutosLiquido = Math.max(0, totalProdutosAposDescItem - valorDescontoGeral);
    const totalDescontos = totalDescontosItens + valorDescontoGeral;
    const totalImpostos = totalIpi + totalSt;
    const freteNum = Math.max(0, Number(valorFrete) || 0);
    const totalComDesconto = totalProdutosLiquido + totalImpostos + freteNum;

    return {
      totalBruto: totalProdutosBaseBruto,
      totalDescontosItens,
      totalProdutosAposDescItem,
      totalProdutosLiquido,
      valorDescontoGeral,
      totalDescontos,
      tipoDescontoGeral,
      descontoGeralPorcentagem: descGeralPct,
      totalIpi,
      totalSt,
      totalImpostos,
      valorFrete: freteNum,
      totalComDesconto
    };
  };

  const totais = calcularTotais();

  if (loading) {
    return (
      <div className={styles.loadingState}>
        <div className={styles.loader}></div>
        <p>Acessando portal seguro de cotação...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className={styles.errorState}>
        <AlertCircle size={64} className={styles.stateIcon} />
        <h2>Acesso Negado ou Expirado</h2>
        <p>{error}</p>
        <p style={{ color: 'var(--cor-texto-secundario)', marginTop: '1rem', fontSize: '0.9rem' }}>
          O link de cotação só pode ser utilizado uma única vez e possui validade.
          <br />Caso precise enviar novamente, solicite um novo link ao comprador.
        </p>
      </div>
    );
  }

  if (sucesso) {
    return (
      <div className={styles.successState}>
        <CheckCircle2 size={80} className={styles.stateIcon} />
        <h2>Cotação Enviada com Sucesso!</h2>
        <p>Os seus preços foram registrados diretamente no sistema de Compras da empresa.</p>
        <p style={{ color: 'var(--cor-texto-secundario)', marginTop: '1rem' }}>Você já pode fechar esta página.</p>
      </div>
    );
  }

  // Contadores de status e progresso para feedback visual em tempo real
  const totalItensCount = dados?.itens?.length || 0;
  const cotadosCount = (dados?.itens || []).filter(i => (Number(cotacoes[i.codigo]?.valorUnitario) > 0) && !cotacoes[i.codigo]?.naoPossui).length;
  const naoPossuoCount = (dados?.itens || []).filter(i => cotacoes[i.codigo]?.naoPossui).length;
  const atendidosCount = cotadosCount + naoPossuoCount;
  const pendentesCount = Math.max(0, totalItensCount - atendidosCount);
  const progressoPercent = totalItensCount > 0 ? Math.round((atendidosCount / totalItensCount) * 100) : 0;

  return (
    <div className={styles.portalContainer}>
      <header className={styles.header}>
        <div className={styles.headerContainer}>
          <div className={styles.logoArea}>
            <img src={logoYamaguchi} alt="Kazunori Yamaguchi" className={styles.logoImg} />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h1>Portal de Cotações</h1>
                <span className={styles.badgeSeguro}>
                  <ShieldCheck size={13} /> Link Seguro
                </span>
              </div>
              <span className={styles.subLogoText}>Kazunori Yamaguchi • Almoxarifado Central</span>
            </div>
          </div>

          <div className={styles.fornecedorInfo}>
            <p>Proposta comercial solicitada para:</p>
            <strong>{dados.fornecedorNome}</strong>
          </div>
        </div>
      </header>

      <main className={styles.main}>
        <div className={styles.card}>
          <div className={styles.cardHeader}>
            <div className={styles.cardHeaderTop}>
              <div>
                <h2>Solicitação de Cotação - ID #{dados.requisicaoId.slice(-6)}</h2>
                <p>Por favor, informe marca, embalagem, preço unitário e previsão de entrega para os itens disponíveis em seu estoque.</p>
              </div>

              {/* Badges de Progresso no Topo */}
              <div className={styles.desktopStatusBadges}>
                <span className={styles.badgeTotalItens}>
                  {totalItensCount} {totalItensCount === 1 ? 'item' : 'itens'}
                </span>
                <span className={styles.badgeCotados}>
                  {cotadosCount} cotado(s)
                </span>
                {naoPossuoCount > 0 && (
                  <span className={styles.badgeNaoPossuo}>
                    {naoPossuoCount} indisponível(is)
                  </span>
                )}
                {pendentesCount > 0 ? (
                  <span className={styles.badgePendentes}>
                    {pendentesCount} pendente(s)
                  </span>
                ) : (
                  <span className={styles.badgeCompleto}>
                    <Check size={14} /> Completo
                  </span>
                )}
              </div>
            </div>

            {/* Barra de Progresso Visual */}
            <div className={styles.progressContainer}>
              <div className={styles.progressBarBg}>
                <div 
                  className={styles.progressBarFill} 
                  style={{ width: `${progressoPercent}%` }} 
                />
              </div>
              <div className={styles.progressLabel}>
                <span>Progresso da cotação: {atendidosCount} de {totalItensCount} itens definidos ({progressoPercent}%)</span>
                <span>{pendentesCount > 0 ? `${pendentesCount} pendente(s)` : 'Todos os itens atendidos!'}</span>
              </div>
            </div>
          </div>

          {/* Alerta de Validação com Erros */}
          {mensagemAlerta && (
            <div className={styles.alertaErros}>
              <div className={styles.alertaErrosConteudo}>
                <AlertCircle size={18} />
                <span>{mensagemAlerta}</span>
              </div>
              <button 
                type="button" 
                onClick={() => setMensagemAlerta('')} 
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#B91C1C', fontWeight: 'bold' }}
                title="Fechar alerta"
              >
                ✕
              </button>
            </div>
          )}

          {/* =========================================================
              VISUALIZAÇÃO DESKTOP: TABELA MODERNA E ELEGANTE (100% VISÍVEL)
              ========================================================= */}
          <div className={styles.desktopTableContainer}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th style={{ width: '80px', minWidth: '75px' }}>Item / Cód.</th>
                  <th style={{ minWidth: '330px' }}>Produto Solicitado &amp; Dados do Fornecedor</th>
                  <th style={{ textAlign: 'center', width: '70px', minWidth: '65px', color: '#ef4444' }}>Não Tenho</th>
                  <th style={{ width: '115px', minWidth: '105px' }}>Qtd. Pedida</th>
                  <th style={{ width: '130px', minWidth: '120px' }}>Marca</th>
                  <th style={{ width: '185px', minWidth: '175px' }}>Embalagem / Venda</th>
                  <th style={{ width: '128px', minWidth: '115px' }}>Preço Ofertado</th>
                  <th style={{ width: '126px', minWidth: '118px' }}>Desc. Item</th>
                  <th style={{ width: '145px', minWidth: '138px' }}>IPI / ST (R$)</th>
                  <th style={{ width: '125px', minWidth: '110px' }}>Prazo</th>
                  <th style={{ textAlign: 'right', width: '122px', minWidth: '110px' }}>Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {dados.itens.map((item, idx) => {
                  const cot = cotacoes[item.codigo] || {};
                  const preco = Number(cot.valorUnitario) || 0;
                  const isDescValor = cot.tipoDesconto === 'valor';
                  const descPctItem = isDescValor ? 0 : Math.max(0, Math.min(100, Number(cot.desconto) || 0));
                  const descValItem = isDescValor ? Math.max(0, Number(cot.valorDesconto) || 0) : 0;
                  const ipiVal = Math.max(0, Number(cot.valorIpi) || 0);
                  const stVal = Math.max(0, Number(cot.valorSt) || 0);
                  const impostoVal = ipiVal + stVal;
                  const tipo = cot.tipoUnidade || 'Unidade';
                  const ehUnit = isTipoUnitarioSimples(tipo);
                  const cap = ehUnit ? 1 : obterCapacidadeEfetiva(tipo, cot.quantidadePacote);
                  const qtdInterna = cap;
                  const naoPossui = cot.naoPossui || false;

                  const precisaQtd = exigeQtdInterna(tipo);
                  const qtdNecessaria = calcularQtdComprar(item.quantidade, tipo, qtdInterna);
                  const temMenor = cot.temQtdMenor && Number(cot.quantidadeCotada) > 0;
                  const qtdEfetiva = temMenor ? Number(cot.quantidadeCotada) : qtdNecessaria;
                  const qtdAtendida = ehUnit ? qtdEfetiva : qtdEfetiva * cap;
                  const ehParcial = temMenor && qtdAtendida < Number(item.quantidade || 1);
                  const subtotalProdutos = Math.max(0, (preco * qtdEfetiva) * (1 - descPctItem / 100) - descValItem);
                  const subtotal = subtotalProdutos + impostoVal;

                  const isItemCompleto = !naoPossui && preco > 0 && cot.marca?.trim() && cot.previsaoDias;
                  const errosItem = errosValidacao[item.codigo] || {};

                  const opcoesDisponiveis = obterOpcoesEmbalagem(tipo);
                  const rotuloUn = obterRotuloUnidade(item.unidade);

                  return (
                    <tr 
                      id={`row-${item.codigo}`}
                      key={item.codigo} 
                      className={`${naoPossui ? styles.tableRowDesabilitada : ''} ${isItemCompleto ? styles.tableRowPreenchida : ''}`}
                    >
                      <td className={styles.tdCodigo}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 'bold' }}>#{idx + 1}</span>
                          <span className={styles.codigoBadge}>{item.codigo}</span>
                        </div>
                      </td>

                      <td className={styles.tdDescricao}>
                        <div>{item.descricao}</div>
                        {!naoPossui && (
                          <div className={styles.portalFornSubGrid}>
                            <div>
                              <span className={styles.portalFieldMiniLabel}>Cód. Forn.</span>
                              <input
                                type="text"
                                className={styles.inputTexto}
                                style={{ fontSize: '0.76rem', padding: '0.32rem 0.5rem' }}
                                placeholder="Ex: 4119-120-0602"
                                value={cot.codigoFornecedor || ''}
                                onChange={(e) => handleChange(item.codigo, 'codigoFornecedor', e.target.value)}
                              />
                            </div>
                            <div>
                              <span className={styles.portalFieldMiniLabel}>Descrição na Proposta / Substituto</span>
                              <input
                                type="text"
                                className={styles.inputTexto}
                                style={{ fontSize: '0.76rem', padding: '0.32rem 0.5rem' }}
                                placeholder="Descrição ofertada (se diferente)..."
                                value={cot.descricaoFornecedor || ''}
                                onChange={(e) => handleChange(item.codigo, 'descricaoFornecedor', e.target.value)}
                              />
                            </div>
                          </div>
                        )}
                      </td>

                      <td style={{ textAlign: 'center' }}>
                        <label 
                          className={`${styles.btnNaoPossuoToggle} ${naoPossui ? styles.btnNaoPossuoMarcado : ''}`}
                          title="Marque caso não possua este item em estoque"
                        >
                          <input 
                            type="checkbox"
                            checked={naoPossui}
                            onChange={(e) => handleChange(item.codigo, 'naoPossui', e.target.checked)}
                            style={{ width: '18px', height: '18px', accentColor: '#ef4444', margin: 0, cursor: 'pointer' }}
                          />
                        </label>
                      </td>

                      <td className={styles.tdQtd}>
                        <div className={styles.qtdContainer}>
                          <span className={styles.qtdDestaqueBadge}>
                            {formatarQuantidadeComUnidade(item.quantidade, item.unidade)}
                          </span>

                          {!naoPossui && (
                            <label 
                              className={`${styles.labelCheckQtdMenor} ${cot.temQtdMenor ? styles.labelCheckQtdMenorMarcado : ''}`}
                              title="Marque caso tenha uma quantidade menor em estoque"
                            >
                              <input
                                type="checkbox"
                                checked={cot.temQtdMenor || false}
                                onChange={(e) => {
                                  const marcado = e.target.checked;
                                  handleChange(item.codigo, 'temQtdMenor', marcado);
                                  if (!marcado) {
                                    handleChange(item.codigo, 'quantidadeCotada', '');
                                  }
                                }}
                              />
                              <span>Tenho menos</span>
                            </label>
                          )}

                          {cot.temQtdMenor && !naoPossui && (
                            <div className={styles.qtdMenorInputWrapper}>
                              <input
                                type="text"
                                inputMode="decimal"
                                className={`${styles.inputQtdAtendida} ${styles.inputQtdParcial} ${errosItem.quantidadeCotada ? styles.inputComErro : ''}`}
                                placeholder="Qtd"
                                value={cot.quantidadeCotada || ''}
                                onChange={(e) => handleChange(item.codigo, 'quantidadeCotada', e.target.value)}
                                title="Informe a quantidade que você pode fornecer"
                                autoFocus
                              />
                              <span className={styles.qtdUnidadeSufixo} title={tipo}>
                                {tipo}
                              </span>
                            </div>
                          )}

                          {ehParcial && (
                            <div className={styles.badgeParcialAviso}>
                              Atende {qtdEfetiva} de {qtdNecessaria} {tipo}
                            </div>
                          )}
                        </div>
                      </td>

                      <td>
                        <input
                          type="text"
                          className={`${styles.inputTexto} ${errosItem.marca ? styles.inputComErro : ''}`}
                          placeholder="Marca"
                          value={cot.marca || ''}
                          onChange={(e) => handleChange(item.codigo, 'marca', e.target.value)}
                          disabled={naoPossui}
                        />
                      </td>

                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', width: '100%', minWidth: 0 }}>
                          <select
                            className={styles.inputTexto}
                            style={{ flex: 1, minWidth: 0, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', padding: '0.42rem 0.35rem', fontSize: '0.8rem' }}
                            value={tipo}
                            onChange={(e) => handleChange(item.codigo, 'tipoUnidade', e.target.value)}
                            disabled={naoPossui}
                          >
                            {opcoesDisponiveis.map(op => (
                              <option key={op} value={op}>{formatarOpcaoEmbalagem(op)}</option>
                            ))}
                          </select>

                          {precisaQtd && (
                            <>
                              <span style={{ color: 'var(--cor-texto-secundario)', fontSize: '0.75rem', fontWeight: 'bold' }}>/</span>
                              <input
                                type="number"
                                className={`${styles.inputTexto} ${errosItem.quantidadePacote ? styles.inputComErro : ''}`}
                                style={{ width: '54px', textAlign: 'center', padding: '0.42rem 0.25rem', fontSize: '0.8rem', flexShrink: 0 }}
                                placeholder={rotuloUn}
                                title={`Capacidade / Qtd de ${rotuloUn} por ${tipo}`}
                                value={cot.quantidadePacote || ''}
                                onChange={(e) => handleChange(item.codigo, 'quantidadePacote', e.target.value)}
                                disabled={naoPossui}
                              />
                            </>
                          )}
                        </div>
                      </td>

                      <td>
                        <div className={styles.inputGroup}>
                          <span className={styles.currencySymbol}>R$</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            className={`${styles.input} ${errosItem.valorUnitario ? styles.inputComErro : ''}`}
                            placeholder="0,00"
                            value={cot.valorUnitario || ''}
                            onChange={(e) => handleChange(item.codigo, 'valorUnitario', e.target.value)}
                            disabled={naoPossui}
                          />
                        </div>
                        <span className={styles.precoDicaDesktop}>
                          {obterRotuloPreco(tipo, cot.quantidadePacote, item.unidade, cot.valorUnitario)}
                        </span>
                      </td>

                      <td>
                        <div className={styles.portalFreteWrap} style={{ maxWidth: '124px' }}>
                          <select
                            className={styles.inputTexto}
                            style={{ width: '50px', padding: '0.42rem 0.2rem', fontSize: '0.78rem', fontWeight: 700, flexShrink: 0 }}
                            value={cot.tipoDesconto || 'percentual'}
                            onChange={(e) => handleChange(item.codigo, 'tipoDesconto', e.target.value)}
                            disabled={naoPossui}
                            title="Tipo de desconto neste item (% ou R$)"
                          >
                            <option value="percentual">%</option>
                            <option value="valor">R$</option>
                          </select>
                          <input
                            type="text"
                            inputMode="decimal"
                            className={styles.input}
                            style={{ padding: '0.42rem 0.35rem' }}
                            placeholder="0,00"
                            value={cot.tipoDesconto === 'valor' ? (cot.valorDesconto || '') : (cot.desconto || '')}
                            onChange={(e) => handleChange(item.codigo, cot.tipoDesconto === 'valor' ? 'valorDesconto' : 'desconto', e.target.value)}
                            disabled={naoPossui}
                          />
                        </div>
                      </td>

                      <td>
                        <div className={styles.portalImpostosStack}>
                          <div className={styles.inputGroup}>
                            <span className={styles.currencySymbol} style={{ padding: '0.32rem 0.45rem', fontSize: '0.68rem', minWidth: '28px', textAlign: 'center' }}>IPI</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              className={styles.input}
                              style={{ padding: '0.32rem 0.45rem', fontSize: '0.78rem' }}
                              placeholder="0,00"
                              title="Valor de IPI deste item (R$)"
                              value={cot.valorIpi || ''}
                              onChange={(e) => handleChange(item.codigo, 'valorIpi', e.target.value)}
                              disabled={naoPossui}
                            />
                          </div>
                          <div className={styles.inputGroup}>
                            <span className={styles.currencySymbol} style={{ padding: '0.32rem 0.45rem', fontSize: '0.68rem', minWidth: '28px', textAlign: 'center' }}>ST</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              className={styles.input}
                              style={{ padding: '0.32rem 0.45rem', fontSize: '0.78rem' }}
                              placeholder="0,00"
                              title="Valor de ICMS-ST deste item (R$)"
                              value={cot.valorSt || ''}
                              onChange={(e) => handleChange(item.codigo, 'valorSt', e.target.value)}
                              disabled={naoPossui}
                            />
                          </div>
                        </div>
                      </td>

                      <td style={{ minWidth: '110px' }}>
                        <select
                          className={`${styles.inputDias} ${errosItem.previsaoDias ? styles.inputComErro : ''}`}
                          value={cot.previsaoDias || ''}
                          onChange={(e) => handleChange(item.codigo, 'previsaoDias', e.target.value)}
                          disabled={naoPossui}
                          style={{ padding: '0.42rem 0.35rem', fontSize: '0.8rem' }}
                        >
                          <option value="">Selecione...</option>
                          <option value="Retirada">Retirada</option>
                          <option value="Hoje">Hoje</option>
                          {Array.from({ length: 60 }, (_, i) => i + 1).map(num => (
                            <option key={num} value={num.toString()}>{num} {num === 1 ? 'dia útil' : 'dias úteis'}</option>
                          ))}
                        </select>
                      </td>

                      <td className={styles.subtotalDesktopBox}>
                        <div className={styles.subtotalValor}>
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(subtotal)}
                        </div>
                        {impostoVal > 0 && (
                          <div style={{ fontSize: '0.68rem', color: 'var(--cor-texto-secundario)', marginTop: '1px' }}>
                            Prod: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(subtotalProdutos)} + Imp: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(impostoVal)}
                          </div>
                        )}
                        {ehParcial ? (
                          <div className={styles.subtotalQtdParcialAviso}>
                            Fornecendo: <strong>{qtdEfetiva} {tipo}</strong> ({qtdAtendida} {rotuloUn})
                          </div>
                        ) : (
                          (precisaQtd || !isTipoUnitarioSimples(tipo)) && preco > 0 && (
                            <div className={styles.subtotalQtdComprar}>
                              Comprar: <strong>{qtdNecessaria} {tipo}(s)</strong>
                            </div>
                          )
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* =========================================================
              VISUALIZAÇÃO MOBILE: CARDS NATIVOS PARA SMARTPHONE
              ========================================================= */}
          <div className={styles.mobileCardsContainer}>
            {dados.itens.map((item, index) => {
              const cot = cotacoes[item.codigo] || {};
              const preco = Number(cot.valorUnitario) || 0;
              const desconto = Number(cot.desconto) || 0;
              const ipiVal = Math.max(0, Number(cot.valorIpi) || 0);
              const stVal = Math.max(0, Number(cot.valorSt) || 0);
              const impostoVal = ipiVal + stVal;
              const tipo = cot.tipoUnidade || 'Unidade';
              const ehUnit = isTipoUnitarioSimples(tipo);
              const cap = ehUnit ? 1 : obterCapacidadeEfetiva(tipo, cot.quantidadePacote);
              const qtdInterna = cap;
              const naoPossui = cot.naoPossui || false;

              const precisaQtd = exigeQtdInterna(tipo);
              const qtdNecessaria = calcularQtdComprar(item.quantidade, tipo, qtdInterna);
              const temMenor = cot.temQtdMenor && Number(cot.quantidadeCotada) > 0;
              const qtdEfetiva = temMenor ? Number(cot.quantidadeCotada) : qtdNecessaria;
              const qtdAtendida = ehUnit ? qtdEfetiva : qtdEfetiva * cap;
              const ehParcial = temMenor && qtdAtendida < Number(item.quantidade || 1);
              const subtotalProdutos = Math.max(0, (preco * qtdEfetiva) * (1 - desconto / 100));
              const subtotal = subtotalProdutos + impostoVal;

              const isItemCompleto = !naoPossui && preco > 0 && cot.marca?.trim() && cot.previsaoDias;
              const errosItem = errosValidacao[item.codigo] || {};

              const opcoesDisponiveis = obterOpcoesEmbalagem(tipo);
              const rotuloUn = obterRotuloUnidade(item.unidade);

              return (
                <div 
                  id={`card-${item.codigo}`}
                  key={`m-${item.codigo}`} 
                  className={`${styles.mobileCard} ${naoPossui ? styles.mobileCardDesabilitado : ''} ${isItemCompleto ? styles.mobileCardPreenchido : ''}`}
                >
                  <div className={styles.mobileCardHeader}>
                    <div className={styles.mobileCardMeta}>
                      <span className={styles.mobileItemIndex}>#{index + 1}</span>
                      <span className={styles.mobileCodigo}>{item.codigo}</span>
                      <span className={styles.mobileQtdBadge}>
                        Qtd: <strong>{formatarQuantidadeComUnidade(item.quantidade, item.unidade)}</strong>
                      </span>
                      {isItemCompleto && (
                        <span className={styles.mobileBadgeStatusPreenchido}>
                          <Check size={11} /> Cotado
                        </span>
                      )}
                    </div>

                    <label className={`${styles.mobileCheckboxNaoPossuo} ${naoPossui ? styles.mobileCheckboxMarcado : ''}`} title="Marcar caso não tenha este item">
                      <input 
                        type="checkbox"
                        checked={naoPossui}
                        onChange={(e) => handleChange(item.codigo, 'naoPossui', e.target.checked)}
                      />
                      <span>Não tenho</span>
                    </label>
                  </div>

                  <div className={styles.mobileDescricao}>
                    {item.descricao}
                  </div>

                  {!naoPossui ? (
                    <div className={styles.mobileFormBody}>
                      <div className={styles.mobileRowWrap}>
                        <div className={styles.mobileField} style={{ flex: '1 1 130px', minWidth: '120px' }}>
                          <label className={styles.mobileLabel}>Cód. Fornecedor</label>
                          <input
                            type="text"
                            className={styles.mobileInput}
                            placeholder="Ex: 4119-120-0602"
                            value={cot.codigoFornecedor || ''}
                            onChange={(e) => handleChange(item.codigo, 'codigoFornecedor', e.target.value)}
                          />
                        </div>
                        <div className={styles.mobileFieldWide}>
                          <label className={styles.mobileLabel}>Descrição Ofertada / Substituto</label>
                          <input
                            type="text"
                            className={styles.mobileInput}
                            placeholder="Se diferente do solicitado..."
                            value={cot.descricaoFornecedor || ''}
                            onChange={(e) => handleChange(item.codigo, 'descricaoFornecedor', e.target.value)}
                          />
                        </div>
                      </div>

                      <div className={styles.mobileRowWrap}>
                        <div className={styles.mobileFieldWide}>
                          <label className={styles.mobileLabel}>Marca / Fabricante</label>
                          <input
                            type="text"
                            className={`${styles.mobileInput} ${errosItem.marca ? styles.inputComErro : ''}`}
                            placeholder="Marca"
                            value={cot.marca || ''}
                            onChange={(e) => handleChange(item.codigo, 'marca', e.target.value)}
                          />
                        </div>

                        <div className={styles.mobileFieldWide}>
                          <label className={styles.mobileLabel}>Embalagem de Venda</label>
                          <div style={{ display: 'flex', gap: '6px', minWidth: 0 }}>
                            <select
                              className={styles.mobileSelect}
                              style={{ flex: 1, minWidth: 0, maxWidth: '100%' }}
                              value={tipo}
                              onChange={(e) => handleChange(item.codigo, 'tipoUnidade', e.target.value)}
                            >
                              {opcoesDisponiveis.map(op => (
                                <option key={op} value={op}>{formatarOpcaoEmbalagem(op)}</option>
                              ))}
                            </select>

                            {precisaQtd && (
                              <input
                                type="number"
                                className={`${styles.mobileInput} ${errosItem.quantidadePacote ? styles.inputComErro : ''}`}
                                style={{ width: '74px', textAlign: 'center', flexShrink: 0 }}
                                placeholder={rotuloUn}
                                title={`Capacidade em ${rotuloUn} por ${tipo}`}
                                value={cot.quantidadePacote || ''}
                                onChange={(e) => handleChange(item.codigo, 'quantidadePacote', e.target.value)}
                              />
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Opção para marcar quantidade menor */}
                      <div className={styles.mobileRow}>
                        <div className={styles.mobileField}>
                          <label className={styles.mobileLabelCheckQtdMenor}>
                            <input
                              type="checkbox"
                              checked={cot.temQtdMenor || false}
                              onChange={(e) => {
                                const marcado = e.target.checked;
                                handleChange(item.codigo, 'temQtdMenor', marcado);
                                if (!marcado) {
                                  handleChange(item.codigo, 'quantidadeCotada', '');
                                }
                              }}
                            />
                            <span>Tenho quantidade menor que o solicitado</span>
                          </label>

                          {cot.temQtdMenor && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
                              <input
                                type="text"
                                inputMode="decimal"
                                className={`${styles.mobileInput} ${styles.inputQtdParcial} ${errosItem.quantidadeCotada ? styles.inputComErro : ''}`}
                                placeholder="Ex: 8"
                                value={cot.quantidadeCotada || ''}
                                onChange={(e) => handleChange(item.codigo, 'quantidadeCotada', e.target.value)}
                                style={{ maxWidth: '90px', textAlign: 'center', fontWeight: 'bold' }}
                                autoFocus
                              />
                              <span style={{ fontSize: '0.82rem', fontWeight: '600', color: 'var(--cor-texto-secundario)' }}>
                                {tipo} (solicitado: {item.quantidade} {item.unidade})
                              </span>
                              {ehParcial && (
                                <span className={styles.mobileBadgeParcial}>
                                  Parcial ({qtdEfetiva} de {qtdNecessaria})
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className={styles.mobileRow}>
                        <div className={styles.mobileField}>
                          <label className={styles.mobileLabel}>Preço Ofertado</label>
                          <div className={styles.mobileInputGroup}>
                            <span className={styles.mobileCurrencySymbol}>R$</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              className={`${styles.mobileInputGroupField} ${errosItem.valorUnitario ? styles.inputComErro : ''}`}
                              placeholder="0,00"
                              value={cot.valorUnitario || ''}
                              onChange={(e) => handleChange(item.codigo, 'valorUnitario', e.target.value)}
                            />
                          </div>
                          <span className={styles.mobilePrecoDica}>
                            {obterRotuloPreco(tipo, cot.quantidadePacote, item.unidade, cot.valorUnitario)}
                          </span>
                        </div>

                        <div className={styles.mobileField} style={{ minWidth: '132px', maxWidth: '160px' }}>
                          <label className={styles.mobileLabel}>Desc. Item (% / R$)</label>
                          <div className={styles.portalFreteWrap}>
                            <select
                              className={styles.mobileSelect}
                              style={{ width: '58px', padding: '0.45rem 0.25rem', flexShrink: 0 }}
                              value={cot.tipoDesconto || 'percentual'}
                              onChange={(e) => handleChange(item.codigo, 'tipoDesconto', e.target.value)}
                            >
                              <option value="percentual">%</option>
                              <option value="valor">R$</option>
                            </select>
                            <input
                              type="text"
                              inputMode="decimal"
                              className={styles.mobileInput}
                              placeholder="0,00"
                              value={cot.tipoDesconto === 'valor' ? (cot.valorDesconto || '') : (cot.desconto || '')}
                              onChange={(e) => handleChange(item.codigo, cot.tipoDesconto === 'valor' ? 'valorDesconto' : 'desconto', e.target.value)}
                            />
                          </div>
                        </div>
                      </div>

                      <div className={styles.mobileRow}>
                        <div className={styles.mobileField}>
                          <label className={styles.mobileLabel}>IPI do Item (R$)</label>
                          <div className={styles.mobileInputGroup}>
                            <span className={styles.mobileCurrencySymbol}>R$</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              className={styles.mobileInputGroupField}
                              placeholder="0,00"
                              value={cot.valorIpi || ''}
                              onChange={(e) => handleChange(item.codigo, 'valorIpi', e.target.value)}
                            />
                          </div>
                        </div>

                        <div className={styles.mobileField}>
                          <label className={styles.mobileLabel}>ICMS-ST do Item (R$)</label>
                          <div className={styles.mobileInputGroup}>
                            <span className={styles.mobileCurrencySymbol}>R$</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              className={styles.mobileInputGroupField}
                              placeholder="0,00"
                              value={cot.valorSt || ''}
                              onChange={(e) => handleChange(item.codigo, 'valorSt', e.target.value)}
                            />
                          </div>
                        </div>
                      </div>

                      <div className={styles.mobileRow}>
                        <div className={styles.mobileField}>
                          <label className={styles.mobileLabel}>Prazo de Entrega</label>
                          <select
                            className={`${styles.mobileSelect} ${errosItem.previsaoDias ? styles.inputComErro : ''}`}
                            value={cot.previsaoDias || ''}
                            onChange={(e) => handleChange(item.codigo, 'previsaoDias', e.target.value)}
                          >
                            <option value="">Selecione o prazo...</option>
                            <option value="Retirada">Retirada imediata</option>
                            <option value="Hoje">Pronta entrega (Hoje)</option>
                            {Array.from({ length: 60 }, (_, i) => i + 1).map(num => (
                              <option key={num} value={num.toString()}>{num} {num === 1 ? 'dia útil' : 'dias úteis'}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className={styles.mobileCardFooter}>
                        <div className={styles.mobileSubtotalInfo}>
                          {ehParcial ? (
                            <span className={styles.subtotalQtdParcialAviso}>
                              Fornecendo: <strong>{qtdEfetiva} {tipo}</strong> ({qtdAtendida} {rotuloUn})
                            </span>
                          ) : (
                            (precisaQtd || !isTipoUnitarioSimples(tipo)) && preco > 0 && (
                              <span className={styles.mobileQtdComprarText}>
                                Necessário: <strong>{qtdNecessaria} {tipo}(s)</strong>
                              </span>
                            )
                          )}
                          {impostoVal > 0 && (
                            <div style={{ fontSize: '0.7rem', color: 'var(--cor-texto-secundario)', marginTop: '2px' }}>
                              Prod: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(subtotalProdutos)} + Imp: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(impostoVal)}
                            </div>
                          )}
                        </div>
                        <div className={styles.mobileSubtotalValorBox}>
                          <span className={styles.mobileSubtotalLabel}>Subtotal:</span>
                          <span className={styles.mobileSubtotalValor}>
                            {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(subtotal)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className={styles.mobileNaoPossuiAviso}>
                      Item desmarcado (você indicou que não possui em estoque).
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* =========================================================
              CONDIÇÕES GERAIS NO MOBILE (CARD DEDICADO ANTES DA BARRA FIXA)
              ========================================================= */}
          <div className={styles.secaoDescontoMobile}>
            <div className={styles.mobileRowWrap}>
              <div className={styles.mobileField} style={{ minWidth: '165px' }}>
                <label>Desconto Global (% / R$):</label>
                <div className={styles.portalFreteWrap}>
                  <select
                    className={styles.mobileSelect}
                    style={{ width: '62px', flexShrink: 0 }}
                    value={tipoDescontoGeral}
                    onChange={(e) => setTipoDescontoGeral(e.target.value)}
                  >
                    <option value="percentual">%</option>
                    <option value="valor">R$</option>
                  </select>
                  <input
                    type="text"
                    inputMode="decimal"
                    className={styles.mobileInput}
                    placeholder="0,00"
                    value={descontoGeral}
                    onChange={(e) => handleDescontoGeralChange(e.target.value)}
                  />
                </div>
              </div>

              <div className={styles.mobileFieldWide}>
                <label>Frete da Proposta (R$ / CIF-FOB):</label>
                <div className={styles.portalFreteWrap}>
                  <div className={styles.mobileInputGroup} style={{ flex: 1 }}>
                    <span className={styles.mobileCurrencySymbol}>R$</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      className={styles.mobileInputGroupField}
                      placeholder="0,00"
                      value={valorFrete}
                      onChange={(e) => handleFreteChange(e.target.value)}
                    />
                  </div>
                  <select
                    className={styles.mobileSelect}
                    style={{ width: '92px', flexShrink: 0 }}
                    value={tipoFrete}
                    onChange={(e) => setTipoFrete(e.target.value)}
                  >
                    <option value="">Tipo</option>
                    <option value="CIF">CIF</option>
                    <option value="FOB">FOB</option>
                  </select>
                </div>
              </div>
            </div>

            <div className={styles.mobileField}>
              <label>Condição de Pagamento (opcional):</label>
              <input
                type="text"
                className={styles.mobileInput}
                placeholder="Ex: 28 DDL, 30/60 dias, PIX..."
                value={condicaoPagamento}
                onChange={(e) => setCondicaoPagamento(e.target.value)}
              />
            </div>

            <span className={styles.footerNota}>
              * Itens marcados como "Não tenho" ou sem preço não serão incluídos. Desconto global incide apenas nos produtos.
            </span>
          </div>

          {/* =========================================================
              RODAPÉ / RESUMO GERAL (DESKTOP)
              ========================================================= */}
          <div className={styles.desktopFooter}>
            <div className={styles.footerEsquerda}>
              <div className={styles.portalGlobalRow}>
                <div className={styles.portalGlobalField}>
                  <label className={styles.portalGlobalLabel}>Desconto Global (% / R$):</label>
                  <div className={styles.portalFreteWrap}>
                    <select
                      className={styles.inputTexto}
                      style={{ width: '62px', padding: '0.42rem 0.3rem', fontWeight: 700 }}
                      value={tipoDescontoGeral}
                      onChange={(e) => setTipoDescontoGeral(e.target.value)}
                      title="Modalidade do desconto global (% ou R$)"
                    >
                      <option value="percentual">%</option>
                      <option value="valor">R$</option>
                    </select>
                    <div className={styles.inputGroup} style={{ maxWidth: '115px' }}>
                      <span className={styles.currencySymbol}>{tipoDescontoGeral === 'valor' ? 'R$' : '%'}</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        className={styles.input}
                        placeholder="0,00"
                        value={descontoGeral}
                        onChange={(e) => handleDescontoGeralChange(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <div className={styles.portalGlobalField}>
                  <label className={styles.portalGlobalLabel}>Frete da Proposta (R$ / Modalidade):</label>
                  <div className={styles.portalFreteWrap}>
                    <div className={styles.inputGroup} style={{ maxWidth: '130px' }}>
                      <span className={styles.currencySymbol}>R$</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        className={styles.input}
                        placeholder="0,00"
                        value={valorFrete}
                        onChange={(e) => handleFreteChange(e.target.value)}
                      />
                    </div>
                    <select
                      className={styles.inputTexto}
                      style={{ width: '98px' }}
                      title="Modalidade do frete (CIF / FOB)"
                      value={tipoFrete}
                      onChange={(e) => setTipoFrete(e.target.value)}
                    >
                      <option value="">Modalidade</option>
                      <option value="CIF">CIF</option>
                      <option value="FOB">FOB</option>
                    </select>
                  </div>
                </div>

                <div className={styles.portalGlobalField} style={{ minWidth: '210px', flex: '0 1 260px' }}>
                  <label className={styles.portalGlobalLabel}>Condição de Pagamento:</label>
                  <input
                    type="text"
                    className={styles.inputTexto}
                    placeholder="Ex: 28/56 DDL, Boleto, PIX..."
                    value={condicaoPagamento}
                    onChange={(e) => setCondicaoPagamento(e.target.value)}
                  />
                </div>
              </div>
              <span className={styles.footerNota}>
                * Itens marcados como "Não tenho" ou sem preço não serão incluídos no pedido. Desconto global incide apenas nos produtos (não nos impostos).
              </span>
            </div>

            <div className={styles.footerDireita}>
              <div className={styles.resumoValores}>
                {(totais.totalDescontos > 0 || totais.totalImpostos > 0 || totais.valorFrete > 0) && (
                  <div className={styles.portalBreakdownLine}>
                    <span>Produtos: <strong>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totais.totalProdutosLiquido)}</strong></span>
                    {totais.totalDescontos > 0 && (
                      <span style={{ color: 'var(--cor-sucesso)', fontWeight: 700 }}>
                        (Desc: -{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totais.totalDescontos)}
                        {totais.descontoGeralPorcentagem > 0 ? ` / -${totais.descontoGeralPorcentagem}% global` : ''})
                      </span>
                    )}
                    {totais.totalImpostos > 0 && (
                      <span style={{ color: 'var(--cor-destaque)', fontWeight: 700 }}>
                        + Imp: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totais.totalImpostos)}
                      </span>
                    )}
                    {totais.valorFrete > 0 && (
                      <span>
                        + Frete{tipoFrete ? ` (${tipoFrete})` : ''}: <strong>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totais.valorFrete)}</strong>
                      </span>
                    )}
                  </div>
                )}
                <span className={styles.totalLabel}>Valor Total Ofertado:</span>
                <span className={styles.totalValue}>
                  {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totais.totalComDesconto)}
                </span>
              </div>

              <button
                className={styles.btnSubmit}
                onClick={handleEnviar}
                disabled={enviando}
              >
                <Send size={18} />
                {enviando ? 'Enviando Proposta...' : 'Enviar Cotação'}
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* =========================================================
          BARRA FLUTUANTE FIXA NO SMARTPHONE (AÇÕES RÁPIDAS SEMPRE VISÍVEIS)
          ========================================================= */}
      <div className={styles.mobileFloatingBar}>
        <div className={styles.mobileFloatingTotal}>
          {(totais.totalDescontos > 0 || totais.totalImpostos > 0 || totais.valorFrete > 0) && (
            <span style={{ fontSize: '0.66rem', color: 'var(--cor-texto-secundario)', fontWeight: 600 }}>
              Prod: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totais.totalProdutosLiquido)}
              {totais.totalDescontos > 0 ? ` (-Desc: ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totais.totalDescontos)})` : ''}
              {totais.totalImpostos > 0 ? ` + Imp: ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totais.totalImpostos)}` : ''}
              {totais.valorFrete > 0 ? ` + Frete: ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totais.valorFrete)}` : ''}
            </span>
          )}
          <span className={styles.mobileFloatingLabel}>Total Ofertado:</span>
          <span className={styles.mobileFloatingValue}>
            {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totais.totalComDesconto)}
          </span>
        </div>
        <button
          className={styles.mobileFloatingBtnSubmit}
          onClick={handleEnviar}
          disabled={enviando}
        >
          <Send size={16} />
          {enviando ? 'Enviando...' : 'Enviar Cotação'}
        </button>
      </div>
    </div>
  );
};

export default PortalFornecedor;

