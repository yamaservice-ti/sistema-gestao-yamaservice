import {
  ShoppingCart,
  X,
  User,
  Clock,
  Building2,
  Calendar,
  AlertCircle,
  Tag,
  FileText,
  Info,
  PlusCircle,
  PackagePlus,
  Edit2,
  Send
} from 'lucide-react';
import {
  permiteDecimais,
  sanitizarTextoQuantidade
} from '../../../../../utils/classificadorUnidades';

const ModalConfirmarRequisicaoAlmox = ({
  isOpen,
  onClose,
  usuarioLogadoPadrao,
  solicitante,
  setSolicitante,
  erroSolicitante,
  setErroSolicitante,
  solicitanteInputRef,
  colaboradoresList = [],
  urgencia,
  setUrgencia,
  departamento,
  setDepartamento,
  departamentosList = [],
  sugestaoEntrega,
  setSugestaoEntrega,
  erroSugestaoEntrega,
  setErroSugestaoEntrega,
  sugestaoEntregaInputRef,
  hojeStr,
  categoriaCompra,
  setCategoriaCompra,
  projetoGlobal,
  setProjetoGlobal,
  osList = [],
  projetos = [],
  justificativa,
  setJustificativa,
  itensConfirmacao = [],
  setItensConfirmacao,
  abrirModalCatalogo,
  abrirModalNovoAvulso,
  handleEditarAvulso,
  handleEnviarNecessidade,
  loading,
  getCorSetor,
  styles
}) => {
  if (!isOpen) return null;

  return (
    <div className={styles.modalOverlay}>
      <div className={styles.modalConfirmacaoContent}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--cor-texto-principal)' }}>
            <ShoppingCart size={24} color="var(--cor-destaque)" />
            Confirmar Requisição para Compras
          </h3>
          <button
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', color: 'var(--cor-texto-secundario)', cursor: 'pointer' }}
          >
            <X size={24} />
          </button>
        </div>

        <div className={styles.modalConfirmacaoScroll}>
          {/* LINHA 1: USUÁRIO LOGADO, SOLICITANTE, PRIORIDADE, DEPARTAMENTO E SUGESTÃO DE ENTREGA */}
          <div style={{ display: 'flex', gap: '1.25rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
            <div className={styles.formGroup} style={{ flex: '1 1 200px' }}>
              <label>
                <User size={15} style={{ color: '#3b82f6' }} />
                <span>Criado por (Usuário Logado):</span>
              </label>
              <input
                type="text"
                value={usuarioLogadoPadrao}
                disabled
                readOnly
                style={{ background: 'var(--cor-fundo-sutil)', color: 'var(--cor-texto-principal)', cursor: 'not-allowed', fontWeight: 'bold' }}
              />
            </div>

            <div className={styles.formGroup} style={{ flex: '1.4 1 260px' }}>
              <label>
                <User size={15} style={{ color: 'var(--cor-destaque)' }} />
                <span>Solicitante / Funcionário: *</span>
              </label>
              <input
                ref={solicitanteInputRef}
                type="text"
                list="solicitantes-omie-datalist-almox"
                placeholder="Quem pediu a peça? (Ex: Carlos Mecânico...)"
                value={solicitante}
                onChange={(e) => {
                  setSolicitante(e.target.value);
                  if (e.target.value.trim()) setErroSolicitante(false);
                }}
                onBlur={() => {
                  if (!solicitante.trim()) setErroSolicitante(true);
                }}
                className={erroSolicitante ? styles.inputInvalido : ''}
                autoComplete="off"
                required
              />
              {erroSolicitante && (
                <span className={styles.msgErroCampo}>
                  <AlertCircle size={12} />
                  Campo obrigatório: informe quem solicitou a peça.
                </span>
              )}
              <datalist id="solicitantes-omie-datalist-almox">
                {colaboradoresList.map((c, idx) => (
                  <option key={`sol_${c.codigo}_${idx}`} value={c.nome}>
                    {c.fantasia && c.fantasia !== c.nome ? c.fantasia : ''}
                  </option>
                ))}
              </datalist>
            </div>

            <div className={styles.formGroup} style={{ flex: '1 1 200px' }}>
              <label>
                <Clock size={15} style={{ color: 'var(--cor-destaque)' }} />
                <span>Prioridade / Urgência:</span>
              </label>
              <select
                value={urgencia}
                onChange={(e) => setUrgencia(e.target.value)}
                style={{ fontWeight: 600 }}
              >
                <option value="NORMAL">Normal (Prazo Padrão)</option>
                <option value="URGENTE">Urgente (Prioritário)</option>
                <option value="CRITICA">Crítica (Imediato / Parada de Máquina)</option>
              </select>
            </div>

            <div className={styles.formGroup} style={{ flex: '1 1 200px' }}>
              <label>
                <Building2 size={15} style={{ color: 'var(--cor-destaque)' }} />
                <span>Departamento / Destino:</span>
              </label>
              <select
                value={departamento}
                onChange={(e) => setDepartamento(e.target.value)}
                style={{ fontWeight: 600 }}
              >
                {departamentosList.map(dep => (
                  <option key={dep} value={dep}>{dep}</option>
                ))}
              </select>
            </div>

            <div className={styles.formGroup} style={{ flex: '0.9 1 180px' }}>
              <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Calendar size={15} style={{ color: 'var(--cor-destaque)' }} />
                  <span>Sugestão de Entrega: *</span>
                </span>
              </label>
              <input
                ref={sugestaoEntregaInputRef}
                type="date"
                min={hojeStr}
                value={sugestaoEntrega}
                onChange={(e) => {
                  setSugestaoEntrega(e.target.value);
                  if (e.target.value) setErroSugestaoEntrega(false);
                }}
                onBlur={() => {
                  if (!sugestaoEntrega) setErroSugestaoEntrega(true);
                }}
                className={erroSugestaoEntrega ? styles.inputInvalido : ''}
                required
              />
              {erroSugestaoEntrega && (
                <span className={styles.msgErroCampo}>
                  <AlertCircle size={12} />
                  Campo obrigatório: informe a data de entrega.
                </span>
              )}
            </div>
          </div>

          {/* LINHA 2: CATEGORIA E PROJETO/OS */}
          <div style={{ display: 'flex', gap: '1.25rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
            <div className={styles.formGroup} style={{ flex: '1 1 320px' }}>
              <label>
                <Tag size={15} style={{ color: 'var(--cor-destaque)' }} />
                <span>Categoria da Compra:</span>
              </label>
              <select
                value={categoriaCompra}
                onChange={(e) => setCategoriaCompra(e.target.value)}
              >
                <option>Reposição de Estoque</option>
                <option>Compra de Material Para Uso e Consumo</option>
                <option>Uso e Consumo / Reposição de Estoque</option>
              </select>
            </div>

            <div className={styles.formGroup} style={{ flex: '1.5 1 400px' }}>
              <label>
                <FileText size={15} style={{ color: 'var(--cor-destaque)' }} />
                <span>Ordem de Serviço (OS) / Projeto:</span>
              </label>
              <input
                type="text"
                list="projetos-os-list"
                placeholder="Buscar Nº OS ou Projeto..."
                value={projetoGlobal}
                onChange={(e) => setProjetoGlobal(e.target.value.toUpperCase())}
              />
              <datalist id="projetos-os-list">
                {osList.map(os => (
                  <option key={os.id || os.numero_os || os.codigo} value={`OS-${os.numero_os || os.codigo}`}>
                    {os.descricao}
                  </option>
                ))}
                {projetos.map(p => (
                  <option key={p.codigo} value={p.nome} />
                ))}
              </datalist>
            </div>
          </div>

          {/* LINHA 3: JUSTIFICATIVA / OBSERVAÇÕES */}
          <div style={{ display: 'flex', gap: '1.25rem', marginBottom: '1.5rem' }}>
            <div className={styles.formGroup} style={{ flex: '1 1 100%' }}>
              <label>
                <Info size={15} style={{ color: 'var(--cor-destaque)' }} />
                <span>Justificativa / Observações:</span>
              </label>
              <input
                type="text"
                placeholder="Ex: Aquisição emergencial para oficina mecânica, quebra em operação, reposição preventiva..."
                value={justificativa}
                onChange={(e) => setJustificativa(e.target.value)}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '8px' }}>
            <h4 style={{ margin: 0, color: 'var(--cor-texto-principal)' }}>Itens da Requisição ({itensConfirmacao.length})</h4>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={abrirModalCatalogo}
                style={{ background: 'var(--cor-fundo-sutil)', border: '1px solid var(--cor-destaque)', padding: '6px 12px', borderRadius: '6px', color: 'var(--cor-destaque)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.82rem', fontWeight: 'bold' }}
              >
                <PlusCircle size={14} /> + Do Estoque
              </button>
              <button
                type="button"
                onClick={abrirModalNovoAvulso}
                style={{ background: 'var(--cor-fundo-sutil)', border: '1px solid var(--cor-borda-cartao)', padding: '6px 12px', borderRadius: '6px', color: 'var(--cor-texto-principal)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.82rem', fontWeight: 'bold' }}
              >
                <PackagePlus size={14} /> + Produto Novo
              </button>
            </div>
          </div>

          <table className={styles.table}>
            <thead>
              <tr>
                <th style={{ width: '40px', textAlign: 'center' }}>#</th>
                <th style={{ width: '130px' }}>Código</th>
                <th>Descrição do Produto</th>
                <th style={{ width: '130px' }}>Setor</th>
                <th style={{ textAlign: 'center', width: '130px' }}>Quantidade</th>
                <th style={{ width: '80px', textAlign: 'center' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {itensConfirmacao.length === 0 && (
                <tr><td colSpan="6" style={{ textAlign: 'center', padding: '2rem', color: 'var(--cor-texto-secundario)' }}>Nenhum item na lista.</td></tr>
              )}
              {itensConfirmacao.map((item, index) => (
                <tr key={item.idLocal}>
                  <td style={{ textAlign: 'center', fontWeight: 'bold', color: 'var(--cor-texto-secundario)' }}>{index + 1}</td>
                  <td>
                    <span className={styles.productCode}>{item.codigo}</span>
                  </td>
                  <td>
                    <span className={styles.productTitle}>
                      {item.descricao}
                      {item.tipo === 'avulso' && <span style={{ marginLeft: '8px', fontSize: '0.65rem', background: 'rgba(239, 68, 68, 0.1)', color: 'var(--cor-erro)', padding: '2px 6px', borderRadius: '4px', fontWeight: 'bold' }}>NOVO</span>}
                    </span>
                    {(item.especificacao || item.observacao) && (
                      <div style={{ fontSize: '0.75rem', color: 'var(--cor-texto-secundario)', fontStyle: 'italic', marginTop: '2px' }}>
                        Obs: {item.especificacao || item.observacao}
                      </div>
                    )}
                  </td>
                  <td>
                    {item.setor ? (
                      <span
                        className={styles.setorBadge}
                        style={{ ...getCorSetor(item.setor), fontSize: '0.72rem', padding: '2px 6px' }}
                      >
                        <Tag size={10} /> {item.setor}
                      </span>
                    ) : (
                      <span style={{ color: 'var(--cor-texto-secundario)', fontSize: '0.75rem' }}>-</span>
                    )}
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                      <input
                        type="text"
                        inputMode={permiteDecimais(item.unidade) ? 'decimal' : 'numeric'}
                        value={item.quantidade}
                        onChange={(e) => {
                          const val = sanitizarTextoQuantidade(e.target.value);
                          setItensConfirmacao(itensConfirmacao.map(i => i.idLocal === item.idLocal ? { ...i, quantidade: val } : i));
                        }}
                        style={{ width: '75px', padding: '6px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', textAlign: 'center', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)' }}
                      />
                      <span style={{ fontSize: '0.75rem', color: 'var(--cor-texto-secundario)' }}>{item.unidade || 'UN'}</span>
                    </div>
                  </td>
                  <td style={{ textAlign: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                      {(item.tipo === 'avulso' || item.isAvulso) && (
                        <button
                          type="button"
                          onClick={() => handleEditarAvulso(item)}
                          style={{
                            background: 'var(--cor-fundo-sutil)',
                            border: '1px solid var(--cor-borda-cartao)',
                            color: 'var(--cor-destaque)',
                            cursor: 'pointer',
                            padding: '5px',
                            borderRadius: '6px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                          }}
                          title="Editar este produto novo"
                        >
                          <Edit2 size={15} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setItensConfirmacao(itensConfirmacao.filter(i => i.idLocal !== item.idLocal))}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--cor-erro)',
                          cursor: 'pointer',
                          padding: '5px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                        title="Remover item"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className={styles.modalActions}>
          <button className={styles.btnCancelar} onClick={onClose}>
            Cancelar
          </button>
          <button
            className={styles.btnSalvar}
            onClick={handleEnviarNecessidade}
            disabled={loading || itensConfirmacao.length === 0}
            style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
          >
            <Send size={18} /> {loading ? 'Enviando...' : 'Enviar para Compras'}
          </button>
        </div>
      </div>
    </div>
  );
};

export { ModalConfirmarRequisicaoAlmox };
export default ModalConfirmarRequisicaoAlmox;

