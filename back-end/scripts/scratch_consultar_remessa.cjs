const fs = require('fs');

let envPath = fs.existsSync('.env') ? '.env' : 'back-end/.env';
let envStr = fs.readFileSync(envPath, 'utf8');
const env = {};
envStr.split('\n').forEach(line => {
  const parts = line.trim().split('=');
  const k = parts[0]?.trim();
  const v = parts.slice(1).join('=').trim();
  if (k && v) env[k] = v.replace(/^['"]|['"]$/g, '');
});

async function run() {
  const appKey = env.OMIE_APP_KEY;
  const appSecret = env.OMIE_APP_SECRET;
  const url = 'https://app.omie.com.br/api/v1/produtos/remessa/';

  console.log('Listando remessas...');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      call: 'ListarRemessas',
      app_key: appKey,
      app_secret: appSecret,
      param: [{
        nPagina: 1,
        nRegistrosPorPagina: 5
      }]
    })
  });
  const data = await res.json();
  console.log('Total paginas:', data.nTotalPaginas, 'Total regs:', data.nTotalRegistros);
  if (data.remessas) {
    for (const rem of data.remessas) {
      console.log('====================================');
      console.log('Numero:', rem.cabec?.cNumeroRemessa, 'nCodRem:', rem.cabec?.nCodRem, 'cCodIntRem:', rem.cabec?.cCodIntRem);
      console.log('cabec:', JSON.stringify(rem.cabec));
      console.log('infAdic:', JSON.stringify(rem.infAdic));
      console.log('obs:', JSON.stringify(rem.obs));
    }
  }
}
run();
