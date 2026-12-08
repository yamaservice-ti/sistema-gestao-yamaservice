import { useState } from 'react';
import {
  Settings,
  X,
  Phone,
  Plus,
  Trash2,
  Check,
  Star,
  Send,
  ExternalLink,
  Edit2,
  UserCheck,
  MessageSquare,
  GitBranch
} from 'lucide-react';
import styles from './ConfiguracaoCompras.module.css';

function formatarTelefoneWhatsapp(valor = '') {
  const digitos = String(valor || '').replace(/\D/g, '');
  const semDdi = digitos.startsWith('55') && digitos.length >= 12 ? digitos.slice(2) : digitos;
  const limpo = semDdi.slice(0, 11);

  if (limpo.length === 0) return '';
  if (limpo.length <= 2) return `(${limpo}`;
  if (limpo.length <= 6) return `(${limpo.slice(0, 2)}) ${limpo.slice(2)}`;
  if (limpo.length <= 10) {
    return `(${limpo.slice(0, 2)}) ${limpo.slice(2, 6)}-${limpo.slice(6)}`;
  }
  return `(${limpo.slice(0, 2)}) ${limpo.slice(2, 7)}-${limpo.slice(7, 11)}`;
}

function normalizarTelefoneParaLink(valor = '') {
  const digitos = String(valor || '').replace(/\D/g, '');
  if (!digitos) return '';
  if (digitos.startsWith('55') && digitos.length >= 12) return digitos;
  return `55${digitos}`;
}

function gerarTextoMensagemDiretoria({
  req,
  totalAprovado,
  breakdown = null,
  fornecedoresNomes = [],
  justificativa = '',
  ehReenvio = false
}) {
  const codigoExibicao = req?.id ? String(req.id).slice(-6) : 'S/N';
  const depto = req?.departamento || req?.setor || 'Geral';
  const solicitante = req?.solicitante || req?.criadoPor || 'Almoxarifado';
  const qtdItens = (req?.itens || []).length;
  const formatBrl = (v) => Number(v || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  });
  const valorFormatado = formatBrl(totalAprovado);
  const fornecedoresTexto =
    fornecedoresNomes.length > 0 ? fornecedoresNomes.join(', ') : 'Conforme Mapa de Cotação';
  const linkSistema = typeof window !== 'undefined' ? `${window.location.origin}/` : '';

  const linhas = [
    ehReenvio
      ? `*REENVIO DE COTACAO PARA APROVACAO DA DIRETORIA*`
      : `*NOVA COTACAO AGUARDANDO APROVACAO DA DIRETORIA*`,
    ``,
    `*Requisicao:* #${codigoExibicao}`,
    `*Departamento:* ${depto}`,
    `*Solicitante:* ${solicitante}`,
    `*Itens Cotados:* ${qtdItens} item(ns)`,
    `*Fornecedor(es) Selecionado(s):* ${fornecedoresTexto}`
  ];

  if (breakdown && (breakdown.totalDescontos > 0 || breakdown.totalImpostos > 0 || breakdown.totalFrete > 0)) {
    if (breakdown.totalDescontos > 0) {
      linhas.push(`*Produtos Brutos:* ${formatBrl(breakdown.totalProdutosBruto)}`);
      linhas.push(`*Descontos Obtidos:* -${formatBrl(breakdown.totalDescontos)}`);
    }
    linhas.push(`*Produtos:* ${formatBrl(breakdown.totalProdutos)}`);
    if (breakdown.totalImpostos > 0) {
      linhas.push(`*Impostos (IPI/ST):* ${formatBrl(breakdown.totalImpostos)}`);
    }
    if (breakdown.totalFrete > 0) {
      linhas.push(`*Frete Destacado:* ${formatBrl(breakdown.totalFrete)}`);
    }
  }

  linhas.push(`*Orçamento Total para Aprovação:* ${valorFormatado}`);

  if (justificativa && String(justificativa).trim()) {
    linhas.push(`*Parecer do Compras:* ${String(justificativa).trim()}`);
  }

  linhas.push(
    ``,
    `Acesse o Painel da Diretoria para analisar e homologar a cotacao:`,
    linkSistema
  );

  return linhas.join('\n');
}

