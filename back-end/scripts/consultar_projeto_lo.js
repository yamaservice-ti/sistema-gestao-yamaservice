import 'dotenv/config';

const OMIE_APP_KEY = process.env.OMIE_APP_KEY?.trim();
const OMIE_APP_SECRET = process.env.OMIE_APP_SECRET?.trim();
const OMIE_API_URL = 'https://app.omie.com.br/api/v1/geral/projetos/';

async function consultar() {
  const resp = await fetch(OMIE_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      call: 'ConsultarProjeto',
      app_key: OMIE_APP_KEY,
      app_secret: OMIE_APP_SECRET,
      param: [{
        codigo: 11887428934
      }]
    })
  });
  const data = await resp.json();
  console.log('CONSULTA PROJETO 11887428934 NA OMIE:', data);
  process.exit(0);
}

consultar().catch(console.error);
