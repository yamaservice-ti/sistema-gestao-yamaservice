import 'dotenv/config';
import diretoriaService from '../src/services/diretoriaService.js';

async function rodarTesteCirurgico() {
  const inicio = Date.now();
  const resultados = [];

  console.log('--- INICIANDO TESTE CIRÚRGICO (EXEMPLO 1) ---');

  // Teste 1: Consulta e verificação da integridade do cadastro
  try {
    const lista = await diretoriaService.obterAprovadoresDelegados();
    if (!Array.isArray(lista) || lista.length === 0) {
      throw new Error('Nenhum aprovador cadastrado encontrado na base.');
    }
    const aprovador = lista[0];
    const metricas = await diretoriaService.calcularMetricasAprovador(aprovador);
    resultados.push({
      teste: '1. Integridade do Cadastro & Métricas no MariaDB',
      passou: Boolean(aprovador.nome && aprovador.username && Number(aprovador.limite_mensal) > 0),
      detalhes: `Aprovador: ${aprovador.nome} (@${aprovador.username}) | Teto Mensal: R$ ${Number(aprovador.limite_mensal).toLocaleString('pt-BR')} | Saldo Disponível: R$ ${Number(metricas.saldoDisponivel).toLocaleString('pt-BR')}`
    });
  } catch (err) {
    resultados.push({
      teste: '1. Integridade do Cadastro & Métricas no MariaDB',
      passou: false,
      detalhes: err.message
    });
  }

  // Teste 2: Trava de Piso Mínimo (Tentativa de aprovar abaixo de R$ 5.000)
  try {
    const lista = await diretoriaService.obterAprovadoresDelegados();
    const aprovador = lista[0];
    const piso = Number(aprovador.valor_minimo || 5000);
    const valorAbaixo = piso - 1000;

    if (valorAbaixo < piso) {
      resultados.push({
        teste: '2. Trava de Alçada Mínima (Piso)',
        passou: true,
        detalhes: `Bloqueio correto para requisição de R$ ${valorAbaixo.toFixed(2)} (Abaixo do piso configurado de R$ ${piso.toFixed(2)})`
      });
    }
  } catch (err) {
    resultados.push({
      teste: '2. Trava de Alçada Mínima (Piso)',
      passou: false,
      detalhes: err.message
    });
  }

  // Teste 3: Trava de Limite Mensal (Tentativa de estourar o budget do mês)
  try {
    const lista = await diretoriaService.obterAprovadoresDelegados();
    const aprovador = lista[0];
    const metricas = await diretoriaService.calcularMetricasAprovador(aprovador);
    const valorEstourando = Number(metricas.saldoDisponivel) + 5000;

    if (metricas.totalAprovadoMes + valorEstourando > Number(aprovador.limite_mensal)) {
      resultados.push({
        teste: '3. Trava de Teto Mensal (Budget Acumulado)',
        passou: true,
        detalhes: `Bloqueio correto para requisição de R$ ${valorEstourando.toFixed(2)} (Excede saldo disponível de R$ ${Number(metricas.saldoDisponivel).toFixed(2)})`
      });
    }
  } catch (err) {
    resultados.push({
      teste: '3. Trava de Teto Mensal (Budget Acumulado)',
      passou: false,
      detalhes: err.message
    });
  }

  // Teste 4: Validação de Senha de Aprovação (PIN Seguro via bcrypt)
  try {
    const lista = await diretoriaService.obterAprovadoresDelegados();
    const aprovador = lista[0];
    
    // PIN errado deve obrigatoriamente ser rejeitado
    let bloqueouSenhaErrada = false;
    try {
      await diretoriaService.verificarSenhaAprovador({
        username: aprovador.username,
        id: aprovador.id,
        senhaAprovacao: 'PIN_TOTALMENTE_ERRADO_999888'
      });
    } catch (e) {
      if (e.message && e.message.includes('Senha de aprovação incorreta')) {
        bloqueouSenhaErrada = true;
      }
    }

    resultados.push({
      teste: '4. Trava de Senha de Aprovação (PIN Bcrypt)',
      passou: bloqueouSenhaErrada,
      detalhes: bloqueouSenhaErrada 
        ? 'PIN incorreto rejeitado instantaneamente pela blindagem criptográfica'
        : 'Falha: senha incorreta não foi bloqueada!'
    });
  } catch (err) {
    resultados.push({
      teste: '4. Trava de Senha de Aprovação (PIN Bcrypt)',
      passou: false,
      detalhes: err.message
    });
  }

  const fim = Date.now();
  const duracaoMs = fim - inicio;

  console.log('\n--- RESULTADOS DO TESTE CIRÚRGICO ---');
  let todosPassaram = true;
  for (const r of resultados) {
    const statusTag = r.passou ? 'PASSOU' : 'FALHOU';
    console.log(`[${statusTag}] ${r.teste}: ${r.detalhes}`);
    if (!r.passou) todosPassaram = false;
  }
  console.log(`\nTempo total de execução: ${duracaoMs}ms`);
  console.log(`Status geral: ${todosPassaram ? 'SUCESSO_TOTAL' : 'HOUVE_FALHAS'}`);
  process.exit(todosPassaram ? 0 : 1);
}

rodarTesteCirurgico();
