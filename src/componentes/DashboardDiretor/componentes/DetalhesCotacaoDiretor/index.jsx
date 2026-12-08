import React from 'react';
import { Building2, Check } from 'lucide-react';
import {
  deduplicarCotacoes,
  obterDetalhesCotacaoItem,
  calcularBreakdownCotacaoRequisicao,
  obterDescontoGlobalFornecedor,
  formatarDescontoItemTexto
} from '../../../../utils/cotacoesHelper';

const formatBrl = (val) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(val) || 0);

const prepararCotacaoParaExibicao = (cot, req) => {
  if (!cot) return null;
  const fornId = String(cot.fornecedorId || cot.fornecedor || '');
  if (!fornId) return cot;
  const dg = obterDescontoGlobalFornecedor(req, fornId);
  return {
    ...cot,
    descontoGeral: dg.tipo === 'percentual' ? dg.valor : 0
  };
};

/**
 * Bloco compartilhado pela Diretoria (Pendentes e Histórico) para renderizar
 * cards comparativos de fornecedores, planilha desktop (com coluna Imposto IPI/ST),
 * cartões mobile e rodapé financeiro discriminado (Produtos + Descontos + Impostos + Frete = Total).
 */
const DetalhesCotacaoDiretor = ({
  req,
  itens = [],
  isCotacao = false,
  resumoFornecedores = [],
  valorTotal = 0,
  obterCotacaoVencedora,
  getNomeFornecedor,
  styles,
  totalLabel = 'Total'
}) => {
  const breakdown = calcularBreakdownCotacaoRequisicao(req);
  const valorTotalFinal = Number(valorTotal) > 0 ? Number(valorTotal) : breakdown.totalGeral;
  const temEncargos = (breakdown.totalDescontos || 0) > 0 || breakdown.totalImpostos > 0 || breakdown.totalFrete > 0;

  return (
    <>
      {isCotacao && resumoFornecedores.length > 0 && (
        <div className={styles.secaoResumoFornecedores}>
          <div className={styles.resumoFornecedoresHeader}>
            <Building2 size={15} style={{ color: 'var(--cor-destaque)' }} />
            <span className={styles.resumoFornecedoresTitulo}>
              Fornecedores Participantes da Cotação ({resumoFornecedores.length})
            </span>
          </div>
          <div className={styles.gridFornecedoresResumo}>
            {resumoFornecedores.map((fResumo) => {
              const temEncargosFornSel = (fResumo.totalDescontos || 0) > 0 || (fResumo.totalImpostos || 0) > 0 || (fResumo.frete || 0) > 0;
              const temEncargosFornGlob = (fResumo.totalDescontosGeral || 0) > 0 || (fResumo.totalImpostosGeral || 0) > 0 || (fResumo.frete || 0) > 0;
              const dgCfg = fResumo.descontoGlobalConfig;
              const descGlobalBadge = dgCfg && dgCfg.valor > 0
                ? (dgCfg.tipo === 'valor' ? ` (-${formatBrl(dgCfg.valor)} global)` : ` (-${dgCfg.valor}% global)`)
                : '';

              return (
                <div
                  key={fResumo.fornId}
                  className={`${styles.cardFornResumo} ${fResumo.isVencedor ? styles.cardFornVencedor : styles.cardFornConcorrente}`}
                >
                  <div className={styles.fornResumoTop}>
                    <span className={styles.fornResumoNome} title={fResumo.nome}>
                      {fResumo.nome}
                    </span>
                    {fResumo.isVencedor ? (
                      <span className={styles.badgeVencedorTop}>
                        <Check size={12} /> Selecionado ({fResumo.qtdItensSelecionados}/{itens.length})
                      </span>
                    ) : (
                      <span className={styles.badgeConcorrenteTop}>
                        Concorrente
                      </span>
                    )}
                  </div>

                  {fResumo.isVencedor ? (
                    <div className={styles.fornResumoValoresBloco}>
                      <div className={styles.fornResumoTotalLinha}>
                        <span className={styles.fornResumoTotalValor}>
                          {formatBrl(fResumo.totalSelecionado)}
                        </span>
                        <span className={styles.badgeAComprarLabel}>
                          A comprar ({fResumo.qtdItensSelecionados} de {itens.length} {itens.length === 1 ? 'item' : 'itens'})
                        </span>
                      </div>
                      {temEncargosFornSel && (
                        <div className={styles.fornResumoEncargos}>
                          <span>Prod: <strong>{formatBrl(fResumo.totalProdutos)}</strong></span>
                          {(fResumo.totalDescontos || 0) > 0 && (
                            <span className={styles.badgeEncargoDesc || styles.badgeEncargoImp} title={`Bruto: ${formatBrl(fResumo.totalProdutosBruto || fResumo.totalProdutos)}`}>
                              Desc: -{formatBrl(fResumo.totalDescontos)}{descGlobalBadge}
                            </span>
                          )}
                          {fResumo.totalImpostos > 0 && (
                            <span
                              className={styles.badgeEncargoImp}
                              title={`IPI: ${formatBrl(fResumo.totalIpi || 0)} | ST: ${formatBrl(fResumo.totalSt || 0)}`}
                            >
                              Imp: {formatBrl(fResumo.totalImpostos)}
                            </span>
                          )}
                          {fResumo.frete > 0 && (
                            <span className={styles.badgeEncargoFrete}>
                              Frete{fResumo.tipoFrete ? ` (${fResumo.tipoFrete})` : ''}: {formatBrl(fResumo.frete)}
                            </span>
                          )}
                        </div>
                      )}
                      <div className={styles.fornResumoGlobalSub}>
                        Cotação global ({fResumo.qtdItensCotados}/{itens.length} {itens.length === 1 ? 'item' : 'itens'}):{' '}
                        <strong>{formatBrl(fResumo.totalGeral)}</strong>
                        {temEncargosFornGlob && (
                          <span>
                            {' '}
                            ({[
                              (fResumo.totalDescontosGeral || 0) > 0 ? `Desc: -${formatBrl(fResumo.totalDescontosGeral)}` : '',
                              fResumo.totalImpostosGeral > 0 ? `Imp: ${formatBrl(fResumo.totalImpostosGeral)}` : '',
                              fResumo.frete > 0 ? `Frete: ${formatBrl(fResumo.frete)}` : ''
                            ].filter(Boolean).join(' + ')})
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className={styles.fornResumoValoresBloco}>
                      <div className={styles.fornResumoTotalLinha}>
                        <span className={styles.fornResumoTotalValor}>
                          {formatBrl(fResumo.totalGeral)}
                        </span>
                        {fResumo.diffMenor > 0 && (
                          <span className={styles.badgeDiffTotal} title="Diferença em relação à menor oferta global">
                            +{formatBrl(fResumo.diffMenor)} (+{fResumo.percDiff}%)
                          </span>
                        )}
                      </div>
                      {temEncargosFornGlob && (
                        <div className={styles.fornResumoEncargos}>
                          <span>Prod: <strong>{formatBrl(fResumo.totalProdutosGeral)}</strong></span>
                          {(fResumo.totalDescontosGeral || 0) > 0 && (
                            <span className={styles.badgeEncargoDesc || styles.badgeEncargoImp}>
                              Desc: -{formatBrl(fResumo.totalDescontosGeral)}{descGlobalBadge}
                            </span>
                          )}
                          {fResumo.totalImpostosGeral > 0 && (
                            <span
                              className={styles.badgeEncargoImp}
                              title={`IPI: ${formatBrl(fResumo.totalIpiGeral || 0)} | ST: ${formatBrl(fResumo.totalStGeral || 0)}`}
                            >
                              Imp: {formatBrl(fResumo.totalImpostosGeral)}
                            </span>
                          )}
                          {fResumo.frete > 0 && (
                            <span className={styles.badgeEncargoFrete}>
                              Frete{fResumo.tipoFrete ? ` (${fResumo.tipoFrete})` : ''}: {formatBrl(fResumo.frete)}
                            </span>
                          )}
                        </div>
                      )}
                      <div className={styles.fornResumoGlobalSub}>
                        Cotação global ({fResumo.qtdItensCotados}/{itens.length} {itens.length === 1 ? 'item' : 'itens'})
                      </div>
                    </div>
                  )}

                  <div className={styles.fornResumoMeta}>
                    {fResumo.cnpj && (
                      <span className={styles.fornResumoCnpj}>CNPJ: {fResumo.cnpj}</span>
                    )}
                    {fResumo.prazos.length > 0 && (
                      <span className={styles.fornResumoPrazo}>
                        Prazo: {fResumo.prazos.join('/')}d
                      </span>
                    )}
                    {fResumo.marcas.length > 0 && (
                      <span className={styles.fornResumoMarca}>
                        Ref: {fResumo.marcas.join(', ')}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {itens.length === 0 ? (
        <div className={styles.semItensAviso}>
          <strong>Descrição / Serviço Solicitado:</strong> {req.descricao || 'Sem detalhamento de itens cadastrado.'}
        </div>
      ) : (
        <div className={styles.planilhaWrapper}>
          {/* TABELA COMPLETA DESKTOP */}
          <table className={styles.planilhaTableDesktop}>
            <thead>
              <tr>
                <th className={styles.thItem}>Produto / Especificação</th>
                <th className={styles.thQtd}>Qtd</th>
                <th className={styles.thFornecedor}>Fornecedor Vencedor / Concorrentes</th>
                <th className={styles.thUnit}>Valor Unit.</th>
                <th className={styles.thImposto}>Imposto (IPI/ST)</th>
                <th className={styles.thTotal}>Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {itens.map((item, index) => {
                const cotVencedora = isCotacao ? obterCotacaoVencedora(item) : null;
                const cotVencedoraEfetiva = cotVencedora ? prepararCotacaoParaExibicao(cotVencedora, req) : null;
                const vencedorFornId = cotVencedora ? String(cotVencedora.fornecedorId || cotVencedora.fornecedor || '') : null;
                const qtdItem = Number(item.quantidade || 1);
                const unidadeBase = (item.unidade || 'un').toLowerCase();
                const detVencedor = cotVencedoraEfetiva ? obterDetalhesCotacaoItem(cotVencedoraEfetiva, qtdItem, unidadeBase) : null;
                const descVencedorTexto = cotVencedora ? formatarDescontoItemTexto(cotVencedora) : '';
                const unitVal = cotVencedora
                  ? detVencedor.precoUnitarioEquivalente
                  : Number(item.valor_unitario || item.valorUnitario || 0);
                const valorIpiLinha = detVencedor
                  ? detVencedor.valorIpi
                  : (Number(item.valorIpi ?? item.valor_ipi ?? 0) || 0);
                const valorStLinha = detVencedor
                  ? detVencedor.valorSt
                  : (Number(item.valorSt ?? item.valor_st ?? 0) || 0);
                const valorImpLinha = detVencedor
                  ? detVencedor.valorImposto
                  : Number((valorIpiLinha + valorStLinha).toFixed(2));
                const subtotal = cotVencedora
                  ? detVencedor.subtotal
                  : Number(((unitVal * qtdItem) + valorImpLinha).toFixed(2));
                const fornecedorNome = cotVencedora ? getNomeFornecedor(cotVencedora, item) : 'Item da requisição';

                const cotacoesConcorrentes = isCotacao && Array.isArray(item.cotacoes)
                  ? deduplicarCotacoes(item.cotacoes).filter(c => {
                      if (!c || Number(c.valorUnitario || 0) <= 0) return false;
                      const cFornId = String(c.fornecedorId || c.fornecedor || '');
                      return cFornId !== vencedorFornId;
                    })
                  : [];

                return (
                  <tr key={index} className={styles.trItem}>
                    <td className={styles.tdItem}>
                      <div className={styles.itemInfoGroup}>
                        {item.codigo && <span className={styles.itemCodigo}>#{item.codigo}</span>}
                        <span className={styles.itemDescricao}>{item.descricao || item.nome || 'Item sem nome'}</span>
                      </div>
                    </td>

                    <td className={styles.tdQtd}>
                      <span className={styles.itemQtdBadge}>{qtdItem}x</span>
                      {detVencedor?.isParcial && (
                        <div className={styles.badgeQtdParcial} title="Fornecedor cotou quantidade parcial em relação ao solicitado">
                          Parcial: {detVencedor.qtdAtendida}/{qtdItem} {unidadeBase}
                        </div>
                      )}
                      {detVencedor?.isExcedente && (
                        <div className={styles.badgeQtdLote} title="Quantidade atendida considerando fechamento da embalagem comercial">
                          Atende {detVencedor.qtdAtendida} {unidadeBase}
                        </div>
                      )}
                    </td>

                    <td className={styles.tdFornecedor}>
                      <div className={styles.fornVencedorBox}>
                        <div className={styles.fornNomeLinha}>
                          <span className={styles.fornNome}>{fornecedorNome}</span>
                          {isCotacao && <span className={styles.badgeVencedorMini}>Selecionado</span>}
                          {detVencedor?.isParcial && (
                            <span className={styles.badgeParcialInline}>
                              Atende {detVencedor.qtdAtendida} de {qtdItem} {unidadeBase}
                            </span>
                          )}
                        </div>
                        {detVencedor?.isEmbalagem && (
                          <div className={styles.fornEmbalagemInfo}>
                            Emb: {detVencedor.resumoEmbalagem}
                          </div>
                        )}
                        {(cotVencedora?.marca || cotVencedora?.previsaoDias || descVencedorTexto) && (
                          <div className={styles.fornMeta}>
                            {cotVencedora.marca ? `Marca: ${cotVencedora.marca}` : ''}
                            {cotVencedora.marca && cotVencedora.previsaoDias ? ' • ' : ''}
                            {cotVencedora.previsaoDias ? `Prazo: ${cotVencedora.previsaoDias}d` : ''}
                            {(cotVencedora.marca || cotVencedora.previsaoDias) && descVencedorTexto ? ' • ' : ''}
                            {descVencedorTexto ? <span style={{ color: 'var(--cor-sucesso)', fontWeight: 700 }}>Desc. Item: {descVencedorTexto}</span> : ''}
                          </div>
                        )}
                      </div>

                      {cotacoesConcorrentes.length > 0 && (
                        <div className={styles.outrosFornecedoresLista}>
                          <div className={styles.outrosFornecedoresTitulo}>Outras Cotações Recebidas:</div>
                          {cotacoesConcorrentes.map((cConc, cIdx) => {
                            const concNome = getNomeFornecedor(cConc, item);
                            const cConcEfetiva = prepararCotacaoParaExibicao(cConc, req);
                            const detConc = obterDetalhesCotacaoItem(cConcEfetiva, qtdItem, unidadeBase);
                            const descConcTxt = formatarDescontoItemTexto(cConc);
                            const concUnit = detConc.precoUnitarioEquivalente;
                            const concSubtotal = detConc.subtotal;
                            const diffUnit = concUnit - unitVal;
                            const isMaisCaro = diffUnit > 0.0001;
                            const isMaisBarato = diffUnit < -0.0001;

                            return (
                              <div key={cIdx} className={styles.concorrenteItemLinha}>
                                <div className={styles.concorrenteItemInfo}>
                                  <span className={styles.concorrenteItemNome}>{concNome}</span>
                                  {cConc.marca && <span className={styles.concorrenteItemMarca}>({cConc.marca})</span>}
                                  {cConc.previsaoDias && <span className={styles.concorrenteItemPrazo}>• Prazo: {cConc.previsaoDias}d</span>}
                                  {detConc.isEmbalagem && (
                                    <span className={styles.concorrenteItemEmbalagem}>• {detConc.resumoEmbalagem}</span>
                                  )}
                                  {detConc.isParcial && (
                                    <span className={styles.badgeParcialInline} title="Fornecedor concorrente cotou quantidade parcial">
                                      Parcial: {detConc.qtdAtendida}/{qtdItem} {unidadeBase}
                                    </span>
                                  )}
                                </div>
                                <div className={styles.concorrenteItemValores}>
                                  <span className={styles.concorrenteItemUnit}>
                                    {formatBrl(concUnit)} / {unidadeBase}
                                  </span>
                                  {descConcTxt && (
                                    <span className={styles.badgeEncargoDesc || styles.badgeImpostoInline}>
                                      {descConcTxt}
                                    </span>
                                  )}
                                  {detConc.valorImposto > 0 && (
                                    <span
                                      className={styles.badgeImpostoInline}
                                      title={`IPI: ${formatBrl(detConc.valorIpi)} | ST: ${formatBrl(detConc.valorSt)}`}
                                    >
                                      Imp: {formatBrl(detConc.valorImposto)}
                                    </span>
                                  )}
                                  <span className={styles.concorrenteItemSubtotal}>
                                    Tot: {formatBrl(concSubtotal)}
                                  </span>
                                  {isMaisCaro && (
                                    <span className={styles.badgeDiffMaisCaro}>
                                      +{formatBrl(diffUnit)}
                                    </span>
                                  )}
                                  {isMaisBarato && (
                                    <span className={styles.badgeDiffMaisBarato} title="Oferta com preço unitário equivalente menor que a selecionada">
                                      {formatBrl(diffUnit)}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </td>

                    <td className={styles.tdUnit}>
                      <div className={styles.unitCellWrapper}>
                        <span className={styles.itemValorUnit}>
                          {formatBrl(unitVal)}
                          <span className={styles.unitLabel}> / {unidadeBase}</span>
                        </span>
                        {detVencedor?.isEmbalagem && (
                          <span className={styles.unitEmbalagemSub}>
                            {detVencedor.resumoEmbalagem}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className={styles.tdImposto}>
                      {valorImpLinha > 0 ? (
                        <div className={styles.impostoCellWrapper}>
                          {valorIpiLinha > 0 && (
                            <span className={styles.impostoLinhaItem}>IPI: {formatBrl(valorIpiLinha)}</span>
                          )}
                          {valorStLinha > 0 && (
                            <span className={styles.impostoLinhaItem}>ST: {formatBrl(valorStLinha)}</span>
                          )}
                        </div>
                      ) : (
                        <span className={styles.impostoVazio}>-</span>
                      )}
                    </td>

                    <td className={styles.tdTotal}>
                      <span className={styles.itemSubtotal}>
                        {formatBrl(subtotal)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              {temEncargos && (
                <>
                  {(breakdown.totalDescontos || 0) > 0 && (
                    <tr className={styles.trFooterSub}>
                      <td colSpan={3} className={styles.tdFooterInfo}>
                        Produtos Brutos: <strong>{formatBrl(breakdown.totalProdutosBruto)}</strong>
                      </td>
                      <td className={styles.tdFooterTotalLabel}>Descontos Obtidos:</td>
                      <td className={styles.tdFooterSubValor} style={{ color: 'var(--cor-sucesso)' }}>
                        -{formatBrl(breakdown.totalDescontos)}
                      </td>
                      <td className={styles.tdFooterSubValor}>
                        {formatBrl(breakdown.totalProdutos)}
                      </td>
                    </tr>
                  )}
                  <tr className={styles.trFooterSub}>
                    <td colSpan={3} className={styles.tdFooterInfo}>
                      Produtos: <strong>{formatBrl(breakdown.totalProdutos)}</strong>
                    </td>
                    <td className={styles.tdFooterTotalLabel}>Subtotal (Prod. + Imp.):</td>
                    <td className={styles.tdFooterSubValor} style={{ color: breakdown.totalImpostos > 0 ? 'var(--cor-destaque)' : undefined }}>
                      {breakdown.totalImpostos > 0 ? formatBrl(breakdown.totalImpostos) : '-'}
                    </td>
                    <td className={styles.tdFooterSubValor}>
                      {formatBrl(breakdown.totalProdutos + breakdown.totalImpostos)}
                    </td>
                  </tr>
                  {breakdown.totalFrete > 0 && (
                    <tr className={styles.trFooterSub}>
                      <td colSpan={5} className={styles.tdFooterTotalLabel}>Frete Destacado:</td>
                      <td className={styles.tdFooterSubValor}>
                        {formatBrl(breakdown.totalFrete)}
                      </td>
                    </tr>
                  )}
                </>
              )}
              <tr className={styles.trFooter}>
                <td colSpan={4} className={styles.tdFooterInfo}>
                  Total de <strong>{itens.length}</strong> {itens.length === 1 ? 'item homologado' : 'itens homologados'}
                  {temEncargos ? ` (Produtos${breakdown.totalDescontos > 0 ? ' líquidos' : ''}${breakdown.totalImpostos > 0 ? ' + Impostos' : ''}${breakdown.totalFrete > 0 ? ' + Frete' : ''})` : ''}
                </td>
                <td className={styles.tdFooterTotalLabel}>{totalLabel}:</td>
                <td className={styles.tdFooterTotalValor}>
                  {formatBrl(valorTotalFinal)}
                </td>
              </tr>
            </tfoot>
          </table>

          {/* PLANILHA EXECUTIVA MOBILE */}
          <div className={styles.planilhaMobileContainer}>
            {itens.map((item, index) => {
              const cotVencedora = isCotacao ? obterCotacaoVencedora(item) : null;
              const cotVencedoraEfetiva = cotVencedora ? prepararCotacaoParaExibicao(cotVencedora, req) : null;
              const vencedorFornId = cotVencedora ? String(cotVencedora.fornecedorId || cotVencedora.fornecedor || '') : null;
              const qtdItem = Number(item.quantidade || 1);
              const unidadeBase = (item.unidade || 'un').toLowerCase();
              const detVencedor = cotVencedoraEfetiva ? obterDetalhesCotacaoItem(cotVencedoraEfetiva, qtdItem, unidadeBase) : null;
              const descMobTxt = cotVencedora ? formatarDescontoItemTexto(cotVencedora) : '';
              const unitVal = cotVencedora
                ? detVencedor.precoUnitarioEquivalente
                : Number(item.valor_unitario || item.valorUnitario || 0);
              const valorIpiLinha = detVencedor
                ? detVencedor.valorIpi
                : (Number(item.valorIpi ?? item.valor_ipi ?? 0) || 0);
              const valorStLinha = detVencedor
                ? detVencedor.valorSt
                : (Number(item.valorSt ?? item.valor_st ?? 0) || 0);
              const valorImpLinha = detVencedor
                ? detVencedor.valorImposto
                : Number((valorIpiLinha + valorStLinha).toFixed(2));
              const subtotal = cotVencedora
                ? detVencedor.subtotal
                : Number(((unitVal * qtdItem) + valorImpLinha).toFixed(2));
              const fornecedorNome = cotVencedora ? getNomeFornecedor(cotVencedora, item) : 'Item da requisição';

              const cotacoesConcorrentes = isCotacao && Array.isArray(item.cotacoes)
                ? deduplicarCotacoes(item.cotacoes).filter(c => {
                    if (!c || Number(c.valorUnitario || 0) <= 0) return false;
                    const cFornId = String(c.fornecedorId || c.fornecedor || '');
                    return cFornId !== vencedorFornId;
                  })
                : [];

              return (
                <div key={index} className={styles.mobileItemRow}>
                  <div className={styles.mobileItemTop}>
                    <div className={styles.mobileItemDescArea}>
                      {item.codigo && <span className={styles.itemCodigo}>#{item.codigo}</span>}
                      <span className={styles.mobileItemDescricao}>{item.descricao || item.nome || 'Item sem nome'}</span>
                    </div>
                    <div className={styles.mobileItemSubtotal}>
                      {formatBrl(subtotal)}
                    </div>
                  </div>

                  <div className={styles.mobileItemBottom}>
                    <div className={styles.mobileItemQtdUnit}>
                      <span className={styles.mobileQtdBadge}>{qtdItem}x</span>
                      {unitVal > 0 && (
                        <span className={styles.mobileUnitText}>
                          {formatBrl(unitVal)} / {unidadeBase}
                        </span>
                      )}
                      {descMobTxt && (
                        <span className={styles.badgeEncargoDesc || styles.badgeImpostoInline}>
                          Desc: {descMobTxt}
                        </span>
                      )}
                      {valorIpiLinha > 0 && (
                        <span className={styles.badgeImpostoInline}>
                          IPI: {formatBrl(valorIpiLinha)}
                        </span>
                      )}
                      {valorStLinha > 0 && (
                        <span className={styles.badgeImpostoInline}>
                          ST: {formatBrl(valorStLinha)}
                        </span>
                      )}
                      {detVencedor?.isParcial && (
                        <span className={styles.badgeParcialInline}>
                          Parcial: {detVencedor.qtdAtendida}/{qtdItem} {unidadeBase}
                        </span>
                      )}
                    </div>

                    <div className={styles.mobileItemFornArea}>
                      <span className={styles.mobileFornLabel}>Vencedor: </span>
                      <span className={styles.mobileFornNome}>{fornecedorNome}</span>
                      {detVencedor?.isEmbalagem && (
                        <span className={styles.mobileFornMeta}> • {detVencedor.resumoEmbalagem}</span>
                      )}
                      {(cotVencedora?.marca || cotVencedora?.previsaoDias) && (
                        <span className={styles.mobileFornMeta}>
                          {cotVencedora.marca ? ` • ${cotVencedora.marca}` : ''}
                          {cotVencedora.previsaoDias ? ` • ${cotVencedora.previsaoDias}d` : ''}
                        </span>
                      )}
                    </div>
                  </div>

                  {cotacoesConcorrentes.length > 0 && (
                    <div className={styles.mobileConcorrentesContainer}>
                      <span className={styles.mobileConcorrentesTitulo}>Outras propostas concorrentes:</span>
                      {cotacoesConcorrentes.map((cConc, cIdx) => {
                        const concNome = getNomeFornecedor(cConc, item);
                        const cConcEfetiva = prepararCotacaoParaExibicao(cConc, req);
                        const detConc = obterDetalhesCotacaoItem(cConcEfetiva, qtdItem, unidadeBase);
                        const concUnit = detConc.precoUnitarioEquivalente;
                        const concSubtotal = detConc.subtotal;
                        const diffUnit = concUnit - unitVal;
                        const isMaisCaro = diffUnit > 0.0001;
                        const isMaisBarato = diffUnit < -0.0001;

                        return (
                          <div key={cIdx} className={styles.mobileConcorrenteLinha}>
                            <div className={styles.mobileConcorrenteForn}>
                              <span className={styles.mobileConcorrenteNome}>{concNome}</span>
                              {cConc.marca && <span className={styles.mobileConcorrenteMarca}>({cConc.marca})</span>}
                              {cConc.previsaoDias && <span className={styles.mobileConcorrentePrazo}>• {cConc.previsaoDias}d</span>}
                              {detConc.isEmbalagem && (
                                <span className={styles.mobileConcorrentePrazo}>• {detConc.resumoEmbalagem}</span>
                              )}
                              {detConc.isParcial && (
                                <span className={styles.badgeParcialInline}>
                                  Parcial: {detConc.qtdAtendida}/{qtdItem} {unidadeBase}
                                </span>
                              )}
                            </div>
                            <div className={styles.mobileConcorrenteValores}>
                              <span className={styles.mobileConcorrenteUnit}>
                                {formatBrl(concUnit)} / {unidadeBase}
                              </span>
                              {detConc.valorImposto > 0 && (
                                <span className={styles.badgeImpostoInline}>
                                  Imp: {formatBrl(detConc.valorImposto)}
                                </span>
                              )}
                              <span className={styles.mobileConcorrenteSubtotal}>
                                (Tot: {formatBrl(concSubtotal)})
                              </span>
                              {isMaisCaro && (
                                <span className={styles.badgeDiffMaisCaro}>
                                  +{formatBrl(diffUnit)}
                                </span>
                              )}
                              {isMaisBarato && (
                                <span className={styles.badgeDiffMaisBarato} title="Mais barato que a opção selecionada">
                                  {formatBrl(diffUnit)}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            <div className={styles.mobileTotalFooter}>
              {temEncargos && (
                <div className={styles.mobileFooterBreakdown}>
                  {(breakdown.totalDescontos || 0) > 0 && (
                    <span className={styles.badgeEncargoDesc || styles.badgeEncargoImp}>Desc: -{formatBrl(breakdown.totalDescontos)}</span>
                  )}
                  <span>Produtos: <strong>{formatBrl(breakdown.totalProdutos)}</strong></span>
                  {breakdown.totalImpostos > 0 && (
                    <span className={styles.badgeEncargoImp}>Impostos: {formatBrl(breakdown.totalImpostos)}</span>
                  )}
                  {breakdown.totalFrete > 0 && (
                    <span className={styles.badgeEncargoFrete}>Frete: {formatBrl(breakdown.totalFrete)}</span>
                  )}
                </div>
              )}
              <div className={styles.mobileTotalLabel}>
                Total ({itens.length} {itens.length === 1 ? 'item' : 'itens'}):
              </div>
              <div className={styles.mobileTotalValor}>
                {formatBrl(valorTotalFinal)}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default DetalhesCotacaoDiretor;
