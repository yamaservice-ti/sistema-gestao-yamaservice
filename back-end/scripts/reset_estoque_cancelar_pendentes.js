import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const dbHost = process.env.DB_HOST || '127.0.0.1';
const dbPort = Number(process.env.DB_PORT || 3307);
const dbUser = process.env.DB_USER || 'almox_user';
const dbPassword = process.env.DB_PASSWORD || 'almox_password_123';
const dbName = process.env.DB_NAME || 'almoxarifado_db';

console.log(`Conectando em ${dbUser}@${dbHost}:${dbPort}/${dbName}...`);

async function resetEstoqueECancelarPendentes() {
  const conn = await mysql.createConnection({
    host: dbHost,
    port: dbPort,
    user: dbUser,
    password: dbPassword,
    database: dbName
  });

  console.log('Conexao estabelecida com sucesso.');

  // 1. Cancelar requisições pendentes em saidas_combustivel
  const [saidas] = await conn.query('SELECT id, placa, dados_json FROM saidas_combustivel');
  let canceladasCount = 0;

  for (const s of saidas) {
    let dados = {};
    try { dados = JSON.parse(s.dados_json || '{}'); } catch(e) {}
    const st = (dados.status || '').toUpperCase().trim();

    if (st === 'EM ANDAMENTO' || st === 'AGUARDANDO ABASTECIMENTO' || st === 'AGUARDANDO_ABASTECIMENTO' || st === 'ABERTA' || st === '') {
      dados.status = 'CANCELADA';
      dados.motivoCancelamento = 'Cancelamento operacional para implantacao em tempo real';
      dados.dataCancelamento = new Date().toISOString();
      dados.canceladoPor = 'Implantacao Sistema';

      await conn.query('UPDATE saidas_combustivel SET dados_json = ? WHERE id = ?', [JSON.stringify(dados), s.id]);
      canceladasCount++;
      console.log(`Req #${dados.numeroRequisicao || s.id} (${dados.veiculo || s.placa || '-'}) cancelada com sucesso.`);
    }
  }

  console.log(`Total de requisicoes pendentes canceladas: ${canceladasCount}`);

  // 2. Limpar entradas de estoque antigas para deixar estoque zerado
  const [resEntradas] = await conn.query('SELECT COUNT(*) as total FROM entradas_combustivel');
  const totalEntradasAntes = resEntradas[0].total;

  await conn.query('DELETE FROM entradas_combustivel');
  console.log(`Entradas de estoque antigas removidas: ${totalEntradasAntes}. Saldo de estoque agora esta em 0 L.`);

  // 3. Limpar vinculos de lotes nas saidas (para nao apontar para lotes que nao existem mais)
  await conn.query('UPDATE saidas_combustivel SET lote_origem_id = NULL');

  console.log('Procedimento concluido com exito.');
  await conn.end();
}

resetEstoqueECancelarPendentes().catch(err => {
  console.error('Erro ao executar reset operacional:', err);
  process.exit(1);
});
