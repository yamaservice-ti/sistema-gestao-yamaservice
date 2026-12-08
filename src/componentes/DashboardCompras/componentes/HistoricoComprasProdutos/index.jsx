import { useState, useEffect, useCallback } from 'react';
import { X, Search, RefreshCw, CheckCircle2, AlertTriangle, ShoppingCart, History } from 'lucide-react';
import styles from './HistoricoComprasProdutos.module.css';

const formatarMoeda = (valor) => {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(valor || 0));
};

const formatarData = (d) => {
  if (!d) return '-';
  const str = String(d).trim();
  if (/^\d{2}\/\d{2}\/\d{4}/.test(str)) {
    return str.substring(0, 10);
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    const partes = str.substring(0, 10).split('-');
    if (partes.length === 3) return `${partes[2]}/${partes[1]}/${partes[0]}`;
  }
  try {
    const dataObj = new Date(d);
    if (!isNaN(dataObj.getTime())) {
      return dataObj.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
    }
  } catch {
    // fallback
  }
  return str;
};

const HistoricoComprasProdutos = ({ produto, onClose, onUsarCompra }) => {
  const [historicoCompras, setHistoricoCompras] = useState([]);
  const [resumoCompras, setResumoCompras] = useState(null);
  const [loadingCompras, setLoadingCompras] = useState(false);
  const [comprasFeedback, setComprasFeedback] = useState(null);
  const [isSyncingCompras, setIsSyncingCompras] = useState(false);
  const [termoBuscaCompras, setTermoBuscaCompras] = useState('');

  const codigoProduto = produto?.codigo ? String(produto.codigo).trim() : '';
  const unidadeProduto = produto?.unidade || 'UN';

  const carregarHistoricoCompras = useCallback(async () => {
    if (!codigoProduto) return;
    try {
      setLoadingCompras(true);
      setComprasFeedback(null);
      const res = await fetch(`/api/produtos/${encodeURIComponent(codigoProduto)}/historico-compras`);
      if (res.ok) {
        const data = await res.json();
        setHistoricoCompras(Array.isArray(data?.compras) ? data.compras : []);
        setResumoCompras(data?.resumo || null);
      } else {
        throw new Error('Falha ao consultar histórico de compras');
      }
    } catch (err) {
      console.error('Erro ao buscar histórico de compras:', err);
      setHistoricoCompras([]);
      setResumoCompras(null);
      setComprasFeedback({ tipo: 'erro', mensagem: 'Não foi possível carregar o histórico de compras.' });
    } finally {
      setLoadingCompras(false);
    }
  }, [codigoProduto]);

  useEffect(() => {
    carregarHistoricoCompras();
  }, [carregarHistoricoCompras]);

  const handleSyncComprasOmie = async () => {
    try {
      setIsSyncingCompras(true);
      setComprasFeedback(null);
      const res = await fetch('/api/produtos/sincronizar-compras-omie', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limitePaginas: 20 })
      });
      const data = await res.json();
      if (data?.sucesso) {
        setComprasFeedback({
          tipo: 'sucesso',
          mensagem: 'Sincronização iniciada com a API da Omie! Atualizando registros em instantes...'
        });
        setTimeout(() => {
          carregarHistoricoCompras();
          setIsSyncingCompras(false);
        }, 4000);
      } else {
        throw new Error(data?.erro || 'Falha ao sincronizar');
      }
    } catch (err) {
      setComprasFeedback({
        tipo: 'erro',
        mensagem: 'Erro ao comunicar com a Omie: ' + err.message
      });
      setIsSyncingCompras(false);
    }
  };

  if (!produto) return null;

  const comprasFiltradas = historicoCompras.filter((c) => {
    if (!termoBuscaCompras.trim()) return true;
    const t = termoBuscaCompras.toLowerCase();
    const forn = String(c.fornecedorNome || '').toLowerCase();
    const doc = String(c.numeroDocumento || '').toLowerCase();
    const cnpj = String(c.fornecedorCnpj || '').toLowerCase();
    const dt = String(formatarData(c.dataCompra) || '').toLowerCase();
    return forn.includes(t) || doc.includes(t) || cnpj.includes(t) || dt.includes(t);
  });

  return (
    <div className={styles.modalOverlay} onClick={onClose}>
      <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <div className={styles.headerTitleGroup}>
            <div className={styles.headerIconBox}>
              <History size={20} />
            </div>
            <div className={styles.headerTexts}>
              <h3>
                <span>Histórico de Compras do Produto</span>
                {codigoProduto && <span className={styles.badgeCodigo}>{codigoProduto}</span>}
              </h3>
              <p title={produto.descricao || ''}>{produto.descricao || 'Produto sem descrição'}</p>
            </div>
          </div>
          <button type="button" className={styles.btnClose} onClick={onClose}>
            Fechar <X size={15} />
          </button>
        </div>

        <div className={styles.modalBody}>
          <div className={styles.toolbarRow}>
            <span className={styles.toolbarInfo}>
              Registros integrados de NF-e de Entrada, Pedidos de Compra Omie e Recebimentos do Almoxarifado.
            </span>

            <div className={styles.toolbarActions}>
              {historicoCompras.length > 0 && (
                <div className={styles.comprasSearchBox}>
                  <Search size={13} color="var(--cor-texto-secundario)" />
                  <input
                    type="text"
                    value={termoBuscaCompras}
                    onChange={(e) => setTermoBuscaCompras(e.target.value)}
                    placeholder="Filtrar fornecedor, NF/pedido ou data..."
                  />
                  {termoBuscaCompras && (
                    <button
                      type="button"
                      className={styles.btnClearSearch}
                      onClick={() => setTermoBuscaCompras('')}
                      title="Limpar filtro"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                className={styles.btnSecondaryCompras}
                onClick={carregarHistoricoCompras}
                disabled={loadingCompras}
                title="Recarregar histórico"
              >
                <RefreshCw size={12} className={loadingCompras ? styles.spin : ''} />
                <span>{loadingCompras ? 'Carregando...' : 'Atualizar'}</span>
              </button>

              <button
                type="button"
                className={styles.btnSyncOmieDestaque}
                onClick={handleSyncComprasOmie}
                disabled={isSyncingCompras}
                title="Buscar histórico de NF-e de entrada e pedidos de compra da Omie"
              >
                <RefreshCw size={12} className={isSyncingCompras ? styles.spin : ''} />
                <span>{isSyncingCompras ? 'Sincronizando...' : 'Sincronizar Compras Omie'}</span>
              </button>
            </div>
          </div>

          {comprasFeedback && (
            <div className={comprasFeedback.tipo === 'sucesso' ? styles.alertSucesso : styles.alertErro}>
              {comprasFeedback.tipo === 'sucesso' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
              <span>{comprasFeedback.mensagem}</span>
            </div>
          )}

          {resumoCompras && resumoCompras.totalCompras > 0 && (
            <div className={styles.kpiComprasGrid}>
              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Último Preço Pago</span>
                <strong className={styles.kpiValorDestaque}>
                  {formatarMoeda(resumoCompras.ultimoPreco)}
                </strong>
                <small className={styles.kpiSub} title={`${formatarData(resumoCompras.ultimaCompraData)} ${resumoCompras.ultimoFornecedor ? `• ${resumoCompras.ultimoFornecedor}` : ''}`}>
                  {formatarData(resumoCompras.ultimaCompraData)} {resumoCompras.ultimoFornecedor ? `• ${resumoCompras.ultimoFornecedor}` : ''}
                </small>
              </div>

              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Menor Preço Histórico</span>
                <strong className={styles.kpiValorSucesso}>
                  {formatarMoeda(resumoCompras.menorPreco)}
                </strong>
                <small className={styles.kpiSub}>Melhor valor registrado</small>
              </div>

              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Preço Médio</span>
                <strong className={styles.kpiValor}>
                  {formatarMoeda(resumoCompras.precoMedio)}
                </strong>
                <small className={styles.kpiSub}>Média geral de compras</small>
              </div>

              <div className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Total Comprado</span>
                <strong className={styles.kpiValor}>
                  {resumoCompras.totalQuantidade} {unidadeProduto}
                </strong>
                <small className={styles.kpiSub}>{resumoCompras.totalCompras} compra(s) registrada(s)</small>
              </div>
            </div>
          )}

          {loadingCompras ? (
            <div className={styles.comprasLoading}>
              <RefreshCw size={22} className={styles.spin} color="var(--cor-destaque)" />
              <span>Consultando histórico de compras...</span>
            </div>
          ) : historicoCompras.length > 0 ? (
            <div className={styles.tabelaScrollContainer}>
              <table className={styles.tabelaGenerica}>
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Nº Pedido / NF</th>
                    <th>Fornecedor</th>
                    <th className={styles.textRight}>Quantidade</th>
                    <th className={styles.textRight}>Valor Unitário</th>
                    <th className={styles.textRight}>Valor Total</th>
                    <th style={{ textAlign: 'center' }}>Origem</th>
                    {typeof onUsarCompra === 'function' && (
                      <th style={{ textAlign: 'center' }}>Ação</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {comprasFiltradas.map((compra, index) => (
                    <tr key={compra.id || index} className={index === 0 ? styles.rowHighlight : ''}>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {formatarData(compra.dataCompra)}
                      </td>
                      <td style={{ fontWeight: 'bold' }}>
                        {compra.numeroDocumento || '-'}
                      </td>
                      <td>
                        <div style={{ fontWeight: '600' }}>{compra.fornecedorNome || 'Fornecedor Cadastrado'}</div>
                        {compra.fornecedorCnpj && (
                          <div style={{ fontSize: '0.72rem', color: 'var(--cor-texto-secundario)' }}>
                            CNPJ: {compra.fornecedorCnpj}
                          </div>
                        )}
                      </td>
                      <td className={styles.textRight} style={{ fontFamily: 'monospace' }}>
                        {compra.quantidade} {compra.unidade || unidadeProduto}
                      </td>
                      <td className={styles.textRight} style={{ fontWeight: 'bold' }}>
                        {formatarMoeda(compra.valorUnitario)}
                      </td>
                      <td className={styles.textRight} style={{ fontWeight: 'bold', color: 'var(--cor-destaque)' }}>
                        {formatarMoeda(compra.valorTotal)}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <span
                          className={
                            compra.origem === 'OMIE_NFE'
                              ? styles.badgeOrigemNFe
                              : compra.origem === 'OMIE'
                              ? styles.badgeOrigemOmie
                              : styles.badgeOrigemAlmox
                          }
                        >
                          {compra.origemLabel || compra.origem || 'Histórico'}
                        </span>
                      </td>
                      {typeof onUsarCompra === 'function' && (
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            className={styles.btnUsarNaCotacao}
                            onClick={() => onUsarCompra(compra)}
                            title="Adicionar este fornecedor e valor unitário na disputa da cotação"
                          >
                            <ShoppingCart size={12} />
                            <span>Usar na Cotação</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className={styles.emptyCompras}>
              <ShoppingCart size={32} color="var(--cor-texto-secundario)" />
              <p style={{ margin: '6px 0 2px', fontSize: '0.9rem', color: 'var(--cor-texto-principal)' }}>
                <strong>Nenhuma compra registrada para este produto</strong>
              </p>
              <span style={{ fontSize: '0.78rem', maxWidth: '420px', textAlign: 'center', lineHeight: '1.4' }}>
                O produto ainda não teve compras registradas ou as notas de entrada/pedidos ainda não foram sincronizados da Omie.
              </span>
              <button
                type="button"
                className={styles.btnSyncOmieDestaque}
                style={{ marginTop: '10px' }}
                onClick={handleSyncComprasOmie}
                disabled={isSyncingCompras}
              >
                <RefreshCw size={12} className={isSyncingCompras ? styles.spin : ''} />
                <span>{isSyncingCompras ? 'Sincronizando com a Omie...' : 'Sincronizar Compras Omie'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default HistoricoComprasProdutos;
