import 'dotenv/config';

const OMIE_APP_KEY = process.env.OMIE_APP_KEY?.trim();
const OMIE_APP_SECRET = process.env.OMIE_APP_SECRET?.trim();
const OMIE_API_URL = 'https://app.omie.com.br/api/v1/produtos/remessa/';

async function listar() {
  const resp = await fetch(OMIE_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      call: 'ListarRemessas',
      app_key: OMIE_APP_KEY,
      app_secret: OMIE_APP_SECRET,
      param: [{
        nPagina: 14252,
        nRegistrosPorPagina: 3
      }]
    })
  });
  const data = await resp.json();
  if (data.remessas) {
    for (const rem of data.remessas) {
      console.log('--- REMESSA:', rem.cabec?.cNumeroRemessa, '---');
      console.log('cabec:', rem.cabec);
      console.log('infAdic:', rem.infAdic);
      console.log('obs:', rem.obs);
    }
  }
  process.exit(0);
}

listar().catch(console.error);
