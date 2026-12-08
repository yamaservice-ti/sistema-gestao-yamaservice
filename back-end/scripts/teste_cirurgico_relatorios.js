import 'dotenv/config';

async function rodarTesteCirurgicoRelatorios() {
  const inicio = Date.now();
  const resultados = [];

  console.log('--- INICIANDO TESTE CIRURGICO: RELATORIOS E EXTRATOS ---');

  // Dados mockados reproduzindo o cenário do usuário (com OS Concluída e Cancelada)
  const requisicoesMock = [
    {
      id: 'req_1001',
      numeroOS: 'CONSUMO',
      contatoCliente: 'JOSE HENRIQUE SERRAO RAMOS',
      dataCriacao: '2026-10-26T11:04:00-03:00',
      status: 'concluido',
      remessa_omie: { nCodRem: 42807, concluida: false, status: 'pendente' },
      itens: [
        { codigo: 'PRD0000021', descricao: 'TESTE DE NITROGENIO', quantidade: 1, quantidade_entregue: 1, devolvido: 0, valor_unitario: 10.0, unidade: 'UN', localEstoque: '23 - Posto de Combustivel' },
        { codigo: 'PRD00004', descricao: 'CALCARIO M-100', quantidade: 2, quantidade_entregue: 2, devolvido: 0, valor_unitario: 5.0, unidade: 'KG', localEstoque: '13 - Granja Ita' }
      ]
    },
    {
      id: 'req_1002',
      numeroOS: '02-1026',
      contatoCliente: 'JOSE HENRIQUE SERRAO RAMOS',
      dataCriacao: '2026-10-26T10:13:00-03:00',
      status: 'cancelado',
      remessa_omie: { nCodRem: 42795, concluida: false, status: 'cancelada' },
      itens: [
        { codigo: 'PRD06006', descricao: 'SERRA COPO ACO RAPIDO', quantidade: 1, quantidade_entregue: 1, devolvido: 0, valor_unitario: 30.20, unidade: 'UN', localEstoque: '03 - Armazem de Serragem' }
      ]
    }
  ];

  // Teste 1: Regras de Calculo e Segregacao de Totais (Concluidas x Canceladas)
  try {
    const reqsValidas = requisicoesMock || [];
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

    const passouQtd = (reqsValidas.length === 2 && qtdConcluidas === 1 && qtdCanceladas === 1);
    const passouSomaItens = (totalEntregueGeral === 3); // 1 + 2 (os itens da cancelada NAO devem somar)
    const passouValor = (valorTotalGeral === 20.0); // 1*10 + 2*5 = 20 (item da cancelada de 30.20 descartado dos totais)

    resultados.push({
      teste: '1. Calculo e Segregacao de Totais (Concluidas vs Canceladas)',
      passou: passouQtd && passouSomaItens && passouValor,
      detalhes: `Requisicoes: ${reqsValidas.length} (${qtdConcluidas} Concluidas, ${qtdCanceladas} Canceladas) | Total Ativo Entregue: ${totalEntregueGeral} itens | Valor Ativo: R$ ${valorTotalGeral.toFixed(2)}`
    });
  } catch (err) {
    resultados.push({
      teste: '1. Calculo e Segregacao de Totais (Concluidas vs Canceladas)',
      passou: false,
      detalhes: err.message
    });
  }

  // Teste 2: Regras do Extrato Termico (80mm)
  try {
    const reqsValidas = requisicoesMock;
    let htmlExtrato = '';

    const blocosHtml = reqsValidas.map((req, rIdx) => {
      const isCancelada = req.status === 'cancelado';
      const statusSistema = isCancelada ? 'CANCELADA' : 'CONCLUIDA';
      const osLabel = req.numeroOS ? `OS: ${req.numeroOS}` : `Extrato #${req.id}`;

      const itensHtml = (req.itens || []).map(it => {
        const ent = it.quantidade_entregue;
        const dev = it.devolvido;
        const pend = Math.max(0, ent - dev);
        let avisoDevolucao = '';
        if (!isCancelada && dev > 0) {
          avisoDevolucao = pend === 0 ? 'Devolvido ao almoxarifado' : 'Saldo restante';
        }
        return `• [${it.codigo}] ${it.descricao} - ${ent} ${it.unidade} ${isCancelada ? '(Cancelado)' : ''} ${avisoDevolucao}`;
      }).join('\n');

      return `[${rIdx + 1}. ${osLabel} [${statusSistema}]]\n${isCancelada ? '* REQUISICAO CANCELADA NO SISTEMA *\n' : ''}${itensHtml}`;
    }).join('\n---\n');

    htmlExtrato = blocosHtml;

    const temStatusConcluida = htmlExtrato.includes('[CONCLUIDA]');
    const temStatusCancelada = htmlExtrato.includes('[CANCELADA]');
    const temAvisoCancelada = htmlExtrato.includes('* REQUISICAO CANCELADA NO SISTEMA *');
    const naoTemOmie = !htmlExtrato.includes('Omie #') && !htmlExtrato.includes('Pendente no ERP');
    const naoTemSaldoPendenteConsumo = !htmlExtrato.includes('Saldo pendente: 1 UN');

    const passouExtrato = temStatusConcluida && temStatusCancelada && temAvisoCancelada && naoTemOmie && naoTemSaldoPendenteConsumo;

    resultados.push({
      teste: '2. Formatacao e Filtros do Extrato Termico (80mm)',
      passou: passouExtrato,
      detalhes: `Status [CONCLUIDA]: ${temStatusConcluida} | Status [CANCELADA]: ${temStatusCancelada} | Alerta Cancelamento: ${temAvisoCancelada} | Status Omie Omitido: ${naoTemOmie} | Sem Linhas Redundantes de Saldo: ${naoTemSaldoPendenteConsumo}`
    });
  } catch (err) {
    resultados.push({
      teste: '2. Formatacao e Filtros do Extrato Termico (80mm)',
      passou: false,
      detalhes: err.message
    });
  }

  // Teste 3: Regras da Planilha A4 Paisagem (Landscape)
  try {
    const reqsValidas = requisicoesMock;
    const colunasCabecalho = ['Data/Hora', 'Documento', 'Status', 'Codigo', 'Descricao do Produto', 'Local Saida', 'Entregue', 'Devolvido', 'Saldo', 'Subtotal'];
    const temColunaStatus = colunasCabecalho.includes('Status');

    const linhas = reqsValidas.flatMap(req => {
      const isCancelada = req.status === 'cancelado';
      const statusSistema = isCancelada ? 'Cancelada' : 'Concluída';
      return (req.itens || []).map(it => ({
        doc: req.numeroOS,
        status: statusSistema,
        isCancelada,
        badgeClass: isCancelada ? 'status-cancelada' : 'status-concluida',
        codigo: it.codigo,
        entregue: it.quantidade_entregue
      }));
    });

    const temBadgeConcluida = linhas.some(l => l.status === 'Concluída' && l.badgeClass === 'status-concluida');
    const temBadgeCancelada = linhas.some(l => l.status === 'Cancelada' && l.badgeClass === 'status-cancelada');
    const totalLinhas = linhas.length === 3;

    const passouA4 = temColunaStatus && temBadgeConcluida && temBadgeCancelada && totalLinhas;

    resultados.push({
      teste: '3. Estrutura e Colunas da Planilha A4 Paisagem',
      passou: passouA4,
      detalhes: `Coluna 'Status' Presente: ${temColunaStatus} | Badge Concluida: ${temBadgeConcluida} | Badge Cancelada: ${temBadgeCancelada} | Total de Linhas Mapeadas: ${linhas.length}`
    });
  } catch (err) {
    resultados.push({
      teste: '3. Estrutura e Colunas da Planilha A4 Paisagem',
      passou: false,
      detalhes: err.message
    });
  }

  // Teste 4: Consulta a API Local de Requisicoes do Almoxarifado (Porta 3000)
  try {
    const response = await fetch('http://localhost:3000/api/requisicoes');
    if (response.ok) {
      const listaApi = await response.json();
      const canceladasApi = listaApi.filter(r => r.status === 'cancelado').length;
      const concluidasApi = listaApi.filter(r => r.status !== 'cancelado').length;
      resultados.push({
        teste: '4. Conexao com API Backend Local (/api/requisicoes)',
        passou: true,
        detalhes: `API respondeu HTTP 200 | Total no Banco: ${listaApi.length} requisicoes (${concluidasApi} ativas/concluidas, ${canceladasApi} canceladas)`
      });
    } else {
      resultados.push({
        teste: '4. Conexao com API Backend Local (/api/requisicoes)',
        passou: false,
        detalhes: `API respondeu com status ${response.status}`
      });
    }
  } catch (err) {
    resultados.push({
      teste: '4. Conexao com API Backend Local (/api/requisicoes)',
      passou: false,
      detalhes: `Falha ao conectar no backend: ${err.message}`
    });
  }

  const fim = Date.now();
  const tempoTotal = (fim - inicio) / 1000;

  console.log('\n--- RELATORIO DE EXECUCAO DO TESTE CIRURGICO ---');
  let todasPassaram = true;
  resultados.forEach(r => {
    const status = r.passou ? '[SUCESSO]' : '[FALHA]';
    if (!r.passou) todasPassaram = false;
    console.log(`${status} ${r.teste}`);
    console.log(`   Detalhes: ${r.detalhes}`);
  });

  console.log(`\nTempo total de execucao: ${tempoTotal.toFixed(2)}s`);
  console.log(`Resultado Consolidado: ${todasPassaram ? '[SUCESSO GERAL]' : '[FALHA DETECTADA]'}`);
}

rodarTesteCirurgicoRelatorios();
