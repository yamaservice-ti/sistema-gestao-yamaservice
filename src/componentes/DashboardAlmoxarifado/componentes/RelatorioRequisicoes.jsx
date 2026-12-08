import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  FileText, ChevronDown, ChevronUp, Package, Calendar, Clock, User, Printer,
  Download, Search, RotateCcw, CheckCircle2, AlertCircle, RefreshCw, MessageSquare, ExternalLink,
  Droplet, Droplets, Ruler, Scale, Box, MapPin, Building2, FolderKanban, Layers
} from 'lucide-react';
import styles from './RelatorioRequisicoes.module.css';
import logoYama from '../../../assets/yamaservice.png';
import {
  imprimirCupomTermicoAlmoxarifado,
  imprimirExtratoTermicoColaborador,
  imprimirRelatorioA4Colaborador
} from '../../../utils/impressaoCupomTermico';
import {
  TIPO_UNIDADE,
  obterTipoUnidade,
  obterRotuloUnidade,
  obterBadgeInfo,
  formatarQuantidade,
  formatarQuantidadeComUnidade
} from '../../../utils/classificadorUnidades';

// Extrai o timestamp da operacao fisica/sistema (momento em que foi criada/concluida)
const extrairTimestampOperacao = (req) => {
  if (!req) return 0;
  if (req.id) {
    const idNum = Number(req.id);
    if (!isNaN(idNum) && idNum > 1000000000000) return idNum;
  }
  if (req.remessa_omie?.dataEnvio) {
    const d = new Date(req.remessa_omie.dataEnvio).getTime();
    if (!isNaN(d) && d > 0) return d;
  }
  if (req.atualizado_em) {
    const d = new Date(req.atualizado_em).getTime();
    if (!isNaN(d) && d > 0) return d;
  }
  return 0;
};

// Extrai o timestamp documental/fiscal informado (data de lancamento/competencia)
const extrairTimestampDocumento = (req) => {
  if (!req) return 0;
  if (req.dataLancamento) {
    const d = new Date(req.dataLancamento).getTime();
    if (!isNaN(d) && d > 0) return d;
  }
  if (req.dataCriacao) {
    const d = new Date(req.dataCriacao).getTime();
    if (!isNaN(d) && d > 0) return d;
  }
  return extrairTimestampOperacao(req);
};

// Comparador para ordenacao estritamente cronologica decrescente (mais recente operado primeiro)
const compararRequisicoesMaisRecentes = (a, b) => {
  const tA = Math.max(extrairTimestampOperacao(a), extrairTimestampDocumento(a));
  const tB = Math.max(extrairTimestampOperacao(b), extrairTimestampDocumento(b));
  if (tB !== tA) return tB - tA;
  const idA = Number(a.id) || 0;
  const idB = Number(b.id) || 0;
  return idB - idA;
};

const ehMesmoDia = (ts, refDate = new Date()) => {
  if (!ts) return false;
  const d = new Date(ts);
  return (
    d.getDate() === refDate.getDate() &&
    d.getMonth() === refDate.getMonth() &&
    d.getFullYear() === refDate.getFullYear()
  );
};

// Verifica se a requisicao e do dia de hoje (competencia OU operada hoje no sistema)
const ehRequisicaoDeHoje = (req) => {
  if (!req) return false;
  const hoje = new Date();
  const tsDoc = extrairTimestampDocumento(req);
  const tsOp = extrairTimestampOperacao(req);
  return ehMesmoDia(tsDoc, hoje) || ehMesmoDia(tsOp, hoje);
};

// Verifica se a requisicao e desta semana (ultimos 7 dias)
const ehRequisicaoDestaSemana = (req) => {
  if (!req) return false;
  const hoje = new Date();
  const limite = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - 6, 0, 0, 0).getTime();
  const tsDoc = extrairTimestampDocumento(req);
  const tsOp = extrairTimestampOperacao(req);
  return (tsDoc >= limite) || (tsOp >= limite);
};

// Verifica se a requisicao e deste mes
const ehRequisicaoDesteMes = (req) => {
  if (!req) return false;
  const hoje = new Date();
  const mesmoMes = (ts) => {
    if (!ts) return false;
    const d = new Date(ts);
    return d.getMonth() === hoje.getMonth() && d.getFullYear() === hoje.getFullYear();
  };
  return mesmoMes(extrairTimestampDocumento(req)) || mesmoMes(extrairTimestampOperacao(req));
};

const renderBadgeUnidade = (unidade) => {
  const tipo = obterTipoUnidade(unidade);
  let IconeComp = Package;
  let sigla = 'UN';
  let rotulo = 'Peça / Unidade';

  if (tipo === TIPO_UNIDADE.PESO) {
    IconeComp = Scale;
    sigla = 'KG';
    rotulo = 'Peso / Granel';
  } else if (tipo === TIPO_UNIDADE.METRO) {
    IconeComp = Ruler;
    sigla = 'M';
    rotulo = 'Metragem Linear';
  } else if (tipo === TIPO_UNIDADE.LIQUIDO) {
    IconeComp = Droplets;
    sigla = 'L';
    rotulo = 'Líquido / Litros';
  }

  return (
    <span
      className={styles['badge-unidade-medida']}
      title={`${rotulo} (${unidade || 'UN'})`}
    >
      <IconeComp size={9} />
      <span>{sigla}</span>
    </span>
  );
};

