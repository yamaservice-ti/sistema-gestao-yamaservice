import React, { useState, useEffect, useMemo, useRef } from 'react';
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
  ArrowRight,
  Loader2
} from 'lucide-react';
import styles from './ModalCatalogoRapidoCompras.module.css';
import {
  obterBadgeInfo,
  permiteDecimais,
  formatarQuantidadeComUnidade
} from '../../../../../utils/classificadorUnidades';

const extrairSetor = (prod) => {
  if (!prod) return '-';
  const c = prod.caracteristicas || [];
  const s = c.find(x => (x.cNomeCaract || x.nome || x.cNomeCaracteristica)?.toUpperCase() === 'SETOR');
  const val = s ? (s.cConteudo !== undefined ? s.cConteudo : (s.conteudo !== undefined ? s.conteudo : '')) : (prod.setor || '');
  return val ? String(val).trim().toUpperCase() : '-';
};

const getCorSetor = (setor) => {
  const s = String(setor || '').trim().toUpperCase();
  switch (s) {
    case 'ALMOXARIFADO':
      return { bg: 'rgba(255, 107, 0, 0.12)', border: 'rgba(255, 107, 0, 0.35)', color: 'var(--cor-destaque)' };
    case 'MECANICA':
      return { bg: 'rgba(59, 130, 246, 0.12)', border: 'rgba(59, 130, 246, 0.35)', color: '#3b82f6' };
    case 'ELETRICA':
      return { bg: 'rgba(234, 179, 8, 0.12)', border: 'rgba(234, 179, 8, 0.35)', color: '#eab308' };
    case 'SERRALHEIRO':
      return { bg: 'rgba(168, 85, 247, 0.12)', border: 'rgba(168, 85, 247, 0.35)', color: '#a855f7' };
    case 'ELETRONICA':
      return { bg: 'rgba(6, 182, 212, 0.12)', border: 'rgba(6, 182, 212, 0.35)', color: '#06b6d4' };
    case 'LOGISTICA':
      return { bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.35)', color: '#10b981' };
    case 'CONSTRUCAO CIVIL':
      return { bg: 'rgba(249, 115, 22, 0.12)', border: 'rgba(249, 115, 22, 0.35)', color: '#f97316' };
    case 'METALURGICA':
      return { bg: 'rgba(236, 72, 153, 0.12)', border: 'rgba(236, 72, 153, 0.35)', color: '#ec4899' };
    case 'SLD':
      return { bg: 'rgba(99, 102, 241, 0.12)', border: 'rgba(99, 102, 241, 0.35)', color: '#6366f1' };
    default:
      return { bg: 'var(--cor-fundo-sutil)', border: 'var(--cor-borda-cartao)', color: 'var(--cor-texto-secundario)' };
  }
};

const extrairEndereco = (prod) => {
  if (!prod) return '-';
  const c = prod.caracteristicas || [];
  const end = c.find(x => {
    const n = (x.cNomeCaract || x.nome || '').toUpperCase();
    return n === 'ENDEREÇO' || n === 'ENDERECO' || n === 'LOCALIZAÇÃO' || n === 'LOCALIZACAO';
  });
  if (end) return end.cConteudo || end.conteudo || '-';

  const corredor = c.find(x => (x.cNomeCaract || x.nome)?.toUpperCase() === 'CORREDOR');
  const prateleira = c.find(x => (x.cNomeCaract || x.nome)?.toUpperCase() === 'PRATELEIRA');
  if (corredor || prateleira) {
    const cVal = corredor?.cConteudo || corredor?.conteudo || '-';
    const pVal = prateleira?.cConteudo || prateleira?.conteudo || '-';
    return `Corr: ${cVal} / Prat: ${pVal}`;
  }

  return prod.endereco || prod.localizacao || '-';
};

const extrairMarca = (prod) => {
  if (!prod) return '-';
  const c = prod.caracteristicas || [];
  const m = c.find(x => (x.cNomeCaract || x.nome)?.toUpperCase() === 'MARCA');
  if (m) return m.cConteudo || m.conteudo || '-';
  return prod.marca || '-';
};

