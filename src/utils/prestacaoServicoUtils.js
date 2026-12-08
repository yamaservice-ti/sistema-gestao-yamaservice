/**
 * Utilitários compartilhados para Ordens de Serviço de Prestação de Serviços (Granjas Agregadas).
 * Centraliza regras de identificação, cálculo de turnos, consolidação de itens e recálculo financeiro.
 */

export const LISTA_GRANJAS = [
  'G. KAWAMURA',
  'G. ITA',
  'G. MOSQUEIRO',
  'G. GENIPAUBA',
  'G. CAMPINA',
  'G. AGUA BRANCA',
  'G. CASTANHEIRA',
  'G. GUARIMÃ',
  'G. SÃO CAETANO',
  'G. AVICEMA',
  'G. KIMURA'
];

/**
 * Identifica se uma OS é do tipo Prestação de Serviço (Granja Agregada)
 */
export const isPrestacaoOS = (os) => Boolean(
  os && (
    os.tipo === 'PRESTACAO_SERVICO' ||
    os.isPrestacaoServico === true ||
    os.modalidade === 'PRESTACAO_SERVICO' ||
    (Array.isArray(os.itensPrestacao) && os.itensPrestacao.length > 0)
  )
);

/**
 * Identifica se uma OS de Prestação de Serviço já está concluída/executada no banco de dados.
 * Avalia estritamente os dados persistidos da OS recebida por prop.
 */
export const isOSConcluida = (os) => {
  if (!os) return false;
  const sit = String(os.situacao || '').trim().toUpperCase();
  const res = String(os.resultado || '').trim().toUpperCase();
  return (
    sit === 'CONCLUIDO' ||
    sit.includes('CONCLU') ||
    res === 'EXECUTADA' ||
    res.includes('EXECUTAD')
  );
};

/**
 * Formata data no formato brasileiro DD/MM/AAAA
 */
export const formatarDataBR = (d) => {
  if (!d) return '-';
  if (d.includes('/')) return d;
  const parts = d.split('T')[0].split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return d;
};

/**
 * Calcula os minutos e horas trabalhadas de um turno com base no regime e horários de intervalo
 */
export const calcularHorasTrabalhadas = (horaInicio, horaAlmocoInicio, horaAlmocoFim, horaFim, tipoTurno = 'INTEGRAL') => {
  const timeToMinutes = (timeStr) => {
    if (!timeStr || typeof timeStr !== 'string' || !timeStr.includes(':')) return null;
    const [h, m] = timeStr.split(':').map(Number);
    if (isNaN(h) || isNaN(m)) return null;
    return h * 60 + m;
  };

  const t1 = timeToMinutes(horaInicio);
  const t2 = timeToMinutes(horaAlmocoInicio);
  const t3 = timeToMinutes(horaAlmocoFim);
  const t4 = timeToMinutes(horaFim);

  let minutosTotais = 0;

  if (tipoTurno === 'MANHA') {
    const fimManha = t2 !== null ? t2 : (t4 !== null ? t4 : null);
    if (t1 !== null && fimManha !== null) {
      minutosTotais = Math.max(0, fimManha - t1);
    }
  } else if (tipoTurno === 'TARDE') {
    const iniTarde = t3 !== null ? t3 : (t1 !== null ? t1 : null);
    if (iniTarde !== null && t4 !== null) {
      minutosTotais = Math.max(0, t4 - iniTarde);
    }
  } else if (tipoTurno === 'CONTINUO') {
    if (t1 !== null && t4 !== null) {
      minutosTotais = Math.max(0, t4 - t1);
    }
  } else {
    // INTEGRAL
    if (t1 !== null && t2 !== null && t3 !== null && t4 !== null) {
      const manha = Math.max(0, t2 - t1);
      const tarde = Math.max(0, t4 - t3);
      minutosTotais = manha + tarde;
    } else if (t1 !== null && t2 !== null && t3 === null && t4 === null) {
      minutosTotais = Math.max(0, t2 - t1);
    } else if (t1 === null && t2 === null && t3 !== null && t4 !== null) {
      minutosTotais = Math.max(0, t4 - t3);
    } else if (t1 !== null && t4 !== null) {
      minutosTotais = Math.max(0, t4 - t1);
    }
  }

  const horasDecimais = parseFloat((minutosTotais / 60).toFixed(2));
  const hDisplay = Math.floor(minutosTotais / 60);
  const mDisplay = minutosTotais % 60;
  const textoFormatado = `${hDisplay}h${mDisplay > 0 ? `${mDisplay.toString().padStart(2, '0')}m` : '00m'}`;

  return { minutosTotais, horasDecimais, textoFormatado };
};

/**
 * Formata os horários de um turno para exibição textual concisa
 */
