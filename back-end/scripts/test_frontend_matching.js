import 'dotenv/config';
import getDb from '../src/config/database.js';

async function testFrontendMatching() {
  const db = await getDb();
  const rows = await db.all(`SELECT * FROM projetos_omie ORDER BY nome ASC`);
  const projetos = rows.map(r => ({ codigo: r.codigo, nome: r.nome, codigoOmie: r.codigo }));

  const inputs = ['l', 'lo', 'lot', 'lote', 'lote-', 'lote-01'];

  for (const text of inputs) {
    const valUpper = text.toUpperCase().trim();
    const valLimpo = valUpper.replace(/\D/g, '');

    // 1. Tenta Match Exato primeiro
    let match = projetos.find(p => {
      const pNomeUpper = (p.nome || '').toUpperCase().trim();
      const pCodStr = String(p.codigo || '').trim();
      return (
        pNomeUpper === valUpper ||
        pCodStr === valUpper ||
        (valLimpo && valLimpo.length >= 3 && pNomeUpper.replace(/\D/g, '') === valLimpo)
      );
    });

    // 2. Se não achou exato e tem pelo menos 4 caracteres, tenta prefixo
    if (!match && valUpper.length >= 4) {
      match = projetos.find(p => {
        const pNomeUpper = (p.nome || '').toUpperCase().trim();
        return pNomeUpper.startsWith(valUpper);
      });
    }

    const codResult = match?.codigoOmie || (match && typeof match.codigo === 'number' ? match.codigo : null) || null;
    console.log(`Digitado: "${text}" -> Match: ${match ? `"${match.nome}" (#${match.codigo})` : 'NENHUM'} | codigoOmie: ${codResult}`);
  }

  process.exit(0);
}

testFrontendMatching().catch(console.error);