const formatarDescricaoLimpa = (texto) => {
  if (!texto) return '';
  return String(texto)
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
};

const ModalCatalogoRapidoCompras = ({
  isOpen,
  onClose,
  onConfirmarItens,
  itensJaNaRequisicao = []
}) => {
  const [produtos, setProdutos] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [termoBusca, setTermoBusca] = useState('');
  const [indiceFocado, setIndiceFocado] = useState(0);
  const [quantidadesInput, setQuantidadesInput] = useState({});
  const [carrinhoItens, setCarrinhoItens] = useState([]);
  const [feedbackItem, setFeedbackItem] = useState(null);
  const [gavetaAberta, setGavetaAberta] = useState(false);

  const buscaInputRef = useRef(null);
  const cardRefs = useRef({});
  const qtdInputsRefs = useRef({});
  const feedbackTimerRef = useRef(null);

  // Carregar produtos da API quando o modal abrir
  useEffect(() => {
    if (!isOpen) return;

    let ativo = true;
    const carregarProdutos = async () => {
      setCarregando(true);
      try {
        const res = await fetch('/api/produtos');
        if (res.ok && ativo) {
          const dados = await res.json();
          if (Array.isArray(dados)) {
            setProdutos(dados);
          }
        }
      } catch (err) {
        console.error('Erro ao carregar produtos para o catálogo rápido:', err);
      } finally {
        if (ativo) setCarregando(false);
      }
    };

    carregarProdutos();
    setTermoBusca('');
    setIndiceFocado(0);
    setCarrinhoItens([]);
    setFeedbackItem(null);
    setGavetaAberta(false);

    setTimeout(() => {
      buscaInputRef.current?.focus();
    }, 120);

    return () => {
      ativo = false;
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    };
  }, [isOpen]);

  // Filtragem inteligente em memória (Instantânea)
  const produtosFiltrados = useMemo(() => {
    const termo = termoBusca.toLowerCase().trim();
    if (!termo) {
      // Prioriza itens abaixo do estoque mínimo primeiro
      const criticos = (produtos || []).filter(p =>
        Number(p.estoque_minimo || 0) > 0 && Number(p.quantidade_estoque || 0) <= Number(p.estoque_minimo || 0)
      );
      if (criticos.length > 0) return criticos.slice(0, 30);
      return (produtos || []).slice(0, 30);
    }

    return (produtos || []).filter(p => {
      const cod = String(p.codigo || '').toLowerCase();
      const desc = String(p.descricao || '').toLowerCase();
      const ean = String(p.ean || '').toLowerCase();
      const setor = (extrairSetor(p) || '').toLowerCase();
      const end = (extrairEndereco(p) || '').toLowerCase();
      return cod.includes(termo) || desc.includes(termo) || ean.includes(termo) || setor.includes(termo) || end.includes(termo);
    }).slice(0, 50);
  }, [produtos, termoBusca]);

  // Reseta índice focado ao alterar busca
  useEffect(() => {
    setIndiceFocado(0);
  }, [termoBusca]);

  // Helpers de Quantidade
  const obterQuantidadeInput = (prod) => {
    if (quantidadesInput[prod.codigo] !== undefined) {
      return quantidadesInput[prod.codigo];
    }
    const est = Number(prod.quantidade_estoque || 0);
    const min = Number(prod.estoque_minimo || 0);
    if (min > 0 && est < min) {
      const dif = min - est;
      return permiteDecimais(prod.unidade) ? String(dif) : String(Math.ceil(dif));
    }
    return '1';
  };

  const handleAlterarQtdInput = (codigo, valor) => {
    setQuantidadesInput(prev => ({
      ...prev,
      [codigo]: valor
    }));
  };

  const handleIncrementarQtd = (prod, delta) => {
    const atualStr = String(obterQuantidadeInput(prod)).replace(',', '.');
    const atual = parseFloat(atualStr) || 0;
    const step = permiteDecimais(prod.unidade) ? 1 : 1;
    const novo = Math.max(step, atual + (delta * step));
    const finalVal = permiteDecimais(prod.unidade) ? String(Number(novo.toFixed(2))) : String(Math.round(novo));
    handleAlterarQtdInput(prod.codigo, finalVal);
  };

  const scrollParaItem = (idx) => {
    const el = cardRefs.current[idx];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const focarQtdItem = (codigo) => {
    setTimeout(() => {
      const input = qtdInputsRefs.current[codigo];
      if (input) {
        input.focus();
        input.select();
      }
    }, 40);
  };

  // Adicionar ao carrinho local
  const handleAdicionarAoCarrinho = (prod, customQtd = null) => {
    if (!prod) return;
    const valStr = customQtd !== null ? String(customQtd) : String(obterQuantidadeInput(prod));
    const qtdNum = parseFloat(valStr.replace(',', '.')) || 0;
    if (qtdNum <= 0) return;

    const s = extrairSetor(prod);
    const novoItem = {
      idLocal: Date.now() + Math.random(),
      codigo: prod.codigo,
      descricao: prod.descricao,
      unidade: prod.unidade || 'UN',
      valor_unitario: Number(prod.valor_unitario || 0),
      quantidade: qtdNum,
      setor: s !== '-' ? s : ''
    };

    setCarrinhoItens(prev => {
      const idx = prev.findIndex(item => item.codigo === novoItem.codigo);
      if (idx >= 0) {
        const atualizados = [...prev];
        atualizados[idx] = {
          ...atualizados[idx],
          quantidade: Number(atualizados[idx].quantidade) + qtdNum
        };
        return atualizados;
      }
      return [...prev, novoItem];
    });

    setFeedbackItem({
      codigo: prod.codigo,
      descricao: prod.descricao,
      quantidade: qtdNum,
      unidade: prod.unidade || 'UN'
    });

    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => {
      setFeedbackItem(null);
    }, 3200);

    // Refoca a barra de busca e seleciona o texto para próxima busca instantânea
    setTimeout(() => {
      if (buscaInputRef.current) {
        buscaInputRef.current.focus();
        buscaInputRef.current.select();
      }
    }, 60);
  };

  const handleRemoverDoCarrinho = (idLocal) => {
    setCarrinhoItens(prev => prev.filter(i => i.idLocal !== idLocal));
  };

  // Finalizar e Descarregar na Requisição de Compras
  const handleConcluir = () => {
    if (carrinhoItens.length === 0) return;
    onConfirmarItens(carrinhoItens);
    setCarrinhoItens([]);
    onClose();
  };

  // Teclado na Barra de Busca
  const handleKeyDownBusca = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndiceFocado(prev => {
        const next = Math.min(prev + 1, produtosFiltrados.length - 1);
        scrollParaItem(next);
        return next;
      });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndiceFocado(prev => {
        const next = Math.max(prev - 1, 0);
        scrollParaItem(next);
        return next;
      });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const termo = termoBusca.trim().toLowerCase();
      const exato = produtosFiltrados.find(p =>
        (p.codigo || '').toLowerCase() === termo ||
        (p.ean || '').toLowerCase() === termo
      );
      if (exato) {
        focarQtdItem(exato.codigo);
        return;
      }
      if (produtosFiltrados.length > 0) {
        const ativo = produtosFiltrados[indiceFocado] || produtosFiltrados[0];
        if (ativo) {
          focarQtdItem(ativo.codigo);
        }
      }
    } else if (e.key === 'Tab' && produtosFiltrados.length > 0) {
      e.preventDefault();
      const ativo = produtosFiltrados[indiceFocado] || produtosFiltrados[0];
      if (ativo) {
        focarQtdItem(ativo.codigo);
      }
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  // Teclado no Campo de Quantidade
  const handleKeyDownQtd = (e, prod) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAdicionarAoCarrinho(prod);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      buscaInputRef.current?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      handleIncrementarQtd(prod, 1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      handleIncrementarQtd(prod, -1);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className={styles.modalOverlay}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          onClose();
        } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          handleConcluir();
        }
      }}
    >
      <div className={styles.modalCatalogoMLContent}>
        {/* Header com Atalhos de Teclado */}
        <div className={styles.modalMLHeader}>
          <div className={styles.modalMLHeaderInfo}>
            <div className={styles.modalMLHeaderIcon}>
              <ShoppingCart size={24} />
            </div>
            <div>
              <h3 className={styles.modalMLTitle}>Adicionar Produtos ao Pedido de Compras</h3>
              <p className={styles.modalMLSubtitle}>
                Navegue pelo teclado ou bipe o código de barras para adicionar itens instantaneamente ao pedido.
              </p>
            </div>
          </div>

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

        {/* Super Barra de Busca */}
        <div className={styles.buscaMLContainer}>
          <div className={styles.buscaMLInputWrapper}>
            <Search size={20} className={styles.buscaMLIcon} />
            <input
              ref={buscaInputRef}
              type="text"
              className={styles.buscaMLInput}
              placeholder="Digite o código, nome, setor, endereço ou bipe o código de barras..."
              value={termoBusca}
              onChange={(e) => setTermoBusca(e.target.value)}
              onKeyDown={handleKeyDownBusca}
              autoFocus
            />
            {termoBusca && (
              <button
                type="button"
                className={styles.btnLimparBuscaML}
                onClick={() => {
                  setTermoBusca('');
                  buscaInputRef.current?.focus();
                }}
                title="Limpar pesquisa"
              >
                <X size={16} />
              </button>
            )}
          </div>

          <div className={styles.buscaMLMetaInfo}>
            <span className={styles.buscaMLContador}>
              {carregando ? (
                'Carregando catálogo de produtos...'
              ) : termoBusca.trim() ? (
                `${produtosFiltrados.length} materiais encontrados`
              ) : (
                `Exibindo ${produtosFiltrados.length} sugestões de reposição crítica`
              )}
            </span>
          </div>
        </div>

        {/* Toast de Feedback */}
        {feedbackItem && (
          <div className={styles.feedbackToastML}>
            <CheckCircle2 size={18} color="var(--cor-sucesso)" />
            <span>
              <strong>+{feedbackItem.quantidade} {feedbackItem.unidade}</strong> de{' '}
              <strong>{feedbackItem.codigo} - {formatarDescricaoLimpa(feedbackItem.descricao)}</strong> adicionado ao carrinho!
            </span>
            <button
              type="button"
              onClick={() => setFeedbackItem(null)}
              className={styles.btnFecharToastML}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Lista de Resultados */}
        <div className={styles.modalMLScroll}>
          {carregando ? (
            <div className={styles.loadingAvisoML}>
              <Loader2 size={36} className="spinner" color="var(--cor-destaque)" />
              <p>Carregando inventário de peças...</p>
            </div>
          ) : produtosFiltrados.length === 0 ? (
            <div className={styles.vazioAvisoML}>
              <AlertTriangle size={36} color="var(--cor-destaque)" />
              <h4>Nenhum material encontrado</h4>
              <p>Não encontramos produtos para "{termoBusca}". Tente outro termo ou código.</p>
            </div>
          ) : (
            <div className={styles.listaCardsML}>
              {produtosFiltrados.map((p, idx) => {
                const isFocado = idx === indiceFocado;
                const b = obterBadgeInfo(p.unidade);
                const est = Number(p.quantidade_estoque || 0);
                const min = Number(p.estoque_minimo || 0);
                const end = extrairEndereco(p);
                const marca = extrairMarca(p);
                const setor = extrairSetor(p);
                const corSetor = getCorSetor(setor);
                const qtdInputVal = obterQuantidadeInput(p);
                const itemNoCarrinho = carrinhoItens.find(i => i.codigo === p.codigo);
                const itemJaNaReq = itensJaNaRequisicao.find(i => String(i.codigo) === String(p.codigo));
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
                            {itemNoCarrinho.quantidade} {p.unidade || 'UN'} selecionado
                          </span>
                        )}
                        {itemJaNaReq && !itemNoCarrinho && (
                          <span
                            style={{
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              color: 'var(--cor-destaque)',
                              background: 'rgba(255, 107, 0, 0.1)',
                              border: '1px solid rgba(255, 107, 0, 0.3)',
                              padding: '2px 7px',
                              borderRadius: '6px'
                            }}
                          >
                            {itemJaNaReq.quantidade} {p.unidade || 'UN'} já na requisição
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
                          type="number"
                          min={permiteDecimais(p.unidade) ? '0.01' : '1'}
                          step={permiteDecimais(p.unidade) ? '0.01' : '1'}
                          className={styles.stepperInput}
                          value={qtdInputVal}
                          onChange={(e) => handleAlterarQtdInput(p.codigo, e.target.value)}
                          onKeyDown={(e) => handleKeyDownQtd(e, p)}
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
                        onClick={() => handleAdicionarAoCarrinho(p)}
                        title="Adicionar ao pedido de compras (Enter)"
                      >
                        <ShoppingCart size={15} />
                        <span>{itemNoCarrinho ? '+ Adicionar Mais' : 'Adicionar'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Gaveta Retrátil de Conferência do Carrinho */}
        {gavetaAberta && (
          <div className={styles.gavetaCarrinhoOverlay}>
            <div className={styles.gavetaCarrinhoContent}>
              <div className={styles.gavetaCarrinhoHeader}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <ShoppingCart size={18} color="var(--cor-destaque)" />
                  <strong>Itens Selecionados ({carrinhoItens.length})</strong>
                </div>
                <button
                  type="button"
                  className={styles.btnFecharGaveta}
                  onClick={() => setGavetaAberta(false)}
                >
                  <ChevronDown size={18} />
                  <span>Fechar Lista</span>
                </button>
              </div>

              <div className={styles.gavetaCarrinhoLista}>
                {carrinhoItens.length === 0 ? (
                  <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--cor-texto-secundario)' }}>
                    Nenhum material adicionado ainda.
                  </div>
                ) : (
                  carrinhoItens.map((item) => (
                    <div key={item.idLocal} className={styles.gavetaItemRow}>
                      <span className={styles.badgeCodigoML}>{item.codigo}</span>
                      <span className={styles.gavetaItemDesc}>
                        {formatarDescricaoLimpa(item.descricao)}
                      </span>
                      <span className={styles.gavetaItemQtd}>
                        {item.quantidade} {item.unidade}
                      </span>
                      <button
                        type="button"
                        className={styles.btnRemoverGaveta}
                        onClick={() => handleRemoverDoCarrinho(item.idLocal)}
                        title="Remover este item do pedido"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Rodapé Fixo */}
        <div className={styles.dockRodapeML}>
          <div className={styles.dockRodapeInfo}>
            <div className={styles.dockCartIconBadge}>
              <ShoppingCart size={20} />
              {carrinhoItens.length > 0 && (
                <span className={styles.dockBadgeQtd}>{carrinhoItens.length}</span>
              )}
            </div>

            <div className={styles.dockTexto}>
              <strong>
                {carrinhoItens.length === 0
                  ? 'Nenhum material selecionado'
                  : `${carrinhoItens.length} ${carrinhoItens.length === 1 ? 'material selecionado' : 'materiais selecionados'} (${carrinhoItens.reduce((acc, i) => acc + (Number(i.quantidade) || 0), 0)} un)`}
              </strong>
              {carrinhoItens.length > 0 && (
                <button
                  type="button"
                  className={styles.btnToggleGaveta}
                  onClick={() => setGavetaAberta((prev) => !prev)}
                >
                  {gavetaAberta ? (
                    <>
                      <ChevronDown size={14} /> Ocultar Lista
                    </>
                  ) : (
                    <>
                      <ChevronUp size={14} /> Ver Itens Adicionados
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          <div className={styles.dockRodapeBotoes}>
            <button
              type="button"
              className={styles.btnCancelarML}
              onClick={onClose}
            >
              Cancelar (Esc)
            </button>

            <button
              type="button"
              className={styles.btnConcluirPedidoML}
              onClick={handleConcluir}
              disabled={carrinhoItens.length === 0}
              title={
                carrinhoItens.length === 0
                  ? 'Adicione ao menos um material para concluir'
                  : 'Adicionar materiais selecionados à requisição (Ctrl + Enter)'
              }
            >
              <ShoppingCart size={18} />
              <span>
                Concluir Seleção ({carrinhoItens.length})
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

export default ModalCatalogoRapidoCompras;

