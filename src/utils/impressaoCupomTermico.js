import logoYama from '../assets/yamaservice.png';
import { formatarQuantidadeComUnidade } from './classificadorUnidades';

/**
 * Gera e dispara a impressao do cupom termico padrao "Supermercado / PDV" (80mm).
 * Suporta emissao de 2 vias (Via Almoxarifado com assinatura + Via Colaborador) ou 1 via.
 * 
 * @param {Object} req - Objeto da requisicao contendo itens, id, numeroOS, etc.
 * @param {Object} opcoes - Configuracoes opcionais { duasVias: true/false, viaUnicaTitulo: string }
 */
export const imprimirCupomTermicoAlmoxarifado = (req, opcoes = {}) => {
  if (!req) return;

  const duasVias = opcoes.duasVias !== undefined ? opcoes.duasVias : true;
  const isParcial = req.entrega_parcial;
  const totalItens = req.itens?.reduce((acc, item) => acc + (Number(item.quantidade_entregue ?? item.quantidade) || 0), 0) || 0;
  const totalDevolvidos = req.itens?.reduce((acc, item) => acc + (Number(item.devolvido) || 0), 0) || 0;
  const saldoFinal = totalItens - totalDevolvidos;

  const printWindow = window.open('', '_blank', 'width=420,height=650');
  if (!printWindow) {
    alert('O seu navegador bloqueou a janela de impressao! Por favor, libere os pop-ups para este site para imprimir o comprovante.');
    return;
  }

  const logoUrl = typeof window !== 'undefined' ? new URL(logoYama, window.location.origin).href : '';
  const dataFormatada = req.dataCriacao ? new Date(req.dataCriacao).toLocaleDateString('pt-BR') : new Date().toLocaleDateString('pt-BR');
  const horaFormatada = req.dataCriacao
    ? new Date(req.dataCriacao).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  const renderTabelaItens = () => {
    return (req.itens || []).map((item, index) => {
      const entregue = item.quantidade_entregue ?? item.quantidade;
      const pedida = item.quantidade;
      const devolvido = Number(item.devolvido || 0);
      const saldo = entregue - devolvido;
      const itemNum = String(index + 1).padStart(3, '0');
      const qtdFormatada = formatarQuantidadeComUnidade ? formatarQuantidadeComUnidade(entregue, item.unidade) : `${entregue} ${item.unidade || 'UN'}`;

      return `
        <div class="cupom-item">
          <div class="cupom-item-cabecalho">
            <span class="bold">${itemNum} &nbsp; [${item.codigo || '-'}]</span>
            <span class="bold text-right">${qtdFormatada}</span>
          </div>
          <div class="cupom-item-desc">${item.descricao || 'Item sem descricao'}</div>
          ${(item.localEstoque || req.localEstoque || req.local_estoque) ? `<div class="cupom-aviso-item" style="color: #333;">↳ Local de Saida: <strong>${item.localEstoque || req.localEstoque || req.local_estoque}</strong></div>` : ''}
          ${entregue < pedida ? `<div class="cupom-aviso-item">↳ Solicitado inicialmente: ${pedida} (Falta: ${pedida - entregue})</div>` : ''}
          ${devolvido > 0 ? `<div class="cupom-aviso-item">↳ Devolvido: ${devolvido} | Saldo final: ${saldo}</div>` : ''}
        </div>
      `;
    }).join('');
  };

  const renderBlocoVia = (tipoVia, isSegundaVia = false) => {
    return `
      <div class="cupom-via-bloco ${isSegundaVia ? 'segunda-via' : ''}">
        <div class="logo-container">
          <img src="${logoUrl}" alt="Yamaservice" />
        </div>
        <div class="cabecalho-empresa">
          <div class="bold nome-empresa">YAMASERVICE LTDA</div>
          <div class="bold nome-empresa">ALMOXARIFADO</div>
          <div class="doc-interno">DOCUMENTO NAO FISCAL &bull; MOVIMENTACAO INTERNA</div>
        </div>

        <div class="linha-serrilhada">====================================</div>
        
        <div class="titulo-cupom">
          <div>COMPROVANTE DE ENTREGA DE MATERIAL</div>
          <div class="subtitulo-req">REQUISICAO Nº ${req.id ? String(req.id).slice(-6).toUpperCase() : 'AVULSA'}</div>
        </div>

        <div class="linha-serrilhada">------------------------------------</div>

        <div class="cupom-dados">
          <div class="linha-dado"><span>DATA / HORA:</span> <strong>${dataFormatada} as ${horaFormatada}</strong></div>
          <div class="linha-dado"><span>ORDEM SERVICO:</span> <strong>${req.numeroOS || 'BALCAO / USO GERAL'}</strong></div>
          <div class="linha-dado"><span>SETOR / DEPTO:</span> <strong>${req.departamento || req.centroCusto || 'N/A'}</strong></div>
          <div class="linha-dado"><span>SOLICITANTE:</span> <strong>${req.contatoCliente || 'COLABORADOR'}</strong></div>
          ${req.vendedor ? `<div class="linha-dado"><span>ATENDENTE / VEND:</span> <strong>${req.vendedor}</strong></div>` : ''}
          ${(req.remessa_omie?.numeroRemessa || req.remessa_omie?.nCodRem) ? `<div class="linha-dado"><span>REMESSA OMIE:</span> <strong>#${req.remessa_omie.numeroRemessa ? (Number(req.remessa_omie.numeroRemessa) ? Number(req.remessa_omie.numeroRemessa).toLocaleString('pt-BR') : req.remessa_omie.numeroRemessa) : req.remessa_omie.nCodRem}</strong></div>` : ''}
        </div>

        ${isParcial ? `
          <div class="badge-alerta-parcial">
            *** ATENCAO: ENTREGA PARCIAL INCOMPLETA ***
          </div>
        ` : ''}

        <div class="linha-serrilhada">====================================</div>
        <div class="cabecalho-colunas">
          <span>ITEM &nbsp; CODIGO</span>
          <span style="float: right;">QTD ENTREGUE</span>
        </div>
        <div class="linha-serrilhada">------------------------------------</div>
        <div class="lista-itens">
          ${renderTabelaItens()}
        </div>

        <div class="linha-serrilhada">====================================</div>

        <div class="cupom-totais">
          <div class="linha-total">
            <span>TOTAL DE ITENS DISTINTOS:</span>
            <strong>${req.itens?.length || 0}</strong>
          </div>
          <div class="linha-total destaque">
            <span>TOTAL DE PECAS ENTREGUES:</span>
            <strong>${totalItens}</strong>
          </div>
          ${totalDevolvidos > 0 ? `
            <div class="linha-total">
              <span>TOTAL DE PECAS DEVOLVIDAS:</span>
              <strong>${totalDevolvidos}</strong>
            </div>
            <div class="linha-total destaque">
              <span>SALDO EM PODER:</span>
              <strong>${saldoFinal}</strong>
            </div>
          ` : ''}
        </div>

        <div class="linha-serrilhada">------------------------------------</div>
        <div class="identificacao-via">*** ${tipoVia} ***</div>

        ${tipoVia.includes('ALMOXARIFADO') ? `
          <div class="campo-assinatura">
            <div class="linha-traco-assinatura"></div>
            <div class="bold nome-assinante">${req.contatoCliente || 'Assinatura do Recebedor'}</div>
            <div class="termo-responsabilidade">Declaro ter conferido e recebido os materiais acima listados em perfeito estado.</div>
          </div>
        ` : `
          <div class="campo-canhoto-colaborador">
            <div>Conserve este comprovante para sua conferencia na O.S.</div>
          </div>
        `}

        <div class="rodape-cupom">
          <div>YAMASERVICE GESTAO INTEGRADA</div>
          <div>Obrigado e um otimo trabalho!</div>
        </div>
      </div>
    `;
  };

  printWindow.document.write(`
    <!DOCTYPE html>
    <html lang="pt-BR">
      <head>
        <meta charset="utf-8" />
        <title>Cupom - OS ${req.numeroOS || (req.id ? req.id.slice(-6) : 'Req')}</title>
        <style>
          * { box-sizing: border-box; }
          body {
            margin: 0;
            padding: 0;
            background: #ffffff;
            color: #000000;
            font-family: 'Courier New', Courier, monospace;
            font-size: 11px;
            line-height: 1.25;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          .recibo-termico-pagina {
            width: 72mm;
            max-width: 72mm;
            margin: 0 auto;
            background: #ffffff;
            padding: 2mm 1mm;
          }

          .logo-container {
            text-align: center;
            margin-bottom: 4px;
          }
          .logo-container img {
            max-width: 130px;
            height: auto;
            filter: brightness(0);
          }

          .cabecalho-empresa {
            text-align: center;
            font-size: 10px;
            line-height: 1.2;
            margin-bottom: 4px;
          }
          .nome-empresa {
            font-size: 11.5px;
            letter-spacing: 0.3px;
          }
          .doc-interno {
            font-size: 8px;
            margin-top: 2px;
          }
          .linha-serrilhada {
            text-align: center;
            font-size: 9.5px;
            letter-spacing: -0.5px;
            margin: 3px 0;
          }
          .titulo-cupom {
            text-align: center;
            font-weight: 700;
            font-size: 11px;
            margin: 4px 0;
          }
          .subtitulo-req {
            font-size: 9px;
            font-weight: normal;
          }
          .cupom-dados {
            font-size: 10px;
            margin: 4px 0;
          }
          .linha-dado {
            display: flex;
            justify-content: space-between;
            margin-bottom: 2px;
          }
          .badge-alerta-parcial {
            background: #000;
            color: #fff;
            text-align: center;
            font-weight: 700;
            font-size: 8.5px;
            padding: 2px;
            margin: 4px 0;
          }
          .cabecalho-colunas {
            display: flex;
            justify-content: space-between;
            font-weight: 700;
            font-size: 9.5px;
          }
          .cupom-totais {
            margin: 4px 0;
          }
          .linha-total {
            display: flex;
            justify-content: space-between;
            font-size: 10px;
            margin-bottom: 2px;
          }
          .linha-total.destaque {
            font-size: 11px;
            font-weight: 700;
            padding: 2px 0;
            border-top: 1px dashed #000;
            border-bottom: 1px dashed #000;
            margin: 4px 0;
          }
          .identificacao-via {
            text-align: center;
            font-weight: 700;
            font-size: 10px;
            margin: 6px 0;
          }
          .campo-assinatura {
            margin-top: 15px;
            text-align: center;
          }
          .linha-traco-assinatura {
            border-top: 1px solid #000;
            width: 85%;
            margin: 0 auto 4px auto;
          }
          .nome-assinante {
            font-size: 9.5px;
          }
          .termo-responsabilidade {
            font-size: 7.5px;
            margin-top: 2px;
            color: #333;
          }
          .campo-canhoto-colaborador {
            text-align: center;
            font-size: 8.5px;
            margin: 10px 0;
          }
          .corte-serrilha {
            text-align: center;
            font-size: 9px;
            margin: 15px 0;
            letter-spacing: 2px;
          }
          .rodape-cupom {
            text-align: center;
            font-size: 8.5px;
            margin-top: 10px;
            line-height: 1.25;
          }
          .bold { font-weight: 700; }
          .text-right { text-align: right; }
          @media print {
            body {
              background: #ffffff;
              margin: 0;
              padding: 0;
            }
            .recibo-termico-pagina {
              box-shadow: none;
              padding: 1mm 2mm;
              margin: 0 auto;
              width: 72mm;
              max-width: 72mm;
            }
            .segunda-via {
              page-break-before: always;
            }
            @page {
              size: 80mm auto;
              margin: 0mm;
            }
          }
        </style>
      </head>
      <body>
        <div class="recibo-termico-pagina">
          ${renderBlocoVia(duasVias ? '1ª VIA - ALMOXARIFADO' : (opcoes.viaUnicaTitulo || 'VIA ÚNICA'), false)}
          
          ${duasVias ? `
            <div class="corte-serrilha">- - - - - CORTE AQUI - - - - -</div>
            ${renderBlocoVia('2ª VIA - COLABORADOR', true)}
          ` : ''}
        </div>
        <script>
          setTimeout(() => {
            window.print();
            window.close();
          }, 600);
        </script>
      </body>
    </html>
  `);

  printWindow.document.close();
};

/**
 * Gera e dispara a impressao do Extrato Termico de Retiradas do Colaborador (80mm).
 * Documento gerencial/auditoria sem campo de assinatura.
 */
export const imprimirExtratoTermicoColaborador = ({
  colaborador = 'Todos os Colaboradores',
  periodoTexto = 'Periodo Geral',
  requisicoes = [],
  usuarioEmissor = 'Almoxarife',
  podeVerValores = false
}) => {
  const reqsValidas = requisicoes || [];
  if (reqsValidas.length === 0) {
    alert('Nenhuma saida encontrada para este filtro para impressao do extrato.');
    return;
  }

  const printWindow = window.open('', '_blank', 'width=420,height=650');
  if (!printWindow) {
    alert('O seu navegador bloqueou a janela de impressao! Por favor, libere os pop-ups para imprimir.');
    return;
  }

  const logoUrl = typeof window !== 'undefined' ? new URL(logoYama, window.location.origin).href : '';
  const dataHoje = new Date().toLocaleDateString('pt-BR');
  const horaHoje = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  let totalEntregueGeral = 0;
  let totalDevolvidoGeral = 0;
  let valorTotalGeral = 0;
  let qtdConcluidas = 0;
  let qtdCanceladas = 0;

  reqsValidas.forEach(req => {
    const isCancelada = req.status === 'cancelado';
    if (isCancelada) {
      qtdCanceladas++;
    } else {
      qtdConcluidas++;
      (req.itens || []).forEach(item => {
        const entregue = Number(item.quantidade_entregue ?? item.quantidade) || 0;
        const devolvido = Number(item.devolvido || 0);
        const vUnit = Number(item.valor_unitario || item.valorUnitario || 0);

        totalEntregueGeral += entregue;
        totalDevolvidoGeral += devolvido;
        valorTotalGeral += (entregue * vUnit);
      });
    }
  });

  const saldoPendenteGeral = Math.max(0, totalEntregueGeral - totalDevolvidoGeral);

  const renderHistoricoPorReq = () => {
    return reqsValidas.map((req, rIdx) => {
      const isCancelada = req.status === 'cancelado';
      const statusSistema = isCancelada ? 'CANCELADA' : 'CONCLUIDA';
      const dataReq = req.dataCriacao ? new Date(req.dataCriacao).toLocaleDateString('pt-BR') : '-';
      const horaReq = req.dataCriacao ? new Date(req.dataCriacao).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
      const osLabel = req.numeroOS ? `OS: ${req.numeroOS}` : `Extrato #${String(req.id || '').slice(-6)}`;

      const itensHtml = (req.itens || []).map((it) => {
        const ent = Number(it.quantidade_entregue ?? it.quantidade) || 0;
        const dev = Number(it.devolvido || 0);
        const pend = Math.max(0, ent - dev);
        const entFormat = formatarQuantidadeComUnidade ? formatarQuantidadeComUnidade(ent, it.unidade) : `${ent} ${it.unidade || 'UN'}`;
        const local = it.localEstoque || it.local_estoque || req.localEstoque || req.local_estoque || '';

        let avisoDevolucao = '';
        if (!isCancelada && dev > 0) {
          if (pend === 0) {
            avisoDevolucao = `<div class="sub-ok">↳ Devolvido ao almoxarifado: ${dev} ${it.unidade || 'UN'} (Integral)</div>`;
          } else {
            avisoDevolucao = `<div class="sub-pendente">↳ Devolvido: ${dev} ${it.unidade || 'UN'} | Saldo restante: ${pend} ${it.unidade || 'UN'}</div>`;
          }
        }

        return `
          <div class="linha-item-historico">
            <div style="display: flex; justify-content: space-between; align-items: baseline;">
              <span class="${isCancelada ? 'riscado' : ''}">• [${it.codigo}] ${it.descricao}</span>
              <span class="bold text-right ${isCancelada ? 'riscado' : ''}" style="white-space: nowrap; margin-left: 6px;">${entFormat}</span>
            </div>
            ${local && local !== '-' ? `<div class="sub-local">Local: ${local}</div>` : ''}
            ${avisoDevolucao}
          </div>
        `;
      }).join('');

      return `
        <div class="bloco-req-historico ${isCancelada ? 'bloco-cancelado' : ''}">
          <div class="cabecalho-req-historico ${isCancelada ? 'cabecalho-cancelado' : ''}">
            <strong>${rIdx + 1}. ${osLabel} [${statusSistema}]</strong>
            <span>${dataReq} ${horaReq}</span>
          </div>
          ${isCancelada ? '<div class="aviso-cancelada-cupom">* REQUISICAO CANCELADA NO SISTEMA *</div>' : ''}
          ${itensHtml}
        </div>
      `;
    }).join('');
  };

  printWindow.document.write(`
    <!DOCTYPE html>
    <html lang="pt-BR">
      <head>
        <meta charset="utf-8" />
        <title>Extrato Almoxarifado - ${colaborador}</title>
        <style>
          * { box-sizing: border-box; }
          body {
            margin: 0;
            padding: 0;
            background: #ffffff;
            color: #000000;
            font-family: 'Courier New', Courier, monospace;
            font-size: 11px;
            line-height: 1.25;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .recibo-termico-pagina {
            width: 72mm;
            max-width: 72mm;
            margin: 0 auto;
            background: #ffffff;
            padding: 2mm 1mm;
          }
          .logo-container {
            text-align: center;
            margin-bottom: 4px;
          }
          .logo-container img {
            max-width: 120px;
            height: auto;
            filter: brightness(0);
          }
          .cabecalho-empresa {
            text-align: center;
            font-size: 10px;
            line-height: 1.2;
            margin-bottom: 4px;
          }
          .nome-empresa {
            font-size: 11.5px;
            letter-spacing: 0.3px;
          }
          .doc-interno {
            font-size: 8.5px;
            margin-top: 2px;
          }
          .linha-serrilhada {
            text-align: center;
            font-size: 9.5px;
            letter-spacing: -0.5px;
            margin: 3px 0;
          }
          .titulo-cupom {
            text-align: center;
            font-weight: 700;
            font-size: 11.5px;
            margin: 4px 0;
          }
          .subtitulo-cupom {
            text-align: center;
            font-size: 9px;
            font-weight: normal;
          }
          .cupom-dados {
            font-size: 10px;
            margin: 4px 0;
          }
          .linha-dado {
            display: flex;
            justify-content: space-between;
            margin-bottom: 2px;
          }
          .cupom-totais {
            margin: 4px 0;
          }
          .linha-total {
            display: flex;
            justify-content: space-between;
            font-size: 10px;
            margin-bottom: 2px;
          }
          .linha-total.destaque {
            font-size: 11px;
            font-weight: 700;
            padding: 2px 0;
            border-top: 1px dashed #000;
            border-bottom: 1px dashed #000;
            margin: 4px 0;
          }
          .secao-titulo {
            font-weight: 700;
            font-size: 10.5px;
            text-align: center;
            margin: 5px 0 3px 0;
          }
          .bloco-req-historico {
            margin-bottom: 6px;
            border-bottom: 1px dotted #ccc;
            padding-bottom: 4px;
          }
          .cabecalho-req-historico {
            display: flex;
            justify-content: space-between;
            font-size: 9.5px;
            background: #eee;
            padding: 1px 3px;
            margin-bottom: 3px;
          }
          .linha-item-historico {
            font-size: 9px;
            margin-bottom: 3px;
          }
          .sub-local {
            font-size: 8px;
            color: #444;
            padding-left: 8px;
            margin-top: 1px;
          }
          .sub-pendente {
            font-size: 8.5px;
            font-weight: 700;
            color: #000;
            padding-left: 8px;
            margin-top: 1px;
          }
          .sub-ok {
            font-size: 8px;
            color: #333;
            padding-left: 8px;
            margin-top: 1px;
          }
          .riscado {
            text-decoration: line-through;
            color: #555;
          }
          .aviso-cancelada-cupom {
            font-size: 8px;
            font-weight: 700;
            color: #000;
            padding: 1px 3px;
            margin-bottom: 2px;
            background: #eee;
          }
          .cabecalho-cancelado {
            background: #ddd !important;
          }
          .rodape-cupom {
            text-align: center;
            font-size: 8.5px;
            margin-top: 8px;
            line-height: 1.25;
          }
          .bold { font-weight: 700; }
          .text-right { text-align: right; }
          @media print {
            body { margin: 0; padding: 0; }
            .recibo-termico-pagina {
              box-shadow: none;
              padding: 1mm 2mm;
              margin: 0 auto;
              width: 72mm;
              max-width: 72mm;
            }
            @page {
              size: 80mm auto;
              margin: 0mm;
            }
          }
        </style>
      </head>
      <body>
        <div class="recibo-termico-pagina">
          <div class="logo-container">
            <img src="${logoUrl}" alt="Yamaservice" />
          </div>
          <div class="cabecalho-empresa">
            <div class="bold nome-empresa">YAMASERVICE LTDA</div>
            <div class="bold nome-empresa">ALMOXARIFADO CENTRAL</div>
            <div class="doc-interno">CONTROLE INTERNO DE RETIRADAS E SALDOS</div>
          </div>

          <div class="linha-serrilhada">====================================</div>
          <div class="titulo-cupom">EXTRATO DE MATERIAIS / RETIRADAS</div>
          <div class="subtitulo-cupom">RELATORIO CONSULTIVO - SEM ASSINATURA</div>
          <div class="linha-serrilhada">------------------------------------</div>

          <div class="cupom-dados">
            <div class="linha-dado"><span>COLABORADOR:</span> <strong>${colaborador.toUpperCase()}</strong></div>
            <div class="linha-dado"><span>PERIODO:</span> <strong>${periodoTexto}</strong></div>
            <div class="linha-dado"><span>EMISSAO:</span> <strong>${dataHoje} as ${horaHoje}</strong></div>
            <div class="linha-dado"><span>EMITIDO POR:</span> <strong>${usuarioEmissor}</strong></div>
            <div class="linha-dado">
              <span>TOTAL SAIDAS:</span>
              <strong>${reqsValidas.length} (${qtdConcluidas} Concluidas${qtdCanceladas > 0 ? `, ${qtdCanceladas} Canceladas` : ''})</strong>
            </div>
          </div>

          <div class="linha-serrilhada">====================================</div>
          <div class="cupom-totais">
            <div class="linha-total"><span>TOTAL DE ITENS ENTREGUES:</span> <strong>${totalEntregueGeral}</strong></div>
            ${totalDevolvidoGeral > 0 ? `
              <div class="linha-total"><span>TOTAL DE ITENS DEVOLVIDOS:</span> <strong>${totalDevolvidoGeral}</strong></div>
              <div class="linha-total destaque">
                <span>SALDO LIQUIDO APLICADO:</span>
                <strong>${saldoPendenteGeral}</strong>
              </div>
            ` : ''}
            ${podeVerValores ? `
              <div class="linha-total ${totalDevolvidoGeral === 0 ? 'destaque' : ''}">
                <span>VALOR TOTAL RETIRADO:</span>
                <strong>${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valorTotalGeral)}</strong>
              </div>
            ` : ''}
          </div>

          <div class="linha-serrilhada">====================================</div>
          <div class="secao-titulo">HISTORICO DE SAIDAS NO PERIODO</div>
          <div class="linha-serrilhada">------------------------------------</div>
          ${renderHistoricoPorReq()}

          <div class="linha-serrilhada">====================================</div>
          <div class="rodape-cupom">
            <div class="bold">YAMASERVICE GESTAO INTEGRADA</div>
            <div>Documento interno gerado para controle e devolucao de materiais ao almoxarifado.</div>
          </div>
        </div>
        <script>
          setTimeout(() => {
            window.print();
            window.close();
          }, 600);
        </script>
      </body>
    </html>
  `);

  printWindow.document.close();
};