/**
 * Modal de Configuração de Compras (Cadastro de WhatsApp da Diretoria / Aprovadores)
 */
export default function ConfiguracaoCompras({
  aberto,
  onFechar,
  contatos = [],
  onContatosAtualizados
}) {
  const [idEdicao, setIdEdicao] = useState(null);
  const [nome, setNome] = useState('');
  const [cargo, setCargo] = useState('Diretoria Executiva');
  const [whatsapp, setWhatsapp] = useState('');
  const [padrao, setPadrao] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');

  if (!aberto) return null;

  const limparFormulario = () => {
    setIdEdicao(null);
    setNome('');
    setCargo('Diretoria Executiva');
    setWhatsapp('');
    setPadrao(false);
  };

  const handleFecharModal = () => {
    setErro('');
    setSucesso('');
    onFechar();
  };

  const handleEditar = (contato) => {
    setIdEdicao(contato.id);
    setNome(contato.nome || '');
    setCargo(contato.cargo || 'Diretoria Executiva');
    setWhatsapp(formatarTelefoneWhatsapp(contato.whatsapp || ''));
    setPadrao(Boolean(contato.padrao));
    setErro('');
    setSucesso('');
  };

  const handleSalvar = async (e) => {
    e.preventDefault();
    setErro('');
    setSucesso('');

    const digitos = String(whatsapp || '').replace(/\D/g, '');
    if (!nome.trim()) {
      setErro('Informe o nome do Diretor ou Aprovador.');
      return;
    }
    if (digitos.length < 10) {
      setErro('Informe o número de WhatsApp completo com DDD.');
      return;
    }

    setSalvando(true);
    try {
      const resp = await fetch('/api/diretoria/contatos-whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: idEdicao,
          nome: nome.trim(),
          cargo: cargo.trim() || 'Diretoria Executiva',
          whatsapp: digitos,
          padrao: padrao || contatos.length === 0
        })
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.erro || 'Não foi possível salvar o contato.');
      }

      if (onContatosAtualizados && Array.isArray(data.contatos)) {
        onContatosAtualizados(data.contatos);
      }
      setSucesso(idEdicao ? 'Contato atualizado com sucesso.' : 'Contato cadastrado com sucesso.');
      limparFormulario();
    } catch (err) {
      setErro(err.message || 'Erro de conexão ao salvar contato.');
    } finally {
      setSalvando(false);
    }
  };

  const handleDefinirPadrao = async (contato) => {
    setErro('');
    setSucesso('');
    try {
      const resp = await fetch('/api/diretoria/contatos-whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...contato,
          padrao: true
        })
      });
      const data = await resp.json();
      if (resp.ok && onContatosAtualizados && Array.isArray(data.contatos)) {
        onContatosAtualizados(data.contatos);
        setSucesso(`"${contato.nome}" definido como WhatsApp padrão de envio.`);
      }
    } catch (err) {
      setErro(err.message || 'Falha ao definir contato padrão.');
    }
  };

  const handleExcluir = async (contato) => {
    if (!window.confirm(`Deseja remover o WhatsApp de "${contato.nome}"?`)) return;
    setErro('');
    setSucesso('');
    try {
      const resp = await fetch(`/api/diretoria/contatos-whatsapp/${encodeURIComponent(contato.id)}`, {
        method: 'DELETE'
      });
      const data = await resp.json();
      if (resp.ok && onContatosAtualizados && Array.isArray(data.contatos)) {
        onContatosAtualizados(data.contatos);
        if (idEdicao === contato.id) limparFormulario();
      }
    } catch (err) {
      setErro(err.message || 'Falha ao remover contato.');
    }
  };

  return (
    <div className={styles.modalOverlay} onClick={handleFecharModal}>
      <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <div className={styles.headerTitleGroup}>
            <div className={styles.headerIconBox}>
              <Settings size={22} />
            </div>
            <div>
              <h3>Configurações de Compras — WhatsApp da Diretoria</h3>
              <p>Cadastre os números de WhatsApp dos Diretores/Aprovadores para envio de cotações</p>
            </div>
          </div>
          <button type="button" className={styles.btnFecharIcon} onClick={handleFecharModal} title="Fechar">
            <X size={18} />
          </button>
        </div>

        <div className={styles.modalBody}>
          {erro && <div className={styles.alertaErro}>{erro}</div>}
          {sucesso && <div className={styles.alertaSucesso}>{sucesso}</div>}

          <form className={styles.formBox} onSubmit={handleSalvar}>
            <h4 className={styles.formBoxTitle}>
              <Plus size={16} />
              {idEdicao ? 'Editar Contato da Diretoria' : 'Adicionar WhatsApp de Diretor / Aprovador'}
            </h4>

            <div className={styles.formGrid}>
              <div className={styles.fieldGroup}>
                <label>Nome do Diretor / Aprovador</label>
                <input
                  type="text"
                  className={styles.inputPadrao}
                  placeholder="Ex: Dr. Kazunori / Dra. Erika"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                />
              </div>

              <div className={styles.fieldGroup}>
                <label>Cargo / Alçada</label>
                <input
                  type="text"
                  className={styles.inputPadrao}
                  placeholder="Ex: Diretoria Executiva"
                  value={cargo}
                  onChange={(e) => setCargo(e.target.value)}
                />
              </div>

              <div className={styles.fieldGroup}>
                <label>WhatsApp (com DDD)</label>
                <input
                  type="text"
                  className={styles.inputPadrao}
                  placeholder="(91) 99999-9999"
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(formatarTelefoneWhatsapp(e.target.value))}
                />
              </div>
            </div>

            <div className={styles.formActionsRow}>
              <label className={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  checked={padrao}
                  onChange={(e) => setPadrao(e.target.checked)}
                />
                Definir como destinatário padrão ao enviar cotação à Diretoria
              </label>

              <div style={{ display: 'flex', gap: '8px' }}>
                {idEdicao && (
                  <button
                    type="button"
                    className={styles.btnSecundario}
                    onClick={limparFormulario}
                  >
                    Cancelar Edição
                  </button>
                )}
                <button
                  type="submit"
                  className={styles.btnSalvarContato}
                  disabled={salvando}
                >
                  <Check size={16} />
                  {salvando ? 'Salvando...' : idEdicao ? 'Atualizar Contato' : 'Salvar WhatsApp'}
                </button>
              </div>
            </div>
          </form>

          <div className={styles.listaContatosSection}>
            <div className={styles.sectionHeader}>
              <h4>Contatos Cadastrados ({contatos.length})</h4>
            </div>

            {contatos.length === 0 ? (
              <div className={styles.emptyState}>
                Nenhum número de WhatsApp cadastrado ainda. Adicione o contato do Diretor acima para habilitar o envio rápido de cotações com link de aprovação.
              </div>
            ) : (
              <div className={styles.listaContatos}>
                {contatos.map((c) => (
                  <div
                    key={c.id}
                    className={`${styles.contatoItem} ${c.padrao ? styles.contatoItemPadrao : ''}`}
                  >
                    <div className={styles.contatoInfo}>
                      <div className={styles.contatoNomeLinha}>
                        <span className={styles.contatoNome}>{c.nome}</span>
                        <span className={styles.contatoCargo}>{c.cargo || 'Diretoria'}</span>
                        {c.padrao && <span className={styles.badgePadrao}>Padrão</span>}
                      </div>
                      <div className={styles.contatoNumero}>
                        <Phone size={13} />
                        {formatarTelefoneWhatsapp(c.whatsapp)}
                      </div>
                    </div>

                    <div className={styles.contatoAcoes}>
                      {!c.padrao && (
                        <button
                          type="button"
                          className={styles.btnAcaoIcon}
                          onClick={() => handleDefinirPadrao(c)}
                          title="Definir como padrão"
                        >
                          <Star size={13} />
                          Padrão
                        </button>
                      )}
                      <button
                        type="button"
                        className={styles.btnAcaoIcon}
                        onClick={() => handleEditar(c)}
                        title="Editar contato"
                      >
                        <Edit2 size={13} />
                        Editar
                      </button>
                      <button
                        type="button"
                        className={`${styles.btnAcaoIcon} ${styles.btnAcaoPerigo}`}
                        onClick={() => handleExcluir(c)}
                        title="Remover contato"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className={styles.modalFooter}>
          <span style={{ fontSize: '0.8rem', color: 'var(--cor-texto-secundario)' }}>
            Os números ficam salvos no banco de dados para todos os compradores.
          </span>
          <button type="button" className={styles.btnSecundario} onClick={handleFecharModal}>
            Concluir e Fechar
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Modal de Confirmação de Envio à Diretoria com Seleção de WhatsApp e Mensagem com Link
 */
export function ModalEnvioWhatsappDiretoria({
  dadosEnvio,
  contatos = [],
  enviando = false,
  onFechar,
  onAbrirConfiguracoes,
  onConfirmarEnvio
}) {
  const padrao = contatos.find((c) => c.padrao) || contatos[0];
  const idPadrao = padrao ? String(padrao.id) : 'SOMENTE_DASHBOARD';

  const [escolhaManualId, setEscolhaManualId] = useState(null);
  const [mensagemEditada, setMensagemEditada] = useState(null);

  if (!dadosEnvio) return null;

  const {
    req,
    totalAprovado,
    breakdown = null,
    fornecedoresNomes = [],
    justificativa = '',
    itensEnviadosQtd = null,
    itensPendentesDesmembramento = [],
    ehReenvio
  } = dadosEnvio;

  const contatoSelecionadoId =
    escolhaManualId !== null &&
      (escolhaManualId === 'SOMENTE_DASHBOARD' ||
        contatos.some((c) => String(c.id) === String(escolhaManualId)))
      ? escolhaManualId
      : idPadrao;

  const mensagemTexto =
    mensagemEditada !== null
      ? mensagemEditada
      : gerarTextoMensagemDiretoria({
        req,
        totalAprovado,
        breakdown,
        fornecedoresNomes,
        justificativa,
        ehReenvio
      });

  const contatoEscolhido = contatos.find((c) => String(c.id) === String(contatoSelecionadoId));

  const handleConfirmar = () => {
    const contatoFinal = contatoSelecionadoId === 'SOMENTE_DASHBOARD' ? null : contatoEscolhido;
    onConfirmarEnvio({
      contatoWhatsapp: contatoFinal
        ? {
          ...contatoFinal,
          whatsappNormalizado: normalizarTelefoneParaLink(contatoFinal.whatsapp)
        }
        : null,
      mensagemWhatsapp: mensagemTexto
    });
  };

  return (
    <div className={styles.modalOverlay} onClick={onFechar}>
      <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <div className={styles.headerTitleGroup}>
            <div className={styles.headerIconWhatsapp}>
              <Send size={21} />
            </div>
            <div>
              <h3>
                {ehReenvio
                  ? `Reenviar Cotação #${String(req?.id || '').slice(-6)} à Diretoria`
                  : `Enviar Cotação #${String(req?.id || '').slice(-6)} para Aprovação da Diretoria`}
              </h3>
              <p>
                A cotação será enviada ao Painel da Diretoria e você pode notificar o Diretor via WhatsApp com o link direto
              </p>
            </div>
          </div>
          <button type="button" className={styles.btnFecharIcon} onClick={onFechar} title="Fechar">
            <X size={18} />
          </button>
        </div>

        <div className={styles.modalBody}>
          <div className={styles.resumoCotacaoGrid}>
            <div className={styles.resumoItem}>
              <span>Requisição / Setor</span>
              <strong>
                #{String(req?.id || '').slice(-6)} • {req?.departamento || req?.setor || 'Geral'}
              </strong>
            </div>
            <div className={styles.resumoItem}>
              <span>Fornecedor(es) Vencedor(es)</span>
              <strong>
                {fornecedoresNomes.length > 0 ? fornecedoresNomes.join(', ') : 'Selecionados no Mapa'}
              </strong>
            </div>
            <div className={styles.resumoItem}>
              <span>Valor Total p/ Homologação</span>
              <strong className={styles.resumoValorDestaque}>
                {Number(totalAprovado || 0).toLocaleString('pt-BR', {
                  style: 'currency',
                  currency: 'BRL'
                })}
              </strong>
              {breakdown && (breakdown.totalDescontos > 0 || breakdown.totalImpostos > 0 || breakdown.totalFrete > 0) && (
                <div style={{ fontSize: '0.73rem', color: 'var(--cor-texto-secundario)', marginTop: '3px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {breakdown.totalDescontos > 0 && (
                    <span style={{ color: 'var(--cor-sucesso)', fontWeight: 700 }}>
                      Desc: -{Number(breakdown.totalDescontos).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                    </span>
                  )}
                  <span>Prod: {Number(breakdown.totalProdutos || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</span>
                  {breakdown.totalImpostos > 0 && (
                    <span style={{ color: 'var(--cor-destaque)', fontWeight: 700 }}>
                      Imp: {Number(breakdown.totalImpostos).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                    </span>
                  )}
                  {breakdown.totalFrete > 0 && (
                    <span>
                      Frete: {Number(breakdown.totalFrete).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {Array.isArray(itensPendentesDesmembramento) && itensPendentesDesmembramento.length > 0 && (
            <div className={styles.avisoDesmembramentoBox}>
              <div className={styles.avisoDesmembramentoHeader}>
                <GitBranch size={16} />
                <span>
                  Desmembramento Automático: {itensEnviadosQtd ?? ((req?.itens?.length || 0) - itensPendentesDesmembramento.length)} peça(s) indo à Diretoria agora e{' '}
                  <strong>{itensPendentesDesmembramento.length} peça(s) pendente(s)</strong> serão movidas para uma nova requisição em Orçamentos
                </span>
              </div>
              <p className={styles.avisoDesmembramentoSub}>
                As peças abaixo manterão eventuais cotações já preenchidas e ficarão disponíveis imediatamente em Orçamentos para você finalizar depois:
              </p>
              <ul className={styles.avisoDesmembramentoLista}>
                {itensPendentesDesmembramento.slice(0, 6).map((it, i) => (
                  <li key={it.codigo || i}>
                    {it.codigo ? <strong>{it.codigo}</strong> : null} {it.descricao}
                  </li>
                ))}
                {itensPendentesDesmembramento.length > 6 && (
                  <li>+ {itensPendentesDesmembramento.length - 6} outra(s) peça(s)...</li>
                )}
              </ul>
            </div>
          )}

          <div className={styles.listaContatosSection}>
            <div className={styles.sectionHeader}>
              <h4>1. Selecione o WhatsApp do Diretor / Aprovador</h4>
              <button
                type="button"
                className={styles.btnAcaoIcon}
                onClick={onAbrirConfiguracoes}
              >
                <Settings size={13} />
                Gerenciar Números
              </button>
            </div>

            <div className={styles.destinatariosGrid}>
              {contatos.map((c) => {
                const ativo = String(contatoSelecionadoId) === String(c.id);
                return (
                  <label
                    key={c.id}
                    className={`${styles.opcaoDestinatario} ${ativo ? styles.opcaoDestinatarioAtiva : ''}`}
                    onClick={() => setEscolhaManualId(String(c.id))}
                  >
                    <div className={styles.opcaoLeft}>
                      <input
                        type="radio"
                        name="destinatarioWhatsappDiretoria"
                        checked={ativo}
                        onChange={() => setEscolhaManualId(String(c.id))}
                      />
                      <div className={styles.contatoInfo}>
                        <div className={styles.contatoNomeLinha}>
                          <span className={styles.contatoNome}>{c.nome}</span>
                          <span className={styles.contatoCargo}>{c.cargo || 'Diretoria'}</span>
                          {c.padrao && <span className={styles.badgePadrao}>Padrão</span>}
                        </div>
                        <span className={styles.contatoNumero}>
                          <Phone size={12} />
                          {formatarTelefoneWhatsapp(c.whatsapp)}
                        </span>
                      </div>
                    </div>
                    <UserCheck size={18} style={{ color: ativo ? 'var(--cor-sucesso)' : 'var(--cor-texto-secundario)' }} />
                  </label>
                );
              })}

              {contatos.length === 0 && (
                <div className={styles.emptyState}>
                  Nenhum WhatsApp de Diretor cadastrado.{' '}
                  <button
                    type="button"
                    onClick={onAbrirConfiguracoes}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--cor-destaque)',
                      fontWeight: 700,
                      cursor: 'pointer',
                      textDecoration: 'underline'
                    }}
                  >
                    Clique aqui para cadastrar agora
                  </button>
                  .
                </div>
              )}

              <label
                className={`${styles.opcaoDestinatario} ${contatoSelecionadoId === 'SOMENTE_DASHBOARD' ? styles.opcaoDestinatarioAtiva : ''
                  }`}
                onClick={() => setEscolhaManualId('SOMENTE_DASHBOARD')}
              >
                <div className={styles.opcaoLeft}>
                  <input
                    type="radio"
                    name="destinatarioWhatsappDiretoria"
                    checked={contatoSelecionadoId === 'SOMENTE_DASHBOARD'}
                    onChange={() => setEscolhaManualId('SOMENTE_DASHBOARD')}
                  />
                  <div className={styles.contatoInfo}>
                    <span className={styles.contatoNome}>
                      Enviar apenas para o Painel da Diretoria (sem abrir WhatsApp)
                    </span>
                    <span style={{ fontSize: '0.78rem', color: 'var(--cor-texto-secundario)' }}>
                      Registra a cotação aguardando aprovação da diretoria normalmente no sistema
                    </span>
                  </div>
                </div>
              </label>
            </div>
          </div>

          {contatoSelecionadoId !== 'SOMENTE_DASHBOARD' && contatoEscolhido && (
            <div className={styles.fieldGroup}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <MessageSquare size={14} />
                2. Mensagem de Aprovação com Link do Sistema (editável antes de enviar)
              </label>
              <textarea
                className={styles.textareaPadrao}
                value={mensagemTexto}
                onChange={(e) => setMensagemEditada(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className={styles.modalFooter}>
          <button
            type="button"
            className={styles.btnSecundario}
            onClick={onFechar}
            disabled={enviando}
          >
            Cancelar
          </button>

          <button
            type="button"
            className={styles.btnConfirmarWhatsapp}
            onClick={handleConfirmar}
            disabled={enviando}
          >
            {contatoSelecionadoId !== 'SOMENTE_DASHBOARD' && contatoEscolhido ? (
              <>
                <ExternalLink size={16} />
                {enviando
                  ? 'Enviando à Diretoria...'
                  : `Confirmar e Enviar p/ WhatsApp (${contatoEscolhido.nome})`}
              </>
            ) : (
              <>
                <Send size={16} />
                {enviando ? 'Enviando à Diretoria...' : 'Confirmar e Enviar ao Painel da Diretoria'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
