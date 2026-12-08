import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Save, FileText, X, User, Lock, MapPin, UserCheck, Edit2, Search, Truck, Package, Ban, AlertTriangle } from 'lucide-react';
import styles from './index.module.css';
import { isCentroCustoGerador, normalizarCodigoGGE, isTratorTRA } from '../../../../../utils/geradorHelper';

const GRANJAS_PADRAO = [
  'G. AREAL', 'G. PALMEIRA', 'G. ITA', 'G. MOSQUEIRO', 'G. GENIPAUBA',
  'G. CAMPINA', 'G. AGUA BRANCA', 'G. CASTANHEIRA', 'G. GUARIMÃ',
  'G. SÃO CAETANO', 'G. AVICEMA', 'G. KIMURA', 'G. KAWAMURA'
];

const normalizarPlaca = (str) => String(str || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
const isStatusAtivo = (status) => String(status || 'Ativo').trim().toUpperCase() === 'ATIVO';

const normalizarTexto = (str) => {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
};

const gerarRequestIdSeguro = () => {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `comb_${crypto.randomUUID()}`;
    }
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `comb_${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
  } catch {
    // Fallback para navegadores antigos / contexto HTTP sem WebCrypto
  }
  return `comb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 11)}_${Math.random().toString(36).slice(2, 11)}`;
};

const FormularioRequisicao = ({ onAdd, onClose, tipo = 'carro', requisicaoParaEditar = null }) => {
  const isEdicao = Boolean(requisicaoParaEditar);
  const statusEdicao = (requisicaoParaEditar?.status || '').toUpperCase().trim();
  const isFinalizada = isEdicao && (
    statusEdicao === 'ABASTECIDA' ||
    statusEdicao === 'CONCLUÍDO' ||
    statusEdicao === 'CONCLUIDO' ||
    statusEdicao === 'CANCELADA' ||
    statusEdicao === 'CANCELADO'
  );

  const tipoEfetivo = requisicaoParaEditar
    ? (
        requisicaoParaEditar.tipo === 'granja' ||
        Boolean(requisicaoParaEditar.granja) ||
        requisicaoParaEditar.modalidadeEntrega === 'CAROTE' ||
        isCentroCustoGerador(requisicaoParaEditar.veiculo)
        ? 'granja'
        : 'carro'
      )
    : tipo;

  const getNowLocal = () => {
    const tzOffset = (new Date()).getTimezoneOffset() * 60000;
    const localISOTime = (new Date(Date.now() - tzOffset)).toISOString().slice(0, 16);
    return localISOTime;
  };

  // Identificação do Usuário Logado Criador
  const currentUser = useMemo(() => {
    try {
      const saved = localStorage.getItem('almoxarifado_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  }, []);

  const nomeCriador = currentUser?.nome || currentUser?.username || 'Almoxarifado';

  const [formData, setFormData] = useState(() => {
    if (requisicaoParaEditar) {
      let dataFormatada = getNowLocal();
      const rawData = requisicaoParaEditar.data || requisicaoParaEditar.data_hora;
      if (rawData) {
        if (rawData.length >= 16) {
          dataFormatada = rawData.slice(0, 16).replace(' ', 'T');
        } else {
          dataFormatada = rawData;
        }
      }

      return {
        numeroRequisicao: String(requisicaoParaEditar.numeroRequisicao || ''),
        data: dataFormatada,
        requisitante: requisicaoParaEditar.requisitante || requisicaoParaEditar.motorista || '',
        emitente: requisicaoParaEditar.emitente || nomeCriador,
        veiculo: requisicaoParaEditar.veiculo || requisicaoParaEditar.placa || '',
        fornecedor: requisicaoParaEditar.fornecedor || requisicaoParaEditar.tanque_origem || 'ORIENTE',
        combustivel: requisicaoParaEditar.combustivel || requisicaoParaEditar.tipo_combustivel || 'DIESEL',
        lote_origem_id: requisicaoParaEditar.lote_origem_id || '',
        observacao: requisicaoParaEditar.observacao || ''
      };
    }

    return {
      numeroRequisicao: '',
      data: getNowLocal(),
      requisitante: '',
      emitente: nomeCriador,
      veiculo: '',
      fornecedor: 'ORIENTE',
      combustivel: 'DIESEL',
      lote_origem_id: '',
      observacao: ''
    };
  });

  const [modalidadeEntrega, setModalidadeEntrega] = useState(() => {
    if (requisicaoParaEditar?.modalidadeEntrega) return requisicaoParaEditar.modalidadeEntrega;
    const forn = (requisicaoParaEditar?.fornecedor || '').toUpperCase();
    if (tipoEfetivo === 'granja') {
      if (forn === 'P YAMAVES' || forn === 'ALMOXARIFADO') return 'CAROTE';
      return 'COMBOIO';
    }
    return 'POSTO_DIRETO';
  });

  const [granjaDestino, setGranjaDestino] = useState(() => {
    if (requisicaoParaEditar?.granja) return requisicaoParaEditar.granja;
    const v = (requisicaoParaEditar?.veiculo || '').toUpperCase().trim();
    if (GRANJAS_PADRAO.includes(v)) return v;
    return '';
  });

  const [equipamentoAlvo, setEquipamentoAlvo] = useState(() => {
    if (requisicaoParaEditar?.equipamento_codigo) return requisicaoParaEditar.equipamento_codigo;
    const v = (requisicaoParaEditar?.veiculo || '').toUpperCase().trim();
    if (v && !GRANJAS_PADRAO.includes(v) && tipoEfetivo === 'granja') return v;
    return '';
  });

  const [veiculos, setVeiculos] = useState([]);
  const [geradores, setGeradores] = useState([]);
  const [categoriaDestino, setCategoriaDestino] = useState(() => {
    if (requisicaoParaEditar?.categoriaDestino) return requisicaoParaEditar.categoriaDestino;
    if (requisicaoParaEditar?.isFrotaPropria === false) return 'OUTROS';
    return 'VEICULO_FROTA';
  }); // 'VEICULO_FROTA' | 'MAQUINA_FROTA' | 'GERADOR' | 'OUTROS'
  const [caminhoes, setCaminhoes] = useState([]);
  const [estoquesSecundarios, setEstoquesSecundarios] = useState([]);
  const [lotesDisponiveis, setLotesDisponiveis] = useState([]);
  const [loadingEstoque, setLoadingEstoque] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [erroServidor, setErroServidor] = useState('');
  const [mostrarCancelamento, setMostrarCancelamento] = useState(false);
  const [motivoCancelamento, setMotivoCancelamento] = useState('');
  const [erroCancelamento, setErroCancelamento] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);
  const submittingRef = useRef(false);
  const requestIdRef = useRef(isEdicao ? null : gerarRequestIdSeguro());

  useEffect(() => {
    requestIdRef.current = isEdicao ? null : gerarRequestIdSeguro();
  }, [isEdicao, tipoEfetivo, requisicaoParaEditar]);

  // Lista de Colaboradores e Clientes vindos de fornecedores_omie (filtrados estritamente para pessoas físicas)
  const [colaboradores, setColaboradores] = useState([]);
  const [loadingColaboradores, setLoadingColaboradores] = useState(false);
  const [buscaColaborador, setBuscaColaborador] = useState('');
  const [colaboradorSelecionado, setColaboradorSelecionado] = useState(null);
  const [dropdownAberto, setDropdownAberto] = useState(false);

  useEffect(() => {
    const fetchColaboradores = async () => {
      setLoadingColaboradores(true);
      try {
        const res = await fetch('/api/fornecedores');
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            // Filtra ESTRITAMENTE Pessoas Físicas (CPF de 11 dígitos), descartando CNPJs/empresas e MEIs
            const apenasPessoasFisicas = data.filter(c => {
              const docLimpo = (c.cnpj_cpf || '').replace(/\D/g, '');
              if (docLimpo.length === 14) return false; // Descarta CNPJs com 14 dígitos (empresas / MEIs)
              return c.pessoa_fisica === 'S' || docLimpo.length === 11;
            }).map(c => {
              // Sanitiza nome removendo qualquer prefixo numérico de MEI ou código
              const nomeLimpo = (c.razao_social || '').replace(/^[\d\.\-\/\s]+\s+/, '').trim();
              return {
                ...c,
                razao_social: nomeLimpo,
                cpfFormatado: c.cnpj_cpf || '',
                cpfDigitos: (c.cnpj_cpf || '').replace(/\D/g, '')
              };
            });

            // Ordena alfabeticamente pela razão social
            const ordenados = apenasPessoasFisicas.sort((a, b) => (a.razao_social || '').localeCompare(b.razao_social || ''));
            setColaboradores(ordenados);
          }
        }
      } catch (err) {
        console.error('Erro ao buscar colaboradores da Omie:', err);
      } finally {
        setLoadingColaboradores(false);
      }
    };
    fetchColaboradores();
  }, []);

  // Sincroniza o colaborador selecionado ao abrir modo de edição ou se requisitante já estiver preenchido
  useEffect(() => {
    if (formData.requisitante && colaboradores.length > 0 && !colaboradorSelecionado) {
      const match = colaboradores.find(c => {
        const n1 = normalizarTexto(c.razao_social);
        const n2 = normalizarTexto(formData.requisitante);
        return n1 === n2;
      });
      if (match) {
        setColaboradorSelecionado(match);
      }
    }
  }, [formData.requisitante, colaboradores, colaboradorSelecionado]);

  // Busca o próximo número de requisição automaticamente (apenas no modo cadastro)
  useEffect(() => {
    if (isEdicao) return;
    let cancelado = false;
    fetch(`/api/combustivel?_t=${Date.now()}`)
      .then(res => res.json())
      .then(data => {
        if (cancelado || !Array.isArray(data)) return;
        const numeros = data.map(req => parseInt(req.numeroRequisicao) || 0);
        const proximo = numeros.length > 0 ? Math.max(...numeros) + 1 : 1;
        setFormData(prev => (
          prev.numeroRequisicao
            ? prev
            : { ...prev, numeroRequisicao: proximo.toString() }
        ));
      })
      .catch(err => console.error('Erro ao buscar o próximo número de requisição:', err));
    return () => {
      cancelado = true;
    };
  }, [isEdicao]);

  useEffect(() => {
    fetch(`/api/veiculos`)
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) setVeiculos(data);
      })
      .catch(err => console.error(err));

    fetch(`/api/geradores`)
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) setGeradores(data);
      })
      .catch(err => console.error(err));
  }, []);

  useEffect(() => {
    const fetchEstoqueSecundario = async () => {
      setLoadingEstoque(true);
      try {
        const [resEntradas, resSaidas] = await Promise.all([
          fetch(`/api/combustivel/entradas`),
          fetch(`/api/combustivel`)
        ]);
        const dataEntradas = await resEntradas.json();
        const dataSaidas = await resSaidas.json();

        const controle = {};
        const postosFixos = ['P YAMAVES', 'ORIENTE', 'ALMOXARIFADO'];
        
        dataEntradas.forEach(ent => {
          const posto = ent.estoque;
          if (posto && !postosFixos.includes(posto.toUpperCase())) {
            if (ent.produto === 'DIESEL') {
              if (!controle[posto]) controle[posto] = 0;
              controle[posto] += parseFloat(ent.quantidade) || 0;
            }
          }
        });

        dataSaidas.forEach(sai => {
          const posto = sai.fornecedor;
          if ((sai.status === 'CONCLUÍDO' || sai.status === 'ABASTECIDA') && posto && !postosFixos.includes(posto.toUpperCase()) && controle[posto] !== undefined) {
            if (sai.combustivel === 'DIESEL') {
              controle[posto] -= parseFloat(sai.qtde) || 0;
            }
          }
        });

        const disponiveis = Object.keys(controle).filter(p => controle[p] > 0);
        setEstoquesSecundarios(disponiveis);
        setCaminhoes(disponiveis);
        
        if (!isEdicao) {
          if (tipoEfetivo === 'granja') {
            if (disponiveis.length > 0) {
              setModalidadeEntrega(prevMod => prevMod === 'CAROTE' ? 'CAROTE' : 'COMBOIO');
              setFormData(prev => ({
                ...prev,
                fornecedor: prev.fornecedor === 'P YAMAVES' || prev.fornecedor === 'ALMOXARIFADO' ? prev.fornecedor : disponiveis[0]
              }));
            } else {
              // Sem caminhão comboio com saldo: habilita automaticamente Saída em Carote pelo Tanque Central
              setModalidadeEntrega('CAROTE');
              setFormData(prev => ({ ...prev, fornecedor: 'P YAMAVES' }));
            }
          }
        }
      } catch (error) {
        console.error(error);
      } finally {
        setLoadingEstoque(false);
      }
    };
    fetchEstoqueSecundario();
  }, [tipoEfetivo, isEdicao]);

  const isPostoOriente = (formData.fornecedor || '').toUpperCase().includes('ORIENTE');

  // Lote atualmente selecionado (ou o primeiro com saldo)
  const selectedLote = useMemo(() => {
    if (isPostoOriente || lotesDisponiveis.length === 0) return null;
    return lotesDisponiveis.find(l => String(l.id) === String(formData.lote_origem_id)) || lotesDisponiveis[0];
  }, [isPostoOriente, lotesDisponiveis, formData.lote_origem_id]);

  useEffect(() => {
    const fetchLotes = async () => {
      if (!formData.fornecedor || !formData.combustivel || formData.fornecedor === 'ORIENTE') {
        setLotesDisponiveis([]);
        setFormData(prev => ({ ...prev, lote_origem_id: '' }));
        return;
      }
      try {
        const res = await fetch(`/api/combustivel/lotes-disponiveis?estoque=${encodeURIComponent(formData.fornecedor)}&produto=${encodeURIComponent(formData.combustivel)}`);
        if (res.ok) {
          const data = await res.json();
          setLotesDisponiveis(data);
          if (data.length > 0) {
            setFormData(prev => {
              const existe = data.some(l => String(l.id) === String(prev.lote_origem_id));
              return { ...prev, lote_origem_id: existe ? prev.lote_origem_id : data[0].id };
            });
          } else {
            setFormData(prev => ({ ...prev, lote_origem_id: '' }));
          }
        }
      } catch (err) {
        console.error('Erro ao buscar lotes:', err);
      }
    };
    fetchLotes();
  }, [formData.fornecedor, formData.combustivel]);

  // Sugestões inteligentes de colaboradores da Omie filtradas dinamicamente por Nome ou dígitos do CPF
  const colaboradoresSugeridos = useMemo(() => {
    const termo = buscaColaborador.trim();
    if (!termo || !Array.isArray(colaboradores) || colaboradores.length === 0) return [];

    const termoDigitos = termo.replace(/\D/g, '');
    const termoTexto = normalizarTexto(termo);

    return colaboradores.filter(c => {
      // 1. Busca por CPF (com ou sem pontuação: ex 027089, 27089 ou 027.089)
      if (termoDigitos && termoDigitos.length >= 2) {
        if (c.cpfDigitos && c.cpfDigitos.includes(termoDigitos)) return true;
      }

      // 2. Busca por Nome (sem acentos)
      if (termoTexto && termoTexto.length >= 2) {
        const nomeNorm = normalizarTexto(c.razao_social);
        if (nomeNorm.includes(termoTexto)) return true;
      }

      return false;
    }).slice(0, 8);
  }, [buscaColaborador, colaboradores]);

  const sanitizarNomeMotoristaManual = (str) => {
    if (!str) return '';
    return String(str).trim().replace(/\s+/g, ' ').toUpperCase();
  };

  const handleSelecionarColaborador = (colab) => {
    setFormData(prev => ({
      ...prev,
      requisitante: colab.razao_social
    }));
    setColaboradorSelecionado(colab);
    setBuscaColaborador('');
    setDropdownAberto(false);
  };

  const handleSelecionarMotoristaManual = (nomeBruto) => {
    const nomeLimpo = sanitizarNomeMotoristaManual(nomeBruto !== undefined ? nomeBruto : buscaColaborador);
    if (!nomeLimpo) return;

    // Se o nome digitado coincidir exatamente com um colaborador da Omie, preserva o vínculo oficial
    const matchExatoOmie = colaboradores.find(c => normalizarTexto(c.razao_social) === normalizarTexto(nomeLimpo));
    if (matchExatoOmie) {
      handleSelecionarColaborador(matchExatoOmie);
      return;
    }

    setFormData(prev => ({
      ...prev,
      requisitante: nomeLimpo
    }));
    setColaboradorSelecionado(null);
    setBuscaColaborador('');
    setDropdownAberto(false);
  };

  const handleLimparColaborador = () => {
    setFormData(prev => ({
      ...prev,
      requisitante: ''
    }));
    setColaboradorSelecionado(null);
    setBuscaColaborador('');
    setDropdownAberto(true);
  };

  const handleChange = (e) => {
    const { name, value, type } = e.target;
    setErroServidor('');
    const preservarCaixa = type === 'number' || type === 'date' || type === 'time' || type === 'datetime-local' || name === 'observacao';
    const finalValue = (typeof value === 'string' && !preservarCaixa) ? value.toUpperCase() : value;
    
    setFormData(prev => {
      const updated = { ...prev, [name]: finalValue };
      if (name === 'combustivel') {
        if (finalValue === 'ARLA REDUX' && (prev.fornecedor === 'P YAMAVES' || prev.fornecedor === 'ORIENTE' || !prev.fornecedor)) {
          updated.fornecedor = 'ALMOXARIFADO';
        } else if (finalValue === 'DIESEL' && prev.fornecedor === 'ALMOXARIFADO') {
          updated.fornecedor = 'P YAMAVES';
        }
      }
      return updated;
    });
  };

  // Separação estrita dos equipamentos ATIVOS cadastrados no @CadastroVeiculos e Geradores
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

  // Em modo edição, sincroniza a aba categoriaDestino com o veículo salvo quando não havia categoriaDestino explícita
  useEffect(() => {
    if (!isEdicao || !requisicaoParaEditar?.veiculo) return;
    if (requisicaoParaEditar.categoriaDestino) return;
    if (requisicaoParaEditar.isFrotaPropria === false) {
      setCategoriaDestino('OUTROS');
      return;
    }
    const alvoNorm = normalizarPlaca(requisicaoParaEditar.veiculo);
    if (!alvoNorm) return;

    if (veiculosRodoviariosAtivos.some(v => normalizarPlaca(v.placa) === alvoNorm)) {
      setCategoriaDestino('VEICULO_FROTA');
    } else if (maquinasTratoresAtivos.some(v => normalizarPlaca(v.placa) === alvoNorm)) {
      setCategoriaDestino('MAQUINA_FROTA');
    } else if (
      geradoresAtivos.some(g => normalizarPlaca(g.codigo || g.granja || g.nome) === alvoNorm) ||
      isCentroCustoGerador(requisicaoParaEditar.veiculo, geradoresAtivos)
    ) {
      setCategoriaDestino('GERADOR');
    } else if (veiculos.length > 0) {
      setCategoriaDestino('OUTROS');
    }
  }, [isEdicao, requisicaoParaEditar, veiculosRodoviariosAtivos, maquinasTratoresAtivos, geradoresAtivos, veiculos.length]);

  // Lista unificada de Equipamentos de Granja: Geradores (GGE) + Tratores/Máquinas (TRA / MAQUINA) ativos
  const equipamentosGranja = useMemo(() => {
    const lista = [];
    (geradoresAtivos || []).forEach(g => {
      const codGGE = normalizarCodigoGGE(g.codigo) || g.codigo || g.nome || g.granja;
      const granjaRef = (g.granja || '').toUpperCase().trim();
      lista.push({
        id: `GGE_${g.id || codGGE}`,
        codigo: codGGE,
        tipo: 'GGE',
        granja: granjaRef,
        label: `${codGGE}${granjaRef ? ` - ${granjaRef}` : ''}${g.marca ? ` (${g.marca})` : ''}`
      });
    });

    (maquinasTratoresAtivos || []).forEach(v => {
      if (v.placa) {
        const placaUpper = String(v.placa).toUpperCase().trim();
        const granjaRef = (v.granjaAlocacao || '').toUpperCase().trim();
        lista.push({
          id: `TRA_${v.id || placaUpper}`,
          codigo: placaUpper,
          tipo: 'TRA',
          granja: granjaRef,
          label: `${placaUpper}${v.modelo ? ` - ${v.modelo}` : ''}${granjaRef ? ` (${granjaRef})` : ''}`
        });
      }
    });

    return lista;
  }, [geradoresAtivos, maquinasTratoresAtivos]);

  const handleTrocarModalidade = (novaModalidade) => {
    if (isFinalizada) return;
    setModalidadeEntrega(novaModalidade);
    if (novaModalidade === 'CAROTE') {
      setFormData(prev => ({
        ...prev,
        fornecedor: ['P YAMAVES', 'ALMOXARIFADO'].includes((prev.fornecedor || '').toUpperCase()) ? prev.fornecedor : 'P YAMAVES'
      }));
    } else if (novaModalidade === 'COMBOIO') {
      setFormData(prev => ({
        ...prev,
        fornecedor: caminhoes.length > 0 ? caminhoes[0] : ''
      }));
    }
  };

  const handleGranjaChange = (novaGranja) => {
    setGranjaDestino(novaGranja);
    setFormData(prev => ({
      ...prev,
      veiculo: equipamentoAlvo || novaGranja
    }));
  };

  const handleEquipamentoGranjaChange = (novoEquip) => {
    setEquipamentoAlvo(novoEquip);
    const eqInfo = equipamentosGranja.find(eq => eq.codigo === novoEquip);
    let granjaEfetiva = granjaDestino;
    if (eqInfo && eqInfo.granja && !granjaDestino) {
      granjaEfetiva = eqInfo.granja;
      setGranjaDestino(eqInfo.granja);
    }
    setFormData(prev => ({
      ...prev,
      veiculo: novoEquip || granjaEfetiva
    }));
  };

  const handleCancelarRequisicao = async () => {
    if (!isEdicao || isFinalizada || isCancelling) return;
    const motivoLimpo = motivoCancelamento.trim();
    if (!motivoLimpo) {
      setErroCancelamento('Informe uma justificativa obrigatória para cancelar esta requisição.');
      return;
    }

    setErroCancelamento('');
    setIsCancelling(true);
    try {
      const identificador = requisicaoParaEditar.id || requisicaoParaEditar.numeroRequisicao;
      const response = await fetch(`/api/combustivel/cancelar/${encodeURIComponent(identificador)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          motivoCancelamento: motivoLimpo,
          usuarioCancelamento: nomeCriador,
          usuarioCancelamentoId: currentUser?.id || null
        })
      });
      const result = await response.json();
      if (response.ok) {
        if (onAdd) onAdd(result.requisicao);
        if (onClose) onClose();
      } else {
        setErroCancelamento(result.message || 'Não foi possível cancelar a requisição.');
      }
    } catch (err) {
      console.error('Erro ao cancelar requisição:', err);
      setErroCancelamento('Erro de comunicação com o servidor ao cancelar requisição.');
    } finally {
      setIsCancelling(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting || submittingRef.current) return;
    setErroServidor('');
    if (isFinalizada) {
      alert('Esta requisição já foi finalizada ou abastecida e não pode ser alterada.');
      return;
    }

    const numReqLimpo = String(formData.numeroRequisicao || '').trim();
    if (!numReqLimpo) {
      setErroServidor('Informe o número da requisição.');
      return;
    }

    let requisitanteFinal = (formData.requisitante || '').trim();
    let colabFinal = colaboradorSelecionado;

    // Se o usuário digitou o nome no campo de busca mas clicou direto em Salvar sem clicar no dropdown
    if (!requisitanteFinal && buscaColaborador.trim()) {
      const digitadoLimpo = sanitizarNomeMotoristaManual(buscaColaborador);
      const matchOmie = colaboradores.find(c => normalizarTexto(c.razao_social) === normalizarTexto(digitadoLimpo));
      if (matchOmie) {
        requisitanteFinal = matchOmie.razao_social;
        colabFinal = matchOmie;
        setColaboradorSelecionado(matchOmie);
      } else {
        requisitanteFinal = digitadoLimpo;
        colabFinal = null;
        setColaboradorSelecionado(null);
      }
      setFormData(prev => ({ ...prev, requisitante: requisitanteFinal }));
      setBuscaColaborador('');
      setDropdownAberto(false);
    }

    if (!requisitanteFinal) {
      setErroServidor('Por favor, selecione o motorista da lista da Omie ou digite o nome do motorista.');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      const valorUnitario = (!isPostoOriente && selectedLote && selectedLote.valorUn) ? selectedLote.valorUn : '';

      const endpoint = isEdicao 
        ? `/api/combustivel/requisicao/${requisicaoParaEditar.id || requisicaoParaEditar.numeroRequisicao}`
        : `/api/combustivel/requisicao`;
      const method = isEdicao ? 'PUT' : 'POST';

      const categoriaDestinoFinal = tipoEfetivo === 'granja' ? 'GERADOR' : categoriaDestino;
      const isFrotaPropriaFinal = tipoEfetivo === 'granja' ? true : (categoriaDestino !== 'OUTROS');

      // Se selecionado manualmente (colabFinal === null), limpa motorista_codigo_omie e motorista_cpf para null
      const codigoOmieFinal = colabFinal
        ? (colabFinal.codigo || colabFinal.codigo_cliente_omie || null)
        : null;
      const cpfOmieFinal = colabFinal
        ? (colabFinal.cpfFormatado || colabFinal.cnpj_cpf || null)
        : null;

      if (!isEdicao && !requestIdRef.current) {
        requestIdRef.current = gerarRequestIdSeguro();
      }

      const payload = {
        ...formData,
        numeroRequisicao: numReqLimpo,
        observacao: (formData.observacao || '').trim(),
        ...(!isEdicao ? { request_id: requestIdRef.current } : {}),
        requisitante: requisitanteFinal,
        tipo: tipoEfetivo,
        categoriaDestino: categoriaDestinoFinal,
        isFrotaPropria: isFrotaPropriaFinal,
        modalidadeEntrega: tipoEfetivo === 'granja' ? modalidadeEntrega : (formData.modalidadeEntrega || 'POSTO_DIRETO'),
        ...(tipoEfetivo === 'granja' ? {
          granja: granjaDestino || null,
          equipamento_codigo: equipamentoAlvo || null,
          veiculo: equipamentoAlvo || granjaDestino || formData.veiculo
        } : {}),
        lote_origem_id: isPostoOriente ? null : (formData.lote_origem_id || (selectedLote?.id ?? null)),
        valorUnitario: valorUnitario,
        valor_litro: valorUnitario,
        emitente: formData.emitente || nomeCriador,
        motorista: requisitanteFinal,
        motorista_codigo_omie: codigoOmieFinal,
        motorista_cpf: cpfOmieFinal,
        ...(isEdicao ? {
          atualizado_por: nomeCriador,
          atualizado_por_id: currentUser?.id || null,
          data_atualizacao: new Date().toISOString()
        } : {
          criado_por: nomeCriador,
          criado_por_id: currentUser?.id || null,
          criado_por_username: currentUser?.username || null,
          criado_por_role: currentUser?.role || 'almoxarifado',
          data_criacao: new Date().toISOString()
        })
      };

      const response = await fetch(endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      
      const result = await response.json();
      
      if (response.ok) {
        if (!isEdicao) {
          requestIdRef.current = gerarRequestIdSeguro();
        }
        if (onAdd) {
          onAdd(result.requisicao);
        }
        if (onClose) onClose();
      } else {
        submittingRef.current = false;
        setIsSubmitting(false);
        setErroServidor(result.message || 'Erro ao processar requisição');
      }
    } catch (error) {
      submittingRef.current = false;
      setIsSubmitting(false);
      console.error(error);
      setErroServidor('Erro na comunicação com o servidor');
    }
  };

  return (
    <div className={styles.overlay}>
      <div className={styles.modalCard}>
        {onClose && (
          <button type="button" onClick={onClose} className={styles.closeButton}>
            <X size={24} />
          </button>
        )}

        <h2 className={styles.cardTitle}>
          {isEdicao ? (
            <>
              <Edit2 size={20} className={styles.logoIcon} />
              Editar Requisição #{formData.numeroRequisicao}
            </>
          ) : (
            <>
              <FileText size={20} className={styles.logoIcon} />
              Nova Requisição
            </>
          )}
        </h2>

        {isFinalizada && (
          <div className={styles.alertWarning} style={{ backgroundColor: 'rgba(239, 68, 68, 0.12)', color: 'var(--cor-erro)', border: '1px solid rgba(239, 68, 68, 0.35)' }}>
            Trava de Segurança: Esta requisição já foi abastecida/concluída. Seu motorista e dados originais estão congelados para auditoria.
          </div>
        )}

        {tipoEfetivo === 'granja' && modalidadeEntrega === 'COMBOIO' && caminhoes.length === 0 && !loadingEstoque && (
          <div className={styles.alertWarning}>
            Nenhum caminhão comboio possui combustível no momento. Use a opção <strong>Saída em Carote</strong> ou realize uma transferência na tela de Estoque.
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {erroServidor && (
            <div className={styles.errorBanner}>
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <span>{erroServidor}</span>
            </div>
          )}

          <div className={styles.formGroup}>
            <label className={styles.label}>Nº da Requisição</label>
            <input 
              type="text" 
              name="numeroRequisicao"
              value={formData.numeroRequisicao}
              onChange={handleChange}
              className={styles.input}
              placeholder="Digite o número da requisição"
              required
              disabled={isFinalizada}
            />
          </div>

          <div className={styles.formGroup}>
            <label className={styles.label}>Data e Hora</label>
            <input 
              type="datetime-local" 
              name="data"
              value={formData.data}
              onChange={handleChange}
              className={styles.input}
              required
              disabled={isFinalizada}
            />
          </div>

          <div className={styles.formGroup}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
              <label className={styles.label} style={{ margin: 0 }}>Emitente / Responsável</label>
              <span style={{ fontSize: '0.72rem', color: 'var(--cor-texto-secundario)', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}>
                <Lock size={12} color="var(--cor-destaque)" /> Login ativo ({nomeCriador})
              </span>
            </div>
            <input 
              type="text" 
              name="emitente"
              value={formData.emitente}
              onChange={handleChange}
              className={styles.input}
              required
              disabled={isFinalizada}
            />
          </div>

          <div className={styles.formGroup}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
              <label className={styles.label} style={{ margin: 0 }}>
                Motorista / Requisitante (Omie ou Manual)
              </label>
              {loadingColaboradores && (
                <span style={{ fontSize: '0.72rem', color: 'var(--cor-texto-secundario)' }}>
                  Carregando colaboradores...
                </span>
              )}
            </div>

            {formData.requisitante ? (
              <div>
                <div className={styles.cardSelecionado}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    {colaboradorSelecionado ? (
                      <UserCheck size={20} color="var(--cor-sucesso)" style={{ flexShrink: 0 }} />
                    ) : (
                      <User size={20} color="var(--cor-destaque)" style={{ flexShrink: 0 }} />
                    )}
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--cor-texto-principal)' }}>
                        {formData.requisitante}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--cor-texto-secundario)' }}>
                        {colaboradorSelecionado
                          ? (colaboradorSelecionado.cpfFormatado ? `CPF: ${colaboradorSelecionado.cpfFormatado} (Cadastro Omie)` : 'Colaborador oficial da Omie')
                          : 'Motorista informado manualmente (Não cadastrado na Omie)'}
                      </div>
                    </div>
                  </div>
                  {!isFinalizada && (
                    <button
                      type="button"
                      onClick={handleLimparColaborador}
                      className={styles.btnTrocarColaborador}
                      title="Trocar motorista / colaborador"
                    >
                      Trocar
                    </button>
                  )}
                </div>

                {!colaboradorSelecionado && (
                  <div style={{
                    marginTop: '6px',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    fontSize: '0.74rem',
                    lineHeight: '1.35',
                    backgroundColor: formData.requisitante.trim().split(/\s+/).length < 2
                      ? 'rgba(245, 158, 11, 0.12)'
                      : 'var(--cor-fundo-sutil)',
                    border: formData.requisitante.trim().split(/\s+/).length < 2
                      ? '1px solid rgba(245, 158, 11, 0.35)'
                      : '1px solid var(--cor-borda-cartao)',
                    color: formData.requisitante.trim().split(/\s+/).length < 2
                      ? '#d97706'
                      : 'var(--cor-texto-secundario)'
                  }}>
                    <strong>Recomendação (Posto Oriente):</strong> Informe <strong>Nome e Sobrenome</strong> (ex.: JOÃO SILVA) para que a requisição vincule automaticamente no painel do motorista.
                  </div>
                )}
              </div>
            ) : (
              <div style={{ position: 'relative' }}>
                <div className={styles.searchWrapper}>
                  <Search size={16} className={styles.searchIcon} />
                  <input 
                    type="text" 
                    value={buscaColaborador}
                    onChange={(e) => {
                      setBuscaColaborador(e.target.value);
                      setDropdownAberto(true);
                    }}
                    onFocus={() => setDropdownAberto(true)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && buscaColaborador.trim().length >= 2) {
                        e.preventDefault();
                        handleSelecionarMotoristaManual(buscaColaborador);
                      }
                    }}
                    className={styles.inputSearch}
                    placeholder="Digite o nome ou CPF (ex: 027089 ou José Silva)..."
                    disabled={isFinalizada}
                    autoComplete="off"
                  />
                  {buscaColaborador && (
                    <button
                      type="button"
                      onClick={() => setBuscaColaborador('')}
                      className={styles.btnClearSearch}
                      title="Limpar busca"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                {dropdownAberto && buscaColaborador.trim().length >= 2 && (
                  <ul className={styles.listaResultados}>
                    {colaboradoresSugeridos.map(c => (
                      <li 
                        key={c.codigo || c.cnpj_cpf} 
                        onClick={() => handleSelecionarColaborador(c)}
                      >
                        <div className={styles.resultItem}>
                          <span className={styles.resultName}>{c.razao_social}</span>
                        </div>
                        <span className={styles.resultCpf}>
                          CPF: {c.cpfFormatado || c.cnpj_cpf}
                        </span>
                      </li>
                    ))}

                    {colaboradoresSugeridos.length === 0 && (
                      <li style={{
                        cursor: 'default',
                        color: 'var(--cor-texto-secundario)',
                        fontSize: '0.78rem',
                        borderBottom: '1px solid var(--cor-borda-cartao)'
                      }}>
                        Nenhum colaborador encontrado na Omie com esse nome ou CPF.
                      </li>
                    )}

                    <li
                      onClick={() => handleSelecionarMotoristaManual(buscaColaborador)}
                      style={{
                        backgroundColor: 'rgba(255, 107, 0, 0.08)',
                        border: '1px dashed var(--cor-destaque)',
                        marginTop: colaboradoresSugeridos.length > 0 ? '4px' : '0'
                      }}
                    >
                      <div className={styles.resultItem}>
                        <User size={14} color="var(--cor-destaque)" style={{ flexShrink: 0 }} />
                        <span className={styles.resultName} style={{ color: 'var(--cor-destaque)' }}>
                          Usar motorista não cadastrado na Omie: &quot;{sanitizarNomeMotoristaManual(buscaColaborador)}&quot;
                        </span>
                      </div>
                      <span className={styles.resultCpf} style={{ color: 'var(--cor-destaque)', fontWeight: 600 }}>
                        Manual (Enter)
                      </span>
                    </li>
                  </ul>
                )}
                
                <span style={{ fontSize: '0.72rem', color: 'var(--cor-texto-secundario)', marginTop: '4px', display: 'block' }}>
                  Busque pelo CPF/Nome na Omie ou digite o <strong>Nome e Sobrenome</strong> e clique na opção manual (ou pressione Enter).
                </span>
              </div>
            )}
          </div>

          {tipoEfetivo === 'granja' && (
            <div className={styles.formGroup}>
              <label className={styles.label}>Modo de Entrega na Granja</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <button
                  type="button"
                  disabled={isFinalizada}
                  onClick={() => handleTrocarModalidade('CAROTE')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: modalidadeEntrega === 'CAROTE' ? '2px solid var(--cor-destaque)' : '1px solid var(--cor-borda-cartao)',
                    backgroundColor: modalidadeEntrega === 'CAROTE' ? 'rgba(255, 107, 0, 0.12)' : 'var(--cor-fundo-principal)',
                    color: modalidadeEntrega === 'CAROTE' ? 'var(--cor-destaque)' : 'var(--cor-texto-principal)',
                    fontWeight: 600,
                    fontSize: '0.85rem',
                    cursor: isFinalizada ? 'not-allowed' : 'pointer'
                  }}
                >
                  <Package size={16} /> Saída em Carote
                </button>
                <button
                  type="button"
                  disabled={isFinalizada}
                  onClick={() => handleTrocarModalidade('COMBOIO')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: modalidadeEntrega === 'COMBOIO' ? '2px solid var(--cor-destaque)' : '1px solid var(--cor-borda-cartao)',
                    backgroundColor: modalidadeEntrega === 'COMBOIO' ? 'rgba(255, 107, 0, 0.12)' : 'var(--cor-fundo-principal)',
                    color: modalidadeEntrega === 'COMBOIO' ? 'var(--cor-destaque)' : 'var(--cor-texto-principal)',
                    fontWeight: 600,
                    fontSize: '0.85rem',
                    cursor: isFinalizada ? 'not-allowed' : 'pointer'
                  }}
                >
                  <Truck size={16} /> Caminhão Comboio
                </button>
              </div>
            </div>
          )}

          <div className={styles.formGroup}>
            <label className={styles.label}>{tipoEfetivo === 'granja' ? 'Granja de Destino' : 'Tipo de Destino & Equipamento'}</label>
            {tipoEfetivo === 'carro' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '6px' }}>
                  {[
                    { id: 'VEICULO_FROTA', label: 'Veículo da Frota' },
                    { id: 'MAQUINA_FROTA', label: 'Máquina / Trator' },
                    { id: 'GERADOR', label: 'Gerador (GGE)' },
                    { id: 'OUTROS', label: 'Carro de Fora / Outros' }
                  ].map(op => {
                    const ativo = categoriaDestino === op.id;
                    return (
                      <button
                        key={op.id}
                        type="button"
                        disabled={isFinalizada}
                        onClick={() => {
                          if (categoriaDestino !== op.id) {
                            setCategoriaDestino(op.id);
                            setFormData(prev => ({ ...prev, veiculo: '' }));
                          }
                        }}
                        style={{
                          padding: '7px 10px',
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          borderRadius: '6px',
                          cursor: isFinalizada ? 'not-allowed' : 'pointer',
                          border: ativo ? '1.5px solid var(--cor-destaque)' : '1px solid var(--cor-borda-cartao)',
                          backgroundColor: ativo ? 'rgba(255, 107, 0, 0.14)' : 'var(--cor-fundo-principal)',
                          color: ativo ? 'var(--cor-destaque)' : 'var(--cor-texto-secundario)',
                          textAlign: 'center',
                          transition: 'all 0.15s'
                        }}
                      >
                        {op.label}
                      </button>
                    );
                  })}
                </div>

                {categoriaDestino === 'VEICULO_FROTA' && (
                  <select
                    name="veiculo"
                    value={formData.veiculo}
                    onChange={handleChange}
                    className={styles.select}
                    required
                    disabled={isFinalizada}
                  >
                    <option value="">Selecione o Veículo Ativo da Frota ({veiculosRodoviariosAtivos.length})...</option>
                    {formData.veiculo && !veiculosRodoviariosAtivos.some(v => v.placa === formData.veiculo) && (
                      <option value={formData.veiculo}>{formData.veiculo} (Registro Histórico)</option>
                    )}
                    {veiculosRodoviariosAtivos.map(v => (
                      <option key={v.placa} value={v.placa}>
                        {v.placa}{v.modelo ? ` - ${v.modelo}` : ''}{v.marca ? ` (${v.marca})` : ''}
                      </option>
                    ))}
                  </select>
                )}

                {categoriaDestino === 'MAQUINA_FROTA' && (
                  <select
                    name="veiculo"
                    value={formData.veiculo}
                    onChange={handleChange}
                    className={styles.select}
                    required
                    disabled={isFinalizada}
                  >
                    <option value="">Selecione a Máquina / Trator Ativo ({maquinasTratoresAtivos.length})...</option>
                    {formData.veiculo && !maquinasTratoresAtivos.some(v => v.placa === formData.veiculo) && (
                      <option value={formData.veiculo}>{formData.veiculo} (Registro Histórico)</option>
                    )}
                    {maquinasTratoresAtivos.map(v => (
                      <option key={v.placa} value={v.placa}>
                        {v.placa}{v.modelo || v.subtipoMaquina ? ` - ${v.modelo || v.subtipoMaquina}` : ''}
                      </option>
                    ))}
                  </select>
                )}

                {categoriaDestino === 'GERADOR' && (
                  <select
                    name="veiculo"
                    value={formData.veiculo}
                    onChange={handleChange}
                    className={styles.select}
                    required
                    disabled={isFinalizada}
                  >
                    <option value="">Selecione o Gerador (GGE)...</option>
                    {geradoresAtivos.map(g => {
                      const cod = normalizarCodigoGGE(g.codigo) || g.codigo || g.granja;
                      const label = `${cod}${g.granja && g.granja !== cod ? ` - ${g.granja}` : ''}`;
                      return <option key={g.id || cod} value={cod}>{label}</option>;
                    })}
                  </select>
                )}

                {categoriaDestino === 'OUTROS' && (
                  <>
                    <input
                      type="text"
                      name="veiculo"
                      value={formData.veiculo}
                      onChange={handleChange}
                      className={styles.input}
                      placeholder="Digite o carro de fora, terceiro ou equipamento..."
                      required
                      disabled={isFinalizada}
                    />
                    <span style={{ fontSize: '0.72rem', color: 'var(--cor-texto-secundario)' }}>
                      Carro de fora, terceiro ou ferramenta: dispensa KM e não altera o painel de revisão da frota.
                    </span>
                  </>
                )}
              </div>
            ) : (
              <>
                <select 
                  name="granjaDestino"
                  value={granjaDestino}
                  onChange={(e) => handleGranjaChange(e.target.value)}
                  className={styles.select}
                  required={!equipamentoAlvo}
                  disabled={isFinalizada}
                >
                  <option value="">Selecione a Granja...</option>
                  {GRANJAS_PADRAO.map(g => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>

                <div style={{ marginTop: '10px' }}>
                  <label className={styles.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>Equipamento Destino (Gerador GGE ou Trator TRA)</span>
                    <span style={{ fontSize: '0.72rem', fontWeight: 500, color: 'var(--cor-texto-secundario)' }}>
                      Recomendado
                    </span>
                  </label>
                  <select
                    name="equipamentoAlvo"
                    value={equipamentoAlvo}
                    onChange={(e) => handleEquipamentoGranjaChange(e.target.value)}
                    className={styles.select}
                    disabled={isFinalizada}
                  >
                    <option value="">Geral da Granja (Sem equipamento específico)</option>
                    {equipamentosGranja.some(eq => eq.tipo === 'GGE') && (
                      <optgroup label="Geradores (GGE)">
                        {equipamentosGranja.filter(eq => eq.tipo === 'GGE').map(eq => (
                          <option key={eq.id} value={eq.codigo}>{eq.label}</option>
                        ))}
                      </optgroup>
                    )}
                    {equipamentosGranja.some(eq => eq.tipo === 'TRA') && (
                      <optgroup label="Tratores e Máquinas (TRA)">
                        {equipamentosGranja.filter(eq => eq.tipo === 'TRA').map(eq => (
                          <option key={eq.id} value={eq.codigo}>{eq.label}</option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              </>
            )}
          </div>

          <div className={styles.formGroup}>
            <label className={styles.label}>
              {tipoEfetivo === 'granja'
                ? (modalidadeEntrega === 'CAROTE' ? 'Tanque de Origem (Saída em Carote)' : 'Caminhão Comboio (Fornecedor)')
                : 'Fornecedor'}
            </label>
            {(tipoEfetivo === 'carro' || modalidadeEntrega === 'CAROTE') ? (
              <select 
                name="fornecedor"
                value={formData.fornecedor}
                onChange={handleChange}
                className={styles.select}
                required
                disabled={isFinalizada}
              >
                <optgroup label="Tanques e Postos Padrão">
                  <option value="P YAMAVES">P YAMAVES</option>
                  <option value="ALMOXARIFADO">ALMOXARIFADO</option>
                  {tipoEfetivo === 'carro' && <option value="ORIENTE">ORIENTE</option>}
                </optgroup>
                {estoquesSecundarios.length > 0 && (
                  <optgroup label="Estoques Internos (Com Saldo)">
                    {estoquesSecundarios.map(e => <option key={e} value={e}>{e}</option>)}
                  </optgroup>
                )}
              </select>
            ) : (
              <select 
                name="fornecedor"
                value={formData.fornecedor}
                onChange={handleChange}
                className={styles.select}
                required
                disabled={caminhoes.length === 0 || loadingEstoque || isFinalizada}
              >
                {loadingEstoque ? (
                  <option value="">Carregando estoque...</option>
                ) : caminhoes.length === 0 ? (
                  <option value="">Nenhum caminhão disponível</option>
                ) : (
                  caminhoes.map(c => <option key={c} value={c}>{c}</option>)
                )}
              </select>
            )}
          </div>

          <div className={styles.formGroup}>
            <label className={styles.label}>Combustível</label>
            <select 
              name="combustivel"
              value={formData.combustivel}
              onChange={handleChange}
              className={styles.select}
              required
              disabled={isFinalizada}
            >
              <option value="DIESEL">DIESEL</option>
              <option value="GASOLINA">GASOLINA</option>
              <option value="ARLA REDUX">ARLA REDUX</option>
            </select>
          </div>

          {isPostoOriente ? (
            <div className={styles.formGroup}>
              <label className={styles.label} style={{ color: 'var(--cor-texto-secundario)' }}>
                Tipo de Posto / Cobrança
              </label>
              <div style={{
                padding: '10px 14px',
                backgroundColor: 'var(--cor-fundo-sutil)',
                borderRadius: '8px',
                border: '1px solid var(--cor-borda-cartao)',
                fontSize: '0.85rem',
                color: 'var(--cor-texto-principal)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                <MapPin size={16} color="var(--cor-destaque)" style={{ flexShrink: 0 }} />
                <span>
                  <strong>Posto Oriente:</strong> Posto externo conveniado. O valor por litro virá liberado no lançamento manual e o assistente perguntará o preço da bomba/cupom ao motorista.
                </span>
              </div>
            </div>
          ) : (
            <div className={styles.formGroup}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <label className={styles.label} style={{ color: 'var(--cor-destaque)', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  Lote / Fornecedor Origem
                  {lotesDisponiveis.length === 0 && <span style={{ fontSize: '0.75rem', color: 'var(--cor-erro)' }}>(Sem Saldo)</span>}
                </label>
                {selectedLote && parseFloat(selectedLote.valorUn) > 0 && (
                  <span style={{ fontSize: '0.75rem', color: 'var(--cor-destaque)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <Lock size={12} /> Custo Estoque: R$ {parseFloat(selectedLote.valorUn).toFixed(2)}/L
                  </span>
                )}
              </div>
              <select 
                name="lote_origem_id"
                value={formData.lote_origem_id}
                onChange={handleChange}
                className={styles.select}
                required={lotesDisponiveis.length > 0}
                disabled={lotesDisponiveis.length === 0 || isFinalizada}
                style={{ borderColor: lotesDisponiveis.length === 0 ? 'var(--cor-erro)' : 'var(--cor-borda-cartao)' }}
              >
                {lotesDisponiveis.length === 0 ? (
                  <option value="">Nenhum saldo físico disponível</option>
                ) : (
                  lotesDisponiveis.map(lote => (
                    <option key={lote.id} value={lote.id}>
                      {lote.fornecedor} (NF: {lote.notaFiscal || 'S/N'}) - Saldo: {parseFloat(lote.saldoRestante).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L {parseFloat(lote.valorUn) > 0 ? `| R$ ${parseFloat(lote.valorUn).toFixed(2)}/L` : ''}
                    </option>
                  ))
                )}
              </select>
              {lotesDisponiveis.length > 0 && (
                <span style={{ display: 'block', marginTop: '6px', fontSize: '0.75rem', color: 'var(--cor-texto-secundario)' }}>
                  Se o abastecimento passar do saldo deste lote, o excedente sai automaticamente do próximo lote, na mesma requisição.
                </span>
              )}
            </div>
          )}

          <div className={styles.formGroup}>
            <label className={styles.label}>Observação (Opcional)</label>
            <input
              type="text"
              name="observacao"
              value={formData.observacao}
              onChange={handleChange}
              className={styles.input}
              placeholder="Detalhes adicionais sobre o destino ou autorização..."
              disabled={isFinalizada}
            />
          </div>

          {isEdicao && !isFinalizada && mostrarCancelamento && (
            <div className={styles.cancelBox}>
              <div className={styles.cancelTitle}>
                <AlertTriangle size={15} />
                Cancelar Requisição #{formData.numeroRequisicao}
              </div>
              <span className={styles.cancelHint}>
                O cancelamento ficará registrado no histórico. Informe a justificativa obrigatória:
              </span>
              <textarea
                rows={2}
                className={styles.input}
                value={motivoCancelamento}
                onChange={(e) => {
                  setMotivoCancelamento(e.target.value);
                  setErroCancelamento('');
                }}
                placeholder="Ex: Requisição emitida em duplicidade / Veículo não precisou abastecer..."
                disabled={isCancelling}
              />
              {erroCancelamento && (
                <div className={styles.errorBanner} style={{ marginBottom: 0 }}>
                  <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                  <span>{erroCancelamento}</span>
                </div>
              )}
              <div className={styles.cancelActions}>
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => {
                    setMostrarCancelamento(false);
                    setErroCancelamento('');
                  }}
                  disabled={isCancelling}
                >
                  Voltar
                </button>
                <button
                  type="button"
                  className={styles.btnDangerSolid}
                  onClick={handleCancelarRequisicao}
                  disabled={isCancelling}
                >
                  <Ban size={15} />
                  {isCancelling ? 'Cancelando...' : 'Confirmar Cancelamento'}
                </button>
              </div>
            </div>
          )}

          {isEdicao && !isFinalizada ? (
            <div className={styles.actionsRow}>
              <button
                type="button"
                className={styles.btnDanger}
                onClick={() => {
                  setMostrarCancelamento(prev => !prev);
                  setErroCancelamento('');
                }}
                disabled={isSubmitting || isCancelling}
              >
                <Ban size={18} />
                CANCELAR REQUISIÇÃO
              </button>
              <button 
                type="submit" 
                className={`${styles.btnPrimary} ${(tipoEfetivo === 'granja' && modalidadeEntrega === 'COMBOIO' && caminhoes.length === 0) || isFinalizada || isSubmitting || isCancelling ? styles.btnDisabled : ''}`}
                style={{ marginTop: 0, flex: 1 }}
                disabled={(tipoEfetivo === 'granja' && modalidadeEntrega === 'COMBOIO' && caminhoes.length === 0) || isFinalizada || isSubmitting || isCancelling}
              >
                {isSubmitting ? (
                  <>
                    <Save size={18} />
                    Salvando...
                  </>
                ) : (
                  <>
                    <Save size={18} />
                    SALVAR ALTERAÇÕES
                  </>
                )}
              </button>
            </div>
          ) : (
            <button 
              type="submit" 
              className={`${styles.btnPrimary} ${(tipoEfetivo === 'granja' && modalidadeEntrega === 'COMBOIO' && caminhoes.length === 0) || isFinalizada || isSubmitting ? styles.btnDisabled : ''}`}
              disabled={(tipoEfetivo === 'granja' && modalidadeEntrega === 'COMBOIO' && caminhoes.length === 0) || isFinalizada || isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Save size={18} />
                  Salvando...
                </>
              ) : (
                <>
                  <Save size={18} />
                  CADASTRAR REQUISIÇÃO
                </>
              )}
            </button>
          )}
        </form>
      </div>
    </div>
  );
};

export default FormularioRequisicao;
