import https from 'https';
import getDb from '../config/database.js';

const OMIE_CLIENTES_URL = 'https://app.omie.com.br/api/v1/geral/clientes/';
const RATE_LIMIT_MS = 450;
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

let sincronizacaoEmAndamento = false;

async function chamarOmieClientes(method, params) {
  const appKey = process.env.OMIE_APP_KEY?.trim();
  const appSecret = process.env.OMIE_APP_SECRET?.trim();

  if (!appKey || !appSecret) {
    console.error(`[OMIE CLIENTES] ❌ OMIE_APP_KEY ou OMIE_APP_SECRET não configurados no .env`);
    return { erro: true, mensagem: 'Credenciais da Omie não configuradas no backend' };
  }

  const payload = {
    call: method,
    app_key: appKey,
    app_secret: appSecret,
    param: [params]
  };

  try {
    await sleep(RATE_LIMIT_MS);
    const response = await fetch(OMIE_CLIENTES_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await response.json();

    if (data.faultstring) {
      console.warn(`[OMIE CLIENTES] ⚠️ Retorno da Omie em ${method}: ${data.faultstring} (${data.faultcode || ''})`);
      return { erro: true, faultcode: data.faultcode, mensagem: data.faultstring };
    }

    return { erro: false, dados: data };
  } catch (err) {
    console.error(`[OMIE CLIENTES] ❌ Erro de conexão em ${method}: ${err.message}`);
    return { erro: true, mensagem: err.message };
  }
}

/**
 * Cadastra ou atualiza um fornecedor (Cliente/Fornecedor) na Omie usando CNPJ/CPF como chave
 */
export async function upsertFornecedorOmie(dados) {
  const params = {
    cnpj_cpf: dados.cnpj_cpf,
    razao_social: dados.razao_social,
    nome_fantasia: dados.nome_fantasia || dados.razao_social
  };

  if (dados.email) params.email = dados.email;
  if (dados.cep) params.cep = dados.cep;
  if (dados.endereco) params.endereco = dados.endereco;
  if (dados.bairro) params.bairro = dados.bairro;
  if (dados.cidade) params.cidade = dados.cidade;
  if (dados.estado) params.estado = dados.estado;

  return chamarOmieClientes('UpsertClienteCpfCnpj', params);
}

/**
 * Sincroniza todos os Fornecedores e Clientes (que são os funcionários) da Omie para o MariaDB
 * Varre as páginas de ListarClientesResumido / ListarClientes e salva na tabela fornecedores_omie
 */
export async function sincronizarClientesEFornecedoresOmie(dbInstance = null, forcar = false) {
  if (sincronizacaoEmAndamento) {
    console.log(`[OMIE CLIENTES/FORNECEDORES] Sincronizacao ja em andamento. Aguarde termino...`);
    return { sucesso: true, emAndamento: true, mensagem: 'Sincronização já em andamento no servidor' };
  }

  try {
    const dbCheck = dbInstance || await getDb();
    if (!forcar) {
      const countRow = await dbCheck.get(`SELECT COUNT(*) as total FROM fornecedores_omie`);
      if (countRow && countRow.total > 500) {
        console.log(`[OMIE CLIENTES/FORNECEDORES] Base de parceiros ja populada com ${countRow.total} registros. Pulando varredura completa de 49 paginas no boot.`);
        return { sucesso: true, total: countRow.total, cache: true };
      }
    }
  } catch (_) {}

  sincronizacaoEmAndamento = true;
  console.log(`[OMIE CLIENTES/FORNECEDORES] Iniciando sincronizacao geral de clientes (funcionarios) e fornecedores...`);

  let totalSincronizados = 0;
  let pagina = 1;
  const registrosPorPagina = 500;
  let totalDePaginas = 1;

  try {
    const db = dbInstance || await getDb();
    const isMysql = db.driver === 'mysql';

    do {
      console.log(`[OMIE CLIENTES/FORNECEDORES] 📄 Buscando página ${pagina} de ${totalDePaginas}...`);

      // 1. Prioriza ListarClientes para trazer endereço completo (cidade, estado, bairro, endereço)
      let res = await chamarOmieClientes('ListarClientes', {
        pagina,
        registros_por_pagina: registrosPorPagina,
        apenas_importado_api: 'N'
      });

      // Fallback para ListarClientesResumido se necessário
      if (res.erro && res.faultcode?.includes('SOAP-ENV:Client')) {
        res = await chamarOmieClientes('ListarClientesResumido', {
          pagina,
          registros_por_pagina: registrosPorPagina,
          apenas_importado_api: 'N'
        });
      }

      if (res.erro || !res.dados) {
        console.warn(`[OMIE CLIENTES/FORNECEDORES] ⚠️ Falha na página ${pagina}:`, res.mensagem || 'Sem dados');
        break;
      }

      const lista = res.dados.clientes_cadastro_resumido || res.dados.clientes_cadastro || [];
      totalDePaginas = res.dados.total_de_paginas || totalDePaginas;

      if (!Array.isArray(lista) || lista.length === 0) {
        break;
      }

      for (const item of lista) {
        const codigo = (item.codigo_cliente_omie || item.codigo_cliente || item.codigo || '').toString();
        if (!codigo) continue;

        const razaoSocial = (item.razao_social || item.nome_fantasia || '').trim();
        const nomeFantasia = (item.nome_fantasia || item.razao_social || '').trim();
        const cnpjCpf = (item.cnpj_cpf || '').trim();
        const inativo = item.inativo === 'S' ? 'S' : 'N';

        // Identifica se é pessoa física (ex: funcionário registrado com CPF de 11 dígitos)
        const cpfDigitos = cnpjCpf.replace(/\D/g, '');
        const isPessoaFisica = item.pessoa_fisica === 'S' || cpfDigitos.length === 11;

        const dadosCompletos = {
          ...item,
          codigo_cliente_omie: Number(codigo) || codigo,
          codigo: codigo,
          razao_social: razaoSocial,
          nome_fantasia: nomeFantasia,
          cnpj_cpf: cnpjCpf,
          inativo: inativo,
          pessoa_fisica: isPessoaFisica ? 'S' : 'N'
        };

        const jsonStr = JSON.stringify(dadosCompletos);

        const sql = isMysql
          ? `INSERT INTO fornecedores_omie (codigo, razao_social, cnpj_cpf, dados_json) 
             VALUES (?, ?, ?, ?) 
             ON DUPLICATE KEY UPDATE 
               razao_social = VALUES(razao_social), 
               cnpj_cpf = VALUES(cnpj_cpf), 
               dados_json = VALUES(dados_json), 
               atualizado_em = NOW()`
          : `INSERT INTO fornecedores_omie (codigo, razao_social, cnpj_cpf, dados_json) 
             VALUES (?, ?, ?, ?) 
             ON CONFLICT(codigo) DO UPDATE SET 
               razao_social = excluded.razao_social, 
               cnpj_cpf = excluded.cnpj_cpf, 
               dados_json = excluded.dados_json, 
               atualizado_em = CURRENT_TIMESTAMP`;

        await db.run(sql, [codigo, razaoSocial, cnpjCpf, jsonStr]);
        totalSincronizados++;
      }

      pagina++;
    } while (pagina <= totalDePaginas);

    console.log(`[OMIE CLIENTES/FORNECEDORES] ✅ Sucesso! Total de ${totalSincronizados} parceiros (fornecedores e funcionários) sincronizados no banco.`);

    return {
      sucesso: true,
      total: totalSincronizados,
      paginas: totalDePaginas,
      mensagem: `${totalSincronizados} parceiros e colaboradores da Omie sincronizados com sucesso!`
    };

  } catch (err) {
    console.error(`[OMIE CLIENTES/FORNECEDORES] ❌ Erro inesperado na sincronização:`, err.message);
    return { sucesso: false, erro: true, mensagem: err.message };
  } finally {
    sincronizacaoEmAndamento = false;
  }
}

export default {
  chamarOmieClientes,
  upsertFornecedorOmie,
  sincronizarClientesEFornecedoresOmie
};

