import {
  PackagePlus,
  X,
  Sparkles,
  FileText,
  Layers,
  ShoppingCart,
  Minus,
  Plus,
  Tag,
  Info,
  PlusCircle
} from 'lucide-react';
import {
  permiteDecimais,
  sanitizarTextoQuantidade,
  parseQuantidadePorUnidade
} from '../../../../../utils/classificadorUnidades';

const ModalProdutoAvulsoAlmox = ({
  isOpen,
  onClose,
  itemAvulsoEditando,
  formAvulso,
  setFormAvulso,
  handleSalvarAvulso,
  SETORES_OMIE = [],
  styles
}) => {
  if (!isOpen) return null;

  return (
    <div
      className={styles.modalOverlay}
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          onClose();
        } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && formAvulso.descricao.trim()) {
          e.preventDefault();
          handleSalvarAvulso();
        }
      }}
    >
      <div className={styles.modalAvulsoContent} onClick={e => e.stopPropagation()}>
        {/* Cabeçalho */}
        <div className={styles.modalAvulsoHeader}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div className={styles.modalAvulsoHeaderIcon}>
              <PackagePlus size={24} />
            </div>
            <div>
              <h3 className={styles.modalAvulsoTitle}>
                {itemAvulsoEditando ? 'Editar Produto Novo' : 'Solicitar Novo Produto'}
              </h3>
              <p className={styles.modalAvulsoSubtitle}>
                {itemAvulsoEditando
                  ? 'Atualizar detalhes do item avulso antes de enviar para o Compras'
                  : 'Item fora do catálogo para reposição ou nova aquisição pelo Compras'}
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

        {/* Corpo do Formulário */}
        <div className={styles.modalAvulsoBody}>
          {/* Alerta explicativo */}
          <div className={styles.avulsoInfoAlert}>
            <Sparkles size={18} color="var(--cor-destaque)" style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              <strong>Produto Avulso:</strong> Este item não precisa de código Omie cadastrado no momento. Ele entrará diretamente no fluxo de cotação e será cadastrado oficialmente no sistema pelo setor de Compras.
            </div>
          </div>

          {/* Descrição do Material */}
          <div className={styles.formGroup} style={{ margin: 0 }}>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <FileText size={15} color="var(--cor-destaque)" />
                Descrição do Item (O que deseja pedir?)
              </span>
              <span style={{ fontSize: '0.75rem', color: 'var(--cor-destaque)', fontWeight: 700 }}>
                * Campo Obrigatório
              </span>
            </label>
            <input
              autoFocus
              type="text"
              className={styles.inputDestaqueAvulso}
              placeholder="Ex: TABLET SAMSUNG 10 POL, DISCO DE CORTE 7 POL, CHAVE COMBINADA 13MM..."
              value={formAvulso.descricao}
              onChange={(e) => setFormAvulso({ ...formAvulso, descricao: e.target.value.toUpperCase() })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && formAvulso.descricao.trim()) {
                  e.preventDefault();
                  handleSalvarAvulso();
                }
              }}
            />
          </div>

          {/* Grid 3 colunas: Setor, Quantidade e Unidade */}
          <div className={styles.modalAvulsoGridTrio}>
            {/* Setor */}
            <div className={styles.formGroup} style={{ margin: 0 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Layers size={15} color="var(--cor-destaque)" />
                Setor do Produto
              </label>
              <select
                value={formAvulso.setor || ''}
                onChange={(e) => setFormAvulso({ ...formAvulso, setor: e.target.value })}
                className={styles.inputDestaqueAvulso}
                style={{ cursor: 'pointer' }}
              >
                <option value="">Selecione o Setor do Produto...</option>
                {SETORES_OMIE.map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>

            {/* Quantidade */}
            <div className={styles.formGroup} style={{ margin: 0 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <ShoppingCart size={15} color="var(--cor-destaque)" />
                Quantidade
              </label>
              <div className={styles.modalAvulsoStepper} style={{ width: '100%', height: '44px', display: 'flex' }}>
                <button
                  type="button"
                  className={styles.modalAvulsoStepperBtn}
                  style={{ height: '44px', width: '38px' }}
                  onClick={() => {
                    const atual = parseQuantidadePorUnidade(formAvulso.quantidade, formAvulso.unidade) || 1;
                    const val = Math.max(1, atual - 1);
                    setFormAvulso({ ...formAvulso, quantidade: val });
                  }}
                  title="Diminuir quantidade"
                >
                  <Minus size={16} />
                </button>
                <input
                  type="text"
                  inputMode={permiteDecimais(formAvulso.unidade) ? 'decimal' : 'numeric'}
                  className={styles.modalAvulsoStepperInput}
                  style={{ flex: 1, height: '44px', width: '100%' }}
                  value={formAvulso.quantidade}
                  onChange={(e) => {
                    const val = sanitizarTextoQuantidade(e.target.value);
                    setFormAvulso({ ...formAvulso, quantidade: val });
                  }}
                />
                <button
                  type="button"
                  className={styles.modalAvulsoStepperBtn}
                  style={{ height: '44px', width: '38px' }}
                  onClick={() => {
                    const atual = parseQuantidadePorUnidade(formAvulso.quantidade, formAvulso.unidade) || 0;
                    const val = atual + 1;
                    setFormAvulso({ ...formAvulso, quantidade: val });
                  }}
                  title="Aumentar quantidade"
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>

            {/* Unidade */}
            <div className={styles.formGroup} style={{ margin: 0 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Tag size={15} color="var(--cor-destaque)" />
                Unidade
              </label>
              <select
                value={formAvulso.unidade || 'UN'}
                onChange={(e) => setFormAvulso({ ...formAvulso, unidade: e.target.value })}
                className={styles.inputDestaqueAvulso}
                style={{ textAlign: 'center', fontWeight: 700, cursor: 'pointer', height: '44px' }}
                title="Unidade de medida"
              >
                <option value="UN">UN</option>
                <option value="PC">PC</option>
                <option value="KG">KG</option>
                <option value="M">M</option>
                <option value="L">L</option>
                <option value="CX">CX</option>
                <option value="PAR">PAR</option>
                <option value="ROLO">ROLO</option>
                <option value="LATA">LATA</option>
                <option value="KIT">KIT</option>
              </select>
            </div>
          </div>

          {/* Especificações Técnicas / Observações */}
          <div className={styles.formGroup} style={{ margin: 0 }}>
            <label>
              <Info size={15} color="var(--cor-texto-secundario)" />
              Especificação Técnica / Observações do Item (Opcional)
            </label>
            <textarea
              className={styles.textareaAvulso}
              placeholder="Ex: Marca sugerida Bosch ou Makita, voltagem 220V, modelo específico ou link de referência..."
              value={formAvulso.especificacao || ''}
              onChange={(e) => setFormAvulso({ ...formAvulso, especificacao: e.target.value })}
              rows={2}
            />
          </div>
        </div>

        {/* Rodapé com Ações */}
        <div className={styles.modalAvulsoFooter}>
          <button
            type="button"
            className={styles.btnCancelarAvulso}
            onClick={onClose}
          >
            Cancelar (Esc)
          </button>
          <button
            type="button"
            className={styles.btnSalvarAvulso}
            onClick={handleSalvarAvulso}
            disabled={!formAvulso.descricao.trim()}
            title={!formAvulso.descricao.trim() ? 'Informe a descrição do produto para continuar' : 'Adicionar ao pedido de compras (Enter)'}
          >
            <PlusCircle size={18} />
            <span>Adicionar ao Pedido</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export { ModalProdutoAvulsoAlmox };
export default ModalProdutoAvulsoAlmox;

