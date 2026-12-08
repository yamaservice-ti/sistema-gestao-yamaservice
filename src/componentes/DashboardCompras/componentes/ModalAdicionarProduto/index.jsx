import React, { useState, useEffect } from 'react';
import { Search, X, Check, PackagePlus, Package, Sparkles, Plus, Info, Tag } from 'lucide-react';
import styles from './ModalAdicionarProduto.module.css';
import {
  permiteDecimais,
  obterRotuloUnidade,
  normalizarUnidade
} from '../../../../utils/classificadorUnidades';

const UNIDADES_MEDIDA = [
  'UN', 'PC', 'KG', 'L', 'M', 'CX', 'PAR', 'KT', 'ROLO', 'LATA', 'TAMBOR', 'GL'
];

const ModalAdicionarProduto = ({ isOpen, onClose, onConfirm }) => {
  // Controle de Abas: 'estoque' | 'novo'
  const [abaAtiva, setAbaAtiva] = useState('estoque');

  // Estado para Catálogo / Estoque
  const [termoBusca, setTermoBusca] = useState('');
  const [produtos, setProdutos] = useState([]);
  const [loading, setLoading] = useState(false);
  const [produtoSelecionado, setProdutoSelecionado] = useState(null);
  const [quantidade, setQuantidade] = useState('1');

  // Estado para Novo Produto (Fora do Estoque)
  const [descricaoNovo, setDescricaoNovo] = useState('');
  const [quantidadeNovo, setQuantidadeNovo] = useState('1');
  const [unidadeNovo, setUnidadeNovo] = useState('UN');
  const [precoEstimado, setPrecoEstimado] = useState('');
  const [observacaoNovo, setObservacaoNovo] = useState('');
  const [gerarCodigoPRD, setGerarCodigoPRD] = useState(false);
  const [proximoPrdNumero, setProximoPrdNumero] = useState(11568);
  const [ultimoPrdCodigo, setUltimoPrdCodigo] = useState('');
  const [codigoControle, setCodigoControle] = useState(() => `NOVO-${Math.floor(1000 + Math.random() * 9000)}`);

  // Busca do próximo código PRD para sugestão opcional
  useEffect(() => {
    if (!isOpen) return;
    const buscarProximoPRD = async () => {
      try {
        const res = await fetch('/api/produtos/proximo-codigo');
        if (res.ok) {
          const dados = await res.json();
          if (dados.proximoNumero) {
            setProximoPrdNumero(dados.proximoNumero);
            setUltimoPrdCodigo(dados.ultimoCodigo || '');
          }
        }
      } catch (err) {
        console.warn('Erro ao carregar próximo código PRD:', err);
      }
    };
    buscarProximoPRD();
  }, [isOpen]);

  // Busca produtos no catálogo com debounce
  useEffect(() => {
    if (!isOpen || abaAtiva !== 'estoque') return;

    const delayDebounceFn = setTimeout(() => {
      if (termoBusca.trim().length >= 2) {
        buscarProdutos(termoBusca.trim());
      } else {
        setProdutos([]);
      }
    }, 350);

    return () => clearTimeout(delayDebounceFn);
  }, [termoBusca, abaAtiva, isOpen]);

  // Reset do estado ao abrir/fechar
  useEffect(() => {
    if (isOpen) {
      setAbaAtiva('estoque');
      setTermoBusca('');
      setProdutos([]);
      setProdutoSelecionado(null);
      setQuantidade('1');
      setDescricaoNovo('');
      setQuantidadeNovo('1');
      setUnidadeNovo('UN');
      setPrecoEstimado('');
      setObservacaoNovo('');
      setGerarCodigoPRD(false);
      setCodigoControle(`NOVO-${Math.floor(1000 + Math.random() * 9000)}`);
    }
  }, [isOpen]);

  const buscarProdutos = async (termo) => {
    setLoading(true);
    try {
      const response = await fetch(`/api/produtos?busca=${encodeURIComponent(termo)}`);
      if (!response.ok) throw new Error('Falha ao buscar produtos');
      const data = await response.json();
      setProdutos(Array.isArray(data) ? data.slice(0, 50) : []);
    } catch (error) {
      console.error('Erro ao buscar produtos:', error);
      setProdutos([]);
    } finally {
      setLoading(false);
    }
  };

  const proximoCodigoSugerido = `PRD${String(proximoPrdNumero || 11568).padStart(5, '0')}`;
  const codigoGeradoFinal = gerarCodigoPRD ? proximoCodigoSugerido : codigoControle;

  const handleConfirm = () => {
    if (abaAtiva === 'estoque') {
      if (!produtoSelecionado || !quantidade || Number(quantidade) <= 0) return;
      const qtdNum = Number(quantidade);
      const un = produtoSelecionado.unidade || 'UN';
      if (!permiteDecimais(un) && !Number.isInteger(qtdNum)) {
        alert(`Produtos com unidade "${obterRotuloUnidade(un)}" aceitam apenas quantidades inteiras.`);
        return;
      }
      onConfirm(produtoSelecionado, qtdNum);
    } else {
      if (!descricaoNovo.trim() || !quantidadeNovo || Number(quantidadeNovo) <= 0) return;
      const qtdNum = Number(quantidadeNovo);
      const un = normalizarUnidade(unidadeNovo || 'UN');
      if (!permiteDecimais(un) && !Number.isInteger(qtdNum)) {
        alert(`Produtos com unidade "${obterRotuloUnidade(un)}" aceitam apenas quantidades inteiras.`);
        return;
      }

      const produtoNovo = {
        codigo: codigoGeradoFinal,
        descricao: descricaoNovo.trim().toUpperCase(),
        unidade: un,
        valor_unitario: precoEstimado ? Number(precoEstimado) : 0,
        isItemNovo: true,
        aguardaPrdEntrada: !gerarCodigoPRD,
        observacao: observacaoNovo.trim()
      };
      onConfirm(produtoNovo, qtdNum);
    }
    onClose();
  };

  if (!isOpen) return null;

  const podeConfirmar = abaAtiva === 'estoque'
    ? (Boolean(produtoSelecionado) && Number(quantidade) > 0)
    : (Boolean(descricaoNovo.trim()) && Number(quantidadeNovo) > 0);

  return (
    <div className={styles.modalOverlay}>
      <div className={styles.modalContent}>
        {/* CABEÇALHO */}
        <div className={styles.modalHeader}>
          <div className={styles.headerTitleBox}>
            <div className={styles.headerIcon}>
              <PackagePlus size={22} />
            </div>
            <div>
              <h2>Adicionar Produto à Requisição</h2>
              <p>Adicione itens do estoque ou novos produtos solicitados</p>
            </div>
          </div>
          <button className={styles.closeBtn} onClick={onClose} title="Fechar">
            <X size={22} />
          </button>
        </div>

        {/* ABAS DE SELEÇÃO */}
        <div className={styles.abasContainer}>
          <button
            type="button"
            className={`${styles.abaBotao} ${abaAtiva === 'estoque' ? styles.abaAtiva : ''}`}
            onClick={() => setAbaAtiva('estoque')}
          >
            <Package size={17} />
            <span>Produto do Estoque</span>
          </button>

          <button
            type="button"
            className={`${styles.abaBotao} ${abaAtiva === 'novo' ? styles.abaAtiva : ''}`}
            onClick={() => setAbaAtiva('novo')}
          >
            <Sparkles size={17} />
            <span>Novo Produto (Fora do Estoque)</span>
          </button>
        </div>

        {/* CORPO DO MODAL */}
        <div className={styles.modalBody}>
          {/* ======================================================== */}
          {/* ABA 1: PRODUTO DO ESTOQUE                                */}
          {/* ======================================================== */}
          {abaAtiva === 'estoque' && (
            <div className={styles.searchSection}>
              <label className={styles.labelSecao}>Buscar Produto no Almoxarifado / Omie:</label>
              <div className={styles.searchBar}>
                <Search size={20} className={styles.searchIcon} />
                <input
                  type="text"
                  placeholder="Digite o código (PRD...) ou nome do produto..."
                  value={termoBusca}
                  onChange={(e) => setTermoBusca(e.target.value)}
                  autoFocus
                />
              </div>

              {loading && <div className={styles.loading}>Buscando produtos no estoque...</div>}

              {/* Lista de resultados da busca */}
              {produtos.length > 0 && !produtoSelecionado && (
                <div className={styles.listaProdutos}>
                  {produtos.map(prod => (
                    <div
                      key={prod.codigo}
                      className={styles.produtoItem}
                      onClick={() => setProdutoSelecionado(prod)}
                    >
                      <span className={styles.badgeItem}>{prod.codigo}</span>
                      <span className={styles.descItem}>{prod.descricao}</span>
                      <span className={styles.unidadeItem}>{prod.unidade || 'UN'}</span>
                      <span className={styles.estoqueItem}>Saldo: {prod.quantidade_estoque ?? 0}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Nenhum produto encontrado: Oferece atalho direto para criar como novo */}
              {produtos.length === 0 && termoBusca.trim().length >= 2 && !loading && !produtoSelecionado && (
                <div className={styles.noResultsBox}>
                  <p>Nenhum produto encontrado no estoque para <strong>"{termoBusca}"</strong>.</p>
                  <button
                    type="button"
                    className={styles.btnCriarNovoAtalho}
                    onClick={() => {
                      setAbaAtiva('novo');
                      setDescricaoNovo(termoBusca.trim());
                    }}
                  >
                    <Plus size={16} /> Cadastrar como Novo Produto
                  </button>
                </div>
              )}

              {/* Produto Selecionado */}
              {produtoSelecionado && (
                <div className={styles.substituicaoForm}>
                  <div className={styles.itemSelecionadoBox}>
                    <div className={styles.selecionadoHeader}>
                      <Check size={18} color="var(--cor-sucesso)" />
                      <span>Produto Selecionado:</span>
                      <button
                        type="button"
                        className={styles.btnTrocar}
                        onClick={() => setProdutoSelecionado(null)}
                      >
                        Trocar Produto
                      </button>
                    </div>
                    <div className={styles.cardItemOriginal}>
                      <span className={styles.badge}>{produtoSelecionado.codigo}</span>
                      <span className={styles.descricao}>{produtoSelecionado.descricao}</span>
                      <span className={styles.tagUnidade}>({produtoSelecionado.unidade || 'UN'})</span>
                    </div>
                  </div>

                  <div className={styles.quantidadeSection}>
                    <label>
                      <PackagePlus size={16} /> Quantidade a Solicitar:
                    </label>
                    <input
                      type="number"
                      placeholder="Ex: 10"
                      value={quantidade}
                      onChange={(e) => setQuantidade(e.target.value)}
                      min={permiteDecimais(produtoSelecionado?.unidade) ? "0.01" : "1"}
                      step={permiteDecimais(produtoSelecionado?.unidade) ? "any" : "1"}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ======================================================== */}
          {/* ABA 2: NOVO PRODUTO (FORA DO ESTOQUE)                    */}
          {/* ======================================================== */}
          {abaAtiva === 'novo' && (
            <div className={styles.formNovoProduto}>
              <div className={styles.bannerInfoNovo}>
                <Info size={17} />
                <span>
                  Cadastre um produto ou material novo que ainda <strong>não existe no estoque</strong>. Ele entrará na requisição pronto para cotação com os fornecedores.
                </span>
              </div>

              {/* Bloco de Código Gerado e Opção PRD */}
              <div className={styles.blocoCodigoGerado}>
                <div className={styles.codigoGeradoHeader}>
                  <div className={styles.codigoGeradoInfo}>
                    <Tag size={16} className={styles.iconeCodigo} />
                    <span className={styles.labelCodigoGerado}>Código Gerado:</span>
                    <code className={gerarCodigoPRD ? styles.codigoValorPRD : styles.codigoValorNovo}>
                      {codigoGeradoFinal}
                    </code>
                    <span className={gerarCodigoPRD ? styles.badgeTipoPRD : styles.badgeTipoNovo}>
                      {gerarCodigoPRD ? 'Código Oficial Omie' : 'Código de Controle Provisório'}
                    </span>
                  </div>
                  <span className={styles.tagOpcional}>Opcional associar PRD</span>
                </div>

                <div className={styles.opcaoPRDLinha}>
                  <label className={styles.checkboxPRDLabel}>
                    <input
                      type="checkbox"
                      checked={gerarCodigoPRD}
                      onChange={(e) => setGerarCodigoPRD(e.target.checked)}
                      className={styles.checkboxInput}
                    />
                    <span>
                      Associar código PRD a este produto agora (Sugerido: <strong style={{ color: 'var(--cor-destaque)' }}>{proximoCodigoSugerido}</strong>)
                    </span>
                  </label>
                  {ultimoPrdCodigo && (
                    <span className={styles.detalheUltimoPRD}>
                      (Último no sistema: {ultimoPrdCodigo})
                    </span>
                  )}
                </div>

                <p className={styles.ajudaPRD}>
                  {gerarCodigoPRD
                    ? `O item receberá o código oficial ${proximoCodigoSugerido} já nesta requisição e integrará com o catálogo Omie.`
                    : 'A geração de código PRD não é obrigatória agora. O item usará o código de controle provisório e o PRD oficial poderá ser gerado na Entrada do Estoque.'}
                </p>
              </div>

              {/* Campos do Novo Produto */}
              <div className={styles.gridNovoProduto}>
                {/* Descrição */}
                <div className={styles.campoGrupoFull}>
                  <label>Descrição do Produto / Material: *</label>
                  <input
                    type="text"
                    placeholder="Ex: Sensor Indutivo M18 24V PNP / Mangueira Hidráulica 1/2..."
                    value={descricaoNovo}
                    onChange={(e) => setDescricaoNovo(e.target.value)}
                    className={styles.inputTexto}
                    autoFocus
                  />
                </div>

                {/* Quantidade */}
                <div className={styles.campoGrupo}>
                  <label>Quantidade Solicitada: *</label>
                  <input
                    type="number"
                    min={permiteDecimais(unidadeNovo) ? "0.01" : "1"}
                    step={permiteDecimais(unidadeNovo) ? "any" : "1"}
                    placeholder="Ex: 1"
                    value={quantidadeNovo}
                    onChange={(e) => setQuantidadeNovo(e.target.value)}
                    className={styles.inputTexto}
                  />
                </div>

                {/* Unidade */}
                <div className={styles.campoGrupo}>
                  <label>Unidade de Medida:</label>
                  <select
                    value={unidadeNovo}
                    onChange={(e) => setUnidadeNovo(e.target.value)}
                    className={styles.selectInput}
                  >
                    {UNIDADES_MEDIDA.map(u => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>

                {/* Preço Unitário Estimado (Opcional) */}
                <div className={styles.campoGrupo}>
                  <label>Preço Unit. Estimado (R$):</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Ex: 150.00 (Opcional)"
                    value={precoEstimado}
                    onChange={(e) => setPrecoEstimado(e.target.value)}
                    className={styles.inputTexto}
                  />
                </div>

                {/* Observações / Especificações */}
                <div className={styles.campoGrupoFull}>
                  <label>Especificações Técnicas / Observação (Opcional):</label>
                  <input
                    type="text"
                    placeholder="Ex: Marca recomendada, modelo blindado, voltagem 24V..."
                    value={observacaoNovo}
                    onChange={(e) => setObservacaoNovo(e.target.value)}
                    className={styles.inputTexto}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RODAPÉ DO MODAL */}
        <div className={styles.modalFooter}>
          <button type="button" className={styles.btnCancelar} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className={styles.btnConfirmar}
            disabled={!podeConfirmar}
            onClick={handleConfirm}
          >
            Adicionar à Requisição
          </button>
        </div>
      </div>
    </div>
  );
};

export default ModalAdicionarProduto;