export const formatarHorariosTurno = (t) => {
  if (!t) return '--:--';
  const tipo = t.tipoTurno || 'INTEGRAL';

  if (tipo === 'MANHA') {
    return `${t.horaInicio || '07:30'} às ${t.horaAlmocoInicio || t.horaFim1 || t.horaFim || '11:30'}`;
  }
  if (tipo === 'TARDE') {
    return `${t.horaAlmocoFim || t.horaInicio2 || '13:00'} às ${t.horaFim || '16:20'}`;
  }
  if (tipo === 'CONTINUO') {
    return `${t.horaInicio || '07:00'} às ${t.horaFim || '13:00'}`;
  }
  // INTEGRAL
  const ini1 = t.horaInicio || '07:30';
  const fim1 = t.horaAlmocoInicio || t.horaFim1 || '11:30';
  const ini2 = t.horaAlmocoFim || t.horaInicio2 || '13:00';
  const fim2 = t.horaFim || '16:20';
  return `${ini1} às ${fim1} | ${ini2} às ${fim2}`;
};

/**
 * Consolida itens de todos os turnos preservando valores unitários existentes do escritório e
 * aplicando valor de estoque para materiais (MAT).
 */
export const consolidarItensPrestacao = (turnos = [], produtosEstoque = [], itensOriginaisOS = []) => {
  const mapaPrecosOriginais = new Map();
  (itensOriginaisOS || []).forEach(it => {
    if (it && it.id) {
      const v = parseFloat(it.valorUnitario) || 0;
      if (v > 0) mapaPrecosOriginais.set(String(it.id), v);
    }
  });

  const mapaProdutosEstoque = new Map();
  (produtosEstoque || []).forEach(p => {
    if (p) {
      const v = parseFloat(p.valor_unitario) || 0;
      if (p.codigo) mapaProdutosEstoque.set(String(p.codigo).trim().toUpperCase(), v);
      if (p.descricao) mapaProdutosEstoque.set(String(p.descricao).trim().toUpperCase(), v);
    }
  });

  const lista = [];
  (turnos || []).forEach((t, tIdx) => {
    (t.itens || []).forEach(item => {
      const isExterna = item.origem === 'EXTERNA' || item.tipo === 'EXT' || item.tipo === 'EXTERNA' || item.codigo === 'EXTERNO';
      const tipoNormalizado = isExterna ? 'EXT' : (item.tipo || item.tp || 'MAT');
      const origemNormalizada = isExterna ? 'EXTERNA' : (tipoNormalizado === 'MAT' ? 'ESTOQUE' : (item.origem || 'INTERNO'));

      let vUnitario = parseFloat(item.valorUnitario) || 0;

      // 1. Se for HH, TRA ou VEI e estiver zerado, tenta recuperar se o escritório já havia precificado antes
      if ((tipoNormalizado === 'HH' || tipoNormalizado === 'TRA' || tipoNormalizado === 'VEI') && vUnitario === 0) {
        if (item.id && mapaPrecosOriginais.has(String(item.id))) {
          vUnitario = mapaPrecosOriginais.get(String(item.id));
        }
      }

      // 2. Se for material de estoque e estiver sem preço, busca do catálogo oficial Omie
      if (tipoNormalizado === 'MAT' && !isExterna && vUnitario === 0) {
        const cod = (item.codigo || '').trim().toUpperCase();
        const desc = (item.descricao || '').trim().toUpperCase();
        vUnitario = mapaProdutosEstoque.get(cod) || mapaProdutosEstoque.get(desc) || 0;
      }

      // 3. Se for peça externa, o funcionário preenche no Totem
      if (isExterna && vUnitario === 0 && item.valorUnitario) {
        vUnitario = parseFloat(item.valorUnitario) || 0;
      }

      const q = parseFloat(item.quantidade) || 0;
      const totalItem = parseFloat((q * vUnitario).toFixed(2));

      lista.push({
        ...item,
        turnoId: t.id,
        diaNumero: tIdx + 1,
        dataHora: t.data,
        tipo: tipoNormalizado,
        origem: origemNormalizada,
        quantidade: q,
        valorUnitario: vUnitario,
        total: totalItem,
        fotoNota: item.fotoNota || ''
      });
    });
  });

  return lista.sort((a, b) => (a.dataHora || '').localeCompare(b.dataHora || ''));
};

/**
 * Recalcula o valor estimado (total geral faturado) com base na lista de itens consolidados
 */
export const recalcularValorEstimado = (itensConsolidados = []) => {
  return (itensConsolidados || []).reduce((acc, i) => {
    const total = parseFloat(i.total) || ((parseFloat(i.quantidade) || 0) * (parseFloat(i.valorUnitario) || 0));
    return acc + (isNaN(total) ? 0 : total);
  }, 0);
};

/**
 * Calcula o período inicial e final de um conjunto de turnos
 */
