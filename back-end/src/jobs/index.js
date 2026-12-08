import { iniciarAgendadorOmie } from './omieSyncJob.js';
import { iniciarAgendadorFiscal } from './sefazFiscalJob.js';

let jobsIniciados = false;

export function iniciarJobs({ io = null } = {}) {
  if (jobsIniciados) return;
  jobsIniciados = true;

  iniciarAgendadorOmie();
  iniciarAgendadorFiscal({ io });
}

export default { iniciarJobs };
