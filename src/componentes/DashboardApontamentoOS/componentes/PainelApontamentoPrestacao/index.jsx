import { useState, useMemo } from 'react';
import {
  X, Save, Send, CheckCircle, Plus, Trash2, Clock, User, Wrench, Package,
  Truck, Calendar, Camera, FileText, Layers, ShoppingBag, Loader2, MapPin
} from 'lucide-react';
import styles from './PainelApontamentoPrestacao.module.css';
import {
  calcularHorasTrabalhadas,
  formatarDataBR,
  consolidarItensPrestacao,
  recalcularValorEstimado,
  calcularPeriodoPrestacao,
  garantirLiderNosTurnos,
  isOSConcluida
} from '../../../../utils/prestacaoServicoUtils';

const PainelApontamentoPrestacao = ({
  os,
  onClose,
  onSucesso,
  produtosEstoque = [],
  fornecedores = [],
  veiculosConfig = []
}) => {
  const currentUser = useMemo(() => {
    try {
      const saved = localStorage.getItem('almoxarifado_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  }, []);

  const operadorNome = currentUser?.nome || 'Operador Totem';

  // Regra 1: Identifica se a OS já está concluída ou executada para blindar histórico (Modo Somente Leitura)
  const osJaConcluida = useMemo(() => isOSConcluida(os), [os]);

  // Responsável / Executor Principal
  const [executorPrincipal, setExecutorPrincipal] = useState(
    os?.executor || os?.tecnicoResponsavel || os?.responsavel || ''
  );

  // Inicialização dos turnos / dias com garantia de presença do Líder
  const [turnos, setTurnos] = useState(() => {
    if (!os) return [];
    let turnosBase;
    if (Array.isArray(os.turnosPrestacao) && os.turnosPrestacao.length > 0) {
      turnosBase = os.turnosPrestacao.map(t => ({
        id: t.id || Date.now() + Math.random(),
        data: t.data || '',
        tipoTurno: t.tipoTurno || 'INTEGRAL',
        horaInicio: t.horaInicio || '07:30',
        horaAlmocoInicio: t.horaAlmocoInicio !== undefined ? t.horaAlmocoInicio : '11:30',
        horaAlmocoFim: t.horaAlmocoFim !== undefined ? t.horaAlmocoFim : '13:00',
        horaFim: t.horaFim || '16:20',
        descricao: t.descricao || '',
        isSaved: t.isSaved !== undefined ? t.isSaved : true,
        itens: Array.isArray(t.itens) ? t.itens.map(i => ({
          id: i.id || Date.now() + Math.random(),
          tipo: i.tipo || i.tp || 'MAT',
          origem: i.origem || (i.tipo === 'EXT' || i.tipo === 'EXTERNA' || i.codigo === 'EXTERNO' ? 'EXTERNA' : 'ESTOQUE'),
          codigo: i.codigo || '',
          descricao: i.descricao || '',
          unidade: i.unidade || (i.tipo === 'HH' ? 'HRS' : i.tipo === 'TRA' ? 'HRS' : i.tipo === 'VEI' ? 'UN' : 'UN'),
          quantidade: i.quantidade !== undefined ? i.quantidade : 1,
          valorUnitario: i.valorUnitario !== undefined ? i.valorUnitario : 0,
          total: i.total !== undefined ? i.total : 0,
          fotoNota: i.fotoNota || '',
          isLider: i.isLider || false
        })) : []
      }));
    } else if (Array.isArray(os.itensPrestacao) && os.itensPrestacao.length > 0) {
      const dataItem = os.itensPrestacao[0].dataHora || os.dataInicio || os.data || new Date().toISOString().split('T')[0];
      turnosBase = [{
        id: Date.now(),
        data: dataItem ? dataItem.split('T')[0] : new Date().toISOString().split('T')[0],
        tipoTurno: os.tipoTurno || 'INTEGRAL',
        horaInicio: os.horaInicio || '07:30',
        horaAlmocoInicio: os.horaAlmocoInicio || '11:30',
        horaAlmocoFim: os.horaAlmocoFim || '13:00',
        horaFim: os.horaFim || '16:20',
        descricao: os.motivo || os.descricao || 'Atendimento de prestação de serviços',
        isSaved: true,
        itens: os.itensPrestacao.map(i => ({
          id: i.id || Date.now() + Math.random(),
          tipo: i.tipo || i.tp || 'MAT',
          origem: i.origem || (i.tipo === 'EXT' || i.tipo === 'EXTERNA' || i.codigo === 'EXTERNO' ? 'EXTERNA' : 'ESTOQUE'),
          codigo: i.codigo || '',
          descricao: i.descricao || '',
          unidade: i.unidade || (i.tipo === 'HH' ? 'HRS' : i.tipo === 'TRA' ? 'HRS' : i.tipo === 'VEI' ? 'UN' : 'UN'),
          quantidade: i.quantidade !== undefined ? i.quantidade : 1,
          valorUnitario: i.valorUnitario !== undefined ? i.valorUnitario : 0,
          total: i.total !== undefined ? i.total : 0,
          fotoNota: i.fotoNota || '',
          isLider: i.isLider || false
        }))
      }];
    } else {
      const hoje = new Date().toISOString().split('T')[0];
      turnosBase = [{
        id: Date.now(),
        data: os.data ? os.data.split('T')[0] : hoje,
        tipoTurno: 'INTEGRAL',
        horaInicio: '07:30',
        horaAlmocoInicio: '11:30',
        horaAlmocoFim: '13:00',
        horaFim: '16:20',
        descricao: '',
        isSaved: false,
        itens: []
      }];
    }

    // Regra 1: Se a OS já estiver concluída ou executada, preserva 100% do histórico faturado sem alterar
    if (osJaConcluida) {
      return turnosBase;
    }

    const liderInicial = os.executor || os.tecnicoResponsavel || os.responsavel || '';
    return garantirLiderNosTurnos(turnosBase, liderInicial, fornecedores);
  });

  const [turnoIndexAtivo, setTurnoIndexAtivo] = useState(0);
  const [salvando, setSalvando] = useState(false);
  const [fotoVisualizando, setFotoVisualizando] = useState(null);

  // Estado para Modal de Adicionar Item
  const [modalItemAberto, setModalItemAberto] = useState(false);
  const [tipoItemModal, setTipoItemModal] = useState('HH'); // 'HH' | 'TRA' | 'VEI' | 'MAT' | 'EXT'
  const [itemForm, setItemForm] = useState({
    codigo: '',
    descricao: '',
    unidade: 'UN',
    quantidade: 1,
    valorUnitario: 0,
    fotoNota: ''
  });

  const turnoAtivo = turnos[turnoIndexAtivo] || turnos[0];

  // Gestão de Dias / Turnos
  const handleAddDia = () => {
    if (osJaConcluida) return;
    const ultimoTurno = turnos[turnos.length - 1];
    let proximaData = new Date().toISOString().split('T')[0];

    if (ultimoTurno && ultimoTurno.data) {
      const dt = new Date(ultimoTurno.data + 'T12:00:00');
      dt.setDate(dt.getDate() + 1);
      proximaData = dt.toISOString().split('T')[0];
    }

    const novoTurno = {
      id: Date.now() + Math.random(),
      data: proximaData,
      tipoTurno: ultimoTurno ? (ultimoTurno.tipoTurno || 'INTEGRAL') : 'INTEGRAL',
      horaInicio: ultimoTurno ? (ultimoTurno.horaInicio || '07:30') : '07:30',
      horaAlmocoInicio: ultimoTurno ? (ultimoTurno.horaAlmocoInicio || '11:30') : '11:30',
      horaAlmocoFim: ultimoTurno ? (ultimoTurno.horaAlmocoFim || '13:00') : '13:00',
      horaFim: ultimoTurno ? (ultimoTurno.horaFim || '16:20') : '16:20',
      descricao: '',
      isSaved: false,
      itens: []
    };

    setTurnos(prev => {
      const comNovo = [...prev, novoTurno];
      return osJaConcluida ? comNovo : garantirLiderNosTurnos(comNovo, executorPrincipal, fornecedores);
    });
    setTurnoIndexAtivo(turnos.length);
  };

  const handleRemoverDia = (turnoId) => {
    if (osJaConcluida) return;
    if (turnos.length === 1) {
      alert('A prestação de serviços deve conter pelo menos 1 dia no Diário de Bordo.');
      return;
    }
    if (window.confirm('Tem certeza que deseja remover este dia e todos os seus apontamentos?')) {
      const novosTurnos = turnos.filter(t => t.id !== turnoId);
      setTurnos(novosTurnos);
      setTurnoIndexAtivo(Math.max(0, turnoIndexAtivo - 1));
    }
  };

  const handleUpdateTurno = (campo, valor) => {
    if (osJaConcluida) return;
    setTurnos(prev => prev.map((t, idx) => {
      if (idx !== turnoIndexAtivo) return t;
      const tAtualizado = { ...t, [campo]: valor };

      // Se alterar horários, sincroniza as horas de trabalho do Líder
      if (campo.includes('hora')) {
        const { horasDecimais } = calcularHorasTrabalhadas(
          tAtualizado.horaInicio,
          tAtualizado.horaAlmocoInicio,
          tAtualizado.horaAlmocoFim,
          tAtualizado.horaFim,
          tAtualizado.tipoTurno || 'INTEGRAL'
        );
        const qtdHoras = horasDecimais > 0 ? horasDecimais : 7.33;
        const liderUpper = (executorPrincipal || '').trim().toUpperCase();

        const novosItens = (tAtualizado.itens || []).map(item => {
          if (item.tipo === 'HH' && (item.isLider || (liderUpper && item.descricao === liderUpper))) {
            return {
              ...item,
              quantidade: qtdHoras,
              total: parseFloat((qtdHoras * (item.valorUnitario || 0)).toFixed(2))
            };
          }
          return item;
        });

        return { ...tAtualizado, itens: novosItens };
      }

      return tAtualizado;
    }));
  };

  const handleTrocarRegime = (novoRegime) => {
    if (osJaConcluida) return;
    setTurnos(prev => prev.map((t, idx) => {
      if (idx !== turnoIndexAtivo) return t;
      let padroes = {
        tipoTurno: novoRegime,
        horaInicio: '07:30',
        horaAlmocoInicio: '11:30',
        horaAlmocoFim: '13:00',
        horaFim: '16:20'
      };
      if (novoRegime === 'MANHA') {
        padroes = { ...padroes, horaInicio: '07:30', horaFim: '11:30', horaAlmocoInicio: '', horaAlmocoFim: '' };
      } else if (novoRegime === 'TARDE') {
        padroes = { ...padroes, horaInicio: '13:00', horaFim: '16:20', horaAlmocoInicio: '', horaAlmocoFim: '' };
      } else if (novoRegime === 'CONTINUO') {
        padroes = { ...padroes, horaInicio: '07:00', horaFim: '13:00', horaAlmocoInicio: '', horaAlmocoFim: '' };
      }
      const tAtualizado = { ...t, ...padroes };
      const { horasDecimais } = calcularHorasTrabalhadas(
        tAtualizado.horaInicio,
        tAtualizado.horaAlmocoInicio,
        tAtualizado.horaAlmocoFim,
        tAtualizado.horaFim,
        tAtualizado.tipoTurno
      );
      const qtdHoras = horasDecimais > 0 ? horasDecimais : 7.33;
      const liderUpper = (executorPrincipal || '').trim().toUpperCase();

      const novosItens = (tAtualizado.itens || []).map(item => {
        if (item.tipo === 'HH' && (item.isLider || (liderUpper && item.descricao === liderUpper))) {
          return {
            ...item,
            quantidade: qtdHoras,
            total: parseFloat((qtdHoras * (item.valorUnitario || 0)).toFixed(2))
          };
        }
        return item;
      });

      return { ...tAtualizado, itens: novosItens };
    }));
  };

  // Cálculo das horas úteis do dia ativo
  const horasDoTurnoAtivo = useMemo(() => {
    if (!turnoAtivo) return { horasDecimais: 0, textoFormatado: '0h00m' };
    return calcularHorasTrabalhadas(
      turnoAtivo.horaInicio,
      turnoAtivo.horaAlmocoInicio,
      turnoAtivo.horaAlmocoFim,
      turnoAtivo.horaFim,
      turnoAtivo.tipoTurno || 'INTEGRAL'
    );
  }, [turnoAtivo]);

  // Abertura do Modal de Inserção de Item
  const handleAbrirModalItem = (tipo) => {
    setTipoItemModal(tipo);

    let qtdSugerida = 1;
    let unidadeSugerida = 'UN';

    if (tipo === 'HH') {
      qtdSugerida = horasDoTurnoAtivo.horasDecimais > 0 ? horasDoTurnoAtivo.horasDecimais : 7.33;
      unidadeSugerida = 'HRS';
    } else if (tipo === 'TRA') {
      qtdSugerida = 5.0;
      unidadeSugerida = 'HRS';
    } else if (tipo === 'VEI') {
      qtdSugerida = 1;
      unidadeSugerida = 'UN';
    }

    setItemForm({
      codigo: '',
      descricao: '',
      unidade: unidadeSugerida,
      quantidade: qtdSugerida,
      valorUnitario: 0,
      fotoNota: ''
    });

    setModalItemAberto(true);
  };

  // Upload e compressão de foto de nota/recibo via Canvas
  const handleFotoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new window.Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_DIM = 1000;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_DIM) {
            height *= MAX_DIM / width;
            width = MAX_DIM;
          }
        } else {
          if (height > MAX_DIM) {
            width *= MAX_DIM / height;
            height = MAX_DIM;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
        setItemForm(prev => ({ ...prev, fotoNota: dataUrl }));
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Confirmação de inclusão do item no dia ativo
  const handleSalvarItemModal = () => {
    if (osJaConcluida) return;
    if (!itemForm.descricao.trim()) {
      alert('Por favor, informe ou selecione a identificação do item/serviço.');
      return;
    }

    const qtdNum = parseFloat(itemForm.quantidade) || 1;
    let vUni = 0;
    let cod = itemForm.codigo;
    let desc = itemForm.descricao.trim().toUpperCase();
    let uni = itemForm.unidade || 'UN';
    let orig = 'INTERNO';

    if (tipoItemModal === 'MAT') {
      orig = 'ESTOQUE';
      const prodEncontrado = produtosEstoque.find(p =>
        (p.descricao && p.descricao.toUpperCase() === desc) ||
        (p.codigo && p.codigo.toUpperCase() === (cod || '').toUpperCase())
      );
      if (prodEncontrado) {
        vUni = parseFloat(prodEncontrado.valor_unitario) || 0;
        cod = prodEncontrado.codigo || cod;
        desc = prodEncontrado.descricao || desc;
        uni = prodEncontrado.unidade || prodEncontrado.unidade_medida || 'UN';
      }
    } else if (tipoItemModal === 'EXT') {
      orig = 'EXTERNA';
      vUni = parseFloat(itemForm.valorUnitario) || 0;
    } else if (tipoItemModal === 'HH') {
      // HH: Totem não define valorUnitario (mantém 0 para faturamento posterior pelo escritório)
      vUni = 0;
      if (!cod) {
        const colab = fornecedores.find(f => {
          const n = (f.razao_social || f.nome_fantasia || f.nome || '').trim().toUpperCase();
          return n === desc;
        });
        if (colab) {
          cod = String(colab.codigo_cliente_omie || colab.codigo || colab.id || '');
        }
      }
    } else if (tipoItemModal === 'TRA' || tipoItemModal === 'VEI') {
      // TRA / VEI: Totem não define valorUnitario
      vUni = 0;
      if (!cod) {
        const veic = veiculosConfig.find(v => {
          const placa = (v.placa || '').trim().toUpperCase();
          const modelo = (v.modelo || '').trim().toUpperCase();
          const label = `${placa} - ${modelo}`.trim();
          return label === desc || placa === desc || (placa && desc.startsWith(placa));
        });
        if (veic) {
          cod = String(veic.placa || veic.codigo || veic.id || '');
        } else if (desc.includes('-')) {
          cod = desc.split('-')[0].trim();
        }
      }
    } else {
      vUni = 0;
    }

    const novoItem = {
      id: Date.now() + Math.random(),
      tipo: tipoItemModal,
      origem: orig,
      codigo: cod,
      descricao: desc,
      unidade: uni,
      quantidade: qtdNum,
      valorUnitario: vUni,
      total: parseFloat((qtdNum * vUni).toFixed(2)),
      fotoNota: itemForm.fotoNota || ''
    };

    setTurnos(prev => prev.map((t, idx) => {
      if (idx !== turnoIndexAtivo) return t;
      return {
        ...t,
        itens: [...t.itens, novoItem]
      };
    }));

    setModalItemAberto(false);
  };

  const handleRemoverItem = (itemId) => {
    if (osJaConcluida) return;
    setTurnos(prev => prev.map((t, idx) => {
      if (idx !== turnoIndexAtivo) return t;
      const itemRemovido = (t.itens || []).find(i => i.id === itemId);
      const isItemLider = itemRemovido && (
        itemRemovido.isLider ||
        (executorPrincipal && itemRemovido.descricao === executorPrincipal.trim().toUpperCase())
      );

      return {
        ...t,
        liderRemovidoManualmente: isItemLider ? true : t.liderRemovidoManualmente,
        itens: (t.itens || []).filter(i => i.id !== itemId)
      };
    }));
  };

  // Salvar no Banco (PUT /api/os/:codigo)
  const executarSalvamento = async (enviarParaEscritorio = false) => {
    if (osJaConcluida) return;
    setSalvando(true);
    try {
      const nomeLider = (executorPrincipal || '').trim() || os.executor || os.tecnicoResponsavel || os.responsavel || operadorNome;
      const turnosComLider = osJaConcluida ? turnos : garantirLiderNosTurnos(turnos, nomeLider, fornecedores);
      const todosItens = consolidarItensPrestacao(turnosComLider);
      const valorEst = recalcularValorEstimado(todosItens);
      const periodo = calcularPeriodoPrestacao(turnosComLider);

      const payload = {
        ...os,
        executor: nomeLider,
        tecnicoResponsavel: nomeLider,
        responsavel: nomeLider,
        dataInicio: periodo.dataInicio || os.dataInicio,
        horaInicio: periodo.horaInicio || os.horaInicio,
        dataFim: periodo.dataFim || os.dataFim,
        horaFim: periodo.horaFim || os.horaFim,
        turnosPrestacao: turnosComLider.map(t => ({
          ...t,
          horaFim1: t.horaAlmocoInicio || t.horaFim1 || '11:30',
          horaInicio2: t.horaAlmocoFim || t.horaInicio2 || '13:00'
        })),
        itensPrestacao: todosItens,
        valorEstimado: valorEst,
        situacao: 'EM_ANDAMENTO',
        aguardandoFaturamento: Boolean(enviarParaEscritorio),
        editorResponsavel: nomeLider
      };

      if (enviarParaEscritorio) {
        payload.apontamentoFinalizadoEm = new Date().toISOString();
        payload.apontamentoFinalizadoPor = nomeLider;
      }

      const response = await fetch(`/api/os/${encodeURIComponent(os.codigo)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        throw new Error('Falha ao gravar os apontamentos no servidor.');
      }

      if (enviarParaEscritorio) {
        alert('Apontamento finalizado com sucesso! A Ordem de Serviço foi encaminhada ao escritório para conferência e precificação.');
        if (onSucesso) onSucesso(true);
        if (onClose) onClose();
      } else {
        alert('Apontamentos parciais salvos com sucesso.');
        if (onSucesso) onSucesso(false);
      }
    } catch (err) {
      console.error('Erro ao salvar apontamento da prestação:', err);
      alert('Erro ao salvar: ' + (err.message || 'Falha de comunicação.'));
    } finally {
      setSalvando(false);
    }
  };

  const handleSalvarParcial = () => {
    executarSalvamento(false);
  };

  const handleFinalizarTotem = () => {
    const confirmacao = window.confirm(
      'Deseja finalizar o apontamento desta O.S. e enviá-la para conferência e faturamento do escritório?'
    );
    if (confirmacao) {
      executarSalvamento(true);
    }
  };

  if (!os) return null;

  return (
    <div className={styles.overlay}>
      <div className={styles.modalContainer}>

        {/* Banner de OS Concluída / Bloqueada */}
        {osJaConcluida && (
          <div className={styles.bannerConcluido}>
            <CheckCircle size={18} color="var(--cor-sucesso)" />
            <span>Ordem de Serviço Concluída / Faturada (Modo Somente Leitura — apontamento bloqueado)</span>
          </div>
        )}

        {/* Header do Terminal */}
        <div className={styles.header}>
          <div className={styles.headerLeft}>
            <span className={styles.badgeCodigo}>#{os.codigo}</span>
            <div className={styles.headerInfoCol}>
              <div className={styles.headerTitleRow}>
                <span className={styles.headerGranja}>
                  {os.centroCusto || os.unidadeDestino || 'GRANJA AGREGADA'}
                </span>
                <span className={styles.badgeModalidade}>PRESTAÇÃO DE SERVIÇO</span>
                {os.aguardandoFaturamento && (
                  <span className={styles.badgeEnviada}>ENVIADA P/ ESCRITÓRIO</span>
                )}
              </div>
              <div className={styles.headerSubtitle}>
                <span className={styles.headerSubtitleItem}>
                  <MapPin size={13} /> Setor: {os.setor || 'SLD'}
                </span>
                <span className={styles.headerSubtitleItem}>
                  <User size={13} /> Solicitante: {os.requisitante || 'N/A'}
                </span>
                {os.motivo && (
                  <span className={styles.headerSubtitleItem}>
                    <FileText size={13} /> {os.motivo}
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            className={styles.btnClose}
            onClick={onClose}
            title="Fechar Terminal"
          >
            <X size={22} />
          </button>
        </div>

        {/* Sub-header / Identificação do Executor */}
        <div className={styles.subHeader}>
          <div className={styles.executorBox}>
            <label className={styles.labelExecutor}>
              <User size={15} color="var(--cor-destaque)" />
              <span>Colaborador / Líder Responsável:</span>
            </label>
            <input
              type="text"
              className={styles.inputExecutor}
              placeholder="Digite ou selecione o executor do serviço..."
              list="lista-executores-totem"
              value={executorPrincipal}
              disabled={osJaConcluida}
              readOnly={osJaConcluida}
              onChange={(e) => {
                if (osJaConcluida) return;
                const val = e.target.value.toUpperCase();
                const liderAnterior = executorPrincipal;
                setExecutorPrincipal(val);
                if (val.trim()) {
                  setTurnos(prev => garantirLiderNosTurnos(prev, val, fornecedores, {
                    liderAnterior,
                    forcarTroca: true
                  }));
                }
              }}
            />
            <datalist id="lista-executores-totem">
              {fornecedores.map((f, i) => (
                <option key={i} value={f.razao_social || f.nome_fantasia || f.nome} />
              ))}
            </datalist>
          </div>
        </div>

        {/* Barra de Seleção de Dias / Diário de Bordo */}
        <div className={styles.turnosTabsBar}>
          {turnos.map((t, idx) => {
            const isAtivo = idx === turnoIndexAtivo;
            const dataFmt = t.data ? formatarDataBR(t.data) : `Dia ${idx + 1}`;
            return (
              <button
                key={t.id || idx}
                type="button"
                className={`${styles.turnoTabBtn} ${isAtivo ? styles.turnoTabAtivo : ''}`}
                onClick={() => setTurnoIndexAtivo(idx)}
              >
                <Calendar size={14} />
                <span>Dia {idx + 1} ({dataFmt})</span>
                {t.itens && t.itens.length > 0 && (
                  <span style={{
                    backgroundColor: isAtivo ? 'rgba(255,255,255,0.25)' : 'var(--cor-fundo-sutil-forte)',
                    padding: '1px 6px',
                    borderRadius: '10px',
                    fontSize: '0.75rem'
                  }}>
                    {t.itens.length}
                  </span>
                )}
              </button>
            );
          })}

          {!osJaConcluida && (
            <button
              type="button"
              className={styles.btnAdicionarTurno}
              onClick={handleAddDia}
              title="Adicionar outro dia de atendimento"
            >
              <Plus size={15} />
              <span>Adicionar Dia</span>
            </button>
          )}
        </div>

        {/* Corpo Scrollável do Painel */}
        <div className={styles.mainBody}>

          {/* Card de Configuração do Dia Selecionado */}
          {turnoAtivo && (
            <div className={styles.cardDiaConfig}>
              <div className={styles.cardDiaHeader}>
                <div className={styles.cardDiaHeaderLeft}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.9rem', fontWeight: '700' }}>
                    <Calendar size={16} color="var(--cor-destaque)" />
                    <span>Data do Atendimento:</span>
                    <input
                      type="date"
                      className={styles.inputDataDia}
                      value={turnoAtivo.data}
                      disabled={osJaConcluida}
                      onChange={(e) => handleUpdateTurno('data', e.target.value)}
                    />
                  </label>

                  <div className={styles.badgeHorasTrabalhadas}>
                    <Clock size={15} />
                    <span>Carga Horária Útil: {horasDoTurnoAtivo.textoFormatado} ({horasDoTurnoAtivo.horasDecimais}h)</span>
                  </div>
                </div>

                {!osJaConcluida && turnos.length > 1 && (
                  <button
                    type="button"
                    className={styles.btnRemoverTurno}
                    onClick={() => handleRemoverDia(turnoAtivo.id)}
                    title="Excluir este dia de atendimento"
                  >
                    <Trash2 size={14} />
                    <span>Excluir Dia</span>
                  </button>
                )}
              </div>

              {/* Seletor de Regime de Turno */}
              <div className={styles.regimesRow}>
                <span className={styles.labelRegime}>Regime:</span>
                {[
                  { id: 'INTEGRAL', label: 'Integral (Manhã + Tarde)' },
                  { id: 'MANHA', label: 'Manhã' },
                  { id: 'TARDE', label: 'Tarde' },
                  { id: 'CONTINUO', label: 'Turno Contínuo' }
                ].map((reg) => (
                  <button
                    key={reg.id}
                    type="button"
                    className={`${styles.btnRegime} ${turnoAtivo.tipoTurno === reg.id ? styles.btnRegimeAtivo : ''}`}
                    disabled={osJaConcluida}
                    onClick={() => handleTrocarRegime(reg.id)}
                  >
                    {reg.label}
                  </button>
                ))}
              </div>

              {/* Horários Conforme o Regime */}
              <div className={styles.horariosInputsGrid}>
                <div className={styles.horarioItem}>
                  <span className={styles.horarioLabel}>Entrada</span>
                  <input
                    type="time"
                    className={styles.inputHorario}
                    value={turnoAtivo.horaInicio || ''}
                    disabled={osJaConcluida}
                    onChange={(e) => handleUpdateTurno('horaInicio', e.target.value)}
                  />
                </div>

                {turnoAtivo.tipoTurno === 'INTEGRAL' && (
                  <>
                    <div className={styles.horarioItem}>
                      <span className={styles.horarioLabel}>Saída Almoço</span>
                      <input
                        type="time"
                        className={styles.inputHorario}
                        value={turnoAtivo.horaAlmocoInicio || ''}
                        disabled={osJaConcluida}
                        onChange={(e) => handleUpdateTurno('horaAlmocoInicio', e.target.value)}
                      />
                    </div>
                    <div className={styles.horarioItem}>
                      <span className={styles.horarioLabel}>Retorno Almoço</span>
                      <input
                        type="time"
                        className={styles.inputHorario}
                        value={turnoAtivo.horaAlmocoFim || ''}
                        disabled={osJaConcluida}
                        onChange={(e) => handleUpdateTurno('horaAlmocoFim', e.target.value)}
                      />
                    </div>
                  </>
                )}

                <div className={styles.horarioItem}>
                  <span className={styles.horarioLabel}>Saída / Término</span>
                  <input
                    type="time"
                    className={styles.inputHorario}
                    value={turnoAtivo.horaFim || ''}
                    disabled={osJaConcluida}
                    onChange={(e) => handleUpdateTurno('horaFim', e.target.value)}
                  />
                </div>
              </div>

              {/* Descrição / Relato das Atividades */}
              <textarea
                className={styles.inputDescricaoDia}
                placeholder="Observações ou relato das atividades executadas neste dia..."
                value={turnoAtivo.descricao || ''}
                readOnly={osJaConcluida}
                onChange={(e) => handleUpdateTurno('descricao', e.target.value)}
              />
            </div>
          )}

          {/* Seção de Recursos Lançados no Dia */}
          <div className={styles.secaoItens}>
            <div className={styles.secaoItensHeader}>
              <div className={styles.secaoItensTitle}>
                <Layers size={18} color="var(--cor-destaque)" />
                <span>Recursos e Peças do Dia {turnoIndexAtivo + 1}</span>
              </div>

              {/* Botões Rápidos de Inclusão com Cores Distintas */}
              {!osJaConcluida && (
                <div className={styles.botoesAdicionarGrid}>
                  <button
                    type="button"
                    className={`${styles.btnAdicionarTipo} ${styles.btnHH}`}
                    onClick={() => handleAbrirModalItem('HH')}
                  >
                    <User size={16} />
                    <span>+ Homem-Hora (HH)</span>
                  </button>

                  <button
                    type="button"
                    className={`${styles.btnAdicionarTipo} ${styles.btnTRA}`}
                    onClick={() => handleAbrirModalItem('TRA')}
                  >
                    <Wrench size={16} />
                    <span>+ Trator / Máquina (TRA)</span>
                  </button>

                  <button
                    type="button"
                    className={`${styles.btnAdicionarTipo} ${styles.btnVEI}`}
                    onClick={() => handleAbrirModalItem('VEI')}
                  >
                    <Truck size={16} />
                    <span>+ Veículo / Frota (VEI)</span>
                  </button>

                  <button
                    type="button"
                    className={`${styles.btnAdicionarTipo} ${styles.btnMAT}`}
                    onClick={() => handleAbrirModalItem('MAT')}
                  >
                    <Package size={16} />
                    <span>+ Peça Estoque (MAT)</span>
                  </button>

                  <button
                    type="button"
                    className={`${styles.btnAdicionarTipo} ${styles.btnEXT}`}
                    onClick={() => handleAbrirModalItem('EXT')}
                  >
                    <ShoppingBag size={16} />
                    <span>+ Compra c/ Nota (EXT)</span>
                  </button>
                </div>
              )}
            </div>

            {/* Listagem de Itens Cadastrados */}
            <div className={styles.tabelaItensContainer}>
              <table className={styles.tabelaItens}>
                <thead>
                  <tr>
                    <th style={{ width: '80px' }}>TIPO</th>
                    <th>IDENTIFICAÇÃO / RECURSO</th>
                    <th style={{ width: '130px', textAlign: 'center' }}>QUANTIDADE</th>
                    <th style={{ width: '90px', textAlign: 'center' }}>COMPROVANTE</th>
                    {!osJaConcluida && <th style={{ width: '60px', textAlign: 'center' }}>AÇÃO</th>}
                  </tr>
                </thead>
                <tbody>
                  {!turnoAtivo || !turnoAtivo.itens || turnoAtivo.itens.length === 0 ? (
                    <tr>
                      <td colSpan={osJaConcluida ? "4" : "5"} className={styles.emptyItens}>
                        Nenhum recurso ou material lançado para este dia de atendimento.
                        Utilize os botões acima para apontar os colaboradores, tratores, veículos ou materiais.
                      </td>
                    </tr>
                  ) : (
                    turnoAtivo.itens.map((item) => {
                      const badgeClass =
                        item.tipo === 'HH' ? styles.badgeHH :
                        item.tipo === 'TRA' ? styles.badgeTRA :
                        item.tipo === 'VEI' ? styles.badgeVEI :
                        item.tipo === 'MAT' ? styles.badgeMAT : styles.badgeEXT;

                      return (
                        <tr key={item.id}>
                          <td>
                            <span className={`${styles.badgeTipoItem} ${badgeClass}`}>
                              {item.tipo}
                            </span>
                          </td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <strong style={{ fontSize: '0.92rem' }}>{item.descricao}</strong>
                                {(item.isLider || (executorPrincipal && item.descricao === executorPrincipal.trim().toUpperCase())) && (
                                  <span className={styles.badgeLider}>Líder / Resp.</span>
                                )}
                              </div>
                              {item.codigo && item.codigo !== 'EXTERNO' && (
                                <span style={{ fontSize: '0.75rem', color: 'var(--cor-texto-secundario)' }}>
                                  Código: {item.codigo}
                                </span>
                              )}
                            </div>
                          </td>
                          <td style={{ textAlign: 'center', fontWeight: '700' }}>
                            {item.quantidade} {item.unidade}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            {item.fotoNota ? (
                              <img
                                src={item.fotoNota}
                                alt="Comprovante"
                                className={styles.thumbnailNota}
                                onClick={() => setFotoVisualizando(item.fotoNota)}
                                title="Clique para ampliar o comprovante"
                              />
                            ) : (
                              <span style={{ color: 'var(--cor-texto-secundario)', fontSize: '0.75rem' }}>-</span>
                            )}
                          </td>
                          {!osJaConcluida && (
                            <td style={{ textAlign: 'center' }}>
                              <button
                                type="button"
                                className={styles.btnExcluirItem}
                                onClick={() => handleRemoverItem(item.id)}
                                title="Remover recurso"
                              >
                                <Trash2 size={15} />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

          </div>

        </div>

        {/* Footer com Salvar Parcial e Finalizar Totem */}
        <div className={styles.footer}>
          <div className={styles.footerLeft}>
            <span>
              Total de Dias: <strong>{turnos.length}</strong> | Total de Recursos: <strong>{consolidarItensPrestacao(turnos).length}</strong>
            </span>
          </div>

          <div className={styles.footerActions}>
            {osJaConcluida ? (
              <button
                type="button"
                className={styles.btnSomenteLeitura}
                onClick={onClose}
              >
                <X size={18} />
                <span>Fechar Visualização</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={styles.btnSalvarParcial}
                  disabled={salvando}
                  onClick={handleSalvarParcial}
                >
                  {salvando ? <Loader2 size={18} className="fa-spin" /> : <Save size={18} />}
                  <span>Salvar Parcial (Rascunho)</span>
                </button>

                <button
                  type="button"
                  className={styles.btnFinalizarTotem}
                  disabled={salvando}
                  onClick={handleFinalizarTotem}
                >
                  {salvando ? <Loader2 size={18} className="fa-spin" /> : <Send size={18} />}
                  <span>Finalizar Apontamento (Enviar p/ Escritório)</span>
                </button>
              </>
            )}
          </div>
        </div>

      </div>

      {/* Modal Interno para Adicionar Recurso */}
      {modalItemAberto && (
        <div className={styles.innerModalOverlay}>
          <div className={styles.innerModalCard}>
            <div className={styles.innerModalHeader}>
              <div className={styles.innerModalTitle}>
                {tipoItemModal === 'HH' && <User size={20} color="#3b82f6" />}
                {tipoItemModal === 'TRA' && <Wrench size={20} color="#f59e0b" />}
                {tipoItemModal === 'VEI' && <Truck size={20} color="#8b5cf6" />}
                {tipoItemModal === 'MAT' && <Package size={20} color="#10b981" />}
                {tipoItemModal === 'EXT' && <ShoppingBag size={20} color="#ec4899" />}
                <span>
                  {tipoItemModal === 'HH' && 'Adicionar Homem-Hora (HH)'}
                  {tipoItemModal === 'TRA' && 'Adicionar Trator / Máquina (TRA)'}
                  {tipoItemModal === 'VEI' && 'Adicionar Veículo / Frota (VEI)'}
                  {tipoItemModal === 'MAT' && 'Adicionar Peça do Estoque (MAT)'}
                  {tipoItemModal === 'EXT' && 'Adicionar Compra Externa c/ Nota (EXT)'}
                </span>
              </div>
              <button
                type="button"
                className={styles.btnClose}
                onClick={() => setModalItemAberto(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className={styles.formGrid}>
              {/* Seleção do Recurso */}
              {tipoItemModal === 'HH' && (
                <div className={styles.formField}>
                  <label className={styles.fieldLabel}>Nome do Colaborador:</label>
                  <input
                    type="text"
                    className={styles.fieldInput}
                    placeholder="Selecione ou digite o nome do colaborador..."
                    list="lista-colaboradores"
                    value={itemForm.descricao}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      const valNorm = val.trim();
                      const colab = fornecedores.find(f => {
                        const n = (f.razao_social || f.nome_fantasia || f.nome || '').trim().toUpperCase();
                        return n === valNorm;
                      });
                      const codColab = colab ? (colab.codigo_cliente_omie || colab.codigo || colab.id || '') : '';
                      setItemForm(prev => ({
                        ...prev,
                        descricao: val,
                        codigo: codColab ? String(codColab) : prev.codigo
                      }));
                    }}
                  />
                  <datalist id="lista-colaboradores">
                    {fornecedores.map((f, i) => (
                      <option key={i} value={f.razao_social || f.nome_fantasia || f.nome} />
                    ))}
                  </datalist>
                </div>
              )}

              {tipoItemModal === 'TRA' && (
                <div className={styles.formField}>
                  <label className={styles.fieldLabel}>Trator ou Máquina Utilizada:</label>
                  <input
                    type="text"
                    className={styles.fieldInput}
                    placeholder="Selecione ou digite o trator / máquina..."
                    list="lista-tratores"
                    value={itemForm.descricao}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      const valNorm = val.trim();
                      const veic = veiculosConfig.find(v => {
                        const placa = (v.placa || '').trim().toUpperCase();
                        const modelo = (v.modelo || '').trim().toUpperCase();
                        const label = `${placa} - ${modelo}`.trim();
                        return label === valNorm || placa === valNorm || (placa && valNorm.startsWith(placa));
                      });
                      const codVeic = veic ? (veic.placa || veic.codigo || veic.id || '') : (valNorm.includes('-') ? valNorm.split('-')[0].trim() : '');
                      setItemForm(prev => ({
                        ...prev,
                        descricao: val,
                        codigo: codVeic ? String(codVeic) : prev.codigo
                      }));
                    }}
                  />
                  <datalist id="lista-tratores">
                    {veiculosConfig.map((v, i) => (
                      <option key={i} value={`${v.placa || ''} - ${v.modelo || ''}`.trim()} />
                    ))}
                  </datalist>
                </div>
              )}

              {tipoItemModal === 'VEI' && (
                <div className={styles.formField}>
                  <label className={styles.fieldLabel}>Veículo da Frota:</label>
                  <input
                    type="text"
                    className={styles.fieldInput}
                    placeholder="Selecione ou digite o veículo..."
                    list="lista-veiculos"
                    value={itemForm.descricao}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      const valNorm = val.trim();
                      const veic = veiculosConfig.find(v => {
                        const placa = (v.placa || '').trim().toUpperCase();
                        const modelo = (v.modelo || '').trim().toUpperCase();
                        const label = `${placa} - ${modelo}`.trim();
                        return label === valNorm || placa === valNorm || (placa && valNorm.startsWith(placa));
                      });
                      const codVeic = veic ? (veic.placa || veic.codigo || veic.id || '') : (valNorm.includes('-') ? valNorm.split('-')[0].trim() : '');
                      setItemForm(prev => ({
                        ...prev,
                        descricao: val,
                        codigo: codVeic ? String(codVeic) : prev.codigo
                      }));
                    }}
                  />
                  <datalist id="lista-veiculos">
                    {veiculosConfig.map((v, i) => (
                      <option key={i} value={`${v.placa || ''} - ${v.modelo || ''}`.trim()} />
                    ))}
                  </datalist>
                </div>
              )}

              {tipoItemModal === 'MAT' && (
                <div className={styles.formField}>
                  <label className={styles.fieldLabel}>Peça / Insumo do Estoque Omie:</label>
                  <input
                    type="text"
                    className={styles.fieldInput}
                    placeholder="Digite código ou nome da peça..."
                    list="lista-produtos-estoque"
                    value={itemForm.descricao}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      const prod = produtosEstoque.find(p =>
                        (p.descricao && p.descricao.toUpperCase() === val) ||
                        (p.codigo && p.codigo.toUpperCase() === val)
                      );
                      setItemForm(prev => ({
                        ...prev,
                        descricao: val,
                        codigo: prod?.codigo || prev.codigo,
                        unidade: prod?.unidade || prod?.unidade_medida || prev.unidade
                      }));
                    }}
                  />
                  <datalist id="lista-produtos-estoque">
                    {produtosEstoque.map((p, i) => (
                      <option key={i} value={p.descricao}>
                        Código: {p.codigo}
                      </option>
                    ))}
                  </datalist>
                </div>
              )}

              {tipoItemModal === 'EXT' && (
                <>
                  <div className={styles.formField}>
                    <label className={styles.fieldLabel}>Descrição da Peça ou Serviço Externo:</label>
                    <input
                      type="text"
                      className={styles.fieldInput}
                      placeholder="Ex: Mangueira de Alta Pressão 3/4..."
                      value={itemForm.descricao}
                      onChange={(e) => setItemForm(prev => ({ ...prev, descricao: e.target.value.toUpperCase() }))}
                    />
                  </div>

                  <div className={styles.formField}>
                    <label className={styles.fieldLabel}>Valor da Peça Conforme Nota / Cupom (R$):</label>
                    <input
                      type="number"
                      step="0.01"
                      className={styles.fieldInput}
                      placeholder="0.00"
                      value={itemForm.valorUnitario || ''}
                      onChange={(e) => setItemForm(prev => ({ ...prev, valorUnitario: parseFloat(e.target.value) || 0 }))}
                    />
                  </div>

                  <div className={styles.formField}>
                    <label className={styles.fieldLabel}>Foto da Nota Fiscal ou Recibo:</label>
                    <label className={styles.uploadBox}>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        style={{ display: 'none' }}
                        onChange={handleFotoUpload}
                      />
                      <Camera size={24} color="var(--cor-destaque)" style={{ margin: '0 auto 6px' }} />
                      <div style={{ fontSize: '0.85rem', fontWeight: '600' }}>
                        {itemForm.fotoNota ? 'Foto anexada! Clique para substituir' : 'Tirar Foto ou Carregar Arquivo'}
                      </div>
                    </label>
                    {itemForm.fotoNota && (
                      <div style={{ marginTop: '6px', textAlign: 'center' }}>
                        <img
                          src={itemForm.fotoNota}
                          alt="Prévia Nota"
                          style={{ maxHeight: '100px', borderRadius: '6px', border: '1px solid var(--cor-borda-cartao)' }}
                        />
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* Quantidade */}
              <div className={styles.formField}>
                <label className={styles.fieldLabel}>
                  {tipoItemModal === 'HH' || tipoItemModal === 'TRA' ? 'Horas Trabalhadas:' : 'Quantidade / Viagens:'}
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="number"
                    step="0.01"
                    className={styles.fieldInput}
                    style={{ flex: 1 }}
                    value={itemForm.quantidade}
                    onChange={(e) => setItemForm(prev => ({ ...prev, quantidade: e.target.value }))}
                  />
                  <input
                    type="text"
                    className={styles.fieldInput}
                    style={{ width: '80px', textAlign: 'center' }}
                    value={itemForm.unidade}
                    readOnly={tipoItemModal === 'HH' || tipoItemModal === 'TRA'}
                    onChange={(e) => setItemForm(prev => ({ ...prev, unidade: e.target.value.toUpperCase() }))}
                  />
                </div>
              </div>

            </div>

            <div className={styles.innerModalActions}>
              <button
                type="button"
                className={styles.btnCancelarModal}
                onClick={() => setModalItemAberto(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className={styles.btnConfirmarModal}
                onClick={handleSalvarItemModal}
              >
                Confirmar e Adicionar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Foto Ampliada */}
      {fotoVisualizando && (
        <div className={styles.innerModalOverlay} onClick={() => setFotoVisualizando(null)}>
          <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center' }} onClick={(e) => e.stopPropagation()}>
            <img src={fotoVisualizando} alt="Comprovante Ampliado" className={styles.imagemAmpliada} />
            <button
              type="button"
              className={styles.btnClose}
              style={{ position: 'absolute', top: '-16px', right: '-16px', backgroundColor: 'var(--cor-fundo-cartao)' }}
              onClick={() => setFotoVisualizando(null)}
            >
              <X size={20} />
            </button>
          </div>
        </div>
      )}

    </div>
  );
};

export default PainelApontamentoPrestacao;
