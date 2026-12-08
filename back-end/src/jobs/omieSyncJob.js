import omieProdutosService from '../services/omieProdutosService.js';
import omieEstoqueService from '../services/omieEstoqueService.js';
import { sincronizarVendedoresParaBanco } from '../services/omieVendedoresService.js';
import omieFornecedoresService from '../services/omieFornecedoresService.js';
import { sincronizarHistoricoComprasOmie } from '../services/omieComprasService.js';

let agendadorOmieIniciado = false;

// Helper para obter data/hora garantida no Fuso do Brasil (UTC-3), mesmo em VPS Docker em UTC
function getAgoraBrasil() {
  try {
    const dataString = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' });
    return new Date(dataString);
  } catch {
    return new Date();
  }
}

export function iniciarAgendadorOmie() {
  if (agendadorOmieIniciado) return;
  agendadorOmieIniciado = true;

  // Iniciar sincronização em background da Omie após 5 segundos
  setTimeout(async () => {
    try {
      const resRecentes = await omieProdutosService.sincronizarUltimosProdutosOmieRapido(null, true);
      const codigosParaSaldo = new Set([...(resRecentes?.novosCodigos || []), 'PRD11578', 'PRD11579']);
      for (const cod of codigosParaSaldo) {
        try {
          await omieEstoqueService.consultarSaldoIndividual(cod, 'Sync Startup Automatico');
        } catch (_) { /* erro isolado por produto */ }
      }
    } catch (errRecentes) {
      console.warn('[OMIE STARTUP] Aviso ao sincronizar produtos recentes:', errRecentes.message);
    }

    try {
      Promise.resolve(omieProdutosService.sincronizarProdutosPrd()).catch((err) => {
        console.warn('[OMIE STARTUP] Aviso em sincronizarProdutosPrd:', err.message);
      });
    } catch (err) {
      console.warn('[OMIE STARTUP] Aviso ao disparar sincronizarProdutosPrd:', err.message);
    }

    try {
      Promise.resolve(sincronizarVendedoresParaBanco()).catch((err) => {
        console.warn('[OMIE STARTUP] Aviso em sincronizarVendedoresParaBanco:', err.message);
      });
    } catch (err) {
      console.warn('[OMIE STARTUP] Aviso ao disparar sincronizarVendedoresParaBanco:', err.message);
    }

    // Sincroniza fornecedores e colaboradores apenas se a base estiver vazia
    setTimeout(() => {
      Promise.resolve(omieFornecedoresService.sincronizarClientesEFornecedoresOmie(null, false)).catch((err) => {
        console.warn('[OMIE STARTUP] Aviso em sincronizarClientesEFornecedoresOmie:', err.message);
      });
    }, 15000);

    // Sincroniza apenas as 2 páginas mais recentes de compras na subida (evita flood e bloqueio MISUSE_API_PROCESS na Omie)
    setTimeout(() => {
      Promise.resolve(sincronizarHistoricoComprasOmie(2)).catch((err) => {
        console.warn('[OMIE STARTUP] Aviso em sincronizarHistoricoComprasOmie:', err.message);
      });
    }, 45000);

    // Agendador Inteligente com Fuso de Brasília (Blindado contra atrasos de timer)
    setInterval(() => {
      const brasil = getAgoraBrasil();
      const hours = brasil.getHours();
      const dataChaveHoje = `${brasil.getFullYear()}-${String(brasil.getMonth() + 1).padStart(2, '0')}-${String(brasil.getDate()).padStart(2, '0')}`;
      const horaChave = `${dataChaveHoje}_H${hours}`;

      // 1. Sincronização de Cadastros PRD (07:00, 12:00, 17:00, 00:00 no Brasil)
      if (hours === 7 || hours === 12 || hours === 17 || hours === 0) {
        if (global.lastSyncPrdHour !== horaChave) {
          global.lastSyncPrdHour = horaChave;
          console.log(`[AGENDADOR CADASTROS ${String(hours).padStart(2, '0')}:00 BRT] Sincronizando produtos PRD da Omie...`);
          Promise.resolve(omieProdutosService.sincronizarUltimosProdutosOmieRapido(null, true)).catch((err) => {
            console.error('[AGENDADOR CADASTROS] Erro em sincronizarUltimosProdutosOmieRapido:', err.message);
          });
          Promise.resolve(omieProdutosService.sincronizarProdutosPrd()).catch((err) => {
            console.error('[AGENDADOR CADASTROS] Erro em sincronizarProdutosPrd:', err.message);
          });
          Promise.resolve(sincronizarHistoricoComprasOmie(5)).catch((err) => {
            console.error('[AGENDADOR CADASTROS] Erro em sincronizarHistoricoComprasOmie:', err.message);
          });
        }
      }

      // 2. Sincronização Noturna de Estoque Omie (das 19:00 às 06:00 BRT, a cada 1 hora)
      const isPeriodoNoturno = (hours >= 19 || hours <= 6);
      if (isPeriodoNoturno) {
        if (global.lastSyncEstoqueHour !== horaChave) {
          global.lastSyncEstoqueHour = horaChave;
          console.log(`[AGENDADOR NOTURNO ${String(hours).padStart(2, '0')}:00 BRT] Disparando varredura geral de estoque com a Omie...`);
          Promise.resolve(
            omieEstoqueService.sincronizarPosicaoEstoqueGeral('AUTOMATICO_NOTURNO', `Agendador Noturno (${String(hours).padStart(2, '0')}:00)`)
          ).catch((err) => {
            console.error('[AGENDADOR NOTURNO] Erro na varredura geral de estoque:', err.message);
          });
        }
      }
    }, 30000); // Checa a cada 30 segundos
  }, 5000);
}

export default { iniciarAgendadorOmie };
