import {
  sincronizarNotasSefaz,
  sincronizarNotasOmie
} from '../modules/recebimento-fiscal/recebimentoFiscalSyncService.js';

let agendadorFiscalIniciado = false;
const INTERVALO_FISCAL_MS = 40 * 60 * 1000; // 40 minutos

export async function executarCicloFiscal({ io = null } = {}) {
  console.log('[AGENDADOR FISCAL] Disparando busca automatica de NF-e na SEFAZ e Omie...');

  try {
    const resSefaz = await sincronizarNotasSefaz({ io, origem: 'agendador_fiscal' });
    console.log('[AGENDADOR FISCAL] SEFAZ:', resSefaz?.payload?.mensagem || 'Concluido');
  } catch (errSefaz) {
    console.error('[AGENDADOR FISCAL] Erro na execucao automatica SEFAZ:', errSefaz.message);
  }

  try {
    const resOmie = await sincronizarNotasOmie({ io, origem: 'agendador_fiscal' });
    console.log('[AGENDADOR FISCAL] OMIE:', resOmie?.payload?.mensagem || 'Concluido');
  } catch (errOmie) {
    console.error('[AGENDADOR FISCAL] Erro na execucao automatica OMIE:', errOmie.message);
  }
}

export function iniciarAgendadorFiscal({ io = null } = {}) {
  if (agendadorFiscalIniciado) return;
  agendadorFiscalIniciado = true;

  // Inicia o loop de 40 minutos após os primeiros 5s de boot (mantendo o comportamento original)
  setTimeout(() => {
    setInterval(() => {
      executarCicloFiscal({ io }).catch((err) => {
        console.error('[AGENDADOR FISCAL] Erro inesperado no ciclo fiscal:', err.message);
      });
    }, INTERVALO_FISCAL_MS);
  }, 5000);
}

export default { iniciarAgendadorFiscal, executarCicloFiscal };
