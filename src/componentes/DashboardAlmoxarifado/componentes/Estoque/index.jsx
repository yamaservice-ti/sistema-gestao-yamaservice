import React, { useState, useEffect, useMemo } from 'react';
import { Search, Box, AlertCircle, RefreshCw, Package, Boxes, CheckCircle, Clock, AlertTriangle, ShoppingCart, Layers, Scale, Ruler, Droplets } from 'lucide-react';
import ProdutoModal from '../ProdutoModal';
import styles from './Estoque.module.css';
import { obterBadgeInfo, formatarQuantidadeComUnidade, formatarQuantidade, obterRotuloUnidade, obterTipoUnidade } from '../../../../utils/classificadorUnidades';

const obterStatusCompraConfig = (statusCompras) => {
  switch (statusCompras) {
    case 'pendente_cotacao':
    case 'em_concorrencia':
      return {
        label: 'Aguardando Cotação',
        corDot: '#eab308', // 🟡 Amarelo
        corBorda: 'rgba(234, 179, 8, 0.4)',
        corBg: 'rgba(234, 179, 8, 0.1)',
        corTexto: '#a16207'
      };
    case 'em_orcamento':
    case 'aguardando_aprovacao':
      return {
        label: 'Em Orçamento',
        corDot: '#f97316', // 🟠 Laranja
        corBorda: 'rgba(249, 115, 22, 0.4)',
        corBg: 'rgba(249, 115, 22, 0.1)',
        corTexto: '#c2410c'
      };
    case 'pedido_gerado':
      return {
        label: 'Pedido Feito (Omie)',
        corDot: '#3b82f6', // 🔵 Azul
        corBorda: 'rgba(59, 130, 246, 0.4)',
        corBg: 'rgba(59, 130, 246, 0.1)',
        corTexto: '#1d4ed8'
      };
    case 'aguardando_nfe':
    case 'concluido':
      return {
        label: 'Aguardando NF-e / Entrada',
        corDot: '#a855f7', // 🟣 Roxo
        corBorda: 'rgba(168, 85, 247, 0.4)',
        corBg: 'rgba(168, 85, 247, 0.1)',
        corTexto: '#7e22ce'
      };
    default:
      return {
        label: 'Aguardando Cotação',
        corDot: '#eab308',
        corBorda: 'rgba(234, 179, 8, 0.4)',
        corBg: 'rgba(234, 179, 8, 0.1)',
        corTexto: '#a16207'
      };
  }
};

