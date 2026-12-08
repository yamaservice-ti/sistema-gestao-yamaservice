import React, { useState, useEffect, useMemo } from 'react';
import { Check, X, ShieldAlert, Inbox, Clock, CalendarCheck, CalendarX, FileText, ChevronDown, ChevronUp, Search, PenTool, Users, Lock, ShieldCheck } from 'lucide-react';
import styles from './DashboardDiretor.module.css';
import LogoYama from '../../assets/YAMASERVICE.jpeg';
import { AGUARDANDO_DIRETORIA, ATRIBUIDO_TECNICO, REJEITADO_DIRETORIA } from '../../utils/osStatus';
import { calcularBreakdownCotacaoRequisicao } from '../../utils/cotacoesHelper';
import UserInfo from '../UserInfo';
import { criarFiltroPeriodoPadrao, itemNoPeriodo } from './utils/periodoDiretoria';

import HeaderDiretor from './componentes/HeaderDiretor';
import HistoricoDiretor from './componentes/HistoricoDiretor';
import PendenciasDiretor from './componentes/PendenciasDiretor';
import ModalAssinaturaDiretoria from './componentes/ModalAssinaturaDiretoria';
import ConfiguracaoAprovadores from './componentes/ConfiguracaoAprovadores';
import PainelNotificacoesDiretor from './componentes/PainelNotificacoesDiretor';

const isRejeitadoKpi = (req) =>
  req.status === 'REJEITADO' ||
  req.status === REJEITADO_DIRETORIA ||
  req.situacao === REJEITADO_DIRETORIA;

const isAprovadoKpi = (req) =>
  !isRejeitadoKpi(req) &&
  !req.requisicao_cancelada &&
  !req.substituida_por_reabertura;

