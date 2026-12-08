import {
  ShoppingCart,
  X,
  Search,
  CheckCircle2,
  AlertTriangle,
  Tag,
  MapPin,
  Barcode,
  Minus,
  Plus,
  ChevronDown,
  ChevronUp,
  Trash2,
  ArrowRight
} from 'lucide-react';
import { sanitizarTextoQuantidade } from '../../../../../utils/classificadorUnidades';

const ModalCatalogoMercadoLivre = ({
  isOpen,
  onClose,
  buscaCatalogoInputRef,
  cardRefs,
  qtdInputsRefs,
  termoBuscaCatalogo,
  setTermoBuscaCatalogo,
  indiceFocado,
  setIndiceFocado,
  produtosCatalogoFiltrados = [],
  feedbackItemAdicionado,
  setFeedbackItemAdicionado,
  itensConfirmacao = [],
  gavetaCarrinhoAberta,
  setGavetaCarrinhoAberta,
  handleKeyDownBuscaCatalogo,
  handleKeyDownQtdItem,
  handleIncrementarQtd,
  handleAlterarQtdInput,
  handleAdicionarItemAoPedido,
  handleRemoverItemConfirmacao,
  handleAvancarParaConfirmacao,
  focarQtdItem,
  obterBadgeInfo,
  obterQuantidadeInput,
  permiteDecimais,
  formatarQuantidadeComUnidade,
  extrairEndereco,
  extrairMarca,
  extrairSetor,
  getCorSetor,
  formatarDescricaoLimpa,
  requisicaoEmEdicao = null,
  salvandoAdicaoEdicao = false,
  styles
}) => {
  if (!isOpen) return null;

  const isModoEdicaoReq = Boolean(requisicaoEmEdicao);
  const itensDock = isModoEdicaoReq ? (requisicaoEmEdicao.itens || []) : itensConfirmacao;

  return (
    <div
      className={styles.modalOverlay}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          onClose();
        } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          if (isModoEdicaoReq) {
            onClose();
          } else {
            handleAvancarParaConfirmacao();
          }
        }
      }}
    >
      <div className={styles.modalCatalogoMLContent}>
        {/* Header com Título e Atalhos de Teclado */}
        <div className={styles.modalMLHeader}>
          <div className={styles.modalMLHeaderInfo}>
            <div className={styles.modalMLHeaderIcon}>
              <ShoppingCart size={24} />
            </div>
            <div>
              <h3 className={styles.modalMLTitle}>
                {isModoEdicaoReq
                  ? `Adicionar Produtos à REQ #${String(requisicaoEmEdicao.id).slice(-6)}`
                  : 'Adicionar Produtos ao Pedido de Compras'}
              </h3>
              <p className={styles.modalMLSubtitle}>
                {isModoEdicaoReq
                  ? 'Adicione itens do estoque à requisição em aberto. Produtos já incluídos devem ter a quantidade ajustada no card.'
                  : 'Navegue pelo teclado ou bipe o código de barras para adicionar itens instantaneamente ao pedido.'}
              </p>
            </div>
          </div>

          {/* Badges de Atalhos de Teclado */}
          <div className={styles.atalhosTecladoBar}>
            <span className={styles.atalhoPill}>
              <kbd>↑</kbd> <kbd>↓</kbd> Navegar
            </span>
            <span className={styles.atalhoPill}>
              <kbd>Enter ↵</kbd> Qtd / Adicionar
            </span>
            <span className={styles.atalhoPill}>
              <kbd>Tab ⇥</kbd> Focar Qtd
            </span>
            <span className={styles.atalhoPill}>
              <kbd>Ctrl+Enter</kbd> Concluir
            </span>
            <span className={styles.atalhoPill}>
              <kbd>Esc</kbd> Fechar
            </span>
          </div>

          <button
            type="button"
            className={styles.btnFecharModalML}
            onClick={onClose}
            title="Fechar (Esc)"
          >
            <X size={22} />
          </button>
        </div>

        {/* Super Barra de Busca com Leitor e Indicadores */}
        <div className={styles.buscaMLContainer}>
          <div className={styles.buscaMLInputWrapper}>
            <Search size={20} className={styles.buscaMLIcon} />
            <input
              ref={buscaCatalogoInputRef}
              type="text"
              className={styles.buscaMLInput}
              placeholder="Digite o código, nome, setor, endereço ou bipe o código de barras..."
              value={termoBuscaCatalogo}
              onChange={(e) => {
                setTermoBuscaCatalogo(e.target.value);
                setIndiceFocado(0);
              }}
              onKeyDown={handleKeyDownBuscaCatalogo}
              autoFocus
            />
            {termoBuscaCatalogo && (
              <button
                type="button"
                className={styles.btnLimparBuscaML}
                onClick={() => {
                  setTermoBuscaCatalogo('');
                  setIndiceFocado(0);
                  buscaCatalogoInputRef.current?.focus();
                }}
                title="Limpar pesquisa"
              >
                <X size={16} />
              </button>
            )}
          </div>

          <div className={styles.buscaMLMetaInfo}>
            <span className={styles.buscaMLContador}>
              {termoBuscaCatalogo.trim()
                ? `${produtosCatalogoFiltrados.length} materiais encontrados`
                : `Exibindo ${produtosCatalogoFiltrados.length} sugestões de reposição crítica`}
            </span>
          </div>
        </div>

        {/* Feedback Toast Animado */}
        {feedbackItemAdicionado && (
          <div className={styles.feedbackToastML}>
            <CheckCircle2 size={18} color="var(--cor-sucesso)" />
            <span>
              <strong>+{feedbackItemAdicionado.quantidade} {feedbackItemAdicionado.unidade}</strong> de{' '}
              <strong>{feedbackItemAdicionado.codigo} - {formatarDescricaoLimpa(feedbackItemAdicionado.descricao)}</strong> adicionado ao carrinho!
            </span>
            <button
              type="button"
              onClick={() => setFeedbackItemAdicionado(null)}
              className={styles.btnFecharToastML}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Área Rolável de Resultados */}
        <div className={styles.modalMLScroll}>
          {produtosCatalogoFiltrados.length === 0 ? (
            <div className={styles.vazioAvisoML}>
              <AlertTriangle size={36} color="var(--cor-destaque)" />
              <h4>Nenhum material encontrado</h4>
              <p>Não encontramos produtos para "{termoBuscaCatalogo}". Tente outro termo ou código.</p>
            </div>
          ) : (
            <div className={styles.listaCardsML}>
              {produtosCatalogoFiltrados.map((p, idx) => {
                const isFocado = idx === indiceFocado;
                const b = obterBadgeInfo(p.unidade);
                const est = Number(p.quantidade_estoque || 0);
                const min = Number(p.estoque_minimo || 0);
                const end = extrairEndereco(p);
                const marca = extrairMarca(p);
                const setor = extrairSetor(p);
                const corSetor = getCorSetor(setor);
                const qtdInputVal = obterQuantidadeInput(p);
                const codNorm = String(p.codigo || '').trim().toUpperCase();
                const itemNoCarrinho = itensDock.find(i => String(i.codigo || '').trim().toUpperCase() === codNorm);
                const jaNaRequisicao = isModoEdicaoReq && Boolean(itemNoCarrinho);
                const estaAbaixoMinimo = min > 0 && est <= min;

                return (
                  <div
                    key={p.codigo_produto || p.codigo}
                    ref={(el) => (cardRefs.current[idx] = el)}
                    className={`${styles.cardML} ${isFocado ? styles.cardMLFocado : ''} ${itemNoCarrinho ? styles.cardMLNoCarrinho : ''}`}
                    onClick={() => {
                      setIndiceFocado(idx);
                      focarQtdItem(p.codigo);
                    }}
                  >
                    {/* Coluna 1: Dados do Produto */}
                    <div className={styles.cardMLDados}>
                      <div className={styles.cardMLTopo}>
                        <span className={styles.badgeCodigoML}>{p.codigo}</span>
                        <span
                          style={{
                            fontSize: '0.72rem',
                            fontWeight: 'bold',
                            color: b.cor,
                            backgroundColor: b.bg,
                            border: `1px solid ${b.border}`,
                            padding: '2px 8px',
                            borderRadius: '5px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                        >
                          {b.icone} {b.label}
                        </span>
                        {setor !== '-' && (
                          <span
                            className={styles.setorBadge}
                            style={{ ...corSetor, fontSize: '0.72rem', padding: '2px 7px' }}
                          >
                            <Tag size={10} /> {setor}
                          </span>
                        )}
                        {itemNoCarrinho && (
                          <span className={styles.badgeNoCarrinhoPill}>
                            <ShoppingCart size={12} />
                            {jaNaRequisicao
                              ? `Já na requisição (${itemNoCarrinho.quantidade} ${p.unidade || 'UN'})`
                              : `${itemNoCarrinho.quantidade} ${p.unidade || 'UN'} no pedido`}
                          </span>
                        )}
                      </div>

                      <h4 className={styles.cardMLDescricao}>
                        {formatarDescricaoLimpa(p.descricao)}
                      </h4>

                      <div className={styles.cardMLSubinfo}>
                        {end !== '-' && (
                          <span className={styles.cardMLSubinfoItem}>
                            <MapPin size={13} color="var(--cor-destaque)" />
                            <span>Endereço: <strong>{end}</strong></span>
                          </span>
                        )}
                        {marca !== '-' && (
                          <span className={styles.cardMLSubinfoItem}>
                            <Tag size={13} color="var(--cor-destaque)" />
                            <span>Marca: <strong>{marca}</strong></span>
                          </span>
                        )}
                        {p.ean && (
                          <span className={styles.cardMLSubinfoItem}>
                            <Barcode size={13} color="var(--cor-texto-secundario)" />
                            <span>EAN: {p.ean}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Coluna 2: Saldo & Alertas */}
                    <div className={styles.cardMLEstoqueBox}>
                      <div className={styles.cardMLEstoqueItem}>
                        <span className={styles.cardMLEstoqueLabel}>Saldo Atual:</span>
                        <strong style={{ color: est <= 0 ? 'var(--cor-erro)' : 'var(--cor-sucesso)', fontSize: '0.98rem' }}>
                          {formatarQuantidadeComUnidade(est, p.unidade)}
                        </strong>
                      </div>
                      <div className={styles.cardMLEstoqueItem}>
                        <span className={styles.cardMLEstoqueLabel}>Mínimo:</span>
                        <span style={{ fontWeight: 600, color: 'var(--cor-texto-principal)' }}>
                          {min} {p.unidade || 'UN'}
                        </span>
                      </div>
                      {estaAbaixoMinimo && (
                        <span className={styles.badgeCriticoAlerta}>
                          <AlertTriangle size={11} /> Abaixo do Mínimo
                        </span>
                      )}
                    </div>

                    {/* Coluna 3: Ação Rápida de Carrinho (Stepper + Botão) */}
                    <div className={styles.cardMLAcoes} onClick={(e) => e.stopPropagation()}>
                      <div className={styles.stepperContainer}>
                        <button
                          type="button"
                          className={styles.stepperBtn}
                          onClick={() => handleIncrementarQtd(p, -1)}
                          title="Diminuir quantidade"
                        >
                          <Minus size={14} />
                        </button>
                        <input
                          ref={(el) => (qtdInputsRefs.current[p.codigo] = el)}
                          type="text"
                          inputMode={permiteDecimais(p.unidade) ? 'decimal' : 'numeric'}
                          className={styles.stepperInput}
                          value={qtdInputVal}
                          onChange={(e) => handleAlterarQtdInput(p.codigo, sanitizarTextoQuantidade(e.target.value))}
                          onKeyDown={(e) => handleKeyDownQtdItem(e, p)}
                          title="Pressione Enter para adicionar ao pedido"
                        />
                        <button
                          type="button"
                          className={styles.stepperBtn}
                          onClick={() => handleIncrementarQtd(p, 1)}
                          title="Aumentar quantidade"
                        >
                          <Plus size={14} />
                        </button>
                      </div>

                      <button
                        type="button"
                        className={itemNoCarrinho ? styles.btnAdicionarMaisML : styles.btnAdicionarML}
                        disabled={jaNaRequisicao || salvandoAdicaoEdicao}
                        style={jaNaRequisicao ? { opacity: 0.65, cursor: 'not-allowed' } : undefined}
                        onClick={() => handleAdicionarItemAoPedido(p)}
                        title={
                          jaNaRequisicao
                            ? 'Este produto já está na requisição. Edite a quantidade diretamente no card.'
                            : 'Adicionar ao pedido de compras (Enter)'
                        }
                      >
                        <ShoppingCart size={15} />
                        <span>
                          {jaNaRequisicao
                            ? 'Já na Requisição'
                            : itemNoCarrinho
                              ? '+ Adicionar Mais'
                              : 'Adicionar'}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Gaveta Retrátil de Conferência do Carrinho */}
        {gavetaCarrinhoAberta && (
          <div className={styles.gavetaCarrinhoOverlay}>
            <div className={styles.gavetaCarrinhoContent}>
              <div className={styles.gavetaCarrinhoHeader}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <ShoppingCart size={18} color="var(--cor-destaque)" />
                  <strong>
                    {isModoEdicaoReq
                      ? `Itens na Requisição (${itensDock.length})`
                      : `Itens no Carrinho (${itensDock.length})`}
                  </strong>
                </div>
                <button
                  type="button"
                  className={styles.btnFecharGaveta}
                  onClick={() => setGavetaCarrinhoAberta(false)}
                >
                  <ChevronDown size={18} />
                  <span>Fechar Lista</span>
                </button>
              </div>

              <div className={styles.gavetaCarrinhoLista}>
                {itensDock.length === 0 ? (
                  <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--cor-texto-secundario)' }}>
                    Nenhum material adicionado ainda.
                  </div>
                ) : (
                  itensDock.map((item, idx) => (
                    <div key={item.idLocal || item.codigo || `dock_${idx}`} className={styles.gavetaItemRow}>
                      <span className={styles.badgeCodigoML}>{item.codigo}</span>
                      <span className={styles.gavetaItemDesc}>
                        {formatarDescricaoLimpa(item.descricao)}
                      </span>
                      <span className={styles.gavetaItemQtd}>
                        {item.quantidade} {item.unidade}
                      </span>
                      {!isModoEdicaoReq && (
                        <button
                          type="button"
                          className={styles.btnRemoverGaveta}
                          onClick={() => handleRemoverItemConfirmacao(item.idLocal)}
                          title="Remover este item do pedido"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Barra Flutuante de Carrinho / Rodapé Fixo */}
        <div className={styles.dockRodapeML}>
          <div className={styles.dockRodapeInfo}>
            <div className={styles.dockCartIconBadge}>
              <ShoppingCart size={20} />
              {itensDock.length > 0 && (
                <span className={styles.dockBadgeQtd}>{itensDock.length}</span>
              )}
            </div>

            <div className={styles.dockTexto}>
              <strong>
                {itensDock.length === 0
                  ? 'Nenhum material no carrinho'
                  : `${itensDock.length} ${itensDock.length === 1 ? 'material' : 'materiais'} ${isModoEdicaoReq ? 'na requisição' : 'selecionados'} (${itensDock.reduce((acc, i) => acc + (Number(i.quantidade) || 0), 0)} un)`}
              </strong>
              {itensDock.length > 0 && (
                <button
                  type="button"
                  className={styles.btnToggleGaveta}
                  onClick={() => setGavetaCarrinhoAberta((prev) => !prev)}
                >
                  {gavetaCarrinhoAberta ? (
                    <>
                      <ChevronDown size={14} /> Ocultar Lista
                    </>
                  ) : (
                    <>
                      <ChevronUp size={14} /> {isModoEdicaoReq ? 'Ver Itens da Requisição' : 'Ver Itens Adicionados'}
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          <div className={styles.dockRodapeBotoes}>
            {!isModoEdicaoReq && (
              <button
                type="button"
                className={styles.btnCancelarML}
                onClick={onClose}
              >
                {itensConfirmacao.length > 0 ? 'Fechar e Manter Carrinho' : 'Cancelar (Esc)'}
              </button>
            )}

            <button
              type="button"
              className={styles.btnConcluirPedidoML}
              onClick={isModoEdicaoReq ? onClose : handleAvancarParaConfirmacao}
              disabled={!isModoEdicaoReq && itensConfirmacao.length === 0}
              title={
                isModoEdicaoReq
                  ? 'Concluir adição de produtos e voltar aos cards (Esc / Ctrl + Enter)'
                  : itensConfirmacao.length === 0
                    ? 'Adicione ao menos um material para concluir'
                    : 'Finalizar pedido e avançar para confirmação (Ctrl + Enter)'
              }
            >
              <ShoppingCart size={18} />
              <span>
                {isModoEdicaoReq ? `Concluir Edição (${itensDock.length})` : `Concluir Pedido (${itensConfirmacao.length})`}
                <kbd className={styles.btnKbdHint}>Ctrl+Enter</kbd>
              </span>
              <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export { ModalCatalogoMercadoLivre };
export default ModalCatalogoMercadoLivre;

