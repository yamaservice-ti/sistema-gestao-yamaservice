import React, { useState, useEffect } from 'react';
import { Gauge, AlertTriangle, AlertCircle, CheckCircle } from 'lucide-react';
import { isSequenciaRepetidaOdometro, parseOdometroNumero, formatarNumeroBR, validarSaltoAbsurdoOdometro } from '../../../../../utils/formatadorOdometro';
import styles from './index.module.css';

const calcularStatusLocal = (kmUltimo, intervalo, kmInput) => {
  if (!kmUltimo || !intervalo) return null;
  const kU = parseOdometroNumero(kmUltimo) || 0;
  const i = parseFloat(intervalo) || 0;
  const kI = parseOdometroNumero(kmInput) || 0;

  const alvo = kU + i;
  if (kI <= 0) return { alvo, pct: 0, status: 'vazio', falta: i };

  const falta = alvo - kI;
  const percorrido = kI - kU;
  let pct = (percorrido / i) * 100;
  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;

  let status = 'em_dia';
  let cor = 'var(--cor-sucesso)';
  let icone = <CheckCircle size={14} />;

  if (falta <= 0) {
    status = 'atrasado';
    cor = 'var(--cor-erro)';
    icone = <AlertCircle size={14} />;
  } else if (falta <= i * 0.1) {
    status = 'atencao';
    cor = '#f59e0b';
    icone = <AlertTriangle size={14} />;
  }

  return { alvo, pct, status, falta, cor, icone };
};

