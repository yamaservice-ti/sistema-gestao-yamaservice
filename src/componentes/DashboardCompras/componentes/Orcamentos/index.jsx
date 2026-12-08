import { useState, useEffect, useRef } from 'react';
import { Calculator, ChevronDown, ChevronUp, CheckCircle, CheckCircle2, PackageCheck, AlertTriangle, Truck, Link, Building, Copy, Check, Plus, X, RefreshCw, FileText, Download, Sparkles, Printer, TrendingDown, TrendingUp, Clock, Lock, XCircle, Send, Trash2, CheckSquare, Square, Settings, BarChart2, Eye } from 'lucide-react';
import html2pdf from 'html2pdf.js';
import {
  deduplicarCotacoes,
  obterPrecoUnitarioEquivalente,
  calcularSubtotalOpcao,
  obterCapacidadeEfetiva,
  obterDetalhesCotacaoItem,
  obterDetalhesCotacaoItemComDescontoGlobal,
  calcularBreakdownCotacaoRequisicao,
  normalizarDescontoGlobal,
  extrairDescontosLinhaCotacao,
  obterDescontoGlobalFornecedor,
  formatarDescontoItemTexto,
  isItemOcultoOrcamento,
  filtrarItensAtivosOrcamento,
  isTipoUnitarioSimples,
  detectarMarca,
  obterOpcoesEmbalagem,
  resolverCapacidadePacoteExtracao,
  selecionarMenorCotacaoItem
} from '../../../../utils/cotacoesHelper';
import { formatarQuantidadeComUnidade } from '../../../../utils/classificadorUnidades';
import AssistenteIAOrcamento from '../AssistenteIAOrcamento';
import AnaliseProdutoCompras from '../AnaliseProdutoCompras';
import ModalCancelarRequisicao from '../../../ModalCancelarRequisicao';
import ChatConsultorGlobal from '../ChatIAOrcamento';
import CabecalhoCardRequisicao from '../CabecalhoCardRequisicao/CabecalhoCardRequisicao';
import ConfiguracaoCompras, {
  ModalEnvioWhatsappDiretoria
} from '../ConfiguracaoCompras';
import useFiltroCompras from '../../../../hooks/useFiltroCompras';
import styles from './Orcamentos.module.css';
import { useNotification } from '../../../../contextos/NotificationContext';
import logoYamaguchi from '../../../../assets/kazunorio.png';
import { imprimirParecerCotacao } from '../../../../utils/impressaoParecerCotacao';

// Sub-componente Autocomplete declarado FORA de Orcamentos para evitar perda de foco e re-montagem
const FornecedorAutocomplete = ({ fornecedores, valorSelecionado, setValorSelecionado, onOpenModal }) => {
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState(false);
  const containerRef = useRef(null);
  const prevValorRef = useRef(valorSelecionado);

  useEffect(() => {
    if (valorSelecionado) {
      const f = fornecedores.find(f => String(f.codigo_cliente_omie) === String(valorSelecionado));
      if (f) setBusca(f.nome_fantasia || f.razao_social);
    } else if (prevValorRef.current) {
      // Só limpa o texto digitado quando uma seleção anterior é removida,
      // evitando apagar a pesquisa durante o polling em segundo plano de fornecedores.
      setBusca('');
    }
    prevValorRef.current = valorSelecionado;
  }, [valorSelecionado, fornecedores]);

  // Fecha apenas ao clicar fora do componente ou pressionar Escape (lista permanece fixa durante uso/polling)
  useEffect(() => {
    const handleClickFora = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setAberto(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setAberto(false);
      }
    };
    document.addEventListener('mousedown', handleClickFora);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickFora);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const termoRaw = busca.trim().toLowerCase();
  const termoDigitos = busca.replace(/\D/g, '');

  const todosFiltrados = (fornecedores || []).filter(f => {
    if (!termoRaw) return true;
    const localStr = `${f.cidade || ''} ${f.estado || ''} ${f.bairro || ''}`.toLowerCase();
    const cnpjRaw = String(f.cnpj_cpf || '').toLowerCase();
    const cnpjDigitos = String(f.cnpj_cpf || '').replace(/\D/g, '');
    const bateCnpjCpf =
      cnpjRaw.includes(termoRaw) ||
      (termoDigitos.length > 0 && cnpjDigitos.includes(termoDigitos));

    return (
      f.nome_fantasia?.toLowerCase().includes(termoRaw) ||
      f.razao_social?.toLowerCase().includes(termoRaw) ||
      bateCnpjCpf ||
      localStr.includes(termoRaw)
    );
  });

  const filtrados = todosFiltrados.slice(0, 120);

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%', display: 'flex' }}>
      <div style={{ position: 'relative', flex: 1 }}>
        <div style={{ position: 'absolute', top: '10px', left: '10px', color: 'var(--cor-texto-secundario)', pointerEvents: 'none' }}>
          <Building size={16} />
        </div>
        <input
          type="text"
          value={busca}
          onChange={(e) => {
            setBusca(e.target.value);
            setAberto(true);
            if (!e.target.value) {
              setValorSelecionado('');
            }
          }}
          onFocus={() => setAberto(true)}
          placeholder="Buscar Fornecedor (Nome, CNPJ/CPF ou Cidade/UF)..."
          style={{ width: '100%', padding: '8px 34px 8px 32px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '4px 0 0 4px', fontSize: '0.9rem', outline: 'none', background: 'var(--cor-fundo-cartao)', color: 'var(--cor-texto-principal)' }}
        />
        {(busca || aberto) && (
          <button
            type="button"
            onClick={() => {
              if (busca) {
                setBusca('');
                setValorSelecionado('');
              } else {
                setAberto(false);
              }
            }}
            title={busca ? 'Limpar busca' : 'Fechar lista'}
            style={{
              position: 'absolute',
              top: '50%',
              right: '8px',
              transform: 'translateY(-50%)',
              background: 'transparent',
              border: 'none',
              color: 'var(--cor-texto-secundario)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              padding: '2px'
            }}
          >
            <X size={15} />
          </button>
        )}
        {aberto && (
          <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: 'var(--cor-fundo-cartao)', border: '1px solid var(--cor-borda-cartao)', borderRadius: '0 0 6px 6px', zIndex: 100, maxHeight: '420px', overflowY: 'auto', boxShadow: '0 12px 24px -4px rgba(0,0,0,0.35)' }}>
            <div style={{ position: 'sticky', top: 0, background: 'var(--cor-fundo-secundario)', padding: '6px 12px', borderBottom: '1px solid var(--cor-borda-cartao)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem', color: 'var(--cor-texto-secundario)', zIndex: 2 }}>
              <span>
                {todosFiltrados.length} fornecedor{todosFiltrados.length === 1 ? '' : 'es'} encontrado{todosFiltrados.length === 1 ? '' : 's'}
                {todosFiltrados.length > filtrados.length ? ` (exibindo ${filtrados.length})` : ''}
              </span>
              <button
                type="button"
                onClick={() => setAberto(false)}
                style={{ background: 'transparent', border: 'none', color: 'var(--cor-texto-secundario)', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600 }}
              >
                Fechar
              </button>
            </div>
            {filtrados.length > 0 ? filtrados.map(f => {
              const localFormatado = [f.cidade, f.estado].filter(Boolean).join(' - ');
              const temRazaoDiferente = f.razao_social && f.nome_fantasia && f.razao_social.trim().toUpperCase() !== f.nome_fantasia.trim().toUpperCase();
              const detalheEndereco = [f.bairro, f.endereco].filter(Boolean).join(' • ');
              return (
                <div
                  key={f.codigo_cliente_omie}
                  style={{ padding: '10px 12px', cursor: 'pointer', borderBottom: '1px solid var(--cor-borda-cartao)' }}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setValorSelecionado(f.codigo_cliente_omie);
                    setBusca(f.nome_fantasia || f.razao_social);
                    setAberto(false);
                  }}
                  onMouseOver={(e) => e.currentTarget.style.background = 'var(--cor-fundo-sutil)'}
                  onMouseOut={(e) => e.currentTarget.style.background = 'transparent'}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div style={{ fontWeight: 'bold', fontSize: '0.9rem', color: 'var(--cor-texto-principal)' }}>
                      {f.nome_fantasia || f.razao_social}
                    </div>
                    {localFormatado && (
                      <span style={{
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: '4px',
                        backgroundColor: 'rgba(255, 107, 0, 0.12)',
                        color: 'var(--cor-destaque)',
                        whiteSpace: 'nowrap',
                        flexShrink: 0
                      }}>
                        {localFormatado}
                      </span>
                    )}
                  </div>
                  {temRazaoDiferente && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--cor-texto-secundario)', marginTop: '2px' }}>
                      Razão Social: {f.razao_social}
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginTop: '3px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.8rem', color: 'var(--cor-texto-secundario)', fontFamily: 'monospace' }}>
                      CNPJ/CPF: {f.cnpj_cpf || 'Não informado'}
                    </span>
                    {detalheEndereco && (
                      <span style={{ fontSize: '0.75rem', color: 'var(--cor-texto-secundario)' }}>
                        {detalheEndereco}
                      </span>
                    )}
                  </div>
                </div>
              );
            }) : (
              <div style={{ padding: '12px', fontSize: '0.9rem', color: 'var(--cor-texto-secundario)' }}>
                Nenhum fornecedor encontrado. Clique em + para cadastrar.
              </div>
            )}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={onOpenModal}
        style={{ background: 'var(--cor-fundo-secundario)', border: '1px solid var(--cor-borda-cartao)', borderLeft: 'none', padding: '0 15px', borderRadius: '0 4px 4px 0', cursor: 'pointer', color: 'var(--cor-destaque)' }}
        title="Cadastrar Novo Fornecedor (Mercado Livre / Balcão / CNPJ)"
      >
        <Plus size={18} />
      </button>
    </div>
  );
};

