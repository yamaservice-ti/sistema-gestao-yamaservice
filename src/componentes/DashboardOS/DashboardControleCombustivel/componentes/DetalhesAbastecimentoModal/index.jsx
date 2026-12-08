import React, { useState, useEffect, useMemo } from 'react';
import {
  X, User, Car, Fuel, Camera, Eye, Gauge,
  CheckCircle2, Clock, Truck, XCircle, MapPin,
  Unlock, Save, AlertTriangle, Search, UserCheck, History, ArrowRight, Ban
} from 'lucide-react';
import styles from './index.module.css';
import { parseOdometroNumero, normalizarIdentificadorFrota } from '../../../../../utils/formatadorOdometro';
import { normalizarCodigoGGE, isTratorTRA, isCentroCustoGerador } from '../../../../../utils/geradorHelper';

const GRANJAS_PADRAO = [
  'G. AREAL', 'G. PALMEIRA', 'G. ITA', 'G. MOSQUEIRO', 'G. GENIPAUBA',
  'G. CAMPINA', 'G. AGUA BRANCA', 'G. CASTANHEIRA', 'G. GUARIMÃ',
  'G. SÃO CAETANO', 'G. AVICEMA', 'G. KIMURA', 'G. KAWAMURA'
];

const isStatusAtivo = (status) => String(status || 'Ativo').trim().toUpperCase() === 'ATIVO';

const normalizarTexto = (str) => {
  if (!str) return '';
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
};

