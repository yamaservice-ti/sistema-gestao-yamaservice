import 'dotenv/config';
import getDb from '../src/config/database.js';

const OMIE_APP_KEY = process.env.OMIE_APP_KEY?.trim();
const OMIE_APP_SECRET = process.env.OMIE_APP_SECRET?.trim();
const OMIE_API_URL = 'https://app.omie.com.br/api/v1/produtos/remessa/';

async function main() {
  const db = await getDb();
  
  // Pega requisições que têm número de remessa ou foram concluídas
  const rows = await db.all(`
    SELECT id, dados_json, atualizado_em 
    FROM requisicoes 
    WHERE dados_json LIKE '%nCodRem%' OR dados_json LIKE '%numeroRemessa%' OR dados_json LIKE '%cNumeroRemessa%'
    ORDER BY id DESC LIMIT 5
  `);

  console.log(`Encontradas ${rows.length} requisições com remessa.`);

  for (const r of rows) {
    const d = JSON.parse(r.dados_json || '{}');
    const nCodRem = d.nCodRem || d.remessaOmie?.nCodRem;
    const cCodIntRem = d.cCodIntRem || `REQ-${r.id}`;
    console.log(`\n--- Req #${r.id} | OS: "${d.numeroOS}" | nCodRem: ${nCodRem} | cCodIntRem: ${cCodIntRem} ---`);

    if (nCodRem || cCodIntRem) {
      try {
        const resp = await fetch(OMIE_API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            call: 'ConsultarRemessa',
            app_key: OMIE_APP_KEY,
            app_secret: OMIE_APP_SECRET,
            param: [{
              nCodRem: nCodRem || undefined,
              cCodIntRem: cCodIntRem
            }]
          })
        });
        const omieData = await resp.json();
        if (omieData.faultstring) {
          console.log('Erro Omie:', omieData.faultstring);
        } else {
          console.log('CABEC:', omieData.cabec);
          console.log('INFADIC.nCodProj:', omieData.infAdic?.nCodProj);
          console.log('INFADIC.cDadosAdic:', omieData.infAdic?.cDadosAdic);
          console.log('OBS:', omieData.obs?.cObs);
          
          if (omieData.infAdic?.nCodProj) {
            const rowProj = await db.get('SELECT codigo, nome FROM projetos_omie WHERE codigo = ?', [String(omieData.infAdic.nCodProj)]);
            console.log('NOME DO PROJETO VINCULADO NO OMIE:', rowProj);
          }
        }
      } catch (err) {
        console.error('Erro ao consultar Omie:', err.message);
      }
    }
  }

  process.exit(0);
}

main().catch(console.error);
