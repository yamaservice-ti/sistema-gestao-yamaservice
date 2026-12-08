import React, { useState, useEffect } from 'react';
import { Trash2, Edit2 } from 'lucide-react';
import styles from './index.module.css';

export default function ModalCadastroGerador({ isOpen, onClose, onSave }) {
  const [editId, setEditId] = useState(null);
  const [codigo, setCodigo] = useState('');
  const [tipoLocalizacao, setTipoLocalizacao] = useState('GRANJA'); // 'GRANJA' | 'OUTRO'
  const [granja, setGranja] = useState('');
  const [localizacaoOutro, setLocalizacaoOutro] = useState('');
  const [marca, setMarca] = useState('');
  const [horimetroAtual, setHorimetroAtual] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [geradoresCadastrados, setGeradoresCadastrados] = useState([]);

  const granjas = [
    'G. AREAL',
    'G. PALMEIRA',
    'G. ITA',
    'G. MOSQUEIRO',
    'G. GENIPAUBA',
    'G. CAMPINA',
    'G. AGUA BRANCA',
    'G. CASTANHEIRA',
    'G. GUARIMÃ',
    'G. SÃO CAETANO',
    'G. AVICEMA',
    'G. KIMURA',
    'G. KAWAMURA'
  ];

  const fetchGeradores = async () => {
    try {
      const res = await fetch(`/api/geradores`);
      const data = await res.json();
      setGeradoresCadastrados(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Erro ao buscar geradores:', err);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchGeradores();
    }
  }, [isOpen]);

  const limparForm = () => {
    setEditId(null);
    setCodigo('');
    setTipoLocalizacao('GRANJA');
    setGranja('');
    setLocalizacaoOutro('');
    setMarca('');
    setHorimetroAtual('');
  };

  const handleEditar = (g) => {
    setEditId(g.id);
    setCodigo(g.codigo && g.codigo !== g.granja && g.codigo !== g.nome ? g.codigo : '');
    setMarca(g.marca || '');
    setHorimetroAtual(g.horimetroAtual !== undefined && g.horimetroAtual !== null ? String(g.horimetroAtual) : '');

    const localSalvo = (g.granja || g.localizacao || g.nome || '').trim();
    const granjaMatch = granjas.find(gr => gr.toUpperCase() === localSalvo.toUpperCase());

    if (granjaMatch) {
      setTipoLocalizacao('GRANJA');
      setGranja(granjaMatch);
      setLocalizacaoOutro('');
    } else {
      setTipoLocalizacao('OUTRO');
      setGranja('');
      setLocalizacaoOutro(localSalvo);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const localizacaoFinal = tipoLocalizacao === 'GRANJA'
      ? granja.trim()
      : localizacaoOutro.trim().toUpperCase();

    if (!localizacaoFinal && !codigo.trim()) {
      alert('Informe o código GGE ou a localização/granja do gerador.');
      return;
    }

    if (tipoLocalizacao === 'OUTRO' && !localizacaoOutro.trim()) {
      alert('Por favor, digite o nome do local/empresa (ex: Sede / Empresa, Oficina Central).');
      return;
    }

    if (tipoLocalizacao === 'GRANJA' && !granja.trim()) {
      alert('Por favor, selecione a granja associada.');
      return;
    }

    setIsSaving(true);
    try {
      const response = await fetch(`/api/geradores`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editId || undefined,
          codigo: codigo.trim().toUpperCase() || undefined,
          granja: localizacaoFinal,
          localizacao: localizacaoFinal,
          marca: marca.trim().toUpperCase() || undefined,
          horimetroAtual: horimetroAtual !== '' ? parseFloat(horimetroAtual) : undefined
        })
      });

      if (!response.ok) throw new Error('Erro ao salvar gerador');
      
      const data = await response.json();
      alert(editId ? 'Gerador atualizado com sucesso!' : 'Gerador cadastrado com sucesso!');
      if (onSave) onSave(data.gerador);
      fetchGeradores();
      limparForm();
    } catch (error) {
      console.error(error);
      alert('Erro ao salvar o gerador.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeletar = async (id, identificador) => {
    if (!window.confirm(`Tem certeza que deseja excluir o gerador ${identificador}?`)) return;

    try {
      const res = await fetch(`/api/geradores/${id}`, {
        method: 'DELETE'
      });

      if (!res.ok) throw new Error('Falha ao deletar gerador');

      alert('Gerador excluído com sucesso!');
      fetchGeradores();
    } catch (error) {
      console.error(error);
      alert('Erro ao excluir gerador.');
    }
  };

  if (!isOpen) return null;

  return (
    <div className={styles.modalOverlay}>
      <div className={`${styles.modalContent} ${styles.p20}`} style={{ maxWidth: '900px', width: '95%' }}>
        <div className={styles.modalHeader}>
          <h2>Cadastrar e Gerenciar Geradores</h2>
          <button className={styles.closeBtn} onClick={onClose} type="button">X</button>
        </div>
        
        <form onSubmit={handleSubmit} style={{ marginBottom: '24px' }}>
          <div className={styles.formGrid}>
            <div className={styles.formGroup}>
              <label>Código GGE (Identificador)</label>
              <input 
                type="text" 
                placeholder="Ex: GGE0022"
                value={codigo}
                onChange={e => setCodigo(e.target.value.toUpperCase())}
              />
            </div>

            <div className={styles.formGroup}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <label style={{ margin: 0 }}>Localização do Gerador *</label>
                <div style={{ display: 'inline-flex', gap: '4px' }}>
                  <button
                    type="button"
                    onClick={() => setTipoLocalizacao('GRANJA')}
                    style={{
                      padding: '3px 8px',
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      borderRadius: '4px',
                      cursor: 'pointer',
                      border: tipoLocalizacao === 'GRANJA' ? '1.5px solid var(--cor-destaque)' : '1px solid var(--cor-borda-cartao)',
                      backgroundColor: tipoLocalizacao === 'GRANJA' ? 'rgba(255, 107, 0, 0.12)' : 'var(--cor-fundo-principal)',
                      color: tipoLocalizacao === 'GRANJA' ? 'var(--cor-destaque)' : 'var(--cor-texto-secundario)',
                      transition: 'all 0.15s'
                    }}
                  >
                    Granja
                  </button>
                  <button
                    type="button"
                    onClick={() => setTipoLocalizacao('OUTRO')}
                    style={{
                      padding: '3px 8px',
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      borderRadius: '4px',
                      cursor: 'pointer',
                      border: tipoLocalizacao === 'OUTRO' ? '1.5px solid var(--cor-destaque)' : '1px solid var(--cor-borda-cartao)',
                      backgroundColor: tipoLocalizacao === 'OUTRO' ? 'rgba(255, 107, 0, 0.12)' : 'var(--cor-fundo-principal)',
                      color: tipoLocalizacao === 'OUTRO' ? 'var(--cor-destaque)' : 'var(--cor-texto-secundario)',
                      transition: 'all 0.15s'
                    }}
                  >
                    Outro Local / Empresa
                  </button>
                </div>
              </div>

              {tipoLocalizacao === 'GRANJA' ? (
                <select 
                  value={granja} 
                  onChange={e => setGranja(e.target.value)}
                  required
                >
                  <option value="">Selecione a Granja...</option>
                  {granjas.map(g => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              ) : (
                <input 
                  type="text" 
                  placeholder="Ex: Sede / Empresa, Oficina Central, Fábrica de Ração..."
                  value={localizacaoOutro}
                  onChange={e => setLocalizacaoOutro(e.target.value.toUpperCase())}
                  required
                />
              )}
            </div>

            <div className={styles.formGroup}>
              <label>Marca do Gerador</label>
              <input 
                type="text" 
                placeholder="Ex: MWM, CUMMINS, STEMAC..."
                value={marca}
                onChange={e => setMarca(e.target.value.toUpperCase())}
              />
            </div>

            <div className={styles.formGroup}>
              <label>Horímetro Atual Inicial</label>
              <input 
                type="number" 
                step="0.01"
                placeholder="Ex: 855"
                value={horimetroAtual}
                onChange={e => setHorimetroAtual(e.target.value)}
              />
            </div>
          </div>

          <div className={styles.formActions} style={{ marginTop: '16px' }}>
            {editId && (
              <button type="button" className={styles.btnCancel} onClick={limparForm}>Cancelar Edição</button>
            )}
            <button type="button" className={styles.btnCancel} onClick={onClose}>Fechar</button>
            <button type="submit" className={styles.btnPrimary} disabled={isSaving}>
              {isSaving ? 'Salvando...' : (editId ? 'Atualizar Gerador' : 'Salvar Gerador')}
            </button>
          </div>
        </form>

        {/* Tabela de Geradores Já Cadastrados */}
        <div style={{ borderTop: '1px solid var(--cor-borda-cartao)', paddingTop: '16px' }}>
          <h3 style={{ fontSize: '0.9rem', marginBottom: '10px', color: 'var(--cor-texto-principal)' }}>
            Geradores Cadastrados ({geradoresCadastrados.length})
          </h3>
          
          {geradoresCadastrados.length === 0 ? (
            <p style={{ fontSize: '0.8rem', color: 'var(--cor-texto-secundario)' }}>Nenhum gerador cadastrado no momento.</p>
          ) : (
            <div style={{ maxHeight: '300px', overflowY: 'auto', borderRadius: '6px', border: '1px solid var(--cor-borda-cartao)' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead>
                  <tr style={{ backgroundColor: 'var(--cor-fundo-sutil-forte)', textAlign: 'left' }}>
                    <th style={{ padding: '8px 12px' }}>CÓDIGO (GGE)</th>
                    <th style={{ padding: '8px 12px' }}>LOCALIZAÇÃO / GRANJA</th>
                    <th style={{ padding: '8px 12px' }}>MARCA</th>
                    <th style={{ padding: '8px 12px' }}>HORÍMETRO</th>
                    <th style={{ padding: '8px 12px', textAlign: 'center' }}>AÇÕES</th>
                  </tr>
                </thead>
                <tbody>
                  {geradoresCadastrados.map(g => {
                    const localExibicao = g.granja || g.localizacao || g.nome || '-';
                    const rotuloId = g.codigo ? `${g.codigo} (${localExibicao})` : localExibicao;

                    return (
                      <tr key={g.id} style={{ borderBottom: '1px solid var(--cor-borda-cartao)' }}>
                        <td style={{ padding: '8px 12px', fontWeight: 'bold', color: 'var(--cor-destaque)' }}>{g.codigo || '-'}</td>
                        <td style={{ padding: '8px 12px', fontWeight: '600' }}>{localExibicao}</td>
                        <td style={{ padding: '8px 12px' }}>{g.marca || '-'}</td>
                        <td style={{ padding: '8px 12px' }}>{g.horimetroAtual || 0} h</td>
                        <td style={{ padding: '8px 12px', textAlign: 'center' }}>
                          <div style={{ display: 'inline-flex', gap: '6px' }}>
                            <button
                              type="button"
                              onClick={() => handleEditar(g)}
                              style={{
                                backgroundColor: 'rgba(59, 130, 246, 0.1)',
                                color: '#3b82f6',
                                border: '1px solid rgba(59, 130, 246, 0.3)',
                                borderRadius: '4px',
                                padding: '4px 10px',
                                fontSize: '0.75rem',
                                fontWeight: '600',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px'
                              }}
                              title="Editar Gerador / Vincular GGE"
                            >
                              <Edit2 size={12} /> Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletar(g.id, rotuloId)}
                              style={{
                                backgroundColor: 'rgba(239, 68, 68, 0.1)',
                                color: '#ef4444',
                                border: '1px solid rgba(239, 68, 68, 0.3)',
                                borderRadius: '4px',
                                padding: '4px 10px',
                                fontSize: '0.75rem',
                                fontWeight: '600',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px'
                              }}
                              title="Excluir este Gerador"
                            >
                              <Trash2 size={12} /> Excluir
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
