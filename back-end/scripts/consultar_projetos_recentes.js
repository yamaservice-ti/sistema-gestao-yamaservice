import 'dotenv/config';

const OMIE_APP_KEY = process.env.OMIE_APP_KEY?.trim();
const OMIE_APP_SECRET = process.env.OMIE_APP_SECRET?.trim();
const OMIE_API_URL = 'https://app.omie.com.br/api/v1/geral/projetos/';

async function consultar(codigo) {
  const resp = await fetch(OMIE_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      call: 'ConsultarProjeto',
      app_key: OMIE_APP_KEY,
      app_secret: OMIE_APP_SECRET,
      param: [{ codigo }]
    })
  });
  return await resp.json();
}

async function main() {
  console.log('12202208260:', await consultar(12202208260));
  console.log('12202207609:', await consultar(12202207609));
  process.exit(0);
}
main().catch(console.error);
