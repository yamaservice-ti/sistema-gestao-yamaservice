import app from './src/app.js';
import getDb from './src/config/database.js';
import { iniciarJobs } from './src/jobs/index.js';

import { createServer } from 'http';
import { Server } from 'socket.io';

const PORT = process.env.PORT || 3000;

const server = createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH']
  }
});

app.set('io', io);

io.on('connection', (socket) => {
  console.log(`🔌 Novo cliente conectado: ${socket.id}`);
  socket.on('disconnect', () => {
    console.log(`🔌 Cliente desconectado: ${socket.id}`);
  });
});

server.listen(PORT, '0.0.0.0', async () => {
  console.log(`🚀 Servidor rodando na porta ${PORT}`);

  try {
    const db = await getDb();
    console.log(`💾 Banco de dados (${db.driver}) inicializado com sucesso.`);
  } catch (err) {
    console.error(`❌ Erro ao inicializar o banco de dados:`, err.message);
  }

  console.log(`📂 Arquitetura MVC/Modular aplicada com sucesso!`);
  console.log(`Rotas principais disponíveis:`);
  console.log(`- GET  http://localhost:${PORT}/api/produtos`);
  console.log(`- GET  http://localhost:${PORT}/api/fornecedores`);
  console.log(`- POST http://localhost:${PORT}/api/fornecedores/sincronizar`);
  console.log(`- GET  http://localhost:${PORT}/api/requisicoes`);
  console.log(`- GET  http://localhost:${PORT}/api/os`);
  console.log(`- GET  http://localhost:${PORT}/api/pedidos`);
  console.log(`- POST http://localhost:${PORT}/api/remessa/enviar`);

  // Iniciar agendadores em background (Omie e Fiscal SEFAZ/Omie)
  iniciarJobs({ io });
});
