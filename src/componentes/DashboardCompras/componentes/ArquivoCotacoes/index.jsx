import React, { useState, useEffect } from 'react';
import {
  Archive,
  CheckCircle2,
  XCircle,
  Search,
  Calendar,
  User,
  Loader2,
  Eye,
  X,
  Building2,
  FileText,
  Hash,
  Layers,
  ChevronRight,
  Printer,
  FileCheck
} from 'lucide-react';
import styles from './ArquivoCotacoes.module.css';
import { imprimirParecerCotacao } from '../../../../utils/impressaoParecerCotacao';
import useFiltroCompras from '../../../../hooks/useFiltroCompras';

const ArquivoCotacoes = ({ filtros, onAtualizarContadores }) => {
  const [cotacoes, setCotacoes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [abaAtiva, setAbaAtiva] = useState('SALVO_USUARIO'); // 'SALVO_USUARIO' | 'APROVADA' | 'REJEITADA'
  const [busca, setBusca] = useState('');
  const [cotacaoModal, setCotacaoModal] = useState(null);
  const [assinaturaOficial, setAssinaturaOficial] = useState(null);

  const fetchCotacoes = async () => {
    try {
      setLoading(true);
      const [response, resAssinatura] = await Promise.all([
        fetch('/api/cotacoes-arquivadas'),
        fetch('/api/diretoria/assinatura')
      ]);

      if (response.ok) {
        const data = await response.json();
        setCotacoes(data);
      }
      if (resAssinatura.ok) {
        const dataAss = await resAssinatura.json();
        if (dataAss && dataAss.assinatura) {
          setAssinaturaOficial(dataAss);
          try {
            localStorage.setItem('assinatura_diretoria', dataAss.assinatura);
            if (dataAss.nome) localStorage.setItem('nome_diretor_aprovador', dataAss.nome);
          } catch (_) {}
        }
      }
    } catch (error) {
      console.error('Erro ao buscar cotações arquivadas:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCotacoes();
  }, []);

  // Fechar modal com a tecla Escape
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setCotacaoModal(null);
      }
    };
    if (cotacaoModal) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [cotacaoModal]);

  const formatarData = (dataStr) => {
    if (!dataStr) return '-';
    try {
      return new Date(dataStr).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return dataStr;
    }
  };

  const formatarReqCurto = (id) => {
    if (!id) return 'S/N';
    const str = String(id).trim();
    return str.length > 6 ? str.slice(-6) : str;
  };

  const formatarTituloCotacao = (titulo) => {
    if (!titulo) return '';
    // Substitui números de requisição longos (7+ dígitos) pelo sufixo de 6 dígitos
    return String(titulo).replace(/(#|Req\.?\s*#?|Requisição\s*#?)(\d{7,})/gi, (match, prefix, num) => {
      return `${prefix}${num.slice(-6)}`;
    });
  };

  const handleAbrirParecer = (cotacao) => {
    if (!cotacao) return;
    const info = cotacao.dados_json || {};
    let reqParaImprimir = info.requisicao_snapshot;

    const assinaturaFinal = info.assinatura_diretoria 
      || (reqParaImprimir && reqParaImprimir.assinatura_diretoria)
      || assinaturaOficial?.assinatura 
      || (typeof localStorage !== 'undefined' ? localStorage.getItem('assinatura_diretoria') : null);
    const nomeDiretorFinal = info.diretor_aprovador 
      || (reqParaImprimir && reqParaImprimir.diretor_aprovador)
      || assinaturaOficial?.nome 
      || (typeof localStorage !== 'undefined' ? localStorage.getItem('nome_diretor_aprovador') : '') 
      || 'Kazunori Yamaguchi';

    const pedidosOmie = info.pedidos_omie || (reqParaImprimir && reqParaImprimir.pedidos_omie) || [];

    if (!reqParaImprimir) {
      reqParaImprimir = {
        id: cotacao.requisicao_id,
        numero_requisicao: formatarReqCurto(cotacao.requisicao_id),
        protocolo: `REQ #${formatarReqCurto(cotacao.requisicao_id)}`,
        status_aprovacao_diretoria: 'AUTORIZADO',
        assinatura_diretoria: assinaturaFinal,
        diretor_aprovador: nomeDiretorFinal,
        data_aprovacao_diretoria: info.data_aprovacao_diretoria || cotacao.criado_em,
        pedidos_omie: pedidosOmie,
        itens: (info.tabela || []).map((row, idx) => ({
          id: `item-${idx}`,
          codigo: `PRD-${idx + 1}`,
          descricao: row[1] || 'Item cotado',
          quantidade: parseFloat(String(row[2] || '1').replace(/[^\d.,]/g, '').replace(',', '.')) || 1,
          unidade: 'UN',
          cotacoes: [
            {
              id: `cot-${idx}`,
              fornecedorId: '1',
              fornecedorNome: row[0] || cotacao.fornecedor_nome || 'Fornecedor',
              valorUnitario: parseFloat(String(row[3] || '0').replace(/[^\d.,]/g, '').replace(',', '.')) || 0
            }
          ]
        }))
      };
    } else {
      reqParaImprimir = {
        ...reqParaImprimir,
        pedidos_omie: pedidosOmie,
        assinatura_diretoria: reqParaImprimir.assinatura_diretoria || assinaturaFinal,
        diretor_aprovador: reqParaImprimir.diretor_aprovador || nomeDiretorFinal
      };
    }

    // Mapear vencedoresItem explicitamente se houver info.vencedores ou derivando de pedidos_omie / info.tabela
    let vencedoresFinais = info.vencedores || reqParaImprimir.vencedores || {};

    if (Array.isArray(reqParaImprimir.itens)) {
      const mapaResolvido = { ...vencedoresFinais };
      reqParaImprimir.itens.forEach((item, idx) => {
        if (mapaResolvido[item.id]) return;
        if (!item.cotacoes || item.cotacoes.length === 0) return;

        // 1. Tentar achar cotação que bate com algum fornecedor de pedidosOmie
        const cotOmie = item.cotacoes.find(c => 
          pedidosOmie.some(p => {
            const fornP = (p.fornecedorNome || p.razao_social || p.nome_fantasia || '').toLowerCase().trim();
            const fornC = (c.fornecedorNome || c.razao_social || '').toLowerCase().trim();
            return fornP && fornC && (fornP.includes(fornC) || fornC.includes(fornP));
          })
        );
        if (cotOmie) {
          mapaResolvido[item.id] = cotOmie.id;
          return;
        }

        // 2. Tentar achar cotação que bate com a linha correspondente de info.tabela
        if (Array.isArray(info.tabela) && info.tabela[idx]) {
          const rowForn = String(info.tabela[idx][0] || '').toLowerCase().trim();
          const cotTab = item.cotacoes.find(c => {
            const fornC = (c.fornecedorNome || c.razao_social || '').toLowerCase().trim();
            return rowForn && fornC && (rowForn.includes(fornC) || fornC.includes(rowForn));
          });
          if (cotTab) {
            mapaResolvido[item.id] = cotTab.id;
          }
        }
      });
      vencedoresFinais = mapaResolvido;
    }

    imprimirParecerCotacao(reqParaImprimir, {
      assinatura: assinaturaFinal,
      nomeDiretor: nomeDiretorFinal,
      pedidos_omie: pedidosOmie,
      vencedoresItem: vencedoresFinais
    });
  };

  const cotacoesDaAba = React.useMemo(() => {
    return cotacoes.filter(c => c.tipo_arquivamento === abaAtiva);
  }, [cotacoes, abaAtiva]);

  const cotacoesPorFiltroCompras = useFiltroCompras(cotacoesDaAba, filtros, onAtualizarContadores);

  const cotacoesFiltradas = React.useMemo(() => {
    return cotacoesPorFiltroCompras.filter(c => {
      if (!busca) return true;
      const termo = busca.toLowerCase();
      const info = c.dados_json || {};
      const titulo = (info.titulo || '').toLowerCase();
      return (
        String(c.requisicao_id).toLowerCase().includes(termo) ||
        (c.fornecedor_nome && c.fornecedor_nome.toLowerCase().includes(termo)) ||
        (c.usuario_salvamento && c.usuario_salvamento.toLowerCase().includes(termo)) ||
        titulo.includes(termo)
      );
    });
  }, [cotacoesPorFiltroCompras, busca]);

  const totalSalvas = cotacoes.filter(c => c.tipo_arquivamento === 'SALVO_USUARIO').length;
  const totalAprovadas = cotacoes.filter(c => c.tipo_arquivamento === 'APROVADA').length;
  const totalRejeitadas = cotacoes.filter(c => c.tipo_arquivamento === 'REJEITADA').length;

  return (
    <div className={styles.container}>
      {/* Header Principal */}
      <header className={styles.header}>
        <div className={styles.headerTitle}>
          <div className={styles.iconWrapper}>
            <Archive size={26} color="var(--cor-destaque)" />
          </div>
          <div>
            <h1 className={styles.title}>Arquivo de Cotações</h1>
            <p className={styles.subtitle}>Histórico e biblioteca de orçamentos e cotações arquivadas</p>
          </div>
        </div>

        <div className={styles.searchBox}>
          <Search size={18} color="var(--cor-texto-secundario)" />
          <input
            type="text"
            placeholder="Buscar por Req ID, Fornecedor ou Responsável..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          {busca && (
            <button
              className={styles.clearSearchBtn}
              onClick={() => setBusca('')}
              title="Limpar busca"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </header>

      {/* Abas de Navegação */}
      <div className={styles.tabs}>
        <button
          className={`${styles.tabBtn} ${abaAtiva === 'SALVO_USUARIO' ? styles.activeTab : ''}`}
          onClick={() => setAbaAtiva('SALVO_USUARIO')}
        >
          <Archive size={17} />
          <span>Salvas pelo Usuário</span>
          <span className={styles.tabBadge}>{totalSalvas}</span>
        </button>
        <button
          className={`${styles.tabBtn} ${abaAtiva === 'APROVADA' ? styles.activeTab : ''}`}
          onClick={() => setAbaAtiva('APROVADA')}
        >
          <CheckCircle2 size={17} />
          <span>Cotações Aprovadas</span>
          <span className={styles.tabBadge}>{totalAprovadas}</span>
        </button>
        <button
          className={`${styles.tabBtn} ${abaAtiva === 'REJEITADA' ? styles.activeTab : ''}`}
          onClick={() => setAbaAtiva('REJEITADA')}
        >
          <XCircle size={17} />
          <span>Cotações Rejeitadas</span>
          <span className={styles.tabBadge}>{totalRejeitadas}</span>
        </button>
      </div>

      {/* Conteúdo Principal em Lista */}
      <div className={styles.content}>
        {loading ? (
          <div className={styles.loadingState}>
            <Loader2 size={34} className={styles.spinner} color="var(--cor-destaque)" />
            <p>Carregando histórico de cotações...</p>
          </div>
        ) : cotacoesFiltradas.length === 0 ? (
          <div className={styles.emptyState}>
            <Archive size={46} color="var(--cor-texto-secundario)" style={{ opacity: 0.4, marginBottom: '14px' }} />
            <h3>Nenhuma cotação encontrada</h3>
            <p>
              {busca
                ? 'Nenhum resultado corresponde aos filtros de busca informados.'
                : 'Não há cotações arquivadas nesta categoria para os filtros de origem e data selecionados.'}
            </p>
          </div>
        ) : (
          <div className={styles.tabelaWrapper}>
            <table className={styles.tabela}>
              <thead>
                <tr>
                  <th style={{ width: '100px' }}>Requisição</th>
                  <th>Fornecedor / Título</th>
                  <th style={{ width: '180px' }}>Data Arquivo</th>
                  <th style={{ width: '180px' }}>Salvo Por</th>
                  <th style={{ width: '120px', textAlign: 'center' }}>Qtd. Itens</th>
                  <th style={{ width: '140px', textAlign: 'center' }}>Ações</th>
                </tr>
              </thead>
              <tbody>
                {cotacoesFiltradas.map((cotacao) => {
                  const info = cotacao.dados_json || {};
                  const qtdItens = Array.isArray(info.tabela) ? info.tabela.length : 0;
                  const tituloExibicao = info.titulo || cotacao.fornecedor_nome || 'Múltiplos Fornecedores';

                  return (
                    <tr
                      key={cotacao.id}
                      className={styles.tabelaLinha}
                      onClick={() => setCotacaoModal(cotacao)}
                      title="Clique para abrir detalhes da cotação"
                    >
                      <td>
                        <span className={styles.reqBadge} title={`Requisição Completa: #${cotacao.requisicao_id}`}>
                          #{formatarReqCurto(cotacao.requisicao_id)}
                        </span>
                      </td>
                      <td>
                        <div className={styles.fornecedorInfo}>
                          <Building2 size={16} className={styles.fornecedorIcon} />
                          <div className={styles.fornecedorTextos}>
                            <strong className={styles.fornecedorNomePrincipal}>{formatarTituloCotacao(tituloExibicao)}</strong>
                            {cotacao.fornecedor_nome && info.titulo && cotacao.fornecedor_nome !== info.titulo && (
                              <span className={styles.fornecedorSub}>{cotacao.fornecedor_nome}</span>
                            )}
                            {cotacao.tipo_arquivamento === 'REJEITADA' && info.motivo && (
                              <span className={styles.motivoRejeicaoLinha}>
                                Motivo: "{info.motivo}"
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className={styles.metaCell}>
                          <Calendar size={14} />
                          <span>{formatarData(cotacao.criado_em)}</span>
                        </div>
                      </td>
                      <td>
                        <div className={styles.metaCell}>
                          {cotacao.tipo_arquivamento === 'APROVADA' ? (
                            <div className={styles.aprovadorBadge} title="Homologado digitalmente pela Diretoria">
                              <CheckCircle2 size={13} color="var(--cor-sucesso)" />
                              <span>{info.diretor_aprovador || 'Kazunori Yamaguchi'}</span>
                            </div>
                          ) : cotacao.tipo_arquivamento === 'REJEITADA' ? (
                            <div className={styles.rejeitadoBadge} title={`Recusado pela Diretoria: ${info.motivo || 'Sem justificativa'}`}>
                              <XCircle size={13} color="var(--cor-erro)" />
                              <span>{info.diretor || cotacao.usuario_salvamento || 'Diretoria'}</span>
                            </div>
                          ) : (
                            <>
                              <User size={14} />
                              <span>{cotacao.usuario_salvamento || 'Sistema'}</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span className={styles.itensBadge}>
                          <Layers size={13} />
                          {qtdItens} {qtdItens === 1 ? 'item' : 'itens'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <div className={styles.acoesContainer} onClick={(e) => e.stopPropagation()}>
                          {cotacao.tipo_arquivamento === 'APROVADA' && (
                            <button
                              className={styles.btnImprimirDireto}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleAbrirParecer(cotacao);
                              }}
                              title="Imprimir Parecer Oficial Homologado"
                            >
                              <Printer size={15} />
                              <span>Parecer</span>
                            </button>
                          )}
                          <button
                            className={styles.btnVerDetalhes}
                            onClick={() => setCotacaoModal(cotacao)}
                            title="Visualizar Detalhes"
                          >
                            <Eye size={15} />
                            <span>Visualizar</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal de Detalhes da Cotação */}
      {cotacaoModal && (
        <div className={styles.modalOverlay} onClick={() => setCotacaoModal(null)}>
          <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
            {/* Modal Header */}
            <div className={styles.modalHeader}>
              <div className={styles.modalHeaderTitle}>
                <div className={styles.modalIconWrap}>
                  {cotacaoModal.tipo_arquivamento === 'APROVADA' ? (
                    <CheckCircle2 size={24} color="var(--cor-sucesso)" />
                  ) : cotacaoModal.tipo_arquivamento === 'REJEITADA' ? (
                    <XCircle size={24} color="var(--cor-erro)" />
                  ) : (
                    <Archive size={24} color="var(--cor-destaque)" />
                  )}
                </div>
                <div>
                  <h2>
                    {formatarTituloCotacao(cotacaoModal.dados_json?.titulo || cotacaoModal.fornecedor_nome || 'Detalhes da Cotação')}
                  </h2>
                  <div className={styles.modalHeaderSub}>
                    <span className={styles.reqBadge} title={`Requisição Completa: #${cotacaoModal.requisicao_id}`}>
                      Req. #{formatarReqCurto(cotacaoModal.requisicao_id)}
                    </span>
                    <span className={styles.arquivoIdBadge}>ID Arquivo: #{cotacaoModal.id}</span>
                    <span className={
                      cotacaoModal.tipo_arquivamento === 'APROVADA' 
                        ? styles.tagAprovada 
                        : cotacaoModal.tipo_arquivamento === 'REJEITADA' 
                          ? styles.tagRejeitada 
                          : styles.tagSalva
                    }>
                      {cotacaoModal.tipo_arquivamento === 'APROVADA' 
                        ? 'Cotação Aprovada' 
                        : cotacaoModal.tipo_arquivamento === 'REJEITADA' 
                          ? 'Cotação Rejeitada' 
                          : 'Salvo pelo Usuário'}
                    </span>
                  </div>
                </div>
              </div>
              <button
                className={styles.closeBtn}
                onClick={() => setCotacaoModal(null)}
                title="Fechar modal (ESC)"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Body */}
            <div className={styles.modalBody}>
              {/* Alerta Destacado se Cotação Rejeitada */}
              {cotacaoModal.tipo_arquivamento === 'REJEITADA' && (
                <div className={styles.alertaRejeicaoModal}>
                  <div className={styles.alertaRejeicaoModalTitulo}>
                    <XCircle size={18} />
                    <span>Recusada pela Diretoria Executiva</span>
                  </div>
                  <div className={styles.alertaRejeicaoModalTexto}>
                    <strong>Motivo da Recusa:</strong> "{cotacaoModal.dados_json?.motivo || cotacaoModal.texto_original_pdf || 'Sem justificativa informada'}"
                  </div>
                  <div className={styles.alertaRejeicaoModalSub}>
                    Deliberado por <strong>{cotacaoModal.dados_json?.diretor || cotacaoModal.usuario_salvamento || 'Diretoria Executiva'}</strong> em {formatarData(cotacaoModal.dados_json?.data || cotacaoModal.criado_em)}
                  </div>
                </div>
              )}

              {/* Metadados em Faixa */}
              <div className={styles.metaCardsGrid}>
                <div className={styles.metaCard}>
                  <span className={styles.metaLabel}>Fornecedor Principal</span>
                  <div className={styles.metaValor}>
                    <Building2 size={16} />
                    <span>{cotacaoModal.fornecedor_nome || 'Múltiplos Fornecedores'}</span>
                  </div>
                </div>
                <div className={styles.metaCard}>
                  <span className={styles.metaLabel}>Data do Arquivamento</span>
                  <div className={styles.metaValor}>
                    <Calendar size={16} />
                    <span>{formatarData(cotacaoModal.criado_em)}</span>
                  </div>
                </div>
                <div className={styles.metaCard}>
                  <span className={styles.metaLabel}>Salvo por</span>
                  <div className={styles.metaValor}>
                    <User size={16} />
                    <span>{cotacaoModal.usuario_salvamento || 'Sistema'}</span>
                  </div>
                </div>
                <div className={styles.metaCard}>
                  <span className={styles.metaLabel}>Requisição de Compras</span>
                  <div className={styles.metaValor}>
                    <Hash size={16} />
                    <span title={`Requisição Completa: #${cotacaoModal.requisicao_id}`}>
                      #{formatarReqCurto(cotacaoModal.requisicao_id)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Documento Oficial Anexo: Parecer Homologado da Diretoria */}
              {(() => {
                const info = cotacaoModal.dados_json || {};
                const snapshot = info.requisicao_snapshot || {};
                const assinaturaFinal = info.assinatura_diretoria 
                  || snapshot.assinatura_diretoria 
                  || assinaturaOficial?.assinatura 
                  || (typeof localStorage !== 'undefined' ? localStorage.getItem('assinatura_diretoria') : null);
                const nomeDiretorFinal = info.diretor_aprovador 
                  || snapshot.diretor_aprovador 
                  || assinaturaOficial?.nome 
                  || (typeof localStorage !== 'undefined' ? localStorage.getItem('nome_diretor_aprovador') : '')
                  || 'Kazunori Yamaguchi';
                const isHomologado = cotacaoModal.tipo_arquivamento === 'APROVADA' 
                  || !!assinaturaFinal 
                  || info.status_aprovacao_diretoria === 'AUTORIZADO'
                  || snapshot.status_aprovacao_diretoria === 'AUTORIZADO';

                if (!isHomologado) return null;

                return (
                  <div className={styles.anexoHomologacaoCard}>
                    <div className={styles.anexoHomologacaoHeader}>
                      <div className={styles.anexoTituloWrap}>
                        <div className={styles.anexoIconWrap}>
                          <FileCheck size={20} color="var(--cor-sucesso)" />
                        </div>
                        <div>
                          <strong className={styles.anexoTitulo}>Documento Oficial Anexo: Parecer Homologado</strong>
                          <p className={styles.anexoSubtitulo}>Deliberação executiva autorizada e assinada digitalmente</p>
                        </div>
                      </div>
                      <span className={styles.anexoBadgeSucesso}>
                        <CheckCircle2 size={14} /> Homologado Diretoria
                      </span>
                    </div>

                    <div className={styles.anexoHomologacaoBody}>
                      <div className={styles.anexoInfoCol}>
                        <div className={styles.anexoInfoItem}>
                          <span className={styles.anexoInfoLabel}>Aprovador / Titular:</span>
                          <strong className={styles.anexoInfoValor}>
                            {nomeDiretorFinal}
                          </strong>
                          <span className={styles.anexoCargo}>Diretoria Executiva / Presidência</span>
                        </div>

                        <div className={styles.anexoInfoItem}>
                          <span className={styles.anexoInfoLabel}>Data de Homologação:</span>
                          <strong className={styles.anexoInfoValor}>
                            {formatarData(info.data_aprovacao_diretoria || snapshot.data_aprovacao_diretoria || cotacaoModal.criado_em)}
                          </strong>
                        </div>

                        {info.pedidos_omie && info.pedidos_omie.length > 0 && (
                          <div className={styles.anexoInfoItem}>
                            <span className={styles.anexoInfoLabel}>Pedidos Omie Vinculados:</span>
                            <div className={styles.pedidosOmiePills}>
                              {info.pedidos_omie.map((p, idx) => (
                                <span key={idx} className={styles.pedidoOmiePill}>
                                  Pedido #{p.numeroPedido || p.nCodPed}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className={styles.anexoRubricaCol}>
                        <span className={styles.rubricaLabel}>Rubrica Digital Registrada</span>
                        <div className={styles.rubricaBox}>
                          {assinaturaFinal ? (
                            <img
                              src={assinaturaFinal}
                              alt="Rubrica Diretoria"
                              className={styles.rubricaImg}
                            />
                          ) : (
                            <div className={styles.rubricaTexto}>
                              {nomeDiretorFinal}
                            </div>
                          )}
                        </div>
                        <span className={styles.rubricaCert}>Certificado Digital Interno Yamaves</span>
                      </div>
                    </div>

                    <div className={styles.anexoHomologacaoFooter}>
                      <button
                        type="button"
                        className={styles.btnVerParecerAssinado}
                        onClick={() => handleAbrirParecer(cotacaoModal)}
                        title="Visualizar o Parecer de Cotação completo em PDF com formatação timbrada e assinatura"
                      >
                        <Printer size={16} />
                        <span>Visualizar / Imprimir Parecer Oficial Assinado</span>
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Resumo / Parecer / Análise */}
              {cotacaoModal.dados_json?.resumo && (
                <div className={styles.resumoBox}>
                  <div className={styles.resumoHeader}>
                    <FileText size={16} color="var(--cor-destaque)" />
                    <strong>Parecer / Resumo da Cotação</strong>
                  </div>
                  <div className={styles.resumoTexto}>
                    {cotacaoModal.dados_json.resumo}
                  </div>
                </div>
              )}

              {/* Tabela de Produtos */}
              {cotacaoModal.dados_json?.tabela && Array.isArray(cotacaoModal.dados_json.tabela) && cotacaoModal.dados_json.tabela.length > 0 ? (
                <div className={styles.secaoTabelaModal}>
                  <div className={styles.secaoTabelaHeader}>
                    <h3>Itens e Preços Cotados</h3>
                    <span className={styles.itensBadge}>
                      {cotacaoModal.dados_json.tabela.length} {cotacaoModal.dados_json.tabela.length === 1 ? 'item' : 'itens'}
                    </span>
                  </div>

                  <div className={styles.tableWrapperModal}>
                    <table className={styles.tableModal}>
                      <thead>
                        <tr>
                          <th>Fornecedor</th>
                          <th>Produto / Descrição</th>
                          <th style={{ textAlign: 'center' }}>Qtd</th>
                          <th style={{ textAlign: 'right' }}>R$ Unitário</th>
                          <th style={{ textAlign: 'right' }}>Total (R$)</th>
                          {cotacaoModal.dados_json.tabela.some(r => r[5]) && (
                            <th style={{ textAlign: 'center' }}>Prazo / Obs.</th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {cotacaoModal.dados_json.tabela.map((row, idx) => (
                          <tr key={idx}>
                            <td>
                              <strong className={styles.itemFornecedor}>{row[0] || '-'}</strong>
                            </td>
                            <td>{row[1] || '-'}</td>
                            <td style={{ textAlign: 'center' }}>
                              <span className={styles.qtdBadge}>{row[2] || '-'}</span>
                            </td>
                            <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>
                              {row[3] || '-'}
                            </td>
                            <td style={{ textAlign: 'right', fontWeight: '700', color: 'var(--cor-destaque)', fontFamily: 'monospace' }}>
                              {row[4] || '-'}
                            </td>
                            {cotacaoModal.dados_json.tabela.some(r => r[5]) && (
                              <td style={{ textAlign: 'center' }}>{row[5] || '-'}</td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className={styles.tabelaVaziaModal}>
                  <p>Nenhum item tabulado registrado nesta cotação.</p>
                </div>
              )}

              {/* Texto Original do PDF se houver */}
              {cotacaoModal.texto_original_pdf && (
                <details className={styles.pdfOriginalDetails}>
                  <summary className={styles.pdfOriginalSummary}>
                    <FileText size={15} /> Ver Texto Bruto do Arquivo / PDF
                  </summary>
                  <pre className={styles.pdfOriginalConteudo}>
                    {cotacaoModal.texto_original_pdf}
                  </pre>
                </details>
              )}
            </div>

            {/* Modal Footer */}
            <div className={styles.modalFooter}>
              <button
                className={styles.btnFecharModal}
                onClick={() => setCotacaoModal(null)}
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ArquivoCotacoes;