const RelatorioRequisicoes = ({ onVoltar }) => {
  const usuarioLogado = React.useMemo(() => {
    try {
      const u = localStorage.getItem('almoxarifado_user');
      return u ? JSON.parse(u) : {};
    } catch (e) {
      return {};
    }
  }, []);

  // Visibilidade de valores financeiros: apenas Almoxarifado, Almoxarife e Admin/Diretoria
  const podeVerValores = React.useMemo(() => {
    const role = String(usuarioLogado.role || usuarioLogado.funcao || usuarioLogado.tipo || '').toLowerCase();
    const depto = String(usuarioLogado.departamento || usuarioLogado.setor || '').toLowerCase();
    return (
      role.includes('admin') ||
      role.includes('almoxarif') ||
      role.includes('diretor') ||
      role.includes('gerente') ||
      depto.includes('almoxarif') ||
      depto.includes('compras') ||
      depto.includes('admin') ||
      !usuarioLogado.role // Se não tiver perfil restritivo setado, mantém visível para quem acessa o Almoxarifado
    );
  }, [usuarioLogado]);

  const [requisicoes, setRequisicoes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expandido, setExpandido] = useState(null);
  const [termoBusca, setTermoBusca] = useState('');
  const [dataInicio, setDataInicio] = useState('');
  const [dataFim, setDataFim] = useState('');
  const [apenasDevolucoes, setApenasDevolucoes] = useState(false);
  const [tipoUnidadeFiltro, setTipoUnidadeFiltro] = useState('TODOS');
  const [processandoDevolucao, setProcessandoDevolucao] = useState(false);
  const [processandoReenvio, setProcessandoReenvio] = useState(null);
  const [sincronizandoOmie, setSincronizandoOmie] = useState(false);
  const [verificandoStatusId, setVerificandoStatusId] = useState(null);
  const [processandoCancelamento, setProcessandoCancelamento] = useState(null);
  const [filtroPeriodo, setFiltroPeriodo] = useState('TODAS');
  const [funcionarioFiltro, setFuncionarioFiltro] = useState('TODOS');
  const [statusOmieFiltro, setStatusOmieFiltro] = useState('TODOS');

  const STATUS_SAIDA_RELATORIO = useMemo(() => ['finalizado', 'concluido', 'entregue', 'cancelado'], []);

  const carregarRequisicoes = useCallback(async (isSilencioso = false) => {
    try {
      if (!isSilencioso) setLoading(true);
      const response = await fetch(`/api/requisicoes?_t=${Date.now()}`);
      if (response.ok) {
        const data = await response.json();
        const apenasSaidas = data.filter(req => req.tipo !== 'reposicao' && STATUS_SAIDA_RELATORIO.includes(String(req.status || '').toLowerCase()));
        const ordenadas = apenasSaidas.sort(compararRequisicoesMaisRecentes);
        setRequisicoes(ordenadas);

        // Auto-sincronizacao silenciosa em background com a Omie caso haja remessas pendentes ou sem numero
        if (!isSilencioso) {
          const precisaSync = ordenadas.some(r =>
            r.remessa_omie?.nCodRem && ((!r.remessa_omie?.concluida && r.status !== 'cancelado') || !r.remessa_omie?.numeroRemessa)
          );
          if (precisaSync) {
            fetch('/api/requisicoes/sincronizar-remessas-pendentes', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ incluirConcluidas: false })
            })
              .then(res => res.json())
              .then(resData => {
                if (resData.atualizadosParaConcluido > 0 || resData.atualizadosParaCancelado > 0 || resData.atualizadosNumero > 0) {
                  fetch(`/api/requisicoes?_t=${Date.now()}`)
                    .then(r => r.json())
                    .then(novos => {
                      const saidas = novos.filter(req => req.tipo !== 'reposicao' && STATUS_SAIDA_RELATORIO.includes(String(req.status || '').toLowerCase()));
                      setRequisicoes(saidas.sort(compararRequisicoesMaisRecentes));
                    })
                    .catch(() => { });
                }
              })
              .catch(err => console.debug('Sync background Omie:', err));
          }
        }
      }
    } catch (error) {
      console.error("Erro ao buscar requisições:", error);
    } finally {
      if (!isSilencioso) setLoading(false);
    }
  }, [STATUS_SAIDA_RELATORIO]);

  useEffect(() => {
    carregarRequisicoes(false);
    const timer = setInterval(() => {
      carregarRequisicoes(true);
    }, 5000);
    return () => clearInterval(timer);
  }, [carregarRequisicoes]);

  const formatarData = (isoString) => {
    if (!isoString) return '';
    const num = Number(isoString);
    const data = !isNaN(num) && num > 1000000000000 ? new Date(num) : new Date(isoString);
    if (isNaN(data.getTime())) return '';
    return data.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  };

  const formatarHora = (isoString) => {
    if (!isoString) return '';
    const num = Number(isoString);
    const data = !isNaN(num) && num > 1000000000000 ? new Date(num) : new Date(isoString);
    if (isNaN(data.getTime())) return '';
    return data.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
  };

  const toggleExpand = (id) => {
    if (expandido === id) setExpandido(null);
    else setExpandido(id);
  };

  const decodificarTexto = (txt) => {
    if (!txt) return '';
    return String(txt)
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
  };

  const formatarNumeroOmie = (remessa) => {
    if (!remessa) return '';
    const num = remessa.numeroRemessa || remessa.cNumero || remessa.cNumeroRemessa;
    if (num) {
      const numLimpo = String(num).trim();
      const numInt = parseInt(numLimpo, 10);
      if (!isNaN(numInt) && String(numInt) === numLimpo) {
        return numInt.toLocaleString('pt-BR');
      }
      return numLimpo;
    }
    return remessa.nCodRem || '';
  };

  const registrarDevolucao = async (req, codigoProduto, quantidadeEntregue) => {
    if (req.status === 'cancelado') {
      alert('Esta requisição está cancelada! Não é possível devolver peças.');
      return;
    }

    if (req.remessa_omie?.nCodRem && !req.remessa_omie?.concluida) {
      alert(
        `Atenção: A remessa Omie #${formatarNumeroOmie(req.remessa_omie)} ainda está PENDENTE no ERP!\n\n` +
        `• Se o funcionário devolveu tudo ou você quer cancelar a saída: use o botão "Cancelar Requisição".\n` +
        `• Se for devolução parcial de peças: conclua a remessa na Omie primeiro (ou altere as quantidades na própria Omie antes de faturar).`
      );
      return;
    }

    const devolucaoQtdStr = window.prompt(`Quantas unidades de ${codigoProduto} estão sendo devolvidas ao estoque?\n(Máximo: ${quantidadeEntregue})`);
    if (!devolucaoQtdStr) return;

    const qtdDevolvida = parseInt(devolucaoQtdStr, 10);
    if (isNaN(qtdDevolvida) || qtdDevolvida <= 0 || qtdDevolvida > quantidadeEntregue) {
      alert('Quantidade inválida!');
      return;
    }

    setProcessandoDevolucao(true);
    try {
      const response = await fetch(`/api/requisicoes/${req.id}/devolver`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codigo_produto: codigoProduto,
          quantidade_devolvida: qtdDevolvida
        })
      });

      if (!response.ok) {
        const erroJson = await response.json();
        throw new Error(erroJson.message || 'Falha ao registrar devolução no servidor');
      }

      const data = await response.json();
      alert('Devolução registrada com sucesso! Estoque atualizado.');

      // Atualizar a lista localmente
      setRequisicoes(prev => prev.map(r => r.id === req.id ? data.requisicao : r));
    } catch (error) {
      alert('Erro: ' + error.message);
    } finally {
      setProcessandoDevolucao(false);
    }
  };

  const cancelarRequisicao = async (req) => {
    if (req.remessa_omie?.concluida) {
      alert('Não é possível cancelar uma requisição cuja remessa já foi Concluída/Faturada na Omie.\nPara itens não utilizados, utilize a Devolução de Peças.');
      return;
    }

    const confirmou = window.confirm(
      `Tem certeza que deseja CANCELAR a Requisição #${req.numeroOS || String(req.id || '').slice(-6)}?\n\n` +
      `• A remessa pendente #${formatarNumeroOmie(req.remessa_omie)} será cancelada na Omie.\n` +
      `• O estoque de todas as peças entregues será estornado ao almoxarifado.\n` +
      `• O status mudará para Cancelada.\n\n` +
      `Deseja prosseguir?`
    );
    if (!confirmou) return;

    const motivo = window.prompt('Informe o motivo do cancelamento:', 'Devolveu todas as peças antes do faturamento');
    if (motivo === null) return;

    setProcessandoCancelamento(req.id);
    try {
      const res = await fetch(`/api/requisicoes/${req.id}/cancelar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ motivo: motivo || 'Cancelada pelo Almoxarifado' })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Falha ao cancelar requisição');

      alert('Requisição cancelada com sucesso! O estoque foi estornado.');
      if (data.requisicao) {
        setRequisicoes(prev => prev.map(r => r.id === req.id ? data.requisicao : r));
      }
    } catch (err) {
      alert('Erro ao cancelar requisição: ' + err.message);
    } finally {
      setProcessandoCancelamento(null);
    }
  };

  const reenviarRemessa = async (reqId) => {
    setProcessandoReenvio(reqId);
    try {
      const res = await fetch(`/api/requisicoes/${reqId}/reenviar-remessa`, {
        method: 'POST'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Falha ao reenviar remessa');
      alert('Remessa enviada com sucesso para a Omie!');
      if (data.requisicao) {
        setRequisicoes(prev => prev.map(r => r.id === reqId ? data.requisicao : r));
      }
    } catch (err) {
      if (err.message && (err.message.includes('MISUSE_API_PROCESS') || err.message.includes('consumo indevido'))) {
        alert('Atenção: A API da Omie atingiu o limite de requisições por segundo e está em resfriamento temporário. Aguarde alguns minutos e tente clicar em Reenviar novamente.');
      } else {
        alert('Erro ao reenviar para Omie: ' + err.message);
      }
    } finally {
      setProcessandoReenvio(null);
    }
  };

  const verificarStatusOmie = async (reqId, silencioso = false) => {
    setVerificandoStatusId(reqId);
    try {
      const res = await fetch(`/api/requisicoes/${reqId}/atualizar-status-omie`, {
        method: 'POST'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Falha ao verificar status na Omie');

      if (data.requisicao) {
        setRequisicoes(prev => prev.map(r => r.id === reqId ? data.requisicao : r));
      }

      if (!silencioso) {
        if (data.concluida) {
          alert('Remessa Omie concluída/faturada! Status atualizado no sistema.');
        } else if (data.cancelada) {
          alert('Remessa consta como cancelada no Omie.');
        } else {
          alert('Remessa ainda consta como PENDENTE no Omie.');
        }
      }
    } catch (err) {
      if (!silencioso) {
        alert('Erro ao verificar status na Omie: ' + err.message);
      }
      console.warn('Erro ao verificar status Omie:', err.message);
    } finally {
      setVerificandoStatusId(null);
    }
  };

  const sincronizarTodasRemessasPendentes = async () => {
    setSincronizandoOmie(true);
    try {
      const res = await fetch('/api/requisicoes/sincronizar-remessas-pendentes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ incluirConcluidas: true })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Falha na sincronização em lote');

      const qtdConcluidas = Number(data.atualizadosParaConcluido || 0);
      const qtdCanceladas = Number(data.atualizadosParaCancelado || 0);
      const qtdNumeros = Number(data.atualizadosNumero || 0);

      if (qtdConcluidas > 0 || qtdCanceladas > 0 || qtdNumeros > 0) {
        await carregarRequisicoes(true);
        const partes = [];
        if (qtdConcluidas > 0) partes.push(`${qtdConcluidas} remessa(s) atualizada(s) para "Concluída"`);
        if (qtdCanceladas > 0) partes.push(`${qtdCanceladas} remessa(s) detectada(s) como "Cancelada na Omie" (requisição cancelada e estoque estornado)`);
        if (qtdNumeros > 0 && qtdConcluidas === 0 && qtdCanceladas === 0) partes.push(`${qtdNumeros} número(s) de remessa atualizado(s)`);
        alert(`Sincronização concluída! ${partes.join(' e ')}.`);
      } else {
        alert(`Sincronização concluída. Nenhuma alteração de status encontrada na Omie (${data.totalVerificados || 0} remessas verificadas).`);
      }
    } catch (err) {
      alert('Erro na sincronização com Omie: ' + err.message);
    } finally {
      setSincronizandoOmie(false);
    }
  };

  const listaFuncionarios = useMemo(() => {
    const nomes = new Set();
    requisicoes.forEach(r => {
      const nome = (r.contatoCliente || r.solicitante || '').trim();
      if (nome) nomes.add(nome);
    });
    return Array.from(nomes).sort((a, b) => a.localeCompare(b));
  }, [requisicoes]);

  const obterContextoRelatorio = () => {
    let colaborador = funcionarioFiltro !== 'TODOS'
      ? funcionarioFiltro
      : (termoBusca.trim() || 'Todos os Colaboradores');
    let periodoTexto = 'Todas as Saídas';
    if (filtroPeriodo === 'HOJE') {
      periodoTexto = `Hoje (${new Date().toLocaleDateString('pt-BR')})`;
    } else if (filtroPeriodo === 'SEMANA') {
      periodoTexto = 'Últimos 7 dias (Esta Semana)';
    } else if (filtroPeriodo === 'MES') {
      periodoTexto = `Mês Atual (${new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })})`;
    } else if (dataInicio || dataFim) {
      const di = dataInicio ? new Date(dataInicio + 'T00:00:00').toLocaleDateString('pt-BR') : 'Início';
      const df = dataFim ? new Date(dataFim + 'T00:00:00').toLocaleDateString('pt-BR') : 'Hoje';
      periodoTexto = `${di} a ${df}`;
    }
    const usuarioEmissor = usuarioLogado.nome || usuarioLogado.usuario || 'Almoxarife';
    return { colaborador, periodoTexto, usuarioEmissor };
  };

  const handleImprimirExtratoTermica = () => {
    const { colaborador, periodoTexto, usuarioEmissor } = obterContextoRelatorio();
    imprimirExtratoTermicoColaborador({
      colaborador,
      periodoTexto,
      requisicoes: requisicoesFiltradas,
      usuarioEmissor,
      podeVerValores
    });
  };

  const handleImprimirRelatorioA4 = () => {
    const { colaborador, periodoTexto, usuarioEmissor } = obterContextoRelatorio();
    imprimirRelatorioA4Colaborador({
      colaborador,
      periodoTexto,
      requisicoes: requisicoesFiltradas,
      usuarioEmissor,
      podeVerValores
    });
  };

  const exportarParaExcel = (req) => {
    let csv = 'Código;Descrição do Produto;Local de Saída;Quantidade\n';
    if (req.itens) {
      req.itens.forEach(item => {
        const local = item.localEstoque || req.localEstoque || req.local_estoque || '01 - Almoxarifado';
        csv += `${item.codigo};${item.descricao};${local};${item.quantidade}\n`;
      });
    }
    const blob = new Blob(["\ufeff" + csv], { type: 'text/csv;charset=utf-8;' }); // ufeff for BOM (UTF-8)
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", `Requisicao_OS_${req.numeroOS || req.id}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const imprimirNota = (req) => {
    imprimirCupomTermicoAlmoxarifado(req, { duasVias: true });
  };

  const obterStatusOmie = (req) => {
    if (req.status === 'cancelado' || req.remessa_omie?.status === 'cancelada') return 'CANCELADA';
    if (req.remessa_omie?.status === 'erro' && req.status !== 'cancelado') return 'ERRO';
    if (req.remessa_omie?.nCodRem) {
      if (req.remessa_omie.concluida) return 'CONCLUIDA';
      return 'PENDENTE';
    }
    return 'SEM_REMESSA';
  };

  const contagensOmie = useMemo(() => {
    let pendente = 0;
    let concluida = 0;
    let cancelada = 0;
    let erro = 0;
    let semRemessa = 0;

    requisicoes.forEach(r => {
      const st = obterStatusOmie(r);
      if (st === 'PENDENTE') pendente++;
      else if (st === 'CONCLUIDA') concluida++;
      else if (st === 'CANCELADA') cancelada++;
      else if (st === 'ERRO') erro++;
      else if (st === 'SEM_REMESSA') semRemessa++;
    });

    return {
      pendente,
      concluida,
      cancelada,
      erro,
      semRemessa,
      total: requisicoes.length
    };
  }, [requisicoes]);

  const contagensPeriodo = useMemo(() => {
    let hoje = 0;
    let semana = 0;
    let mes = 0;
    requisicoes.forEach(r => {
      if (ehRequisicaoDeHoje(r)) hoje++;
      if (ehRequisicaoDestaSemana(r)) semana++;
      if (ehRequisicaoDesteMes(r)) mes++;
    });
    return {
      todas: requisicoes.length,
      hoje,
      semana,
      mes
    };
  }, [requisicoes]);

  const requisicoesFiltradas = useMemo(() => {
    const filtradas = requisicoes.filter((req) => {
      const termo = termoBusca.toLowerCase();
      const nomeCliente = (req.contatoCliente || '').toLowerCase();
      const numOS = (req.numeroOS || '').toLowerCase();
      const idStr = String(req.id || '').toLowerCase();

      // Filtro por colaborador
      if (funcionarioFiltro !== 'TODOS') {
        const nome = (req.contatoCliente || req.solicitante || '').trim().toLowerCase();
        if (nome !== funcionarioFiltro.toLowerCase()) return false;
      }

      // Filtro rapido de periodo
      if (filtroPeriodo === 'HOJE' && !ehRequisicaoDeHoje(req)) return false;
      if (filtroPeriodo === 'SEMANA' && !ehRequisicaoDestaSemana(req)) return false;
      if (filtroPeriodo === 'MES' && !ehRequisicaoDesteMes(req)) return false;

      // Filtro por data personalizada
      if (dataInicio || dataFim) {
        const tsDoc = extrairTimestampDocumento(req);
        const tsOp = extrairTimestampOperacao(req);
        if (dataInicio) {
          const dInicio = new Date(dataInicio + 'T00:00:00-03:00').getTime();
          if (tsDoc < dInicio && tsOp < dInicio) return false;
        }
        if (dataFim) {
          const dFim = new Date(dataFim + 'T23:59:59-03:00').getTime();
          if (tsDoc > dFim && tsOp > dFim) return false;
        }
      }

      // Filtro por devolucao
      if (apenasDevolucoes) {
        const temDevolucao = req.itens?.some(i => (i.devolvido || 0) > 0);
        if (!temDevolucao) return false;
      }

      // Filtro por tipo de unidade de medida
      if (tipoUnidadeFiltro !== 'TODOS') {
        const temTipo = req.itens?.some(i => obterTipoUnidade(i.unidade) === tipoUnidadeFiltro);
        if (!temTipo) return false;
      }

      // Filtro por status Omie
      if (statusOmieFiltro !== 'TODOS') {
        const stOmie = obterStatusOmie(req);
        if (stOmie !== statusOmieFiltro) return false;
      }

      const dataReqFormatada = formatarData(req.dataCriacao);
      const matchTermo = nomeCliente.includes(termo) || numOS.includes(termo) || idStr.includes(termo) || dataReqFormatada.includes(termo);

      return matchTermo;
    });

    // Ordenacao estritamente cronologica decrescente: Hoje e mais recentes no topo
    return filtradas.sort(compararRequisicoesMaisRecentes);
  }, [requisicoes, funcionarioFiltro, filtroPeriodo, dataInicio, dataFim, apenasDevolucoes, tipoUnidadeFiltro, statusOmieFiltro, termoBusca]);

  const requisicoesAtivas = requisicoesFiltradas.filter(r => r.status !== 'cancelado');
  const totalRequisicoes = requisicoesAtivas.length;

  // Total de itens/produtos atendidos (linhas de itens nas requisições ativas - bate 1:1 com a coluna "Itens" da tabela)
  const totalItens = requisicoesAtivas.reduce((acc, req) => acc + (req.itens?.length || 0), 0);

  // Volume físico segregado por tipo de unidade de medida física
  const totaisPorTipo = React.useMemo(() => {
    return requisicoesAtivas.reduce((acc, req) => {
      req.itens?.forEach(item => {
        const tipo = obterTipoUnidade(item.unidade);
        const qtd = Number(item.quantidade_entregue ?? item.quantidade) || 0;
        if (tipo === TIPO_UNIDADE.LIQUIDO) acc.litros += qtd;
        else if (tipo === TIPO_UNIDADE.METRO) acc.metros += qtd;
        else if (tipo === TIPO_UNIDADE.PESO) acc.quilos += qtd;
        else acc.unidades += qtd;
      });
      return acc;
    }, { unidades: 0, litros: 0, metros: 0, quilos: 0 });
  }, [requisicoesAtivas]);

  // Total financeiro retirado
  const totalValor = requisicoesAtivas.reduce(
    (acc, req) => acc + (req.itens?.reduce((sum, item) => sum + ((Number(item.quantidade_entregue ?? item.quantidade) || 0) * (Number(item.valor_unitario) || 0)), 0) || 0),
    0
  );

  // Total de peças devolvidas
  const totalDevolvidos = requisicoesFiltradas.reduce(
    (acc, req) => acc + (req.itens?.reduce((sum, item) => sum + (Number(item.devolvido) || 0), 0) || 0),
    0
  );

  const exportarRelatorioConsolidado = () => {
    let csv = 'OS;Cliente;Data;Hora;Status;Local_Saida;Item_Codigo;Item_Descricao;Unidade_Medida;Tipo_Medida;Qtd_Entregue;Valor_Unitario;Valor_Total_Item;Qtd_Devolvida\n';
    requisicoesFiltradas.forEach(req => {
      req.itens?.forEach(item => {
        const local = item.localEstoque || req.localEstoque || req.local_estoque || '01 - Almoxarifado';
        const entregue = Number(item.quantidade_entregue ?? item.quantidade) || 0;
        const total = entregue * Number(item.valor_unitario || 0);
        const tipoLabel = obterBadgeInfo(item.unidade).label;
        const rotuloUn = obterRotuloUnidade(item.unidade);
        csv += `${req.numeroOS || req.id};${req.contatoCliente || ''};${formatarData(req.dataCriacao)};${formatarHora(req.dataCriacao)};${req.status};${local};${item.codigo};${item.descricao};${rotuloUn};${tipoLabel};${entregue};${item.valor_unitario || 0};${total};${item.devolvido || 0}\n`;
      });
    });
    const blob = new Blob(["\ufeff" + csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `Relatorio_Almoxarifado_${new Date().toLocaleDateString('pt-BR').replace(/\//g, '-')}.csv`;
    link.click();
  };

  return (
    <div className={styles['relatorio-container']}>
      <header className={styles['header']}>
        <div className={styles['header-title-container']}>
          <div className={styles['icon-highlight']}>
            <FileText size={28} />
          </div>
          <div>
            <h2>Relatório de Saídas</h2>
            <p style={{ margin: '4px 0 0 0', color: 'var(--cor-texto-secundario)', fontSize: '0.9rem' }}>
              Histórico de requisições e materiais retirados do almoxarifado
            </p>
          </div>
        </div>
        <div className={styles['header-actions']}>
          <button
            type="button"
            className={styles['btn-sync-geral']}
            onClick={sincronizarTodasRemessasPendentes}
            disabled={sincronizandoOmie}
            title="Verificar na Omie se alguma remessa pendente foi faturada/concluída ou se alguma remessa concluída foi cancelada"
          >
            <RefreshCw size={16} className={sincronizandoOmie ? styles['girando'] : ''} />
            {sincronizandoOmie ? 'Sincronizando...' : 'Sincronizar Omie'}
          </button>
        </div>
      </header>

      <div className={styles['kpi-container']}>
        <div className={styles['kpi-card']}>
          <div className={styles['kpi-icon']}><FileText size={24} /></div>
          <div className={styles['kpi-info']}>
            <h4>Total de Requisições</h4>
            <p>{totalRequisicoes}</p>
          </div>
        </div>
        <div className={styles['kpi-card']}>
          <div className={styles['kpi-icon']}><Package size={24} /></div>
          <div className={styles['kpi-info']}>
            <h4>Itens Movimentados</h4>
            <p>{totalItens} {totalItens === 1 ? 'item' : 'itens'}</p>
            <div className={styles['kpi-volumes-detalhes']}>
              {totaisPorTipo.unidades > 0 && (
                <span className={styles['kpi-badge-unidade']} style={{ color: '#10b981', background: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(16, 185, 129, 0.25)' }} title="Peças / Unidades">
                  <Box size={11} />
                  <span>{totaisPorTipo.unidades.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} un</span>
                </span>
              )}
              {totaisPorTipo.litros > 0 && (
                <span className={styles['kpi-badge-unidade']} style={{ color: '#0ea5e9', background: 'rgba(14, 165, 233, 0.12)', border: '1px solid rgba(14, 165, 233, 0.25)' }} title="Líquidos (Litros)">
                  <Droplet size={11} />
                  <span>{totaisPorTipo.litros.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} L</span>
                </span>
              )}
              {totaisPorTipo.metros > 0 && (
                <span className={styles['kpi-badge-unidade']} style={{ color: '#8b5cf6', background: 'rgba(139, 92, 246, 0.12)', border: '1px solid rgba(139, 92, 246, 0.25)' }} title="Metragem Linear (Metros)">
                  <Ruler size={11} />
                  <span>{totaisPorTipo.metros.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} m</span>
                </span>
              )}
              {totaisPorTipo.quilos > 0 && (
                <span className={styles['kpi-badge-unidade']} style={{ color: '#f59e0b', background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.25)' }} title="Peso / Granel (Kg)">
                  <Scale size={11} />
                  <span>{totaisPorTipo.quilos.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} kg</span>
                </span>
              )}
            </div>
          </div>
        </div>
        <div className={styles['kpi-card']}>
          <div className={styles['kpi-icon']}><RotateCcw size={24} /></div>
          <div className={styles['kpi-info']}>
            <h4>Peças Devolvidas</h4>
            <p>{Number(totalDevolvidos).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} unid.</p>
          </div>
        </div>
        {podeVerValores && (
          <div className={styles['kpi-card']}>
            <div className={styles['kpi-icon']}><User size={24} /></div>
            <div className={styles['kpi-info']}>
              <h4>Valor Retirado</h4>
              <p>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalValor)}</p>
            </div>
          </div>
        )}
      </div>

      <div className={styles['filters-row']}>
        <div className={styles['periodo-chips-container']}>
          {/* Lado esquerdo: Seletores de período */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.82rem', fontWeight: '700', color: 'var(--cor-texto-secundario)', marginRight: '4px' }}>
              Período:
            </span>
            <button
              type="button"
              className={`${styles['chip-periodo']} ${filtroPeriodo === 'HOJE' ? styles['chip-periodo-ativo'] : ''}`}
              onClick={() => { setFiltroPeriodo('HOJE'); setDataInicio(''); setDataFim(''); }}
              title="Mostrar apenas requisições abertas hoje"
            >
              <Clock size={13} />
              Hoje
              <span className={styles['chip-periodo-badge']}>{contagensPeriodo.hoje}</span>
            </button>
            <button
              type="button"
              className={`${styles['chip-periodo']} ${filtroPeriodo === 'SEMANA' ? styles['chip-periodo-ativo'] : ''}`}
              onClick={() => { setFiltroPeriodo('SEMANA'); setDataInicio(''); setDataFim(''); }}
              title="Mostrar requisições dos últimos 7 dias"
            >
              <Calendar size={13} />
              Esta Semana
              <span className={styles['chip-periodo-badge']}>{contagensPeriodo.semana}</span>
            </button>
            <button
              type="button"
              className={`${styles['chip-periodo']} ${filtroPeriodo === 'MES' ? styles['chip-periodo-ativo'] : ''}`}
              onClick={() => { setFiltroPeriodo('MES'); setDataInicio(''); setDataFim(''); }}
              title="Mostrar requisições deste mês corrente"
            >
              <Calendar size={13} />
              Este Mês
              <span className={styles['chip-periodo-badge']}>{contagensPeriodo.mes}</span>
            </button>
            <button
              type="button"
              className={`${styles['chip-periodo']} ${filtroPeriodo === 'TODAS' ? styles['chip-periodo-ativo'] : ''}`}
              onClick={() => { setFiltroPeriodo('TODAS'); setDataInicio(''); setDataFim(''); }}
              title="Mostrar todas as requisições de saídas"
            >
              Todas as Saídas
              <span className={styles['chip-periodo-badge']}>{contagensPeriodo.todas}</span>
            </button>
          </div>

          {/* Lado direito: Botões de Impressão e Exportação */}
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={styles['btn-imprimir-termica']}
              onClick={handleImprimirExtratoTermica}
              title="Imprimir extrato de saídas e pendências na impressora térmica (80mm)"
            >
              <Printer size={13} />
              Extrato Térmico (80mm)
            </button>
            <button
              type="button"
              className={styles['btn-imprimir-pdf']}
              onClick={handleImprimirRelatorioA4}
              title="Gerar relatório completo em folha A4 para visualização ou salvar em PDF"
            >
              <FileText size={13} />
              Gerar PDF / Imprimir A4
            </button>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label className={styles['filter-label']}>Data Inicial</label>
          <input
            type="date"
            className={styles['filter-input']}
            value={dataInicio}
            onChange={e => { setDataInicio(e.target.value); setFiltroPeriodo('PERSONALIZADO'); }}
          />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label className={styles['filter-label']}>Data Final</label>
          <input
            type="date"
            className={styles['filter-input']}
            value={dataFim}
            onChange={e => { setDataFim(e.target.value); setFiltroPeriodo('PERSONALIZADO'); }}
          />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label className={styles['filter-label']}>Apenas com devoluções</label>
          <select
            className={styles['filter-input']}
            value={apenasDevolucoes ? 'sim' : 'nao'}
            onChange={e => setApenasDevolucoes(e.target.value === 'sim')}
          >
            <option value="nao">Não (Todas)</option>
            <option value="sim">Sim (Com devolução)</option>
          </select>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label className={styles['filter-label']}>Tipo de Medida</label>
          <select
            className={styles['filter-input']}
            value={tipoUnidadeFiltro}
            onChange={e => setTipoUnidadeFiltro(e.target.value)}
          >
            <option value="TODOS">Todos os tipos</option>
            <option value="UNIDADE">Peças e Unidades</option>
            <option value="LIQUIDO">Líquidos (Litros)</option>
            <option value="METRO">Metragens (Metros)</option>
            <option value="PESO">Peso e Granel (Kg)</option>
          </select>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label className={styles['filter-label']}>Status Omie</label>
          <select
            className={styles['filter-input']}
            value={statusOmieFiltro}
            onChange={e => setStatusOmieFiltro(e.target.value)}
            style={{ minWidth: '160px' }}
          >
            <option value="TODOS">Todos os status Omie</option>
            <option value="PENDENTE">Pendente no ERP ({contagensOmie.pendente})</option>
            <option value="CONCLUIDA">Concluída no ERP ({contagensOmie.concluida})</option>
            <option value="CANCELADA">Cancelada ({contagensOmie.cancelada})</option>
            {contagensOmie.erro > 0 && (
              <option value="ERRO">Falha Omie ({contagensOmie.erro})</option>
            )}
            {contagensOmie.semRemessa > 0 && (
              <option value="SEM_REMESSA">Sem Remessa ({contagensOmie.semRemessa})</option>
            )}
          </select>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label className={styles['filter-label']}>Colaborador</label>
          <select
            className={styles['filter-input']}
            value={funcionarioFiltro}
            onChange={e => setFuncionarioFiltro(e.target.value)}
            style={{ minWidth: '160px' }}
          >
            <option value="TODOS">Todos os colaboradores</option>
            {listaFuncionarios.map(func => (
              <option key={func} value={func}>{func}</option>
            ))}
          </select>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label className={styles['filter-label']}>Ordenação</label>
          <select
            className={styles['filter-input']}
            value="recentes"
            disabled
            title="Ordenação cronológica estrita: Mais recentes no topo"
            style={{ minWidth: '150px', cursor: 'default' }}
          >
            <option value="recentes">Mais recentes no topo</option>
          </select>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginLeft: 'auto' }}>
          <label className={styles['filter-label']}>Buscar</label>
          <div className={styles['search-box']} style={{ width: '250px' }}>
            <Search size={18} className={styles['search-icon']} />
            <input
              type="text"
              placeholder="Buscar por nome ou OS..."
              value={termoBusca}
              onChange={(e) => setTermoBusca(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Barra de Legenda de Classificação de Medida (Padrão Estoque) */}
      <div className={styles['legenda-unidades']}>
        <span className={styles['legenda-titulo']}>
          <Layers size={11} color="var(--cor-destaque)" />
          Classificação:
        </span>
        <div className={styles['legenda-itens']}>
          <span className={styles['legenda-item']} title="Peças, caixas, kits e unidades inteiras">
            <span className={styles['badge-unidade-medida']}>
              <Package size={9} /> UN
            </span>
            <span>Peça</span>
          </span>
          <span className={styles['legenda-item']} title="Quilos, gramas e peso granel">
            <span className={styles['badge-unidade-medida']}>
              <Scale size={9} /> KG
            </span>
            <span>Peso</span>
          </span>
          <span className={styles['legenda-item']} title="Metros, rolos e medidas lineares">
            <span className={styles['badge-unidade-medida']}>
              <Ruler size={9} /> M
            </span>
            <span>Metro</span>
          </span>
          <span className={styles['legenda-item']} title="Litros, tambores e líquidos">
            <span className={styles['badge-unidade-medida']}>
              <Droplets size={9} /> L
            </span>
            <span>Líquido</span>
          </span>
        </div>
      </div>

      {loading ? (
        <div className={styles['loading']}>Carregando relatórios...</div>
      ) : requisicoes.length === 0 ? (
        <div className={styles['empty']}>
          <FileText size={40} />
          <h3>Nenhuma requisição encontrada</h3>
          <p>As requisições concluídas aparecerão aqui.</p>
        </div>
      ) : (
        <div className={styles['table-container']}>
          <table className={styles['relatorio-table']}>
            <thead>
              <tr>
                <th>OS / Extrato</th>
                <th>Cliente</th>
                <th>Data</th>
                <th>Hora</th>
                <th>Itens</th>
                {podeVerValores && <th style={{ textAlign: 'right' }}>Valor Total</th>}
                <th>Status</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {requisicoesFiltradas.map((req) => {
                const deHoje = ehRequisicaoDeHoje(req);
                return (
                  <React.Fragment key={req.id}>
                    <tr onClick={() => toggleExpand(req.id)} className={deHoje ? styles['tr-hoje'] : ''}>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <strong style={{ color: 'var(--cor-destaque)', fontFamily: 'monospace', fontSize: '0.9rem' }}>
                              {req.numeroOS ? `OS: ${req.numeroOS}` : 'Sem OS'}
                            </strong>
                            {deHoje && (
                              <span className={styles['badge-hoje']} title="Requisição movimentada hoje">
                                hoje
                              </span>
                            )}
                          </div>
                          <span style={{ fontSize: '11px', color: 'var(--cor-texto-secundario)' }}>
                            Extrato #{String(req.id || '').slice(-6)}
                          </span>
                          {(req.departamento || req.centroCusto || req.setor) && (
                            <span style={{
                              fontSize: '11px',
                              color: 'var(--cor-destaque)',
                              fontWeight: '700',
                              letterSpacing: '0.3px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              marginTop: '1px'
                            }} title="Centro de Custo / Departamento">
                              <Building2 size={11} color="var(--cor-destaque)" />
                              {req.departamento || req.centroCusto || req.setor}
                            </span>
                          )}
                          {req.nomeProjeto && req.nomeProjeto !== req.numeroOS && (
                            <span style={{ fontSize: '10.5px', color: 'var(--cor-texto-secundario)', maxWidth: '240px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={req.nomeProjeto}>
                              {req.nomeProjeto}
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '500' }}>
                          <User size={14} color="#6b7280" />
                          <span>{req.contatoCliente || 'Não informado'}</span>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Calendar size={14} color={deHoje ? 'var(--cor-destaque)' : '#6b7280'} />
                          <span style={{ fontWeight: deHoje ? '700' : 'normal', color: deHoje ? 'var(--cor-destaque)' : 'inherit' }}>
                            {formatarData(req.dataCriacao)}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Clock size={14} color={deHoje ? 'var(--cor-destaque)' : '#6b7280'} />
                          <span style={{ fontWeight: deHoje ? '700' : 'normal' }}>
                            {formatarHora(req.remessa_omie?.dataEnvio || req.id || req.dataCriacao)}
                          </span>
                        </div>
                      </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '600' }}>
                        <Package size={14} color="#6b7280" />
                        <span>{req.itens?.length || 0}</span>
                      </div>
                    </td>
                    {podeVerValores && (
                      <td style={{ textAlign: 'right', fontWeight: '800', fontFamily: 'monospace', color: 'var(--cor-destaque)', fontSize: '0.92rem' }}>
                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                          req.itens?.reduce((acc, item) => acc + ((Number(item.quantidade_entregue ?? item.quantidade) || 0) * (Number(item.valor_unitario) || 0)), 0) || 0
                        )}
                      </td>
                    )}
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', alignItems: 'flex-start' }}>
                        {req.status === 'cancelado' ? (
                          <span className={styles['badge-cancelada']}>Cancelada</span>
                        ) : (
                          <span className={styles['badge']}>Concluída</span>
                        )}
                        {req.remessa_omie?.nCodRem && (
                          <span
                            title={req.remessa_omie.numeroRemessa ? `Número Remessa: ${req.remessa_omie.numeroRemessa} (ID Interno: ${req.remessa_omie.nCodRem})` : `ID Omie: ${req.remessa_omie.nCodRem}`}
                            style={{
                              fontSize: '0.72rem',
                              background: req.status === 'cancelado' ? 'rgba(239, 68, 68, 0.12)' : (req.remessa_omie.concluida ? 'rgba(16, 185, 129, 0.12)' : 'rgba(245, 158, 11, 0.12)'),
                              color: req.status === 'cancelado' ? '#ef4444' : (req.remessa_omie.concluida ? '#10b981' : '#f59e0b'),
                              border: `1px solid ${req.status === 'cancelado' ? 'rgba(239, 68, 68, 0.25)' : (req.remessa_omie.concluida ? 'rgba(16, 185, 129, 0.25)' : 'rgba(245, 158, 11, 0.25)')}`,
                              padding: '3px 8px',
                              borderRadius: '6px',
                              fontWeight: '700',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                          >
                            Omie #{formatarNumeroOmie(req.remessa_omie)} ({req.status === 'cancelado' || req.remessa_omie.status === 'cancelada' ? 'Cancelada' : (req.remessa_omie.concluida ? 'Concluída' : 'Pendente')})
                            {req.status !== 'cancelado' && !req.remessa_omie.concluida && (
                              <button
                                type="button"
                                className={styles['btn-mini-sync']}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  verificarStatusOmie(req.id);
                                }}
                                disabled={verificandoStatusId === req.id}
                                title="Verificar na Omie se esta remessa já foi faturada"
                              >
                                <RefreshCw size={11} className={verificandoStatusId === req.id ? styles['girando'] : ''} />
                              </button>
                            )}
                          </span>
                        )}
                        {req.remessa_omie?.status === 'erro' && req.status !== 'cancelado' && (
                          <span title={req.remessa_omie.mensagem} style={{ fontSize: '0.72rem', background: 'rgba(239, 68, 68, 0.12)', color: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.25)', padding: '3px 8px', borderRadius: '6px', fontWeight: '700', cursor: 'help' }}>
                            Falha Omie
                          </span>
                        )}
                      </div>
                    </td>
                    <td className={styles['text-right']}>
                      {expandido === req.id ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </td>
                  </tr>

                  {expandido === req.id && (
                    <tr className={styles['row-expandida']}>
                      <td colSpan={podeVerValores ? 8 : 7}>
                        <div className={styles['itens-container']}>
                          <div className={styles['timeline-container']} style={{ flexWrap: 'wrap', gap: '8px' }}>
                            <div className={`${styles['timeline-step']} ${styles['active']}`}>
                              <Calendar size={14} /> Criada: {formatarData(req.dataCriacao)} às {formatarHora(req.dataCriacao)}
                            </div>
                            <div className={`${styles['timeline-connector']} ${styles['active']}`}></div>
                            <div className={`${styles['timeline-step']} ${styles['active']}`}>
                              <Package size={14} /> Separação Concluída
                            </div>
                            <div className={`${styles['timeline-connector']} ${styles['active']}`}></div>
                            <div className={`${styles['timeline-step']} ${styles['active']}`}>
                              <User size={14} /> Entregue por {req.entregador || 'Almoxarife'}
                            </div>
                            {(req.departamento || req.centroCusto || req.setor) && (
                              <>
                                <div className={`${styles['timeline-connector']} ${styles['active']}`}></div>
                                <div className={`${styles['timeline-step']} ${styles['active']}`} style={{ color: 'var(--cor-destaque)', fontWeight: 'bold' }} title="Centro de Custo / Departamento">
                                  <Building2 size={14} color="var(--cor-destaque)" /> Depto: {req.departamento || req.centroCusto || req.setor}
                                </div>
                              </>
                            )}
                            {(req.nomeProjeto || req.projeto) && (
                              <>
                                <div className={`${styles['timeline-connector']} ${styles['active']}`}></div>
                                <div className={`${styles['timeline-step']} ${styles['active']}`} style={{ color: 'var(--cor-texto-principal)' }} title={req.nomeProjeto || req.projeto}>
                                  <FolderKanban size={14} color="var(--cor-destaque)" /> {req.nomeProjeto || req.projeto}
                                </div>
                              </>
                            )}
                            <div className={`${styles['timeline-connector']} ${styles['active']}`}></div>
                            {req.remessa_omie?.nCodRem ? (
                              <div
                                className={`${styles['timeline-step']} ${styles['active']}`}
                                style={{ color: req.status === 'cancelado' ? '#ef4444' : (req.remessa_omie.concluida ? '#10b981' : '#f59e0b'), fontWeight: 'bold', display: 'flex', alignItems: 'center' }}
                                title={req.remessa_omie.numeroRemessa ? `Número Remessa: ${req.remessa_omie.numeroRemessa} (ID Interno: ${req.remessa_omie.nCodRem})` : `ID Omie: ${req.remessa_omie.nCodRem}`}
                              >
                                <CheckCircle2 size={14} /> Omie: Remessa #{formatarNumeroOmie(req.remessa_omie)} ({req.status === 'cancelado' ? 'Cancelada' : (req.remessa_omie.concluida ? 'Concluída' : 'Pendente no ERP')})
                                {req.status !== 'cancelado' && !req.remessa_omie.concluida && (
                                  <button
                                    type="button"
                                    className={styles['btn-timeline-sync']}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      verificarStatusOmie(req.id);
                                    }}
                                    disabled={verificandoStatusId === req.id}
                                    title="Consultar status desta remessa na Omie agora"
                                  >
                                    <RefreshCw size={12} className={verificandoStatusId === req.id ? styles['girando'] : ''} />
                                    {verificandoStatusId === req.id ? 'Consultando...' : 'Verificar Status Omie'}
                                  </button>
                                )}
                              </div>
                            ) : req.remessa_omie?.status === 'erro' ? (
                              <div className={`${styles['timeline-step']}`} style={{ color: '#ef4444', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <AlertCircle size={14} />
                                <span title={req.remessa_omie.mensagem}>Omie: {req.remessa_omie.mensagem?.substring(0, 40)}...</span>
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); reenviarRemessa(req.id); }}
                                  disabled={processandoReenvio === req.id}
                                  style={{
                                    background: 'var(--cor-destaque)',
                                    color: '#fff',
                                    border: 'none',
                                    borderRadius: '4px',
                                    padding: '2px 8px',
                                    fontSize: '0.72rem',
                                    cursor: 'pointer',
                                    fontWeight: 'bold'
                                  }}
                                >
                                  {processandoReenvio === req.id ? 'Reenviando...' : 'Reenviar Omie'}
                                </button>
                              </div>
                            ) : (
                              <div className={`${styles['timeline-step']}`} style={{ color: '#6b7280' }}>
                                <RefreshCw size={14} /> Omie: Aguardando Sincronização
                              </div>
                            )}
                            {req.status === 'cancelado' && (
                              <>
                                <div className={`${styles['timeline-connector']} ${styles['cancelado']}`}></div>
                                <div className={`${styles['timeline-step']} ${styles['cancelado']}`}>
                                  <AlertCircle size={14} /> Cancelada em {formatarData(req.dataCancelamento)} {req.motivoCancelamento ? `(${req.motivoCancelamento})` : ''}
                                </div>
                              </>
                            )}
                            {req.observacao && req.observacao.trim() && (
                              <>
                                <div className={`${styles['timeline-connector']} ${styles['active']}`}></div>
                                <div className={`${styles['timeline-step']} ${styles['active']}`} style={{ color: 'var(--cor-texto-principal)' }} title="Observação registrada pelo usuário">
                                  <MessageSquare size={14} color="var(--cor-destaque)" />
                                  <span><strong>Obs:</strong> {req.observacao}</span>
                                </div>
                              </>
                            )}
                          </div>
                          <div className={styles['itens-container-header']}>
                            <h4>Itens Retirados</h4>
                            <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                              {req.status !== 'cancelado' && !req.remessa_omie?.concluida && (
                                <button
                                  type="button"
                                  className={styles['btn-cancelar-req']}
                                  onClick={(e) => { e.stopPropagation(); cancelarRequisicao(req); }}
                                  disabled={processandoCancelamento === req.id}
                                  title="Cancelar toda a requisição e anular a remessa pendente na Omie com estorno do estoque"
                                >
                                  <AlertCircle size={14} />
                                  {processandoCancelamento === req.id ? 'Cancelando...' : 'Cancelar Requisição'}
                                </button>
                              )}
                              <button
                                className={styles['btn-imprimir']}
                                onClick={(e) => { e.stopPropagation(); exportarParaExcel(req); }}
                                title="Baixar lista em formato Excel (.csv)"
                              >
                                <Download size={14} />
                                Baixar Planilha
                              </button>
                              <button
                                className={styles['btn-imprimir']}
                                onClick={(e) => { e.stopPropagation(); imprimirNota(req); }}
                                title="Imprimir Comprovante (PDF/Papel)"
                              >
                                <Printer size={14} />
                                Imprimir Comprovante
                              </button>
                            </div>
                          </div>
                          <table className={styles['itens-table']}>
                            <thead>
                              <tr>
                                <th>Código</th>
                                <th>Descrição do Produto</th>
                                <th>Local de Saída</th>
                                <th style={{ textAlign: 'center' }}>Quantidade Entregue</th>
                                {podeVerValores && <th style={{ textAlign: 'right' }}>Valor Unit.</th>}
                                {podeVerValores && <th style={{ textAlign: 'right' }}>Subtotal</th>}
                                <th style={{ textAlign: 'center' }}>Ações</th>
                              </tr>
                            </thead>
                            <tbody>
                              {req.itens?.map((item, idx) => {
                                const entregue = item.quantidade_entregue ?? item.quantidade;
                                const pedida = item.quantidade;
                                const devolvido = item.devolvido || 0;
                                const disponivelParaDevolucao = entregue - devolvido;
                                const vUnit = Number(item.valor_unitario || item.valorUnitario || 0);
                                const subtotal = Number(entregue) * vUnit;
                                const localItem = item.localEstoque || req.localEstoque || req.local_estoque || '01 - Almoxarifado';

                                return (
                                  <tr key={idx}>
                                    <td style={{ fontFamily: 'monospace', fontWeight: 'bold' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <span>{item.codigo}</span>
                                        {renderBadgeUnidade(item.unidade)}
                                      </div>
                                    </td>
                                    <td>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                        <span style={{ fontWeight: '500' }}>{decodificarTexto(item.descricao)}</span>
                                        {entregue < pedida && (
                                          <span style={{ fontSize: '0.75rem', color: '#f59e0b', background: 'rgba(245, 158, 11, 0.15)', border: '1px solid rgba(245, 158, 11, 0.3)', padding: '2px 6px', borderRadius: 4, fontWeight: '600' }}>
                                            Entrega Parcial (Pediu {formatarQuantidadeComUnidade(pedida, item.unidade)})
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td style={{ whiteSpace: 'nowrap' }}>
                                      <span className={styles['badge-local-estoque']} title={`Local de saída do material: ${localItem}`}>
                                        <MapPin size={12} color="var(--cor-destaque)" />
                                        <span>{localItem}</span>
                                      </span>
                                    </td>
                                    <td style={{ textAlign: 'center', fontWeight: 'bold', whiteSpace: 'nowrap' }}>
                                      {formatarQuantidadeComUnidade(entregue, item.unidade)} {devolvido > 0 ? <span style={{ color: '#ef4444', fontSize: '0.85rem' }}>(-{formatarQuantidadeComUnidade(devolvido, item.unidade)} dev)</span> : ''}
                                    </td>
                                    {podeVerValores && (
                                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap', color: 'var(--cor-texto-secundario)', fontSize: '0.88rem', fontFamily: 'monospace', paddingRight: '20px' }}>
                                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(vUnit)}
                                      </td>
                                    )}
                                    {podeVerValores && (
                                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 'bold', color: 'var(--cor-destaque)', fontSize: '0.88rem', fontFamily: 'monospace', paddingRight: '28px' }}>
                                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(subtotal)}
                                      </td>
                                    )}
                                    <td style={{ textAlign: 'center', whiteSpace: 'nowrap', paddingLeft: '16px', minWidth: '150px' }}>
                                      {req.status === 'cancelado' ? (
                                        <span style={{ fontSize: '0.8rem', color: '#ef4444', fontWeight: '600' }}>Cancelado / Estornado</span>
                                      ) : disponivelParaDevolucao > 0 ? (
                                        <button
                                          className={`${styles['btn-devolver-item']} ${(req.remessa_omie?.nCodRem && !req.remessa_omie?.concluida) ? styles['bloqueado'] : ''}`}
                                          onClick={(e) => { e.stopPropagation(); registrarDevolucao(req, item.codigo, disponivelParaDevolucao); }}
                                          disabled={processandoDevolucao}
                                          title={
                                            (req.remessa_omie?.nCodRem && !req.remessa_omie?.concluida)
                                              ? 'A remessa Omie precisa ser Concluída antes de registrar devoluções parciais. Para devolver tudo, use Cancelar Requisição.'
                                              : 'Devolver peças ao estoque físico e registrar estorno'
                                          }
                                        >
                                          <RotateCcw size={13} />
                                          Devolver Peça
                                        </button>
                                      ) : (
                                        <span style={{ fontSize: '0.8rem', color: 'var(--cor-texto-secundario)' }}>Devolvido Total</span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default RelatorioRequisicoes;