const DetalhesAbastecimentoModal = ({ requisicao, onClose, onUpdate }) => {
  const [reqExibida, setReqExibida] = useState(requisicao);
  const [fotoVisualizando, setFotoVisualizando] = useState(null);

  // Estados do Modo de Desbloqueio / Edição e Cancelamento
  const [modoEdicao, setModoEdicao] = useState(false);
  const [motivoEdicao, setMotivoEdicao] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [erroValidacao, setErroValidacao] = useState('');
  const [alertaSaltoMsg, setAlertaSaltoMsg] = useState('');
  const [confirmarSalto, setConfirmarSalto] = useState(false);

  const [modoCancelamento, setModoCancelamento] = useState(false);
  const [motivoCancelamento, setMotivoCancelamento] = useState('');
  const [erroCancelamento, setErroCancelamento] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);

  // Listas auxiliares para edição
  const [veiculos, setVeiculos] = useState([]);
  const [geradores, setGeradores] = useState([]);
  const [colaboradores, setColaboradores] = useState([]);
  const [tanquesExtras, setTanquesExtras] = useState([]);

  // Busca de motorista (Omie ou Manual) no modo edição
  const [buscaColaborador, setBuscaColaborador] = useState('');
  const [colaboradorSelecionado, setColaboradorSelecionado] = useState(null);
  const [dropdownMotoristaAberto, setDropdownMotoristaAberto] = useState(false);

  // Formulário de Edição
  const [editForm, setEditForm] = useState({
    numeroRequisicao: '',
    data_abastecimento: '',
    hora_abastecimento: '',
    motorista: '',
    categoriaDestino: 'VEICULO_FROTA',
    isFrotaPropria: true,
    veiculo: '',
    granja: '',
    fornecedor: 'P YAMAVES',
    combustivel: 'DIESEL',
    cupom: '',
    km: '',
    qtde: '',
    valorUnitario: '',
    valorTotal: '',
    observacao: ''
  });

  const currentUser = useMemo(() => {
    try {
      const saved = localStorage.getItem('almoxarifado_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  }, []);
  const isAdmin = currentUser?.role === 'admin' || currentUser?.role === 'administrador';
  const nomeUsuarioLogado = currentUser?.nome || currentUser?.username || 'Administrador';

  useEffect(() => {
    if (requisicao) {
      setReqExibida(requisicao);
    }
  }, [requisicao]);

  // Pré-carrega veículos e geradores assim que o modal abre para identificar frota ativa imediatamente
  useEffect(() => {
    fetch('/api/veiculos')
      .then(res => res.json())
      .then(data => { if (Array.isArray(data)) setVeiculos(data); })
      .catch(() => {});

    fetch('/api/geradores')
      .then(res => res.json())
      .then(data => { if (Array.isArray(data)) setGeradores(data); })
      .catch(() => {});
  }, []);

  // Carrega dados complementares quando o usuário ativa o modo de edição
  useEffect(() => {
    if (!modoEdicao) return;

    fetch('/api/fornecedores')
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) {
          const pf = data.filter(c => {
            const docLimpo = (c.cnpj_cpf || '').replace(/\D/g, '');
            if (docLimpo.length === 14) return false;
            return c.pessoa_fisica === 'S' || docLimpo.length === 11;
          }).map(c => ({
            ...c,
            razao_social: (c.razao_social || '').replace(/^[\d.\-/\s]+\s+/, '').trim(),
            cpfFormatado: c.cnpj_cpf || '',
            cpfDigitos: (c.cnpj_cpf || '').replace(/\D/g, '')
          })).sort((a, b) => (a.razao_social || '').localeCompare(b.razao_social || ''));
          setColaboradores(pf);
        }
      })
      .catch(() => {});

    fetch('/api/combustivel/entradas')
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) {
          const fixos = ['P YAMAVES', 'ORIENTE', 'ALMOXARIFADO'];
          const extras = Array.from(new Set(
            data.map(e => (e.estoque || '').trim().toUpperCase()).filter(est => est && !fixos.includes(est))
          ));
          setTanquesExtras(extras);
        }
      })
      .catch(() => {});
  }, [modoEdicao]);

  const { veiculosRodoviariosAtivos, maquinasTratoresAtivos, geradoresAtivos } = useMemo(() => {
    const rodoviarios = [];
    const maquinas = [];
    (veiculos || []).forEach(v => {
      if (!v || !isStatusAtivo(v.status)) return;
      const isMaq =
        v.tipoEquipamento === 'MAQUINA' ||
        String(v.tipoMedicao || '').toUpperCase().includes('HORA') ||
        isTratorTRA(v.placa);
      if (isMaq) maquinas.push(v);
      else rodoviarios.push(v);
    });
    const gAtivos = (geradores || []).filter(g => g && isStatusAtivo(g.status));
    return {
      veiculosRodoviariosAtivos: rodoviarios,
      maquinasTratoresAtivos: maquinas,
      geradoresAtivos: gAtivos
    };
  }, [veiculos, geradores]);

  // Identifica se o identificador pertence à frota ativa (nunca joga veículos da frota ou legados para OUTROS por engano)
  const resolverCategoriaDestinoFrota = (identificador, reqRef) => {
    const alvoNorm = normalizarIdentificadorFrota(identificador);
    if (alvoNorm) {
      if (veiculosRodoviariosAtivos.some(v => normalizarIdentificadorFrota(v.placa) === alvoNorm)) {
        return 'VEICULO_FROTA';
      }
      if (maquinasTratoresAtivos.some(v => normalizarIdentificadorFrota(v.placa) === alvoNorm) || isTratorTRA(alvoNorm)) {
        return 'MAQUINA_FROTA';
      }
      if (
        geradoresAtivos.some(g => normalizarIdentificadorFrota(g.codigo || g.granja || g.nome) === alvoNorm) ||
        isCentroCustoGerador(identificador, geradoresAtivos)
      ) {
        return 'GERADOR';
      }
    }

    const upper = String(identificador || '').toUpperCase();
    const pareceGerador = upper.includes('GERADOR') ||
      upper.includes('GRANJA') ||
      upper.startsWith('G. ') ||
      Boolean(normalizarCodigoGGE(identificador)) ||
      reqRef?.tipo === 'granja' ||
      reqRef?.tipo === 'gerador' ||
      reqRef?.categoriaDestino === 'GERADOR';

    if (pareceGerador) return 'GERADOR';
    if (isTratorTRA(identificador) || reqRef?.categoriaDestino === 'MAQUINA_FROTA') return 'MAQUINA_FROTA';
    if (reqRef?.categoriaDestino === 'VEICULO_FROTA') return 'VEICULO_FROTA';
    if (reqRef?.categoriaDestino === 'OUTROS') return 'OUTROS';
    return 'VEICULO_FROTA';
  };

  // Sincroniza categoriaDestino ao carregar listas de frota no modo edição
  useEffect(() => {
    if (!modoEdicao || !reqExibida) return;
    const alvoAtual = editForm.veiculo || reqExibida.veiculo || reqExibida.placa;
    const catDetectada = resolverCategoriaDestinoFrota(alvoAtual, reqExibida);
    if (catDetectada !== 'OUTROS' && editForm.categoriaDestino === 'OUTROS') {
      setEditForm(prev => ({
        ...prev,
        categoriaDestino: catDetectada,
        isFrotaPropria: true
      }));
    }
  }, [modoEdicao, reqExibida, veiculosRodoviariosAtivos, maquinasTratoresAtivos, geradoresAtivos]);

  // Sincroniza colaborador da Omie se o nome do motorista bater com a base
  useEffect(() => {
    if (!modoEdicao || !editForm.motorista || colaboradores.length === 0) return;
    const match = colaboradores.find(c => normalizarTexto(c.razao_social) === normalizarTexto(editForm.motorista));
    if (match) {
      setColaboradorSelecionado(match);
    }
  }, [modoEdicao, editForm.motorista, colaboradores]);

  const colaboradoresSugeridos = useMemo(() => {
    const termo = buscaColaborador.trim();
    if (!termo || colaboradores.length === 0) return [];
    const termoDigitos = termo.replace(/\D/g, '');
    const termoTexto = normalizarTexto(termo);
    return colaboradores.filter(c => {
      if (termoDigitos && termoDigitos.length >= 2 && c.cpfDigitos && c.cpfDigitos.includes(termoDigitos)) return true;
      if (termoTexto && termoTexto.length >= 2 && normalizarTexto(c.razao_social).includes(termoTexto)) return true;
      return false;
    }).slice(0, 7);
  }, [buscaColaborador, colaboradores]);

  if (!reqExibida) return null;

  const numReq = reqExibida.numeroRequisicao || '';
  const isTransfer = numReq.startsWith('TRANSF-');
  const isDescarte = numReq.startsWith('DESC-') || reqExibida.veiculo === 'DESCARTE';
  const nomeVeiculo = reqExibida.uConsu || reqExibida.veiculo || reqExibida.placa || '';
  const isGerador = nomeVeiculo.toUpperCase().includes('GERADOR') ||
    nomeVeiculo.toUpperCase().includes('GRANJA') ||
    nomeVeiculo.toUpperCase().startsWith('G. ') ||
    Boolean(normalizarCodigoGGE(nomeVeiculo)) ||
    reqExibida.tipo === 'granja' ||
    reqExibida.tipo === 'gerador' ||
    reqExibida.categoriaDestino === 'GERADOR';

  const sLower = (reqExibida.status || '').toUpperCase();
  const isConcluido = sLower === 'CONCLUÍDO' || sLower === 'CONCLUIDO' || sLower === 'ABASTECIDA' || sLower === 'FINALIZADO';
  const isCancelado = sLower === 'CANCELADO' || sLower === 'CANCELADA';

  // 1. Tratamento seguro da Data/Hora de Abertura
  let dmaAbertura = '';
  let horaAbertura = reqExibida.hora ? reqExibida.hora.substring(0, 5) : '';
  let ymdAbertura = '';
  if (reqExibida.data) {
    const [dPart, tPart] = reqExibida.data.includes('T') ? reqExibida.data.split('T') : reqExibida.data.split(' ');
    if (dPart && dPart.includes('-')) {
      const [a, m, d] = dPart.split('-');
      ymdAbertura = `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
      dmaAbertura = `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${a}`;
    } else {
      dmaAbertura = dPart;
    }
    if (!horaAbertura && tPart) horaAbertura = tPart.substring(0, 5);
  }
  const dataAberturaCompleta = dmaAbertura ? `${dmaAbertura}${horaAbertura ? ` às ${horaAbertura}` : ''}` : '-';

  // 2. Tratamento seguro da Data/Hora do Abastecimento
  let dmaAbast = '';
  let horaAbast = reqExibida.hora_abastecimento ? reqExibida.hora_abastecimento.substring(0, 5) : '';
  let ymdAbast = '';
  const rawAbast = reqExibida.data_abastecimento || (isConcluido ? (reqExibida.data_hora || reqExibida.data_hora_abastecimento) : '');
  if (rawAbast) {
    const [dPart, tPart] = rawAbast.includes('T') ? rawAbast.split('T') : rawAbast.split(' ');
    if (dPart && dPart.includes('-')) {
      const [a, m, d] = dPart.split('-');
      ymdAbast = `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
      dmaAbast = `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${a}`;
    } else {
      dmaAbast = dPart;
    }
    if (!horaAbast && tPart) horaAbast = tPart.substring(0, 5);
  }
  const dataAbastCompleta = dmaAbast ? `${dmaAbast}${horaAbast ? ` às ${horaAbast}` : ''}` : dataAberturaCompleta;

  const diasDiferentes = ymdAbertura && ymdAbast && ymdAbertura !== ymdAbast;
  const fotoComprovante = reqExibida.fotoNota || reqExibida.fotoVisor || reqExibida.foto || reqExibida.fotoComprovante || null;

  const historicoLista = Array.isArray(reqExibida.historicoAlteracoes)
    ? [...reqExibida.historicoAlteracoes].reverse()
    : [];

  const formatarDataHoraAuditoria = (isoStr) => {
    if (!isoStr) return '-';
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return isoStr;
      return `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
    } catch {
      return isoStr;
    }
  };

  const iniciarDesbloqueioEdicao = () => {
    const vUnit = reqExibida.valorUnitario !== undefined && reqExibida.valorUnitario !== ''
      ? reqExibida.valorUnitario
      : (reqExibida.valor_litro !== undefined && reqExibida.valor_litro !== '' ? reqExibida.valor_litro : '');
    const litrosAtuais = reqExibida.qtde !== undefined && reqExibida.qtde !== ''
      ? reqExibida.qtde
      : (reqExibida.litros !== undefined && reqExibida.litros !== '' ? reqExibida.litros : '');
    const vTotal = reqExibida.valorTotal !== undefined && reqExibida.valorTotal !== ''
      ? reqExibida.valorTotal
      : (reqExibida.valor_total !== undefined && reqExibida.valor_total !== '' ? reqExibida.valor_total : '');
    const kmVal = reqExibida.km !== undefined && reqExibida.km !== null
      ? reqExibida.km
      : (reqExibida.km_abastecimento !== undefined && reqExibida.km_abastecimento !== null ? reqExibida.km_abastecimento : '');

    const catInicial = resolverCategoriaDestinoFrota(nomeVeiculo, reqExibida);
    const kmNumInicial = parseOdometroNumero(kmVal);

    setEditForm({
      numeroRequisicao: String(reqExibida.numeroRequisicao || '').trim(),
      data_abastecimento: ymdAbast || ymdAbertura || '',
      hora_abastecimento: horaAbast || horaAbertura || '',
      motorista: (reqExibida.motorista || reqExibida.requisitante || '').trim(),
      categoriaDestino: catInicial,
      isFrotaPropria: catInicial !== 'OUTROS',
      veiculo: nomeVeiculo,
      granja: reqExibida.granja || '',
      fornecedor: reqExibida.fornecedor || reqExibida.tanque_origem || 'P YAMAVES',
      combustivel: reqExibida.combustivel || reqExibida.tipo_combustivel || 'DIESEL',
      cupom: reqExibida.cupom || '',
      km: kmNumInicial !== null && kmNumInicial > 0 ? String(kmNumInicial) : '',
      qtde: litrosAtuais !== '' && litrosAtuais !== null ? String(litrosAtuais) : '',
      valorUnitario: vUnit !== '' && vUnit !== null ? String(vUnit) : '',
      valorTotal: vTotal !== '' && vTotal !== null ? String(vTotal) : '',
      observacao: reqExibida.observacao || ''
    });

    setMotivoEdicao('');
    setErroValidacao('');
    setAlertaSaltoMsg('');
    setConfirmarSalto(false);
    setBuscaColaborador('');
    setDropdownMotoristaAberto(false);
    setModoCancelamento(false);
    setModoEdicao(true);
  };

  const iniciarCancelamentoConcluido = () => {
    setModoEdicao(false);
    setMotivoCancelamento('');
    setErroCancelamento('');
    setModoCancelamento(true);
  };

  const handleConfirmarCancelamentoConcluido = async () => {
    if (isCancelling) return;
    const motivoLimpo = motivoCancelamento.trim();
    if (!motivoLimpo) {
      setErroCancelamento('Informe a justificativa obrigatória para cancelar este abastecimento.');
      return;
    }

    setErroCancelamento('');
    setIsCancelling(true);
    try {
      const idAlvo = reqExibida.id || reqExibida.numeroRequisicao;
      const response = await fetch(`/api/combustivel/cancelar/${encodeURIComponent(idAlvo)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          motivoCancelamento: motivoLimpo,
          usuarioCancelamento: nomeUsuarioLogado,
          usuarioCancelamentoId: currentUser?.id || null
        })
      });

      const result = await response.json();
      if (!response.ok) {
        setErroCancelamento(result.message || 'Não foi possível cancelar este abastecimento.');
        return;
      }

      if (result.requisicao) {
        setReqExibida(result.requisicao);
        if (onUpdate) onUpdate(result.requisicao);
      }
      setModoCancelamento(false);
      setMotivoCancelamento('');
    } catch (err) {
      console.error('Erro ao cancelar abastecimento concluído:', err);
      setErroCancelamento('Erro de comunicação com o servidor ao cancelar abastecimento.');
    } finally {
      setIsCancelling(false);
    }
  };

  const handleEditFieldChange = (campo, valor) => {
    setErroValidacao('');
    if (campo === 'km' || campo === 'veiculo') {
      setAlertaSaltoMsg('');
      setConfirmarSalto(false);
    }

    setEditForm(prev => {
      const next = { ...prev, [campo]: valor };
      if (campo === 'qtde' || campo === 'valorUnitario') {
        const q = parseFloat(String(campo === 'qtde' ? valor : prev.qtde).replace(',', '.')) || 0;
        const u = parseFloat(String(campo === 'valorUnitario' ? valor : prev.valorUnitario).replace(',', '.')) || 0;
        if (q > 0 && u > 0) {
          next.valorTotal = (q * u).toFixed(2);
        }
      }
      return next;
    });
  };

  const sanitizarNomeManual = (str) => String(str || '').trim().replace(/\s+/g, ' ').toUpperCase();

  const handleSelecionarMotoristaOmie = (colab) => {
    setEditForm(prev => ({ ...prev, motorista: colab.razao_social }));
    setColaboradorSelecionado(colab);
    setBuscaColaborador('');
    setDropdownMotoristaAberto(false);
    setErroValidacao('');
  };

  const handleSelecionarMotoristaManual = (nomeBruto) => {
    const limpo = sanitizarNomeManual(nomeBruto !== undefined ? nomeBruto : buscaColaborador);
    if (!limpo) return;
    const matchExato = colaboradores.find(c => normalizarTexto(c.razao_social) === normalizarTexto(limpo));
    if (matchExato) {
      handleSelecionarMotoristaOmie(matchExato);
      return;
    }
    setEditForm(prev => ({ ...prev, motorista: limpo }));
    setColaboradorSelecionado(null);
    setBuscaColaborador('');
    setDropdownMotoristaAberto(false);
    setErroValidacao('');
  };

  const handleSalvarEdicaoConcluida = async (forcarConfirmacaoSalto = false) => {
    setErroValidacao('');

    let motoristaFinal = editForm.motorista.trim();
    let colabFinal = colaboradorSelecionado;

    if (!motoristaFinal && buscaColaborador.trim()) {
      const limpo = sanitizarNomeManual(buscaColaborador);
      const matchOmie = colaboradores.find(c => normalizarTexto(c.razao_social) === normalizarTexto(limpo));
      if (matchOmie) {
        motoristaFinal = matchOmie.razao_social;
        colabFinal = matchOmie;
        setColaboradorSelecionado(matchOmie);
      } else {
        motoristaFinal = limpo;
        colabFinal = null;
        setColaboradorSelecionado(null);
      }
      setEditForm(prev => ({ ...prev, motorista: motoristaFinal }));
      setBuscaColaborador('');
      setDropdownMotoristaAberto(false);
    }

    if (!motivoEdicao.trim()) {
      setErroValidacao('Informe o motivo da alteração / desbloqueio para registro na auditoria.');
      return;
    }
    if (!String(editForm.numeroRequisicao || '').trim()) {
      setErroValidacao('O número da requisição não pode ficar vazio.');
      return;
    }
    if (!motoristaFinal) {
      setErroValidacao('Selecione ou informe o nome do motorista.');
      return;
    }
    if (!editForm.veiculo.trim()) {
      setErroValidacao('Selecione ou informe o veículo / equipamento.');
      return;
    }
    const qtdeNum = parseFloat(String(editForm.qtde).replace(',', '.')) || 0;
    if (!(qtdeNum > 0)) {
      setErroValidacao('A quantidade de litros deve ser maior que zero.');
      return;
    }

    const kmParsed = parseOdometroNumero(editForm.km) || 0;
    const dataAbastLimpa = String(editForm.data_abastecimento || '').trim();
    const horaAbastLimpa = String(editForm.hora_abastecimento || '').trim().substring(0, 5);
    const dataHoraIsoEdit = dataAbastLimpa ? `${dataAbastLimpa}T${horaAbastLimpa || '12:00'}:00` : undefined;

    setIsSaving(true);
    try {
      const idAlvo = reqExibida.id || reqExibida.numeroRequisicao;
      const response = await fetch(`/api/combustivel/editar-concluido/${encodeURIComponent(idAlvo)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          motivoEdicao: motivoEdicao.trim(),
          usuarioEditor: nomeUsuarioLogado,
          usuarioEditorId: currentUser?.id || null,
          numeroRequisicao: String(editForm.numeroRequisicao || '').trim(),
          ...(dataAbastLimpa ? { data_abastecimento: dataAbastLimpa } : {}),
          ...(horaAbastLimpa ? { hora_abastecimento: horaAbastLimpa } : {}),
          ...(dataHoraIsoEdit ? { data_hora: dataHoraIsoEdit } : {}),
          motorista: motoristaFinal,
          requisitante: motoristaFinal,
          motorista_codigo_omie: colabFinal ? (colabFinal.codigo || colabFinal.codigo_cliente_omie || null) : null,
          motorista_cpf: colabFinal ? (colabFinal.cpfFormatado || colabFinal.cnpj_cpf || null) : null,
          categoriaDestino: editForm.categoriaDestino,
          isFrotaPropria: editForm.categoriaDestino !== 'OUTROS',
          veiculo: editForm.veiculo.trim().toUpperCase(),
          granja: editForm.granja.trim() || null,
          fornecedor: editForm.fornecedor,
          combustivel: editForm.combustivel,
          cupom: editForm.cupom.trim().toUpperCase(),
          km: kmParsed,
          qtde: qtdeNum,
          valorUnitario: editForm.valorUnitario,
          valorTotal: editForm.valorTotal,
          observacao: editForm.observacao.trim(),
          confirmarSalto: Boolean(forcarConfirmacaoSalto || confirmarSalto)
        })
      });

      const result = await response.json();

      if (!response.ok) {
        if (result.alertaSalto) {
          setAlertaSaltoMsg(result.message || 'Salto elevado de odômetro/horímetro detectado.');
          return;
        }
        if (result.semAlteracoes) {
          setErroValidacao(result.message || 'Nenhuma alteração foi detectada nos campos da requisição.');
          return;
        }
        setErroValidacao(result.message || 'Não foi possível salvar as alterações.');
        return;
      }

      if (result.requisicao) {
        setReqExibida(result.requisicao);
        if (onUpdate) onUpdate(result.requisicao);
      }
      setModoEdicao(false);
      setMotivoEdicao('');
      setAlertaSaltoMsg('');
      setConfirmarSalto(false);
    } catch (err) {
      console.error('Erro ao salvar edição de abastecimento concluído:', err);
      setErroValidacao('Erro de comunicação com o servidor ao salvar alterações.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className={styles.overlay}>
      <div className={styles.modalCard}>
        <button type="button" onClick={onClose} className={styles.closeButton} title="Fechar modal">
          <X size={22} />
        </button>

        {/* Cabeçalho Superior com Título, Badges e Botão de Desbloqueio */}
        <div className={styles.cardHeader}>
          <div className={styles.titleArea}>
            <div className={styles.logoIcon}>
              <Fuel size={24} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <h2 className={styles.cardTitle}>
                  {isTransfer ? 'Transferência' : isDescarte ? 'Descarte' : `Requisição #${numReq}`}
                </h2>

                {isConcluido && (
                  <span style={{
                    backgroundColor: 'rgba(16, 185, 129, 0.15)',
                    color: '#10b981',
                    border: '1px solid rgba(16, 185, 129, 0.3)',
                    padding: '3px 10px',
                    borderRadius: '6px',
                    fontSize: '0.78rem',
                    fontWeight: 'bold',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px'
                  }}>
                    <CheckCircle2 size={13} /> CONCLUÍDO
                  </span>
                )}
                {isCancelado && (
                  <span style={{
                    backgroundColor: 'rgba(239, 68, 68, 0.15)',
                    color: '#ef4444',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    padding: '3px 10px',
                    borderRadius: '6px',
                    fontSize: '0.78rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}>
                    <XCircle size={13} /> CANCELADO
                  </span>
                )}
                {!isConcluido && !isCancelado && (
                  <span style={{
                    backgroundColor: 'rgba(59, 130, 246, 0.15)',
                    color: '#3b82f6',
                    border: '1px solid rgba(59, 130, 246, 0.3)',
                    padding: '3px 10px',
                    borderRadius: '6px',
                    fontSize: '0.78rem',
                    fontWeight: 'bold'
                  }}>
                    EM ANDAMENTO
                  </span>
                )}

                {historicoLista.length > 0 && (
                  <span style={{
                    backgroundColor: 'rgba(245, 158, 11, 0.15)',
                    color: '#f59e0b',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    padding: '3px 10px',
                    borderRadius: '6px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}>
                    <History size={12} /> Editado ({historicoLista.length})
                  </span>
                )}
              </div>
              <span className={styles.cardSubtitle}>
                Registro e Auditoria de Saída de Combustível
              </span>
            </div>
          </div>

          {isConcluido && !isCancelado && !isTransfer && !isDescarte && !modoEdicao && !modoCancelamento && (
            <div style={{ marginRight: '32px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={styles.btnDesbloquear}
                onClick={iniciarDesbloqueioEdicao}
                title="Desbloquear requisição concluída para corrigir dados com registro de auditoria"
              >
                <Unlock size={14} />
                Desbloquear / Editar Abastecimento
              </button>
              <button
                type="button"
                className={styles.btnCancelarConcluido}
                onClick={iniciarCancelamentoConcluido}
                title="Cancelar abastecimento concluído, estornar litros ao estoque (FIFO) e recalcular KM/Horímetro"
              >
                <Ban size={14} />
                Cancelar Abastecimento
              </button>
            </div>
          )}
        </div>

        {/* MODO DE CANCELAMENTO DE ABASTECIMENTO CONCLUÍDO */}
        {modoCancelamento ? (
          <div className={styles.cancelConfirmBox}>
            <div className={styles.cancelConfirmHeader}>
              <Ban size={18} />
              <span>Cancelar Abastecimento Concluído (#{numReq})</span>
            </div>

            <div className={styles.cancelImpactList}>
              <strong>Atenção aos efeitos automáticos desta ação:</strong>
              <ul>
                <li>O status será alterado para <strong>CANCELADA</strong>, mantendo o registro e todo o histórico visíveis para auditoria.</li>
                <li>Os litros abastecidos (<strong>{Number(reqExibida.qtde || reqExibida.litros || 0).toFixed(2)} L</strong>) serão <strong>estornados automaticamente para o tanque (FIFO)</strong>.</li>
                <li>O <strong>KM / Horímetro</strong> atual do equipamento será <strong>recalculado</strong> no painel da frota / revisões preventivas (se aplicável).</li>
              </ul>
            </div>

            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel} style={{ color: 'var(--cor-erro)', fontWeight: 700 }}>
                Justificativa do Cancelamento *
              </label>
              <textarea
                rows={3}
                className={styles.editTextarea}
                value={motivoCancelamento}
                onChange={(e) => {
                  setMotivoCancelamento(e.target.value);
                  setErroCancelamento('');
                }}
                placeholder="Descreva o motivo obrigatório do cancelamento (ex: Lançamento duplicado / Erro na bomba / Cancelado pela gerência)..."
                autoFocus
                disabled={isCancelling}
              />
            </div>

            {erroCancelamento && (
              <div className={styles.erroBanner}>
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <span>{erroCancelamento}</span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px' }}>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => {
                  setModoCancelamento(false);
                  setErroCancelamento('');
                }}
                disabled={isCancelling}
              >
                Voltar
              </button>
              <button
                type="button"
                className={styles.btnDangerSolid}
                onClick={handleConfirmarCancelamentoConcluido}
                disabled={isCancelling}
              >
                <Ban size={15} />
                {isCancelling ? 'Cancelando e Estornando...' : 'Confirmar Cancelamento e Estorno'}
              </button>
            </div>
          </div>
        ) : modoEdicao ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginBottom: '16px' }}>
            <div className={styles.editBanner}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <span style={{ fontWeight: 700, fontSize: '0.88rem', color: '#f59e0b', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Unlock size={16} /> Modo de Desbloqueio e Correção Auditada
                </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--cor-texto-secundario)' }}>
                  Responsável: <strong style={{ color: 'var(--cor-texto-principal)' }}>{nomeUsuarioLogado}</strong>
                </span>
              </div>
              <span style={{ fontSize: '0.78rem', color: 'var(--cor-texto-secundario)', lineHeight: 1.35 }}>
                Qualquer alteração de litros, tanque ou KM/Horímetro recalculará automaticamente o saldo dos lotes de estoque e o painel de revisão da frota, ficando gravada permanentemente no histórico de auditoria.
              </span>

              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} style={{ color: '#f59e0b', fontWeight: 700 }}>
                  Motivo da Alteração / Desbloqueio *
                </label>
                <input
                  type="text"
                  className={styles.editInput}
                  value={motivoEdicao}
                  onChange={(e) => {
                    setMotivoEdicao(e.target.value);
                    setErroValidacao('');
                  }}
                  placeholder="Ex: Correção de KM digitado incorretamente pelo motorista / Ajuste de motorista..."
                  autoFocus
                />
              </div>
            </div>

            {erroValidacao && (
              <div style={{
                padding: '10px 14px',
                borderRadius: '8px',
                backgroundColor: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                color: '#ef4444',
                fontSize: '0.82rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <span>{erroValidacao}</span>
              </div>
            )}

            {alertaSaltoMsg && (
              <div style={{
                padding: '12px 14px',
                borderRadius: '8px',
                backgroundColor: 'rgba(245, 158, 11, 0.14)',
                border: '1px solid rgba(245, 158, 11, 0.45)',
                color: 'var(--cor-texto-principal)',
                fontSize: '0.82rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#f59e0b', fontWeight: 700 }}>
                  <AlertTriangle size={16} />
                  <span>Confirmação de Salto de Odômetro / Horímetro</span>
                </div>
                <span>{alertaSaltoMsg}</span>
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    onClick={() => setAlertaSaltoMsg('')}
                  >
                    Revisar Valor
                  </button>
                  <button
                    type="button"
                    className={styles.btnFechar}
                    onClick={() => {
                      setConfirmarSalto(true);
                      handleSalvarEdicaoConcluida(true);
                    }}
                    disabled={isSaving}
                  >
                    Confirmar Leitura Real e Salvar
                  </button>
                </div>
              </div>
            )}

            <div className={styles.sectionBox}>
              <div className={styles.sectionHeader}>
                <Truck size={16} color="var(--cor-destaque)" />
                <span>Motorista, Destino e Origem</span>
              </div>

              <div className={styles.fieldsGrid}>
                {/* Campo Motorista (Omie ou Manual) */}
                <div className={styles.fieldGroup} style={{ gridColumn: 'span 2' }}>
                  <span className={styles.fieldLabel}>Motorista / Requisitante (Omie ou Manual) *</span>
                  {editForm.motorista ? (
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(16, 185, 129, 0.08)',
                      border: '1px solid rgba(16, 185, 129, 0.25)',
                      gap: '10px'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {colaboradorSelecionado ? (
                          <UserCheck size={18} color="#10b981" />
                        ) : (
                          <User size={18} color="var(--cor-destaque)" />
                        )}
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--cor-texto-principal)' }}>
                            {editForm.motorista}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--cor-texto-secundario)' }}>
                            {colaboradorSelecionado
                              ? `Cadastro Omie${colaboradorSelecionado.cpfFormatado ? ` • CPF: ${colaboradorSelecionado.cpfFormatado}` : ''}`
                              : 'Informado manualmente (Sem vínculo Omie)'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={styles.btnSecondary}
                        style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                        onClick={() => {
                          setEditForm(prev => ({ ...prev, motorista: '' }));
                          setColaboradorSelecionado(null);
                          setBuscaColaborador('');
                          setDropdownMotoristaAberto(true);
                        }}
                      >
                        Trocar Motorista
                      </button>
                    </div>
                  ) : (
                    <div style={{ position: 'relative' }}>
                      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                        <Search size={15} style={{ position: 'absolute', left: '10px', color: 'var(--cor-texto-secundario)' }} />
                        <input
                          type="text"
                          className={styles.editInput}
                          style={{ paddingLeft: '32px' }}
                          value={buscaColaborador}
                          onChange={(e) => {
                            setBuscaColaborador(e.target.value);
                            setDropdownMotoristaAberto(true);
                          }}
                          onFocus={() => setDropdownMotoristaAberto(true)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && buscaColaborador.trim().length >= 2) {
                              e.preventDefault();
                              handleSelecionarMotoristaManual(buscaColaborador);
                            }
                          }}
                          placeholder="Busque pelo Nome/CPF na Omie ou digite Nome e Sobrenome..."
                        />
                      </div>

                      {dropdownMotoristaAberto && buscaColaborador.trim().length >= 2 && (
                        <ul className={styles.omieDropdown}>
                          {colaboradoresSugeridos.map(c => (
                            <li
                              key={c.codigo || c.cnpj_cpf}
                              onClick={() => handleSelecionarMotoristaOmie(c)}
                            >
                              <span style={{ fontWeight: 600, color: 'var(--cor-texto-principal)' }}>{c.razao_social}</span>
                              <span style={{ fontSize: '0.72rem', color: 'var(--cor-texto-secundario)' }}>
                                CPF: {c.cpfFormatado || c.cnpj_cpf}
                              </span>
                            </li>
                          ))}
                          <li
                            onClick={() => handleSelecionarMotoristaManual(buscaColaborador)}
                            style={{
                              backgroundColor: 'rgba(255, 107, 0, 0.08)',
                              border: '1px dashed var(--cor-destaque)'
                            }}
                          >
                            <span style={{ fontWeight: 600, color: 'var(--cor-destaque)' }}>
                              Usar motorista não cadastrado na Omie: &quot;{sanitizarNomeManual(buscaColaborador)}&quot;
                            </span>
                            <span style={{ fontSize: '0.72rem', color: 'var(--cor-destaque)', fontWeight: 700 }}>
                              Manual (Enter)
                            </span>
                          </li>
                        </ul>
                      )}
                    </div>
                  )}
                </div>

                {/* Categoria e Veículo / Equipamento */}
                <div className={styles.fieldGroup} style={{ gridColumn: 'span 2' }}>
                  <span className={styles.fieldLabel}>Categoria e Veículo / Equipamento *</span>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginBottom: '6px' }}>
                    {[
                      { id: 'VEICULO_FROTA', label: 'Veículo da Frota' },
                      { id: 'MAQUINA_FROTA', label: 'Máquina / Trator' },
                      { id: 'GERADOR', label: 'Gerador (GGE)' },
                      { id: 'OUTROS', label: 'Carro de Fora / Outros' }
                    ].map(cat => {
                      const ativo = editForm.categoriaDestino === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => {
                            setEditForm(prev => ({
                              ...prev,
                              categoriaDestino: cat.id,
                              isFrotaPropria: cat.id !== 'OUTROS'
                            }));
                          }}
                          style={{
                            padding: '6px 8px',
                            fontSize: '0.73rem',
                            fontWeight: 700,
                            borderRadius: '6px',
                            cursor: 'pointer',
                            border: ativo ? '1.5px solid var(--cor-destaque)' : '1px solid var(--cor-borda-cartao)',
                            backgroundColor: ativo ? 'rgba(255, 107, 0, 0.14)' : 'var(--cor-fundo-principal)',
                            color: ativo ? 'var(--cor-destaque)' : 'var(--cor-texto-secundario)'
                          }}
                        >
                          {cat.label}
                        </button>
                      );
                    })}
                  </div>

                  {editForm.categoriaDestino === 'VEICULO_FROTA' && (
                    <select
                      className={styles.editSelect}
                      value={editForm.veiculo}
                      onChange={(e) => handleEditFieldChange('veiculo', e.target.value)}
                    >
                      <option value="">Selecione o Veículo Ativo da Frota...</option>
                      {editForm.veiculo && !veiculosRodoviariosAtivos.some(v => v.placa === editForm.veiculo) && (
                        <option value={editForm.veiculo}>{editForm.veiculo} (Registro Atual / Histórico)</option>
                      )}
                      {veiculosRodoviariosAtivos.map(v => (
                        <option key={v.placa} value={v.placa}>
                          {v.placa}{v.modelo ? ` - ${v.modelo}` : ''}{v.marca ? ` (${v.marca})` : ''}
                        </option>
                      ))}
                    </select>
                  )}

                  {editForm.categoriaDestino === 'MAQUINA_FROTA' && (
                    <select
                      className={styles.editSelect}
                      value={editForm.veiculo}
                      onChange={(e) => handleEditFieldChange('veiculo', e.target.value)}
                    >
                      <option value="">Selecione a Máquina / Trator Ativo...</option>
                      {editForm.veiculo && !maquinasTratoresAtivos.some(v => v.placa === editForm.veiculo) && (
                        <option value={editForm.veiculo}>{editForm.veiculo} (Registro Atual / Histórico)</option>
                      )}
                      {maquinasTratoresAtivos.map(v => (
                        <option key={v.placa} value={v.placa}>
                          {v.placa}{v.modelo || v.subtipoMaquina ? ` - ${v.modelo || v.subtipoMaquina}` : ''}
                        </option>
                      ))}
                    </select>
                  )}

                  {editForm.categoriaDestino === 'GERADOR' && (
                    <select
                      className={styles.editSelect}
                      value={editForm.veiculo}
                      onChange={(e) => handleEditFieldChange('veiculo', e.target.value)}
                    >
                      <option value="">Selecione o Gerador (GGE)...</option>
                      {editForm.veiculo && !geradoresAtivos.some(g => (normalizarCodigoGGE(g.codigo) || g.codigo || g.granja) === editForm.veiculo) && (
                        <option value={editForm.veiculo}>{editForm.veiculo} (Registro Atual / Granja)</option>
                      )}
                      {geradoresAtivos.map(g => {
                        const cod = normalizarCodigoGGE(g.codigo) || g.codigo || g.granja;
                        const label = `${cod}${g.granja && g.granja !== cod ? ` - ${g.granja}` : ''}`;
                        return <option key={g.id || cod} value={cod}>{label}</option>;
                      })}
                    </select>
                  )}

                  {editForm.categoriaDestino === 'OUTROS' && (
                    <input
                      type="text"
                      className={styles.editInput}
                      value={editForm.veiculo}
                      onChange={(e) => handleEditFieldChange('veiculo', e.target.value.toUpperCase())}
                      placeholder="Digite o carro de fora, terceiro ou equipamento..."
                    />
                  )}
                </div>

                {/* Fornecedor / Tanque */}
                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Fornecedor / Tanque *</span>
                  <select
                    className={styles.editSelect}
                    value={editForm.fornecedor}
                    onChange={(e) => handleEditFieldChange('fornecedor', e.target.value)}
                  >
                    <option value="P YAMAVES">P YAMAVES</option>
                    <option value="ORIENTE">ORIENTE</option>
                    <option value="ALMOXARIFADO">ALMOXARIFADO</option>
                    {tanquesExtras.map(t => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                    {editForm.fornecedor && !['P YAMAVES', 'ORIENTE', 'ALMOXARIFADO', ...tanquesExtras].includes(editForm.fornecedor) && (
                      <option value={editForm.fornecedor}>{editForm.fornecedor}</option>
                    )}
                  </select>
                </div>

                {/* Combustível */}
                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Combustível *</span>
                  <select
                    className={styles.editSelect}
                    value={editForm.combustivel}
                    onChange={(e) => handleEditFieldChange('combustivel', e.target.value)}
                  >
                    <option value="DIESEL">DIESEL</option>
                    <option value="GASOLINA">GASOLINA</option>
                    <option value="ETANOL">ETANOL</option>
                    <option value="ARLA REDUX">ARLA REDUX</option>
                  </select>
                </div>

                {/* Granja / Local (visível para geradores, máquinas/tratores ou quando já preenchido) */}
                {(editForm.categoriaDestino === 'GERADOR' || editForm.categoriaDestino === 'MAQUINA_FROTA' || editForm.granja || isGerador) && (
                  <div className={styles.fieldGroup} style={{ gridColumn: 'span 2' }}>
                    <span className={styles.fieldLabel}>Granja / Local de Destino</span>
                    <input
                      type="text"
                      list="granjas-edit-list"
                      className={styles.editInput}
                      value={editForm.granja}
                      onChange={(e) => handleEditFieldChange('granja', e.target.value.toUpperCase())}
                      placeholder="Selecione uma Granja ou digite o Local..."
                    />
                    <datalist id="granjas-edit-list">
                      {GRANJAS_PADRAO.map(g => (
                        <option key={g} value={g} />
                      ))}
                    </datalist>
                  </div>
                )}
              </div>
            </div>

            <div className={styles.sectionBox}>
              <div className={styles.sectionHeader}>
                <Gauge size={16} color="var(--cor-destaque)" />
                <span>Dados do Abastecimento, Odômetro e Valores</span>
              </div>

              <div className={styles.fieldsGrid}>
                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Nº da Requisição *</span>
                  <input
                    type="text"
                    className={styles.editInput}
                    value={editForm.numeroRequisicao}
                    onChange={(e) => handleEditFieldChange('numeroRequisicao', e.target.value.toUpperCase())}
                    placeholder="Ex: 36510"
                  />
                </div>

                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Cupom Fiscal / Comprovante</span>
                  <input
                    type="text"
                    className={styles.editInput}
                    value={editForm.cupom}
                    onChange={(e) => handleEditFieldChange('cupom', e.target.value.toUpperCase())}
                    placeholder="Número do cupom"
                  />
                </div>

                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Data do Abastecimento</span>
                  <input
                    type="date"
                    className={styles.editInput}
                    value={editForm.data_abastecimento}
                    onChange={(e) => handleEditFieldChange('data_abastecimento', e.target.value)}
                  />
                </div>

                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Hora do Abastecimento</span>
                  <input
                    type="time"
                    className={styles.editInput}
                    value={editForm.hora_abastecimento}
                    onChange={(e) => handleEditFieldChange('hora_abastecimento', e.target.value)}
                  />
                </div>

                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>
                    {editForm.categoriaDestino === 'GERADOR' || editForm.categoriaDestino === 'MAQUINA_FROTA'
                      ? 'Horímetro Atual (h)'
                      : editForm.categoriaDestino === 'OUTROS'
                      ? 'KM / Odômetro (Opcional p/ Outros)'
                      : 'KM Atual *'}
                  </span>
                  <input
                    type="text"
                    className={styles.editInput}
                    value={editForm.km}
                    onChange={(e) => handleEditFieldChange('km', e.target.value)}
                    placeholder="Ex: 85420"
                  />
                  {editForm.categoriaDestino === 'OUTROS' && (
                    <span className={styles.helperHint}>
                      Nota: Categoria &quot;Outros&quot; registra o KM na requisição sem alterar o painel de revisão preventiva da frota. Se for veículo da empresa, selecione &quot;Veículo da Frota&quot; acima.
                    </span>
                  )}
                </div>

                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Litros Abastecidos (L) *</span>
                  <input
                    type="number"
                    step="0.01"
                    className={styles.editInput}
                    value={editForm.qtde}
                    onChange={(e) => handleEditFieldChange('qtde', e.target.value)}
                    placeholder="Ex: 120.50"
                  />
                </div>

                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Valor Unitário (R$/L)</span>
                  <input
                    type="number"
                    step="0.01"
                    className={styles.editInput}
                    value={editForm.valorUnitario}
                    onChange={(e) => handleEditFieldChange('valorUnitario', e.target.value)}
                    placeholder="Ex: 6.15"
                  />
                </div>

                <div className={styles.fieldGroup} style={{ gridColumn: 'span 2' }}>
                  <span className={styles.fieldLabel}>Valor Total Calculado (R$)</span>
                  <input
                    type="number"
                    step="0.01"
                    className={styles.editInput}
                    value={editForm.valorTotal}
                    onChange={(e) => handleEditFieldChange('valorTotal', e.target.value)}
                    placeholder="Calculado automaticamente (Litros x Valor Unitário)"
                  />
                </div>

                <div className={styles.fieldGroup} style={{ gridColumn: 'span 2' }}>
                  <span className={styles.fieldLabel}>Observação</span>
                  <input
                    type="text"
                    className={styles.editInput}
                    value={editForm.observacao}
                    onChange={(e) => handleEditFieldChange('observacao', e.target.value)}
                    placeholder="Observações adicionais..."
                  />
                </div>
              </div>
            </div>

            {erroValidacao && (
              <div className={styles.erroBanner}>
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <span>{erroValidacao}</span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginTop: '4px' }}>
              <button
                type="button"
                className={styles.btnCancelarConcluido}
                onClick={iniciarCancelamentoConcluido}
                disabled={isSaving}
                title="Cancelar abastecimento concluído com estorno automático"
              >
                <Ban size={14} />
                Cancelar Abastecimento
              </button>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => {
                    setModoEdicao(false);
                    setErroValidacao('');
                    setAlertaSaltoMsg('');
                  }}
                  disabled={isSaving}
                >
                  Cancelar Edição
                </button>
                <button
                  type="button"
                  className={styles.btnFechar}
                  onClick={() => handleSalvarEdicaoConcluida(false)}
                  disabled={isSaving}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <Save size={16} />
                  {isSaving ? 'Salvando e Recalculando...' : 'Salvar Alterações Auditadas'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {isCancelado && (
              <div className={styles.canceladoViewCard}>
                <div className={styles.canceladoViewHeader}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--cor-erro)', fontWeight: 700, fontSize: '0.92rem' }}>
                    <XCircle size={18} />
                    <span>Requisição Cancelada</span>
                  </div>
                  {reqExibida.cancelado_de_concluida && (
                    <span className={styles.canceladoEstornoBadge}>
                      Cancelada após conclusão (Estoque estornado &amp; KM recalculado)
                    </span>
                  )}
                </div>

                <div className={styles.canceladoViewMotivo}>
                  <strong>Justificativa / Motivo:</strong> {reqExibida.motivoCancelamento || 'Não informado'}
                </div>

                <div className={styles.canceladoViewMeta}>
                  <span>
                    <strong>Cancelado por:</strong> {reqExibida.cancelado_por || reqExibida.atualizado_por || 'Usuário'}
                  </span>
                  <span>
                    <strong>Data/Hora do cancelamento:</strong> {formatarDataHoraAuditoria(reqExibida.dataCancelamento)}
                  </span>
                </div>
              </div>
            )}

            {/* Resumo Principal em 4 Cards Modernos */}
            <div className={styles.heroSummaryGrid}>
              {/* Card 1: Veículo / Destino */}
              <div className={styles.heroCard}>
                <div className={styles.heroCardHeader}>
                  <span className={styles.heroCardLabel}>Veículo / Equipamento</span>
                  <div className={styles.heroCardIcon}>
                    <Truck size={15} color="var(--cor-destaque)" />
                  </div>
                </div>
                <div className={styles.heroCardValue} style={{ color: 'var(--cor-destaque)' }}>
                  {nomeVeiculo || '-'}
                </div>
                <div className={styles.heroCardSub}>
                  {reqExibida.granja && reqExibida.granja !== nomeVeiculo
                    ? `Local: ${reqExibida.granja}`
                    : (isGerador ? 'Gerador / Granja' : (isTransfer ? 'Transferência' : 'Veículo de Frota'))}
                </div>
              </div>

              {/* Card 2: Motorista / Solicitante */}
              <div className={styles.heroCard}>
                <div className={styles.heroCardHeader}>
                  <span className={styles.heroCardLabel}>Motorista / Solicitante</span>
                  <div className={styles.heroCardIcon}>
                    <User size={15} color="#3b82f6" />
                  </div>
                </div>
                <div className={styles.heroCardValue}>
                  {reqExibida.motorista || reqExibida.requisitante || '-'}
                </div>
                <div className={styles.heroCardSub}>
                  Condutor Responsável
                </div>
              </div>

              {/* Card 3: Posto / Fornecedor */}
              <div className={styles.heroCard}>
                <div className={styles.heroCardHeader}>
                  <span className={styles.heroCardLabel}>Posto / Fornecedor</span>
                  <div className={styles.heroCardIcon}>
                    <MapPin size={15} color="#8b5cf6" />
                  </div>
                </div>
                <div className={styles.heroCardValue}>
                  {reqExibida.fornecedor || reqExibida.tanque_origem || '-'}
                </div>
                <div className={styles.heroCardSub}>
                  Mês Referência: <strong>{reqExibida.mes || '-'}</strong>
                </div>
              </div>

              {/* Card 4: Cronologia (Data e Hora de Abastecimento e Abertura) */}
              <div className={styles.heroCard}>
                <div className={styles.heroCardHeader}>
                  <span className={styles.heroCardLabel}>
                    {isConcluido ? 'Abastecido em' : 'Data de Abertura'}
                  </span>
                  <div className={styles.heroCardIcon}>
                    <Clock size={15} color={isConcluido ? "#10b981" : "#3b82f6"} />
                  </div>
                </div>
                <div className={styles.heroCardValue} style={{ color: isConcluido ? '#10b981' : 'var(--cor-texto-principal)', fontSize: '0.92rem' }}>
                  {isConcluido ? dataAbastCompleta : dataAberturaCompleta}
                </div>
                <div className={styles.heroCardSub}>
                  {isConcluido ? (
                    diasDiferentes ? (
                      <span>Aberta em: {dmaAbertura}</span>
                    ) : (
                      <span>Requisição aberta em: {dmaAbertura || 'mesmo dia'}</span>
                    )
                  ) : (
                    <span>Aguardando conclusão</span>
                  )}
                </div>
              </div>
            </div>

            {/* Card Único em Coluna: Combustível, Financeiro e Medição de Rodagem */}
            <div className={styles.sectionBox} style={{ marginBottom: '16px' }}>
              <div className={styles.sectionHeader}>
                <Fuel size={16} color="var(--cor-destaque)" />
                <span>Combustível e Financeiro</span>
              </div>

              <div className={styles.fieldsGrid}>
                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Combustível</span>
                  <div className={styles.fieldValueBox}>
                    {reqExibida.combustivel || reqExibida.tipo_combustivel || '-'}
                  </div>
                </div>

                {!isTransfer && !isDescarte && (
                  <div className={styles.fieldGroup}>
                    <span className={styles.fieldLabel}>Cupom Fiscal / Comprovante</span>
                    <div className={styles.fieldValueBox}>
                      {reqExibida.cupom || '-'}
                    </div>
                  </div>
                )}

                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>Quantidade Abastecida</span>
                  <div className={`${styles.fieldValueBox} ${styles.fieldValueHighlight}`}>
                    {reqExibida.qtde ? `${parseFloat(reqExibida.qtde).toFixed(2)} L` : (reqExibida.litros ? `${parseFloat(reqExibida.litros).toFixed(2)} L` : '-')}
                  </div>
                </div>

                {!isDescarte && (() => {
                  const vUnitNum = reqExibida.valorUnitario ? parseFloat(reqExibida.valorUnitario) : (reqExibida.valor_litro ? parseFloat(reqExibida.valor_litro) : 0);
                  const litrosNum = parseFloat(reqExibida.qtde || reqExibida.litros) || 0;
                  const vTotalNum = reqExibida.valorTotal ? parseFloat(reqExibida.valorTotal) : (reqExibida.valor_total ? parseFloat(reqExibida.valor_total) : (vUnitNum > 0 && litrosNum > 0 ? (vUnitNum * litrosNum) : 0));

                  return (
                    <>
                      <div className={styles.fieldGroup}>
                        <span className={styles.fieldLabel}>Valor Unitário (R$/L)</span>
                        <div className={styles.fieldValueBox}>
                          {vUnitNum > 0 ? `R$ ${vUnitNum.toFixed(2)}` : (vTotalNum > 0 && litrosNum > 0 ? `R$ ${(vTotalNum / litrosNum).toFixed(2)}` : '-')}
                        </div>
                      </div>

                      {isAdmin && (
                        <div className={styles.fieldGroup} style={{ gridColumn: 'span 2' }}>
                          <span className={styles.fieldLabel}>Valor Total do Abastecimento</span>
                          <div className={`${styles.fieldValueBox} ${styles.fieldValueSuccess}`} style={{ fontSize: '1rem' }}>
                            {vTotalNum > 0 ? `R$ ${vTotalNum.toFixed(2)}` : '-'}
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              {/* Subseção: Medição de Rodagem */}
              <div className={styles.sectionHeader} style={{ marginTop: '6px', paddingTop: '10px', borderTop: '1px solid var(--cor-borda-cartao)' }}>
                <Gauge size={16} color="var(--cor-destaque)" />
                <span>{isGerador ? 'Horímetro' : 'Km'}</span>
              </div>

              <div className={styles.fieldsGrid}>
                {!isTransfer && !isDescarte && (
                  <div className={styles.fieldGroup} style={{ gridColumn: (reqExibida.observacao) ? 'span 1' : 'span 2' }}>
                    <span className={styles.fieldLabel}>{isGerador ? 'Horímetro Atual' : 'KM Atual'}</span>
                    <div className={`${styles.fieldValueBox} ${styles.fieldValueHighlight}`} style={{ fontSize: '1rem' }}>
                      {reqExibida.km ? `${Number(reqExibida.km).toLocaleString('pt-BR')} ${isGerador ? 'hrs' : 'km'}` : (reqExibida.km_abastecimento ? `${Number(reqExibida.km_abastecimento).toLocaleString('pt-BR')} ${isGerador ? 'hrs' : 'km'}` : '-')}
                    </div>
                  </div>
                )}

                {(isTransfer || isDescarte || reqExibida.observacao) && (
                  <div className={styles.fieldGroup} style={{ gridColumn: (!isTransfer && !isDescarte) ? 'span 1' : 'span 2' }}>
                    <span className={styles.fieldLabel}>Observação</span>
                    <div className={styles.fieldValueBox} style={{ whiteSpace: 'pre-wrap' }}>
                      {reqExibida.observacao || '-'}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Foto do Comprovante / Visor da Bomba */}
            {fotoComprovante && (
              <div className={styles.photoBox}>
                <img
                  src={fotoComprovante}
                  alt="Comprovante"
                  className={styles.photoThumb}
                  onClick={() => setFotoVisualizando(fotoComprovante)}
                  title="Clique para ampliar"
                />
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <span style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--cor-texto-principal)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Camera size={16} color="var(--cor-destaque)" />
                    Comprovante Fotográfico Anexado
                  </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--cor-texto-secundario)' }}>
                    Registro capturado no ato do abastecimento para fins de auditoria e prestação de contas.
                  </span>
                  <div>
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      style={{ padding: '6px 12px', fontSize: '0.78rem', marginTop: '4px' }}
                      onClick={() => setFotoVisualizando(fotoComprovante)}
                    >
                      <Eye size={13} /> Ver em Tela Cheia
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Informações de Auditoria: Quem Criou e Quem Concluiu */}
            <div className={styles.auditoriaCard}>
              <div className={styles.auditoriaRow}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <User size={15} color="#3b82f6" />
                  <span style={{ color: 'var(--cor-texto-secundario)' }}>
                    Requisição Aberta por: <strong style={{ color: 'var(--cor-texto-principal)' }}>{reqExibida.criado_por || reqExibida.emitente || 'Almoxarifado'}</strong>
                  </span>
                </div>
                <span style={{
                  fontSize: '0.7rem',
                  fontWeight: 600,
                  padding: '2px 8px',
                  borderRadius: '6px',
                  backgroundColor: 'rgba(59, 130, 246, 0.12)',
                  color: '#3b82f6',
                  border: '1px solid rgba(59, 130, 246, 0.25)'
                }}>
                  Abertura
                </span>
              </div>

              {reqExibida.preenchido_por && (
                <div className={styles.auditoriaRow} style={{ borderTop: '1px solid var(--cor-borda-cartao)', paddingTop: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <User size={15} color="var(--cor-destaque)" />
                    <span style={{ color: 'var(--cor-texto-secundario)' }}>
                      Abastecimento Concluído por: <strong style={{ color: 'var(--cor-texto-principal)' }}>{reqExibida.preenchido_por}</strong>
                    </span>
                  </div>
                  {reqExibida.usuario_tipo && (
                    <span style={{
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: '6px',
                      backgroundColor: reqExibida.usuario_tipo === 'motorista' ? 'rgba(59, 130, 246, 0.15)' : reqExibida.usuario_tipo === 'frentista' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(255, 107, 0, 0.15)',
                      color: reqExibida.usuario_tipo === 'motorista' ? '#3b82f6' : reqExibida.usuario_tipo === 'frentista' ? '#10b981' : 'var(--cor-destaque)',
                      border: reqExibida.usuario_tipo === 'motorista' ? '1px solid rgba(59, 130, 246, 0.3)' : reqExibida.usuario_tipo === 'frentista' ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(255, 107, 0, 0.3)'
                    }}>
                      {reqExibida.usuario_tipo === 'motorista' ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <Car size={11} /> Motorista
                        </span>
                      ) : reqExibida.usuario_tipo === 'frentista' ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <Fuel size={11} /> Frentista Yamaves
                        </span>
                      ) : (
                        reqExibida.usuario_tipo.toUpperCase()
                      )}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* TIMELINE DE HISTÓRICO DE ALTERAÇÕES / AUDITORIA */}
            {historicoLista.length > 0 && (
              <div className={styles.timelineSection}>
                <div className={styles.sectionHeader}>
                  <History size={16} color="var(--cor-destaque)" />
                  <span>Histórico de Alterações / Auditoria ({historicoLista.length})</span>
                </div>

                {historicoLista.map((item, idx) => (
                  <div key={item.id || idx} className={styles.timelineCard}>
                    <div className={styles.timelineHeader}>
                      <span style={{ fontWeight: 700, color: 'var(--cor-texto-principal)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        {item.tipoAcao === 'CANCELAMENTO' ? (
                          <>
                            <Ban size={13} color="var(--cor-erro)" />
                            Cancelado por: <span style={{ color: 'var(--cor-erro)' }}>{item.usuario || 'Usuário'}</span>
                          </>
                        ) : (
                          <>
                            <User size={13} color="var(--cor-destaque)" />
                            Desbloqueado e editado por: <span style={{ color: 'var(--cor-destaque)' }}>{item.usuario || 'Administrador'}</span>
                          </>
                        )}
                      </span>
                      <span style={{ color: 'var(--cor-texto-secundario)', fontWeight: 600 }}>
                        {formatarDataHoraAuditoria(item.data)}
                      </span>
                    </div>

                    <div className={styles.timelineMotivo}>
                      <strong>Motivo:</strong> {item.motivo || '-'}
                    </div>

                    {Array.isArray(item.alteracoes) && item.alteracoes.length > 0 && (
                      <div className={styles.diffList}>
                        {item.alteracoes.map((alt, iAlt) => (
                          <div key={iAlt} className={styles.diffItem}>
                            <span className={styles.diffLabel}>{alt.rotulo || alt.campo}:</span>
                            <span className={styles.diffOld}>{alt.de ?? '-'}</span>
                            <ArrowRight size={12} color="var(--cor-texto-secundario)" />
                            <span className={styles.diffNew}>{alt.para ?? '-'}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Rodapé com botão Fechar */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
              <button type="button" onClick={onClose} className={styles.btnFechar}>
                Fechar
              </button>
            </div>
          </>
        )}

        {/* Modal de Zoom da Foto em Tela Cheia */}
        {fotoVisualizando && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0,0,0,0.92)',
              zIndex: 100000,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px'
            }}
            onClick={() => setFotoVisualizando(null)}
          >
            <button
              type="button"
              style={{
                position: 'absolute',
                top: 20,
                right: 20,
                background: 'rgba(255,255,255,0.2)',
                border: 'none',
                color: '#fff',
                width: 44,
                height: 44,
                borderRadius: '50%',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
              onClick={() => setFotoVisualizando(null)}
            >
              <X size={24} />
            </button>
            <img
              src={fotoVisualizando}
              alt="Foto Ampliada"
              style={{ maxWidth: '95vw', maxHeight: '88vh', objectFit: 'contain', borderRadius: '8px' }}
            />
          </div>
        )}
      </div>
    </div>
  );
};

export default DetalhesAbastecimentoModal;