export const calcularPeriodoPrestacao = (turnos = []) => {
  if (!turnos || turnos.length === 0) {
    return { dataInicio: '', horaInicio: '', dataFim: '', horaFim: '', inicioTexto: '-', fimTexto: '-' };
  }
  const primeiro = turnos[0];
  const ultimo = turnos[turnos.length - 1];

  return {
    dataInicio: primeiro.data || '',
    horaInicio: primeiro.horaInicio || '07:30',
    dataFim: ultimo.data || '',
    horaFim: ultimo.horaFim || '16:20',
    horaAlmocoInicio: primeiro.horaAlmocoInicio || '11:30',
    horaAlmocoFim: primeiro.horaAlmocoFim || '13:00',
    inicioTexto: primeiro.data ? `${formatarDataBR(primeiro.data)} às ${primeiro.horaInicio || '07:30'}` : '-',
    fimTexto: ultimo.data ? `${formatarDataBR(ultimo.data)} às ${ultimo.horaFim || '16:20'}` : '-'
  };
};

/**
 * Garante que o Colaborador / Líder Responsável esteja incluído como mão de obra (HH)
 * em cada dia trabalhado do Diário de Bordo, calculando suas horas úteis.
 * 
 * Regras:
 * 1. Ao trocar o Líder, substitui/atualiza o item do líder anterior em vez de duplicar.
 * 2. Se o usuário excluiu manualmente a linha do líder de um dia específico (t.liderRemovidoManualmente === true),
 *    não reinsere automaticamente naquele turno (a menos que haja troca explícita do líder).
 */
export const garantirLiderNosTurnos = (turnosList = [], nomeLider = '', fornecedoresList = [], options = {}) => {
  if (!Array.isArray(turnosList)) return [];
  if (!nomeLider || !nomeLider.trim()) return turnosList;

  const liderUpper = nomeLider.trim().toUpperCase();
  const liderAnteriorUpper = options?.liderAnterior ? options.liderAnterior.trim().toUpperCase() : '';
  const houveTrocaLider = Boolean(options?.forcarTroca || (liderAnteriorUpper && liderAnteriorUpper !== liderUpper));

  return turnosList.map(t => {
    // Se o usuário excluiu manualmente o líder deste dia e NÃO houve troca do líder, preserva a exclusão
    if (t.liderRemovidoManualmente && !houveTrocaLider) {
      return t;
    }

    const tAtual = { ...t };
    if (houveTrocaLider && tAtual.liderRemovidoManualmente) {
      delete tAtual.liderRemovidoManualmente;
    }

    const itens = Array.isArray(tAtual.itens) ? [...tAtual.itens] : [];
    const { horasDecimais } = calcularHorasTrabalhadas(
      tAtual.horaInicio,
      tAtual.horaAlmocoInicio,
      tAtual.horaAlmocoFim,
      tAtual.horaFim,
      tAtual.tipoTurno || 'INTEGRAL'
    );
    const qtdHoras = horasDecimais > 0 ? horasDecimais : 7.33;

    // Busca código do novo líder na lista de fornecedores/colaboradores se disponível
    const func = (fornecedoresList || []).find(f => {
      const r = (f.razao_social || f.razaoSocial || '').trim().toUpperCase();
      const nf = (f.nome_fantasia || f.nomeFantasia || '').trim().toUpperCase();
      const n = (f.nome || '').trim().toUpperCase();
      return r === liderUpper || nf === liderUpper || n === liderUpper;
    });
    const cod = func ? (func.codigo || func.codigo_cliente_omie || func.cpf || func.cnpj_cpf || '') : '';

    // Localiza se já existe item do líder anterior ou marcado como isLider ou com o nome do líder atual
    const indexLider = itens.findIndex(i =>
      i.tipo === 'HH' && (
        i.isLider === true ||
        (liderAnteriorUpper && i.descricao && i.descricao.trim().toUpperCase() === liderAnteriorUpper) ||
        (i.descricao && i.descricao.trim().toUpperCase() === liderUpper)
      )
    );

    if (indexLider >= 0) {
      const itemExistente = itens[indexLider];
      itens[indexLider] = {
        ...itemExistente,
        tipo: 'HH',
        codigo: cod || itemExistente.codigo || '',
        descricao: liderUpper,
        quantidade: itemExistente.quantidade !== undefined && itemExistente.quantidade !== null ? itemExistente.quantidade : qtdHoras,
        unidade: 'HRS',
        isLider: true
      };

      // Garante que não fiquem outros itens duplicados marcados como Líder no mesmo dia
      for (let j = 0; j < itens.length; j++) {
        if (j !== indexLider && itens[j].tipo === 'HH' && itens[j].isLider) {
          itens[j] = { ...itens[j], isLider: false };
        }
      }
    } else {
      itens.unshift({
        id: Date.now() + Math.random(),
        tipo: 'HH',
        origem: 'INTERNO',
        codigo: cod,
        descricao: liderUpper,
        unidade: 'HRS',
        quantidade: qtdHoras,
        valorUnitario: 0,
        total: 0,
        fotoNota: '',
        isLider: true
      });
    }

    return {
      ...tAtual,
      itens
    };
  });
};

