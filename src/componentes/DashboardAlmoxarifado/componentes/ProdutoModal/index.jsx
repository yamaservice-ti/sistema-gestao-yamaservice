import { useState, useRef, useEffect, useCallback } from 'react';
import { X, Save, Plus, Clock, Trash2, Image as ImageIcon, Search, Edit2, Check, RefreshCw, CheckCircle2, AlertTriangle, ShoppingCart } from 'lucide-react';
import styles from './ProdutoModal.module.css';
import { obterBadgeInfo } from '../../../../utils/classificadorUnidades';
import { SETORES_OMIE, normalizarSetor } from '../../../../utils/setoresOmie';

const ProdutoModal = ({ produto, onClose, fetchProdutosGlobal }) => {
  const [activeTab, setActiveTab] = useState('caracteristicas');
  const [showSubModal, setShowSubModal] = useState(false);
  const [eanValue, setEanValue] = useState(produto.ean || '');
  const [validadeValue, setValidadeValue] = useState(produto.data_validade || produto.validade || '');
  const [estoqueMinimoValue, setEstoqueMinimoValue] = useState(produto?.estoque_minimo ?? 0);

  // Estados de Sincronização com a Omie & Histórico
  const [isSyncing, setIsSyncing] = useState(false);
  const [historicoSync, setHistoricoSync] = useState([]);
  const [loadingHistorico, setLoadingHistorico] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState(null);
  const [saldoExibicao, setSaldoExibicao] = useState(produto.quantidade_estoque ?? 0);

  // Estados de Histórico de Compras (Pedidos Omie + Almoxarifado)
  const [historicoCompras, setHistoricoCompras] = useState([]);
  const [resumoCompras, setResumoCompras] = useState(null);
  const [loadingCompras, setLoadingCompras] = useState(false);
  const [comprasFeedback, setComprasFeedback] = useState(null);
  const [isSyncingCompras, setIsSyncingCompras] = useState(false);
  const [termoBuscaCompras, setTermoBuscaCompras] = useState('');

  const getInitialLocais = () => {
    if (Array.isArray(produto.posicoes_estoque_omie) && produto.posicoes_estoque_omie.length > 0) {
      return produto.posicoes_estoque_omie;
    }
    let dJson = {};
    try {
      dJson = typeof produto.dados_json === 'string' ? JSON.parse(produto.dados_json) : (produto.dados_json || {});
    } catch {
      // Ignora erro de JSON
    }
    if (Array.isArray(dJson.posicoes_estoque_omie) && dJson.posicoes_estoque_omie.length > 0) {
      return dJson.posicoes_estoque_omie;
    }
    return null;
  };
  const [locaisEstoque, setLocaisEstoque] = useState(getInitialLocais());

  const getInitialEndereco = () => {
    const c = produto.caracteristicas || [];
    const end = c.find(x => {
      const n = (x.cNomeCaract || x.nome || x.cNomeCaracteristica)?.toUpperCase();
      return n === 'ENDEREÇO' || n === 'ENDERECO';
    });
    if (end) return end.cConteudo !== undefined ? end.cConteudo : (end.conteudo !== undefined ? end.conteudo : '');
    return produto.endereco || '';
  };
  const [enderecoValue, setEnderecoValue] = useState(getInitialEndereco());

  const getInitialSetor = () => {
    const c = produto.caracteristicas || [];
    const s = c.find(x => (x.cNomeCaract || x.nome || x.cNomeCaracteristica)?.toUpperCase() === 'SETOR');
    const val = s ? (s.cConteudo !== undefined ? s.cConteudo : (s.conteudo !== undefined ? s.conteudo : '')) : (produto.setor || '');
    return normalizarSetor(val);
  };
  const [setorValue, setSetorValue] = useState(getInitialSetor());

  const [caracteristicas, setCaracteristicas] = useState(
    Array.isArray(produto.caracteristicas) ? [...produto.caracteristicas] : []
  );

  const [editingCaracIndex, setEditingCaracIndex] = useState(null);
  const [novaCaracNome, setNovaCaracNome] = useState('');
  const [novaCaracConteudo, setNovaCaracConteudo] = useState('');

  const handleOpenAddCarac = () => {
    setEditingCaracIndex(null);
    setNovaCaracNome('');
    setNovaCaracConteudo('');
    setShowSubModal(true);
  };

  const handleOpenEditCarac = (index) => {
    const item = caracteristicas[index];
    if (!item) return;
    setEditingCaracIndex(index);
    setNovaCaracNome(item.cNomeCaract || item.nome || item.cNomeCaracteristica || '');
    setNovaCaracConteudo(item.cConteudo !== undefined ? item.cConteudo : (item.conteudo !== undefined ? item.conteudo : ''));
    setShowSubModal(true);
  };

  const handleRemoveCarac = (index) => {
    const item = caracteristicas[index];
    const nome = item.cNomeCaract || item.nome || item.cNomeCaracteristica || '';
    if (!window.confirm(`Deseja remover a característica "${nome}" deste produto?`)) return;
    const updated = caracteristicas.filter((_, i) => i !== index);
    setCaracteristicas(updated);
    if (nome.toUpperCase() === 'SETOR') setSetorValue('');
    if (nome.toUpperCase() === 'ENDEREÇO' || nome.toUpperCase() === 'ENDERECO') setEnderecoValue('');
  };

  const handleConfirmSubModalCarac = () => {
    const nomeLimpo = String(novaCaracNome).trim().toUpperCase();
    const conteudoLimpo = String(novaCaracConteudo).trim();
    if (!nomeLimpo) {
      alert('Por favor, informe o nome da característica.');
      return;
    }

    let updated = [...caracteristicas];
    if (editingCaracIndex !== null && editingCaracIndex >= 0) {
      updated[editingCaracIndex] = {
        ...updated[editingCaracIndex],
        cNomeCaract: nomeLimpo,
        cConteudo: conteudoLimpo
      };
    } else {
      const idxExist = updated.findIndex(c => (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase() === nomeLimpo);
      if (idxExist !== -1) {
        updated[idxExist] = {
          ...updated[idxExist],
          cNomeCaract: nomeLimpo,
          cConteudo: conteudoLimpo
        };
      } else {
        updated.push({
          cNomeCaract: nomeLimpo,
          cConteudo: conteudoLimpo
        });
      }
    }

    setCaracteristicas(updated);
    if (nomeLimpo === 'SETOR') setSetorValue(normalizarSetor(conteudoLimpo));
    if (nomeLimpo === 'ENDEREÇO' || nomeLimpo === 'ENDERECO') setEnderecoValue(conteudoLimpo);
    setShowSubModal(false);
  };

  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const fileInputRef = useRef(null);

  const handleImageUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setIsUploadingImage(true);
    const reader = new FileReader();
    reader.onloadend = async () => {
      const base64String = reader.result;
      try {
        const res = await fetch(`/api/produtos/${produto.codigo}/imagem`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imagemBase64: base64String })
        });
        if (res.ok) {
          alert('Imagem enviada com sucesso!');
          if (fetchProdutosGlobal) fetchProdutosGlobal();
        } else {
          throw new Error('Falha no envio da imagem');
        }
      } catch (err) {
        alert('Erro ao enviar imagem: ' + err.message);
      } finally {
        setIsUploadingImage(false);
      }
    };
    reader.readAsDataURL(file);
  };

  // Dados formatados para exibição
  const formatarMoeda = (valor) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valor || 0);
  };

  const formatarData = (d) => {
    if (!d) return '-';
    if (typeof d === 'string' && /^\d{2}\/\d{2}\/\d{4}/.test(d)) {
      return d.substring(0, 10);
    }
    try {
      const dataObj = new Date(d);
      if (!isNaN(dataObj.getTime())) {
        return dataObj.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
      }
    } catch {
      // fallback
    }
    return String(d);
  };

  const getUnidadeDescricao = (un) => {
    const badge = obterBadgeInfo(un);
    return `${badge.icone} ${un || 'UN'} — ${badge.label}`;
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      let caracsToSave = [...caracteristicas];

      // Sincroniza SETOR
      const sIdx = caracsToSave.findIndex(c => (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase() === 'SETOR');
      if (sIdx !== -1) {
        caracsToSave[sIdx] = { ...caracsToSave[sIdx], cNomeCaract: 'SETOR', cConteudo: setorValue };
      } else if (setorValue && setorValue.trim()) {
        caracsToSave.push({ cNomeCaract: 'SETOR', cConteudo: setorValue.trim() });
      }

      // Sincroniza ENDEREÇO
      const eIdx = caracsToSave.findIndex(c => {
        const n = (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase();
        return n === 'ENDEREÇO' || n === 'ENDERECO';
      });
      if (eIdx !== -1) {
        caracsToSave[eIdx] = { ...caracsToSave[eIdx], cNomeCaract: 'ENDEREÇO', cConteudo: enderecoValue };
      } else if (enderecoValue && enderecoValue.trim()) {
        caracsToSave.push({ cNomeCaract: 'ENDEREÇO', cConteudo: enderecoValue.trim() });
      }

      const res = await fetch(`/api/produtos/${produto.codigo}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          ean: eanValue, 
          endereco: enderecoValue, 
          setor: setorValue,
          data_validade: validadeValue,
          estoque_minimo: Math.max(0, Number(estoqueMinimoValue) || 0),
          caracteristicas: caracsToSave
        })
      });
      if (res.ok) {
        setCaracteristicas(caracsToSave);
        alert('Produto e características atualizados com sucesso!');
        if (fetchProdutosGlobal) fetchProdutosGlobal();
      } else {
        throw new Error('Falha ao salvar produto');
      }
    } catch (err) {
      alert('Erro ao salvar as alterações: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleEditLoteDate = async (numeroLote, validadeAtual) => {
    const novaData = window.prompt(`Digite a nova data de validade para o lote ${numeroLote} (Formato AAAA-MM-DD):`, validadeAtual.split('T')[0]);
    if (!novaData) return;

    try {
      const res = await fetch(`/api/produtos/${produto.codigo}/lotes/${numeroLote}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ novaValidade: novaData })
      });
      if (res.ok) {
        alert('Validade do lote atualizada!');
        if (fetchProdutosGlobal) fetchProdutosGlobal();
      } else {
        throw new Error('Falha ao atualizar lote');
      }
    } catch (err) {
      alert('Erro ao editar lote: ' + err.message);
    }
  };

  // Carregar histórico de sincronizações deste produto
  const carregarHistoricoSync = useCallback(async () => {
    if (!produto?.codigo) return;
    try {
      setLoadingHistorico(true);
      const res = await fetch(`/api/produtos/${produto.codigo}/historico-sync`);
      if (res.ok) {
        const data = await res.json();
        setHistoricoSync(data);
      }
    } catch (e) {
      console.error('Erro ao carregar histórico de sincronização:', e);
    } finally {
      setLoadingHistorico(false);
    }
  }, [produto?.codigo]);

  useEffect(() => {
    if (activeTab === 'estoque') {
      carregarHistoricoSync();
    }
  }, [activeTab, carregarHistoricoSync]);

  // Sincronizar individualmente com a Omie sob demanda
  const handleSyncOmie = async () => {
    try {
      setIsSyncing(true);
      setSyncFeedback(null);
      
      // 1. Sincroniza saldo de estoque
      const resEstoque = await fetch(`/api/produtos/${produto.codigo}/sync-estoque`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuario: 'Almoxarife' })
      });
      const dataEstoque = await resEstoque.json();

      // 2. Sincroniza cadastro e características completas da Omie
      try {
        const resCad = await fetch(`/api/produtos/${produto.codigo}/sync-cadastro`, {
          method: 'POST'
        });
        if (resCad.ok) {
          const dataCad = await resCad.json();
          if (dataCad.produto) {
            if (Array.isArray(dataCad.produto.caracteristicas)) {
              setCaracteristicas(dataCad.produto.caracteristicas);
            }
            if (dataCad.produto.setor !== undefined) {
              setSetorValue(normalizarSetor(dataCad.produto.setor));
            }
            if (dataCad.produto.endereco !== undefined) {
              setEnderecoValue(dataCad.produto.endereco);
            }
            if (dataCad.produto.ean !== undefined) {
              setEanValue(dataCad.produto.ean);
            }
          }
        }
      } catch (eCad) {
        console.warn('Aviso ao sincronizar cadastro:', eCad);
      }

      if (resEstoque.ok) {
        setSaldoExibicao(dataEstoque.novoSaldo);
        if (dataEstoque.locais && dataEstoque.locais.length > 0) {
          setLocaisEstoque(dataEstoque.locais);
        }
        setSyncFeedback({
          tipo: 'sucesso',
          mensagem: `Produto e características sincronizados com a Omie! Saldo: ${dataEstoque.novoSaldo} ${produto.unidade || 'UN'}`
        });
        if (fetchProdutosGlobal) fetchProdutosGlobal();
        carregarHistoricoSync();
      } else {
        throw new Error(dataEstoque.message || 'Falha ao sincronizar com a Omie');
      }
    } catch (err) {
      setSyncFeedback({
        tipo: 'erro',
        mensagem: 'Erro ao comunicar com a Omie: ' + err.message
      });
    } finally {
      setIsSyncing(false);
    }
  };

  // Buscar histórico completo de compras (Pedidos Omie + Almoxarifado)
  const carregarHistoricoCompras = useCallback(async () => {
    if (!produto?.codigo) return;
    try {
      setLoadingCompras(true);
      setComprasFeedback(null);
      const res = await fetch(`/api/produtos/${produto.codigo}/historico-compras`);
      if (res.ok) {
        const data = await res.json();
        setHistoricoCompras(data.compras || []);
        setResumoCompras(data.resumo || null);
      } else {
        throw new Error('Falha ao consultar histórico de compras');
      }
    } catch (err) {
      console.error('Erro ao buscar histórico de compras:', err);
      setComprasFeedback({ tipo: 'erro', mensagem: 'Não foi possível carregar o histórico de compras.' });
    } finally {
      setLoadingCompras(false);
    }
  }, [produto?.codigo]);

  useEffect(() => {
    if (activeTab === 'compras') {
      carregarHistoricoCompras();
    }
  }, [activeTab, carregarHistoricoCompras]);

  // Sincronizar pedidos de compras históricos da Omie sob demanda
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
      if (data.sucesso) {
        setComprasFeedback({
          tipo: 'sucesso',
          mensagem: 'Sincronização iniciada com a API da Omie! Atualizando registros em instantes...'
        });
        setTimeout(() => {
          carregarHistoricoCompras();
          setIsSyncingCompras(false);
        }, 4000);
      } else {
        throw new Error(data.erro || 'Falha ao sincronizar');
      }
    } catch (err) {
      setComprasFeedback({
        tipo: 'erro',
        mensagem: 'Erro ao comunicar com a Omie: ' + err.message
      });
      setIsSyncingCompras(false);
    }
  };

  return (
    <div className={styles.modalOverlay} onClick={onClose}>
      <div className={styles.modalContent} onClick={(e) => e.stopPropagation()}>

        {/* Header do Modal */}
        <div className={styles.modalHeader}>
          <h2>Produtos</h2>
          <button className={styles.btnClose} onClick={onClose}>
            Fechar <X size={16} />
          </button>
        </div>

        <div className={styles.modalBody}>

          {/* Coluna Esquerda/Centro (Informações) */}
          <div className={styles.mainInfo}>

            {/* Bloco Superior (Dados Básicos) */}
            <div className={styles.topSection}>

              {/* Imagem Placeholder */}
              <div className={styles.imageBox}>
                <div className={styles.imagePlaceholder}>
                  {produto.imagem_url ? (
                    <img src={produto.imagem_url} alt="Produto" style={{ width: '100%', height: '100%', objectFit: 'contain', borderRadius: '6px' }} />
                  ) : (
                    <>
                      <ImageIcon size={22} className={styles.iconImage} />
                      <span>{produto.codigo}</span>
                    </>
                  )}
                </div>
                <input
                  type="file"
                  ref={fileInputRef}
                  style={{ display: 'none' }}
                  accept="image/*"
                  onChange={handleImageUpload}
                />
                <button
                  className={styles.btnAlterarImagem}
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploadingImage}
                >
                  {isUploadingImage ? 'Enviando...' : 'Alterar Imagem'}
                </button>
              </div>

              {/* Campos do Produto */}
              <div className={styles.fieldsGrid}>

                <div className={`${styles.formGroup} ${styles.fullWidth}`}>
                  <label>Descrição do Produto</label>
                  <input type="text" value={produto.descricao || ''} readOnly />
                </div>

                <div className={styles.formGroup}>
                  <label>Código do Produto</label>
                  <input type="text" value={produto.codigo || ''} readOnly />
                </div>

                <div className={styles.formGroup}>
                  <label>Código EAN (GTIN)</label>
                  <input type="text" value={eanValue} onChange={(e) => setEanValue(e.target.value)} placeholder="Opcional - Digite ou bipe aqui" />
                </div>

                <div className={styles.formGroup}>
                  <label>Estoque Mínimo ({produto?.unidade || 'UN'})</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={estoqueMinimoValue}
                    onChange={(e) => setEstoqueMinimoValue(e.target.value)}
                    placeholder="0"
                  />
                </div>

                <div className={styles.formGroup}>
                  <label>Data de Validade (Lote)</label>
                  {produto.lotes && produto.lotes.length > 0 ? (
                    <input type="text" value="Geren. na Aba Estoque" readOnly disabled style={{ color: 'var(--cor-texto-secundario)', fontStyle: 'italic' }} />
                  ) : (
                    <input type="date" value={validadeValue} onChange={(e) => setValidadeValue(e.target.value)} />
                  )}
                </div>

                <div className={styles.formGroup}>
                  <label>Endereço (Localização)</label>
                  <input type="text" value={enderecoValue} onChange={(e) => setEnderecoValue(e.target.value)} placeholder="Ex: 01090102" />
                </div>

                <div className={styles.formGroup}>
                  <label>Setor do Produto (Omie)</label>
                  <select
                    value={normalizarSetor(setorValue)}
                    onChange={(e) => {
                      const novoSetor = e.target.value;
                      setSetorValue(novoSetor);
                      setCaracteristicas(prev => {
                        const sIdx = prev.findIndex(c => (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase() === 'SETOR');
                        if (sIdx !== -1) {
                          const clone = [...prev];
                          clone[sIdx] = { ...clone[sIdx], cNomeCaract: 'SETOR', cConteudo: novoSetor };
                          return clone;
                        } else if (novoSetor) {
                          return [...prev, { cNomeCaract: 'SETOR', cConteudo: novoSetor }];
                        }
                        return prev;
                      });
                    }}
                  >
                    <option value="">-- Selecione o Setor --</option>
                    {SETORES_OMIE.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                    {setorValue && !SETORES_OMIE.includes(normalizarSetor(setorValue)) && (
                      <option value={setorValue}>{setorValue} (Atual / Não Padronizado)</option>
                    )}
                  </select>
                </div>

                <div className={styles.formGroup}>
                  <label>Unidade / Tipo de Medida</label>
                  <input type="text" value={getUnidadeDescricao(produto.unidade)} readOnly />
                </div>

                <div className={styles.formGroup}>
                  <label>Preço Unitário de Venda</label>
                  <input type="text" value={formatarMoeda(produto.valor_unitario)} readOnly className={styles.textRight} />
                </div>

                <div className={styles.formGroup}>
                  <label>Código NCM</label>
                  <input type="text" value={produto.ncm || '0000.00.00'} readOnly />
                </div>

                <div className={styles.formGroup}>
                  <label>Família de Produto</label>
                  <input type="text" value={produto.descricao_familia || 'Sem Família'} readOnly />
                </div>

              </div>

            </div>

            {/* Seção de Abas (Tabs) */}
            <div className={styles.tabsContainer}>
              <div className={styles.tabsHeader}>
                <button className={activeTab === 'estoque' ? styles.activeTab : ''} onClick={() => setActiveTab('estoque')}>Estoque</button>
                <button className={activeTab === 'caracteristicas' ? styles.activeTab : ''} onClick={() => setActiveTab('caracteristicas')}>Características</button>
                <button className={activeTab === 'compras' ? styles.activeTab : ''} onClick={() => setActiveTab('compras')}>Histórico de Compras</button>
              </div>

              <div className={styles.tabContent}>
                {activeTab === 'estoque' && (
                  <div className={styles.tabEstoque}>
                    {/* Bloco de Sincronização Omie em Destaque */}
                    <div className={styles.syncBoxOmie}>
                      <div className={styles.syncBoxInfo}>
                        <RefreshCw size={13} color="var(--cor-destaque)" />
                        <strong style={{ fontSize: '0.78rem', color: 'var(--cor-texto-principal)' }}>Sincronização de Saldo Omie</strong>
                      </div>
                      <button 
                        className={styles.btnSyncOmieDestaque}
                        onClick={handleSyncOmie}
                        disabled={isSyncing}
                      >
                        <RefreshCw size={12} className={isSyncing ? styles.spin : ''} />
                        <span>{isSyncing ? 'Sincronizando...' : 'Sincronizar Saldo'}</span>
                      </button>
                    </div>

                    {/* Feedback de Sincronização */}
                    {syncFeedback && (
                      <div className={syncFeedback.tipo === 'sucesso' ? styles.alertSucesso : styles.alertErro}>
                        {syncFeedback.tipo === 'sucesso' ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
                        <span>{syncFeedback.mensagem}</span>
                      </div>
                    )}

                    <table className={styles.tabelaGenerica}>
                      <thead>
                        <tr>
                          <th>Local de Estoque</th>
                          <th className={styles.textRight}>Estoque Disponível</th>
                          <th className={styles.textRight}>Estoque Mínimo</th>
                          <th className={styles.textRight}>Previsão de Entrada</th>
                          <th className={styles.textRight}>Previsão de Saída</th>
                        </tr>
                      </thead>
                      <tbody>
                        {locaisEstoque && locaisEstoque.length > 0 ? (
                          locaisEstoque.map((loc, idx) => (
                            <tr key={loc.nIdlocal || idx} className={loc.saldo > 0 ? styles.rowHighlight : ''}>
                              <td>{loc.local}</td>
                              <td className={styles.textRight}>
                                <strong style={{ color: loc.saldo > 0 ? 'var(--cor-destaque)' : 'inherit', fontSize: '0.82rem' }}>
                                  {loc.saldo} {produto.unidade || 'UN'}
                                </strong>
                              </td>
                              <td className={styles.textRight}>{loc.minimo ?? 0}</td>
                              <td className={styles.textRight}>{loc.previsaoEntrada ?? 0} {produto.unidade || 'UN'}</td>
                              <td className={styles.textRight}>{loc.previsaoSaida ?? 0} {produto.unidade || 'UN'}</td>
                            </tr>
                          ))
                        ) : (
                          <>
                            <tr>
                              <td>PADRÃO - Local de Estoque Padrão</td>
                              <td className={styles.textRight}>0 {produto.unidade || 'UN'}</td>
                              <td className={styles.textRight}>0</td>
                              <td className={styles.textRight}>0 {produto.unidade || 'UN'}</td>
                              <td className={styles.textRight}>0 {produto.unidade || 'UN'}</td>
                            </tr>
                            <tr className={styles.rowHighlight}>
                              <td>01 - Almoxarifado Central (Consolidado Omie)</td>
                              <td className={styles.textRight}>
                                <strong style={{ color: 'var(--cor-destaque)', fontSize: '0.82rem' }}>
                                  {saldoExibicao} {produto.unidade || 'UN'}
                                </strong>
                              </td>
                              <td className={styles.textRight}>{produto.estoque_minimo || 0}</td>
                              <td className={styles.textRight}>0 {produto.unidade || 'UN'}</td>
                              <td className={styles.textRight}>0 {produto.unidade || 'UN'}</td>
                            </tr>
                            <tr>
                              <td>02 - Armazém de Matéria Prima</td>
                              <td className={styles.textRight}>0 {produto.unidade || 'UN'}</td>
                              <td className={styles.textRight}>0</td>
                              <td className={styles.textRight}>0 {produto.unidade || 'UN'}</td>
                              <td className={styles.textRight}>0 {produto.unidade || 'UN'}</td>
                            </tr>
                          </>
                        )}
                      </tbody>
                    </table>

                    {/* Histórico de Sincronizações com a Omie */}
                    <div className={styles.historicoSyncSecao}>
                      <div className={styles.historicoSyncHeader}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <Clock size={16} color="var(--cor-destaque)" />
                          <h4 style={{ margin: 0, fontSize: '0.92rem', color: 'var(--cor-texto-principal)' }}>Histórico de Sincronizações (Omie)</h4>
                        </div>
                        <button 
                          className={styles.btnRecarregarHistorico}
                          onClick={carregarHistoricoSync}
                          disabled={loadingHistorico}
                          title="Recarregar histórico"
                        >
                          <RefreshCw size={13} className={loadingHistorico ? styles.spin : ''} />
                        </button>
                      </div>

                      {loadingHistorico ? (
                        <p style={{ color: 'var(--cor-texto-secundario)', fontSize: '0.85rem', margin: '10px 0' }}>Carregando histórico...</p>
                      ) : historicoSync.length === 0 ? (
                        <div className={styles.historicoVazio}>
                          <p style={{ margin: 0 }}>Nenhuma sincronização registrada ainda para este produto.</p>
                          <small style={{ color: 'var(--cor-texto-secundario)' }}>Clique em "Sincronizar Saldo Agora" para registrar a primeira conferência.</small>
                        </div>
                      ) : (
                        <div className={styles.tabelaHistoricoWrapper}>
                          <table className={styles.tabelaGenerica}>
                            <thead>
                              <tr>
                                <th>Data / Hora</th>
                                <th>Origem</th>
                                <th>Responsável</th>
                                <th className={styles.textRight}>Saldo Anterior</th>
                                <th className={styles.textRight}>Novo Saldo</th>
                                <th className={styles.textRight}>Variação</th>
                                <th style={{ textAlign: 'center' }}>Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              {historicoSync.map(item => (
                                <tr key={item.id}>
                                  <td style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                                    {new Date(item.criado_em).toLocaleString('pt-BR')}
                                  </td>
                                  <td>
                                    <span className={item.origem === 'AUTOMATICO_NOTURNO' ? styles.badgeOrigemAuto : styles.badgeOrigemManual}>
                                      {item.origem === 'AUTOMATICO_NOTURNO' ? 'Rotina Noturna' : 'Manual'}
                                    </span>
                                  </td>
                                  <td style={{ fontSize: '0.82rem' }}>
                                    <strong>{item.usuario || 'Sistema'}</strong>
                                  </td>
                                  <td className={styles.textRight} style={{ fontSize: '0.85rem', fontFamily: 'monospace' }}>
                                    {item.saldo_anterior ?? '-'}
                                  </td>
                                  <td className={styles.textRight} style={{ fontSize: '0.85rem', fontFamily: 'monospace', fontWeight: 'bold' }}>
                                    {item.saldo_novo ?? '-'}
                                  </td>
                                  <td className={styles.textRight} style={{ 
                                    fontSize: '0.85rem', 
                                    fontFamily: 'monospace', 
                                    fontWeight: 'bold',
                                    color: (item.diferenca > 0 ? 'var(--cor-sucesso)' : (item.diferenca < 0 ? 'var(--cor-erro)' : 'var(--cor-texto-secundario)')) 
                                  }}>
                                    {item.diferenca !== null ? `${item.diferenca > 0 ? '+' : ''}${item.diferenca}` : '-'}
                                  </td>
                                  <td style={{ textAlign: 'center' }}>
                                    <span className={item.status === 'SUCESSO' ? styles.badgeStatusSucesso : styles.badgeStatusErro}>
                                      {item.status}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {produto.lotes && produto.lotes.length > 0 && (
                      <div style={{ marginTop: '24px' }}>
                        <h4 style={{ marginBottom: '12px', color: 'var(--cor-destaque)' }}>Lotes Ativos no Almoxarifado (FEFO)</h4>
                        <table className={styles.tabelaGenerica}>
                          <thead>
                            <tr>
                              <th>Número do Lote</th>
                              <th className={styles.textRight}>Estoque Restante</th>
                              <th className={styles.textRight}>Data de Validade</th>
                            </tr>
                          </thead>
                          <tbody>
                            {produto.lotes.filter(l => l.quantidade > 0).map((lote, index) => (
                              <tr key={lote.numero} className={index === 0 ? styles.rowHighlight : ''}>
                                <td><strong>{lote.numero}</strong></td>
                                <td className={styles.textRight}><strong>{lote.quantidade}</strong> {produto.unidade}</td>
                                <td className={styles.textRight} style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '8px' }}>
                                  {new Date(lote.validade).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}
                                  <button
                                    title="Editar data de validade deste lote"
                                    onClick={() => handleEditLoteDate(lote.numero, lote.validade)}
                                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--cor-destaque)', padding: '4px' }}
                                  >
                                    <Edit2 size={14} />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}


                {activeTab === 'caracteristicas' && (
                  <div className={styles.tabCaracteristicas}>
                    <div className={styles.tabHeaderRow}>
                      <p className={styles.tabInfo}>
                        Estas são as características deste produto cadastradas e sincronizadas com a Omie.<br />
                        <small>Clique em editar ou duas vezes em uma linha para alterar o conteúdo de qualquer característica.</small>
                      </p>
                      <button className={styles.btnIncluirCarac} onClick={handleOpenAddCarac}>
                        <Plus size={14} /> Incluir uma nova característica
                      </button>
                    </div>

                    <table className={styles.tabelaGenerica}>
                      <thead>
                        <tr>
                          <th>Característica</th>
                          <th>Conteúdo</th>
                          <th>Tipo</th>
                          <th style={{ width: '80px', textAlign: 'center' }}>Ações</th>
                        </tr>
                      </thead>
                      <tbody>
                        {produto.marca && !caracteristicas.some(c => (c.cNomeCaract || c.nome || c.cNomeCaracteristica)?.toUpperCase() === 'MARCA') && (
                          <tr>
                            <td><strong>MARCA</strong></td>
                            <td><strong>{produto.marca}</strong></td>
                            <td className={styles.textFaded}>Omie (Padrão)</td>
                            <td style={{ textAlign: 'center' }}>-</td>
                          </tr>
                        )}
                        {caracteristicas.length === 0 && !produto.marca ? (
                          <tr>
                            <td colSpan={4} className={styles.tabEmpty}>
                              Nenhuma característica cadastrada para este produto. Clique em "Incluir uma nova característica" acima para adicionar (ex: SETOR, ENDEREÇO, etc.).
                            </td>
                          </tr>
                        ) : (
                          caracteristicas.map((c, idx) => {
                            const nome = c.cNomeCaract || c.nome || c.cNomeCaracteristica || 'Sem Nome';
                            const conteudo = c.cConteudo !== undefined ? c.cConteudo : (c.conteudo !== undefined ? c.conteudo : '');
                            const isSetor = nome.toUpperCase() === 'SETOR';
                            const isEndereco = nome.toUpperCase() === 'ENDEREÇO' || nome.toUpperCase() === 'ENDERECO';

                            return (
                              <tr 
                                key={idx} 
                                className={idx === 0 ? styles.rowHighlight : ''} 
                                onDoubleClick={() => handleOpenEditCarac(idx)}
                                style={{ cursor: 'pointer' }}
                                title="Clique duas vezes para editar"
                              >
                                <td>
                                  <strong>{nome}</strong>
                                  {isSetor && <span className={styles.badgeSetorModal} style={{ marginLeft: '8px' }}>Setor</span>}
                                  {isEndereco && <span className={styles.badgeSetorModal} style={{ marginLeft: '8px' }}>Localização</span>}
                                </td>
                                <td><strong>{conteudo || <span className={styles.textFaded}>&lt;vazio&gt;</span>}</strong></td>
                                <td className={styles.textFaded}>{isSetor ? 'Setor Integrado Omie' : (isEndereco ? 'Endereço Almoxarifado' : 'Característica')}</td>
                                <td>
                                  <div style={{ display: 'flex', justifyContent: 'center', gap: '4px' }}>
                                    <button 
                                      className={styles.btnActionIcon} 
                                      onClick={(e) => { e.stopPropagation(); handleOpenEditCarac(idx); }} 
                                      title="Editar"
                                    >
                                      <Edit2 size={13} />
                                    </button>
                                    <button 
                                      className={`${styles.btnActionIcon} ${styles.btnActionIconDanger}`} 
                                      onClick={(e) => { e.stopPropagation(); handleRemoveCarac(idx); }} 
                                      title="Remover"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {activeTab === 'compras' && (
                  <div className={styles.tabCompras}>
                    {/* Barra Superior / Ações */}
                    <div className={styles.tabComprasHeader}>
                      <div className={styles.tabComprasHeaderInfo}>
                        <ShoppingCart size={16} color="var(--cor-destaque)" />
                        <div>
                          <strong style={{ fontSize: '0.85rem', color: 'var(--cor-texto-principal)' }}>Histórico de Compras e Entradas</strong>
                          <p className={styles.tabInfo} style={{ margin: 0, fontSize: '0.74rem' }}>
                            Registros de Pedidos de Compra Omie e Recebimentos Fiscais do Almoxarifado.
                          </p>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        {historicoCompras.length > 0 && (
                          <div className={styles.comprasSearchBox}>
                            <Search size={13} color="var(--cor-texto-secundario)" />
                            <input
                              type="text"
                              value={termoBuscaCompras}
                              onChange={(e) => setTermoBuscaCompras(e.target.value)}
                              placeholder="Filtrar por fornecedor, pedido ou data..."
                            />
                            {termoBuscaCompras && (
                              <button
                                type="button"
                                onClick={() => setTermoBuscaCompras('')}
                                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, color: 'var(--cor-texto-secundario)' }}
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
                          title="Buscar histórico de NF-e de entrada e pedidos de compra da Omie para o banco de dados"
                        >
                          <RefreshCw size={12} className={isSyncingCompras ? styles.spin : ''} />
                          <span>{isSyncingCompras ? 'Sincronizando...' : 'Sincronizar Compras Omie'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Feedback */}
                    {comprasFeedback && (
                      <div className={comprasFeedback.tipo === 'sucesso' ? styles.alertSucesso : styles.alertErro} style={{ marginBottom: '10px' }}>
                        {comprasFeedback.tipo === 'sucesso' ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
                        <span>{comprasFeedback.mensagem}</span>
                      </div>
                    )}

                    {/* Cards de Resumo / KPIs */}
                    {resumoCompras && resumoCompras.totalCompras > 0 && (
                      <div className={styles.kpiComprasGrid}>
                        <div className={styles.kpiCard}>
                          <span className={styles.kpiLabel}>Último Preço Pago</span>
                          <strong className={styles.kpiValorDestaque}>
                            {formatarMoeda(resumoCompras.ultimoPreco)}
                          </strong>
                          <small className={styles.kpiSub}>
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
                          <small className={styles.kpiSub}>Média ponderada/geral</small>
                        </div>
                        <div className={styles.kpiCard}>
                          <span className={styles.kpiLabel}>Total Comprado</span>
                          <strong className={styles.kpiValor}>
                            {resumoCompras.totalQuantidade} {produto.unidade || 'UN'}
                          </strong>
                          <small className={styles.kpiSub}>{resumoCompras.totalCompras} pedido(s) registrado(s)</small>
                        </div>
                      </div>
                    )}

                    {/* Tabela de Compras */}
                    {loadingCompras ? (
                      <div className={styles.comprasLoading}>
                        <RefreshCw size={20} className={styles.spin} color="var(--cor-destaque)" />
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
                            </tr>
                          </thead>
                          <tbody>
                            {historicoCompras
                              .filter(c => {
                                if (!termoBuscaCompras.trim()) return true;
                                const t = termoBuscaCompras.toLowerCase();
                                const forn = String(c.fornecedorNome || '').toLowerCase();
                                const doc = String(c.numeroDocumento || '').toLowerCase();
                                const cnpj = String(c.fornecedorCnpj || '').toLowerCase();
                                const dt = String(formatarData(c.dataCompra) || '').toLowerCase();
                                return forn.includes(t) || doc.includes(t) || cnpj.includes(t) || dt.includes(t);
                              })
                              .map((compra, index) => (
                              <tr key={compra.id || index} className={index === 0 ? styles.rowHighlight : ''}>
                                <td style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                                  {formatarData(compra.dataCompra)}
                                </td>
                                <td style={{ fontSize: '0.82rem', fontWeight: 'bold' }}>
                                  {compra.numeroDocumento}
                                </td>
                                <td style={{ fontSize: '0.82rem' }}>
                                  <div style={{ fontWeight: '500' }}>{compra.fornecedorNome}</div>
                                  {compra.fornecedorCnpj && (
                                    <div style={{ fontSize: '0.72rem', color: 'var(--cor-texto-secundario)' }}>
                                      CNPJ: {compra.fornecedorCnpj}
                                    </div>
                                  )}
                                </td>
                                <td className={styles.textRight} style={{ fontSize: '0.82rem', fontFamily: 'monospace' }}>
                                  {compra.quantidade} {compra.unidade || produto.unidade || 'UN'}
                                </td>
                                <td className={styles.textRight} style={{ fontSize: '0.84rem', fontWeight: 'bold', color: 'var(--cor-texto-principal)' }}>
                                  {formatarMoeda(compra.valorUnitario)}
                                </td>
                                <td className={styles.textRight} style={{ fontSize: '0.84rem', fontWeight: 'bold', color: 'var(--cor-destaque)' }}>
                                  {formatarMoeda(compra.valorTotal)}
                                </td>
                                <td style={{ textAlign: 'center' }}>
                                  <span className={
                                    compra.origem === 'OMIE_NFE' ? styles.badgeOrigemNFe :
                                    compra.origem === 'OMIE' ? styles.badgeOrigemOmie :
                                    styles.badgeOrigemAlmox
                                  }>
                                    {compra.origemLabel || compra.origem}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className={styles.emptyCompras}>
                        <ShoppingCart size={32} color="var(--cor-texto-secundario)" />
                        <p style={{ margin: '8px 0 4px', fontSize: '0.9rem', color: 'var(--cor-texto-principal)' }}>
                          <strong>Nenhuma compra registrada para este produto</strong>
                        </p>
                        <span style={{ fontSize: '0.78rem', color: 'var(--cor-texto-secundario)', maxWidth: '420px', textAlign: 'center', lineHeight: '1.4' }}>
                          O produto ainda não teve compras registradas ou os pedidos de compra ainda não foram sincronizados da Omie.
                        </span>
                        <button
                          type="button"
                          className={styles.btnSyncOmieDestaque}
                          style={{ marginTop: '14px' }}
                          onClick={handleSyncComprasOmie}
                          disabled={isSyncingCompras}
                        >
                          <RefreshCw size={12} className={isSyncingCompras ? styles.spin : ''} />
                          <span>{isSyncingCompras ? 'Sincronizando com a Omie...' : 'Sincronizar Pedidos de Compra Omie'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}


              </div>
            </div>

          </div>

          {/* Coluna Direita (Ações Primárias) */}
          <div className={styles.actionSidebar}>
            <button className={styles.btnSalvarSidebar} onClick={handleSave} disabled={isSaving}>
              <Save size={14} /> {isSaving ? 'Salvando...' : 'Salvar'}
            </button>
            <button 
              className={styles.btnSyncOmie} 
              onClick={handleSyncOmie} 
              disabled={isSyncing}
              title="Consultar saldo atual em tempo real na Omie"
            >
              <RefreshCw size={13} className={isSyncing ? styles.spin : ''} /> 
              {isSyncing ? 'Sincronizando...' : 'Sincronizar Omie'}
            </button>
          </div>

        </div>

        {/* Rodapé do Modal Padronizado */}
        <div className={styles.modalFooter}>
          <button 
            type="button" 
            className={styles.btnExcluirFooter} 
            title="Excluir cadastro local do produto"
            onClick={() => alert('Função de exclusão em modo somente leitura para integridade do cadastro Omie.')}
          >
            <Trash2 size={13} /> Excluir
          </button>
          <div className={styles.modalFooterRight}>
            <button type="button" className={styles.btnFecharFooter} onClick={onClose}>
              Fechar
            </button>
            <button 
              type="button" 
              className={styles.btnSalvarFooter} 
              onClick={handleSave} 
              disabled={isSaving}
            >
              <Save size={13} /> {isSaving ? 'Salvando...' : 'Salvar Alterações'}
            </button>
          </div>
        </div>
      </div>

      {/* Sub-Modal de Inclusão/Edição de Característica */}
      {showSubModal && (
        <div className={styles.subModalOverlay} onClick={(e) => { e.stopPropagation(); setShowSubModal(false); }}>
          <div className={styles.subModalContent} onClick={(e) => e.stopPropagation()}>
            <div className={styles.subModalHeader}>
              <h3 className={styles.textDestaque}>
                {editingCaracIndex !== null ? 'Editar Característica do Produto' : 'Nova Característica do Produto'}
              </h3>
              <button className={styles.btnCloseSub} onClick={() => setShowSubModal(false)}>
                Fechar <X size={18} />
              </button>
            </div>

            <div className={styles.subModalBody}>
              <h4>Selecione uma característica ou digite o nome e seu conteúdo</h4>

              <div className={styles.subModalGrid}>
                <div className={styles.formGroupCustom}>
                  <label>Nome da Característica</label>
                  <div className={styles.inputWithIcons}>
                    <Search size={16} className={styles.iconLeft} />
                    <input 
                      type="text" 
                      list="lista-caracteristicas-sugeridas"
                      placeholder="Ex: SETOR, ENDEREÇO, MARCA, CORREDOR..." 
                      value={novaCaracNome}
                      onChange={(e) => setNovaCaracNome(e.target.value.toUpperCase())}
                    />
                    <datalist id="lista-caracteristicas-sugeridas">
                      <option value="SETOR" />
                      <option value="ENDEREÇO" />
                      <option value="MARCA" />
                      <option value="CORREDOR" />
                      <option value="PRATELEIRA" />
                      <option value="APLICAÇÃO" />
                      <option value="MODELO" />
                      <option value="CATEGORIA" />
                    </datalist>
                  </div>
                </div>

                <div className={styles.formGroupCustom}>
                  <label>Conteúdo da Característica</label>
                  {novaCaracNome === 'SETOR' ? (
                    <select
                      value={normalizarSetor(novaCaracConteudo)}
                      onChange={(e) => setNovaCaracConteudo(e.target.value)}
                      autoFocus
                    >
                      <option value="">-- Selecione o Setor --</option>
                      {SETORES_OMIE.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                      {novaCaracConteudo && !SETORES_OMIE.includes(normalizarSetor(novaCaracConteudo)) && (
                        <option value={novaCaracConteudo}>{novaCaracConteudo} (Atual / Não Padronizado)</option>
                      )}
                    </select>
                  ) : (
                    <input 
                      type="text" 
                      placeholder="Ex: Elétrica, Mecânica, Gaveta 3, 220V..." 
                      value={novaCaracConteudo}
                      onChange={(e) => setNovaCaracConteudo(e.target.value)}
                      autoFocus
                    />
                  )}
                </div>
              </div>

              <div className={styles.subModalToggles}>
                <div className={styles.toggleRow}>
                  <div className={styles.toggleSwitch}></div>
                  <span>Sincronizar esta característica diretamente com o cadastro da Omie</span>
                </div>
              </div>
            </div>

            <div className={styles.subModalFooter}>
              <button className={styles.btnConfirmar} onClick={handleConfirmSubModalCarac}>
                <Check size={16} /> {editingCaracIndex !== null ? 'Atualizar Característica' : 'Confirmar e Adicionar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProdutoModal;
