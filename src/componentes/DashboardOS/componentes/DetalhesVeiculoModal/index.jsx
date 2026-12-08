import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Truck,
  Clock,
  AlertTriangle,
  CheckCircle,
  FileText,
  Droplet,
  Wrench,
  Fuel,
  Edit3,
  History,
  Save,
  RotateCcw
} from 'lucide-react';
import { ABASTECIDA } from '../../../../utils/combustivelStatus';
import { parseOdometroNumero, normalizarIdentificadorFrota } from '../../../../utils/formatadorOdometro';
import styles from './index.module.css';

// Helpers para data
function formatDateBR(dateStr, timeStr = '') {
  if (!dateStr) return '-';
  const onlyDate = dateStr.split('T')[0].split(' ')[0];
  let timeExtracted = timeStr;
  
  if (!timeExtracted && dateStr.includes('T')) {
    timeExtracted = dateStr.split('T')[1].substring(0, 5);
  } else if (!timeExtracted && dateStr.includes(' ')) {
    timeExtracted = dateStr.split(' ')[1].substring(0, 5);
  }

  const parts = onlyDate.split('-');
  let fDate = dateStr;
  if (parts.length === 3) {
    fDate = `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  
  return timeExtracted ? `${fDate} às ${timeExtracted}` : fDate;
}

// Helpers numéricos canônicos
function parseKM(kmString) {
  return parseOdometroNumero(kmString) || 0;
}

const DetalhesVeiculoModal = ({ placa, osList, veiculosConfig, onClose, onRefresh }) => {
  const [osListLocal, setOsListLocal] = useState(osList || []);
  const [veiculosConfigLocal, setVeiculosConfigLocal] = useState(veiculosConfig || []);

  useEffect(() => {
    setOsListLocal(osList || []);
  }, [osList]);

  useEffect(() => {
    setVeiculosConfigLocal(veiculosConfig || []);
  }, [veiculosConfig]);

  // Encontra a configuração do veículo
  const placaNormRef = normalizarIdentificadorFrota(placa);
  const conf = veiculosConfigLocal?.find(v => normalizarIdentificadorFrota(v.placa) === placaNormRef);
  const isMaq = conf?.tipoEquipamento === 'MAQUINA' || conf?.tipoMedicao === 'Horas' || conf?.tipoMedicao === 'HORAS' || placaNormRef.startsWith('TRA');
  const unidade = isMaq ? 'Horas' : 'KM';
  const labelMedicao = isMaq ? 'Horímetro Atual' : 'KM Atual';

  // Usuário logado para auditoria da correção
  const currentUser = useMemo(() => {
    try {
      const saved = localStorage.getItem('almoxarifado_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  }, []);

  // Estado de edição auditada de KM de uma O.S.
  const [osEditandoKm, setOsEditandoKm] = useState(null);
  const [kmInicialInput, setKmInicialInput] = useState('');
  const [kmFinalInput, setKmFinalInput] = useState('');
  const [motivoCorrecao, setMotivoCorrecao] = useState('');
  const [atualizarCadastro, setAtualizarCadastro] = useState(false);
  const [salvandoCorrecao, setSalvandoCorrecao] = useState(false);
  const [erroCorrecao, setErroCorrecao] = useState('');

  // Buscar Histórico de Abastecimentos
  const [historicoAbastecimentos, setHistoricoAbastecimentos] = useState([]);
  useEffect(() => {
    fetch('/api/combustivel')
      .then(res => res.json())
      .then(data => {
        const abstVeiculo = (Array.isArray(data) ? data : []).filter(d => {
          if (d.categoriaDestino === 'OUTROS' || d.isFrotaPropria === false) return false;
          const statusOk = d.status === ABASTECIDA || d.status === 'CONCLUÍDO' || d.status === 'CONCLUIDO' || !d.status || d.status === 'FINALIZADO';

          const placaRef = (placa || '').trim().toUpperCase();
          const placaRefNorm = normalizarIdentificadorFrota(placa);
          const matchNorm =
            (d.veiculo && normalizarIdentificadorFrota(d.veiculo) === placaRefNorm) ||
            (d.placa && normalizarIdentificadorFrota(d.placa) === placaRefNorm) ||
            (d.uConsu && normalizarIdentificadorFrota(d.uConsu) === placaRefNorm);
          const matchVeiculo = d.veiculo && String(d.veiculo).toUpperCase().includes(placaRef);
          const matchPlaca = d.placa && String(d.placa).toUpperCase().includes(placaRef);
          const matchUconsu = d.uConsu && String(d.uConsu).toUpperCase().includes(placaRef);

          return statusOk && (matchNorm || matchVeiculo || matchPlaca || matchUconsu);
        });
        abstVeiculo.sort((a, b) => {
          const dateA = new Date(a.data_abastecimento || a.data_hora || a.data || 0);
          const dateB = new Date(b.data_abastecimento || b.data_hora || b.data || 0);
          return dateB - dateA;
        });
        setHistoricoAbastecimentos(abstVeiculo);
      })
      .catch(err => console.error('Erro ao buscar abastecimentos do veículo:', err));
  }, [placa]);

  // Filtra as O.S. que esse veículo participou
  const historicoOS = useMemo(() => {
    if (!osListLocal) return [];

    const osDoVeiculo = [];
    const placaRef = (placa || '').trim().toUpperCase();

    osListLocal.forEach(os => {
      if (os.categoriaAlvoOS === 'OUTROS' || os.isFrotaPropria === false) return;
      const veiculosDestaOS = [];
      if (os.veiculos && os.veiculos.length > 0) {
        veiculosDestaOS.push(...os.veiculos);
      } else if (os.usouVeiculo === 'Sim' && os.placaVeiculo) {
        veiculosDestaOS.push({ 
          placa: os.placaVeiculo, 
          km: os.kmRodado, 
          kmInicial: os.kmInicial, 
          kmFinal: os.kmFinal 
        });
      }

      if (os.servicosExecutados && Array.isArray(os.servicosExecutados)) {
        os.servicosExecutados.forEach(s => {
          if (s.veiculosUtilizados && Array.isArray(s.veiculosUtilizados)) {
            veiculosDestaOS.push(...s.veiculosUtilizados);
          }
        });
      }

      let veiculoNaOS = veiculosDestaOS.find(v => v.placa && normalizarIdentificadorFrota(v.placa) === placaNormRef);
      if (!veiculoNaOS && normalizarIdentificadorFrota(os.centroCusto) === placaNormRef) {
        veiculoNaOS = {
          placa: os.centroCusto,
          km: os.kmRodado || '',
          kmInicial: '',
          kmFinal: os.kmManutencao || os.kmRodado || '',
          trocouOleo: os.trocouOleo,
          fezRevisao: os.fezRevisao
        };
      }

      if (veiculoNaOS) {
        osDoVeiculo.push({
          ...os,
          dadosVeiculo: veiculoNaOS
        });
      }
    });

    return osDoVeiculo.sort((a, b) => {
      const dateA = new Date(a.dataFim || a.dataInicio || a.dataCadastro || 0);
      const dateB = new Date(b.dataFim || b.dataInicio || b.dataCadastro || 0);
      return dateB - dateA;
    });
  }, [osListLocal, placa]);

  // Histórico consolidado de correções de KM/Horímetro deste veículo (vindo das O.S. e/ou da ficha do veículo)
  const historicoCorrecoesKm = useMemo(() => {
    const mapa = new Map();
    const placaRef = (placa || '').trim().toUpperCase();

    if (conf && Array.isArray(conf.historicoCorrecoesKm)) {
      conf.historicoCorrecoesKm.forEach(c => {
        if (!c.placa || c.placa.trim().toUpperCase() === placaRef) {
          mapa.set(c.id || `${c.codigoOS}-${c.data}`, c);
        }
      });
    }

    historicoOS.forEach(os => {
      if (Array.isArray(os.historicoCorrecoesKm)) {
        os.historicoCorrecoesKm.forEach(c => {
          if (!c.placa || c.placa.trim().toUpperCase() === placaRef) {
            mapa.set(c.id || `${c.codigoOS}-${c.data}`, {
              ...c,
              codigoOS: c.codigoOS || os.codigo
            });
          }
        });
      }
    });

    return Array.from(mapa.values()).sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0));
  }, [conf, historicoOS, placa]);

  // KM de referência para cálculo das metas ("Faltam X KM"):
  // Prioriza o kmAtual oficial do cadastro do veículo (sincronizado com RevisaoVeiculo e statusRevisao.js),
  // usando o histórico apenas como fallback caso o veículo ainda não tenha kmAtual no cadastro.
  const kmReferenciaMeta = useMemo(() => {
    const kmOficialCadastro = parseKM(conf?.kmAtual);
    if (kmOficialCadastro > 0) return kmOficialCadastro;

    let max = 0;
    historicoOS.forEach(os => {
      const kmf = parseKM(os.dadosVeiculo?.kmFinal);
      if (kmf > max) max = kmf;
    });
    historicoAbastecimentos.forEach(abast => {
      const kmAbast = parseKM(abast.km || abast.km_abastecimento);
      if (kmAbast > max) max = kmAbast;
    });
    return max > 0 ? max : null;
  }, [conf, historicoOS, historicoAbastecimentos]);

  const abrirEdicaoKmOS = (os) => {
    setErroCorrecao('');
    setOsEditandoKm(os);
    setKmInicialInput(
      os.dadosVeiculo?.kmInicial !== undefined && os.dadosVeiculo?.kmInicial !== null && os.dadosVeiculo?.kmInicial !== ''
        ? String(os.dadosVeiculo.kmInicial)
        : ''
    );
    setKmFinalInput(
      os.dadosVeiculo?.kmFinal !== undefined && os.dadosVeiculo?.kmFinal !== null && os.dadosVeiculo?.kmFinal !== ''
        ? String(os.dadosVeiculo.kmFinal)
        : ''
    );
    setMotivoCorrecao('');
    setAtualizarCadastro(false);
  };

  const handleSalvarCorrecaoKm = async (e) => {
    e.preventDefault();
    if (!osEditandoKm || salvandoCorrecao) return;

    if (!motivoCorrecao || motivoCorrecao.trim().length < 3) {
      setErroCorrecao('Por favor, informe o motivo da correção (mínimo de 3 caracteres) para constar no histórico.');
      return;
    }

    const kIni = kmInicialInput !== '' ? parseKM(kmInicialInput) : '';
    const kFim = kmFinalInput !== '' ? parseKM(kmFinalInput) : '';

    if (kIni !== '' && kFim !== '' && kFim < kIni) {
      setErroCorrecao(`O ${labelMedicao} Final (${kFim.toLocaleString('pt-BR')}) não pode ser menor que o Inicial (${kIni.toLocaleString('pt-BR')}).`);
      return;
    }

    setSalvandoCorrecao(true);
    setErroCorrecao('');

    try {
      const codigoOS = osEditandoKm.codigo || osEditandoKm.id;
      const res = await fetch(`/api/os/${encodeURIComponent(codigoOS)}/corrigir-km-veiculo`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          placa,
          kmInicialNovo: kIni,
          kmFinalNovo: kFim,
          motivo: motivoCorrecao.trim(),
          usuario: currentUser?.nome || currentUser?.username || 'Administrador',
          atualizarCadastroVeiculo: atualizarCadastro,
          novoKmAtualVeiculo: atualizarCadastro && kFim !== '' ? kFim : undefined
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || 'Falha ao salvar correção de KM/Horímetro.');
      }

      if (data.os) {
        setOsListLocal(prev => prev.map(item => (item.codigo === data.os.codigo || item.id === data.os.id) ? data.os : item));
      }
      if (data.veiculo) {
        setVeiculosConfigLocal(prev => prev.map(v => (v.placa || '').trim().toUpperCase() === (placa || '').trim().toUpperCase() ? { ...v, ...data.veiculo } : v));
      }

      if (onRefresh) {
        onRefresh(data.os, data.veiculo);
      }

      setOsEditandoKm(null);
      setMotivoCorrecao('');
    } catch (err) {
      setErroCorrecao(err.message || 'Erro ao comunicar com o servidor.');
    } finally {
      setSalvandoCorrecao(false);
    }
  };

  // Função para renderizar os cards de manutenção
  const renderCardManutencao = (tipo) => {
    if (!conf) return null;

    const kmTroca = Number(tipo === 'oleo' ? conf.kmTrocaOleo : conf.kmRevisao) || 0;
    const intervalo = Number(tipo === 'oleo' ? conf.intervaloTrocaOleo : conf.intervaloRevisao) || 0;
    const meta = kmTroca + intervalo;

    let status = 'Aguardando';
    let cor = '#3b82f6';
    let icone = <Clock size={20} />;
    let diff = 0;

    if (kmReferenciaMeta !== null) {
      diff = meta - kmReferenciaMeta;
      if (diff <= 0) {
        status = 'Vencida';
        cor = '#ef4444';
        icone = <AlertTriangle size={20} />;
      } else if (diff <= (isMaq ? 25 : 500)) {
        status = 'Atenção';
        cor = '#f59e0b';
        icone = <AlertTriangle size={20} />;
      } else {
        status = 'Ok';
        cor = '#10b981';
        icone = <CheckCircle size={20} />;
      }
    }

    return (
      <div className={styles.manutencaoCard} style={{ borderLeft: `4px solid ${cor}` }}>
        <div className={styles.manutencaoHeader}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: cor }}>
            {icone}
            <h4 style={{ margin: 0, fontSize: '0.95rem' }}>
              {tipo === 'oleo' ? 'Troca de Óleo' : 'Revisão Geral'}
            </h4>
          </div>
          <div className={styles.statusBadge} style={{ backgroundColor: `${cor}15`, color: cor }}>
            {status === 'Aguardando' ? 'Aguardando O.S com Fechamento' : status}
          </div>
        </div>

        <div className={styles.manutencaoBody}>
          <div className={styles.infoCol}>
            <span className={styles.infoLabel}>Última:</span>
            <span className={styles.infoValue}>{kmTroca.toLocaleString('pt-BR')} {unidade}</span>
          </div>
          <div className={styles.infoCol}>
            <span className={styles.infoLabel}>Próxima Meta:</span>
            <span className={styles.infoValue}>{meta.toLocaleString('pt-BR')} {unidade}</span>
          </div>
          {kmReferenciaMeta !== null && diff > 0 && (
            <div className={styles.infoCol} style={{ flex: '1 1 100%' }}>
              <span className={styles.infoLabel}>Faltam:</span>
              <span className={styles.infoValue} style={{ color: cor, fontSize: '1.05rem' }}>
                {diff.toLocaleString('pt-BR')} {unidade}
              </span>
            </div>
          )}
          {kmReferenciaMeta !== null && diff <= 0 && (
            <div className={styles.infoCol} style={{ flex: '1 1 100%' }}>
              <span className={styles.infoLabel}>Atraso:</span>
              <span className={styles.infoValue} style={{ color: cor, fontSize: '1.05rem' }}>
                {(diff * -1).toLocaleString('pt-BR')} {unidade} vencidos
              </span>
            </div>
          )}
        </div>
      </div>
    );
  };

  return createPortal(
    <div className={styles.overlay} onClick={onClose}>
      <div className={`${styles.modalCard} ${styles.animateFadeIn}`} onClick={e => e.stopPropagation()}>
        <button onClick={onClose} className={styles.closeButton}>
          <X size={24} />
        </button>

        <div className={styles.header}>
          <div className={styles.titleGroup}>
            <div className={styles.iconWrapper}>
              <Truck size={24} />
            </div>
            <div>
              <h2 className={styles.title}>Histórico do Equipamento: {placa}</h2>
              <div style={{ display: 'flex', gap: '16px', alignItems: 'center', marginTop: '8px', flexWrap: 'wrap' }}>
                <p className={styles.subtitle} style={{ margin: 0 }}>{conf ? (conf.modelo || conf.subtipoMaquina) : 'Não configurado na frota'}</p>
                {conf && conf.kmAtual && (
                  <span className={styles.badgeNeutral} style={{ fontSize: '0.85rem', padding: '4px 10px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    {labelMedicao}: <strong style={{ color: 'var(--cor-texto-principal)' }}>{Number(conf.kmAtual).toLocaleString('pt-BR')} {unidade}</strong>
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className={styles.content}>
          <div className={styles.manutencaoSection}>
            <h3 className={styles.sectionTitle}>
              <Truck size={18} /> Metas de Manutenção ({unidade})
            </h3>
            
            <div className={styles.manutencaoContainer}>
              {renderCardManutencao('oleo')}
              {renderCardManutencao('revisao')}
            </div>
          </div>

          {!conf && (
            <div className={styles.alertNotConfigured}>
              <AlertTriangle size={20} />
              <span>Este veículo ainda não foi configurado. Configure-o para habilitar os alertas de manutenção.</span>
            </div>
          )}

          {/* Painel de Correção Auditada de KM / Horímetro */}
          {osEditandoKm && (
            <form onSubmit={handleSalvarCorrecaoKm} className={styles.correcaoBox}>
              <div className={styles.correcaoHeader}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Edit3 size={18} color="var(--cor-destaque)" />
                  <strong>Corrigir {labelMedicao} na O.S. {osEditandoKm.codigo}</strong>
                  <span className={styles.badgeNeutral}>
                    Data O.S.: {formatDateBR(osEditandoKm.dataFim || osEditandoKm.dataInicio || osEditandoKm.data || osEditandoKm.dataCadastro)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setOsEditandoKm(null)}
                  className={styles.btnCancelarMini}
                >
                  Cancelar
                </button>
              </div>

              <div className={styles.correcaoGrid}>
                <div className={styles.correcaoField}>
                  <label>{labelMedicao} Inicial ({unidade})</label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="Deixe vazio para limpar (-)"
                    value={kmInicialInput}
                    onChange={e => setKmInicialInput(e.target.value)}
                    className={styles.correcaoInput}
                  />
                  <small>
                    Valor atual na O.S.: {osEditandoKm.dadosVeiculo?.kmInicial ? `${Number(osEditandoKm.dadosVeiculo.kmInicial).toLocaleString('pt-BR')} ${unidade}` : '-'}
                  </small>
                </div>

                <div className={styles.correcaoField}>
                  <label>{labelMedicao} Final ({unidade})</label>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="Deixe vazio para limpar (-)"
                    value={kmFinalInput}
                    onChange={e => setKmFinalInput(e.target.value)}
                    className={styles.correcaoInput}
                  />
                  <small>
                    Valor atual na O.S.: {osEditandoKm.dadosVeiculo?.kmFinal ? `${Number(osEditandoKm.dadosVeiculo.kmFinal).toLocaleString('pt-BR')} ${unidade}` : '-'}
                  </small>
                </div>

                <div className={styles.correcaoField} style={{ gridColumn: 'span 2' }}>
                  <label>Motivo da Correção (Obrigatório para Auditoria) *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Correção de KM digitado incorretamente (222.222 KM) pelo operador"
                    value={motivoCorrecao}
                    onChange={e => setMotivoCorrecao(e.target.value)}
                    className={styles.correcaoInput}
                  />
                </div>
              </div>

              <div className={styles.correcaoFooter}>
                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={atualizarCadastro}
                    onChange={e => setAtualizarCadastro(e.target.checked)}
                  />
                  <span>Atualizar também o {labelMedicao} oficial na ficha deste equipamento ({placa})</span>
                </label>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <button
                    type="button"
                    className={styles.btnLimparCampos}
                    onClick={() => {
                      setKmInicialInput('');
                      setKmFinalInput('');
                    }}
                    title="Limpar ambos os campos de KM desta O.S."
                  >
                    <RotateCcw size={14} /> Limpar Valores
                  </button>
                  <button
                    type="submit"
                    disabled={salvandoCorrecao}
                    className={styles.btnSalvarCorrecao}
                  >
                    <Save size={15} />
                    {salvandoCorrecao ? 'Salvando...' : 'Salvar Correção Auditada'}
                  </button>
                </div>
              </div>

              {erroCorrecao && (
                <div className={styles.erroCorrecaoMsg}>
                  <AlertTriangle size={15} />
                  <span>{erroCorrecao}</span>
                </div>
              )}
            </form>
          )}

          <div className={styles.historicoSection}>
            <h3 className={styles.sectionTitle}>
              <FileText size={18} /> Histórico de Serviços (O.S.)
            </h3>
            
            <div className={styles.tableContainer}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Código O.S.</th>
                    <th>Executor</th>
                    <th>Manutenções</th>
                    <th>Situação</th>
                    <th>{labelMedicao} Inicial</th>
                    <th>{labelMedicao} Final</th>
                    <th>{isMaq ? 'Horas Trab.' : 'KM Rodado'}</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {historicoOS.length === 0 ? (
                    <tr>
                      <td colSpan="9" style={{ textAlign: 'center', padding: '24px', color: 'var(--cor-texto-secundario)' }}>
                        Nenhuma Ordem de Serviço encontrada para este equipamento.
                      </td>
                    </tr>
                  ) : (
                    historicoOS.map((os, idx) => {
                      const executorNome = os.executor || os.tecnicoResponsavel || os.maoDeObra?.find(m => m.nome)?.nome || os.servicosExecutados?.flatMap(s => s.maoDeObra || [])?.find(m => m.nome)?.nome || '-';
                      const isConcluida = os.situacao === 'CONCLUIDO' || os.situacao === 'CONCLUÍDO';
                      const ultimaCorrecaoOS = Array.isArray(os.historicoCorrecoesKm)
                        ? os.historicoCorrecoesKm.find(c => !c.placa || c.placa.trim().toUpperCase() === (placa || '').trim().toUpperCase())
                        : null;

                      return (
                        <tr key={idx} className={osEditandoKm?.codigo === os.codigo ? styles.rowEditing : undefined}>
                          <td>{formatDateBR(os.dataFim || os.dataInicio || os.data || os.dataCadastro) || '-'}</td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                              <strong>{os.codigo}</strong>
                              {ultimaCorrecaoOS && (
                                <span className={styles.badgeCorrigido} title={`Corrigido por ${ultimaCorrecaoOS.usuario}: ${ultimaCorrecaoOS.motivo}`}>
                                  KM Corrigido
                                </span>
                              )}
                            </div>
                          </td>
                          <td>{executorNome}</td>
                          <td style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                            {os.dadosVeiculo.trocouOleo || os.trocouOleo ? (
                              <span className={styles.badgeNeutral} style={{ backgroundColor: 'rgba(59, 130, 246, 0.1)', color: '#2563eb', padding: '4px 8px', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 'bold' }}>
                                <Droplet size={14} style={{ flexShrink: 0 }} /> Óleo
                              </span>
                            ) : null}
                            {os.dadosVeiculo.fezRevisao || os.fezRevisao ? (
                              <span className={styles.badgeNeutral} style={{ backgroundColor: 'rgba(245, 158, 11, 0.1)', color: '#d97706', padding: '4px 8px', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 'bold' }}>
                                <Wrench size={14} style={{ flexShrink: 0 }} /> Revisão
                              </span>
                            ) : null}
                            {(!os.dadosVeiculo.trocouOleo && !os.trocouOleo && !os.dadosVeiculo.fezRevisao && !os.fezRevisao) ? '-' : null}
                          </td>
                          <td>
                            <span className={`${styles.badge} ${isConcluida ? styles.badgeSuccess : styles.badgeNeutral}`}>
                              {os.situacao}
                            </span>
                          </td>
                          <td>
                            <div>
                              {os.dadosVeiculo.kmInicial ? `${Number(os.dadosVeiculo.kmInicial).toLocaleString('pt-BR')} ${unidade}` : '-'}
                              {ultimaCorrecaoOS && ultimaCorrecaoOS.kmInicialAnterior !== null && String(ultimaCorrecaoOS.kmInicialAnterior) !== String(os.dadosVeiculo.kmInicial || '') && (
                                <div className={styles.valorAnteriorRiscado}>
                                  Antes: {Number(ultimaCorrecaoOS.kmInicialAnterior).toLocaleString('pt-BR')} {unidade}
                                </div>
                              )}
                            </div>
                          </td>
                          <td>
                            <div>
                              {os.dadosVeiculo.kmFinal ? `${Number(os.dadosVeiculo.kmFinal).toLocaleString('pt-BR')} ${unidade}` : '-'}
                              {ultimaCorrecaoOS && ultimaCorrecaoOS.kmFinalAnterior !== null && String(ultimaCorrecaoOS.kmFinalAnterior) !== String(os.dadosVeiculo.kmFinal || '') && (
                                <div className={styles.valorAnteriorRiscado}>
                                  Antes: {Number(ultimaCorrecaoOS.kmFinalAnterior).toLocaleString('pt-BR')} {unidade}
                                </div>
                              )}
                            </div>
                          </td>
                          <td>{os.dadosVeiculo.km ? `${Number(os.dadosVeiculo.km).toLocaleString('pt-BR')} ${unidade}` : '-'}</td>
                          <td>
                            <button
                              type="button"
                              className={styles.btnEditarKmRow}
                              onClick={() => abrirEdicaoKmOS(os)}
                              title={`Editar ou limpar ${labelMedicao} desta O.S. com registro no histórico`}
                            >
                              <Edit3 size={14} /> Editar
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Seção de Auditoria: Histórico de Correções de KM / Horímetro */}
          {historicoCorrecoesKm.length > 0 && (
            <div className={styles.historicoSection}>
              <h3 className={styles.sectionTitle}>
                <History size={18} /> Histórico de Correções de {labelMedicao} (Auditoria)
              </h3>
              <div className={styles.tableContainer}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Data / Hora</th>
                      <th>Código O.S.</th>
                      <th>Responsável</th>
                      <th>Valor Anterior</th>
                      <th>Novo Valor</th>
                      <th>Motivo da Correção</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historicoCorrecoesKm.map((corr, idx) => (
                      <tr key={corr.id || idx}>
                        <td>{formatDateBR(corr.data)}</td>
                        <td><strong>{corr.codigoOS || '-'}</strong></td>
                        <td>{corr.usuario || '-'}</td>
                        <td style={{ color: 'var(--cor-erro, #ef4444)', textDecoration: 'line-through' }}>
                          Inicial: {corr.kmInicialAnterior ? `${Number(corr.kmInicialAnterior).toLocaleString('pt-BR')} ${unidade}` : '-'} | Final: {corr.kmFinalAnterior ? `${Number(corr.kmFinalAnterior).toLocaleString('pt-BR')} ${unidade}` : '-'}
                        </td>
                        <td style={{ color: 'var(--cor-sucesso, #10b981)', fontWeight: 700 }}>
                          Inicial: {corr.kmInicialNovo ? `${Number(corr.kmInicialNovo).toLocaleString('pt-BR')} ${unidade}` : '-'} | Final: {corr.kmFinalNovo ? `${Number(corr.kmFinalNovo).toLocaleString('pt-BR')} ${unidade}` : '-'}
                        </td>
                        <td>{corr.motivo}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Histórico de Abastecimentos */}
          <div className={styles.historicoSection} style={{ marginTop: '8px' }}>
            <h3 className={styles.sectionTitle}>
              <Fuel size={18} /> Histórico de Abastecimentos
            </h3>
            
            <div className={styles.tableContainer}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Motorista</th>
                    <th>Posto / Fornecedor</th>
                    <th>Combustível</th>
                    <th>Qtd. (L)</th>
                    <th>{labelMedicao}</th>
                  </tr>
                </thead>
                <tbody>
                  {historicoAbastecimentos.length === 0 ? (
                    <tr>
                      <td colSpan="6" style={{ textAlign: 'center', padding: '24px', color: 'var(--cor-texto-secundario)' }}>
                        Nenhum abastecimento encontrado para este equipamento.
                      </td>
                    </tr>
                  ) : (
                    historicoAbastecimentos.map((abast, idx) => (
                      <tr key={idx}>
                        <td>{formatDateBR(abast.data_abastecimento || abast.data_hora || abast.data, abast.hora_abastecimento)}</td>
                        <td>{abast.motorista || abast.requisitante || '-'}</td>
                        <td>{abast.fornecedor || '-'}</td>
                        <td>{abast.combustivel || abast.tipo_combustivel || '-'}</td>
                        <td>
                          <strong>
                            {Number(abast.qtde || abast.litros || 0).toLocaleString('pt-BR')} L
                          </strong>
                        </td>
                        <td>
                          {abast.km || abast.km_abastecimento 
                            ? <span style={{ color: 'var(--cor-destaque)', fontWeight: 'bold' }}>{Number(abast.km || abast.km_abastecimento).toLocaleString('pt-BR')} {unidade}</span> 
                            : '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default DetalhesVeiculoModal;