const Orcamentos = ({ setView, filtros, onAtualizarContadores }) => {
  const [requisicoes, setRequisicoes] = useState([]);
  const [fornecedores, setFornecedores] = useState([]);
  const [produtos, setProdutos] = useState([]);
  const [expandido, setExpandido] = useState(null);
  const [loading, setLoading] = useState(true);

  const requisicoesFiltradas = useFiltroCompras(requisicoes, filtros, onAtualizarContadores);
  const [assinaturaOficialDiretoria, setAssinaturaOficialDiretoria] = useState(null);
  const [vencedoresItem, setVencedoresItem] = useState({});
  const [modalCancelarReq, setModalCancelarReq] = useState({ aberto: false, requisicao: null }); // { reqId: { itemCodigo: cotacaoId } }

  // States para gerador de link externo
  const [fornecedorSelecionado, setFornecedorSelecionado] = useState({});
  const [linksGerados, setLinksGerados] = useState({});
  const [gerandoLink, setGerandoLink] = useState(false);

  // State para o Modal da Planilha Detalhada do Fornecedor
  const [modalPlanilha, setModalPlanilha] = useState(null);
  const [edicaoPlanilha, setEdicaoPlanilha] = useState({});
  const [fretePlanilha, setFretePlanilha] = useState('');
  const [tipoFretePlanilha, setTipoFretePlanilha] = useState('');
  const [tipoDescontoGeralPlanilha, setTipoDescontoGeralPlanilha] = useState('percentual');
  const [descontoGeralPlanilha, setDescontoGeralPlanilha] = useState('');
  const [salvandoPlanilha, setSalvandoPlanilha] = useState(false);
  const [reqParaAnalise, setReqParaAnalise] = useState(null);

  useEffect(() => {
    if (!modalPlanilha?.req?.itens) {
      setEdicaoPlanilha({});
      setFretePlanilha('');
      setTipoFretePlanilha('');
      setTipoDescontoGeralPlanilha('percentual');
      setDescontoGeralPlanilha('');
      return;
    }
    const fornIdStr = String(modalPlanilha.fornId);
    const freteAtual = Number(modalPlanilha.req.fretes_por_fornecedor?.[fornIdStr] || 0);
    setFretePlanilha(freteAtual > 0 ? freteAtual : '');
    setTipoFretePlanilha(String(modalPlanilha.req.tipos_frete_por_fornecedor?.[fornIdStr] || '').trim().toUpperCase());

    const descGlobalAtual = obterDescontoGlobalFornecedor(modalPlanilha.req, fornIdStr);
    setTipoDescontoGeralPlanilha(descGlobalAtual.tipo);
    setDescontoGeralPlanilha(descGlobalAtual.valor > 0 ? String(descGlobalAtual.valor) : '');

    const inicial = {};
    modalPlanilha.req.itens.forEach((item, idx) => {
      const cot = deduplicarCotacoes(item.cotacoes || []).find(
        c => String(c.fornecedorId) === fornIdStr
      );
      const { tipoDesconto, descPct, descValor } = extrairDescontosLinhaCotacao(cot);
      const tipoDescEd = tipoDesconto === 'valor' || (descValor > 0 && descPct === 0) ? 'valor' : 'percentual';
      const valorDescEd = tipoDescEd === 'valor' ? descValor : descPct;
      const key = `${item.codigo}__${idx}`;
      inicial[key] = {
        marca: cot ? (cot.marca || '') : (detectarMarca(cot, item) !== '-' ? detectarMarca(cot, item) : ''),
        codigoFornecedor: cot?.codigoFornecedor || '',
        descricaoFornecedor: cot?.descricaoFornecedor || '',
        tipoUnidade: cot?.tipoUnidade || 'Unidade',
        quantidadePacote: Number(cot?.quantidadePacote) > 0 ? Number(cot.quantidadePacote) : 1,
        quantidadeCotada: cot?.quantidadeCotada !== undefined && cot?.quantidadeCotada !== null && cot?.quantidadeCotada !== ''
          ? Number(cot.quantidadeCotada)
          : '',
        previsaoDias: cot?.previsaoDias !== undefined && cot?.previsaoDias !== null && cot?.previsaoDias !== ''
          ? Number(cot.previsaoDias)
          : '',
        valorUnitario: cot?.valorUnitario !== undefined && cot?.valorUnitario !== null && cot?.valorUnitario !== ''
          ? Number(cot.valorUnitario)
          : '',
        tipoDesconto: tipoDescEd,
        descontoValor: valorDescEd > 0 ? String(valorDescEd) : '',
        valorIpi: Number(cot?.valorIpi ?? cot?.valor_ipi ?? 0) > 0 ? Number(cot?.valorIpi ?? cot?.valor_ipi) : '',
        valorSt: Number(cot?.valorSt ?? cot?.valor_st ?? 0) > 0 ? Number(cot?.valorSt ?? cot?.valor_st) : ''
      };
    });
    setEdicaoPlanilha(inicial);
  }, [modalPlanilha]);

  const atualizarCampoPlanilha = (key, campo, valor) => {
    setEdicaoPlanilha(prev => ({
      ...prev,
      [key]: {
        ...(prev[key] || {}),
        [campo]: valor
      }
    }));
  };

  const salvarEdicaoPlanilha = async () => {
    if (!modalPlanilha?.req) return;
    const reqAlvo = modalPlanilha.req;
    const fornIdAlvo = String(modalPlanilha.fornId);

    if (reqAlvo.status_aprovacao_diretoria === 'AUTORIZADO') {
      alert('Esta cotação já foi homologada pela Diretoria e não pode ser editada.');
      return;
    }

    setSalvandoPlanilha(true);
    try {
      const cfgDescGeralPlanilha = normalizarDescontoGlobal({
        tipo: tipoDescontoGeralPlanilha,
        valor: descontoGeralPlanilha
      });
      const descGeralPctSync = cfgDescGeralPlanilha.tipo === 'percentual' ? cfgDescGeralPlanilha.valor : 0;

      const novoCotacoesPayload = {};
      const novosItens = (reqAlvo.itens || []).map((item, idx) => {
        const key = `${item.codigo}__${idx}`;
        const ed = edicaoPlanilha[key] || {};
        const cotacoesAtuais = deduplicarCotacoes(item.cotacoes || []).map(c => ({ ...c }));
        const idxCot = cotacoesAtuais.findIndex(c => String(c.fornecedorId) === fornIdAlvo);

        const valorUnitNum = ed.valorUnitario !== '' && ed.valorUnitario !== undefined && ed.valorUnitario !== null
          ? Number(ed.valorUnitario)
          : 0;
        const valorIpiNum = Math.max(0, Number(ed.valorIpi) || 0);
        const valorStNum = Math.max(0, Number(ed.valorSt) || 0);
        const valorImpostoNum = Number((valorIpiNum + valorStNum).toFixed(2));
        const qtdCotadaNum = ed.quantidadeCotada !== '' && ed.quantidadeCotada !== undefined && ed.quantidadeCotada !== null
          ? Number(ed.quantidadeCotada)
          : null;
        const qtdPacoteNum = Number(ed.quantidadePacote) > 0 ? Number(ed.quantidadePacote) : 1;
        const previsaoNum = ed.previsaoDias !== '' && ed.previsaoDias !== undefined && ed.previsaoDias !== null
          ? Number(ed.previsaoDias)
          : '';
        const tipoUnidadeFinal = ed.tipoUnidade || 'Unidade';
        const marcaFinal = String(ed.marca || '').trim();
        const cotAnt = idxCot >= 0 ? cotacoesAtuais[idxCot] : {};
        const codFornFinal = ed.codigoFornecedor !== undefined ? String(ed.codigoFornecedor || '').trim() : (cotAnt.codigoFornecedor || '');
        const descFornFinal = ed.descricaoFornecedor !== undefined ? String(ed.descricaoFornecedor || '').trim() : (cotAnt.descricaoFornecedor || '');

        const tipoDescItemEd = ed.tipoDesconto === 'valor' ? 'valor' : 'percentual';
        const descInputEd = Math.max(0, Number(ed.descontoValor) || 0);
        const descPctItemFinal = tipoDescItemEd === 'percentual' ? Math.min(100, descInputEd) : 0;
        const descValItemFinal = tipoDescItemEd === 'valor' ? Number(descInputEd.toFixed(2)) : 0;
        const temDescItem = descPctItemFinal > 0 || descValItemFinal > 0;

        const subtotalLinha = valorUnitNum > 0
          ? calcularSubtotalOpcao(
              {
                valorUnitario: valorUnitNum,
                tipoUnidade: tipoUnidadeFinal,
                quantidadePacote: qtdPacoteNum,
                quantidadeCotada: qtdCotadaNum,
                valorIpi: valorIpiNum,
                valorSt: valorStNum,
                tipoDesconto: temDescItem ? tipoDescItemEd : '',
                desconto: descPctItemFinal,
                valorDesconto: descValItemFinal,
                descontoGeral: descGeralPctSync
              },
              item.quantidade
            )
          : 0;

        if (idxCot >= 0) {
          cotacoesAtuais[idxCot] = {
            ...cotacoesAtuais[idxCot],
            marca: marcaFinal,
            tipoUnidade: tipoUnidadeFinal,
            quantidadePacote: qtdPacoteNum,
            quantidadeCotada: qtdCotadaNum,
            previsaoDias: previsaoNum,
            valorUnitario: valorUnitNum > 0 ? valorUnitNum : '',
            valorIpi: Number(valorIpiNum.toFixed(2)),
            valorSt: Number(valorStNum.toFixed(2)),
            valorImposto: valorImpostoNum,
            valorTotal: subtotalLinha,
            tipoDesconto: temDescItem ? tipoDescItemEd : '',
            desconto: descPctItemFinal,
            valorDesconto: descValItemFinal,
            descontoGeral: descGeralPctSync,
            codigoFornecedor: codFornFinal,
            descricaoFornecedor: descFornFinal
          };
        } else if (valorUnitNum > 0) {
          cotacoesAtuais.push({
            id: 'cot_' + Date.now().toString(36) + '_' + Math.random().toString(36).substr(2, 6),
            fornecedorId: fornIdAlvo,
            valorUnitario: valorUnitNum,
            valorIpi: Number(valorIpiNum.toFixed(2)),
            valorSt: Number(valorStNum.toFixed(2)),
            valorImposto: valorImpostoNum,
            tipoUnidade: tipoUnidadeFinal,
            quantidadePacote: qtdPacoteNum,
            quantidadeCotada: qtdCotadaNum,
            valorTotal: subtotalLinha,
            frete: 0,
            previsaoDias: previsaoNum,
            condicaoPagamento: '',
            marca: marcaFinal,
            tipoDesconto: temDescItem ? tipoDescItemEd : '',
            desconto: descPctItemFinal,
            valorDesconto: descValItemFinal,
            descontoGeral: descGeralPctSync,
            ...(codFornFinal ? { codigoFornecedor: codFornFinal } : {}),
            ...(descFornFinal ? { descricaoFornecedor: descFornFinal } : {})
          });
        }

        const chaveComposta = `${item.codigo}__${(item.descricao || '').trim().toUpperCase()}`;
        novoCotacoesPayload[item.codigo] = cotacoesAtuais;
        novoCotacoesPayload[chaveComposta] = cotacoesAtuais;
        novoCotacoesPayload[key] = cotacoesAtuais;

        return { ...item, cotacoes: cotacoesAtuais };
      });

      const freteNum = Math.max(0, Number(fretePlanilha) || 0);
      const fretesAtualizados = {
        ...(reqAlvo.fretes_por_fornecedor || {}),
        [fornIdAlvo]: Number(freteNum.toFixed(2))
      };
      const tiposFreteAtualizados = {
        ...(reqAlvo.tipos_frete_por_fornecedor || {})
      };
      const tipoFreteLimpo = String(tipoFretePlanilha || '').trim().toUpperCase();
      if (tipoFreteLimpo) {
        tiposFreteAtualizados[fornIdAlvo] = tipoFreteLimpo;
      } else {
        delete tiposFreteAtualizados[fornIdAlvo];
      }

      const descontosAtualizados = {
        ...(reqAlvo.descontos_por_fornecedor || {})
      };
      if (cfgDescGeralPlanilha.valor > 0) {
        descontosAtualizados[fornIdAlvo] = cfgDescGeralPlanilha;
      } else {
        delete descontosAtualizados[fornIdAlvo];
      }

      const res = await fetch(`/api/requisicoes/${reqAlvo.id}/salvar-cotacoes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cotacoes: novoCotacoesPayload,
          fretes_por_fornecedor: fretesAtualizados,
          tipos_frete_por_fornecedor: tiposFreteAtualizados,
          descontos_por_fornecedor: descontosAtualizados
        })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || 'Erro ao salvar alterações da planilha.');
      }

      setRequisicoes(prev => prev.map(r => (r.id === reqAlvo.id ? {
        ...r,
        itens: novosItens,
        fretes_por_fornecedor: fretesAtualizados,
        tipos_frete_por_fornecedor: tiposFreteAtualizados,
        descontos_por_fornecedor: descontosAtualizados
      } : r)));
      setModalPlanilha(null);
    } catch (err) {
      console.error('Erro ao salvar edição da planilha:', err);
      alert('Não foi possível salvar as alterações da planilha: ' + err.message);
    } finally {
      setSalvandoPlanilha(false);
    }
  };

  // States para Cadastro de Novo Fornecedor
  const [modalFornecedorAberto, setModalFornecedorAberto] = useState(false);
  const [novoForn, setNovoForn] = useState({ razao_social: '', nome_fantasia: '', cnpj_cpf: '', email: '', cep: '', endereco: '', cidade: '', estado: '' });
  const [salvandoFornecedor, setSalvandoFornecedor] = useState(false);
  const [reqIdParaNovoFornecedor, setReqIdParaNovoFornecedor] = useState(null);

  const [gerandoPedidoId, setGerandoPedidoId] = useState(null);
  const [enviandoDiretoriaId, setEnviandoDiretoriaId] = useState(null);

  // States para o Assistente de IA
  const [modalIAAberto, setModalIAAberto] = useState(false);
  const [dadosModalIA, setDadosModalIA] = useState({ reqId: null, fornId: null, fornNome: '', tipo: 'pdf' });
  const [textosCotacoes, setTextosCotacoes] = useState({});

  // Observação / Justificativa do comprador para envio à Diretoria
  const [observacoesEnvio, setObservacoesEnvio] = useState({}); // { [reqId]: string } // { "reqId_fornId": "texto..." }

  // State para o Chat Global
  const [modalChatGlobalAberto, setModalChatGlobalAberto] = useState(false);
  const [reqIdChatGlobal, setReqIdChatGlobal] = useState(null);

  // States para ConfiguracaoCompras (WhatsApp Diretoria) e Modal de Envio para Diretoria
  const [contatosWhatsappDiretoria, setContatosWhatsappDiretoria] = useState([]);
  const [modalConfigComprasAberto, setModalConfigComprasAberto] = useState(false);
  const [dadosEnvioDiretoriaModal, setDadosEnvioDiretoriaModal] = useState(null);
  const [ocultosExpandidos, setOcultosExpandidos] = useState({});
  const [alternandoOcultoKey, setAlternandoOcultoKey] = useState(null);

  const handleTextSaved = async (reqId, fornId, texto) => {
    const novos = {
      ...textosCotacoes,
      [`${reqId}_${fornId}`]: texto
    };
    setTextosCotacoes(novos);
    await salvarTextosCotacoesNoBanco(reqId, novos);
  };

  const handlePrecosExtraidos = async (reqId, fornId, itensExtraidos, textoExtraidoOpcional = '', opcoesExtras = {}) => {
    const reqAlvo = requisicoes.find(r => String(r.id) === String(reqId));
    if (!reqAlvo) {
      throw new Error(`Requisição #${reqId} não localizada para atualização.`);
    }

    const normalizarTexto = (txt) =>
      String(txt || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const ehCodigoGenerico = (cod) => {
      const c = String(cod || '').trim().toUpperCase();
      return !c || c === 'NOVO' || c.startsWith('NOVO-') || c.startsWith('NEW-') || c === 'S/COD' || c === 'SEM CODIGO';
    };

    const calcularPontuacaoDescricao = (descReqNorm, descExtNorm) => {
      if (!descReqNorm || !descExtNorm) return 0;
      if (descReqNorm === descExtNorm) return 1000;

      // Extrai tokens numéricos/modelos críticos (ex: 160, 161, FS160, FS161, 4119, 4147)
      const numerosReq = descReqNorm.match(/\d+/g) || [];
      const numerosExt = descExtNorm.match(/\d+/g) || [];

      // Se ambos têm números de modelo e NENHUM número da requisição aparece no item extraído, penaliza fortemente
      if (numerosReq.length > 0 && numerosExt.length > 0) {
        const bateNumero = numerosReq.some(n => numerosExt.includes(n) || descExtNorm.includes(n));
        if (!bateNumero) return -100;
      }

      let pontos = 0;
      if (descReqNorm.includes(descExtNorm) || descExtNorm.includes(descReqNorm)) {
        pontos += 150;
      }

      // Pontuação extra para números de modelo idênticos (ex: "160" vs "161")
      numerosReq.forEach(num => {
        const regexNumExato = new RegExp(`(?:^|\\D)${num}(?:\\D|$)`);
        if (regexNumExato.test(descExtNorm)) {
          pontos += 120;
        }
      });

      const palavrasReq = descReqNorm.split(' ').filter(p => p.length >= 2);
      palavrasReq.forEach(pal => {
        if (descExtNorm.includes(pal)) {
          pontos += pal.length >= 4 ? 25 : 15;
        }
      });

      return pontos;
    };

    const listaExtraidos = Array.isArray(itensExtraidos) ? itensExtraidos : [];
    const temDescontoGeralExtra = opcoesExtras && opcoesExtras.valorDescontoGeral !== undefined;
    const cfgDescGeralExtra = temDescontoGeralExtra
      ? normalizarDescontoGlobal({
          tipo: opcoesExtras.tipoDescontoGeral || 'percentual',
          valor: opcoesExtras.valorDescontoGeral
        })
      : null;
    const descGeralPctSinc = cfgDescGeralExtra
      ? (cfgDescGeralExtra.tipo === 'percentual' ? cfgDescGeralExtra.valor : 0)
      : 0;

    const possuiVinculoExplicito = listaExtraidos.some(
      ie => ie && (ie.vinculoExplicito || Boolean(String(ie.codigo || '').trim()) || (ie.itemIndex !== undefined && ie.itemIndex !== null && ie.itemIndex !== ''))
    );
    const indicesUsados = new Set();
    let mudouAlgum = false;

    const novosItens = (reqAlvo.itens || []).map((itemReq, idxReq) => {
      const codReq = String(itemReq.codigo || '').trim().toUpperCase();
      const descReqNorm = normalizarTexto(itemReq.descricao);
      const codReqGenerico = ehCodigoGenerico(codReq);

      // 1) Se veio com vínculo explícito da tela de revisão, respeita o itemIndex reatribuído pelo comprador
      let indiceEscolhido = listaExtraidos.findIndex((ie, idxIe) => {
        if (!ie || indicesUsados.has(idxIe)) return false;
        if (ie.vinculoExplicito && ie.itemIndex !== undefined && ie.itemIndex !== null && ie.itemIndex !== '') {
          return Number(ie.itemIndex) === idxReq;
        }
        return false;
      });

      // 2) Se o item tem código de catálogo real (ex: PRD02419), tenta match exato pelo código ainda não consumido
      if (indiceEscolhido === -1 && !codReqGenerico) {
        indiceEscolhido = listaExtraidos.findIndex((ie, idxIe) => {
          if (!ie || indicesUsados.has(idxIe)) return false;
          if (ie.vinculoExplicito && ie.itemIndex !== undefined && ie.itemIndex !== null && Number(ie.itemIndex) !== idxReq) return false;
          const codIe = String(ie.codigo || '').trim().toUpperCase();
          return Boolean(codIe && codReq === codIe);
        });
      }

      // 3) Match por descrição exata com a requisição ou itemIndex quando não há vínculo explícito para outro índice
      if (indiceEscolhido === -1) {
        indiceEscolhido = listaExtraidos.findIndex((ie, idxIe) => {
          if (!ie || indicesUsados.has(idxIe)) return false;
          if (ie.vinculoExplicito && ie.itemIndex !== undefined && ie.itemIndex !== null && Number(ie.itemIndex) !== idxReq) return false;
          if (normalizarTexto(ie.descricao) === descReqNorm && descReqNorm) return true;
          if (ie.itemIndex !== undefined && ie.itemIndex !== null && ie.itemIndex !== '' && Number(ie.itemIndex) === idxReq) return true;
          return false;
        });
      }

      // 4) Match por maior similaridade de descrição + números de modelo (apenas para itens sem vínculo explícito divergente)
      if (indiceEscolhido === -1 && descReqNorm) {
        let melhorPontuacao = 0;
        listaExtraidos.forEach((ie, idxIe) => {
          if (!ie || indicesUsados.has(idxIe)) return;
          if (ie.vinculoExplicito && ie.itemIndex !== undefined && ie.itemIndex !== null && Number(ie.itemIndex) !== idxReq) return;
          const textoIe = normalizarTexto(`${ie.descricao || ''} ${ie.descricaoFornecedor || ''}`);
          const score = calcularPontuacaoDescricao(descReqNorm, textoIe);
          if (score > melhorPontuacao) {
            melhorPontuacao = score;
            indiceEscolhido = idxIe;
          }
        });
      }

      // 5) Fallback posicional permitido SOMENTE quando a lista NÃO possui vínculos explícitos por código/itemIndex
      if (indiceEscolhido === -1 && !possuiVinculoExplicito && idxReq < listaExtraidos.length && !indicesUsados.has(idxReq) && listaExtraidos[idxReq]) {
        indiceEscolhido = idxReq;
      }

      const itemEncontrado = indiceEscolhido >= 0 ? listaExtraidos[indiceEscolhido] : null;
      if (indiceEscolhido >= 0) {
        indicesUsados.add(indiceEscolhido);
      }

      if (itemEncontrado) {
        let valorExtraido = Number(itemEncontrado.valorUnitario || itemEncontrado.preco || itemEncontrado.precoUnitario || itemEncontrado.Unitário || itemEncontrado.valor);
        const valorIpiExtraido = Math.max(0, Number(itemEncontrado.valorIpi ?? itemEncontrado.valor_ipi ?? 0) || 0);
        const valorStExtraido = Math.max(0, Number(itemEncontrado.valorSt ?? itemEncontrado.valor_st ?? 0) || 0);
        const impostoExtraido = Number((valorIpiExtraido + valorStExtraido).toFixed(2));
        const qtdCotadaExtraida = itemEncontrado.quantidadeCotada !== undefined && itemEncontrado.quantidadeCotada !== null
          ? Number(itemEncontrado.quantidadeCotada)
          : (itemEncontrado.quantidade ? Number(itemEncontrado.quantidade) : null);

        const { tipoDesconto: tipoDescExt, descPct: descPctExt, descValor: descValExt } = extrairDescontosLinhaCotacao(itemEncontrado);
        const qtdEfetivaExt = qtdCotadaExtraida > 0 ? qtdCotadaExtraida : (Number(itemReq.quantidade) || 1);
        const baseBrutaExt = qtdEfetivaExt * (valorExtraido || 0);
        const aposDescExt = Math.max(0, baseBrutaExt * (1 - descPctExt / 100) - descValExt);

        const valorTotalExtraido = itemEncontrado.valorTotal !== undefined && itemEncontrado.valorTotal !== null
          ? Number(itemEncontrado.valorTotal)
          : (valorExtraido > 0 ? Number((aposDescExt + impostoExtraido).toFixed(2)) : null);

        // Compara contra a base de produtos (descontando IPI/ST) apenas respeitando eventuais descontos já extraídos na linha (sem diluir o desconto no unitário)
        const baseProdutosExtraida = valorTotalExtraido > 0
          ? Math.max(0, Number((valorTotalExtraido - impostoExtraido).toFixed(2)))
          : 0;
        if (baseProdutosExtraida > 0 && qtdCotadaExtraida > 0 && valorExtraido > 0 && descPctExt === 0 && descValExt === 0) {
          const brutoCalculado = Number((valorExtraido * qtdCotadaExtraida).toFixed(2));
          if (Math.abs(brutoCalculado - baseProdutosExtraida) > 0.05) {
            valorExtraido = Number((baseProdutosExtraida / qtdCotadaExtraida).toFixed(4));
          }
        }

        if (valorExtraido && !isNaN(valorExtraido) && valorExtraido > 0) {
          mudouAlgum = true;
          const novasCotacoes = deduplicarCotacoes(itemReq.cotacoes || []).map(c => ({ ...c }));
          const cotExistente = novasCotacoes.findIndex(c => String(c.fornecedorId) === String(fornId));

          const marcaFinal = detectarMarca(itemEncontrado, itemReq);

          const tipoExtraido = itemEncontrado.tipoUnidade || (cotExistente >= 0 ? novasCotacoes[cotExistente].tipoUnidade : 'Unidade');
          const qtdPacoteExtraido = resolverCapacidadePacoteExtracao({
            itemReq,
            itemEncontrado,
            cotExistente: cotExistente >= 0 ? novasCotacoes[cotExistente] : null
          });

          const descFornOriginal = String(itemEncontrado.descricaoFornecedor || itemEncontrado.descricao_fornecedor || '').trim();
          const codFornOriginal = String(itemEncontrado.codigoFornecedor || itemEncontrado.codigo_fornecedor || '').trim();

          const subtotalFinalCot = calcularSubtotalOpcao(
            {
              valorUnitario: valorExtraido,
              tipoUnidade: tipoExtraido,
              quantidadePacote: qtdPacoteExtraido || 1,
              quantidadeCotada: qtdCotadaExtraida,
              valorIpi: valorIpiExtraido,
              valorSt: valorStExtraido,
              tipoDesconto: tipoDescExt,
              desconto: descPctExt,
              valorDesconto: descValExt,
              descontoGeral: descGeralPctSinc
            },
            itemReq.quantidade
          );

          if (cotExistente >= 0) {
            novasCotacoes[cotExistente].valorUnitario = valorExtraido;
            novasCotacoes[cotExistente].valorIpi = Number(valorIpiExtraido.toFixed(2));
            novasCotacoes[cotExistente].valorSt = Number(valorStExtraido.toFixed(2));
            novasCotacoes[cotExistente].valorImposto = impostoExtraido;
            novasCotacoes[cotExistente].tipoUnidade = tipoExtraido;
            novasCotacoes[cotExistente].quantidadePacote = qtdPacoteExtraido || 1;
            novasCotacoes[cotExistente].quantidadeCotada = qtdCotadaExtraida;
            novasCotacoes[cotExistente].tipoDesconto = tipoDescExt;
            novasCotacoes[cotExistente].desconto = Number(descPctExt.toFixed(4));
            novasCotacoes[cotExistente].valorDesconto = Number(descValExt.toFixed(2));
            novasCotacoes[cotExistente].descontoGeral = descGeralPctSinc;
            novasCotacoes[cotExistente].valorTotal = subtotalFinalCot;
            if (itemEncontrado.previsaoDias !== undefined && itemEncontrado.previsaoDias !== null) novasCotacoes[cotExistente].previsaoDias = itemEncontrado.previsaoDias;
            novasCotacoes[cotExistente].marca = marcaFinal !== '-' ? marcaFinal : '';
            if ('descricaoFornecedor' in itemEncontrado || 'descricao_fornecedor' in itemEncontrado) {
              novasCotacoes[cotExistente].descricaoFornecedor = descFornOriginal;
            }
            if ('codigoFornecedor' in itemEncontrado || 'codigo_fornecedor' in itemEncontrado) {
              novasCotacoes[cotExistente].codigoFornecedor = codFornOriginal;
            }
            novasCotacoes[cotExistente].origem = 'pdf';
          } else {
            novasCotacoes.push({
              id: Date.now().toString() + Math.random().toString(36).substr(2, 9),
              fornecedorId: String(fornId),
              valorUnitario: valorExtraido,
              valorIpi: Number(valorIpiExtraido.toFixed(2)),
              valorSt: Number(valorStExtraido.toFixed(2)),
              valorImposto: impostoExtraido,
              tipoUnidade: tipoExtraido,
              quantidadePacote: qtdPacoteExtraido || 1,
              quantidadeCotada: qtdCotadaExtraida,
              tipoDesconto: tipoDescExt,
              desconto: Number(descPctExt.toFixed(4)),
              valorDesconto: Number(descValExt.toFixed(2)),
              descontoGeral: descGeralPctSinc,
              valorTotal: subtotalFinalCot,
              frete: 0,
              previsaoDias: itemEncontrado.previsaoDias || 0,
              condicaoPagamento: '',
              marca: marcaFinal !== '-' ? marcaFinal : '',
              ...(descFornOriginal ? { descricaoFornecedor: descFornOriginal } : {}),
              ...(codFornOriginal ? { codigoFornecedor: codFornOriginal } : {}),
              origem: 'pdf'
            });
          }
          return { ...itemReq, cotacoes: deduplicarCotacoes(novasCotacoes) };
        }
      }

      if (temDescontoGeralExtra && Array.isArray(itemReq.cotacoes) && itemReq.cotacoes.length > 0) {
        const cotsSinc = itemReq.cotacoes.map(c => (
          String(c?.fornecedorId) === String(fornId)
            ? { ...c, descontoGeral: descGeralPctSinc }
            : c
        ));
        return { ...itemReq, cotacoes: cotsSinc };
      }
      return itemReq;
    });

    if (!mudouAlgum) {
      throw new Error('Nenhum item teve preço válido (> 0) aplicado à requisição.');
    }

    // Consolida textosCotacoes junto com os novos itens em um único PUT atômico no banco
    const textosAtualizados = { ...textosCotacoes };
    if (textoExtraidoOpcional) {
      textosAtualizados[`${reqAlvo.id}_${fornId}`] = textoExtraidoOpcional;
    }

    const textosDestaReq = {};
    Object.keys(textosAtualizados).forEach(key => {
      if (key.startsWith(`${reqAlvo.id}_`)) {
        textosDestaReq[key] = textosAtualizados[key];
      }
    });

    const payloadPut = { itens: novosItens };
    if (opcoesExtras && opcoesExtras.valorFrete !== undefined) {
      const freteFornNum = Math.max(0, Number(opcoesExtras.valorFrete) || 0);
      payloadPut.fretes_por_fornecedor = {
        ...(reqAlvo.fretes_por_fornecedor || {}),
        [String(fornId)]: Number(freteFornNum.toFixed(2))
      };
    }
    if (opcoesExtras && opcoesExtras.tipoFrete !== undefined) {
      const tipoFreteLimpo = String(opcoesExtras.tipoFrete || '').trim().toUpperCase();
      const tiposMap = { ...(reqAlvo.tipos_frete_por_fornecedor || {}) };
      if (tipoFreteLimpo) {
        tiposMap[String(fornId)] = tipoFreteLimpo;
      } else {
        delete tiposMap[String(fornId)];
      }
      payloadPut.tipos_frete_por_fornecedor = tiposMap;
    }
    if (temDescontoGeralExtra && cfgDescGeralExtra) {
      const descontosMap = { ...(reqAlvo.descontos_por_fornecedor || {}) };
      if (cfgDescGeralExtra.valor > 0) {
        descontosMap[String(fornId)] = cfgDescGeralExtra;
      } else {
        delete descontosMap[String(fornId)];
      }
      payloadPut.descontos_por_fornecedor = descontosMap;
    }
    if (textoExtraidoOpcional || Object.keys(textosDestaReq).length > 0) {
      payloadPut.textosCotacoes = {
        ...(reqAlvo.textosCotacoes || {}),
        ...textosDestaReq
      };
    }

    const resPut = await fetch(`/api/requisicoes/${reqAlvo.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadPut)
    });

    if (!resPut.ok) {
      const errBody = await resPut.json().catch(() => ({}));
      throw new Error(errBody.message || `Falha HTTP ${resPut.status} ao salvar cotações.`);
    }

    setRequisicoes(prevReqs => prevReqs.map(r => (
      String(r.id) === String(reqAlvo.id)
        ? {
            ...r,
            itens: novosItens,
            ...(payloadPut.fretes_por_fornecedor ? { fretes_por_fornecedor: payloadPut.fretes_por_fornecedor } : {}),
            ...(payloadPut.tipos_frete_por_fornecedor ? { tipos_frete_por_fornecedor: payloadPut.tipos_frete_por_fornecedor } : {}),
            ...(payloadPut.descontos_por_fornecedor ? { descontos_por_fornecedor: payloadPut.descontos_por_fornecedor } : {}),
            ...(payloadPut.textosCotacoes ? { textosCotacoes: payloadPut.textosCotacoes } : {})
          }
        : r
    )));

    if (textoExtraidoOpcional) {
      setTextosCotacoes(prev => ({
        ...prev,
        [`${reqAlvo.id}_${fornId}`]: textoExtraidoOpcional
      }));
    }

    setVencedoresItem(prev => {
      const currentSelections = { ...(prev[reqAlvo.id] || {}) };
      const desmarcadosSet = new Set((reqAlvo.fornecedores_desmarcados || []).map(idF => String(idF)));
      novosItens.forEach(it => {
        if (isItemOcultoOrcamento(it)) return;
        const cotacoesComPreco = deduplicarCotacoes(it.cotacoes || []).filter(
          c => Number(c.valorUnitario) > 0 && !desmarcadosSet.has(String(c.fornecedorId))
        );
        if (cotacoesComPreco.length > 0) {
          const vencedorAtual = cotacoesComPreco.find(c => c.id === currentSelections[it.codigo]);
          if (!vencedorAtual) {
            const menor = selecionarMenorCotacaoItem(it, desmarcadosSet, { ...reqAlvo, itens: novosItens });
            if (menor) currentSelections[it.codigo] = menor.id;
          }
        }
      });
      return { ...prev, [reqAlvo.id]: currentSelections };
    });
  };

  const salvarTextosCotacoesNoBanco = async (reqId, todosTextos) => {
    try {
      const reqAtual = requisicoes.find(r => r.id === reqId);
      if (!reqAtual) return;

      const textosDestaReq = {};
      Object.keys(todosTextos).forEach(key => {
        if (key.startsWith(`${reqId}_`)) {
          textosDestaReq[key] = todosTextos[key];
        }
      });

      await fetch(`/api/requisicoes/${reqId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ textosCotacoes: textosDestaReq })
      });
    } catch (e) {
      console.error('Erro ao salvar rascunho dos PDFs', e);
    }
  };

  useEffect(() => {
    fetchDados();

    // Atualiza automaticamente quando o comprador volta à aba do navegador
    const handleFocus = () => {
      fetchDados(true);
    };
    window.addEventListener('focus', handleFocus);

    // Polling suave a cada 20 segundos em segundo plano para capturar cotações do link automaticamente
    const interval = setInterval(() => {
      fetchDados(true);
    }, 20000);

    return () => {
      window.removeEventListener('focus', handleFocus);
      clearInterval(interval);
    };
  }, []);

  // Atualização em tempo real quando a Diretoria delibera (Socket.io)
  const notificacao = useNotification();
  const socketTempoReal = notificacao?.socket;
  useEffect(() => {
    if (!socketTempoReal) return undefined;
    let timer = null;
    const aoAtualizar = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        fetchDados(true);
        window.dispatchEvent(new CustomEvent('compras_contadores_atualizados'));
      }, 400);
    };
    socketTempoReal.on('diretoria_atualizada', aoAtualizar);
    socketTempoReal.on('requisicoes_atualizadas', aoAtualizar);
    return () => {
      clearTimeout(timer);
      socketTempoReal.off('diretoria_atualizada', aoAtualizar);
      socketTempoReal.off('requisicoes_atualizadas', aoAtualizar);
    };
  }, [socketTempoReal]);

  const fetchDados = async (isBackground = false) => {
    if (!isBackground) setLoading(true);
    try {
      const [resReq, resForn, resProd, resAssinatura, resContatosWpp] = await Promise.all([
        fetch('/api/requisicoes'),
        fetch('/api/fornecedores'),
        fetch('/api/produtos'),
        fetch('/api/diretoria/assinatura'),
        fetch('/api/diretoria/contatos-whatsapp').catch(() => null)
      ]);

      const reqs = await resReq.json();
      const forns = await resForn.json();
      let prods = [];
      try {
        prods = await resProd.json();
      } catch (errP) {
        console.warn('Erro ao carregar /api/produtos:', errP);
      }

      if (resContatosWpp && resContatosWpp.ok) {
        try {
          const listaWpp = await resContatosWpp.json();
          if (Array.isArray(listaWpp)) {
            setContatosWhatsappDiretoria(listaWpp);
          }
        } catch {
          // Resposta de contatos WhatsApp invalida: mantem lista atual
        }
      }

      if (resAssinatura && resAssinatura.ok) {
        try {
          const dataAss = await resAssinatura.json();
          if (dataAss && dataAss.assinatura) {
            setAssinaturaOficialDiretoria(dataAss);
            try {
              localStorage.setItem('assinatura_diretoria', dataAss.assinatura);
              if (dataAss.nome) localStorage.setItem('nome_diretor_aprovador', dataAss.nome);
            } catch {
              // localStorage indisponivel
            }
          }
        } catch {
          // Resposta de assinatura invalida: ignora
        }
      }

      setFornecedores(forns);
      setProdutos(Array.isArray(prods) ? prods : []);

      // Filtrar apenas requisições que estão em "em_orcamento" e garantir códigos únicos por item quando houver múltiplos "NOVO"
      const orcamentos = reqs.filter(r => r.status_compras === 'em_orcamento').map(req => {
        const contagemCodigos = {};
        (req.itens || []).forEach(it => {
          const c = String(it?.codigo || '').trim().toUpperCase();
          contagemCodigos[c] = (contagemCodigos[c] || 0) + 1;
        });

        return {
          ...req,
          itens: (req.itens || []).map((item, idx) => {
            let codFinal = String(item?.codigo || '').trim();
            const codUpper = codFinal.toUpperCase();
            const ehDuplicado = !codFinal || (contagemCodigos[codUpper] > 1 && (codUpper === 'NOVO' || codUpper.startsWith('NOVO') || codUpper === 'S/COD'));
            if (ehDuplicado) {
              codFinal = `NOVO-${idx + 1}`;
            }
            return {
              ...item,
              codigo: codFinal,
              cotacoes: deduplicarCotacoes(item.cotacoes || [])
            };
          })
        };
      });
      setRequisicoes(orcamentos);

      // Carregar rascunhos de textos da IA que foram salvos previamente no BD
      const textosIniciais = {};
      orcamentos.forEach(req => {
        if (req.textosCotacoes) {
          Object.assign(textosIniciais, req.textosCotacoes);
        }
      });
      setTextosCotacoes(textosIniciais);

      // Pré-carrega observações/justificativas existentes para a Diretoria (exclusivas do Comprador)
      const observacoesIniciais = {};
      orcamentos.forEach(req => {
        const obsSalva = req.observacao_envio_diretoria || '';
        if (obsSalva) {
          observacoesIniciais[req.id] = obsSalva;
        }
      });
      setObservacoesEnvio(prev => ({ ...observacoesIniciais, ...prev }));

      // Auto-selecionar vencedores: prioriza vencedores_pre_aprovados (enviados/homologados na Diretoria) e usa menor preço como fallback
      const autoSelecionados = {};
      orcamentos.forEach(req => {
        autoSelecionados[req.id] = {};
        const desmarcadosSet = new Set((req.fornecedores_desmarcados || []).map(idF => String(idF)));
        const mapaPreAprovado = req.vencedores_pre_aprovados || req.vencedores || {};
        req.itens?.forEach(item => {
          if (isItemOcultoOrcamento(item)) return;
          const cotacoesLimpos = deduplicarCotacoes(item.cotacoes || []).filter(
            c => !desmarcadosSet.has(String(c.fornecedorId))
          );
          const cotacoesComPreco = cotacoesLimpos.filter(c => Number(c.valorUnitario) > 0);
          const idPreAprovado = mapaPreAprovado[item.codigo] || mapaPreAprovado[item.id];
          const cotPreAprovada = idPreAprovado
            ? cotacoesLimpos.find(c => String(c.id) === String(idPreAprovado))
            : null;

          if (cotPreAprovada) {
            autoSelecionados[req.id][item.codigo] = cotPreAprovada.id;
          } else if (cotacoesComPreco.length > 0) {
            const qtdPedida = Number(item.quantidade) > 0 ? Number(item.quantidade) : 1;
            const calcularCustoEfetivo = (c) => {
              const det = obterDetalhesCotacaoItem(c, qtdPedida);
              return (det.qtdAtendida > 0 && det.qtdAtendida < qtdPedida)
                ? (det.subtotal / det.qtdAtendida) * qtdPedida
                : det.subtotal;
            };
            const cotacaoVencedora = cotacoesComPreco.reduce((min, atual) => {
              const custoMin = calcularCustoEfetivo(min);
              const custoAtual = calcularCustoEfetivo(atual);
              if (Math.abs(custoAtual - custoMin) > 0.009) return custoAtual < custoMin ? atual : min;
              return obterPrecoUnitarioEquivalente(atual, qtdPedida) < obterPrecoUnitarioEquivalente(min, qtdPedida) ? atual : min;
            });
            autoSelecionados[req.id][item.codigo] = cotacaoVencedora.id;
          }
        });
      });
      setVencedoresItem(prev => {
        const mesclado = { ...autoSelecionados };
        Object.keys(prev || {}).forEach(rId => {
          const reqRef = orcamentos.find(o => o.id === rId);
          if (reqRef && reqRef.status_aprovacao_diretoria === 'AUTORIZADO' && reqRef.vencedores_pre_aprovados) {
            mesclado[rId] = { ...(autoSelecionados[rId] || {}) };
          } else {
            const desmarcadosSet = new Set((reqRef?.fornecedores_desmarcados || []).map(idF => String(idF)));
            const basePrev = { ...(prev[rId] || {}) };
            // Garante que uma seleção local antiga de um fornecedor desmarcado não prevaleça sobre o fallback ativo
            if (reqRef && desmarcadosSet.size > 0) {
              reqRef.itens?.forEach(it => {
                const cotId = basePrev[it.codigo];
                if (cotId) {
                  const cot = (it.cotacoes || []).find(c => String(c.id) === String(cotId));
                  if (cot && desmarcadosSet.has(String(cot.fornecedorId))) {
                    delete basePrev[it.codigo];
                  }
                }
              });
            }
            mesclado[rId] = { ...(autoSelecionados[rId] || {}), ...basePrev };
          }
        });
        return mesclado;
      });

    } catch (err) {
      console.error(err);
    } finally {
      if (!isBackground) setLoading(false);
    }
  };

  const getNomeFornecedor = (fornId) => {
    const f = fornecedores.find(x => x.codigo_cliente_omie == fornId);
    return f ? (f.nome_fantasia || f.razao_social) : 'Fornecedor Desconhecido';
  };

  const isFornecedorDesmarcado = (req, fornId) => {
    if (!Array.isArray(req?.fornecedores_desmarcados)) return false;
    return req.fornecedores_desmarcados.some(idF => String(idF) === String(fornId));
  };

  const filtrarRequisicaoAtivos = (req) => {
    if (!req) return req;
    const desmarcados = req.fornecedores_desmarcados || [];
    const desmarcadosSet = new Set(desmarcados.map(idF => String(idF)));
    return {
      ...req,
      itens: filtrarItensAtivosOrcamento(req.itens || []).map(item => ({
        ...item,
        cotacoes: desmarcadosSet.size > 0
          ? (item.cotacoes || []).filter(c => !desmarcadosSet.has(String(c.fornecedorId)))
          : (item.cotacoes || [])
      }))
    };
  };

  const getPrecoHistoricoOmie = (item) => {
    if (!item) return 0;

    // 1. Prioridade: campos de histórico ou preço já salvos no item
    if (Number(item.ultimo_preco_pago) > 0) return Number(item.ultimo_preco_pago);
    if (Number(item.preco_medio_historico) > 0) return Number(item.preco_medio_historico);
    if (Number(item.valor_unitario) > 0) return Number(item.valor_unitario);
    if (Number(item.valorUnitario) > 0) return Number(item.valorUnitario);
    if (Number(item.preco) > 0) return Number(item.preco);

    // 2. Busca na lista de produtos sincronizados do Omie (produtos_omie)
    const cod = (item.codigo || '').trim().toUpperCase();
    const desc = (item.descricao || '').trim().toUpperCase();

    if (Array.isArray(produtos) && produtos.length > 0) {
      const prod = produtos.find(p => {
        const pCod = (p.codigo || '').trim().toUpperCase();
        const pDesc = (p.descricao || '').trim().toUpperCase();
        if (cod && pCod && cod === pCod) return true;
        if (desc && pDesc && desc === pDesc) return true;
        if (desc && pDesc && (desc.includes(pDesc) || pDesc.includes(desc))) return true;
        return false;
      });

      if (prod) {
        return Number(prod.ultimo_preco_pago || prod.preco_medio_historico || prod.valor_unitario || prod.preco_venda || prod.preco_unitario || 0);
      }
    }

    return 0;
  };

  const toggleExpand = (id) => {
    setExpandido(expandido === id ? null : id);
  };

  const selecionarVencedorGlobal = (reqId, fornId) => {
    const req = requisicoes.find(r => r.id === reqId);
    if (!req) return;
    if (req.status_aprovacao_diretoria === 'AUTORIZADO' || req.status_aprovacao_diretoria === 'AGUARDANDO_DESTRAVAMENTO') {
      alert('Esta cotação já foi homologada e assinada digitalmente pela Diretoria. Os fornecedores vencedores estão bloqueados para emissão do pedido.');
      return;
    }
    if (isFornecedorDesmarcado(req, fornId)) {
      alert('Este fornecedor está desmarcado da cotação. Marque-o novamente para selecioná-lo como vencedor.');
      return;
    }
    const novasSelecoes = { ...vencedoresItem[reqId] };

    filtrarItensAtivosOrcamento(req.itens || []).forEach(item => {
      const cotacoesUnicas = deduplicarCotacoes(item.cotacoes || []);
      const cotFornecedor = cotacoesUnicas.find(c => String(c.fornecedorId) === String(fornId));
      if (cotFornecedor) {
        novasSelecoes[item.codigo] = cotFornecedor.id;
      }
    });

    setVencedoresItem({
      ...vencedoresItem,
      [reqId]: novasSelecoes
    });
  };

  const obterMenorCotacaoItem = (item, req = null) => {
    const desmarcadosSet = req ? new Set((req.fornecedores_desmarcados || []).map(idF => String(idF))) : null;
    return selecionarMenorCotacaoItem(item, desmarcadosSet, req);
  };

  const selecionarMenorPrecoTodos = (reqId) => {
    const req = requisicoes.find(r => r.id === reqId);
    if (!req) return;
    if (req.status_aprovacao_diretoria === 'AUTORIZADO' || req.status_aprovacao_diretoria === 'AGUARDANDO_DESTRAVAMENTO') {
      alert('Esta cotação já foi homologada e assinada digitalmente pela Diretoria. Os fornecedores vencedores estão bloqueados para emissão do pedido.');
      return;
    }
    const novasSelecoes = {};

    filtrarItensAtivosOrcamento(req.itens || []).forEach(item => {
      const menor = obterMenorCotacaoItem(item, req);
      if (menor) {
        novasSelecoes[item.codigo] = menor.id;
      }
    });

    setVencedoresItem(prev => ({
      ...prev,
      [reqId]: novasSelecoes
    }));
  };

  const alternarOcultarItem = async (reqId, item, ocultar = true) => {
    const req = requisicoes.find(r => r.id === reqId);
    if (!req || !item) return;
    if (req.status_aprovacao_diretoria === 'AUTORIZADO' || req.status_aprovacao_diretoria === 'AGUARDANDO_DESTRAVAMENTO') {
      alert('Esta cotação já foi homologada pela Diretoria e não permite ocultar ou reexibir peças.');
      return;
    }

    const itensVisiveisAtuais = filtrarItensAtivosOrcamento(req.itens || []);
    if (ocultar && itensVisiveisAtuais.length <= 1) {
      alert('É obrigatório manter pelo menos 1 peça visível no orçamento. Para descartar toda a requisição, utilize "Cancelar Requisição".');
      return;
    }

    let usuarioNome = 'Comprador (Suprimentos)';
    try {
      const u = JSON.parse(localStorage.getItem('almoxarifado_user') || '{}');
      usuarioNome = (u.nome || u.name || u.username || '').trim() || usuarioNome;
    } catch {
      // fallback padrao
    }

    const chaveLoading = `${reqId}_${item.codigo}`;
    setAlternandoOcultoKey(chaveLoading);
    try {
      const res = await fetch(`/api/requisicoes/${reqId}/alternar-ocultar-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codigo: item.codigo,
          descricao: item.descricao,
          ocultar,
          usuario: usuarioNome
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || 'Falha ao atualizar visibilidade da peça.');
      }

      const reqAtualizada = data.requisicao
        ? {
            ...req,
            ...data.requisicao,
            itens: (data.requisicao.itens || []).map((it) => ({
              ...it,
              cotacoes: deduplicarCotacoes(it.cotacoes || [])
            }))
          }
        : {
            ...req,
            itens: (req.itens || []).map((it) =>
              String(it.codigo) === String(item.codigo) ? { ...it, oculto: ocultar, oculto_orcamento: ocultar } : it
            )
          };

      setRequisicoes(prev => prev.map(r => (r.id === reqId ? reqAtualizada : r)));

      setVencedoresItem(prev => {
        const selecoesReq = { ...(prev[reqId] || {}) };
        if (ocultar) {
          delete selecoesReq[item.codigo];
        } else if (!selecoesReq[item.codigo]) {
          const itemReexibido = (reqAtualizada.itens || []).find(it => String(it.codigo) === String(item.codigo));
          const menor = itemReexibido ? obterMenorCotacaoItem(itemReexibido, reqAtualizada) : null;
          if (menor) selecoesReq[item.codigo] = menor.id;
        }
        return { ...prev, [reqId]: selecoesReq };
      });

      if (ocultar) {
        setOcultosExpandidos(prev => ({ ...prev, [reqId]: prev[reqId] ?? false }));
      }
    } catch (err) {
      console.error('Erro ao alterar visibilidade do item:', err);
      alert('Não foi possível alterar a visibilidade da peça: ' + err.message);
    } finally {
      setAlternandoOcultoKey(null);
    }
  };

  const reexibirTodosItens = async (reqId) => {
    const req = requisicoes.find(r => r.id === reqId);
    if (!req) return;
    if (req.status_aprovacao_diretoria === 'AUTORIZADO' || req.status_aprovacao_diretoria === 'AGUARDANDO_DESTRAVAMENTO') {
      alert('Esta cotação já foi homologada pela Diretoria e não permite reexibir peças.');
      return;
    }

    setAlternandoOcultoKey(`${reqId}_TODOS`);
    try {
      const res = await fetch(`/api/requisicoes/${reqId}/alternar-ocultar-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reexibirTodos: true })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || 'Falha ao reexibir peças ocultas.');
      }

      const reqAtualizada = data.requisicao
        ? {
            ...req,
            ...data.requisicao,
            itens: (data.requisicao.itens || []).map((it) => ({
              ...it,
              cotacoes: deduplicarCotacoes(it.cotacoes || [])
            }))
          }
        : {
            ...req,
            itens: (req.itens || []).map((it) => ({ ...it, oculto: false, oculto_orcamento: false }))
          };

      setRequisicoes(prev => prev.map(r => (r.id === reqId ? reqAtualizada : r)));

      setVencedoresItem(prev => {
        const selecoesReq = { ...(prev[reqId] || {}) };
        (reqAtualizada.itens || []).forEach((it) => {
          if (!isItemOcultoOrcamento(it) && !selecoesReq[it.codigo]) {
            const menor = obterMenorCotacaoItem(it, reqAtualizada);
            if (menor) selecoesReq[it.codigo] = menor.id;
          }
        });
        return { ...prev, [reqId]: selecoesReq };
      });
    } catch (err) {
      console.error('Erro ao reexibir todas as peças:', err);
      alert('Não foi possível reexibir as peças: ' + err.message);
    } finally {
      setAlternandoOcultoKey(null);
    }
  };

  const toggleParticipacaoFornecedor = async (reqId, fornId) => {
    const req = requisicoes.find(r => r.id === reqId);
    if (!req) return;
    if (req.status_aprovacao_diretoria === 'AUTORIZADO' || req.status_aprovacao_diretoria === 'AGUARDANDO_DESTRAVAMENTO') {
      alert('Esta cotação já foi homologada e assinada digitalmente pela Diretoria. Não é possível alterar os fornecedores participantes.');
      return;
    }

    const fornStr = String(fornId);
    const atuais = Array.isArray(req.fornecedores_desmarcados) ? req.fornecedores_desmarcados.map(String) : [];
    const estavaDesmarcado = atuais.includes(fornStr);
    const novaLista = estavaDesmarcado
      ? atuais.filter(idF => idF !== fornStr)
      : [...atuais, fornStr];

    const reqAtualizada = { ...req, fornecedores_desmarcados: novaLista };

    // Atualiza seleção de vencedores caso o fornecedor desmarcado fosse o vencedor de algum item
    setVencedoresItem(prev => {
      const selecoesReq = { ...(prev[reqId] || {}) };
      if (!estavaDesmarcado) {
        reqAtualizada.itens?.forEach(item => {
          const cotAtualId = selecoesReq[item.codigo];
          const cotAtual = (item.cotacoes || []).find(c => String(c.id) === String(cotAtualId));
          if (cotAtual && String(cotAtual.fornecedorId) === fornStr) {
            const menorAtiva = obterMenorCotacaoItem(item, reqAtualizada);
            if (menorAtiva) {
              selecoesReq[item.codigo] = menorAtiva.id;
            } else {
              delete selecoesReq[item.codigo];
            }
          }
        });
      }
      return { ...prev, [reqId]: selecoesReq };
    });

    // Atualização otimista
    setRequisicoes(prev => prev.map(r => r.id === reqId ? reqAtualizada : r));

    try {
      const res = await fetch(`/api/requisicoes/${reqId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fornecedores_desmarcados: novaLista })
      });
      if (!res.ok) throw new Error('Falha ao atualizar participação do fornecedor');
    } catch (err) {
      console.error('Erro ao salvar participação do fornecedor:', err);
      alert('Não foi possível salvar a alteração do fornecedor no banco de dados.');
      fetchDados(true);
    }
  };

  const excluirFornecedorCotacao = async (reqId, fornId) => {
    const req = requisicoes.find(r => r.id === reqId);
    if (!req) return;
    if (req.status_aprovacao_diretoria === 'AUTORIZADO' || req.status_aprovacao_diretoria === 'AGUARDANDO_DESTRAVAMENTO') {
      alert('Esta cotação já foi homologada e assinada digitalmente pela Diretoria. Não é possível excluir fornecedores.');
      return;
    }

    const nomeForn = getNomeFornecedor(fornId);
    const confirmou = window.confirm(
      `Deseja realmente EXCLUIR o fornecedor "${nomeForn}" e remover todas as cotações dele desta requisição?\n\nSe quiser apenas não enviar para a Diretoria mantendo os valores guardados, use o ícone de Desmarcar.`
    );
    if (!confirmou) return;

    const fornStr = String(fornId);
    const novosItens = (req.itens || []).map(item => ({
      ...item,
      cotacoes: (item.cotacoes || []).filter(c => String(c.fornecedorId) !== fornStr)
    }));
    const novaListaDesmarcados = (req.fornecedores_desmarcados || []).map(String).filter(idF => idF !== fornStr);
    const reqAtualizada = {
      ...req,
      itens: novosItens,
      fornecedores_desmarcados: novaListaDesmarcados
    };

    setVencedoresItem(prev => {
      const selecoesReq = { ...(prev[reqId] || {}) };
      req.itens?.forEach(item => {
        const cotAtualId = selecoesReq[item.codigo];
        const cotAtual = (item.cotacoes || []).find(c => String(c.id) === String(cotAtualId));
        if (cotAtual && String(cotAtual.fornecedorId) === fornStr) {
          const itemNovo = novosItens.find(ni => ni.codigo === item.codigo);
          const menorRestante = itemNovo ? obterMenorCotacaoItem(itemNovo, reqAtualizada) : null;
          if (menorRestante) {
            selecoesReq[item.codigo] = menorRestante.id;
          } else {
            delete selecoesReq[item.codigo];
          }
        }
      });
      return { ...prev, [reqId]: selecoesReq };
    });

    setRequisicoes(prev => prev.map(r => r.id === reqId ? reqAtualizada : r));

    try {
      const res = await fetch(`/api/requisicoes/${reqId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itens: novosItens,
          fornecedores_desmarcados: novaListaDesmarcados
        })
      });
      if (!res.ok) throw new Error('Falha ao excluir fornecedor da cotação');
    } catch (err) {
      console.error('Erro ao excluir fornecedor da cotação:', err);
      alert('Não foi possível excluir o fornecedor no banco de dados.');
      fetchDados(true);
    }
  };

  const handleEnviarParaDiretoria = async (req, totalAprovado, breakdown = null) => {
    const vencedoresOriginais = vencedoresItem[req.id] || {};
    const desmarcadosSet = new Set((req.fornecedores_desmarcados || []).map(idF => String(idF)));
    const vencedores = {};

    // Confere se há itens ativos com preços preenchidos entre os fornecedores participantes (não desmarcados)
    const itensAtivosReq = filtrarItensAtivosOrcamento(req.itens || []);
    let temAlgumVencedor = false;
    for (const item of itensAtivosReq) {
      const vId = vencedoresOriginais[item.codigo];
      if (vId) {
        const cot = (item.cotacoes || []).find(c => String(c.id) === String(vId));
        if (cot && !desmarcadosSet.has(String(cot.fornecedorId))) {
          vencedores[item.codigo] = vId;
          temAlgumVencedor = true;
        }
      }
    }

    if (!temAlgumVencedor && itensAtivosReq.length > 0) {
      alert("Atenção: Selecione os fornecedores vencedores (ativos) dos itens antes de enviar à Diretoria.");
      return;
    }

    const justificativaComprador = (observacoesEnvio[req.id] !== undefined
      ? observacoesEnvio[req.id]
      : (req.observacao_envio_diretoria || '')
    ).trim();

    const nomesFornecedoresVencedoresSet = new Set();
    itensAtivosReq.forEach(item => {
      const vId = vencedores[item.codigo];
      if (vId) {
        const cot = (item.cotacoes || []).find(c => String(c.id) === String(vId));
        if (cot && cot.fornecedorId) {
          nomesFornecedoresVencedoresSet.add(getNomeFornecedor(cot.fornecedorId));
        }
      }
    });

    const ehReenvio =
      req.status_aprovacao_diretoria === 'REJEITADO' ||
      Boolean(req.ultima_rejeicao) ||
      (Array.isArray(req.historico_deliberacoes) && req.historico_deliberacoes.length > 0);

    const breakdownFinal = breakdown || calcularBreakdownAprovado(req);

    const itensPendentesDesmembramento = (req.itens || []).filter(isItemOcultoOrcamento);

    setDadosEnvioDiretoriaModal({
      req,
      vencedores,
      desmarcados: Array.from(desmarcadosSet),
      totalAprovado: breakdownFinal.totalGeral || totalAprovado,
      breakdown: breakdownFinal,
      justificativa: justificativaComprador,
      fornecedoresNomes: Array.from(nomesFornecedoresVencedoresSet),
      itensEnviadosQtd: itensAtivosReq.length,
      itensPendentesDesmembramento,
      ehReenvio
    });
  };

  const handleConfirmarEnvioDiretoriaModal = async ({ contatoWhatsapp, mensagemWhatsapp }) => {
    if (!dadosEnvioDiretoriaModal?.req) return;
    const { req, vencedores, desmarcados, totalAprovado, justificativa } = dadosEnvioDiretoriaModal;

    let compradorReal = 'Comprador (Suprimentos)';
    try {
      const u = JSON.parse(localStorage.getItem('almoxarifado_user') || '{}');
      compradorReal = (u.nome || u.name || u.username || u.usuario || '').trim() || compradorReal;
    } catch {
      // fallback padrao
    }

    setEnviandoDiretoriaId(req.id);
    try {
      const res = await fetch(`/api/diretoria/compras/${req.id}/enviar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vencedores,
          valorTotal: totalAprovado,
          compradorNome: compradorReal,
          observacao: justificativa || '',
          observacao_envio_diretoria: justificativa || '',
          fornecedores_desmarcados: desmarcados,
          fretes_por_fornecedor: req.fretes_por_fornecedor || {},
          tipos_frete_por_fornecedor: req.tipos_frete_por_fornecedor || {},
          descontos_por_fornecedor: req.descontos_por_fornecedor || {},
          itens: (req.itens || []).map(item => ({
            ...item,
            cotacoes: (item.cotacoes || []).map(c => ({
              ...c,
              fornecedorNome: getNomeFornecedor(c.fornecedorId)
            }))
          }))
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.erro || 'Falha ao submeter cotação à Diretoria.');

      setDadosEnvioDiretoriaModal(null);

      const filhaCriada = data?.requisicaoFilha || null;
      const avisoDesmembramento = filhaCriada
        ? `\n\nDesmembramento automático: ${filhaCriada.itens?.length || 0} peça(s) pendente(s) foram movidas para a nova requisição ${filhaCriada.codigo_desmembramento || ''} (#${String(filhaCriada.id).slice(-6)}) em Orçamentos.`
        : '';

      if (filhaCriada) {
        setOcultosExpandidos(prev => {
          const copia = { ...prev };
          delete copia[req.id];
          return copia;
        });
      }

      if (contatoWhatsapp && (contatoWhatsapp.whatsappNormalizado || contatoWhatsapp.whatsapp)) {
        const digitos = String(contatoWhatsapp.whatsappNormalizado || contatoWhatsapp.whatsapp).replace(/\D/g, '');
        const numeroNormalizado = digitos.startsWith('55') && digitos.length >= 12 ? digitos : `55${digitos}`;
        const textoCodificado = encodeURIComponent(mensagemWhatsapp || '');
        const urlWhatsapp = `https://api.whatsapp.com/send?phone=${numeroNormalizado}&text=${textoCodificado}`;
        window.open(urlWhatsapp, '_blank', 'noopener,noreferrer');
        if (filhaCriada) {
          alert(`Cotação enviada à Diretoria!${avisoDesmembramento}`);
        }
      } else {
        alert(`Sucesso! Cotação enviada para a Diretoria Executiva com sucesso.${avisoDesmembramento}`);
      }

      window.dispatchEvent(new CustomEvent('compras_contadores_atualizados'));
      fetchDados();
    } catch (err) {
      console.error(err);
      alert('Erro ao enviar para a diretoria: ' + err.message);
    } finally {
      setEnviandoDiretoriaId(null);
    }
  };

  const handleSolicitarAlteracao = async (req) => {
    const motivo = window.prompt(
      `Informe o motivo da solicitação de alteração da Req. #${String(req.id).slice(-6)}:\n\nA Diretoria precisará autorizar antes de a cotação ser liberada para ajustes. Até lá ela permanece travada.`
    );
    if (motivo === null) return;
    if (motivo.trim().length < 5) {
      alert('Informe um motivo com pelo menos 5 caracteres.');
      return;
    }
    let usuarioNome = 'Comprador (Suprimentos)';
    try {
      const u = JSON.parse(localStorage.getItem('almoxarifado_user') || '{}');
      usuarioNome = u.nome || u.username || usuarioNome;
    } catch {
      // usuario nao identificado: usa o padrao
    }
    try {
      const res = await fetch(`/api/requisicoes/${req.id}/solicitar-destravamento`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ motivo: motivo.trim(), usuario: usuarioNome })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Falha ao solicitar alteração.');
      await fetchDados();
      window.dispatchEvent(new CustomEvent('compras_contadores_atualizados'));
      alert('Solicitação enviada à Diretoria. Aguarde a autorização para editar a cotação.');
    } catch (err) {
      alert('Erro ao solicitar alteração: ' + err.message);
    }
  };

  const handleAprovarOrcamento = async (reqId) => {
    const req = requisicoes.find(r => r.id === reqId);

    // Trava de Alçada: Exige homologação prévia da Diretoria Executiva
    if (req && req.status_aprovacao_diretoria !== 'AUTORIZADO') {
      alert("Atenção: Esta cotação ainda não foi homologada pela Diretoria Executiva.\n\nPor favor, clique em 'Enviar p/ Aprovação da Diretoria' e aguarde a autorização digital no Dashboard da Diretoria antes de gerar os pedidos na Omie.");
      return;
    }

    const vencedoresBrutos = vencedoresItem[reqId];
    const vencedores = {};
    if (req && vencedoresBrutos) {
      filtrarItensAtivosOrcamento(req.itens || []).forEach(it => {
        if (vencedoresBrutos[it.codigo]) {
          vencedores[it.codigo] = vencedoresBrutos[it.codigo];
        }
      });
    } else if (vencedoresBrutos) {
      Object.assign(vencedores, vencedoresBrutos);
    }

    if (!vencedores || Object.keys(vencedores).length === 0) {
      alert('Nenhum vencedor selecionado para gerar o pedido.');
      return;
    }

    // Trava de segurança: validar se alguma cotação vencedora selecionada está sem valor ou zerada
    if (req) {
      for (const item of filtrarItensAtivosOrcamento(req.itens || [])) {
        const vencedorId = vencedores[item.codigo];
        if (vencedorId) {
          const cot = (item.cotacoes || []).find(c => c.id === vencedorId);
          if (!cot || !cot.valorUnitario || Number(cot.valorUnitario) <= 0) {
            const fornNome = cot ? getNomeFornecedor(cot.fornecedorId) : 'Selecionado';
            alert(`Atenção: A peça "${item.descricao}" está com a cotação de "${fornNome}" marcada como vencedora, mas o preço ainda não foi informado.\n\nPreencha o valor ou selecione outro fornecedor com preço válido antes de gerar o pedido.`);
            return;
          }
        }
      }
    }

    setGerandoPedidoId(reqId);
    try {
      const response = await fetch(`/api/requisicoes/${reqId}/gerar-pedidos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vencedores })
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Erro ao aprovar orçamento e gerar pedidos');

      // --- SALVAR NO ARQUIVO DE COTAÇÕES (APROVADA) ---
      try {
        const req = requisicoes.find(r => r.id === reqId);
        if (req) {
          const tabelaParaSalvar = [];
          filtrarItensAtivosOrcamento(req.itens || []).forEach(item => {
            const vencedorId = vencedores[item.codigo];
            if (vencedorId) {
              const cot = (item.cotacoes || []).find(c => c.id === vencedorId);
              if (cot) {
                const fornNome = getNomeFornecedor(cot.fornecedorId);
                const det = obterDetalhesCotacaoItem(cot, item.quantidade, item.unidade || 'UN');
                const subTotal = det.subtotal;

                let qtdExibicao = `${det.qtdAtendida} ${item.unidade || 'UN'}`;
                let precoExibicao = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cot.valorUnitario);

                if (det.isEmbalagem) {
                  qtdExibicao = `${det.qtdComprar} ${det.tipoUnidade} (${det.qtdAtendida} ${item.unidade || 'UN'})`;
                  precoExibicao = `${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cot.valorUnitario)}/${det.tipoUnidade} (${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(det.precoUnitarioEquivalente)}/${item.unidade || 'UN'})`;
                }

                tabelaParaSalvar.push([
                  fornNome,
                  item.descricao,
                  qtdExibicao,
                  precoExibicao,
                  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(subTotal)
                ]);
              }
            }
          });

          if (tabelaParaSalvar.length > 0) {
            const reqAtual = data?.requisicao || req;
            const assinaturaDiretoria = reqAtual.assinatura_diretoria
              || assinaturaOficialDiretoria?.assinatura
              || (typeof localStorage !== 'undefined' ? localStorage.getItem('assinatura_diretoria') : null);
            const diretorAprovador = reqAtual.diretor_aprovador
              || reqAtual.diretorAprovador
              || assinaturaOficialDiretoria?.nome
              || (typeof localStorage !== 'undefined' ? localStorage.getItem('nome_diretor_aprovador') : '')
              || 'Kazunori Yamaguchi';
            const dataAprovacaoDiretoria = reqAtual.data_aprovacao_diretoria || reqAtual.dataDeliberacao || new Date().toISOString();
            const totalInvestimento = typeof calcularTotalAprovado === 'function' ? calcularTotalAprovado(reqId) : 0;

            await fetch('/api/cotacoes-arquivadas', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                requisicao_id: String(reqId),
                fornecedor_id: 'MULTIPLOS',
                fornecedor_nome: 'Fornecedores Vencedores',
                tipo_arquivamento: 'APROVADA',
                dados_json: {
                  titulo: `Cotação Homologada - Req #${String(reqId).slice(-6)}`,
                  resumo: `Cotação autorizada pela Diretoria e convertida em Pedidos de Compra na Omie para a Requisição #${String(reqId).slice(-6)}.`,
                  tabela: tabelaParaSalvar,
                  assinatura_diretoria: assinaturaDiretoria,
                  diretor_aprovador: diretorAprovador,
                  data_aprovacao_diretoria: dataAprovacaoDiretoria,
                  status_aprovacao_diretoria: 'AUTORIZADO',
                  pedidos_omie: data?.pedidosGerados || reqAtual.pedidos_omie || [],
                  vencedores: vencedores,
                  total_investimento: totalInvestimento,
                  requisicao_snapshot: {
                    ...reqAtual,
                    assinatura_diretoria: assinaturaDiretoria,
                    diretor_aprovador: diretorAprovador,
                    data_aprovacao_diretoria: dataAprovacaoDiretoria,
                    status_aprovacao_diretoria: 'AUTORIZADO',
                    vencedores: vencedores
                  }
                },
                texto_original_pdf: '',
                usuario_salvamento: 'Comprador (Sistema)'
              })
            });
          }
        }
      } catch (errArq) {
        console.error('Erro ao salvar cotação aprovada no arquivo:', errArq);
      }
      // -------------------------------------------------

      window.dispatchEvent(new CustomEvent('compras_contadores_atualizados'));
      if (data.possuiErrosOmie) {
        alert(data.message || 'Orçamento aprovado com pendência de sincronização na Omie. Verifique na aba Compras / Pedidos.');
      } else {
        alert(`Sucesso! ${data.pedidosGerados?.length || 0} pedido(s) gerado(s) na Omie.`);
      }
      if (setView) {
        setView('compras');
      } else {
        fetchDados();
        setExpandido(null);
      }
    } catch (error) {
      console.error(error);
      alert('Ocorreu um erro ao gerar o pedido: ' + error.message);
    } finally {
      setGerandoPedidoId(null);
    }
  };

  // ----- Garante que o fornecedor exista na cotação para aparecer imediatamente no Resumo e na Matriz -----
  const garantirFornecedorNaCotacao = async (reqId, fornId) => {
    if (!fornId) return false;
    const req = requisicoes.find(r => r.id === reqId);
    if (!req || !req.itens) return false;

    let precisaSalvar = false;
    const novoCotacoes = {};

    const novosItens = req.itens.map((item, idx) => {
      const cotacoesAtuais = item.cotacoes ? [...item.cotacoes] : [];
      const chaveComposta = `${item.codigo}__${(item.descricao || '').trim().toUpperCase()}`;
      novoCotacoes[item.codigo] = [...cotacoesAtuais];
      novoCotacoes[chaveComposta] = [...cotacoesAtuais];
      novoCotacoes[`${item.codigo}__${idx}`] = [...cotacoesAtuais];

      const jaExiste = cotacoesAtuais.some(c => String(c.fornecedorId) === String(fornId));
      if (!jaExiste) {
        precisaSalvar = true;
        const novaCot = {
          id: 'cot_' + Date.now().toString(36) + '_' + Math.random().toString(36).substr(2, 6),
          fornecedorId: String(fornId),
          valorUnitario: '',
          previsaoDias: '',
          frete: 0,
          marca: '',
          origem: 'sistema'
        };
        cotacoesAtuais.push(novaCot);
        novoCotacoes[item.codigo].push(novaCot);
        novoCotacoes[chaveComposta].push(novaCot);
        novoCotacoes[`${item.codigo}__${idx}`].push(novaCot);
      }
      return { ...item, cotacoes: cotacoesAtuais };
    });

    if (precisaSalvar) {
      // 1. Atualização OTIMISTA imediata na memória do React (sem recarregar tela inteira)
      setRequisicoes(prev => prev.map(r => r.id === reqId ? { ...r, itens: novosItens } : r));

      // 2. Persiste no banco de dados MariaDB
      try {
        await fetch(`/api/requisicoes/${reqId}/salvar-cotacoes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cotacoes: novoCotacoes })
        });
        return true;
      } catch (err) {
        console.error('Erro ao garantir fornecedor nas cotações:', err);
      }
    }
    return false;
  };

  // ----- Confirmar Fornecedor e Gerar Link Externo -----
  const confirmarEGerarLink = async (reqId) => {
    if (requisicoes.find(r => r.id === reqId)?.status_aprovacao_diretoria === 'AUTORIZADO' || requisicoes.find(r => r.id === reqId)?.status_aprovacao_diretoria === 'AGUARDANDO_DESTRAVAMENTO') {
      alert('Esta cotação já foi homologada pela Diretoria. Use "Solicitar Alteração" e aguarde a autorização da Diretoria antes de alterar fornecedores.');
      return;
    }
    const fornId = fornecedorSelecionado[reqId];
    if (!fornId) {
      alert('Selecione um fornecedor para confirmar e gerar o link.');
      return;
    }

    setGerandoLink(true);
    try {
      // 1. Garante que o fornecedor entre imediatamente na cotação
      await garantirFornecedorNaCotacao(reqId, fornId);

      // 2. Gera o link seguro para o fornecedor externo
      const response = await fetch('/api/cotacao-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requisicaoId: reqId, fornecedorId: fornId })
      });

      if (!response.ok) throw new Error('Falha ao gerar link');

      const data = await response.json();
      const urlCompleta = `${window.location.origin}${data.link}`;

      setLinksGerados(prev => ({
        ...prev,
        [reqId]: {
          ...prev[reqId],
          [fornId]: { url: urlCompleta, copiado: false }
        }
      }));
    } catch (error) {
      console.error(error);
      alert('Erro ao confirmar fornecedor e gerar o link.');
    } finally {
      setGerandoLink(false);
    }
  };

  const copiarLink = (reqId, fornId, url) => {
    navigator.clipboard.writeText(url);
    setLinksGerados(prev => ({
      ...prev,
      [reqId]: {
        ...prev[reqId],
        [fornId]: { ...prev[reqId]?.[fornId], url, copiado: true }
      }
    }));
    setTimeout(() => {
      setLinksGerados(prev => ({
        ...prev,
        [reqId]: {
          ...prev[reqId],
          [fornId]: { ...prev[reqId][fornId], copiado: false }
        }
      }));
    }, 2000);
  };

  const gerarOuCopiarLinkEspecifico = async (reqId, fornId) => {
    // Se o link já foi gerado, apenas copia novamente
    if (linksGerados[reqId]?.[fornId]?.url) {
      copiarLink(reqId, fornId, linksGerados[reqId][fornId].url);
      return;
    }

    setGerandoLink(fornId);
    try {
      const response = await fetch('/api/cotacao-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requisicaoId: reqId, fornecedorId: fornId })
      });

      if (!response.ok) throw new Error('Falha ao gerar link');

      const data = await response.json();
      const urlCompleta = `${window.location.origin}${data.link}`;

      copiarLink(reqId, fornId, urlCompleta);
    } catch (error) {
      console.error(error);
      alert('Erro ao gerar o link.');
    } finally {
      setGerandoLink(null);
    }
  };

  const baixarCartaCotacaoPDF = async (reqId) => {
    const req = requisicoes.find(r => r.id === reqId);
    if (!req) return;

    const fornId = fornecedorSelecionado[reqId];

    let fornNome = "_________________________________________";

    if (fornId) {
      const precisouSalvar = await garantirFornecedorNaCotacao(reqId, fornId);
      if (precisouSalvar) {
        fetchDados(); // Atualiza a tela para mostrar o fornecedor no Resumo
      }

      fornNome = getNomeFornecedor(fornId);
    }

    const opt = {
      margin: 15,
      filename: `Cotacao_Req_${req.id}_${fornNome.replace(/\s+/g, '_')}.pdf`,
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: { scale: 2 },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
    };

    const element = document.createElement('div');
    element.innerHTML = `
      <div style="font-family: Arial, sans-serif; color: #000; padding: 20px; font-size: 11px;">
        
        <!-- Cabeçalho -->
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 30px;">
          <div style="width: 100px; height: 100px; display: flex; align-items: center; justify-content: center;">
            <img src="${logoYamaguchi}" alt="Logo Yamaguchi" style="max-width: 100%; max-height: 100%; object-fit: contain;" />
          </div>
          <div style="text-align: right; line-height: 1.4;">
            <strong style="font-size: 16px;">KAZUNORI YAMAGUCHI</strong><br/>
            CPF: 042.033.722-91<br/>
            Inscrição Estadual: 151832340<br/>
            RODOVIA PA-140 KM-19, 0 - YAMAVES<br/>
            ZONA RURAL<br/>
            Santo Antônio do Taua - PA - CEP: 68786-000<br/>
            Telefone: (91) 3775-1499
          </div>
        </div>

        <h1 style="font-size: 20px; margin-bottom: 25px;">Carta de Cotação Nº ${req.id}</h1>

        <h2 style="font-size: 14px; margin-bottom: 10px;">Relação de Produtos</h2>
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 30px;">
          <thead>
            <tr style="background-color: #fca5a5; color: #fff;">
              <th style="padding: 6px; text-align: center;" width="5%">Item</th>
              <th style="padding: 6px; text-align: left;" width="15%">Código</th>
              <th style="padding: 6px; text-align: left;" width="40%">Descrição</th>
              <th style="padding: 6px; text-align: center;" width="10%">Quantidade</th>
              <th style="padding: 6px; text-align: center;" width="10%">Preço Unit.</th>
              <th style="padding: 6px; text-align: center;" width="10%">Marca</th>
              <th style="padding: 6px; text-align: center;" width="10%">Prazo</th>
            </tr>
          </thead>
          <tbody>
            ${filtrarItensAtivosOrcamento(req.itens || []).map((item, index) => `
              <tr style="background-color: ${index % 2 === 0 ? '#fff' : '#fef2f2'};">
                <td style="padding: 6px; text-align: center;">${index + 1}</td>
                <td style="padding: 6px;">${item.codigo || '-'}</td>
                <td style="padding: 6px;">${item.descricao}</td>
                <td style="padding: 6px; text-align: center; font-weight: bold;">${formatarQuantidadeComUnidade(item.quantidade, item.unidade)}</td>
                <td style="padding: 6px; border-bottom: 1px dotted #ccc;"></td>
                <td style="padding: 6px; border-bottom: 1px dotted #ccc;"></td>
                <td style="padding: 6px; border-bottom: 1px dotted #ccc;"></td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <div style="line-height: 1.6;">
          <strong>Categoria:</strong> ${req.categoriaCompra || 'Compra de Material Para Uso e Consumo'}<br/>
          <strong>Carta de Cotação - incluído em:</strong> ${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR')}<br/>
        </div>

        <div style="text-align: center; margin-top: 60px; font-size: 10px; color: #666;">
          Gerado em ${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR')} pelo Sistema Almoxarifado<br/>
          Página 1 de 1
        </div>
      </div>
    `;

    html2pdf().set(opt).from(element).save();
  };

  const abrirIA = (reqId, fornId, tipo) => {
    if (requisicoes.find(r => r.id === reqId)?.status_aprovacao_diretoria === 'AUTORIZADO' || requisicoes.find(r => r.id === reqId)?.status_aprovacao_diretoria === 'AGUARDANDO_DESTRAVAMENTO') {
      alert('Esta cotação já foi homologada pela Diretoria. Use "Solicitar Alteração" e aguarde a autorização da Diretoria antes de alterar propostas.');
      return;
    }
    const forn = fornecedores.find(x => String(x.codigo_cliente_omie || x.id || x.codigo) === String(fornId));
    const fornNome = forn ? (forn.nome_fantasia || forn.razao_social) : getNomeFornecedor(fornId);
    const fornCnpj = forn?.cnpj_cpf || '';
    setDadosModalIA({ reqId, fornId, fornNome, fornCnpj, tipo });
    setModalIAAberto(true);
  };

  const gerarResumoFornecedores = (req) => {
    const resumo = {}; // { fornId: { totalItens, valorProdutosBruto, valorDescontoItem, valorDescontos, valorProdutos, valorImpostos, valorTotal, prazos, cotacoes, descontoGeral, descontoGlobalConfig } }

    filtrarItensAtivosOrcamento(req.itens || []).forEach(item => {
      // Garante que cada fornecedor só conte 1 vez por item
      const cotacoesUnicas = deduplicarCotacoes(item.cotacoes || []);

      cotacoesUnicas.forEach(cot => {
        if (!cot || !cot.fornecedorId) return;
        const fornKey = String(cot.fornecedorId);
        const dgForn = obterDescontoGlobalFornecedor(req, fornKey);

        if (!resumo[fornKey]) {
          resumo[fornKey] = {
            totalItens: 0,
            valorProdutosBruto: 0,
            valorProdutosAposDescItem: 0,
            valorDescontoItem: 0,
            valorDescontoGeralItens: 0,
            valorProdutos: 0,
            valorImpostos: 0,
            valorTotal: 0,
            prazos: [],
            cotacoes: [],
            origem: 'sistema',
            descontoGlobalConfig: dgForn,
            descontoGeral: dgForn.tipo === 'percentual' ? dgForn.valor : 0
          };
        }
        if (cot.origem === 'portal') {
          resumo[fornKey].origem = 'portal';
        }
        resumo[fornKey].totalItens += 1;

        const cotEfetiva = dgForn.tipo === 'percentual'
          ? { ...cot, descontoGeral: dgForn.valor }
          : { ...cot, descontoGeral: 0 };

        // Calculo real do subtotal via função centralizada (já aplica descItem, descGeral % e soma IPI/ST)
        const det = obterDetalhesCotacaoItem(cotEfetiva, item.quantidade, item.unidade || 'un');
        resumo[fornKey].valorProdutosBruto += det.valorProdutosBruto;
        resumo[fornKey].valorProdutosAposDescItem += det.subtotalAposDescItem;
        resumo[fornKey].valorDescontoItem += det.valorDescontoItem;
        resumo[fornKey].valorDescontoGeralItens += det.valorDescontoGeral;
        resumo[fornKey].valorProdutos += det.subtotalProdutos;
        resumo[fornKey].valorImpostos += det.valorImposto;
        resumo[fornKey].valorTotal += det.subtotal;

        if (cot.previsaoDias !== undefined && cot.previsaoDias !== null && cot.previsaoDias !== '') {
          resumo[fornKey].prazos.push(cot.previsaoDias);
        }
        resumo[fornKey].cotacoes.push(cot);
      });
    });

    return Object.entries(resumo).map(([fornId, dados]) => {
      const prazosUnicos = [...new Set(dados.prazos)];
      const prazoExibicao = prazosUnicos.join(' / ') || 'A definir';
      const freteForn = Math.max(0, Number(req.fretes_por_fornecedor?.[String(fornId)] || 0) || 0);
      const tipoFrete = String(req.tipos_frete_por_fornecedor?.[String(fornId)] || '').trim().toUpperCase();
      const dg = dados.descontoGlobalConfig || { tipo: 'percentual', valor: 0 };

      let valorProdutosFinal = dados.valorProdutos;
      let valorDescontoGeralFinal = dados.valorDescontoGeralItens;
      if (dg.tipo === 'valor' && dg.valor > 0 && dados.valorProdutosAposDescItem > 0) {
        valorDescontoGeralFinal = Number(Math.min(dg.valor, dados.valorProdutosAposDescItem).toFixed(2));
        valorProdutosFinal = Number(Math.max(0, dados.valorProdutosAposDescItem - valorDescontoGeralFinal).toFixed(2));
      }
      const valorDescontoItemRound = Number(dados.valorDescontoItem.toFixed(2));
      const valorDescontoGeralRound = Number(valorDescontoGeralFinal.toFixed(2));
      const valorDescontosRound = Number((valorDescontoItemRound + valorDescontoGeralRound).toFixed(2));
      const valorImpostosRound = Number(dados.valorImpostos.toFixed(2));
      const temPrecoValido = dados.valorTotal > 0;
      const valorTotalFinal = temPrecoValido
        ? Number((valorProdutosFinal + valorImpostosRound + freteForn).toFixed(2))
        : 0;
      const desmarcado = isFornecedorDesmarcado(req, fornId);

      return {
        fornId,
        ...dados,
        valorProdutosBruto: Number(dados.valorProdutosBruto.toFixed(2)),
        valorDescontoItem: valorDescontoItemRound,
        valorDescontoGeral: valorDescontoGeralRound,
        valorDescontos: valorDescontosRound,
        valorProdutos: Number(valorProdutosFinal.toFixed(2)),
        valorImpostos: valorImpostosRound,
        frete: Number(freteForn.toFixed(2)),
        tipoFrete,
        desmarcado,
        temPrecoValido,
        valorTotal: valorTotalFinal,
        prazoFormatado: prazoExibicao
      };
    }).sort((a, b) => {
      // Fornecedores ativos (marcados) vêm antes dos desmarcados
      if (!a.desmarcado && b.desmarcado) return -1;
      if (a.desmarcado && !b.desmarcado) return 1;

      // Fornecedores com propostas de preço válidas vêm primeiro; os que estão aguardando cotação vêm depois
      if (a.temPrecoValido && !b.temPrecoValido) return -1;
      if (!a.temPrecoValido && b.temPrecoValido) return 1;

      // Prioriza quem tem todos os itens, e depois menor valor
      if (b.totalItens !== a.totalItens) return b.totalItens - a.totalItens;
      return a.valorTotal - b.valorTotal;
    });
  };

  const calcularBreakdownAprovado = (reqOrId) => {
    const req = typeof reqOrId === 'object' ? reqOrId : requisicoes.find(r => r.id === reqOrId);
    if (!req) {
      return { totalProdutosBruto: 0, totalDescontoItem: 0, totalDescontoGeral: 0, totalDescontos: 0, totalProdutos: 0, totalIpi: 0, totalSt: 0, totalImpostos: 0, totalFrete: 0, totalGeral: 0, qtdItensContabilizados: 0 };
    }
    const desmarcadosSet = new Set((req.fornecedores_desmarcados || []).map(idF => String(idF)));
    return calcularBreakdownCotacaoRequisicao(req, {
      vencedoresMap: vencedoresItem[req.id] || {},
      fretesPorFornecedor: req.fretes_por_fornecedor || {},
      descontosPorFornecedor: req.descontos_por_fornecedor || {},
      desmarcadosSet,
      fallbackMenorPreco: false
    });
  };

  const calcularTotalAprovado = (reqId) => calcularBreakdownAprovado(reqId).totalGeral;

  const imprimirSelecaoManual = (req) => {
    imprimirParecerCotacao(filtrarRequisicaoAtivos(req), {
      vencedoresItem: vencedoresItem[req.id],
      fornecedores
    });
  };


  const salvarNovoFornecedor = async () => {
    setSalvandoFornecedor(true);
    try {
      const res = await fetch('/api/fornecedores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(novoForn)
      });
      if (!res.ok) throw new Error('Erro ao salvar fornecedor');
      const fornecedorCriado = await res.json();

      // Atualiza a lista
      setFornecedores([...fornecedores, fornecedorCriado]);

      // Auto-seleciona para a requisição que estava aberta
      if (reqIdParaNovoFornecedor) {
        setFornecedorSelecionado(prev => ({
          ...prev,
          [reqIdParaNovoFornecedor]: fornecedorCriado.codigo_cliente_omie
        }));
      }

      setModalFornecedorAberto(false);
      setNovoForn({ razao_social: '', nome_fantasia: '', cnpj_cpf: '', email: '', cep: '', endereco: '', cidade: '', estado: '' });
    } catch (err) {
      alert('Erro: ' + err.message);
    } finally {
      setSalvandoFornecedor(false);
    }
  };

  if (loading) return <div className={styles.loading}>Carregando orçamentos...</div>;

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.headerTitle}>
          <div className={styles.iconHighlight}>
            <Calculator size={28} />
          </div>
          <div>
            <h2>Aprovação de Orçamentos</h2>
            <p>Análise inteligente de cotações para tomada de decisão de compra</p>
          </div>
        </div>

        <div className={styles.headerActionsGroup}>
          <button
            type="button"
            onClick={() => setModalConfigComprasAberto(true)}
            className={styles.btnConfigEngrenagem}
            title="Configurar WhatsApp da Diretoria para envio de cotações"
          >
            <Settings size={18} />
            <span>WhatsApp Diretoria</span>
          </button>

          {requisicoes.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (expandido) {
                  const reqAtual = requisicoes.find(r => r.id === expandido);
                  if (reqAtual) setReqIdChatGlobal(reqAtual);
                  else setReqIdChatGlobal(requisicoes[0]);
                } else if (!reqIdChatGlobal && requisicoes.length > 0) {
                  setReqIdChatGlobal(requisicoes[0]);
                }
                setModalChatGlobalAberto(true);
              }}
              className={styles.btnIaGlobal}
              title="Abrir Assistente de Inteligência Artificial para análise estratégica de cotações"
            >
              <Sparkles size={18} />
              Agente Compras (IA)
            </button>
          )}
        </div>
      </header>

      <div className={styles.content}>
        {requisicoesFiltradas.length === 0 ? (
          <div className={styles.empty}>
            <PackageCheck size={48} style={{ margin: '0 auto 1rem', opacity: 0.5, color: 'var(--cor-destaque)' }} />
            <h3>Nenhum Orçamento Encontrado</h3>
            <p>
              {requisicoes.length === 0
                ? 'Não há nenhuma requisição aguardando aprovação de cotações no momento.'
                : 'Nenhum orçamento pendente corresponde aos filtros de origem ou data selecionados.'}
            </p>
          </div>
        ) : (
          <div className={styles.lista}>
            {requisicoesFiltradas.map((req) => {
              const isExpanded = expandido === req.id;
              const itensAtivos = filtrarItensAtivosOrcamento(req.itens || []);
              const itensOcultos = (req.itens || []).filter(isItemOcultoOrcamento);
              const fornecedoresResumo = gerarResumoFornecedores(req);
              const fornecedoresAtivos = fornecedoresResumo.filter(f => !f.desmarcado);
              const breakdownAprovado = calcularBreakdownAprovado(req);
              const totalAprovado = breakdownAprovado.totalGeral;
              const bloqueadoDiretoria = req.status_aprovacao_diretoria === 'AUTORIZADO' || req.status_aprovacao_diretoria === 'AGUARDANDO_DESTRAVAMENTO';

              return (
                <div key={req.id} className={`${styles.card} ${isExpanded ? styles.expanded : ''}`}>
                  <CabecalhoCardRequisicao
                    req={req}
                    onClickHeader={() => toggleExpand(req.id)}
                    chipsAdicionais={
                      <>
                        <span className={styles.reqChip || ''} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.76rem', color: 'var(--cor-texto-secundario)', background: 'var(--cor-fundo-sutil)', padding: '2px 8px', borderRadius: '5px', border: '1px solid var(--cor-borda-cartao)' }} title="Fornecedores participantes com cotação">
                          <Building size={12} style={{ color: '#3b82f6' }} />
                          <span>
                            Fornecedores: <strong style={{ color: 'var(--cor-texto-principal)' }}>{fornecedoresAtivos.length}</strong>
                            {fornecedoresAtivos.length !== fornecedoresResumo.length && (
                              <span style={{ opacity: 0.75 }}> / {fornecedoresResumo.length}</span>
                            )}
                          </span>
                        </span>

                        {req.status_aprovacao_diretoria === 'AUTORIZADO' && req.solicitacao_destravamento?.status === 'NEGADO' && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.74rem', fontWeight: 600, padding: '2px 8px', borderRadius: '6px', color: 'var(--cor-texto-secundario)', background: 'var(--cor-fundo-sutil)', border: '1px solid var(--cor-borda-cartao)' }} title="A Diretoria negou a última solicitação de alteração">
                            Alteração negada pela Diretoria: {req.solicitacao_destravamento.motivoNegacao || 'sem justificativa'}
                          </span>
                        )}

                        {/* Status da Diretoria em formato compacto no Cabeçalho */}
                        {req.status_aprovacao_diretoria === 'AUTORIZADO' ? (
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '2px 8px',
                            borderRadius: '6px',
                            fontSize: '0.74rem',
                            fontWeight: '700',
                            background: 'rgba(16, 185, 129, 0.15)',
                            color: '#059669',
                            border: '1px solid rgba(16, 185, 129, 0.4)',
                            whiteSpace: 'nowrap'
                          }} title={`Autorizado pela Diretoria por ${req.diretor_aprovador || 'Diretoria'} em ${req.data_aprovacao_diretoria ? new Date(req.data_aprovacao_diretoria).toLocaleString('pt-BR') : ''}`}>
                            <CheckCircle2 size={12} />
                            <span>Autorizado Diretoria</span>
                          </span>
                        ) : req.status_aprovacao_diretoria === 'AGUARDANDO_AUTORIZACAO' ? (
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '2px 8px',
                            borderRadius: '6px',
                            fontSize: '0.74rem',
                            fontWeight: '700',
                            background: 'rgba(255, 107, 0, 0.12)',
                            color: 'var(--cor-destaque, #ff6b00)',
                            border: '1px solid rgba(255, 107, 0, 0.45)',
                            boxShadow: '0 1px 3px rgba(255, 107, 0, 0.1)',
                            whiteSpace: 'nowrap'
                          }} title={`Aguardando deliberação da Diretoria. ${req.data_envio_diretoria ? `Enviado em ${new Date(req.data_envio_diretoria).toLocaleDateString('pt-BR')} às ${new Date(req.data_envio_diretoria).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}`}>
                            <Clock size={12} />
                            <span>Aguardando Diretoria</span>
                          </span>
                        ) : req.status_aprovacao_diretoria === 'REJEITADO' ? (
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '2px 8px',
                            borderRadius: '6px',
                            fontSize: '0.74rem',
                            fontWeight: '700',
                            background: 'rgba(239, 68, 68, 0.15)',
                            color: '#dc2626',
                            border: '1px solid rgba(239, 68, 68, 0.45)',
                            whiteSpace: 'nowrap'
                          }} title={`Rejeitado pela Diretoria: ${req.motivo_rejeicao_diretoria || 'Sem justificativa'}`}>
                            <XCircle size={12} />
                            <span>Rejeitado Diretoria</span>
                          </span>
                        ) : (
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '2px 8px',
                            borderRadius: '6px',
                            fontSize: '0.74rem',
                            fontWeight: '600',
                            background: 'var(--cor-fundo-cartao)',
                            color: 'var(--cor-texto-secundario)',
                            border: '1px solid var(--cor-borda-cartao)',
                            whiteSpace: 'nowrap'
                          }} title="Cotação requer homologação prévia da Diretoria para gerar pedidos">
                            <Lock size={12} />
                            <span>Requer Homologação</span>
                          </span>
                        )}
                      </>
                    }
                    badgeExtra={
                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '3px 9px',
                        borderRadius: '12px',
                        fontSize: '0.74rem',
                        fontWeight: '700',
                        background: 'rgba(255, 107, 0, 0.12)',
                        color: 'var(--cor-destaque)',
                        border: '1px solid rgba(255, 107, 0, 0.3)'
                      }}>
                        <Calculator size={12} /> Mapa de Cotações
                      </span>
                    }
                    acoesDireita={isExpanded ? <ChevronUp size={22} style={{ color: 'var(--cor-texto-secundario)' }} /> : <ChevronDown size={22} style={{ color: 'var(--cor-texto-secundario)' }} />}
                  />

                  {isExpanded && (
                    <div className={styles.cardBody}>

                      {/* Painel de Geração de Link */}
                      <div style={{ background: 'var(--cor-fundo-secundario)', padding: '15px', borderRadius: '8px', marginBottom: '20px', border: '1px solid var(--cor-borda-cartao)', display: 'flex', flexWrap: 'wrap', gap: '15px', alignItems: 'center' }}>
                        <div style={{ flex: 1, minWidth: '250px' }}>
                          <h4 style={{ margin: '0 0 10px 0', fontSize: '0.95rem', color: 'var(--cor-texto-principal)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <Link size={16} color="var(--cor-destaque)" /> Enviar para Fornecedor Externo
                          </h4>
                          <FornecedorAutocomplete
                            reqId={req.id}
                            fornecedores={fornecedores}
                            valorSelecionado={fornecedorSelecionado[req.id]}
                            setValorSelecionado={(valor) => setFornecedorSelecionado({ ...fornecedorSelecionado, [req.id]: valor })}
                            onOpenModal={() => {
                              setReqIdParaNovoFornecedor(req.id);
                              setModalFornecedorAberto(true);
                            }}
                          />
                        </div>

                        <div style={{ display: 'flex', gap: '8px', marginTop: 'auto', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => confirmarEGerarLink(req.id)}
                            disabled={gerandoLink || !fornecedorSelecionado[req.id]}
                            style={{ height: '38px', padding: '0 16px', background: 'var(--cor-destaque)', color: 'var(--cor-texto-inverso)', border: 'none', borderRadius: '4px', cursor: (gerandoLink || !fornecedorSelecionado[req.id]) ? 'not-allowed' : 'pointer', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.88rem', boxShadow: '0 2px 8px rgba(255, 107, 0, 0.25)' }}
                            title="Confirmar este fornecedor na cotação imediatamente e gerar link para resposta online"
                          >
                            <CheckCircle size={16} /> {gerandoLink ? 'Confirmando...' : 'Confirmar e Gerar Link'}
                          </button>

                          <button
                            type="button"
                            onClick={() => baixarCartaCotacaoPDF(req.id)}
                            disabled={!fornecedorSelecionado[req.id]}
                            style={{ height: '38px', padding: '0 14px', background: 'var(--cor-fundo-cartao)', color: 'var(--cor-destaque)', border: '1px solid var(--cor-destaque)', borderRadius: '4px', cursor: !fornecedorSelecionado[req.id] ? 'not-allowed' : 'pointer', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.88rem' }}
                            title="Confirmar fornecedor e baixar Cotação em PDF para envio"
                          >
                            <Download size={16} /> Cotação em PDF
                          </button>
                        </div>

                        {fornecedorSelecionado[req.id] && linksGerados[req.id]?.[fornecedorSelecionado[req.id]] && (
                          <div style={{ width: '100%', background: 'var(--cor-fundo-cartao)', border: '1px dashed var(--cor-borda-cartao)', padding: '12px 14px', borderRadius: '6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', flex: 1, minWidth: '250px' }}>
                              <span style={{ fontSize: '0.78rem', color: 'var(--cor-sucesso)', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                <Check size={14} /> Fornecedor confirmado na cotação! Link do Portal:
                              </span>
                              <span style={{ fontSize: '0.84rem', color: 'var(--cor-texto-principal)', wordBreak: 'break-all' }}>
                                {linksGerados[req.id][fornecedorSelecionado[req.id]].url}
                              </span>
                            </div>
                            <button
                              onClick={() => copiarLink(req.id, fornecedorSelecionado[req.id], linksGerados[req.id][fornecedorSelecionado[req.id]].url)}
                              style={{ background: 'var(--cor-fundo-sutil)', border: '1px solid var(--cor-borda-cartao)', padding: '6px 14px', borderRadius: '4px', cursor: 'pointer', color: 'var(--cor-destaque)', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 'bold', fontSize: '0.85rem' }}
                            >
                              {linksGerados[req.id][fornecedorSelecionado[req.id]].copiado ? <><Check size={16} color="var(--cor-sucesso)" /> Copiado!</> : <><Copy size={16} /> Copiar Link</>}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Resumo Mastigado */}
                      <div style={{ marginBottom: '30px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px', flexWrap: 'wrap', gap: '10px' }}>
                          <h4 style={{ color: 'var(--cor-texto-principal)', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <CheckCircle size={18} color="var(--cor-sucesso)" />
                            Resumo por Fornecedor (Oportunidades de Compra Única)
                          </h4>

                          <div style={{ display: 'flex', gap: '10px' }}>
                            <button
                              type="button"
                              onClick={() => {
                                setReqIdChatGlobal(req);
                                setModalChatGlobalAberto(true);
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '6px 14px',
                                background: 'linear-gradient(135deg, rgba(255, 107, 0, 0.12), rgba(16, 185, 129, 0.12))',
                                border: '1px solid var(--cor-destaque)',
                                borderRadius: '4px',
                                cursor: 'pointer',
                                color: 'var(--cor-destaque)',
                                fontWeight: 'bold',
                                fontSize: '0.8rem',
                                transition: 'all 0.2s',
                                boxShadow: '0 2px 8px rgba(255, 107, 0, 0.15)'
                              }}
                              onMouseOver={(e) => e.currentTarget.style.transform = 'translateY(-1px)'}
                              onMouseOut={(e) => e.currentTarget.style.transform = 'translateY(0)'}
                              title="Abrir o Consultor IA para analisar as 3 propostas desta requisição"
                            >
                              <Sparkles size={14} /> Consultor IA
                            </button>

                            <button
                              onClick={() => fetchDados(false)}
                              style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', background: 'var(--cor-fundo-cartao)', border: '1px solid var(--cor-borda-cartao)', borderRadius: '4px', cursor: 'pointer', color: 'var(--cor-texto-principal)', fontWeight: 'bold', fontSize: '0.8rem', transition: 'all 0.2s' }}
                              onMouseOver={(e) => e.currentTarget.style.background = 'var(--cor-fundo-sutil)'}
                              onMouseOut={(e) => e.currentTarget.style.background = 'var(--cor-fundo-cartao)'}
                              title="Buscar novas respostas dos fornecedores"
                            >
                              <RefreshCw size={14} /> Atualizar Cotações
                            </button>
                          </div>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {fornecedoresResumo.map((resumo, idx) => {
                            const isDesmarcado = resumo.desmarcado;
                            const bgCard = isDesmarcado
                              ? 'rgba(148, 163, 184, 0.05)'
                              : (resumo.origem === 'portal' ? 'rgba(16, 185, 129, 0.08)' : (resumo.temPrecoValido ? 'rgba(255, 107, 0, 0.08)' : 'rgba(148, 163, 184, 0.08)'));
                            const borderCard = isDesmarcado
                              ? '1px dashed rgba(148, 163, 184, 0.4)'
                              : `1px solid ${resumo.origem === 'portal' ? 'rgba(16, 185, 129, 0.35)' : (resumo.temPrecoValido ? 'rgba(255, 107, 0, 0.35)' : 'rgba(148, 163, 184, 0.35)')}`;
                            const borderLeftCard = isDesmarcado
                              ? '4px solid #94a3b8'
                              : `4px solid ${(idx === 0 && resumo.temPrecoValido) ? 'var(--cor-destaque)' : (resumo.origem === 'portal' ? 'var(--cor-sucesso)' : (resumo.temPrecoValido ? '#f97316' : '#94a3b8'))}`;

                            return (
                              <div key={resumo.fornId}
                                onClick={() => setModalPlanilha({ req, fornId: resumo.fornId, resumo })}
                                style={{
                                  background: bgCard,
                                  border: borderCard,
                                  borderLeft: borderLeftCard,
                                  padding: '8px 14px', borderRadius: '6px',
                                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                  cursor: 'pointer', transition: 'all 0.15s',
                                  opacity: isDesmarcado ? 0.62 : 1
                                }}
                                onMouseOver={(e) => e.currentTarget.style.background = 'var(--cor-fundo-sutil-forte)'}
                                onMouseOut={(e) => e.currentTarget.style.background = bgCard}
                                title={isDesmarcado ? 'Desmarcado (não participa da cotação nem do envio à Diretoria)' : (idx === 0 && resumo.temPrecoValido ? "Melhor Opção Geral" : (resumo.temPrecoValido ? "" : "Cotação em aberto (aguardando envio de proposta)"))}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flex: 1, minWidth: 0 }}>
                                  <button
                                    type="button"
                                    disabled={bloqueadoDiretoria}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleParticipacaoFornecedor(req.id, resumo.fornId);
                                    }}
                                    title={bloqueadoDiretoria
                                      ? 'Cotação já homologada pela Diretoria'
                                      : (isDesmarcado
                                        ? 'Desmarcado — clique para marcar e incluir novamente na cotação e envio à Diretoria'
                                        : 'Participando da cotação — clique para desmarcar e não enviar à Diretoria')}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      padding: '4px',
                                      borderRadius: '4px',
                                      border: `1px solid ${isDesmarcado ? 'var(--cor-borda-cartao)' : 'rgba(16, 185, 129, 0.4)'}`,
                                      background: isDesmarcado ? 'var(--cor-fundo-cartao)' : 'rgba(16, 185, 129, 0.12)',
                                      color: isDesmarcado ? 'var(--cor-texto-secundario)' : 'var(--cor-sucesso)',
                                      cursor: bloqueadoDiretoria ? 'not-allowed' : 'pointer',
                                      flexShrink: 0
                                    }}
                                  >
                                    {isDesmarcado ? <Square size={15} /> : <CheckSquare size={15} />}
                                  </button>

                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: '180px', maxWidth: '300px', overflow: 'hidden' }}>
                                    <strong style={{
                                      fontSize: '0.9rem',
                                      color: 'var(--cor-texto-principal)',
                                      whiteSpace: 'nowrap',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      textDecoration: isDesmarcado ? 'line-through' : 'none'
                                    }}>
                                      {getNomeFornecedor(resumo.fornId)}
                                    </strong>
                                    {isDesmarcado && (
                                      <span style={{
                                        fontSize: '0.68rem',
                                        fontWeight: 700,
                                        padding: '1px 6px',
                                        borderRadius: '4px',
                                        background: 'rgba(148, 163, 184, 0.18)',
                                        color: 'var(--cor-texto-secundario)',
                                        whiteSpace: 'nowrap',
                                        flexShrink: 0
                                      }}>
                                        Desmarcado
                                      </span>
                                    )}
                                  </div>
                                    <span style={{ fontSize: '0.8rem', color: 'var(--cor-texto-secundario)', whiteSpace: 'nowrap' }}>
                                      Itens: <strong style={{ color: resumo.totalItens === itensAtivos.length ? 'var(--cor-sucesso)' : 'var(--cor-destaque, #ff6b00)' }}>{resumo.totalItens}/{itensAtivos.length}</strong>
                                    </span>
                                  <span style={{ fontSize: '0.8rem', color: 'var(--cor-texto-secundario)', whiteSpace: 'nowrap' }}>
                                    Prazo: <strong>{resumo.prazoFormatado} {resumo.prazoFormatado.match(/^[0-9 /]+$/) ? 'dias' : ''}</strong>
                                  </span>
                                  {resumo.valorDescontos > 0 && (
                                    <span style={{ fontSize: '0.75rem', color: 'var(--cor-sucesso)', fontWeight: 700, whiteSpace: 'nowrap' }}>
                                      - Desc: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(resumo.valorDescontos)}
                                    </span>
                                  )}
                                  {resumo.valorImpostos > 0 && (
                                    <span style={{ fontSize: '0.75rem', color: 'var(--cor-destaque)', fontWeight: 700, whiteSpace: 'nowrap' }}>
                                      + Imp: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(resumo.valorImpostos)}
                                    </span>
                                  )}
                                  {resumo.frete > 0 && (
                                    <span style={{ fontSize: '0.75rem', color: 'var(--cor-destaque)', fontWeight: 700, whiteSpace: 'nowrap' }}>
                                      + Frete{resumo.tipoFrete ? ` (${resumo.tipoFrete})` : ''}: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(resumo.frete)}
                                    </span>
                                  )}
                                  <strong style={{ fontSize: '1rem', color: (!isDesmarcado && idx === 0 && resumo.temPrecoValido) ? 'var(--cor-destaque)' : 'var(--cor-texto-principal)', marginLeft: 'auto', whiteSpace: 'nowrap' }}>
                                    {resumo.temPrecoValido ? (
                                      new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(resumo.valorTotal)
                                    ) : (
                                      <span style={{ fontSize: '0.85rem', color: 'var(--cor-destaque, #ff6b00)', fontWeight: '700' }}>Aguardando Cotação</span>
                                    )}
                                  </strong>
                                </div>

                                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginLeft: '16px' }} onClick={(e) => e.stopPropagation()}>
                                  <button
                                    onClick={() => baixarCartaCotacaoPDF(req.id, resumo.fornId)}
                                    title="Baixar Cotação em PDF deste Fornecedor"
                                    style={{
                                      padding: '4px 8px', borderRadius: '4px', cursor: 'pointer',
                                      background: 'rgba(239, 68, 68, 0.1)',
                                      border: '1px solid rgba(239, 68, 68, 0.3)',
                                      color: '#ef4444',
                                      display: 'flex', alignItems: 'center', gap: '4px', fontWeight: '600', fontSize: '0.75rem'
                                    }}
                                  >
                                    <Download size={14} /> PDF
                                  </button>
                                  <button
                                    onClick={() => gerarOuCopiarLinkEspecifico(req.id, resumo.fornId)}
                                    title="Copiar Link para este fornecedor"
                                    style={{
                                      padding: '4px 8px', borderRadius: '4px', cursor: 'pointer',
                                      background: resumo.origem === 'portal' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(14, 165, 233, 0.15)',
                                      border: `1px solid ${resumo.origem === 'portal' ? 'rgba(16, 185, 129, 0.4)' : 'rgba(14, 165, 233, 0.4)'}`,
                                      color: resumo.origem === 'portal' ? 'var(--cor-sucesso)' : '#0ea5e9',
                                      display: 'flex', alignItems: 'center', gap: '4px', fontWeight: '600', fontSize: '0.75rem'
                                    }}
                                  >
                                    {gerandoLink === resumo.fornId ? 'Gerando...' : linksGerados[req.id]?.[resumo.fornId]?.copiado ? <><Check size={14} color="var(--cor-sucesso)" /> Copiado</> : resumo.origem === 'portal' ? <><Check size={14} /> Link OK</> : <><Link size={14} /> Link</>}
                                  </button>

                                  <button
                                    onClick={() => abrirIA(req.id, resumo.fornId, 'pdf')}
                                    title="Ler Orçamento em PDF"
                                    style={{
                                      padding: '4px 8px', borderRadius: '4px', cursor: 'pointer',
                                      background: textosCotacoes[`${req.id}_${resumo.fornId}`] ? 'rgba(16, 185, 129, 0.15)' : 'rgba(192, 38, 211, 0.15)',
                                      border: `1px solid ${textosCotacoes[`${req.id}_${resumo.fornId}`] ? 'rgba(16, 185, 129, 0.4)' : 'rgba(192, 38, 211, 0.4)'}`,
                                      color: textosCotacoes[`${req.id}_${resumo.fornId}`] ? 'var(--cor-sucesso)' : '#c026d3',
                                      display: 'flex', alignItems: 'center', gap: '4px', fontWeight: '600', fontSize: '0.75rem'
                                    }}
                                  >
                                    {textosCotacoes[`${req.id}_${resumo.fornId}`] ? <><Check size={14} /> PDF OK</> : <><FileText size={14} /> IA PDF</>}
                                  </button>

                                  <button
                                    type="button"
                                    disabled={isDesmarcado || bloqueadoDiretoria}
                                    onClick={() => selecionarVencedorGlobal(req.id, resumo.fornId)}
                                    style={{
                                      padding: '4px 10px', borderRadius: '4px', cursor: (isDesmarcado || bloqueadoDiretoria) ? 'not-allowed' : 'pointer', fontWeight: '600',
                                      background: 'var(--cor-fundo-cartao)', border: '1px solid var(--cor-borda-cartao)', color: 'var(--cor-texto-principal)', transition: 'all 0.2s',
                                      fontSize: '0.75rem', opacity: (isDesmarcado || bloqueadoDiretoria) ? 0.5 : 1
                                    }}
                                    onMouseOver={(e) => { if (!isDesmarcado && !bloqueadoDiretoria) e.currentTarget.style.background = 'var(--cor-fundo-sutil)'; }}
                                    onMouseOut={(e) => e.currentTarget.style.background = 'var(--cor-fundo-cartao)'}
                                  >
                                    Selecionar principal
                                  </button>

                                  <button
                                    type="button"
                                    disabled={bloqueadoDiretoria}
                                    onClick={() => excluirFornecedorCotacao(req.id, resumo.fornId)}
                                    title={bloqueadoDiretoria ? 'Cotação já homologada pela Diretoria' : `Excluir ${getNomeFornecedor(resumo.fornId)} desta cotação`}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      padding: '5px 7px',
                                      borderRadius: '4px',
                                      background: 'rgba(239, 68, 68, 0.1)',
                                      border: '1px solid rgba(239, 68, 68, 0.3)',
                                      color: 'var(--cor-erro)',
                                      cursor: bloqueadoDiretoria ? 'not-allowed' : 'pointer',
                                      opacity: bloqueadoDiretoria ? 0.45 : 1
                                    }}
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Matriz Comparativa de Cotações (Opção A) */}
                      <div className={styles.matrizSecao}>
                        <div className={styles.matrizHeaderBar}>
                          <div className={styles.matrizTituloWrapper}>
                            <h4 className={styles.matrizTitulo}>
                              <Calculator size={18} color="var(--cor-destaque)" />
                              Matriz Comparativa por Item
                            </h4>
                            <span className={styles.matrizBadgeContador}>
                              {itensAtivos.length} {itensAtivos.length === 1 ? 'peça' : 'peças'} • {fornecedoresAtivos.length} fornecedor{fornecedoresAtivos.length === 1 ? '' : 'es'} ativo{fornecedoresAtivos.length === 1 ? '' : 's'}
                            </span>
                          </div>

                          <div className={styles.matrizAcoesTopo}>
                            <div className={styles.matrizLegenda}>
                              <span className={styles.legendaItem}>
                                <span className={styles.dotVencedor}></span> Selecionado
                              </span>
                              <span className={styles.legendaItem}>
                                <span className={styles.dotMenor}></span> Menor Preço
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => setReqParaAnalise(req)}
                              className={styles.btnAnaliseGrafica}
                              title="Abrir análise gráfica e detalhamento completo das propostas por peça"
                            >
                              <BarChart2 size={14} />
                              Análise Comparativa
                            </button>

                            <button
                              type="button"
                              onClick={() => selecionarMenorPrecoTodos(req.id)}
                              className={styles.btnMenorPrecoTodos}
                              title="Selecionar automaticamente a oferta mais barata em todas as peças"
                            >
                              <Sparkles size={14} />
                              Aplicar Menor Preço em Todos
                            </button>
                          </div>
                        </div>

                        {fornecedoresAtivos.length === 0 ? (
                          <div style={{ padding: '24px', textAlign: 'center', color: 'var(--cor-texto-secundario)', background: 'var(--cor-fundo-cartao)', borderRadius: '8px', border: '1px dashed var(--cor-borda-cartao)' }}>
                            <AlertTriangle size={24} style={{ color: 'var(--cor-destaque)', marginBottom: '8px' }} />
                            <p style={{ margin: 0, fontWeight: '600', color: 'var(--cor-texto-principal)' }}>
                              {fornecedoresResumo.length > 0
                                ? 'Todos os fornecedores estão desmarcados da cotação.'
                                : 'Nenhum fornecedor participante encontrado para esta requisição.'}
                            </p>
                            <span style={{ fontSize: '0.85rem' }}>
                              {fornecedoresResumo.length > 0
                                ? 'Marque pelo menos um fornecedor acima para comparar e enviar para a Diretoria.'
                                : 'Gere um link acima ou insira propostas na etapa de Concorrência.'}
                            </span>
                          </div>
                        ) : (
                          <div className={styles.matrizScrollWrapper}>
                            <table className={styles.tabelaMatriz}>
                              <thead>
                                <tr>
                                  <th className={styles.thProduto}>Produto / Solicitação</th>
                                  <th className={styles.thQtd}>Qtd</th>
                                  {fornecedoresAtivos.map(fResumo => {
                                    const nomeForn = getNomeFornecedor(fResumo.fornId);
                                    return (
                                      <th key={fResumo.fornId} className={styles.thFornecedor}>
                                        <div className={styles.thFornecedorBox}>
                                          <div className={styles.thFornecedorNome} title={nomeForn}>
                                            {nomeForn}
                                          </div>
                                          <div className={styles.thFornecedorMeta}>
                                            <span>
                                              {fResumo.temPrecoValido
                                                ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(fResumo.valorTotal)
                                                : 'Aguardando'}
                                            </span>
                                            <button
                                              type="button"
                                              className={styles.btnMiniEscolherTodos}
                                              onClick={() => selecionarVencedorGlobal(req.id, fResumo.fornId)}
                                              title={`Escolher ${nomeForn} para todos os itens cotados`}
                                            >
                                              Escolher todos
                                            </button>
                                          </div>
                                        </div>
                                      </th>
                                    );
                                  })}
                                  <th className={styles.thVencedor}>Opção Selecionada</th>
                                </tr>
                              </thead>
                              <tbody>
                                {itensAtivos.map(item => {
                                  const cotacoesItem = deduplicarCotacoes(item.cotacoes || []);
                                  const menorCotacao = obterMenorCotacaoItem(item, req);
                                  const vencedorAtual = vencedoresItem[req.id]?.[item.codigo];
                                  const cotVencedoraRaw = cotacoesItem.find(c => c.id === vencedorAtual);
                                  const cotVencedora = (cotVencedoraRaw && !isFornecedorDesmarcado(req, cotVencedoraRaw.fornecedorId)) ? cotVencedoraRaw : null;
                                  const ocultandoEste = alternandoOcultoKey === `${req.id}_${item.codigo}`;
                                  const desabilitarOcultar = bloqueadoDiretoria || ocultandoEste || itensAtivos.length <= 1;

                                  return (
                                    <tr key={item.codigo}>
                                      {/* Coluna 1: Produto */}
                                      <td className={styles.tdProduto}>
                                        <div className={styles.produtoBox}>
                                          <div className={styles.produtoTopoLinha}>
                                            <span className={styles.produtoCodigo}>{item.codigo}</span>
                                            <button
                                              type="button"
                                              className={styles.btnOcultarItem}
                                              disabled={desabilitarOcultar}
                                              onClick={() => alternarOcultarItem(req.id, item, true)}
                                              title={
                                                bloqueadoDiretoria
                                                  ? 'Cotação já homologada pela Diretoria'
                                                  : itensAtivos.length <= 1
                                                    ? 'É obrigatório manter pelo menos 1 peça visível no orçamento'
                                                    : 'Deixar esta peça pendente para a próxima cotação (não envia à Diretoria e desmembra automaticamente para nova requisição ao enviar)'
                                              }
                                            >
                                              <Clock size={12} />
                                              <span>{ocultandoEste ? 'Movendo...' : 'Pendente'}</span>
                                            </button>
                                          </div>
                                          <p className={styles.produtoDescricao} title={item.descricao}>
                                            {item.descricao}
                                          </p>
                                          {detectarMarca(null, item) !== '-' && (
                                            <span className={styles.produtoMarca}>
                                              Ref. Marca: {detectarMarca(null, item)}
                                            </span>
                                          )}
                                        </div>
                                      </td>

                                      {/* Coluna 2: Qtd */}
                                      <td className={styles.tdQtd} title={`Unidade: ${item.unidade || 'UN'}`}>
                                        <span className={styles.qtdValor}>{formatarQuantidadeComUnidade(item.quantidade, item.unidade)}</span>
                                      </td>

                                      {/* Colunas Fornecedores */}
                                      {fornecedoresAtivos.map(fResumo => {
                                        const cot = cotacoesItem.find(c => String(c.fornecedorId) === String(fResumo.fornId));

                                        if (!cot) {
                                          return (
                                            <td key={fResumo.fornId} className={styles.tdCelulaVazia} title="Este fornecedor não ofertou este item">
                                              —
                                            </td>
                                          );
                                        }

                                        const isVencedor = vencedorAtual === cot.id;
                                        const temPreco = Number(cot.valorUnitario) > 0;
                                        const isMenor = menorCotacao && menorCotacao.id === cot.id && temPreco;
                                        const unidadeItem = item.unidade || 'UN';
                                        const detCot = obterDetalhesCotacaoItemComDescontoGlobal(cot, item.quantidade, req, unidadeItem);
                                        const subtotal = detCot.subtotal;
                                        const tipo = detCot.tipoUnidade;
                                        const capacidade = detCot.capacidade;
                                        const isEmbalagem = detCot.isEmbalagem;
                                        const qtdEmbalagens = detCot.qtdComprar;
                                        const precoEquivalente = detCot.precoUnitarioEquivalente;

                                        return (
                                          <td
                                            key={fResumo.fornId}
                                            className={`${styles.tdCelulaCotacao} ${isVencedor ? styles.tdCelulaVencedora : ''}`}
                                            onClick={() => {
                                              if (req.status_aprovacao_diretoria === 'AUTORIZADO' || req.status_aprovacao_diretoria === 'AGUARDANDO_DESTRAVAMENTO') {
                                                alert('Esta cotação já foi homologada e assinada digitalmente pela Diretoria. Os fornecedores vencedores estão bloqueados para emissão do pedido.');
                                                return;
                                              }
                                              setVencedoresItem(prev => ({
                                                ...prev,
                                                [req.id]: { ...(prev[req.id] || {}), [item.codigo]: cot.id }
                                              }));
                                            }}
                                            title={`Clique para selecionar ${getNomeFornecedor(cot.fornecedorId)} neste item`}
                                          >
                                            <div className={styles.celulaCotacaoConteudo}>
                                              <div className={styles.celulaRadioWrapper}>
                                                <input
                                                  type="radio"
                                                  name={`vencedor-${req.id}-${item.codigo}`}
                                                  checked={isVencedor}
                                                  onChange={() => { }}
                                                />
                                              </div>

                                              {temPreco ? (
                                                <div className={styles.celulaValores}>
                                                  <div className={styles.celulaPrecoLinha}>
                                                    <span className={styles.celulaPrecoUnit}>
                                                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cot.valorUnitario)}
                                                      {isEmbalagem && (
                                                        <span style={{ fontSize: '0.65rem', color: 'var(--cor-texto-secundario)', marginLeft: '3px', fontWeight: 'normal' }}>
                                                          /{tipo} ({capacidade}{unidadeItem})
                                                        </span>
                                                      )}
                                                    </span>
                                                    {isMenor && (
                                                      <span className={styles.badgeMenorPreco} title="Menor preço equivalente por unidade base">
                                                        ★ Menor
                                                      </span>
                                                    )}
                                                  </div>
                                                  {isEmbalagem && (
                                                    <div style={{ fontSize: '0.70rem', color: 'var(--cor-texto-secundario)', lineHeight: 1.2, marginTop: '1px' }}>
                                                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(precoEquivalente)}/{unidadeItem} ({qtdEmbalagens} {tipo})
                                                    </div>
                                                  )}
                                                  {detCot.isParcial && (
                                                    <div style={{ marginTop: '2px' }}>
                                                      <span className={styles.badgeQtdParcial} title="Fornecedor informou quantidade parcial disponível em estoque">
                                                        Parcial: {detCot.qtdAtendida} de {item.quantidade} {unidadeItem}
                                                      </span>
                                                    </div>
                                                  )}
                                                  {formatarDescontoItemTexto(cot, detCot) && (
                                                    <div style={{ fontSize: '0.67rem', color: 'var(--cor-sucesso)', fontWeight: 700, marginTop: '1px' }}>
                                                      Desc: {formatarDescontoItemTexto(cot, detCot)}
                                                    </div>
                                                  )}
                                                  {detCot.valorImposto > 0 && (
                                                    <div style={{ fontSize: '0.67rem', color: 'var(--cor-destaque)', fontWeight: 600, marginTop: '1px' }}>
                                                      c/ Imp: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(detCot.valorImposto)}
                                                    </div>
                                                  )}
                                                  <div className={styles.celulaMetaLinha}>
                                                    <span className={styles.celulaSubtotal}>
                                                      Tot: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(subtotal)}
                                                    </span>
                                                    <span className={styles.celulaPrazo}>
                                                      <Truck size={10} /> {cot.previsaoDias ? `${cot.previsaoDias}d` : '-'}
                                                    </span>
                                                  </div>
                                                  {Number(cot?.valorHistoricoReferencia) > 0 && (
                                                    <div style={{ fontSize: '0.66rem', color: 'var(--cor-texto-secundario)', opacity: 0.85, marginTop: '2px', lineHeight: 1.1 }}>
                                                      Ant: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(cot.valorHistoricoReferencia))}
                                                    </div>
                                                  )}
                                                </div>
                                              ) : (
                                                <div className={styles.celulaAguardando} style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '2px' }}>
                                                  <span>Aguardando</span>
                                                  {Number(cot?.valorHistoricoReferencia) > 0 && (
                                                    <span style={{ fontSize: '0.66rem', color: 'var(--cor-texto-secundario)', fontWeight: 'normal', opacity: 0.85, lineHeight: 1.1 }}>
                                                      Ant: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(cot.valorHistoricoReferencia))}
                                                    </span>
                                                  )}
                                                </div>
                                              )}
                                            </div>
                                          </td>
                                        );
                                      })}

                                      {/* Coluna Final: Opção Selecionada */}
                                      <td className={styles.tdVencedorColuna}>
                                        {cotVencedora ? (() => {
                                          const unidadeVenc = item.unidade || 'UN';
                                          const detVenc = obterDetalhesCotacaoItemComDescontoGlobal(cotVencedora, item.quantidade, req, unidadeVenc);
                                          return (
                                            <div className={styles.vencedorResumoBox}>
                                              <span className={styles.vencedorFornNome} title={getNomeFornecedor(cotVencedora.fornecedorId)}>
                                                {getNomeFornecedor(cotVencedora.fornecedorId)}
                                              </span>
                                              <span className={styles.vencedorSubtotal}>
                                                {Number(cotVencedora.valorUnitario) > 0
                                                  ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(detVenc.subtotal)
                                                  : 'Pendente'}
                                              </span>
                                              {detVenc.isEmbalagem ? (
                                                <span
                                                  style={{
                                                    fontSize: '0.65rem',
                                                    color: detVenc.isParcial ? 'var(--cor-destaque, #ff6b00)' : 'var(--cor-texto-secundario)',
                                                    fontWeight: detVenc.isParcial ? 'bold' : '600'
                                                  }}
                                                >
                                                  {detVenc.qtdComprar} {detVenc.tipoUnidade} · {detVenc.qtdAtendida}/{item.quantidade} {unidadeVenc}
                                                </span>
                                              ) : detVenc.isParcial ? (
                                                <span style={{ fontSize: '0.65rem', color: 'var(--cor-destaque, #ff6b00)', fontWeight: 'bold' }}>
                                                  ({detVenc.qtdAtendida}/{item.quantidade} {unidadeVenc})
                                                </span>
                                              ) : null}
                                            </div>
                                          );
                                        })() : (
                                          <span className={styles.vencedorPendente}>
                                            <AlertTriangle size={13} /> Não definido
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {itensOcultos.length > 0 && (
                          <div className={styles.ocultosContainer}>
                            <div className={styles.ocultosHeader}>
                              <button
                                type="button"
                                className={styles.ocultosTituloBtn}
                                onClick={() => setOcultosExpandidos(prev => ({ ...prev, [req.id]: !prev[req.id] }))}
                              >
                                <Clock size={14} />
                                <span>
                                  {itensOcultos.length} {itensOcultos.length === 1 ? 'peça pendente' : 'peças pendentes'} para próxima cotação — serão desmembradas para uma nova requisição em Orçamentos ao enviar à Diretoria
                                </span>
                                {ocultosExpandidos[req.id] ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                              </button>

                              <button
                                type="button"
                                className={styles.btnReexibirTodos}
                                disabled={bloqueadoDiretoria || alternandoOcultoKey === `${req.id}_TODOS`}
                                onClick={() => reexibirTodosItens(req.id)}
                                title={bloqueadoDiretoria ? 'Cotação já homologada pela Diretoria' : 'Reexibir todas as peças ocultas'}
                              >
                                <Eye size={13} />
                                <span>{alternandoOcultoKey === `${req.id}_TODOS` ? 'Reexibindo...' : 'Reexibir todas'}</span>
                              </button>
                            </div>

                            {ocultosExpandidos[req.id] && (
                              <div className={styles.ocultosLista}>
                                {itensOcultos.map((itOculto) => {
                                  const chaveOculto = `${req.id}_${itOculto.codigo}`;
                                  return (
                                    <div key={itOculto.codigo} className={styles.ocultoItemRow}>
                                      <div className={styles.ocultoItemInfo}>
                                        <span className={styles.produtoCodigo}>{itOculto.codigo}</span>
                                        <span className={styles.ocultoItemDesc} title={itOculto.descricao}>{itOculto.descricao}</span>
                                        <span className={styles.ocultoItemQtd}>
                                          {formatarQuantidadeComUnidade(itOculto.quantidade, itOculto.unidade)}
                                        </span>
                                      </div>
                                      <button
                                        type="button"
                                        className={styles.btnReexibirItem}
                                        disabled={bloqueadoDiretoria || alternandoOcultoKey === chaveOculto}
                                        onClick={() => alternarOcultarItem(req.id, itOculto, false)}
                                        title={bloqueadoDiretoria ? 'Cotação já homologada pela Diretoria' : 'Reexibir esta peça na matriz de orçamento'}
                                      >
                                        <Eye size={13} />
                                        <span>{alternandoOcultoKey === chaveOculto ? 'Reexibindo...' : 'Reexibir'}</span>
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Bloco de Justificativa / Observação do Comprador para a Diretoria */}
                      <div className={styles.secaoJustificativaDiretoria}>
                        <label htmlFor={`obs-diretoria-${req.id}`} className={styles.labelJustificativa}>
                          <FileText size={16} style={{ color: 'var(--cor-destaque)' }} />
                          <span>Justificativa / Observação do Comprador para a Diretoria:</span>
                        </label>
                        <textarea
                          id={`obs-diretoria-${req.id}`}
                          className={styles.textareaJustificativa}
                          rows={2}
                          placeholder="Informe a justificativa da escolha das cotações (ex: fornecedor escolhido pelo menor prazo de entrega, peças originais homologadas, urgência na manutenção, melhor custo-benefício)..."
                          value={observacoesEnvio[req.id] !== undefined ? observacoesEnvio[req.id] : (req.observacao_envio_diretoria || '')}
                          onChange={(e) => {
                            const val = e.target.value;
                            setObservacoesEnvio(prev => ({ ...prev, [req.id]: val }));
                          }}
                          disabled={req.status_aprovacao_diretoria === 'AUTORIZADO' || req.status_aprovacao_diretoria === 'AGUARDANDO_DESTRAVAMENTO'}
                        />
                      </div>

                      {/* Footer de Aprovação */}
                      <div style={{ marginTop: '20px', padding: '20px', background: 'var(--cor-fundo-secundario)', borderTop: '1px solid var(--cor-borda-cartao)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderRadius: '0 0 8px 8px', flexWrap: 'wrap', gap: '15px' }}>
                        <div>
                          <p style={{ margin: '0 0 4px 0', color: 'var(--cor-texto-secundario)', fontSize: '0.9rem' }}>Valor Total Aprovado:</p>
                          <h3 style={{ margin: 0, color: 'var(--cor-destaque)', fontSize: '1.5rem', fontWeight: '800' }}>
                            {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalAprovado)}
                          </h3>
                          {(breakdownAprovado.totalDescontos > 0 || breakdownAprovado.totalImpostos > 0 || breakdownAprovado.totalFrete > 0) && (
                            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '4px', fontSize: '0.78rem', color: 'var(--cor-texto-secundario)' }}>
                              {breakdownAprovado.totalDescontos > 0 && (
                                <span>
                                  Bruto: <strong style={{ color: 'var(--cor-texto-principal)' }}>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(breakdownAprovado.totalProdutosBruto)}</strong>
                                </span>
                              )}
                              {breakdownAprovado.totalDescontos > 0 && (
                                <span>
                                  Descontos: <strong style={{ color: 'var(--cor-sucesso)' }}>-{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(breakdownAprovado.totalDescontos)}</strong>
                                </span>
                              )}
                              <span>
                                Produtos: <strong style={{ color: 'var(--cor-texto-principal)' }}>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(breakdownAprovado.totalProdutos)}</strong>
                              </span>
                              {breakdownAprovado.totalImpostos > 0 && (
                                <span>
                                  Impostos (IPI/ST): <strong style={{ color: 'var(--cor-destaque)' }}>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(breakdownAprovado.totalImpostos)}</strong>
                                </span>
                              )}
                              {breakdownAprovado.totalFrete > 0 && (
                                <span>
                                  Frete: <strong style={{ color: 'var(--cor-texto-principal)' }}>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(breakdownAprovado.totalFrete)}</strong>
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Status de Autorização da Diretoria */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          {req.status_aprovacao_diretoria === 'AUTORIZADO' ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '6px 14px', borderRadius: '8px', background: 'rgba(16, 185, 129, 0.12)', border: '1px solid var(--cor-sucesso)', color: 'var(--cor-sucesso)', fontSize: '0.85rem', fontWeight: 'bold', flexWrap: 'wrap' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <CheckCircle2 size={18} />
                                <span>Autorizado pela Diretoria por {req.diretor_aprovador || 'Diretoria'} em {new Date(req.data_aprovacao_diretoria || req.dataCriacao).toLocaleDateString('pt-BR')} às {new Date(req.data_aprovacao_diretoria || req.dataCriacao).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
                              </div>
                              {(req.assinatura_diretoria || (req.status_aprovacao_diretoria === 'AUTORIZADO' && (assinaturaOficialDiretoria?.assinatura || (typeof localStorage !== 'undefined' && localStorage.getItem('assinatura_diretoria'))))) && (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#ffffff', padding: '3px 8px', borderRadius: '6px', border: '1px solid rgba(16, 185, 129, 0.4)' }} title="Assinatura Digital Oficial Vinculada">
                                  <span style={{ fontSize: '0.72rem', color: '#047857' }}>Assinatura:</span>
                                  <img
                                    src={req.assinatura_diretoria || assinaturaOficialDiretoria?.assinatura || (typeof localStorage !== 'undefined' ? localStorage.getItem('assinatura_diretoria') : null)}
                                    alt="Rubrica Diretoria"
                                    style={{ height: '26px', maxWidth: '80px', objectFit: 'contain' }}
                                  />
                                </div>
                              )}
                            </div>
                          ) : req.status_aprovacao_diretoria === 'AGUARDANDO_DESTRAVAMENTO' ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 14px', borderRadius: '6px', background: 'rgba(255, 107, 0, 0.12)', border: '1px solid var(--cor-destaque, #ff6b00)', color: 'var(--cor-destaque, #ff6b00)', fontSize: '0.85rem', fontWeight: 'bold' }}>
                              <Clock size={18} />
                              <span>Aguardando Diretoria autorizar alteração</span>
                            </div>
                          ) : req.status_aprovacao_diretoria === 'AGUARDANDO_AUTORIZACAO' ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 14px', borderRadius: '6px', background: 'rgba(255, 107, 0, 0.12)', border: '1px solid var(--cor-destaque, #ff6b00)', color: 'var(--cor-destaque, #ff6b00)', fontSize: '0.85rem', fontWeight: 'bold' }}>
                              <Clock size={18} />
                              <span>Aguardando Autorização da Diretoria {req.data_envio_diretoria ? `(Enviado ${new Date(req.data_envio_diretoria).toLocaleDateString('pt-BR')} às ${new Date(req.data_envio_diretoria).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })})` : ''}</span>
                            </div>
                          ) : req.status_aprovacao_diretoria === 'REJEITADO' ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 14px', borderRadius: '6px', background: 'rgba(239, 68, 68, 0.12)', border: '1px solid var(--cor-erro)', color: 'var(--cor-erro)', fontSize: '0.85rem', fontWeight: 'bold' }}>
                              <XCircle size={18} />
                              <span>Rejeitado pela Diretoria: "{req.motivo_rejeicao_diretoria || 'Sem justificativa'}"</span>
                            </div>
                          ) : (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 14px', borderRadius: '6px', background: 'var(--cor-fundo-cartao)', border: '1px solid var(--cor-borda-cartao)', color: 'var(--cor-texto-secundario)', fontSize: '0.85rem' }}>
                              <Lock size={16} />
                              <span>Requer Homologação Prévia da Diretoria</span>
                            </div>
                          )}
                        </div>

                        {/* Botões de Ação */}
                        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                          {/* Botão de Cancelar Requisição: Visível apenas antes da homologação da Diretoria */}
                          {req.status_compras !== 'pedido_gerado' && !(req.pedidos_omie?.length > 0) && (
                            <button
                              type="button"
                              onClick={() => setModalCancelarReq({ aberto: true, requisicao: req })}
                              style={{
                                background: 'transparent',
                                color: 'var(--cor-erro, #ef4444)',
                                border: '1px solid rgba(239, 68, 68, 0.4)',
                                padding: '12px 16px',
                                borderRadius: '6px',
                                fontSize: '0.95rem',
                                fontWeight: 'bold',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                transition: 'all 0.2s'
                              }}
                              onMouseOver={e => e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)'}
                              onMouseOut={e => e.currentTarget.style.background = 'transparent'}
                              title="Cancelar requisição de compra com justificativa obrigatória"
                            >
                              <XCircle size={18} />
                              Cancelar Requisição
                            </button>
                          )}

                          <button
                            onClick={() => imprimirSelecaoManual(req)}
                            style={{
                              background: 'var(--cor-fundo-cartao)', color: 'var(--cor-texto-principal)', border: '1px solid var(--cor-borda-cartao)', padding: '12px 16px',
                              borderRadius: '6px', fontSize: '0.95rem', fontWeight: 'bold', cursor: 'pointer',
                              display: 'flex', alignItems: 'center', gap: '8px', transition: 'all 0.2s'
                            }}
                            onMouseOver={e => e.currentTarget.style.background = 'var(--cor-fundo-sutil)'}
                            onMouseOut={e => e.currentTarget.style.background = 'var(--cor-fundo-cartao)'}
                            title="Imprimir ou salvar PDF do Parecer Oficial de Cotação"
                          >
                            <Printer size={18} />
                            Parecer (PDF)
                          </button>

                          {req.status_aprovacao_diretoria === 'AUTORIZADO' && req.status_compras === 'em_orcamento' && !(req.pedidos_omie?.length > 0) && (
                            <button
                              type="button"
                              onClick={() => handleSolicitarAlteracao(req)}
                              style={{
                                background: 'var(--cor-fundo-cartao)', color: 'var(--cor-destaque)', border: '1px solid var(--cor-destaque)', padding: '12px 16px',
                                borderRadius: '6px', fontSize: '0.95rem', fontWeight: 'bold', cursor: 'pointer',
                                display: 'flex', alignItems: 'center', gap: '8px', transition: 'all 0.2s'
                              }}
                              title="Solicita à Diretoria a autorização para alterar esta cotação já homologada"
                            >
                              <RefreshCw size={18} />
                              Solicitar Alteração
                            </button>
                          )}

                          {/* Botão de Envio à Diretoria quando não autorizado */}
                          {req.status_aprovacao_diretoria !== 'AUTORIZADO' && req.status_aprovacao_diretoria !== 'AGUARDANDO_DESTRAVAMENTO' && (
                            <button
                              onClick={() => handleEnviarParaDiretoria(req, totalAprovado, breakdownAprovado)}
                              disabled={enviandoDiretoriaId === req.id || totalAprovado <= 0}
                              style={{
                                background: 'var(--cor-destaque)', color: 'var(--cor-texto-inverso)', border: 'none', padding: '12px 20px',
                                borderRadius: '6px', fontSize: '0.95rem', fontWeight: 'bold', cursor: 'pointer',
                                display: 'flex', alignItems: 'center', gap: '8px', transition: 'all 0.2s',
                                boxShadow: '0 4px 8px rgba(255, 107, 0, 0.25)'
                              }}
                              title="Submeter a cotação com os preços selecionados para análise e autorização da Diretoria"
                            >
                              <Send size={18} />
                              {enviandoDiretoriaId === req.id
                                ? 'Enviando...'
                                : req.status_aprovacao_diretoria === 'AGUARDANDO_AUTORIZACAO'
                                  ? 'Reenviar à Diretoria'
                                  : req.status_aprovacao_diretoria === 'REJEITADO'
                                    ? 'Reenviar à Diretoria'
                                    : 'Enviar p/ Aprovação da Diretoria'}
                            </button>
                          )}

                          {/* Botão de Aprovação Final e Geração na Omie */}
                          <button
                            onClick={() => handleAprovarOrcamento(req.id)}
                            disabled={gerandoPedidoId === req.id || req.status_aprovacao_diretoria !== 'AUTORIZADO'}
                            style={{
                              background: req.status_aprovacao_diretoria === 'AUTORIZADO'
                                ? (gerandoPedidoId === req.id ? 'var(--cor-fundo-sutil-forte)' : 'var(--cor-sucesso)')
                                : 'var(--cor-fundo-sutil-forte)',
                              color: req.status_aprovacao_diretoria === 'AUTORIZADO' ? 'var(--cor-texto-inverso)' : 'var(--cor-texto-secundario)',
                              border: req.status_aprovacao_diretoria === 'AUTORIZADO' ? 'none' : '1px solid var(--cor-borda-cartao)',
                              padding: '12px 22px',
                              borderRadius: '6px', fontSize: '0.95rem', fontWeight: 'bold',
                              cursor: req.status_aprovacao_diretoria === 'AUTORIZADO' && gerandoPedidoId !== req.id ? 'pointer' : 'not-allowed',
                              display: 'flex', alignItems: 'center', gap: '8px',
                              boxShadow: req.status_aprovacao_diretoria === 'AUTORIZADO' && gerandoPedidoId !== req.id ? '0 4px 10px rgba(16, 185, 129, 0.35)' : 'none',
                              opacity: req.status_aprovacao_diretoria === 'AUTORIZADO' ? 1 : 0.7
                            }}
                            title={req.status_aprovacao_diretoria === 'AUTORIZADO' ? "Homologado pela Diretoria! Clique para gerar os pedidos oficiais na Omie" : "Bloqueado: Requer autorização digital prévia da Diretoria"}
                          >
                            {req.status_aprovacao_diretoria === 'AUTORIZADO' ? (
                              <CheckCircle size={20} />
                            ) : (
                              <Lock size={18} />
                            )}
                            {gerandoPedidoId === req.id ? 'Gerando Pedido Omie...' : 'Aprovar Orçamento e Gerar Pedido'}
                          </button>
                        </div>
                      </div>

                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal de Cadastro de Fornecedor */}
      {modalFornecedorAberto && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(15, 23, 42, 0.6)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: 'var(--cor-fundo-cartao)', padding: '24px', borderRadius: '12px', width: '700px', maxWidth: '95%', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)', border: '1px solid var(--cor-borda-cartao)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h3 style={{ margin: 0, fontSize: '1.25rem', color: 'var(--cor-texto-principal)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Building size={20} color="var(--cor-destaque)" /> Novo Fornecedor
              </h3>
              <button onClick={() => setModalFornecedorAberto(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--cor-texto-secundario)' }}>
                <X size={24} />
              </button>
            </div>

            <div style={{ marginBottom: '15px' }}>
              <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.9rem', fontWeight: '500', color: 'var(--cor-texto-principal)' }}>Razão Social / Nome do Vendedor *</label>
              <input
                type="text"
                value={novoForn.razao_social}
                onChange={e => setNovoForn({ ...novoForn, razao_social: e.target.value })}
                placeholder="Ex: MERCADO LIVRE - AUTO PECAS LTDA"
                style={{ width: '100%', padding: '10px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)', outline: 'none' }}
              />
            </div>

            <div style={{ marginBottom: '15px' }}>
              <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.9rem', fontWeight: '500', color: 'var(--cor-texto-principal)' }}>Nome Fantasia (Opcional)</label>
              <input
                type="text"
                value={novoForn.nome_fantasia}
                onChange={e => setNovoForn({ ...novoForn, nome_fantasia: e.target.value })}
                placeholder="Ex: Mercado Livre"
                style={{ width: '100%', padding: '10px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)', outline: 'none' }}
              />
            </div>

            <div style={{ marginBottom: '15px' }}>
              <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.9rem', fontWeight: '500', color: 'var(--cor-texto-principal)' }}>CNPJ ou CPF *</label>
              <input
                type="text"
                value={novoForn.cnpj_cpf}
                onChange={e => setNovoForn({ ...novoForn, cnpj_cpf: e.target.value })}
                placeholder="Somente números ou com pontuação"
                style={{ width: '100%', padding: '10px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)', outline: 'none' }}
              />
            </div>

            <div style={{ display: 'flex', gap: '10px', marginBottom: '15px' }}>
              <div style={{ flex: 1 }}>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.9rem', fontWeight: '500', color: 'var(--cor-texto-principal)' }}>E-mail</label>
                <input type="email" value={novoForn.email} onChange={e => setNovoForn({ ...novoForn, email: e.target.value })} placeholder="vendas@empresa.com" style={{ width: '100%', padding: '10px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)', outline: 'none' }} />
              </div>
              <div style={{ width: '120px' }}>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.9rem', fontWeight: '500', color: 'var(--cor-texto-principal)' }}>CEP</label>
                <input type="text" value={novoForn.cep} onChange={e => setNovoForn({ ...novoForn, cep: e.target.value })} placeholder="00000-000" style={{ width: '100%', padding: '10px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)', outline: 'none' }} />
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', marginBottom: '25px' }}>
              <div style={{ flex: 2 }}>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.9rem', fontWeight: '500', color: 'var(--cor-texto-principal)' }}>Endereço</label>
                <input type="text" value={novoForn.endereco} onChange={e => setNovoForn({ ...novoForn, endereco: e.target.value })} placeholder="Rua / Avenida" style={{ width: '100%', padding: '10px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)', outline: 'none' }} />
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.9rem', fontWeight: '500', color: 'var(--cor-texto-principal)' }}>Cidade</label>
                <input type="text" value={novoForn.cidade} onChange={e => setNovoForn({ ...novoForn, cidade: e.target.value })} placeholder="Cidade" style={{ width: '100%', padding: '10px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)', outline: 'none' }} />
              </div>
              <div style={{ width: '60px' }}>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.9rem', fontWeight: '500', color: 'var(--cor-texto-principal)' }}>UF</label>
                <input type="text" value={novoForn.estado} onChange={e => setNovoForn({ ...novoForn, estado: e.target.value.toUpperCase() })} placeholder="SP" maxLength={2} style={{ width: '100%', padding: '10px', border: '1px solid var(--cor-borda-cartao)', borderRadius: '6px', background: 'var(--cor-fundo-secundario)', color: 'var(--cor-texto-principal)', outline: 'none' }} />
              </div>
            </div>

            <button
              onClick={salvarNovoFornecedor}
              disabled={salvandoFornecedor || !novoForn.razao_social || !novoForn.cnpj_cpf}
              style={{
                width: '100%', padding: '12px', background: 'var(--cor-destaque)', color: 'var(--cor-texto-inverso)', border: 'none',
                borderRadius: '6px', cursor: (salvandoFornecedor || !novoForn.razao_social || !novoForn.cnpj_cpf) ? 'not-allowed' : 'pointer',
                fontWeight: 'bold', fontSize: '1rem', transition: 'background 0.2s',
                opacity: (salvandoFornecedor || !novoForn.razao_social || !novoForn.cnpj_cpf) ? 0.6 : 1
              }}
            >
              {salvandoFornecedor ? 'Salvando...' : 'Cadastrar Fornecedor'}
            </button>
          </div>
        </div>
      )}

      {/* Modal da Planilha Detalhada (Com Edição Direta quando não homologada pela Diretoria) */}
      {modalPlanilha && (() => {
        const podeEditarPlanilha = modalPlanilha.req.status_aprovacao_diretoria !== 'AUTORIZADO';
        const descGlobalLiveCfg = podeEditarPlanilha
          ? normalizarDescontoGlobal({ tipo: tipoDescontoGeralPlanilha, valor: descontoGeralPlanilha })
          : obterDescontoGlobalFornecedor(modalPlanilha.req, modalPlanilha.fornId);

        const resumoPlanilha = (modalPlanilha.req.itens || []).reduce((acc, item, idx) => {
          if (isItemOcultoOrcamento(item)) return acc;
          const key = `${item.codigo}__${idx}`;
          const cot = deduplicarCotacoes(item.cotacoes || []).find(c => String(c.fornecedorId) === String(modalPlanilha.fornId));
          const ed = edicaoPlanilha[key];
          if (podeEditarPlanilha && ed) {
            const valUnit = Number(ed.valorUnitario) || 0;
            if (valUnit <= 0) return acc;
            const tipoDescEd = ed.tipoDesconto === 'valor' ? 'valor' : 'percentual';
            const descNumEd = Math.max(0, Number(ed.descontoValor) || 0);
            const detEd = obterDetalhesCotacaoItem(
              {
                valorUnitario: valUnit,
                tipoUnidade: ed.tipoUnidade || 'Unidade',
                quantidadePacote: Number(ed.quantidadePacote) > 0 ? Number(ed.quantidadePacote) : 1,
                quantidadeCotada: ed.quantidadeCotada !== '' ? Number(ed.quantidadeCotada) : null,
                valorIpi: Number(ed.valorIpi) || 0,
                valorSt: Number(ed.valorSt) || 0,
                tipoDesconto: descNumEd > 0 ? tipoDescEd : '',
                desconto: tipoDescEd === 'percentual' ? Math.min(100, descNumEd) : 0,
                valorDesconto: tipoDescEd === 'valor' ? descNumEd : 0,
                descontoGeral: descGlobalLiveCfg.tipo === 'percentual' ? descGlobalLiveCfg.valor : 0
              },
              item.quantidade,
              item.unidade || 'un'
            );
            return {
              produtosBruto: acc.produtosBruto + detEd.valorProdutosBruto,
              aposDescItem: acc.aposDescItem + detEd.subtotalAposDescItem,
              descItem: acc.descItem + detEd.valorDescontoItem,
              descGeralItens: acc.descGeralItens + detEd.valorDescontoGeral,
              produtos: acc.produtos + detEd.subtotalProdutos,
              impostos: acc.impostos + detEd.valorImposto
            };
          }
          if (!cot) return acc;
          const cotComGlobal = {
            ...cot,
            descontoGeral: descGlobalLiveCfg.tipo === 'percentual' ? descGlobalLiveCfg.valor : 0
          };
          const detCot = obterDetalhesCotacaoItem(cotComGlobal, item.quantidade, item.unidade || 'un');
          return {
            produtosBruto: acc.produtosBruto + detCot.valorProdutosBruto,
            aposDescItem: acc.aposDescItem + detCot.subtotalAposDescItem,
            descItem: acc.descItem + detCot.valorDescontoItem,
            descGeralItens: acc.descGeralItens + detCot.valorDescontoGeral,
            produtos: acc.produtos + detCot.subtotalProdutos,
            impostos: acc.impostos + detCot.valorImposto
          };
        }, { produtosBruto: 0, aposDescItem: 0, descItem: 0, descGeralItens: 0, produtos: 0, impostos: 0 });

        const totalProdutosBrutoPlanilha = Number(resumoPlanilha.produtosBruto.toFixed(2));
        const totalDescontoItemPlanilha = Number(resumoPlanilha.descItem.toFixed(2));
        let totalDescontoGeralPlanilha = Number(resumoPlanilha.descGeralItens.toFixed(2));
        let totalProdutosPlanilha = Number(resumoPlanilha.produtos.toFixed(2));
        if (descGlobalLiveCfg.tipo === 'valor' && descGlobalLiveCfg.valor > 0 && resumoPlanilha.aposDescItem > 0) {
          totalDescontoGeralPlanilha = Number(Math.min(descGlobalLiveCfg.valor, resumoPlanilha.aposDescItem).toFixed(2));
          totalProdutosPlanilha = Number(Math.max(0, resumoPlanilha.aposDescItem - totalDescontoGeralPlanilha).toFixed(2));
        }
        const totalDescontosPlanilha = Number((totalDescontoItemPlanilha + totalDescontoGeralPlanilha).toFixed(2));
        const totalImpostosPlanilha = Number(resumoPlanilha.impostos.toFixed(2));
        const totalItensComImpPlanilha = Number((totalProdutosPlanilha + totalImpostosPlanilha).toFixed(2));
        const freteLivePlanilha = podeEditarPlanilha
          ? Math.max(0, Number(fretePlanilha) || 0)
          : (Number(modalPlanilha.req.fretes_por_fornecedor?.[String(modalPlanilha.fornId)] || 0) || 0);
        const totalLivePlanilha = Number((totalItensComImpPlanilha + freteLivePlanilha).toFixed(2));

        return (
          <div className={styles.planilhaOverlay} onClick={() => !salvandoPlanilha && setModalPlanilha(null)}>
            <div className={styles.planilhaModal} onClick={e => e.stopPropagation()}>
              <div className={styles.planilhaHeader}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <h3 className={styles.planilhaHeaderTitulo}>
                      <PackageCheck size={20} color="var(--cor-destaque)" /> Planilha de Cotação: {getNomeFornecedor(modalPlanilha.fornId)}
                    </h3>
                    {modalPlanilha.resumo.origem === 'portal' ? (
                      <span style={{ fontSize: '0.72rem', background: 'rgba(16, 185, 129, 0.2)', color: 'var(--cor-sucesso)', padding: '3px 8px', borderRadius: '4px', fontWeight: '700', border: '1px solid rgba(16, 185, 129, 0.4)' }}>
                        Preço do Link
                      </span>
                    ) : (
                      <span style={{ fontSize: '0.72rem', background: 'rgba(192, 38, 211, 0.2)', color: '#c026d3', padding: '3px 8px', borderRadius: '4px', fontWeight: '700', border: '1px solid rgba(192, 38, 211, 0.4)' }}>
                        Preço do PDF
                      </span>
                    )}
                    {podeEditarPlanilha ? (
                      <span style={{ fontSize: '0.72rem', background: 'rgba(59, 130, 246, 0.14)', color: '#3b82f6', padding: '3px 8px', borderRadius: '4px', fontWeight: '700', border: '1px solid rgba(59, 130, 246, 0.35)' }}>
                        Edição Direta Liberada
                      </span>
                    ) : (
                      <span style={{ fontSize: '0.72rem', background: 'rgba(16, 185, 129, 0.14)', color: 'var(--cor-sucesso)', padding: '3px 8px', borderRadius: '4px', fontWeight: '700', border: '1px solid rgba(16, 185, 129, 0.35)' }}>
                        Homologado (Somente Leitura)
                      </span>
                    )}
                  </div>
                  <p style={{ margin: '5px 0 0', color: 'var(--cor-texto-secundario)', fontSize: '0.88rem' }}>
                    Requisição #{modalPlanilha.req.numero_requisicao || String(modalPlanilha.req.id).slice(-6)}
                  </p>
                </div>
                <button onClick={() => !salvandoPlanilha && setModalPlanilha(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--cor-texto-secundario)', padding: '5px' }}>
                  <X size={24} />
                </button>
              </div>

              <div className={styles.planilhaBody}>
                <div className={styles.planilhaTabelaWrap}>
                  <table className={styles.planilhaTabela}>
                    <thead>
                      <tr style={{ textAlign: 'left' }}>
                        <th style={{ minWidth: '340px' }}>Produto</th>
                        <th style={{ textAlign: 'center', width: '82px' }}>Qtd. Pedida</th>
                        <th style={{ width: '138px', minWidth: '130px' }}>Marca</th>
                        <th style={{ width: '138px', minWidth: '130px' }}>Embalagem</th>
                        <th style={{ textAlign: 'center', width: '86px' }} title="Quantas unidades vêm dentro de cada embalagem">Itens p/ Emb.</th>
                        <th style={{ textAlign: 'center', width: '92px' }} title="Quantidade ofertada pelo fornecedor">Qtd. Ofertada</th>
                        <th style={{ textAlign: 'center', width: '86px' }}>Prazo</th>
                        <th style={{ textAlign: 'right', width: '195px', minWidth: '180px' }}>Preço Unit. (Antes / Depois)</th>
                        <th style={{ textAlign: 'center', width: '132px', minWidth: '124px' }}>Desc. Item</th>
                        <th style={{ textAlign: 'center', width: '144px', minWidth: '136px' }}>Imposto (IPI/ST)</th>
                        <th style={{ textAlign: 'right', width: '112px' }}>Subtotal</th>
                      </tr>
                    </thead>
                    <tbody>
                    {modalPlanilha.req.itens?.map((item, idx) => {
                      if (isItemOcultoOrcamento(item)) return null;
                      const key = `${item.codigo}__${idx}`;
                      const cotacoesUnicas = deduplicarCotacoes(item.cotacoes || []);
                      const cot = cotacoesUnicas.find(c => String(c.fornecedorId) === String(modalPlanilha.fornId));
                      const precoOmie = getPrecoHistoricoOmie(item);
                      const ed = edicaoPlanilha[key] || {};

                      const tipoAtual = podeEditarPlanilha ? (ed.tipoUnidade || 'Unidade') : (cot?.tipoUnidade || 'Unidade');
                      const capAtual = podeEditarPlanilha
                        ? (Number(ed.quantidadePacote) > 0 ? Number(ed.quantidadePacote) : 1)
                        : obterCapacidadeEfetiva(tipoAtual, cot?.quantidadePacote);
                      const qtdCotadaAtual = podeEditarPlanilha
                        ? (ed.quantidadeCotada !== '' && ed.quantidadeCotada !== undefined ? Number(ed.quantidadeCotada) : null)
                        : (cot?.quantidadeCotada ? Number(cot.quantidadeCotada) : null);
                      const valorUnitAtual = podeEditarPlanilha
                        ? (Number(ed.valorUnitario) || 0)
                        : (Number(cot?.valorUnitario) || 0);
                      const valorIpiAtual = podeEditarPlanilha
                        ? Math.max(0, Number(ed.valorIpi) || 0)
                        : Math.max(0, Number(cot?.valorIpi ?? cot?.valor_ipi ?? 0) || 0);
                      const valorStAtual = podeEditarPlanilha
                        ? Math.max(0, Number(ed.valorSt) || 0)
                        : Math.max(0, Number(cot?.valorSt ?? cot?.valor_st ?? 0) || 0);
                      const { descPct: descItemPctCot, descValor: descItemValCot } = extrairDescontosLinhaCotacao(cot);
                      const tipoDescPlanilhaAtual = podeEditarPlanilha ? (ed.tipoDesconto || 'percentual') : (descItemValCot > 0 && descItemPctCot === 0 ? 'valor' : 'percentual');
                      const descNumPlanilhaAtual = podeEditarPlanilha
                        ? Math.max(0, Number(ed.descontoValor) || 0)
                        : (tipoDescPlanilhaAtual === 'valor' ? descItemValCot : descItemPctCot);
                      const cotLinhaSimulada = {
                        valorUnitario: valorUnitAtual,
                        tipoUnidade: tipoAtual,
                        quantidadePacote: capAtual,
                        quantidadeCotada: qtdCotadaAtual,
                        valorIpi: valorIpiAtual,
                        valorSt: valorStAtual,
                        tipoDesconto: descNumPlanilhaAtual > 0 ? tipoDescPlanilhaAtual : '',
                        desconto: tipoDescPlanilhaAtual === 'percentual' ? Math.min(100, descNumPlanilhaAtual) : 0,
                        valorDesconto: tipoDescPlanilhaAtual === 'valor' ? descNumPlanilhaAtual : 0,
                        descontoGeral: descGlobalLiveCfg.tipo === 'percentual' ? descGlobalLiveCfg.valor : 0
                      };
                      const detLinhaPlanilha = valorUnitAtual > 0
                        ? obterDetalhesCotacaoItem(cotLinhaSimulada, item.quantidade, item.unidade || 'un')
                        : null;
                      const subtotal = detLinhaPlanilha ? detLinhaPlanilha.subtotal : 0;

                      if (!cot && !podeEditarPlanilha) {
                        return (
                          <tr key={key} style={{ borderBottom: '1px solid var(--cor-borda-cartao)', opacity: 0.7, background: 'var(--cor-fundo-cartao)' }}>
                            <td style={{ padding: '10px' }}>
                              <div style={{ fontWeight: '500', color: 'var(--cor-texto-principal)' }}>{item.descricao}</div>
                              <div style={{ fontSize: '0.75rem', color: 'var(--cor-texto-secundario)', marginTop: '2px', display: 'flex', gap: '8px' }}>
                                {item.codigo && <span>Cód: <strong>{item.codigo}</strong></span>}
                                {precoOmie > 0 && (
                                  <span style={{ color: 'var(--cor-destaque)' }}>
                                    Ref. Omie: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(precoOmie)}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td style={{ padding: '10px', textAlign: 'center', color: 'var(--cor-texto-principal)' }}>{formatarQuantidadeComUnidade(item.quantidade, item.unidade)}</td>
                            <td style={{ padding: '10px', color: 'var(--cor-texto-secundario)', fontWeight: '500' }}>{detectarMarca(null, item)}</td>
                            <td colSpan={8} style={{ padding: '10px', textAlign: 'center', color: 'var(--cor-erro)', fontWeight: '500' }}>Não ofertado</td>
                          </tr>
                        );
                      }

                      const isEmbalagem = !isTipoUnitarioSimples(tipoAtual) && (capAtual > 1 || (qtdCotadaAtual && qtdCotadaAtual > 0));
                      const qtdAtendidaPlanilha = qtdCotadaAtual > 0
                        ? (!isTipoUnitarioSimples(tipoAtual) && capAtual > 1 ? qtdCotadaAtual * capAtual : qtdCotadaAtual)
                        : Number(item.quantidade);

                      return (
                        <tr key={key}>
                          <td>
                            <div style={{ fontWeight: '600', color: 'var(--cor-texto-principal)', lineHeight: 1.3, fontSize: '0.82rem' }}>{item.descricao}</div>
                            <div style={{ fontSize: '0.7rem', color: 'var(--cor-texto-secundario)', marginTop: '3px', display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                              {item.codigo && <span>Cód: <strong>{item.codigo}</strong></span>}
                              {precoOmie > 0 && (
                                <span style={{ color: 'var(--cor-destaque)', background: 'var(--cor-fundo-sutil)', padding: '1px 5px', borderRadius: '4px', border: '1px solid var(--cor-borda-cartao)', fontWeight: '500' }}>
                                  Ref. Omie: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(precoOmie)}
                                </span>
                              )}
                            </div>
                            {podeEditarPlanilha ? (
                              <div className={styles.planilhaFornInputs}>
                                <div className={`${styles.planilhaInputGroup} ${styles.planilhaFornCodGroup}`}>
                                  <span className={styles.planilhaInputAddon}>Cód. Forn.</span>
                                  <input
                                    type="text"
                                    className={styles.planilhaInputInner}
                                    placeholder="Ex: 4119-120-0602"
                                    title="Código de catálogo do fornecedor (ex: 482870)"
                                    value={ed.codigoFornecedor ?? ''}
                                    onChange={(e) => atualizarCampoPlanilha(key, 'codigoFornecedor', e.target.value)}
                                  />
                                </div>
                                <div className={styles.planilhaInputGroup}>
                                  <span className={styles.planilhaInputAddon}>Desc. PDF</span>
                                  <input
                                    type="text"
                                    className={styles.planilhaInputInner}
                                    placeholder="Descrição do fornecedor no orçamento..."
                                    title="Descrição exata constante na proposta do fornecedor"
                                    value={ed.descricaoFornecedor ?? ''}
                                    onChange={(e) => atualizarCampoPlanilha(key, 'descricaoFornecedor', e.target.value)}
                                  />
                                </div>
                              </div>
                            ) : (
                              (cot?.codigoFornecedor || cot?.descricaoFornecedor) && (
                                <div style={{ fontSize: '0.72rem', color: 'var(--cor-texto-secundario)', marginTop: '2px' }}>
                                  {cot.codigoFornecedor && <span style={{ color: 'var(--cor-destaque)', fontWeight: 600 }}>[{cot.codigoFornecedor}] </span>}
                                  {cot.descricaoFornecedor || ''}
                                </div>
                              )
                            )}
                          </td>
                          <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                            <div style={{ fontWeight: '700', fontSize: '0.84rem' }}>{formatarQuantidadeComUnidade(item.quantidade, item.unidade)}</div>
                            {qtdCotadaAtual > 0 && qtdAtendidaPlanilha < Number(item.quantidade) && (
                              <div style={{ marginTop: '3px' }}>
                                <span style={{ fontSize: '0.64rem', background: 'rgba(255, 107, 0, 0.12)', color: 'var(--cor-destaque, #ff6b00)', border: '1px solid rgba(255, 107, 0, 0.35)', padding: '1px 4px', borderRadius: '4px', fontWeight: 'bold', display: 'inline-block' }}>
                                  Atende: {qtdAtendidaPlanilha} {item.unidade || 'UN'}
                                </span>
                              </div>
                            )}
                          </td>
                          <td style={{ fontWeight: '600' }}>
                            {podeEditarPlanilha ? (
                              <input
                                type="text"
                                className={styles.planilhaInput}
                                value={ed.marca ?? ''}
                                placeholder="Informe a marca"
                                onChange={(e) => atualizarCampoPlanilha(key, 'marca', e.target.value)}
                              />
                            ) : (
                              detectarMarca(cot, item)
                            )}
                          </td>
                          <td>
                            {podeEditarPlanilha ? (
                              <select
                                className={styles.planilhaSelect}
                                value={ed.tipoUnidade || 'Unidade'}
                                onChange={(e) => atualizarCampoPlanilha(key, 'tipoUnidade', e.target.value)}
                              >
                                {obterOpcoesEmbalagem(ed.tipoUnidade || 'Unidade').map(t => (
                                  <option key={t} value={t}>{t}</option>
                                ))}
                              </select>
                            ) : (
                              <span>{tipoAtual}</span>
                            )}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            {podeEditarPlanilha ? (
                              <input
                                type="number"
                                step="any"
                                min="1"
                                title="Quantas unidades vêm dentro de cada embalagem (ex: 1 para Unidade, 12 para Caixa c/ 12)"
                                className={`${styles.planilhaInput} ${styles.planilhaInputInnerCenter}`}
                                value={ed.quantidadePacote ?? 1}
                                onChange={(e) => atualizarCampoPlanilha(key, 'quantidadePacote', e.target.value)}
                              />
                            ) : (
                              <span>{isEmbalagem && capAtual > 1 ? `${capAtual} ${item.unidade || 'UN'}` : '1'}</span>
                            )}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            {podeEditarPlanilha ? (
                              <input
                                type="number"
                                step="any"
                                min="0"
                                placeholder={String(item.quantidade || '')}
                                title="Quantidade ofertada pelo fornecedor"
                                className={`${styles.planilhaInput} ${styles.planilhaInputInnerCenter}`}
                                value={ed.quantidadeCotada ?? ''}
                                onChange={(e) => atualizarCampoPlanilha(key, 'quantidadeCotada', e.target.value)}
                              />
                            ) : (
                              <span>{qtdCotadaAtual > 0 ? qtdCotadaAtual : item.quantidade}</span>
                            )}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            {podeEditarPlanilha ? (
                              <div className={styles.planilhaInputGroup}>
                                <input
                                  type="number"
                                  min="0"
                                  placeholder="0"
                                  className={`${styles.planilhaInputInner} ${styles.planilhaInputInnerCenter}`}
                                  value={ed.previsaoDias ?? ''}
                                  onChange={(e) => atualizarCampoPlanilha(key, 'previsaoDias', e.target.value)}
                                />
                                <span className={`${styles.planilhaInputAddon} ${styles.planilhaInputAddonRight}`}>d</span>
                              </div>
                            ) : (
                              cot.previsaoDias ? `${cot.previsaoDias} d` : 'A definir'
                            )}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div className={styles.planilhaPrecoStack}>
                              {/* ANTES: Referência Histórica do Fornecedor ou Fallback Antes (Omie) */}
                              {Number(cot?.valorHistoricoReferencia) > 0 ? (() => {
                                const dtRaw = String(cot?.dataCompra || '').trim();
                                let dtFmt = '';
                                if (/^\d{2}\/\d{2}\/\d{4}/.test(dtRaw)) {
                                  dtFmt = dtRaw.substring(0, 10);
                                } else if (/^\d{4}-\d{2}-\d{2}/.test(dtRaw)) {
                                  const partes = dtRaw.substring(0, 10).split('-');
                                  if (partes.length === 3) dtFmt = `${partes[2]}/${partes[1]}/${partes[0]}`;
                                }
                                return (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.67rem', color: 'var(--cor-texto-secundario)', opacity: 0.9 }}>
                                    <span>Últ. compra{dtFmt ? ` (${dtFmt})` : ''}:</span>
                                    <strong style={{ fontWeight: 600 }}>
                                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(cot.valorHistoricoReferencia))}
                                    </strong>
                                  </div>
                                );
                              })() : precoOmie > 0 ? (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.7rem', color: 'var(--cor-texto-secundario)' }}>
                                  <span style={{ fontSize: '0.64rem', fontWeight: 'bold', color: 'var(--cor-texto-secundario)', textTransform: 'uppercase' }}>Antes (Omie):</span>
                                  <span style={{ textDecoration: 'line-through', fontWeight: '500' }}>
                                    {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(precoOmie)}
                                  </span>
                                </div>
                              ) : (
                                <div style={{ fontSize: '0.68rem', color: 'var(--cor-texto-secundario)' }}>
                                  <span>Antes (Omie): S/ histórico</span>
                                </div>
                              )}

                              {/* DEPOIS: Preço Atual Ofertado (Editável se liberado) */}
                              {podeEditarPlanilha ? (
                                <div className={styles.planilhaInputGroup} style={{ width: '142px' }}>
                                  <span className={styles.planilhaInputAddon}>R$</span>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    placeholder="0,00"
                                    className={`${styles.planilhaInputInner} ${styles.planilhaInputInnerPreco}`}
                                    value={ed.valorUnitario ?? ''}
                                    onChange={(e) => atualizarCampoPlanilha(key, 'valorUnitario', e.target.value)}
                                  />
                                </div>
                              ) : (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                  {valorUnitAtual > 0 ? (
                                    <>
                                      {precoOmie > 0 && (
                                        <span style={{ fontSize: '0.72rem', fontWeight: 'bold', color: 'var(--cor-destaque)', textTransform: 'uppercase' }}>Depois:</span>
                                      )}
                                      <span style={{ fontWeight: '700', fontSize: '1.05rem', color: 'var(--cor-texto-principal)' }}>
                                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valorUnitAtual)}
                                      </span>
                                    </>
                                  ) : (
                                    <span style={{ fontSize: '0.85rem', color: 'var(--cor-destaque, #ff6b00)', fontWeight: '700' }}>
                                      Aguardando Cotação
                                    </span>
                                  )}
                                </div>
                              )}

                              {/* Variação Percentual (Economia ou Aumento) */}
                              {precoOmie > 0 && valorUnitAtual > 0 && (() => {
                                const diff = valorUnitAtual - precoOmie;
                                const perc = ((diff / precoOmie) * 100).toFixed(1);
                                if (diff < 0) {
                                  return (
                                    <span style={{ fontSize: '0.7rem', fontWeight: '700', color: 'var(--cor-sucesso)', background: 'rgba(16, 185, 129, 0.15)', padding: '1px 6px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                      <TrendingDown size={12} /> Economia: {Math.abs(perc)}% (-{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Math.abs(diff))})
                                    </span>
                                  );
                                } else if (diff > 0) {
                                  return (
                                    <span style={{ fontSize: '0.7rem', fontWeight: '700', color: 'var(--cor-erro)', background: 'rgba(239, 68, 68, 0.15)', padding: '1px 6px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                      <TrendingUp size={12} /> Variação: +{perc}% (+{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(diff)})
                                    </span>
                                  );
                                } else {
                                  return (
                                    <span style={{ fontSize: '0.7rem', fontWeight: '600', color: 'var(--cor-texto-secundario)', background: 'var(--cor-fundo-sutil)', padding: '1px 6px', borderRadius: '4px' }}>
                                      Mesmo valor Omie
                                    </span>
                                  );
                                }
                              })()}

                              {/* Badges de Origem */}
                              <div style={{ display: 'flex', gap: '4px', marginTop: '2px' }}>
                                {(cot?.origem === 'portal' || modalPlanilha.resumo.origem === 'portal') ? (
                                  <span style={{ fontSize: '0.68rem', background: 'rgba(16, 185, 129, 0.15)', color: 'var(--cor-sucesso)', padding: '2px 6px', borderRadius: '4px', fontWeight: '600', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
                                    Preço do Link
                                  </span>
                                ) : (
                                  <span style={{ fontSize: '0.68rem', background: 'rgba(192, 38, 211, 0.15)', color: '#c026d3', padding: '2px 6px', borderRadius: '4px', fontWeight: '600', border: '1px solid rgba(192, 38, 211, 0.3)' }}>
                                    Preço do PDF
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td>
                            {podeEditarPlanilha ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'center' }}>
                                <div className={styles.planilhaInputGroup} style={{ width: '124px' }}>
                                  <select
                                    className={styles.planilhaSelect}
                                    style={{ width: '48px', border: 'none', borderRight: '1px solid var(--cor-borda-cartao)', borderRadius: 0, height: '100%', padding: '0 2px', fontSize: '0.72rem', fontWeight: 700, background: 'var(--cor-fundo-secundario)' }}
                                    value={ed.tipoDesconto || 'percentual'}
                                    onChange={(e) => atualizarCampoPlanilha(key, 'tipoDesconto', e.target.value)}
                                    title="Tipo de desconto neste item (% ou R$)"
                                  >
                                    <option value="percentual">%</option>
                                    <option value="valor">R$</option>
                                  </select>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    placeholder="0"
                                    className={`${styles.planilhaInputInner} ${styles.planilhaInputInnerPreco}`}
                                    value={ed.descontoValor ?? ''}
                                    onChange={(e) => atualizarCampoPlanilha(key, 'descontoValor', e.target.value)}
                                  />
                                </div>
                                {detLinhaPlanilha?.valorDescontoItem > 0 && (
                                  <span style={{ fontSize: '0.68rem', color: 'var(--cor-sucesso)', fontWeight: 700 }}>
                                    -{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(detLinhaPlanilha.valorDescontoItem)}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div style={{ fontSize: '0.78rem', textAlign: 'center', color: 'var(--cor-sucesso)', fontWeight: 700 }}>
                                {formatarDescontoItemTexto(cot) || <span style={{ color: 'var(--cor-texto-secundario)', fontWeight: 400 }}>-</span>}
                              </div>
                            )}
                          </td>
                          <td>
                            {podeEditarPlanilha ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                <div className={styles.planilhaInputGroup} style={{ width: '134px' }}>
                                  <span className={styles.planilhaInputAddon} style={{ fontSize: '0.68rem', padding: '0 5px' }}>IPI</span>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    placeholder="0,00"
                                    className={`${styles.planilhaInputInner} ${styles.planilhaInputInnerPreco}`}
                                    value={ed.valorIpi ?? ''}
                                    onChange={(e) => atualizarCampoPlanilha(key, 'valorIpi', e.target.value)}
                                  />
                                </div>
                                <div className={styles.planilhaInputGroup} style={{ width: '134px' }}>
                                  <span className={styles.planilhaInputAddon} style={{ fontSize: '0.68rem', padding: '0 5px' }}>ST</span>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    placeholder="0,00"
                                    className={`${styles.planilhaInputInner} ${styles.planilhaInputInnerPreco}`}
                                    value={ed.valorSt ?? ''}
                                    onChange={(e) => atualizarCampoPlanilha(key, 'valorSt', e.target.value)}
                                  />
                                </div>
                              </div>
                            ) : (
                              <div style={{ fontSize: '0.78rem', textAlign: 'center', color: (valorIpiAtual + valorStAtual) > 0 ? 'var(--cor-destaque)' : 'var(--cor-texto-secundario)', fontWeight: (valorIpiAtual + valorStAtual) > 0 ? 700 : 400 }}>
                                {valorIpiAtual > 0 && <div>IPI: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valorIpiAtual)}</div>}
                                {valorStAtual > 0 && <div>ST: {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valorStAtual)}</div>}
                                {valorIpiAtual <= 0 && valorStAtual <= 0 && '-'}
                              </div>
                            )}
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 'bold', whiteSpace: 'nowrap' }}>
                            {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(subtotal)}
                          </td>
                        </tr>
                      );
                    })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className={styles.planilhaFooter}>
                <div style={{ display: 'flex', gap: '14px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <div style={{ background: 'var(--cor-fundo-cartao)', padding: '10px 18px', borderRadius: '8px', border: '1px solid var(--cor-borda-cartao)' }}>
                    <div style={{ fontSize: '0.82rem', color: 'var(--cor-texto-secundario)' }}>
                      Total Calculado {freteLivePlanilha > 0 ? `(c/ Frete ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(freteLivePlanilha)})` : ''}:
                    </div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 'bold', color: 'var(--cor-destaque)' }}>
                      {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalLivePlanilha)}
                    </div>
                    {(totalDescontosPlanilha > 0 || totalImpostosPlanilha > 0 || freteLivePlanilha > 0) && (
                      <div style={{ fontSize: '0.75rem', color: 'var(--cor-texto-secundario)', marginTop: '3px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        {totalDescontosPlanilha > 0 && (
                          <span>Bruto: <strong style={{ color: 'var(--cor-texto-principal)' }}>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalProdutosBrutoPlanilha)}</strong></span>
                        )}
                        {totalDescontosPlanilha > 0 && (
                          <span>Desc: <strong style={{ color: 'var(--cor-sucesso)' }}>-{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalDescontosPlanilha)}</strong></span>
                        )}
                        <span>Prod: <strong style={{ color: 'var(--cor-texto-principal)' }}>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalProdutosPlanilha)}</strong></span>
                        {totalImpostosPlanilha > 0 && (
                          <span>Imp: <strong style={{ color: 'var(--cor-destaque)' }}>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalImpostosPlanilha)}</strong></span>
                        )}
                        {freteLivePlanilha > 0 && (
                          <span>Frete: <strong style={{ color: 'var(--cor-texto-principal)' }}>{new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(freteLivePlanilha)}</strong></span>
                        )}
                      </div>
                    )}
                    {totalDescontoGeralPlanilha > 0 && (
                      <div style={{ fontSize: '0.76rem', color: 'var(--cor-sucesso)', marginTop: '3px', fontWeight: 'bold' }}>
                        Desconto Geral ({descGlobalLiveCfg.tipo === 'valor'
                          ? `-${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalDescontoGeralPlanilha)}`
                          : `-${descGlobalLiveCfg.valor}%`}) aplicado nos produtos
                      </div>
                    )}
                  </div>
                  <div style={{ background: 'var(--cor-fundo-cartao)', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--cor-borda-cartao)' }}>
                    <div style={{ fontSize: '0.78rem', color: 'var(--cor-texto-secundario)', marginBottom: '4px' }}>Desconto Geral do Fornecedor:</div>
                    {podeEditarPlanilha ? (
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <select
                          className={styles.planilhaSelect}
                          style={{ width: '74px', fontWeight: 700 }}
                          value={tipoDescontoGeralPlanilha}
                          onChange={(e) => setTipoDescontoGeralPlanilha(e.target.value)}
                          title="Modalidade do desconto geral (% ou R$)"
                        >
                          <option value="percentual">%</option>
                          <option value="valor">R$</option>
                        </select>
                        <div className={styles.planilhaInputGroup} style={{ width: '126px' }}>
                          <span className={styles.planilhaInputAddon}>{tipoDescontoGeralPlanilha === 'valor' ? 'R$' : '%'}</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="0,00"
                            className={`${styles.planilhaInputInner} ${styles.planilhaInputInnerPreco}`}
                            value={descontoGeralPlanilha}
                            onChange={(e) => setDescontoGeralPlanilha(e.target.value)}
                          />
                        </div>
                      </div>
                    ) : (
                      <strong style={{ fontSize: '1rem', color: totalDescontoGeralPlanilha > 0 ? 'var(--cor-sucesso)' : 'var(--cor-texto-principal)' }}>
                        {descGlobalLiveCfg.valor > 0
                          ? (descGlobalLiveCfg.tipo === 'valor'
                            ? `-${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(descGlobalLiveCfg.valor)}`
                            : `-${descGlobalLiveCfg.valor}%`)
                          : 'Sem desconto'}
                      </strong>
                    )}
                  </div>
                  <div style={{ background: 'var(--cor-fundo-cartao)', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--cor-borda-cartao)' }}>
                    <div style={{ fontSize: '0.78rem', color: 'var(--cor-texto-secundario)', marginBottom: '4px' }}>Frete do Fornecedor:</div>
                    {podeEditarPlanilha ? (
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <div className={styles.planilhaInputGroup} style={{ width: '134px' }}>
                          <span className={styles.planilhaInputAddon}>R$</span>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="0,00"
                            className={`${styles.planilhaInputInner} ${styles.planilhaInputInnerPreco}`}
                            value={fretePlanilha}
                            onChange={(e) => setFretePlanilha(e.target.value)}
                          />
                        </div>
                        <select
                          className={styles.planilhaSelect}
                          style={{ width: '112px' }}
                          value={tipoFretePlanilha}
                          onChange={(e) => setTipoFretePlanilha(e.target.value)}
                          title="Modalidade de frete (CIF / FOB)"
                        >
                          <option value="">Modalidade</option>
                          <option value="CIF">CIF</option>
                          <option value="FOB">FOB</option>
                        </select>
                      </div>
                    ) : (
                      <strong style={{ fontSize: '1rem', color: 'var(--cor-texto-principal)' }}>
                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(freteLivePlanilha)}
                        {modalPlanilha.req.tipos_frete_por_fornecedor?.[String(modalPlanilha.fornId)]
                          ? ` (${modalPlanilha.req.tipos_frete_por_fornecedor[String(modalPlanilha.fornId)]})`
                          : ''}
                      </strong>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                  <button
                    type="button"
                    disabled={salvandoPlanilha}
                    onClick={() => setModalPlanilha(null)}
                    style={{ padding: '10px 16px', borderRadius: '6px', border: '1px solid var(--cor-borda-cartao)', background: 'var(--cor-fundo-cartao)', color: 'var(--cor-texto-principal)', cursor: 'pointer', fontWeight: 600 }}
                  >
                    Fechar
                  </button>
                  {podeEditarPlanilha && (
                    <button
                      type="button"
                      disabled={salvandoPlanilha}
                      onClick={salvarEdicaoPlanilha}
                      style={{ padding: '10px 20px', borderRadius: '6px', border: 'none', background: 'var(--cor-destaque)', color: 'var(--cor-texto-inverso)', cursor: salvandoPlanilha ? 'not-allowed' : 'pointer', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                    >
                      <Check size={17} />
                      {salvandoPlanilha ? 'Salvando...' : 'Salvar Alterações da Planilha'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Assistente de IA Modal */}
      <AssistenteIAOrcamento
        isOpen={modalIAAberto}
        onClose={() => setModalIAAberto(false)}
        reqId={dadosModalIA.reqId}
        fornId={dadosModalIA.fornId}
        fornNome={dadosModalIA.fornNome}
        fornCnpj={dadosModalIA.fornCnpj}
        tipo={dadosModalIA.tipo}
        itensRequisicao={(requisicoes.find(r => r.id === dadosModalIA.reqId)?.itens || []).map(i => ({ codigo: i.codigo, descricao: i.descricao, quantidade: i.quantidade, unidade: i.unidade }))}
        onTextSaved={handleTextSaved}
        onPrecosExtraidos={handlePrecosExtraidos}
      />

      <ChatConsultorGlobal
        isOpen={modalChatGlobalAberto}
        onClose={() => setModalChatGlobalAberto(false)}
        req={filtrarRequisicaoAtivos(requisicoes.find(r => String(r.id) === String(reqIdChatGlobal?.id || reqIdChatGlobal)) || reqIdChatGlobal)}
        requisicoes={requisicoes.map(filtrarRequisicaoAtivos)}
        onMudarReq={(novaReq) => setReqIdChatGlobal(novaReq)}
        textosCotacoes={textosCotacoes}
        fornecedores={fornecedores}
        onSelecionarVencedor={(fornId) => selecionarVencedorGlobal(reqIdChatGlobal?.id || reqIdChatGlobal, fornId)}
        onAprovar={() => {
          handleAprovarOrcamento(reqIdChatGlobal?.id || reqIdChatGlobal);
          setModalChatGlobalAberto(false);
        }}
      />


      {modalCancelarReq.aberto && (
        <ModalCancelarRequisicao
          requisicao={modalCancelarReq.requisicao}
          onClose={() => setModalCancelarReq({ aberto: false, requisicao: null })}
          onSuccess={() => {
            setModalCancelarReq({ aberto: false, requisicao: null });
            fetchDados();
            if (typeof onAtualizarContadores === 'function') onAtualizarContadores();
            window.dispatchEvent(new CustomEvent('compras_contadores_atualizados'));
          }}
          origemModulo="Compras"
          etapaNoMomento="Em Orçamento"
        />
      )}

      <ConfiguracaoCompras
        aberto={modalConfigComprasAberto}
        onFechar={() => setModalConfigComprasAberto(false)}
        contatos={contatosWhatsappDiretoria}
        onContatosAtualizados={(novos) => setContatosWhatsappDiretoria(novos)}
      />

      <ModalEnvioWhatsappDiretoria
        key={dadosEnvioDiretoriaModal?.req?.id || 'fechado'}
        dadosEnvio={dadosEnvioDiretoriaModal}
        contatos={contatosWhatsappDiretoria}
        enviando={Boolean(enviandoDiretoriaId)}
        onFechar={() => {
          if (!enviandoDiretoriaId) setDadosEnvioDiretoriaModal(null);
        }}
        onAbrirConfiguracoes={() => setModalConfigComprasAberto(true)}
        onConfirmarEnvio={handleConfirmarEnvioDiretoriaModal}
      />

      {reqParaAnalise && (
        <AnaliseProdutoCompras
          requisicao={filtrarRequisicaoAtivos(requisicoes.find(r => String(r.id) === String(reqParaAnalise?.id || reqParaAnalise)) || reqParaAnalise)}
          fornecedores={fornecedores}
          textosCotacoes={textosCotacoes}
          onClose={() => setReqParaAnalise(null)}
        />
      )}
    </div>
  );
};

export default Orcamentos;
