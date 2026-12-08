import {
  History,
  X,
  Box,
  Calendar,
  FileText,
  Tag,
  Info,
  Clock
} from 'lucide-react';

const ModalHistoricoProdutoAlmox = ({
  produto,
  onClose,
  extrairHistoricoProduto,
  extrairSetor,
  getCorSetor,
  obterStatusCompraConfig,
  formatarDataHora,
  styles
}) => {
  if (!produto) return null;

  const st = extrairSetor(produto);
  const corSt = getCorSetor(st);
  const historico = extrairHistoricoProduto(produto);

  return (
    <div className={styles.modalOverlay} onClick={onClose}>
      <div className={styles.modalHistoricoContent} onClick={e => e.stopPropagation()}>
        {/* Cabeçalho do Modal */}
        <div className={styles.modalHistoricoHeader}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div className={styles.modalHistoricoIcon}>
              <History size={22} />
            </div>
            <div>
              <h3 className={styles.modalHistoricoTitle}>Rastreabilidade & Histórico de Compras</h3>
              <p className={styles.modalHistoricoSubtitle}>
                Auditoria de requisições, pedidos vinculados e status da peça
              </p>
            </div>
          </div>
          <button
            type="button"
            className={styles.btnFecharModalML}
            onClick={onClose}
            title="Fechar (Esc)"
          >
            <X size={20} />
          </button>
        </div>

        {/* Cabeçalho com dados da peça */}
        <div className={styles.historicoProdHeaderCard}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span className={styles.productCode}>
                  <Box size={14} /> {produto.codigo || '-'}
                </span>
                {st && st !== '-' && (
                  <span
                    className={styles.setorBadge}
                    style={{ background: corSt.bg, border: `1px solid ${corSt.border}`, color: corSt.color }}
                  >
                    <Tag size={11} /> {st}
                  </span>
                )}
              </div>
              <h4 style={{ margin: '6px 0 0 0', fontSize: '1.05rem', color: 'var(--cor-texto-principal)', fontWeight: 700 }}>
                {produto.descricao || 'Produto sem descrição'}
              </h4>
            </div>

            <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
              <div style={{
                background: 'var(--cor-fundo-cartao)',
                border: '1px solid var(--cor-borda-cartao)',
                padding: '6px 14px',
                borderRadius: '8px',
                textAlign: 'center'
              }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--cor-texto-secundario)', fontWeight: 600, textTransform: 'uppercase' }}>
                  Estoque Físico
                </div>
                <div style={{
                  fontSize: '1.1rem',
                  fontWeight: 800,
                  color: Number(produto.quantidade_estoque || 0) <= 0 ? 'var(--cor-erro)' : 'var(--cor-sucesso)'
                }}>
                  {produto.quantidade_estoque || 0} {produto.unidade || 'UN'}
                </div>
              </div>

              <div style={{
                background: 'var(--cor-fundo-cartao)',
                border: '1px solid var(--cor-borda-cartao)',
                padding: '6px 14px',
                borderRadius: '8px',
                textAlign: 'center'
              }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--cor-texto-secundario)', fontWeight: 600, textTransform: 'uppercase' }}>
                  Estoque Mínimo
                </div>
                <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--cor-texto-principal)' }}>
                  {produto.estoque_minimo || 0} {produto.unidade || 'UN'}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Linha do Tempo de Requisições */}
        <div className={styles.historicoTimelineScroll}>
          {historico.length === 0 ? (
            <div className={styles.vazioAvisoHistorico}>
              <Clock size={40} style={{ opacity: 0.4 }} />
              <h4>Nenhuma requisição de reposição encontrada</h4>
              <p>Este material ainda não possui requisições registradas no fluxo de Compras.</p>
            </div>
          ) : (
            <div className={styles.timelineLista}>
              <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--cor-texto-secundario)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                {historico.length} {historico.length === 1 ? 'Registro Histórico Encontrado' : 'Registros Históricos Encontrados'}
              </div>

              {historico.map((h, idx) => {
                const statusConf = obterStatusCompraConfig(h.status);
                const statusUpper = String(h.status || '').toUpperCase();
                const isEntregue = statusUpper.includes('RECEBIDO') || statusUpper.includes('ENTREGUE');
                const isCancelado = statusUpper.includes('CANCELADO');

                const cardClass = isEntregue
                  ? `${styles.timelineCard} ${styles.timelineCardEntregue}`
                  : isCancelado
                    ? `${styles.timelineCard} ${styles.timelineCardCancelado}`
                    : styles.timelineCard;

                const dataFormatada = h.data ? (() => {
                  try {
                    const d = new Date(h.data);
                    return isNaN(d.getTime()) ? String(h.data) : d.toLocaleDateString('pt-BR') + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
                  } catch {
                    return String(h.data);
                  }
                })() : 'Data não informada';

                return (
                  <div key={`${h.reqId}_${idx}`} className={cardClass}>
                    <div className={styles.timelineCardTopo}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span className={styles.timelineReqBadge}>
                          <FileText size={15} color="var(--cor-destaque)" />
                          Requisição #{String(h.reqId).slice(-6)}
                        </span>

                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '3px 9px',
                            borderRadius: '6px',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            background: statusConf.corBg,
                            color: 'var(--cor-texto-principal)',
                            border: `1px solid ${statusConf.corBorda}`
                          }}
                        >
                          <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: statusConf.corDot }} />
                          {statusConf.label}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', color: 'var(--cor-texto-secundario)' }}>
                        <Calendar size={13} />
                        {dataFormatada}
                      </div>
                    </div>

                    <div className={styles.timelineCardCorpo}>
                      <div className={styles.timelineMetaGrid}>
                        <div>
                          <span className={styles.timelineLabel}>Qtd Solicitada:</span>
                          <strong style={{ color: 'var(--cor-texto-principal)' }}>{h.quantidade} {h.unidade}</strong>
                        </div>

                        <div>
                          <span className={styles.timelineLabel}>Solicitante:</span>
                          <strong style={{ color: 'var(--cor-texto-principal)' }}>{h.solicitante}</strong>
                        </div>

                        {h.departamento && h.departamento !== '-' && (
                          <div>
                            <span className={styles.timelineLabel}>Departamento:</span>
                            <span>{h.departamento}</span>
                          </div>
                        )}

                        {h.numeroOS && h.numeroOS !== '-' && (
                          <div>
                            <span className={styles.timelineLabel}>Destino / O.S:</span>
                            <strong style={{ color: 'var(--cor-destaque)' }}>{h.numeroOS}</strong>
                          </div>
                        )}
                      </div>

                      {isCancelado && (
                        <div style={{
                          background: 'rgba(239, 68, 68, 0.08)',
                          border: '1px solid rgba(239, 68, 68, 0.3)',
                          borderRadius: '6px',
                          padding: '8px 12px',
                          margin: '8px 0',
                          fontSize: '0.8rem',
                          color: 'var(--cor-erro)'
                        }}>
                          <div>
                            <strong>Cancelada em:</strong> {h.cancelamento?.dataHora ? formatarDataHora(h.cancelamento.dataHora) : 'Data não informada'} • <strong>Por:</strong> {h.cancelamento?.canceladoPor || 'Usuário'}
                          </div>
                          <div style={{ marginTop: '2px', color: 'var(--cor-texto-principal)' }}>
                            <strong>Motivo:</strong> "{h.cancelamento?.motivo || 'Sem justificativa informada'}"
                          </div>
                        </div>
                      )}

                      {/* Pedidos Omie */}
                      {Array.isArray(h.pedidosOmie) && h.pedidosOmie.length > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '4px' }}>
                          <span style={{ fontSize: '0.78rem', color: 'var(--cor-texto-secundario)', fontWeight: 600 }}>
                            Pedidos no ERP Omie:
                          </span>
                          {h.pedidosOmie.map((ped, pIdx) => {
                            const numExibicao = typeof ped === 'object' && ped !== null
                              ? (ped.numeroPedido || ped.numero_pedido || ped.numero || ped.nCodPed || `#${pIdx + 1}`)
                              : String(ped || '');
                            return (
                              <span key={pIdx} className={styles.badgePedidoOmieTimeline}>
                                Pedido #{numExibicao}
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {h.observacoes && (
                        <div className={styles.timelineObsBox}>
                          <Info size={13} style={{ flexShrink: 0, marginTop: '2px' }} />
                          <span>"{h.observacoes}"</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Rodapé do Modal */}
        <div className={styles.modalHistoricoFooter}>
          <button
            type="button"
            className={styles.btnFecharHistoricoModal}
            onClick={onClose}
          >
            Fechar Auditoria
          </button>
        </div>
      </div>
    </div>
  );
};

export { ModalHistoricoProdutoAlmox };
export default ModalHistoricoProdutoAlmox;