/**
 * Gera e dispara a impressao em formato de Planilha Executiva A4 Paisagem (Landscape).
 * Formatado exatamente como uma planilha do Excel para caber perfeitamente na folha sem quebras.
 */
export const imprimirRelatorioA4Colaborador = ({
  colaborador = 'Todos os Colaboradores',
  periodoTexto = 'Periodo Geral',
  requisicoes = [],
  usuarioEmissor = 'Almoxarife',
  podeVerValores = false
}) => {
  const reqsValidas = requisicoes || [];
  if (reqsValidas.length === 0) {
    alert('Nenhuma saida encontrada para este filtro para impressao da planilha.');
    return;
  }

  const printWindow = window.open('', '_blank', 'width=1150,height=800');
  if (!printWindow) {
    alert('O seu navegador bloqueou a janela de impressao! Por favor, libere os pop-ups para imprimir.');
    return;
  }

  const logoUrl = typeof window !== 'undefined' ? new URL(logoYama, window.location.origin).href : '';
  const dataHoje = new Date().toLocaleDateString('pt-BR');
  const horaHoje = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  let totalEntregueGeral = 0;
  let totalDevolvidoGeral = 0;
  let valorTotalGeral = 0;
  let qtdConcluidas = 0;
  let qtdCanceladas = 0;

  reqsValidas.forEach(req => {
    const isCancelada = req.status === 'cancelado';
    if (isCancelada) {
      qtdCanceladas++;
    } else {
      qtdConcluidas++;
      (req.itens || []).forEach(item => {
        const entregue = Number(item.quantidade_entregue ?? item.quantidade) || 0;
        const devolvido = Number(item.devolvido || 0);
        const vUnit = Number(item.valor_unitario || item.valorUnitario || 0);

        totalEntregueGeral += entregue;
        totalDevolvidoGeral += devolvido;
        valorTotalGeral += (entregue * vUnit);
      });
    }
  });

  const saldoPendenteGeral = Math.max(0, totalEntregueGeral - totalDevolvidoGeral);

  let totalLinhasMovimentacao = 0;
  const linhasTabelaCompleta = reqsValidas.map((req) => {
    const isCancelada = req.status === 'cancelado';
    const statusSistema = isCancelada ? 'Cancelada' : 'Concluída';
    const dataReq = req.dataCriacao ? new Date(req.dataCriacao).toLocaleDateString('pt-BR') : '-';
    const horaReq = req.dataCriacao ? new Date(req.dataCriacao).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
    const osNum = req.numeroOS ? `OS ${req.numeroOS}` : `Extrato #${String(req.id || '').slice(-6)}`;

    return (req.itens || []).map((it) => {
      totalLinhasMovimentacao++;
      const ent = Number(it.quantidade_entregue ?? it.quantidade) || 0;
      const dev = Number(it.devolvido || 0);
      const pend = Math.max(0, ent - dev);
      const local = it.localEstoque || req.localEstoque || req.local_estoque || '01 - Almoxarifado';
      const vUnit = Number(it.valor_unitario || it.valorUnitario || 0);
      const subtotal = ent * vUnit;

      return `
        <tr class="${isCancelada ? 'linha-cancelada' : ''}">
          <td class="col-data">${dataReq} ${horaReq}</td>
          <td class="col-doc">${osNum}</td>
          <td class="col-status"><span class="badge-status ${isCancelada ? 'status-cancelada' : 'status-concluida'}">${statusSistema}</span></td>
          <td class="col-codigo">${it.codigo}</td>
          <td class="col-desc" title="${it.descricao}">${it.descricao}</td>
          <td class="col-local" title="${local}">${local}</td>
          <td class="col-entregue ${isCancelada ? 'riscado-cinza' : ''}">${ent} ${it.unidade || 'UN'}</td>
          <td class="col-devolvido ${dev > 0 ? 'tem-devolucao' : ''}">${dev} ${it.unidade || 'UN'}</td>
          <td class="col-saldo ${pend > 0 && !isCancelada ? 'tem-saldo' : ''}">${isCancelada ? '-' : `${pend} ${it.unidade || 'UN'}`}</td>
          ${podeVerValores ? `<td class="col-subtotal ${isCancelada ? 'riscado-cinza' : ''}">${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(subtotal)}</td>` : ''}
        </tr>
      `;
    }).join('');
  }).join('');

  printWindow.document.write(`
    <!DOCTYPE html>
    <html lang="pt-BR">
      <head>
        <meta charset="utf-8" />
        <title>Planilha de Movimentacoes - ${colaborador}</title>
        <style>
          * { box-sizing: border-box; }
          body {
            font-family: Arial, Helvetica, sans-serif;
            color: #0f172a;
            background: #ffffff;
            margin: 0;
            padding: 8mm 10mm;
            font-size: 8.5pt;
            line-height: 1.15;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          .cabecalho-planilha {
            display: flex;
            justify-content: space-between;
            align-items: center;
            border-bottom: 2px solid #0f172a;
            padding-bottom: 6px;
            margin-bottom: 8px;
          }

          .logo-box img {
            max-width: 125px;
            height: auto;
          }

          .titulo-central {
            text-align: center;
          }

          .titulo-central h1 {
            font-size: 13pt;
            margin: 0 0 2px 0;
            letter-spacing: 0.5px;
            font-weight: 800;
            text-transform: uppercase;
          }

          .titulo-central p {
            margin: 0;
            font-size: 8pt;
            color: #475569;
          }

          .dados-emissao {
            text-align: right;
            font-size: 7.5pt;
            color: #475569;
          }

          .barra-meta-planilha {
            display: flex;
            justify-content: space-between;
            align-items: center;
            background: #f8fafc;
            border: 1px solid #cbd5e1;
            padding: 6px 10px;
            margin-bottom: 8px;
            font-size: 8.5pt;
            flex-wrap: wrap;
            gap: 6px;
          }

          .meta-grupo strong {
            color: #334155;
          }

          .barra-kpis-mini {
            display: flex;
            gap: 12px;
          }

          .badge-kpi {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 2px 7px;
            background: #ffffff;
            border: 1px solid #cbd5e1;
            border-radius: 4px;
            font-size: 8pt;
            font-weight: 700;
          }

          .badge-kpi.destaque-alerta {
            background: #fff7ed;
            border-color: #fdba74;
            color: #c2410c;
          }

          .tabela-planilha {
            width: 100%;
            border-collapse: collapse;
            font-size: 8pt;
            margin-top: 4px;
          }

          .tabela-planilha th {
            background-color: #f1f5f9;
            color: #1e293b;
            font-weight: 700;
            text-transform: uppercase;
            font-size: 7.5pt;
            padding: 4px 6px;
            border: 1px solid #94a3b8;
            white-space: nowrap;
            text-align: left;
            line-height: 1.1;
          }

          .tabela-planilha td {
            padding: 3.5px 6px;
            border: 1px solid #cbd5e1;
            line-height: 1.15;
            vertical-align: middle;
          }

          .tabela-planilha tbody tr:nth-child(even) {
            background-color: #f8fafc;
          }

          .tabela-planilha tbody tr:hover {
            background-color: #f1f5f9;
          }

          .col-data {
            white-space: nowrap;
            font-family: monospace;
            font-size: 8pt;
            width: 100px;
          }

          .col-doc {
            white-space: nowrap;
            font-weight: 700;
            font-family: monospace;
            color: #c2410c;
            width: 85px;
          }

          .col-status {
            text-align: center;
            white-space: nowrap;
            width: 78px;
          }

          .badge-status {
            display: inline-block;
            padding: 1.5px 5px;
            font-size: 7pt;
            font-weight: 700;
            border-radius: 3px;
            text-transform: uppercase;
          }

          .status-concluida {
            background-color: #dcfce7;
            color: #15803d;
            border: 1px solid #86efac;
          }

          .status-cancelada {
            background-color: #fee2e2;
            color: #b91c1c;
            border: 1px solid #fca5a5;
          }

          .linha-cancelada {
            background-color: #fff1f2 !important;
            color: #64748b;
          }

          .riscado-cinza {
            text-decoration: line-through;
            color: #94a3b8;
          }

          .col-codigo {
            white-space: nowrap;
            font-family: monospace;
            font-weight: 700;
            width: 95px;
          }

          .col-desc {
            white-space: normal;
            word-break: break-word;
          }

          .col-local {
            white-space: nowrap;
            max-width: 130px;
            overflow: hidden;
            text-overflow: ellipsis;
            color: #475569;
            width: 130px;
          }

          .col-entregue {
            text-align: center;
            font-weight: 700;
            white-space: nowrap;
            width: 65px;
          }

          .col-devolvido {
            text-align: center;
            white-space: nowrap;
            color: #64748b;
            width: 65px;
          }

          .col-devolvido.tem-devolucao {
            color: #15803d;
            font-weight: 700;
          }

          .col-saldo {
            text-align: center;
            font-weight: 700;
            white-space: nowrap;
            width: 65px;
            color: #475569;
          }

          .col-saldo.tem-saldo {
            color: #ea580c;
            background-color: rgba(234, 88, 12, 0.05);
          }

          .col-subtotal {
            text-align: right;
            font-family: monospace;
            font-weight: 700;
            white-space: nowrap;
            width: 85px;
          }

          .tabela-planilha tfoot td {
            background-color: #e2e8f0;
            border: 1px solid #94a3b8;
            padding: 5px 6px;
            font-size: 8.5pt;
          }

          .rodape-documento {
            margin-top: 10px;
            padding-top: 4px;
            border-top: 1px solid #cbd5e1;
            display: flex;
            justify-content: space-between;
            color: #64748b;
            font-size: 7.5pt;
          }

          @media print {
            body {
              padding: 0;
            }
            @page {
              size: A4 landscape;
              margin: 6mm 8mm;
            }
            .tabela-planilha {
              page-break-inside: auto;
            }
            .tabela-planilha tr {
              page-break-inside: avoid;
              page-break-after: auto;
            }
            .tabela-planilha thead {
              display: table-header-group;
            }
            .tabela-planilha tfoot {
              display: table-footer-group;
            }
          }
        </style>
      </head>
      <body>
        <div class="cabecalho-planilha">
          <div class="logo-box">
            <img src="${logoUrl}" alt="Yamaservice" />
          </div>
          <div class="titulo-central">
            <h1>Relatorio de Movimentacoes e Retiradas</h1>
            <p>Almoxarifado Central &bull; Controle de Consumo e Ferramentas</p>
          </div>
          <div class="dados-emissao">
            <div><strong>Emissao:</strong> ${dataHoje} ${horaHoje}</div>
            <div><strong>Emitido por:</strong> ${usuarioEmissor}</div>
          </div>
        </div>

        <div class="barra-meta-planilha">
          <div class="meta-grupo">
            <strong>COLABORADOR:</strong> <span style="font-size: 10pt; font-weight: 800; color: #0f172a;">${colaborador}</span> &nbsp;|&nbsp;
            <strong>Periodo:</strong> ${periodoTexto} &nbsp;|&nbsp;
            <strong>Registros:</strong> ${totalLinhasMovimentacao} itens (${reqsValidas.length} saidas: ${qtdConcluidas} concluidas${qtdCanceladas > 0 ? `, ${qtdCanceladas} canceladas` : ''})
          </div>

          <div class="barra-kpis-mini">
            <span class="badge-kpi">Entregue Ativo: ${totalEntregueGeral}</span>
            <span class="badge-kpi" style="color: #15803d;">Devolvido: ${totalDevolvidoGeral}</span>
            <span class="badge-kpi ${saldoPendenteGeral > 0 ? 'destaque-alerta' : ''}">Saldo Aberto: ${saldoPendenteGeral}</span>
            ${podeVerValores ? `<span class="badge-kpi" style="color: #c2410c;">Total Ativo: ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valorTotalGeral)}</span>` : ''}
          </div>
        </div>

        <table class="tabela-planilha">
          <thead>
            <tr>
              <th class="col-data">Data/Hora</th>
              <th class="col-doc">Documento</th>
              <th class="col-status" style="text-align: center;">Status</th>
              <th class="col-codigo">Codigo</th>
              <th class="col-desc">Descricao do Produto</th>
              <th class="col-local">Local Saida</th>
              <th class="col-entregue" style="text-align: center;">Entregue</th>
              <th class="col-devolvido" style="text-align: center;">Devolvido</th>
              <th class="col-saldo" style="text-align: center;">Saldo</th>
              ${podeVerValores ? '<th class="col-subtotal" style="text-align: right;">Subtotal</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${linhasTabelaCompleta}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="6" style="text-align: right; font-weight: 800; text-transform: uppercase;">Total Ativo da Planilha:</td>
              <td style="text-align: center; font-weight: 800; white-space: nowrap;">${totalEntregueGeral}</td>
              <td style="text-align: center; font-weight: 800; white-space: nowrap; color: #15803d;">${totalDevolvidoGeral}</td>
              <td style="text-align: center; font-weight: 800; white-space: nowrap; color: ${saldoPendenteGeral > 0 ? '#c2410c' : 'inherit'};">${saldoPendenteGeral}</td>
              ${podeVerValores ? `<td style="text-align: right; font-weight: 800; font-family: monospace; white-space: nowrap;">${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valorTotalGeral)}</td>` : ''}
            </tr>
          </tfoot>
        </table>

        <div class="rodape-documento">
          <div>Yamaservice Gestao Integrada &bull; Documento gerencial interno de almoxarifado (Sem assinatura).</div>
          <div>Gerado automaticamente pelo Sistema</div>
        </div>

        <script>
          window.onload = () => {
            setTimeout(() => {
              window.print();
            }, 400);
          };
        </script>
      </body>
    </html>
  `);

  printWindow.document.close();
};