const InputOdometroInteligente = ({ 
  veiculo, 
  value, 
  onChange, 
  onError, 
  readOnly = false,
  label = "Odômetro / Horímetro Atual",
  confirmadoSalto = false,
  onConfirmarSalto = null
}) => {
  const [erroRetrocesso, setErroRetrocesso] = useState(false);
  const [mensagemErro, setMensagemErro] = useState('');
  const [avisoRetroativo, setAvisoRetroativo] = useState(false);
  const [avisoSaltoElevado, setAvisoSaltoElevado] = useState(false);
  const [mensagemAvisoSalto, setMensagemAvisoSalto] = useState('');
  const [saltoAbsurdoDetectado, setSaltoAbsurdoDetectado] = useState(false);
  const [confirmadoLocal, setConfirmadoLocal] = useState(false);

  const placaOuCod = String(veiculo?.placa || veiculo?.codigo || '').toUpperCase().trim();
  const isHorimetro = Boolean(
    veiculo && (
      veiculo.tipoMedicao === 'Horas' ||
      veiculo.tipoMedicao === 'HORAS' ||
      veiculo.tipoEquipamento === 'MAQUINA' ||
      veiculo.horimetroAtual !== undefined ||
      placaOuCod.startsWith('TRA') ||
      placaOuCod.startsWith('GGE')
    )
  );
  const sufixo = isHorimetro ? 'h' : 'km';
  const limiteAviso = isHorimetro ? 500 : 5000;

  // Prioriza o kmAtual/horimetroAtual oficial configurado no veículo/gerador; usa kmTrocaOleo/kmRevisao apenas se estiver vazio
  const kmAtualBruto = veiculo ? (veiculo.kmAtual !== undefined && veiculo.kmAtual !== null && veiculo.kmAtual !== '' ? veiculo.kmAtual : veiculo.horimetroAtual) : 0;
  const kmOleoBruto = veiculo ? (veiculo.kmTrocaOleo !== undefined ? veiculo.kmTrocaOleo : veiculo.horimetroTrocaOleo) : 0;
  const kmRevBruto = veiculo ? (veiculo.kmRevisao !== undefined ? veiculo.kmRevisao : veiculo.horimetroUltimaRevisao) : 0;

  const kmAtualDB = veiculo ? (
    (parseOdometroNumero(kmAtualBruto) || 0) > 0
      ? parseOdometroNumero(kmAtualBruto)
      : Math.max(parseOdometroNumero(kmOleoBruto) || 0, parseOdometroNumero(kmRevBruto) || 0)
  ) : 0;

  // Validação segura com parseOdometroNumero
  useEffect(() => {
    if (!value || String(value).toUpperCase() === 'NAN') {
      setErroRetrocesso(false);
      setMensagemErro('');
      setAvisoRetroativo(false);
      setAvisoSaltoElevado(false);
      setSaltoAbsurdoDetectado(false);
      if (onError) onError(false);
      return;
    }

    const numValue = parseOdometroNumero(value);
    if (numValue === null || numValue <= 0) {
      setErroRetrocesso(false);
      setMensagemErro('');
      setAvisoRetroativo(false);
      setAvisoSaltoElevado(false);
      setSaltoAbsurdoDetectado(false);
      if (onError) onError(false);
      return;
    }

    // 1. Trava contra dígitos repetidos de chute (ex: 11111, 222222, 999999)
    if (isSequenciaRepetidaOdometro(numValue)) {
      setErroRetrocesso(true);
      setMensagemErro(`Bloqueado: Valor inválido com dígitos repetidos (${formatarNumeroBR(numValue)} ${sufixo}). Informe a leitura real do painel.`);
      setAvisoRetroativo(false);
      setAvisoSaltoElevado(false);
      setSaltoAbsurdoDetectado(false);
      if (onError) onError(true);
      return;
    }

    if (!veiculo || kmAtualDB <= 0) {
      setErroRetrocesso(false);
      setMensagemErro('');
      setAvisoRetroativo(false);
      setAvisoSaltoElevado(false);
      setSaltoAbsurdoDetectado(false);
      if (onError) onError(false);
      return;
    }

    // 2. Trava de Salto Absurdo (só aciona se kmAtualDB > 100)
    const checkSalto = validarSaltoAbsurdoOdometro(numValue, kmAtualDB, isHorimetro);
    if (checkSalto.bloqueado) {
      setSaltoAbsurdoDetectado(true);
      const estaConfirmado = confirmadoSalto || confirmadoLocal;
      if (!estaConfirmado) {
        setErroRetrocesso(true);
        setMensagemErro(checkSalto.mensagem);
        setAvisoSaltoElevado(false);
        setAvisoRetroativo(false);
        if (onError) onError(true);
        return;
      }
    } else {
      setSaltoAbsurdoDetectado(false);
    }

    // 3. Salto elevado moderado (apenas aviso amarelo)
    if (numValue > kmAtualDB) {
      const difSalto = numValue - kmAtualDB;
      if (kmAtualDB > 100 && difSalto > limiteAviso && !saltoAbsurdoDetectado) {
        setErroRetrocesso(false);
        setMensagemErro('');
        setAvisoRetroativo(false);
        setAvisoSaltoElevado(true);
        setMensagemAvisoSalto(`Atenção: Salto elevado (+${formatarNumeroBR(difSalto)} ${sufixo}) acima do atual (${formatarNumeroBR(kmAtualDB)} ${sufixo}). Verifique se a leitura no painel está correta.`);
        if (onError) onError(false);
        return;
      }
    }

    // 4. Lançamento Retroativo: Salva o histórico na O.S. sem bloquear e preserva o KM atual da frota
    if (numValue < kmAtualDB) {
      setErroRetrocesso(false);
      setMensagemErro('');
      setAvisoSaltoElevado(false);
      setAvisoRetroativo(true);
      if (onError) onError(false);
    } else {
      setErroRetrocesso(false);
      setMensagemErro('');
      setAvisoSaltoElevado(false);
      setAvisoRetroativo(false);
      if (onError) onError(false);
    }
  }, [value, kmAtualDB, veiculo, onError, sufixo, limiteAviso, isHorimetro, confirmadoSalto, confirmadoLocal, saltoAbsurdoDetectado]);

  // Permite digitação livre de números, pontos e vírgulas sem converter na digitação
  const handleChange = (e) => {
    if (readOnly) return;
    const v = e.target.value.replace(/[^0-9.,]/g, '');
    onChange(v);
  };

  const handleToggleConfirmacao = (e) => {
    const checked = e.target.checked;
    setConfirmadoLocal(checked);
    if (onConfirmarSalto) onConfirmarSalto(checked);
    if (checked) {
      setErroRetrocesso(false);
      setMensagemErro('');
      if (onError) onError(false);
    }
  };

  const statusOleo = veiculo && veiculo.intervaloTrocaOleo 
    ? calcularStatusLocal(veiculo.kmTrocaOleo || veiculo.kmAtual, veiculo.intervaloTrocaOleo, value || veiculo.kmAtual) 
    : null;

  const displayValue = (value === null || value === undefined || String(value).toUpperCase() === 'NAN') ? '' : value;

  return (
    <div className={styles.container}>
      <label>{label} {veiculo ? `(${sufixo})` : ''}</label>
      
      <div className={styles.inputWrapper}>
        <Gauge className={styles.inputIcon} size={18} />
        <input
          type="text"
          className={`${styles.input} ${erroRetrocesso ? styles.inputError : ''}`}
          placeholder={`Digite a leitura atual (Último: ${kmAtualDB > 0 ? formatarNumeroBR(kmAtualDB) : '--'} ${sufixo})`}
          value={displayValue}
          onChange={handleChange}
          readOnly={readOnly}
          autoComplete="off"
        />
      </div>

      {erroRetrocesso && (
        <div className={styles.errorText} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{mensagemErro || `Bloqueado: Diferença abusiva de ${sufixo}. Verifique o valor digitado.`}</span>
          </div>

          {saltoAbsurdoDetectado && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600, color: 'var(--cor-texto-principal)', marginTop: '4px' }}>
              <input 
                type="checkbox" 
                checked={confirmadoSalto || confirmadoLocal} 
                onChange={handleToggleConfirmacao}
                style={{ width: '16px', height: '16px', cursor: 'pointer' }}
              />
              <span>Confirmo conscientemente que esta leitura é legítima (ex: troca de painel) e não é erro de vírgula.</span>
            </label>
          )}
        </div>
      )}

      {avisoRetroativo && (
        <div className={styles.alertaLaranja}>
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>
            Lançamento Retroativo: Odômetro informado ({formatarNumeroBR(value)} {sufixo}) é anterior ao registro mais recente ({formatarNumeroBR(kmAtualDB)} {sufixo}). Ele será salvo no histórico desta O.S. e o painel atual da frota permanecerá preservado em {formatarNumeroBR(kmAtualDB)} {sufixo}.
          </span>
        </div>
      )}

      {avisoSaltoElevado && !erroRetrocesso && (
        <div className={styles.alertaLaranja}>
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>{mensagemAvisoSalto}</span>
        </div>
      )}

      {/* HEALTH BAR (Aparece se houver configuração de óleo) */}
      {statusOleo && !erroRetrocesso && displayValue && (
        <div className={styles.healthContainer}>
          <div className={styles.healthHeader}>
            <span>{statusOleo.icone} Troca de Óleo</span>
            <span style={{ color: statusOleo.cor }}>{statusOleo.pct.toFixed(0)}% Utilizado</span>
          </div>
          
          <div className={styles.healthBarWrapper}>
            <div 
              className={styles.healthBarFill} 
              style={{ width: `${statusOleo.pct}%`, backgroundColor: statusOleo.cor }}
            />
          </div>

          <div className={styles.healthDetails} style={{ color: statusOleo.cor }}>
            {statusOleo.status === 'atrasado' ? (
              <span>Vencido em {formatarNumeroBR(Math.abs(statusOleo.falta))} {sufixo}!</span>
            ) : statusOleo.status === 'vazio' ? (
              <span>Próxima: {formatarNumeroBR(statusOleo.alvo)} {sufixo}</span>
            ) : (
              <span>Faltam {formatarNumeroBR(statusOleo.falta)} {sufixo}</span>
            )}
            <span>Alvo: {formatarNumeroBR(statusOleo.alvo)} {sufixo}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default InputOdometroInteligente;
