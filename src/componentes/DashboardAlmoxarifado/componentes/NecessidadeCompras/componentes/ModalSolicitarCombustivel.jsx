import { useState } from 'react';
import { Fuel, X, Send, AlertCircle } from 'lucide-react';

const COMBUSTIVEIS_OFICIAIS = [
  { codigo: 'PRD02931', descricao: 'OLEO DIESEL B S10-PRD02931', rotulo: 'Diesel S10' },
  { codigo: 'PRD06551', descricao: 'ARLA REDUX 32 GRANEL LT-PRD06551', rotulo: 'Arla 32' }
];

const TANQUES_PERMITIDOS = ['P YAMAVES', 'ALMOXARIFADO'];

const ModalSolicitarCombustivel = ({
  isOpen,
  onClose,
  onSucesso,
  usuarioLogadoPadrao,
  colaboradoresList = [],
  styles
}) => {
  const [codigo, setCodigo] = useState('PRD02931');
  const [tanque, setTanque] = useState('P YAMAVES');
  const [litros, setLitros] = useState('');
  const [solicitante, setSolicitante] = useState('');
  const [sugestaoEntrega, setSugestaoEntrega] = useState('');
  const [urgencia, setUrgencia] = useState('NORMAL');
  const [justificativa, setJustificativa] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  if (!isOpen) return null;

  const hojeStr = new Date().toISOString().split('T')[0];

  const handleEnviar = async () => {
    const litrosNum = Number(String(litros).replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(litrosNum) || litrosNum <= 0) {
      setErro('Informe a quantidade em litros (maior que zero).');
      return;
    }
    if (!solicitante.trim()) {
      setErro('Informe o solicitante.');
      return;
    }
    if (!sugestaoEntrega) {
      setErro('Informe a sugestão de entrega.');
      return;
    }

    const comb = COMBUSTIVEIS_OFICIAIS.find(c => c.codigo === codigo);
    const agoraIso = new Date().toISOString();

    const payload = {
      tipo: 'reposicao',
      origem: 'almoxarifado',
      origemCriacao: 'almoxarifado',
      eh_combustivel: true,
      tanque_destino: tanque,
      status_compras: 'pendente_cotacao',
      dataRequisicao: agoraIso,
      dataPedidoAlmoxarifado: agoraIso,
      sugestaoEntrega,
      categoriaCompra: 'Reposição de Estoque',
      departamento: 'ALMOXARIFADO',
      centroCusto: 'ALMOXARIFADO',
      setor: 'ALMOXARIFADO',
      solicitante: solicitante.trim(),
      criadoPor: usuarioLogadoPadrao,
      usuarioCriacao: usuarioLogadoPadrao,
      urgencia,
      prioridade: urgencia,
      observacoes: justificativa.trim() || undefined,
      justificativa: justificativa.trim() || undefined,
      itens: [
        {
          codigo: comb.codigo,
          descricao: comb.descricao,
          quantidade: litrosNum,
          quantidade_original: litrosNum,
          unidade: 'L',
          tanque_destino: tanque,
          estoque_destino: tanque,
          setor: '-'
        }
      ]
    };

    setEnviando(true);
    setErro('');
    try {
      const res = await fetch('/api/requisicoes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || 'Erro ao enviar a solicitação de combustível.');
      }
      setLitros('');
      setJustificativa('');
      onSucesso?.(data?.requisicao);
    } catch (e) {
      setErro(e.message);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className={styles.modalOverlay}>
      <div className={styles.modalConfirmacaoContent}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--cor-texto-principal)' }}>
            <Fuel size={24} color="var(--cor-destaque)" />
            Solicitar Combustível
          </h3>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', color: 'var(--cor-texto-secundario)', cursor: 'pointer' }}
          >
            <X size={24} />
          </button>
        </div>

        <div className={styles.modalConfirmacaoScroll}>
          <p style={{ margin: '0 0 1rem 0', fontSize: '0.82rem', color: 'var(--cor-texto-secundario)' }}>
            Requisição exclusiva de combustível: segue a cotação, aprovação da Diretoria e pedido na Omie, e a carga chega ao Almoxarifado para recebimento e Nota Fiscal.
          </p>

          <div style={{ display: 'flex', gap: '1.25rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
            <div className={styles.formGroup} style={{ flex: '1 1 220px' }}>
              <label><span>Combustível: *</span></label>
              <select value={codigo} onChange={(e) => setCodigo(e.target.value)} style={{ fontWeight: 600 }}>
                {COMBUSTIVEIS_OFICIAIS.map(c => (
                  <option key={c.codigo} value={c.codigo}>{c.rotulo} ({c.codigo})</option>
                ))}
              </select>
            </div>

            <div className={styles.formGroup} style={{ flex: '1 1 200px' }}>
              <label><span>Tanque de Destino: *</span></label>
              <select value={tanque} onChange={(e) => setTanque(e.target.value)} style={{ fontWeight: 600 }}>
                {TANQUES_PERMITIDOS.map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>

            <div className={styles.formGroup} style={{ flex: '1 1 160px' }}>
              <label><span>Quantidade (Litros): *</span></label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="Ex: 5000"
                value={litros}
                onChange={(e) => setLitros(e.target.value.replace(/[^0-9.,]/g, ''))}
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: '1.25rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
            <div className={styles.formGroup} style={{ flex: '1.4 1 260px' }}>
              <label><span>Solicitante: *</span></label>
              <input
                type="text"
                list="solicitantes-combustivel-datalist"
                placeholder="Quem está solicitando?"
                value={solicitante}
                onChange={(e) => setSolicitante(e.target.value)}
                autoComplete="off"
              />
              <datalist id="solicitantes-combustivel-datalist">
                {colaboradoresList.map((c, idx) => (
                  <option key={`solc_${c.codigo}_${idx}`} value={c.nome} />
                ))}
              </datalist>
            </div>

            <div className={styles.formGroup} style={{ flex: '1 1 180px' }}>
              <label><span>Prioridade:</span></label>
              <select value={urgencia} onChange={(e) => setUrgencia(e.target.value)} style={{ fontWeight: 600 }}>
                <option value="NORMAL">Normal</option>
                <option value="URGENTE">Urgente</option>
                <option value="CRITICA">Crítica</option>
              </select>
            </div>

            <div className={styles.formGroup} style={{ flex: '1 1 180px' }}>
              <label><span>Sugestão de Entrega: *</span></label>
              <input
                type="date"
                min={hojeStr}
                value={sugestaoEntrega}
                onChange={(e) => setSugestaoEntrega(e.target.value)}
              />
            </div>
          </div>

          <div className={styles.formGroup} style={{ marginBottom: '1rem' }}>
            <label><span>Justificativa / Observações:</span></label>
            <input
              type="text"
              placeholder="Ex: reposição do tanque, consumo acima do previsto..."
              value={justificativa}
              onChange={(e) => setJustificativa(e.target.value)}
            />
          </div>

          {erro && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--cor-erro)', fontSize: '0.85rem', fontWeight: 600 }}>
              <AlertCircle size={15} /> {erro}
            </div>
          )}
        </div>

        <div className={styles.modalActions}>
          <button className={styles.btnCancelar} onClick={onClose} disabled={enviando}>
            Cancelar
          </button>
          <button
            className={styles.btnSalvar}
            onClick={handleEnviar}
            disabled={enviando}
            style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
          >
            <Send size={18} /> {enviando ? 'Enviando...' : 'Enviar para Compras'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ModalSolicitarCombustivel;
