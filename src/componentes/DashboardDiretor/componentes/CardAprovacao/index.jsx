import React, { useState } from 'react';
import { Check, X, FileText, ChevronDown, ChevronUp, Printer, Building2, RotateCcw } from 'lucide-react';
import styles from './CardAprovacao.module.css';
import { imprimirParecerCotacao } from '../../../../utils/impressaoParecerCotacao';
import {
  deduplicarCotacoes,
  calcularSubtotalOpcao,
  calcularResumoFornecedoresCotacao,
  calcularBreakdownCotacaoRequisicao
} from '../../../../utils/cotacoesHelper';
import CabecalhoCompactoDiretor from '../CabecalhoCompactoDiretor';
import DetalhesCotacaoDiretor from '../DetalhesCotacaoDiretor';

const CardAprovacao = ({ req, onAcao, fornecedores = [] }) => {
  const [expandido, setExpandido] = useState(false);

  const isCotacao = req.tipoOrigem === 'COTACAO_COMPRAS';
  const ehDestravamento = req.tipoPendencia === 'SOLICITACAO_DESTRAVAMENTO';
  const itens = (req.itens || req.itensCarrinho || []).filter(i => !i?.oculto && !i?.oculto_orcamento);

  const obterCotacaoVencedora = (item) => {
    if (!item?.cotacoes || item.cotacoes.length === 0) return null;
    const cotacoesUnicas = deduplicarCotacoes(item.cotacoes);
    const mapaVencedores = req.vencedores || req.vencedores_pre_aprovados || {};
    const vencedorId = mapaVencedores[item.codigo] || mapaVencedores[item.id];
    if (vencedorId) {
      const encontrada = cotacoesUnicas.find(c => String(c.id) === String(vencedorId));
      if (encontrada) return encontrada;
    }
    const comPreco = cotacoesUnicas.filter(c => Number(c.valorUnitario) > 0);
    if (comPreco.length > 0) {
      return comPreco.reduce((min, cur) =>
        calcularSubtotalOpcao(cur, item.quantidade) < calcularSubtotalOpcao(min, item.quantidade) ? cur : min
      );
    }
    return cotacoesUnicas[0];
  };

  const breakdownCalculado = isCotacao
    ? calcularBreakdownCotacaoRequisicao(req, { fallbackMenorPreco: false })
    : null;
  const valorTotal = isCotacao && breakdownCalculado && breakdownCalculado.qtdItensContabilizados > 0
    ? breakdownCalculado.totalGeral
    : (req.valorEstimado !== undefined && req.valorEstimado !== null && Number(req.valorEstimado) > 0
        ? Number(req.valorEstimado)
        : calcularBreakdownCotacaoRequisicao(req).totalGeral);

  const solicitanteNome = isCotacao
    ? (req.solicitante || 'Almoxarifado Central')
    : (req.solicitante || req.requisitante || 'Oficina');

  const setorNome = req.departamento || req.setor || (isCotacao ? 'SUPRIMENTOS' : 'GERAL');
  const identificador = req.codigo || req.id || (isCotacao ? `REQ-${req.id}` : 'O.S.');
  const isUrgente = req.prioridade === 'urgente' || req.prioridade === 'URGENTE' || req.isEmergencia;

  const getNomeFornecedor = (cot) => {
    if (!cot) return 'Item da requisição';
    if (cot.fornecedorNome && cot.fornecedorNome !== 'Fornecedor Vencedor') return cot.fornecedorNome;
    if (cot.nome_fantasia) return cot.nome_fantasia;
    if (cot.razao_social) return cot.razao_social;
    if (cot.nomeFantasia) return cot.nomeFantasia;

    const fId = cot.fornecedorId || cot.fornecedor || cot.codigo_fornecedor;
    if (fId && Array.isArray(fornecedores) && fornecedores.length > 0) {
      const f = fornecedores.find(x =>
        String(x.codigo_cliente_omie) === String(fId) ||
        String(x.id) === String(fId) ||
        String(x.codigo) === String(fId) ||
        String(x.cnpj_cpf) === String(fId)
      );
      if (f) return f.nome_fantasia || f.razao_social;
    }

    if (fId && isNaN(fId) && fId !== 'N/A') {
      return String(fId);
    }

    return (cot.fornecedorNome && cot.fornecedorNome !== 'Fornecedor Vencedor')
      ? cot.fornecedorNome
      : (fId ? `Fornecedor #${fId}` : 'Fornecedor Homologado');
  };

  const calcularResumoFornecedores = () => {
    if (!isCotacao || !Array.isArray(itens) || itens.length === 0) return [];
    const mapaVencedores = req.vencedores || req.vencedores_pre_aprovados || {};
    return calcularResumoFornecedoresCotacao(
      itens,
      mapaVencedores,
      (cot) => getNomeFornecedor(cot),
      req.fretes_por_fornecedor || {},
      req.tipos_frete_por_fornecedor || {},
      req.descontos_por_fornecedor || {}
    );
  };

  const resumoFornecedores = isCotacao ? calcularResumoFornecedores() : [];

  const bordaClasse = isUrgente
    ? styles.bordaUrgente
    : (isCotacao ? styles.bordaCotacao : styles.bordaOS);

  return (
    <div className={`${styles.cardExecutivo} ${bordaClasse}`}>

      {/* CABEÇALHO COMPACTO PADRONIZADO */}
      <CabecalhoCompactoDiretor
        req={req}
        isCotacao={isCotacao}
        ehDestravamento={ehDestravamento}
        dataPrincipal={req.dataEnvio || req.dataCriacao}
        onClickHeader={() => setExpandido(!expandido)}
      />

      {ehDestravamento && (
        <div className={styles.bannerRejeicaoAnterior}>
          <div className={styles.bannerRejeicaoTop}>
            <RotateCcw size={13} />
            <span>Solicitação de Alteração / Destravamento (Compras)</span>
          </div>
          <div className={styles.bannerRejeicaoTexto}>
            <strong>{req.solicitacaoDestravamento?.solicitadoPor || 'Compras'}:</strong> {req.motivoSolicitacaoDestravamento || 'Sem justificativa informada.'}
          </div>
        </div>
      )}

      {/* BANNER DE COTAÇÃO REENVIADA SE HOUVE REJEIÇÃO ANTERIOR */}
      {req.ultimaRejeicao && (
        <div className={styles.bannerRejeicaoAnterior}>
          <div className={styles.bannerRejeicaoTop}>
            <RotateCcw size={13} />
            <span>Cotação Reenviada para Nova Deliberação (Rodada {req.rodadaAtual || 2})</span>
          </div>
          <div className={styles.bannerRejeicaoTexto}>
            <strong>Anteriormente recusada em {new Date(req.ultimaRejeicao.data).toLocaleDateString('pt-BR')} por {req.ultimaRejeicao.diretor || 'Diretoria'}:</strong> "{req.ultimaRejeicao.motivo}"
          </div>
        </div>
      )}

      {/* CORPO PRINCIPAL */}
      <div className={styles.cardMain}>

        {/* SOLICITANTE E DEPARTAMENTO (Exibido para OS) */}
        {!isCotacao && (
          <div className={styles.solicitanteBlock}>
            <div className={styles.solicitanteNome}>{solicitanteNome}</div>
            <div className={styles.metaInfoRow}>
              <span className={styles.metaInfoItem}>
                <Building2 size={13} color="#ea580c" />
                {setorNome}
              </span>
            </div>
          </div>
        )}

        {/* VALOR TOTAL */}
        <div className={styles.valorCardBox}>
          <div className={styles.valorCardLabelGroup}>
            <span className={styles.valorCardLabel}>
              {isCotacao ? 'Investimento Proposto' : 'Valor Orçado'}
            </span>
            <span className={styles.valorCardSublabel}>
              {itens.length} {itens.length === 1 ? 'item homologado' : 'itens homologados'}
            </span>
          </div>
          <div className={styles.valorCardTotal}>
            {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valorTotal)}
          </div>
        </div>

        {/* AÇÕES DE DECISÃO */}
        <div className={styles.actionsBar}>

          <div className={styles.secondaryActionsRow}>
            <button
              type="button"
              className={styles.btnExpandir}
              onClick={() => setExpandido(!expandido)}
              title="Ver itens da solicitação"
            >
              <FileText size={14} />
              <span>{itens.length} {itens.length === 1 ? 'Item' : 'Itens'}</span>
              {expandido ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            {isCotacao && (
              <button
                type="button"
                className={styles.btnParecerPdfMini}
                onClick={() => imprimirParecerCotacao(req, { fornecedores })}
                title="Visualizar Parecer Oficial em PDF"
              >
                <Printer size={14} />
                <span>Parecer PDF</span>
              </button>
            )}
          </div>

          <div className={styles.decisionButtonsRow}>
            <button
              type="button"
              className={styles.btnRejeitar}
              onClick={() => onAcao(req.id || req.codigo, ehDestravamento ? 'negar_destravamento' : 'rejeitar', req.tipoOrigem)}
              title="Recusar solicitação"
            >
              <X size={15} />
              <span>{ehDestravamento ? 'Negar Alteração' : 'Recusar'}</span>
            </button>

            <button
              type="button"
              className={styles.btnAutorizar}
              onClick={() => onAcao(req.id || req.codigo, ehDestravamento ? 'autorizar_destravamento' : 'aprovar', req.tipoOrigem)}
              title="Homologar e assinar digitalmente"
            >
              <Check size={15} />
              <span>{ehDestravamento ? 'Autorizar Alteração' : 'Autorizar'}</span>
            </button>
          </div>

        </div>

      </div>

      {/* ÁREA EXPANDIDA (DETALHES) */}
      {expandido && (
        <div className={styles.expandedArea}>

          <div className={styles.expandedTop}>
            <span className={styles.protocoloInfo}>
              Protocolo Oficial: <strong>{isCotacao ? `REQ #${req.id}` : `#${identificador}`}</strong> • Parecer Técnico e Comercial
            </span>
            <span className={styles.itensContadorBadge}>
              {itens.length} {itens.length === 1 ? 'item cotado' : 'itens cotados'}
            </span>
          </div>

          {isCotacao && (req.observacao_solicitante || req.observacoes || req.justificativa) && (
            <div className={styles.parecerChefeBox} style={{ marginBottom: '10px' }}>
              <div className={styles.parecerBoxTitle}>Justificativa da Requisição (Almoxarifado / Solicitante):</div>
              <div className={styles.parecerBoxContent}>{req.observacao_solicitante || req.observacoes || req.justificativa}</div>
            </div>
          )}

          {isCotacao && (req.observacao_envio_diretoria || (req.observacao && req.observacao !== (req.observacao_solicitante || req.observacoes || req.justificativa))) && (
            <div className={styles.parecerCompradorBox}>
              <div className={styles.parecerBoxTitle}>Parecer Comercial & Justificativa do Comprador:</div>
              <div className={styles.parecerBoxContent}>{req.observacao_envio_diretoria || req.observacao}</div>
            </div>
          )}

          {!isCotacao && req.observacaoChefe && (
            <div className={styles.parecerChefeBox}>
              <div className={styles.parecerBoxTitle}>Parecer Técnico da Oficina:</div>
              <div className={styles.parecerBoxContent}>{req.observacaoChefe}</div>
            </div>
          )}

          <DetalhesCotacaoDiretor
            req={req}
            itens={itens}
            isCotacao={isCotacao}
            resumoFornecedores={resumoFornecedores}
            valorTotal={valorTotal}
            obterCotacaoVencedora={obterCotacaoVencedora}
            getNomeFornecedor={(cot) => getNomeFornecedor(cot)}
            styles={styles}
            totalLabel="Total da Cotação"
          />

        </div>
      )}

    </div>
  );
};

export default CardAprovacao;