const Estoque = ({ produtos, loading, error, fetchProdutos }) => {
  const [busca, setBusca] = useState('');
  const [setorFiltro, setSetorFiltro] = useState('TODOS');
  const [syncingBulk, setSyncingBulk] = useState(false);

  const handleSincronizarTodosOmie = async () => {
    if (!window.confirm('Essa operação vai consultar a Omie para sincronizar os saldos em lote. Pode demorar alguns segundos. Deseja continuar?')) return;
    setSyncingBulk(true);
    try {
      const res = await fetch('/api/produtos/sync-todos-estoque');
      if (!res.ok) throw new Error('Falha ao sincronizar em lote');
      alert('Sincronização em lote concluída!');
      if (fetchProdutos) fetchProdutos();
    } catch (err) {
      alert('Erro ao sincronizar saldos com a Omie: ' + err.message);
    } finally {
      setSyncingBulk(false);
    }
  };
  const [produtoSelecionadoParaModal, setProdutoSelecionadoParaModal] = useState(null);

  // Lista dinâmica de setores extraída dos produtos
  const listaSetores = useMemo(() => {
    const set = new Set();
    produtos.forEach(p => {
      const c = p.caracteristicas || [];
      const carac = c.find(x => (x.cNomeCaract || x.nome || x.cNomeCaracteristica)?.toUpperCase() === 'SETOR');
      const val = (p.setor || carac?.cConteudo || carac?.conteudo || '').trim();
      if (val) set.add(val.toUpperCase());
    });
    return Array.from(set).sort();
  }, [produtos]);

  const produtosFiltrados = produtos.filter((prod) => {
    const nome = String(prod.descricao || '').toLowerCase();
    const codigo = String(prod.codigo || '').toLowerCase();
    const ean = String(prod.ean || '').toLowerCase();

    const c = prod.caracteristicas || [];
    const caracSetor = c.find(x => (x.cNomeCaract || x.nome || x.cNomeCaracteristica)?.toUpperCase() === 'SETOR');
    const setorStr = (prod.setor || caracSetor?.cConteudo || caracSetor?.conteudo || '').trim().toLowerCase();

    const caracEnd = c.find(x => {
      const n = (x.cNomeCaract || x.nome || x.cNomeCaracteristica)?.toUpperCase();
      return n === 'ENDEREÇO' || n === 'ENDERECO';
    });
    const endStr = (prod.endereco || caracEnd?.cConteudo || caracEnd?.conteudo || '').trim().toLowerCase();

    // Filtro por dropdown de setor
    if (setorFiltro !== 'TODOS' && setorStr !== setorFiltro.toLowerCase()) {
      return false;
    }

    const termo = busca.toLowerCase().trim();
    if (!termo) return true;

    const bateLote = prod.lotes?.some(l => (l.ean || '').toLowerCase().includes(termo));

    return nome.includes(termo) ||
      codigo.includes(termo) ||
      ean.includes(termo) ||
      setorStr.includes(termo) ||
      endStr.includes(termo) ||
      bateLote;
  });

  // PAGINAÇÃO
  const [paginaAtual, setPaginaAtual] = useState(1);
  const itensPorPagina = 100;

  useEffect(() => {
    setPaginaAtual(1); // Volta para a primeira página ao buscar ou mudar setor
  }, [busca, setorFiltro]);

  const indexUltimoItem = paginaAtual * itensPorPagina;
  const indexPrimeiroItem = indexUltimoItem - itensPorPagina;
  const produtosPaginados = produtosFiltrados.slice(indexPrimeiroItem, indexUltimoItem);
  const totalPaginas = Math.max(1, Math.ceil(produtosFiltrados.length / itensPorPagina));

  // Renderizador de badge corporativo para a Validade
  const renderValidadeBadge = (produto) => {
    let dataString = produto.data_validade || produto.validade;
    let lotesCount = 0;

    // Se houver lotes, pegar o lote ativo com a validade mais próxima (FEFO)
    if (produto.lotes && produto.lotes.length > 0) {
      const lotesAtivos = produto.lotes.filter(l => l.quantidade > 0);
      lotesCount = lotesAtivos.length;
      if (lotesAtivos.length > 0) {
        lotesAtivos.sort((a, b) => new Date(a.validade) - new Date(b.validade));
        dataString = lotesAtivos[0].validade;
      }
    }

    if (!dataString) return <span style={{ color: 'var(--cor-texto-secundario)', fontSize: '0.8rem' }}>-</span>;

    const dataVal = new Date(dataString);
    const utcDate = new Date(dataVal.getTime() + dataVal.getTimezoneOffset() * 60000);
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);

    const limiteProximo = new Date();
    limiteProximo.setDate(limiteProximo.getDate() + 30);

    // Default: No Prazo (Verde/Neutro)
    let corBase = '#10b981'; // success
    let bgBase = 'rgba(16, 185, 129, 0.1)';
    let borderBase = 'rgba(16, 185, 129, 0.2)';
    let icon = <CheckCircle size={14} />;

    if (utcDate < hoje) {
      // Vencido (Vermelho)
      corBase = '#ef4444';
      bgBase = 'rgba(239, 68, 68, 0.1)';
      borderBase = 'rgba(239, 68, 68, 0.2)';
      icon = <AlertTriangle size={14} />;
    } else if (utcDate <= limiteProximo) {
      // Próximo de Vencer (Laranja)
      corBase = '#f59e0b';
      bgBase = 'rgba(245, 158, 11, 0.1)';
      borderBase = 'rgba(245, 158, 11, 0.2)';
      icon = <Clock size={14} />;
    }

    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{
          fontSize: '0.72rem', fontWeight: '600',
          color: corBase,
          backgroundColor: bgBase,
          padding: '2px 6px', borderRadius: '4px',
          display: 'inline-flex', alignItems: 'center', gap: '4px',
          whiteSpace: 'nowrap', border: `1px solid ${borderBase}`,
          boxShadow: '0 1px 2px rgba(0,0,0,0.02)',
          letterSpacing: '0.01em'
        }}>
          {icon}
          <span>{utcDate.toLocaleDateString('pt-BR')}</span>

          {lotesCount > 1 && (
            <span style={{
              fontSize: '0.65rem',
              opacity: 0.8,
              marginLeft: '2px',
              paddingLeft: '3px'
            }}>
              {lotesCount} lotes
            </span>
          )}
        </span>
      </div>
    );
  };

  return (
    <div className={styles['dashboard-container']}>
      <header className={styles['dashboard-header']}>
        <div className={styles['header-title']}>
          <div className={styles['icon-highlight']}>
            <Boxes size={22} />
          </div>
          <div>
            <h1>Estoque Atual</h1>
            <p>Visão geral de todos os produtos cadastrados</p>
          </div>
        </div>

        <div className={styles['header-actions']}>
          {/* Filtro Dropdown por Setor */}
          <div className={styles['select-setor-box']}>
            <Layers size={14} className={styles['setor-icon']} />
            <select
              value={setorFiltro}
              onChange={(e) => setSetorFiltro(e.target.value)}
              className={styles['select-setor']}
              title="Filtrar por Setor"
            >
              <option value="TODOS">Todos os Setores ({listaSetores.length})</option>
              {listaSetores.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <div className={styles['search-box']}>
            <Search size={14} className={styles['search-icon']} />
            <input
              type="text"
              placeholder="Buscar por nome, código, setor, endereço..."
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>
          <button
            className={styles['btn-refresh']}
            onClick={handleSincronizarTodosOmie}
            disabled={syncingBulk}
            title="Sincronizar todos os saldos com a Omie"
          >
            <RefreshCw size={14} className={syncingBulk ? styles['spin'] : ''} />
            <span style={{ marginLeft: '4px', fontSize: '0.78rem' }}>
              {syncingBulk ? 'Sincronizando...' : 'Sync Omie'}
            </span>
          </button>
          <button className={styles['btn-refresh']} onClick={fetchProdutos} title="Atualizar dados">
            <RefreshCw size={14} className={loading ? styles['spin'] : ''} />
          </button>
          
        </div>
      </header>

      <main className={styles['dashboard-content']}>
        {loading && produtos.length === 0 && (
          <div className={`${styles['state-container']} ${styles['loading']}`}>
            <div className={styles['loader']}></div>
            <p>Carregando produtos do sistema...</p>
          </div>
        )}

        {error && !loading && produtos.length === 0 && (
          <div className={`${styles['state-container']} ${styles['error']}`}>
            <AlertCircle size={48} className={styles['error-icon']} />
            <h2>Erro na Sincronização</h2>
            <p>{error}</p>
            <button className={styles['btn-retry']} onClick={fetchProdutos}>Tentar Novamente</button>
          </div>
        )}

        {(!loading || produtos.length > 0) && !error && produtosFiltrados.length === 0 && (
          <div className={`${styles['state-container']} ${styles['empty']}`}>
            <Package size={48} className={styles['empty-icon']} />
            <h2>Nenhum produto encontrado</h2>
            <p>{busca ? 'Nenhum resultado para a busca atual.' : 'Seu banco de dados parece estar vazio.'}</p>
          </div>
        )}

        {/* Barra de Legenda de Classificação de Medida */}
        {/* Container de Legendas (Classificação de Medida + Status de Compras) */}
        <div className={styles['container-legendas']}>
          {/* Lado Esquerdo: Classificação de Medida */}
          <div className={styles['legenda-lado-esquerdo']}>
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

          <div className={styles['legenda-divisor']} />

          {/* Lado Direito: Status do Compras (Carrinho) */}
          <div className={styles['legenda-lado-direito']}>
            <span className={styles['legenda-titulo']}>
              <ShoppingCart size={11} color="var(--cor-destaque)" />
              Status Compras:
            </span>
            <div className={styles['legenda-itens']}>
              <span className={styles['legenda-item']} title="Itens solicitados aguardando cotação de preços">
                <span className={styles['legenda-dot']} style={{ backgroundColor: '#eab308' }} />
                <span>Cotação</span>
              </span>
              <span className={styles['legenda-item']} title="Cotação em andamento ou aguardando aprovação">
                <span className={styles['legenda-dot']} style={{ backgroundColor: '#f97316' }} />
                <span>Orçamento</span>
              </span>
              <span className={styles['legenda-item']} title="Pedido de compra gerado na Omie com fornecedor definido">
                <span className={styles['legenda-dot']} style={{ backgroundColor: '#3b82f6' }} />
                <span>Pedido Omie</span>
              </span>
              <span className={styles['legenda-item']} title="Pedido faturado pelo fornecedor aguardando chegada e conferência física">
                <span className={styles['legenda-dot']} style={{ backgroundColor: '#a855f7' }} />
                <span>Aguardando NF-e</span>
              </span>
            </div>
          </div>
        </div>

        {produtosFiltrados.length > 0 && (
          <div className={styles['table-container']}>
            <table className={styles['products-table']}>
              <thead>
                <tr>
                  <th className={styles['th-codigo']}>Código</th>
                  <th className={styles['th-descricao']}>Descrição</th>
                  <th className={styles['th-setor']}>Setor</th>
                  <th className={styles['th-endereco']}>Endereço</th>
                  <th className={styles['th-marca']}>Marca</th>
                  <th className={styles['th-validade']}>Validade</th>
                  <th className={styles['th-estoque']}>Estoque</th>
                  <th className={styles['th-compra']}>Em Compra</th>
                </tr>
              </thead>
              <tbody>
                {produtosPaginados.map((produto, index) => {
                  return (
                    <tr
                      key={produto.codigo_produto || index}
                      className={styles['clickable-row']}
                    >
                      <td className={styles['col-codigo']} onClick={() => setProdutoSelecionadoParaModal(produto)}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span className={styles['product-code']}>
                            <Box size={11} className={styles['table-icon']} /> {produto.codigo || '-'}
                          </span>
                          {(() => {
                            const tipo = obterTipoUnidade(produto.unidade);
                            let Icone = Package;
                            let sigla = 'UN';
                            let rotulo = 'Peça / Unidade';

                            if (tipo === 'PESO') {
                              Icone = Scale;
                              sigla = 'KG';
                              rotulo = 'Peso / Granel';
                            } else if (tipo === 'METRO') {
                              Icone = Ruler;
                              sigla = 'M';
                              rotulo = 'Metragem Linear';
                            } else if (tipo === 'LIQUIDO') {
                              Icone = Droplets;
                              sigla = 'L';
                              rotulo = 'Líquido / Litros';
                            }

                            return (
                              <span
                                className={styles['badge-unidade-medida']}
                                title={`${rotulo} (${produto.unidade || 'UN'})`}
                              >
                                <Icone size={10} />
                                <span>{sigla}</span>
                              </span>
                            );
                          })()}
                        </div>
                      </td>
                      <td className={styles['col-descricao']} onClick={() => setProdutoSelecionadoParaModal(produto)}>
                        <span className={styles['product-title']}>
                          {produto.descricao || 'Produto sem nome'}
                        </span>
                      </td>
                      <td className={styles['col-setor']} onClick={() => setProdutoSelecionadoParaModal(produto)}>
                        {(() => {
                          const c = produto.caracteristicas || [];
                          const caracSetor = c.find(x => (x.cNomeCaract || x.nome || x.cNomeCaracteristica)?.toUpperCase() === 'SETOR');
                          const setorTxt = produto.setor || caracSetor?.cConteudo || caracSetor?.conteudo;
                          if (!setorTxt) return <span style={{ color: 'var(--cor-texto-secundario)', fontSize: '0.8rem' }}>-</span>;
                          return (
                            <span className={styles['badge-setor']}>
                              {setorTxt}
                            </span>
                          );
                        })()}
                      </td>
                      <td className={styles['col-endereco']}>
                        <span className={styles['product-brand']}>
                          {(() => {
                            const c = produto.caracteristicas || [];
                            const endereco = c.find(x => x.cNomeCaract?.toUpperCase() === 'ENDEREÇO');
                            if (endereco) return endereco.cConteudo;
                            const corredor = c.find(x => x.cNomeCaract?.toUpperCase() === 'CORREDOR');
                            const prateleira = c.find(x => x.cNomeCaract?.toUpperCase() === 'PRATELEIRA');
                            if (corredor || prateleira) return `Corr: ${corredor?.cConteudo || '-'} / Prat: ${prateleira?.cConteudo || '-'}`;
                            return produto.endereco || '-';
                          })()}
                        </span>
                      </td>
                      <td className={styles['col-marca']}>
                        <span className={styles['product-brand']}>
                          {produto.marca || produto.caracteristicas?.find(c => c.cNomeCaract?.toUpperCase() === 'MARCA')?.cConteudo || '-'}
                        </span>
                      </td>
                      <td className={styles['col-validade']}>
                        {renderValidadeBadge(produto)}
                      </td>
                      <td className={styles['col-estoque']}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '3px', fontSize: '0.78rem', fontWeight: 'bold', whiteSpace: 'nowrap' }}>
                          <span style={{ color: (produto.quantidade_estoque < 0 ? 'var(--cor-erro)' : 'var(--cor-sucesso)'), backgroundColor: (produto.quantidade_estoque < 0 ? 'rgba(239, 68, 68, 0.1)' : 'rgba(16, 185, 129, 0.1)'), padding: '1px 5px', borderRadius: '3px' }}>
                            {formatarQuantidadeComUnidade(produto.quantidade_estoque, produto.unidade)}
                          </span>
                          <span style={{ color: 'var(--cor-texto-secundario)', fontWeight: 'normal', fontSize: '0.7rem' }}>/</span>
                          <span style={{ color: 'var(--cor-erro)', backgroundColor: 'rgba(239, 68, 68, 0.1)', padding: '1px 5px', borderRadius: '3px' }} title="Estoque Mínimo">
                            {formatarQuantidade(produto.estoque_minimo, produto.unidade)}
                          </span>
                        </div>
                      </td>
                      <td className={styles['col-em-compra']}>
                        {produto.quantidade_pedida > 0 ? (() => {
                          const statusConf = obterStatusCompraConfig(produto.pedido_compras_info?.status_compras);
                          const reqId = produto.pedido_compras_info?.reqId;
                          const solicitante = produto.pedido_compras_info?.solicitante;
                          const qtdTexto = formatarQuantidadeComUnidade(produto.quantidade_pedida, produto.unidade);
                          const tooltipTexto = `${qtdTexto} • ${statusConf.label}${reqId ? ` (Req #${reqId})` : ''}${solicitante ? ` • Solicitado por: ${solicitante}` : ''}`;

                          return (
                            <span
                              title={tooltipTexto}
                              style={{
                                fontSize: '0.72rem',
                                fontWeight: 'bold',
                                color: 'var(--cor-texto-principal)',
                                backgroundColor: statusConf.corBg,
                                padding: '2px 6px',
                                borderRadius: '6px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                whiteSpace: 'nowrap',
                                border: `1px solid ${statusConf.corBorda}`,
                                cursor: 'pointer'
                              }}
                            >
                              <span
                                title={tooltipTexto}
                                style={{
                                  display: 'inline-block',
                                  width: '9px',
                                  height: '9px',
                                  borderRadius: '50%',
                                  backgroundColor: statusConf.corDot,
                                  boxShadow: `0 0 0 2px ${statusConf.corBorda}`,
                                  flexShrink: 0
                                }}
                              />
                              <ShoppingCart size={13} style={{ flexShrink: 0, opacity: 0.9 }} />
                              <span>{qtdTexto}</span>
                            </span>
                          );
                        })() : (
                          <span style={{ color: 'var(--cor-texto-secundario)', fontSize: '0.8rem' }}>-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Controles de Paginação */}
            <div className={styles['pagination']}>
              <button
                onClick={() => setPaginaAtual(p => Math.max(1, p - 1))}
                disabled={paginaAtual === 1}
                className={styles['btn-page']}
              >
                Anterior
              </button>

              <span className={styles['page-info']}>
                Página <strong>{paginaAtual}</strong> de {totalPaginas}
                <span className={styles['page-count']}>({produtosFiltrados.length} itens)</span>
              </span>

              <button
                onClick={() => setPaginaAtual(p => Math.min(totalPaginas, p + 1))}
                disabled={paginaAtual === totalPaginas}
                className={styles['btn-page']}
              >
                Próxima
              </button>
            </div>
          </div>
        )}

        {produtoSelecionadoParaModal && (
          <ProdutoModal
            produto={produtoSelecionadoParaModal}
            onClose={() => setProdutoSelecionadoParaModal(null)}
            fetchProdutosGlobal={fetchProdutos}
          />
        )}
      </main>
    </div>
  );
};

export default Estoque;