const DashboardDiretor = () => {
  const [abaAtiva, setAbaAtiva] = useState('pendentes'); // 'pendentes' | 'historico' | 'aprovadores'
  const [requisicoesAguardando, setRequisicoesAguardando] = useState([]);
  const [historico, setHistorico] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalAssinaturaAberto, setModalAssinaturaAberto] = useState(false);
  const [cotacaoAprovando, setCotacaoAprovando] = useState(null);
  const [assinaturaDiretor, setAssinaturaDiretor] = useState(null);
  const [fornecedores, setFornecedores] = useState([]);
  const [carregouUmaVez, setCarregouUmaVez] = useState(false);

  // Informações do usuário logado na sessão ativa
  const usuarioLogadoObj = (() => {
    try {
      return JSON.parse(localStorage.getItem('almoxarifado_user') || '{}');
    } catch (_) {
      return {};
    }
  })();
  const usuarioLogado = (usuarioLogadoObj.nome || usuarioLogadoObj.name || '').trim();
  const usernameLogado = (usuarioLogadoObj.username || usuarioLogadoObj.usuario || '').trim();
  const roleLogado = (usuarioLogadoObj.role || usuarioLogadoObj.cargo || '').trim();

  // Estados de governança e alçadas
  const [isMaster, setIsMaster] = useState(true);
  const [delegadoInfo, setDelegadoInfo] = useState(null);
  const [aprovadoresLista, setAprovadoresLista] = useState([]);
  const [filtroAprovador, setFiltroAprovador] = useState('todos');
  const [filtroPeriodo, setFiltroPeriodo] = useState(() => criarFiltroPeriodoPadrao());

  // Modal de autenticação/senha para aprovação de delegado
  const [modalSenhaAberto, setModalSenhaAberto] = useState(false);
  const [senhaAprovacao, setSenhaAprovacao] = useState('');
  const [senhaErro, setSenhaErro] = useState('');
  const [acaoPendenteObj, setAcaoPendenteObj] = useState(null);
  const [processandoAprovacao, setProcessandoAprovacao] = useState(false);

  const token = localStorage.getItem('almoxarifado_token');
  const authHeaders = {
    'x-usuario-nome': usuarioLogado,
    'x-usuario-username': usernameLogado,
    'x-usuario-role': roleLogado,
    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
  };

  const fetchDados = async (silencioso = false) => {
    try {
      if (!silencioso) setLoading(true);
      const urlHist = '/api/diretoria/historico';

      const [resPend, resHist, resAssinatura, resForn, resAprov] = await Promise.all([
        fetch('/api/diretoria/pendencias', { headers: authHeaders }),
        fetch(urlHist, { headers: authHeaders }),
        fetch('/api/diretoria/assinatura'),
        fetch('/api/fornecedores'),
        fetch('/api/diretoria/aprovadores', { headers: authHeaders })
      ]);

      if (resPend.ok) {
        const dataPend = await resPend.json();
        if (Array.isArray(dataPend)) {
          setRequisicoesAguardando(dataPend);
        } else {
          setRequisicoesAguardando(dataPend.pendencias || []);
          if (dataPend.isMaster !== undefined) setIsMaster(dataPend.isMaster);
          if (dataPend.delegado) {
            setDelegadoInfo(prev => ({ ...(prev || {}), ...dataPend.delegado }));
          }
        }
      }
      if (resHist.ok) {
        const dataHist = await resHist.json();
        if (Array.isArray(dataHist)) {
          setHistorico(dataHist);
        } else {
          setHistorico(dataHist.historico || []);
          if (dataHist.delegado) {
            setDelegadoInfo(prev => ({ ...(prev || {}), ...dataHist.delegado }));
          }
          if (dataHist.isMaster !== undefined) setIsMaster(dataHist.isMaster);
        }
      }
      if (resAssinatura.ok) {
        const dataAss = await resAssinatura.json();
        if (dataAss && dataAss.assinatura) {
          setAssinaturaDiretor(dataAss);
          try {
            localStorage.setItem('assinatura_diretoria', dataAss.assinatura);
            if (dataAss.nome) localStorage.setItem('nome_diretor_aprovador', dataAss.nome);
          } catch (_) {}
        }
      }
      if (resForn && resForn.ok) {
        const dataForn = await resForn.json();
        setFornecedores(Array.isArray(dataForn) ? dataForn : []);
      }
      if (resAprov && resAprov.ok) {
        const dataAprov = await resAprov.json();
        if (dataAprov && Array.isArray(dataAprov.aprovadores)) {
          setAprovadoresLista(dataAprov.aprovadores);
        }
      }
    } catch (error) {
      console.error('Erro ao buscar dados do Diretor:', error);
    } finally {
      setLoading(false);
      setCarregouUmaVez(true);
    }
  };

  useEffect(() => {
    fetchDados();
  }, []);

  const handleAcao = async (codigoOuId, acao, tipoOrigem, senhaDelegadoInformada = null) => {
    const isOS = tipoOrigem === 'ORDEM_SERVICO' || String(codigoOuId).includes('-');

    // Solicitação de alteração/destravamento enviada pelo Compras (cotação já homologada)
    if (acao === 'autorizar_destravamento' || acao === 'negar_destravamento') {
      const decisao = acao === 'autorizar_destravamento' ? 'AUTORIZAR' : 'NEGAR';
      let observacao = '';
      if (decisao === 'NEGAR') {
        observacao = window.prompt('Informe o motivo da negativa da alteração (opcional):');
        if (observacao === null) return;
      } else if (!window.confirm(`Autorizar a alteração da cotação Req. #${codigoOuId}? Ela voltará ao setor de Compras para ajustes e deverá ser reenviada para nova aprovação.`)) {
        return;
      }
      try {
        setProcessandoAprovacao(true);
        const resDestrav = await fetch(`/api/diretoria/compras/${codigoOuId}/deliberar-destravamento`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            decisao,
            observacao,
            diretor: !isMaster ? (delegadoInfo?.nome || usuarioLogado) : (usuarioLogado || assinaturaDiretor?.nome || 'Kazunori Yamaguchi')
          })
        });
        const dataDestrav = await resDestrav.json();
        if (resDestrav.ok) {
          alert(dataDestrav.mensagem || 'Decisão registrada com sucesso.');
          fetchDados();
        } else {
          alert('Erro ao processar a solicitação: ' + (dataDestrav.erro || 'Tente novamente.'));
        }
      } catch (err) {
        console.error('Erro:', err);
        alert('Erro de conexão ao processar a solicitação.');
      } finally {
        setProcessandoAprovacao(false);
      }
      return;
    }

    // Se for aprovador delegado com senha e a ação for aprovar, e ainda não informou a senha no modal:
    if (!isMaster && acao === 'aprovar' && delegadoInfo?.tem_senha && !senhaDelegadoInformada) {
      setAcaoPendenteObj({ codigoOuId, acao, tipoOrigem });
      setSenhaAprovacao('');
      setSenhaErro('');
      setModalSenhaAberto(true);
      return;
    }

    if (acao === 'aprovar' && !isOS) {
      // Se for master e não há assinatura cadastrada na Diretoria, abre o modal de cadastro primeiro
      if (isMaster && !assinaturaDiretor?.assinatura) {
        setCotacaoAprovando({ id: codigoOuId, tipoOrigem });
        setModalAssinaturaAberto(true);
        return;
      }

      // Se for delegado sem assinatura configurada
      if (!isMaster && !(delegadoInfo?.tem_assinatura || delegadoInfo?.assinatura)) {
        alert('Você ainda não possui uma rubrica/assinatura digital cadastrada para sua alçada. Solicite ao Diretor Administrador a configuração do seu perfil.');
        return;
      }

      const nomeAprovador = !isMaster ? (delegadoInfo?.nome || usuarioLogado) : (assinaturaDiretor?.nome || usuarioLogado || 'Kazunori Yamaguchi');
      const confirmar = window.confirm(
        `Autorizar a cotação Req. #${codigoOuId} vinculando a assinatura digital oficial de ${nomeAprovador}?`
      );
      if (!confirmar) return;
    }

    const motivo = acao === 'rejeitar' ? window.prompt('Informe o motivo da rejeição (opcional):') : null;
    if (acao === 'rejeitar' && motivo === null) return;

    try {
      setProcessandoAprovacao(true);
      const url = isOS 
        ? `/api/diretoria/os/${codigoOuId}/autorizar` 
        : `/api/diretoria/compras/${codigoOuId}/autorizar`;

      const res = await fetch(url, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...authHeaders
        },
        body: JSON.stringify({ 
          acao, 
          motivo, 
          diretorNome: !isMaster ? (delegadoInfo?.nome || usuarioLogado) : (usuarioLogado || assinaturaDiretor?.nome || 'Kazunori Yamaguchi'),
          assinatura: !isMaster ? undefined : (assinaturaDiretor?.assinatura || null),
          senhaAprovacao: senhaDelegadoInformada || undefined,
          aprovadorId: delegadoInfo?.id || undefined
        })
      });

      const data = await res.json();
      if (res.ok) {
        alert(acao === 'aprovar' ? 'Homologado e assinado digitalmente com sucesso!' : 'Solicitação rejeitada com sucesso.');
        setModalSenhaAberto(false);
        setAcaoPendenteObj(null);
        setSenhaAprovacao('');
        setSenhaErro('');
        fetchDados();
      } else {
        if (senhaDelegadoInformada) {
          setSenhaErro(data.erro || 'Senha incorreta.');
        } else {
          alert('Erro ao processar deliberação: ' + (data.erro || 'Tente novamente.'));
        }
      }
    } catch (err) {
      console.error('Erro:', err);
      alert('Erro de conexão ao autorizar.');
    } finally {
      setProcessandoAprovacao(false);
    }
  };

  const handleAssinaturaSalva = async (dadosSalvos) => {
    setAssinaturaDiretor(dadosSalvos);
    if (dadosSalvos.cotaçãoParaAprovar) {
      const { id } = dadosSalvos.cotaçãoParaAprovar;
      setCotacaoAprovando(null);

      try {
        const url = `/api/diretoria/compras/${id}/autorizar`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 
            'Content-Type': 'application/json',
            ...authHeaders
          },
          body: JSON.stringify({
            acao: 'aprovar',
            diretorNome: usuarioLogado || dadosSalvos.nome || 'Kazunori Yamaguchi',
            assinatura: dadosSalvos.assinatura
          })
        });

        if (res.ok) {
          alert(`Cotação Req. #${id} autorizada e assinada com sucesso!`);
          fetchDados();
        } else {
          const errData = await res.json();
          alert('Erro ao homologar cotação: ' + (errData.erro || 'Falha no servidor.'));
        }
      } catch (e) {
        console.error('Erro ao aprovar após salvar assinatura:', e);
        alert('Erro de conexão ao autorizar.');
      }
    } else {
      alert('Assinatura oficial da Diretoria cadastrada com sucesso!');
    }
  };

  const historicoNoPeriodo = useMemo(
    () => historico.filter(req => itemNoPeriodo(req, filtroPeriodo)),
    [historico, filtroPeriodo]
  );

  const qtdAprovadosPeriodo = useMemo(
    () => historicoNoPeriodo.filter(isAprovadoKpi).length,
    [historicoNoPeriodo]
  );

  const qtdRejeitadosPeriodo = useMemo(
    () => historicoNoPeriodo.filter(isRejeitadoKpi).length,
    [historicoNoPeriodo]
  );

  const totalAprovadoPeriodo = useMemo(() => {
    return historicoNoPeriodo.reduce((acc, req) => {
      if (!isAprovadoKpi(req)) return acc;
      const valor = req.valorEstimado !== undefined && req.valorEstimado !== null && Number(req.valorEstimado) > 0
        ? Number(req.valorEstimado)
        : calcularBreakdownCotacaoRequisicao(req).totalGeral;
      return acc + valor;
    }, 0);
  }, [historicoNoPeriodo]);

  return (
    <div className={styles.container}>
      <HeaderDiretor 
        isMaster={isMaster}
        delegadoInfo={delegadoInfo}
        qtdAguardando={requisicoesAguardando.length}
        qtdAprovados={qtdAprovadosPeriodo}
        qtdRejeitados={qtdRejeitadosPeriodo}
        totalAprovadoPeriodo={totalAprovadoPeriodo}
        filtroPeriodo={filtroPeriodo}
        onMudarFiltroPeriodo={setFiltroPeriodo}
        acoesExtras={
          <PainelNotificacoesDiretor
            pendencias={requisicoesAguardando}
            carregado={carregouUmaVez}
            onAcao={handleAcao}
            onAtualizar={(silencioso) => fetchDados(silencioso === true)}
            onAbrirPendentes={() => setAbaAtiva('pendentes')}
            usuarioNome={usernameLogado || usuarioLogado}
          />
        }
      />

      {/* TABS STICKY */}
      <div className={styles.tabsWrapper}>
        <div className={styles.tabsHeaderArea}>
          <div className={styles.tabs}>
            <button 
              className={`${styles.tabBtn} ${abaAtiva === 'pendentes' ? styles.tabBtnAtivo : ''}`}
              onClick={() => setAbaAtiva('pendentes')}
            >
              <ShieldAlert size={16} />
              <span>Pendentes</span>
              <span className={`${styles.tabCountBadge} ${requisicoesAguardando.length > 0 ? styles.tabCountBadgeOrange : styles.tabCountBadgeNeutral}`}>
                {requisicoesAguardando.length}
              </span>
            </button>
            <button 
              className={`${styles.tabBtn} ${abaAtiva === 'historico' ? styles.tabBtnAtivo : ''}`}
              onClick={() => setAbaAtiva('historico')}
            >
              <FileText size={16} />
              <span>Histórico</span>
              <span className={`${styles.tabCountBadge} ${styles.tabCountBadgeNeutral}`}>
                {historicoNoPeriodo.length}
              </span>
            </button>
            {isMaster && (
              <button 
                className={`${styles.tabBtn} ${abaAtiva === 'aprovadores' ? styles.tabBtnAtivo : ''}`}
                onClick={() => setAbaAtiva('aprovadores')}
              >
                <Users size={16} />
                <span>Aprovadores</span>
                <span className={`${styles.tabCountBadge} ${styles.tabCountBadgeNeutral}`}>
                  {aprovadoresLista.length}
                </span>
              </button>
            )}
          </div>

          {isMaster && (
            <button 
              type="button"
              className={styles.btnAssinaturaConfig}
              onClick={() => {
                setCotacaoAprovando(null);
                setModalAssinaturaAberto(true);
              }}
              title="Cadastrar ou atualizar assinatura digital da Diretoria"
            >
              <PenTool size={16} />
              <span>Cadastrar Assinatura</span>
              {assinaturaDiretor?.assinatura ? (
                <span className={styles.btnAssinaturaBadge}>Ativa</span>
              ) : (
                <span style={{ fontSize: '0.72rem', color: '#ea580c', fontWeight: 800 }}>Pendente</span>
              )}
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className={styles.loadingBox}>
          <div className={styles.spinner} />
          <span>Carregando alçadas e deliberações da Diretoria...</span>
        </div>
      ) : abaAtiva === 'pendentes' ? (
        <PendenciasDiretor 
          requisicoesAguardando={requisicoesAguardando} 
          onAcao={handleAcao} 
          fornecedores={fornecedores} 
        />
      ) : abaAtiva === 'historico' ? (
        <HistoricoDiretor 
          historico={historico} 
          fornecedores={fornecedores}
          isMaster={isMaster}
          delegado={delegadoInfo}
          aprovadores={aprovadoresLista}
          filtroAprovador={filtroAprovador}
          onMudarFiltroAprovador={(val) => setFiltroAprovador(val)}
          filtroPeriodo={filtroPeriodo}
          onLimparPeriodo={() => setFiltroPeriodo(criarFiltroPeriodoPadrao())}
        />
      ) : (
        <ConfiguracaoAprovadores 
          usuarioLogado={usuarioLogadoObj}
          onAtualizar={() => fetchDados()}
          onAtualizarGeral={() => fetchDados()}
        />
      )}

      {/* MODAL DE ASSINATURA DA DIRETORIA MASTER */}
      <ModalAssinaturaDiretoria 
        isOpen={modalAssinaturaAberto}
        onClose={() => {
          setModalAssinaturaAberto(false);
          setCotacaoAprovando(null);
        }}
        onAssinaturaSalva={handleAssinaturaSalva}
        cotaçãoParaAprovar={cotacaoAprovando}
      />

      {/* MODAL DE SENHA/PIN PARA APROVADOR DELEGADO */}
      {modalSenhaAberto && (
        <div className={styles.modalSenhaOverlay} onClick={() => !processandoAprovacao && setModalSenhaAberto(false)}>
          <div className={styles.modalSenhaCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalSenhaHeader}>
              <h3 className={styles.modalSenhaTitulo}>
                <Lock size={18} style={{ color: 'var(--cor-destaque)' }} />
                <span>Autenticação de Aprovador</span>
              </h3>
              <button 
                type="button" 
                onClick={() => !processandoAprovacao && setModalSenhaAberto(false)}
                style={{ background: 'none', border: 'none', color: 'var(--cor-texto-secundario)', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={(e) => {
              e.preventDefault();
              if (!senhaAprovacao) {
                setSenhaErro('Digite sua senha/PIN de aprovação.');
                return;
              }
              if (acaoPendenteObj) {
                handleAcao(acaoPendenteObj.codigoOuId, acaoPendenteObj.acao, acaoPendenteObj.tipoOrigem, senhaAprovacao);
              }
            }}>
              <div className={styles.modalSenhaBody}>
                <p className={styles.modalSenhaAviso}>
                  Você está autorizando a solicitação <strong>#{acaoPendenteObj?.codigoOuId}</strong>.
                  Para confirmar sua rubrica digital e alçada executiva, digite sua senha de aprovação pessoal:
                </p>
                <input
                  type="password"
                  autoFocus
                  placeholder="Digite sua senha de aprovação"
                  className={styles.modalSenhaInput}
                  value={senhaAprovacao}
                  onChange={(e) => {
                    setSenhaAprovacao(e.target.value);
                    setSenhaErro('');
                  }}
                  disabled={processandoAprovacao}
                />
                {senhaErro && (
                  <div style={{ color: 'var(--cor-erro)', fontSize: '0.8rem', fontWeight: 600 }}>
                    {senhaErro}
                  </div>
                )}
              </div>
              <div className={styles.modalSenhaFooter}>
                <button
                  type="button"
                  onClick={() => setModalSenhaAberto(false)}
                  disabled={processandoAprovacao}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '8px',
                    border: '1px solid var(--cor-borda-cartao)',
                    background: 'var(--cor-fundo-cartao)',
                    color: 'var(--cor-texto-principal)',
                    cursor: 'pointer',
                    fontWeight: 600
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={processandoAprovacao}
                  style={{
                    padding: '8px 18px',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'var(--cor-destaque)',
                    color: '#fff',
                    cursor: 'pointer',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  {processandoAprovacao ? 'Validando...' : 'Confirmar Aprovação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default DashboardDiretor;
