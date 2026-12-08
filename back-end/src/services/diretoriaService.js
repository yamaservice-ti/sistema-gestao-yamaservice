import getDb from '../config/database.js';
import notificationService from './notificationService.js';
import pushDiretoriaService from './pushDiretoriaService.js';
import { getJsonData, saveJsonData } from './jsonDbService.js';
import { prepararDesmembramentoRequisicao } from '../utils/cotacaoPortalHelper.js';
import bcrypt from 'bcryptjs';

/**
 * Serviço Especialista de Governança e Deliberação da Diretoria Executiva
 * Isola toda a lógica de alçada e aprovação de cotações, blindando requisicoesRoutes.js.
 */
let _assinaturaEmMemoria = null;

class DiretoriaService {
  /**
   * Notifica Diretoria/Compras em tempo real (Socket.io) e, opcionalmente, via Web Push no celular.
   * Nunca lança erro: falha de notificação não pode interromper o fluxo de negócio.
   */
  async notificarDiretoria(io, { tipo, titulo, mensagem, referenciaId, novoStatus = 'aguardando_diretoria', push = true } = {}) {
    try {
      if (io) {
        io.emit('diretoria_atualizada', {
          tipo,
          referenciaId,
          titulo,
          mensagem,
          timestamp: new Date().toISOString()
        });
        io.emit('requisicoes_atualizadas');
        notificationService.notificarMudancaStatus(io, {
          tipo: 'autorizacao',
          id: referenciaId,
          novoStatus,
          mensagem: mensagem || titulo
        });
      }
      if (push) {
        pushDiretoriaService
          .enviarParaTodos({ title: titulo, body: mensagem, tag: `diretoria-${tipo}-${referenciaId}`, url: '/' })
          .catch((e) => console.warn('[DIRETORIA] Aviso no Web Push:', e.message));
      }
    } catch (e) {
      console.warn('[DIRETORIA] Aviso ao notificar:', e.message);
    }
  }

  /**
   * Etapa 2 do fluxo de alteração: a Diretoria autoriza ou nega o destravamento solicitado pelo Compras.
   */
  async deliberarDestravamento(id, { decisao, diretor, observacao, usuarioLogado } = {}, io = null) {
    const dec = String(decisao || '').toUpperCase();
    if (!['AUTORIZAR', 'NEGAR'].includes(dec)) {
      throw new Error("Decisão inválida. Use 'AUTORIZAR' ou 'NEGAR'.");
    }

    const identificador = usuarioLogado?.username || usuarioLogado?.nome || diretor;
    const isMaster = await this.isMasterDiretoria(usuarioLogado?.username || identificador, usuarioLogado?.role);
    if (!isMaster) {
      const delegado = await this.buscarAprovadorPorIdentificador(identificador);
      if (!delegado || delegado.ativo === false) {
        throw new Error('Você não possui alçada ativa para deliberar esta solicitação.');
      }
    }

    const db = await getDb();
    const row = await db.get('SELECT * FROM requisicoes WHERE id = ?', [id]);
    if (!row) throw new Error(`Requisição #${id} não encontrada.`);

    let dados = {};
    try { dados = JSON.parse(row.dados_json || '{}'); } catch (_) { dados = {}; }

    if (dados.status_aprovacao_diretoria !== 'AGUARDANDO_DESTRAVAMENTO') {
      throw new Error('Esta requisição não possui solicitação de alteração pendente.');
    }

    const agora = new Date().toISOString();
    const nomeDiretor = diretor || usuarioLogado?.nome || 'Diretoria Executiva';
    const obs = String(observacao || '').trim();

    let delibOriginal = null;
    if (Array.isArray(dados.historico_deliberacoes)) {
      for (let i = dados.historico_deliberacoes.length - 1; i >= 0; i--) {
        if (dados.historico_deliberacoes[i]?.oculta_por_destravamento === true) {
          delibOriginal = dados.historico_deliberacoes[i];
          break;
        }
      }
    }

    if (!Array.isArray(dados.historico_aprovacoes)) dados.historico_aprovacoes = [];

    if (dec === 'AUTORIZAR') {
      dados.status_aprovacao_diretoria = null;
      dados.assinatura_diretoria = null;
      dados.diretor_aprovador = null;
      dados.data_aprovacao_diretoria = null;
      dados.solicitacao_destravamento = {
        ...(dados.solicitacao_destravamento || {}),
        status: 'AUTORIZADO',
        decididoPor: nomeDiretor,
        dataDecisao: agora,
        observacaoDecisao: obs
      };
      if (delibOriginal) {
        delibOriginal.substituida_por_reabertura = true;
        delibOriginal.oculta_por_destravamento = true;
      }
      dados.historico_aprovacoes.push({
        etapa: 'DESTRAVAMENTO_AUTORIZADO',
        data: agora,
        diretor: nomeDiretor,
        observacao: obs
      });
    } else {
      dados.status_aprovacao_diretoria = 'AUTORIZADO';
      dados.solicitacao_destravamento = {
        ...(dados.solicitacao_destravamento || {}),
        status: 'NEGADO',
        motivoNegacao: obs,
        decididoPor: nomeDiretor,
        dataDecisao: agora
      };
      if (delibOriginal) {
        delete delibOriginal.oculta_por_destravamento;
      }
      dados.historico_aprovacoes.push({
        etapa: 'DESTRAVAMENTO_NEGADO',
        data: agora,
        diretor: nomeDiretor,
        observacao: obs
      });
    }

    await db.run(
      'UPDATE requisicoes SET dados_json = ?, atualizado_em = NOW() WHERE id = ?',
      [JSON.stringify(dados), id]
    );

    await this.notificarDiretoria(io, {
      tipo: dec === 'AUTORIZAR' ? 'DESTRAVAMENTO_AUTORIZADO' : 'DESTRAVAMENTO_NEGADO',
      titulo: `Alteração ${dec === 'AUTORIZAR' ? 'autorizada' : 'negada'} pela Diretoria: Req. #${String(id).split('-')[0]}`,
      mensagem: dec === 'AUTORIZAR'
        ? 'A cotação foi liberada para ajustes no setor de Compras.'
        : `A Diretoria negou a alteração.${obs ? ` Motivo: ${obs}` : ''}`,
      referenciaId: id,
      novoStatus: dec === 'AUTORIZAR' ? 'cotacao_destravada' : 'cotacao_destravamento_negado',
      push: false
    });

    return {
      sucesso: true,
      decisao: dec,
      mensagem: dec === 'AUTORIZAR'
        ? 'Alteração autorizada. A cotação voltou ao setor de Compras para ajustes.'
        : 'Alteração negada. A cotação permanece autorizada.',
      requisicao: { id: row.id, ...dados }
    };
  }

  /**
   * Retorna a assinatura oficial em memória de forma síncrona
   */
  obterAssinaturaEmMemoria() {
    return _assinaturaEmMemoria;
  }

  /**
   * Obtém a lista de aprovadores delegados cadastrados em json_collections
   */
  async obterAprovadoresDelegados() {
    const db = await getDb();
    try {
      const row = await db.get("SELECT dados FROM json_collections WHERE colecao = 'aprovadores_diretoria'");
      if (row && row.dados) {
        const lista = JSON.parse(row.dados);
        if (Array.isArray(lista)) return lista;
      }
    } catch (e) {
      console.warn('[DIRETORIA] Aviso ao obter aprovadores_diretoria:', e.message);
    }
    return [];
  }

  /**
   * Salva a lista de aprovadores delegados em json_collections
   */
  async salvarAprovadoresDelegados(lista) {
    const db = await getDb();
    await db.run(
      `INSERT INTO json_collections (colecao, dados, atualizado_em)
       VALUES ('aprovadores_diretoria', ?, NOW())
       ON DUPLICATE KEY UPDATE dados = VALUES(dados), atualizado_em = NOW()`,
      [JSON.stringify(lista)]
    );
  }

  /**
   * Lista os contatos de WhatsApp da Diretoria/Aprovadores cadastrados para notificação de cotações
   */
  async listarContatosWhatsapp() {
    const db = await getDb();
    try {
      const row = await db.get("SELECT dados FROM json_collections WHERE colecao = 'contatos_whatsapp_diretoria'");
      if (row && row.dados) {
        const lista = JSON.parse(row.dados);
        if (Array.isArray(lista)) return lista;
      }
    } catch (e) {
      console.warn('[DIRETORIA] Aviso ao obter contatos_whatsapp_diretoria:', e.message);
    }
    return [];
  }

  /**
   * Cadastra ou atualiza um contato de WhatsApp da Diretoria/Aprovador
   */
  async salvarContatoWhatsapp(dados = {}) {
    const nome = String(dados.nome || '').trim();
    const cargo = String(dados.cargo || 'Diretoria Executiva').trim();
    const whatsappLimpo = String(dados.whatsapp || '').replace(/\D/g, '');

    if (!nome) {
      throw new Error('Informe o nome do Diretor ou Aprovador.');
    }
    if (whatsappLimpo.length < 10 || whatsappLimpo.length > 13) {
      throw new Error('Informe um número de WhatsApp válido com DDD (ex: 91999999999).');
    }

    const lista = await this.listarContatosWhatsapp();
    const id = dados.id ? String(dados.id) : `wpp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const padrao = Boolean(dados.padrao) || lista.length === 0;

    if (padrao) {
      lista.forEach(c => { c.padrao = false; });
    }

    const idx = lista.findIndex(c => String(c.id) === id);
    const registro = {
      id,
      nome,
      cargo,
      whatsapp: whatsappLimpo,
      padrao,
      ativo: dados.ativo !== false,
      atualizado_em: new Date().toISOString()
    };

    if (idx >= 0) {
      lista[idx] = { ...lista[idx], ...registro };
    } else {
      lista.push(registro);
    }

    // Garante que ao menos um contato ativo seja padrão
    if (!lista.some(c => c.padrao && c.ativo !== false) && lista.length > 0) {
      const primeiroAtivo = lista.find(c => c.ativo !== false) || lista[0];
      primeiroAtivo.padrao = true;
    }

    const db = await getDb();
    await db.run(
      `INSERT INTO json_collections (colecao, dados, atualizado_em)
       VALUES ('contatos_whatsapp_diretoria', ?, NOW())
       ON DUPLICATE KEY UPDATE dados = VALUES(dados), atualizado_em = NOW()`,
      [JSON.stringify(lista)]
    );

    return { sucesso: true, contato: registro, contatos: lista };
  }

  /**
   * Remove um contato de WhatsApp da Diretoria
   */
  async excluirContatoWhatsapp(id) {
    const lista = await this.listarContatosWhatsapp();
    const novaLista = lista.filter(c => String(c.id) !== String(id));

    if (!novaLista.some(c => c.padrao && c.ativo !== false) && novaLista.length > 0) {
      const primeiroAtivo = novaLista.find(c => c.ativo !== false) || novaLista[0];
      primeiroAtivo.padrao = true;
    }

    const db = await getDb();
    await db.run(
      `INSERT INTO json_collections (colecao, dados, atualizado_em)
       VALUES ('contatos_whatsapp_diretoria', ?, NOW())
       ON DUPLICATE KEY UPDATE dados = VALUES(dados), atualizado_em = NOW()`,
      [JSON.stringify(novaLista)]
    );

    return { sucesso: true, contatos: novaLista };
  }

  /**
   * Verifica se o usuário é Administrador Master da Diretoria
   */
  async isMasterDiretoria(username, role) {
    const u = String(username || '').toLowerCase().trim();
    const r = String(role || '').toLowerCase().trim();

    // 1. Administrador Geral é sempre Master
    if (u === 'admin' || r === 'admin') {
      return true;
    }

    // 2. Diretores Executivos Titulares oficiais (Kazunori, Erika) são sempre Master
    if (u.includes('kazunori') || u.includes('erika') || u.includes('yamaguchi')) {
      return true;
    }

    // 3. Se o papel explícito no sistema for 'aprovador', é Delegado (não master)
    if (r === 'aprovador') {
      return false;
    }

    // 4. Verifica se o usuário está cadastrado na coleção de aprovadores delegados com limites
    const aprovadores = await this.obterAprovadoresDelegados();
    const delegado = aprovadores.find(a => 
      (u && String(a.username || '').toLowerCase().trim() === u) ||
      (u && String(a.nome || '').toLowerCase().trim() === u)
    );
    if (delegado) {
      // Se está cadastrado como Aprovador Delegado, só é master se tiver flag is_master: true
      return Boolean(delegado.is_master);
    }

    // 5. Se o cargo for 'diretor' ou 'diretoria', é Diretor Executivo Master
    if (r === 'diretor' || r === 'diretoria' || u === 'diretor') {
      return true;
    }

    // Fallback caso não haja credencial (chamadas locais/serviços internos)
    if (!u && !r) {
      return true;
    }

    return false;
  }

  /**
   * Encontra a configuração do aprovador delegado pelo username ou nome
   */
  async buscarAprovadorPorIdentificador(identificador) {
    if (!identificador) return null;
    const idLimpo = String(identificador).toLowerCase().trim();
    const aprovadores = await this.obterAprovadoresDelegados();
    return aprovadores.find(a => 
      String(a.username || '').toLowerCase().trim() === idLimpo ||
      String(a.nome || '').toLowerCase().trim() === idLimpo ||
      String(a.id || '').toLowerCase().trim() === idLimpo
    ) || null;
  }

  /**
   * Calcula o total acumulado que um aprovador aprovou no mês corrente (cotações + OS)
   */
  async calcularMetricasAprovador(aprovador) {
    const db = await getDb();
    const agora = new Date();
    const mesAtual = agora.getMonth();
    const anoAtual = agora.getFullYear();

    const nomeAprovador = String(aprovador.nome || '').toLowerCase().trim();
    const userAprovador = String(aprovador.username || '').toLowerCase().trim();

    let totalMes = 0;
    let qtdMes = 0;

    // 1. Cotações aprovadas
    const reqRows = await db.all(
      `SELECT id, status, status_compras, dados_json, atualizado_em, data_criacao FROM requisicoes 
       WHERE dados_json LIKE '%"status_aprovacao_diretoria"%' OR dados_json LIKE '%"historico_deliberacoes"%'`
    );

    for (const r of reqRows) {
      let d = {};
      try { d = JSON.parse(r.dados_json || '{}'); } catch (_) { }

      if (r.status === 'cancelado' || r.status_compras === 'cancelado' || d.status === 'cancelado' || d.status_compras === 'cancelado') continue;

      if (Array.isArray(d.historico_deliberacoes)) {
        for (const delib of d.historico_deliberacoes) {
          if (delib.substituida_por_reabertura === true) continue;
          if (delib.status === 'AUTORIZADO' || delib.acao === 'aprovar') {
            const diretorDelib = String(delib.diretor || '').toLowerCase().trim();
            if (diretorDelib === nomeAprovador || (userAprovador && diretorDelib.includes(userAprovador))) {
              const dt = new Date(delib.data || r.atualizado_em || r.data_criacao);
              if (dt.getMonth() === mesAtual && dt.getFullYear() === anoAtual) {
                totalMes += Number(delib.valorEstimado || d.valor_total_orcado || 0);
                qtdMes += 1;
              }
            }
          }
        }
      } else if (d.status_aprovacao_diretoria === 'AUTORIZADO') {
        const diretorDelib = String(d.diretor_aprovador || '').toLowerCase().trim();
        if (diretorDelib === nomeAprovador || (userAprovador && diretorDelib.includes(userAprovador))) {
          const dt = new Date(d.data_aprovacao_diretoria || r.atualizado_em || r.data_criacao);
          if (dt.getMonth() === mesAtual && dt.getFullYear() === anoAtual) {
            totalMes += Number(d.valor_total_orcado || 0);
            qtdMes += 1;
          }
        }
      }
    }

    // 2. Ordens de Serviço aprovadas
    const osRows = await db.all(
      `SELECT id, numero_os, situacao, valor_estimado, dados_json, data_criacao, atualizado_em 
       FROM ordens_servico 
       WHERE situacao != 'AGUARDANDO_DIRETORIA' AND situacao != 'REJEITADO_DIRETORIA'`
    );

    for (const o of osRows) {
      let d = {};
      try { d = JSON.parse(o.dados_json || '{}'); } catch (_) { }
      const diretorOS = String(d.diretorAprovador || '').toLowerCase().trim();
      if (diretorOS === nomeAprovador || (userAprovador && diretorOS.includes(userAprovador))) {
        const dt = new Date(d.dataAprovacaoDiretoria || o.atualizado_em || o.data_criacao);
        if (dt.getMonth() === mesAtual && dt.getFullYear() === anoAtual) {
          totalMes += Number(o.valor_estimado || 0);
          qtdMes += 1;
        }
      }
    }

    const limite = Number(aprovador.limite_mensal || 0);
    const saldo = Math.max(0, limite - totalMes);
    const percentual = limite > 0 ? Math.min(100, Math.round((totalMes / limite) * 100)) : 0;

    return {
      totalAprovadoMes: totalMes,
      gasto_mes_atual: totalMes,
      qtdAprovacoesMes: qtdMes,
      saldoDisponivel: saldo,
      saldo_restante: saldo,
      percentualUtilizado: percentual,
      limiteMensal: limite
    };
  }

  /**
   * Lista aprovadores delegados com métricas calculadas em tempo real
   */
  async listarAprovadores(usuarioLogado = {}) {
    const isMaster = await this.isMasterDiretoria(usuarioLogado.username, usuarioLogado.role);
    const lista = await this.obterAprovadoresDelegados();

    const resultado = [];
    for (const ap of lista) {
      if (!isMaster) {
        const isSelf = String(ap.username || '').toLowerCase() === String(usuarioLogado.username || '').toLowerCase()
          || String(ap.nome || '').toLowerCase() === String(usuarioLogado.nome || '').toLowerCase();
        if (!isSelf) continue;
      }

      const metricas = await this.calcularMetricasAprovador(ap);
      resultado.push({
        id: ap.id,
        nome: ap.nome,
        username: ap.username,
        codigo_omie: ap.codigo_omie || null,
        valor_minimo: Number(ap.valor_minimo || 5000),
        valor_maximo: ap.valor_maximo ? Number(ap.valor_maximo) : null,
        limite_mensal: Number(ap.limite_mensal || 50000),
        ativo: ap.ativo !== false,
        assinatura: ap.assinatura || null,
        tem_senha: Boolean(ap.senha_aprovacao_hash),
        criado_por: ap.criado_por || 'Diretoria Executiva',
        criado_em: ap.criado_em,
        atualizado_em: ap.atualizado_em,
        metricas
      });
    }

    return {
      isMaster,
      aprovadores: resultado
    };
  }

  /**
   * Salva (cadastra ou edita) um aprovador delegado
   */
  async salvarAprovadorDelegado(dados, usuarioLogado = {}) {
    const isMaster = await this.isMasterDiretoria(usuarioLogado.username, usuarioLogado.role);
    if (!isMaster) {
      throw new Error('Apenas o Diretor Administrador tem permissão para cadastrar ou gerenciar aprovadores.');
    }

    const {
      id,
      nome,
      username,
      codigoOmie,
      codigo_omie,
      senhaAprovacao,
      valorMinimo,
      valorMaximo,
      limiteMensal,
      ativo,
      assinatura
    } = dados;

    const codOmieFinal = codigoOmie || codigo_omie || null;

    if (!nome || !nome.trim()) {
      throw new Error('O nome completo do aprovador é obrigatório.');
    }
    if (!username || !username.trim()) {
      throw new Error('O usuário / login do sistema é obrigatório.');
    }

    const cleanUsername = username.trim().toLowerCase();
    const cleanNome = nome.trim();

    const lista = await this.obterAprovadoresDelegados();
    let aprovadorExistente = id ? lista.find(a => a.id === id) : lista.find(a => a.username.toLowerCase() === cleanUsername);

    let senhaHash = aprovadorExistente?.senha_aprovacao_hash || null;
    if (senhaAprovacao && senhaAprovacao.trim()) {
      const salt = await bcrypt.genSalt(10);
      senhaHash = await bcrypt.hash(senhaAprovacao.trim(), salt);
    } else if (!aprovadorExistente) {
      throw new Error('Uma senha de aprovação é obrigatória para o novo aprovador.');
    }

    // Sincroniza usuário na tabela `usuarios` com role 'diretor'
    const db = await getDb();
    try {
      const uExiste = await db.get('SELECT id, role, senha_hash FROM usuarios WHERE LOWER(username) = ?', [cleanUsername]);
      if (!uExiste) {
        const uId = `usr_${Date.now()}`;
        const salt = await bcrypt.genSalt(10);
        const loginHash = await bcrypt.hash(senhaAprovacao || 'yama123', salt);
        await db.run(
          `INSERT INTO usuarios (id, nome, username, senha_hash, role, setor, codigo_omie) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [uId, cleanNome, cleanUsername, loginHash, 'aprovador', 'Diretoria', codOmieFinal]
        );
        console.log(`[DIRETORIA] 👤 Aprovador delegado (subdiretor) ${cleanUsername} cadastrado na tabela de usuários com role 'aprovador' (Omie: ${codOmieFinal}).`);
      } else {
        // Se já existe, atualiza para 'aprovador' APENAS se não for diretor executivo nem admin
        const roleFinal = (uExiste.role === 'admin' || uExiste.role === 'diretor') ? uExiste.role : 'aprovador';
        let updateQuery = 'UPDATE usuarios SET role = ?, setor = ?';
        const params = [roleFinal, 'Diretoria'];
        if (codOmieFinal) {
          updateQuery += ', codigo_omie = ?';
          params.push(codOmieFinal);
        }
        if (senhaAprovacao && senhaAprovacao.trim()) {
          const salt = await bcrypt.genSalt(10);
          const novoLoginHash = await bcrypt.hash(senhaAprovacao.trim(), salt);
          updateQuery += ', senha_hash = ?';
          params.push(novoLoginHash);
        }
        updateQuery += ' WHERE id = ?';
        params.push(uExiste.id);
        await db.run(updateQuery, params);
        console.log(`[DIRETORIA] 🔄 Usuário ${cleanUsername} atualizado na tabela de usuários.`);
      }
    } catch (errU) {
      console.warn('[DIRETORIA] Aviso ao sincronizar usuário:', errU.message);
    }

    const agora = new Date().toISOString();
    const novoAprovador = {
      id: aprovadorExistente?.id || `del_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      nome: cleanNome,
      username: cleanUsername,
      codigo_omie: codOmieFinal || aprovadorExistente?.codigo_omie || null,
      senha_aprovacao_hash: senhaHash,
      valor_minimo: valorMinimo !== undefined && valorMinimo !== '' ? Number(valorMinimo) : 5000,
      valor_maximo: valorMaximo ? Number(valorMaximo) : null,
      limite_mensal: limiteMensal !== undefined && limiteMensal !== '' ? Number(limiteMensal) : 50000,
      ativo: ativo !== undefined ? Boolean(ativo) : true,
      assinatura: assinatura || aprovadorExistente?.assinatura || null,
      criado_por: aprovadorExistente?.criado_por || usuarioLogado.nome || 'Kazunori Yamaguchi',
      criado_em: aprovadorExistente?.criado_em || agora,
      atualizado_em: agora
    };

    let novaLista;
    if (aprovadorExistente) {
      novaLista = lista.map(a => a.id === aprovadorExistente.id ? novoAprovador : a);
    } else {
      novaLista = [...lista, novoAprovador];
    }

    await this.salvarAprovadoresDelegados(novaLista);
    const metricas = await this.calcularMetricasAprovador(novoAprovador);

    return {
      sucesso: true,
      mensagem: aprovadorExistente ? 'Aprovador delegado atualizado com sucesso!' : 'Novo aprovador delegado cadastrado com sucesso!',
      aprovador: {
        ...novoAprovador,
        senha_aprovacao_hash: undefined,
        tem_senha: true,
        metricas
      }
    };
  }

  /**
   * Exclui aprovador delegado e revoga login
   * REGRA DE OURO (IMUTABILIDADE): Jamais altera ou remove pareceres, assinaturas ou deliberações passadas.
   */
  async excluirAprovadorDelegado(id, usuarioLogado = {}) {
    const isMaster = await this.isMasterDiretoria(usuarioLogado.username, usuarioLogado.role);
    if (!isMaster) {
      throw new Error('Apenas o Diretor Administrador tem permissão para remover aprovadores.');
    }
    const lista = await this.obterAprovadoresDelegados();
    const aprovadorAlvo = lista.find(a => a.id === id);
    if (!aprovadorAlvo) {
      throw new Error('Aprovador delegado não encontrado.');
    }

    // 1. Remove da coleção de aprovadores delegados
    const novaLista = lista.filter(a => a.id !== id);
    await this.salvarAprovadoresDelegados(novaLista);

    // 2. Remove o usuário da tabela `usuarios` para revogar login imediatamente
    // (IMPORTANTE: Preserva os usuários protegidos admin e kazunori)
    const db = await getDb();
    const uAlvo = (aprovadorAlvo.username || '').toLowerCase().trim();
    if (uAlvo && uAlvo !== 'admin') {
      try {
        const uExiste = await db.get('SELECT role FROM usuarios WHERE LOWER(username) = ?', [uAlvo]);
        if (uExiste && uExiste.role === 'aprovador') {
          await db.run('DELETE FROM usuarios WHERE LOWER(username) = ?', [uAlvo]);
          console.log(`[DIRETORIA] 🔒 Acesso do aprovador delegado ${uAlvo} revogado da tabela usuarios.`);
        }
      } catch (errU) {
        console.warn('[DIRETORIA] Aviso ao revogar usuário na exclusão do aprovador:', errU.message);
      }
    }

    return { sucesso: true, mensagem: `Aprovador delegado ${aprovadorAlvo.nome} removido e acesso revogado com sucesso.` };
  }

  /**
   * Remove aprovador delegado por username (chamado quando o usuário é excluído no GerenciadorUsuarios)
   */
  async removerAprovadorPorUsername(username) {
    if (!username) return;
    const uLimpo = String(username).toLowerCase().trim();
    const lista = await this.obterAprovadoresDelegados();
    const existe = lista.find(a => String(a.username || '').toLowerCase().trim() === uLimpo);
    if (existe) {
      const novaLista = lista.filter(a => String(a.username || '').toLowerCase().trim() !== uLimpo);
      await this.salvarAprovadoresDelegados(novaLista);
      console.log(`[DIRETORIA] 🧹 Aprovador delegado ${uLimpo} removido da lista de aprovadores após exclusão no Gerenciador.`);
    }
  }

  /**
   * Sincroniza senha de aprovação quando a senha do usuário for redefinida no GerenciadorUsuarios
   */
  async sincronizarSenhaAprovador(username, novaSenha) {
    if (!username || !novaSenha) return;
    const uLimpo = String(username).toLowerCase().trim();
    const lista = await this.obterAprovadoresDelegados();
    const idx = lista.findIndex(a => String(a.username || '').toLowerCase().trim() === uLimpo);
    if (idx !== -1) {
      const salt = await bcrypt.genSalt(10);
      const hash = await bcrypt.hash(String(novaSenha).trim(), salt);
      lista[idx].senha_aprovacao_hash = hash;
      lista[idx].atualizado_em = new Date().toISOString();
      await this.salvarAprovadoresDelegados(lista);
      console.log(`[DIRETORIA] 🔐 Senha de aprovação do delegado ${uLimpo} sincronizada com sucesso.`);
    }
  }

  /**
   * Valida senha de aprovação do aprovador
   */
  async verificarSenhaAprovador({ username, id, senhaAprovacao }) {
    if (!senhaAprovacao) {
      throw new Error('Informe a senha de aprovação.');
    }
    const lista = await this.obterAprovadoresDelegados();
    const aprovador = lista.find(a => 
      (id && a.id === id) || 
      (username && String(a.username).toLowerCase() === String(username).toLowerCase())
    );

    if (!aprovador) {
      return { valido: true, tipo: 'master' };
    }

    if (!aprovador.senha_aprovacao_hash) {
      return { valido: true, tipo: 'sem_senha' };
    }

    const match = await bcrypt.compare(String(senhaAprovacao).trim(), aprovador.senha_aprovacao_hash);
    if (!match) {
      throw new Error('Senha de aprovação incorreta.');
    }

    return { valido: true, aprovador: { id: aprovador.id, nome: aprovador.nome, assinatura: aprovador.assinatura } };
  }
  /**
   * Constrói mapa em memória dos fornecedores cadastrados no MariaDB (fornecedores_omie)
   */
  async obterMapaFornecedores(db) {
    const mapa = new Map();
    try {
      const rows = await db.all(`SELECT codigo, razao_social, cnpj_cpf, dados_json FROM fornecedores_omie`);
      for (const f of rows) {
        let nome = f.razao_social || '';
        let cnpj = f.cnpj_cpf || '';
        try {
          const dj = JSON.parse(f.dados_json || '{}');
          nome = dj.nome_fantasia || dj.razao_social || nome;
          cnpj = dj.cnpj_cpf || dj.cnpj || cnpj;
          if (dj.codigo_cliente_omie) mapa.set(String(dj.codigo_cliente_omie), { nome, cnpj });
          if (dj.codigo_cliente) mapa.set(String(dj.codigo_cliente), { nome, cnpj });
          if (dj.id) mapa.set(String(dj.id), { nome, cnpj });
        } catch (_) { }
        if (f.codigo) mapa.set(String(f.codigo), { nome, cnpj });
      }
    } catch (e) {
      console.warn('Aviso ao carregar fornecedores_omie no diretoriaService:', e.message);
    }
    return mapa;
  }

  /**
   * Remove entradas pertencentes a fornecedores desmarcados de um mapa chaveado por fornecedorId.
   */
  filtrarMapaFornecedoresAtivos(mapaOrigem = {}, fornecedoresDesmarcados = [], parseValor = null) {
    const desmarcadosSet = new Set((fornecedoresDesmarcados || []).map(idF => String(idF)));
    const resultado = {};
    Object.entries(mapaOrigem || {}).forEach(([k, v]) => {
      if (!desmarcadosSet.has(String(k))) {
        const valorFinal = typeof parseValor === 'function' ? parseValor(v) : v;
        if (valorFinal !== undefined && valorFinal !== null && valorFinal !== '') {
          resultado[k] = valorFinal;
        }
      }
    });
    return resultado;
  }

  /**
   * Remove itens ocultados no orçamento e cotações de fornecedores desmarcados para envio à Diretoria,
   * preservando o catálogo completo de itens e cotações no histórico da requisição.
   */
  filtrarItensPorFornecedoresAtivos(itens, fornecedoresDesmarcados = []) {
    if (!Array.isArray(itens)) return [];
    const itensVisiveis = itens.filter(item => item && !item.oculto && !item.oculto_orcamento);
    if (!Array.isArray(fornecedoresDesmarcados) || fornecedoresDesmarcados.length === 0) return itensVisiveis;
    const desmarcadosSet = new Set(fornecedoresDesmarcados.map(id => String(id)));
    return itensVisiveis.map(item => ({
      ...item,
      cotacoes: (item.cotacoes || []).filter(cot => !desmarcadosSet.has(String(cot.fornecedorId)))
    }));
  }

  /**
   * Enriquece cotações dos itens com nome oficial e CNPJ dos fornecedores
   */
  enriquecerItensComFornecedores(itens, mapaFornecedores) {
    if (!Array.isArray(itens)) return [];
    return itens.map(item => {
      const cotacoes = (item.cotacoes || []).map(cot => {
        const info = mapaFornecedores.get(String(cot.fornecedorId));
        const nomeResolvido = info?.nome || cot.fornecedorNome || cot.razao_social || null;
        const cnpjResolvido = info?.cnpj || cot.cnpj_cpf || cot.cnpj || null;

        return {
          ...cot,
          fornecedorNome: nomeResolvido || cot.fornecedorNome || (isNaN(cot.fornecedorId) ? String(cot.fornecedorId) : undefined),
          razao_social: nomeResolvido || cot.razao_social,
          cnpj_cpf: cnpjResolvido
        };
      });

      return {
        ...item,
        cotacoes
      };
    });
  }

  /**
   * Envia uma cotação de compras para deliberação da Diretoria Executiva.
   * Se houver itens marcados como pendentes/ocultos (`oculto: true`), desmembra-os
   * atomicamente na mesma transação para uma requisição filha em `em_orcamento`.
   */
  async enviarCotacaoParaDiretoria(id, payload = {}, io = null) {
    const db = await getDb();
    const agora = new Date().toISOString();
    const mapaFornecedores = await this.obterMapaFornecedores(db);

    const executarDentroTransacao = async (tx) => {
      const forUpdate = tx?.driver === 'mysql' ? ' FOR UPDATE' : '';
      const row = await tx.get(`SELECT * FROM requisicoes WHERE id = ?${forUpdate}`, [id]);
      if (!row) {
        throw new Error(`Requisição #${id} não encontrada.`);
      }

      let dados = {};
      try {
        dados = JSON.parse(row.dados_json || '{}');
      } catch (e) {
        dados = {};
      }

      dados.status_aprovacao_diretoria = 'AGUARDANDO_AUTORIZACAO';
      dados.vencedores_pre_aprovados = payload.vencedores || dados.vencedores_pre_aprovados || {};
      dados.valor_total_orcado = Number(payload.valorTotal) || Number(dados.valor_total_orcado) || 0;
      dados.valorEstimado = dados.valor_total_orcado;
      dados.data_envio_diretoria = agora;
      dados.comprador_envio = payload.compradorNome || dados.comprador_envio || 'Comprador (Suprimentos)';
      // Blindagem e preservação estrita da observação original do Almoxarifado / Solicitante
      const obsOriginalSolicitante = dados.observacao_solicitante || dados.observacoes || dados.justificativa || (dados.observacao && dados.observacao !== dados.observacao_envio_diretoria ? dados.observacao : '') || '';
      if (obsOriginalSolicitante) {
        dados.observacao_solicitante = obsOriginalSolicitante;
        dados.observacoes = obsOriginalSolicitante;
        dados.justificativa = obsOriginalSolicitante;
      }

      // Registra estritamente o parecer comercial do Comprador para a Diretoria sem poluir os campos do Solicitante
      dados.observacao_envio_diretoria = payload.observacao || payload.observacao_envio_diretoria || '';
      // Limpa o erro/motivo atual da pendência, mas PRESERVA historico_deliberacoes e ultima_rejeicao
      dados.motivo_rejeicao_diretoria = null;

      if (Array.isArray(payload.fornecedores_desmarcados)) {
        dados.fornecedores_desmarcados = payload.fornecedores_desmarcados.map(idF => String(idF));
      }

      // Calcula a próxima sequência (-P2, -P3, -P4...) olhando toda a família vinculada à mesma raiz
      const raizId = String(dados.requisicao_raiz_id || row.id);
      const familiaRows = await tx.all(
        `SELECT id, dados_json FROM requisicoes WHERE id = ? OR dados_json LIKE ?`,
        [raizId, `%"requisicao_raiz_id":"${raizId}"%`]
      );
      let maiorSequencia = 1;
      for (const famRow of (familiaRows || [])) {
        let famDados = {};
        try { famDados = JSON.parse(famRow.dados_json || '{}'); } catch (_) { famDados = {}; }
        const seqItem = Number(famDados.sequencia_desmembramento || 0);
        if (seqItem > maiorSequencia) maiorSequencia = seqItem;
        if (Array.isArray(famDados.desmembrada_para_ids)) {
          famDados.desmembrada_para_ids.forEach((dFilha) => {
            const s = Number(dFilha?.sequencia || 0);
            if (s > maiorSequencia) maiorSequencia = s;
          });
        }
      }

      const dadosComColunasBase = {
        ...dados,
        status: row.status || dados.status || 'pendente',
        tipo: row.tipo || dados.tipo || 'reposicao',
        solicitante: row.solicitante || dados.solicitante,
        departamento: row.departamento || dados.departamento,
        entregador: row.entregador || dados.entregador,
        localEstoque: row.local_estoque || dados.localEstoque,
        numeroOS: row.numero_os || dados.numeroOS
      };

      const resultadoDesmembramento = prepararDesmembramentoRequisicao({
        idMae: row.id,
        dadosMae: dadosComColunasBase,
        payloadItens: Array.isArray(payload.itens) && payload.itens.length > 0 ? payload.itens : null,
        compradorNome: dados.comprador_envio,
        agora,
        sequenciaFamilia: maiorSequencia + 1
      });

      dados = {
        ...dados,
        itens: resultadoDesmembramento.dadosMaeAtualizado.itens,
        vencedores_pre_aprovados: resultadoDesmembramento.dadosMaeAtualizado.vencedores_pre_aprovados || dados.vencedores_pre_aprovados,
        ...(resultadoDesmembramento.possuiDesmembramento
          ? {
              desmembrada_para_ids: resultadoDesmembramento.dadosMaeAtualizado.desmembrada_para_ids,
              desmembramentos_historico: resultadoDesmembramento.dadosMaeAtualizado.desmembramentos_historico
            }
          : {})
      };

      if (dados.itens) {
        dados.itens = this.enriquecerItensComFornecedores(dados.itens, mapaFornecedores);
      }

      // Coleta apenas os fornecedores realmente presentes nas cotações atuais dos itens ativos da mãe
      const fornecedoresPresentesSet = new Set();
      (dados.itens || []).forEach(it => {
        (it.cotacoes || []).forEach(c => {
          if (c && (c.fornecedorId || c.fornecedor)) {
            fornecedoresPresentesSet.add(String(c.fornecedorId || c.fornecedor));
          }
        });
      });

      const fretesOrigem = payload.fretes_por_fornecedor && typeof payload.fretes_por_fornecedor === 'object'
        ? payload.fretes_por_fornecedor
        : (dados.fretes_por_fornecedor || {});
      const fretesLimpos = {};
      Object.entries(fretesOrigem).forEach(([fId, val]) => {
        const fKey = String(fId);
        if (fornecedoresPresentesSet.size === 0 || fornecedoresPresentesSet.has(fKey)) {
          const num = Math.max(0, Number(val) || 0);
          fretesLimpos[fKey] = Number(num.toFixed(2));
        }
      });
      dados.fretes_por_fornecedor = fretesLimpos;

      const tiposFreteOrigem = payload.tipos_frete_por_fornecedor && typeof payload.tipos_frete_por_fornecedor === 'object'
        ? payload.tipos_frete_por_fornecedor
        : (dados.tipos_frete_por_fornecedor || {});
      const tiposFreteLimpos = {};
      Object.entries(tiposFreteOrigem).forEach(([fId, tipoVal]) => {
        const fKey = String(fId);
        const tipoStr = String(tipoVal || '').trim().toUpperCase();
        if (tipoStr && (fornecedoresPresentesSet.size === 0 || fornecedoresPresentesSet.has(fKey))) {
          tiposFreteLimpos[fKey] = tipoStr;
        }
      });
      dados.tipos_frete_por_fornecedor = tiposFreteLimpos;

      const descontosOrigem = payload.descontos_por_fornecedor && typeof payload.descontos_por_fornecedor === 'object'
        ? payload.descontos_por_fornecedor
        : (dados.descontos_por_fornecedor || {});
      const descontosLimpos = {};
      Object.entries(descontosOrigem).forEach(([fId, descVal]) => {
        const fKey = String(fId);
        if (fornecedoresPresentesSet.size > 0 && !fornecedoresPresentesSet.has(fKey)) return;
        if (descVal && typeof descVal === 'object') {
          const tipoDesc = String(descVal.tipo || '').trim().toLowerCase() === 'valor' ? 'valor' : 'percentual';
          const rawVal = Math.max(0, Number(descVal.valor) || 0);
          const normVal = tipoDesc === 'percentual'
            ? Number(Math.min(100, rawVal).toFixed(4))
            : Number(rawVal.toFixed(2));
          if (normVal > 0) {
            descontosLimpos[fKey] = { tipo: tipoDesc, valor: normVal };
          }
        }
      });
      dados.descontos_por_fornecedor = descontosLimpos;

      if (!Array.isArray(dados.historico_aprovacoes)) {
        dados.historico_aprovacoes = [];
      }
      const rodadaAtual = (dados.historico_deliberacoes?.length || 0) + 1;
      dados.historico_aprovacoes.push({
        etapa: rodadaAtual > 1 ? 'REENVIO_DIRETORIA' : 'ENVIO_DIRETORIA',
        rodada: rodadaAtual,
        data: agora,
        usuario: dados.comprador_envio,
        valorTotal: dados.valor_total_orcado,
        observacao: dados.observacao_envio_diretoria
      });

      let requisicaoFilhaSalva = null;
      if (resultadoDesmembramento.possuiDesmembramento && resultadoDesmembramento.requisicaoFilha) {
        const filha = resultadoDesmembramento.requisicaoFilha;
        if (Array.isArray(filha.itens)) {
          filha.itens = this.enriquecerItensComFornecedores(filha.itens, mapaFornecedores);
        }
        const dataCriacaoSql = String(agora).slice(0, 19).replace('T', ' ');
        const sqlInsert = tx?.driver === 'mysql'
          ? `INSERT INTO requisicoes (id, numero_os, status, status_compras, tipo, solicitante, departamento, entregador, local_estoque, data_criacao, dados_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          : `INSERT INTO requisicoes (id, numero_os, status, status_compras, tipo, solicitante, departamento, entregador, local_estoque, data_criacao, dados_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

        await tx.run(sqlInsert, [
          filha.id,
          filha.numeroOS || row.numero_os || null,
          filha.status || 'pendente',
          'em_orcamento',
          filha.tipo || 'reposicao',
          filha.solicitante || null,
          filha.departamento || filha.centroCusto || null,
          filha.entregador || null,
          filha.localEstoque || null,
          dataCriacaoSql,
          JSON.stringify(filha)
        ]);
        requisicaoFilhaSalva = filha;
      }

      const dadosJson = JSON.stringify(dados);
      const sqlUpdate = tx?.driver === 'mysql'
        ? 'UPDATE requisicoes SET dados_json = ?, atualizado_em = NOW() WHERE id = ?'
        : 'UPDATE requisicoes SET dados_json = ?, atualizado_em = CURRENT_TIMESTAMP WHERE id = ?';
      await tx.run(sqlUpdate, [dadosJson, id]);

      return { row, dados, rodadaAtual, requisicaoFilhaSalva };
    };

    let resultadoTx;
    if (db?.pool && typeof db.pool.getConnection === 'function') {
      const conn = await db.pool.getConnection();
      const tx = {
        driver: db.driver,
        async run(sql, params = []) {
          const [result] = await conn.query(sql, params);
          return result;
        },
        async all(sql, params = []) {
          const [rows] = await conn.query(sql, params);
          return rows;
        },
        async get(sql, params = []) {
          const [rows] = await conn.query(sql, params);
          return rows[0] || null;
        }
      };
      try {
        await conn.beginTransaction();
        resultadoTx = await executarDentroTransacao(tx);
        await conn.commit();
      } catch (errTx) {
        try { await conn.rollback(); } catch (_) { /* ignore */ }
        throw errTx;
      } finally {
        conn.release();
      }
    } else {
      resultadoTx = await executarDentroTransacao(db);
    }

    const { row, dados, rodadaAtual, requisicaoFilhaSalva } = resultadoTx;

    // Expira links externos antigos da requisição mãe quando houve desmembramento para evitar resposta sobre itens movidos
    if (requisicaoFilhaSalva) {
      try {
        const tokens = (await getJsonData('cotacao_tokens')) || [];
        let alterouTokens = false;
        const tokensAtualizados = tokens.map((t) => {
          if (t && String(t.requisicaoId) === String(row.id) && t.status === 'ativo') {
            alterouTokens = true;
            return {
              ...t,
              status: 'expirado_desmembramento',
              motivoExpiracao: 'desmembramento',
              dataExpiracao: agora,
              filhaId: requisicaoFilhaSalva.id
            };
          }
          return t;
        });
        if (alterouTokens) {
          await saveJsonData('cotacao_tokens', tokensAtualizados);
        }
      } catch (errTok) {
        console.warn('[DIRETORIA] Aviso ao expirar tokens antigos após desmembramento:', errTok.message);
      }
    }

    // Notificação interna (já emite diretoria_atualizada e requisicoes_atualizadas)
    try {
      await this.notificarDiretoria(io, {
        tipo: 'COTACAO_AGUARDANDO_DIRETORIA',
        titulo: rodadaAtual > 1
          ? `Cotação Reenviada p/ Autorização (Rodada ${rodadaAtual}): Req. #${id}`
          : `Nova Cotação p/ Autorização: Req. #${id}`,
        mensagem: `Cotação de ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(dados.valor_total_orcado)} aguardando análise da Diretoria.`,
        origem: 'compras',
        referenciaId: id
      });
    } catch (_) { }

    return {
      sucesso: true,
      mensagem: requisicaoFilhaSalva
        ? `Cotação enviada para a Diretoria e ${requisicaoFilhaSalva.itens?.length || 0} peça(s) pendente(s) desmembrada(s) para a requisição ${requisicaoFilhaSalva.codigo_desmembramento} (#${String(requisicaoFilhaSalva.id).slice(-6)}).`
        : (rodadaAtual > 1
          ? 'Cotação atualizada e reenviada com sucesso para a Diretoria Executiva.'
          : 'Cotação enviada com sucesso para a Diretoria Executiva.'),
      requisicao: {
        id: row.id,
        ...dados
      },
      requisicaoFilha: requisicaoFilhaSalva
    };
  }

  /**
   * Obtém a assinatura digital oficial cadastrada da Diretoria
   */
  async obterAssinaturaDiretoria() {
    if (_assinaturaEmMemoria?.assinatura) {
      return _assinaturaEmMemoria;
    }

    const db = await getDb();
    try {
      const row = await db.get(
        "SELECT dados FROM json_collections WHERE colecao = 'assinatura_diretoria'"
      );
      if (row && row.dados) {
        const parsed = JSON.parse(row.dados);
        if (parsed?.assinatura) {
          _assinaturaEmMemoria = parsed;
          return parsed;
        }
      }

      // Auto-recuperação: se a assinatura já foi usada em alguma requisição anterior salva no banco
      const reqComAssinatura = await db.get(
        "SELECT dados_json FROM requisicoes WHERE dados_json LIKE '%\"assinatura_diretoria\":\"data:image%' ORDER BY atualizado_em DESC LIMIT 1"
      );
      if (reqComAssinatura && reqComAssinatura.dados_json) {
        try {
          const reqD = JSON.parse(reqComAssinatura.dados_json);
          if (reqD.assinatura_diretoria) {
            console.log('[DIRETORIA] 🔄 Assinatura recuperada automaticamente a partir do histórico de requisições.');
            const recuperado = {
              assinatura: reqD.assinatura_diretoria,
              nome: reqD.diretor_aprovador || 'Kazunori Yamaguchi',
              cargo: 'Diretoria Executiva / Presidência',
              atualizadoEm: new Date().toISOString()
            };
            _assinaturaEmMemoria = recuperado;
            await db.run(
              `INSERT INTO json_collections (colecao, dados, atualizado_em)
               VALUES ('assinatura_diretoria', ?, NOW())
               ON DUPLICATE KEY UPDATE dados = VALUES(dados), atualizado_em = NOW()`,
              [JSON.stringify(recuperado)]
            );
            return recuperado;
          }
        } catch (_) {}
      }
    } catch (e) {
      console.warn('Erro ao carregar assinatura da diretoria:', e.message);
    }
    return {
      assinatura: null,
      nome: 'Kazunori Yamaguchi',
      cargo: 'Diretoria Executiva / Presidência',
      atualizadoEm: null
    };
  }

  /**
   * Salva ou atualiza a assinatura digital oficial da Diretoria
   * IMPORTANTE: A assinatura de requisições já homologadas no passado é um snapshot imutável
   * e NUNCA é alterada retroativamente ao atualizar o cadastro oficial.
   */
  async salvarAssinaturaDiretoria({ assinatura, nome, cargo }) {
    if (!assinatura) {
      throw new Error('A assinatura (imagem/traçado) é obrigatória.');
    }
    const db = await getDb();
    const dadosSalvar = {
      assinatura,
      nome: nome || 'Kazunori Yamaguchi',
      cargo: cargo || 'Diretoria Executiva / Presidência',
      atualizadoEm: new Date().toISOString()
    };

    _assinaturaEmMemoria = dadosSalvar;

    await db.run(
      `INSERT INTO json_collections (colecao, dados, atualizado_em)
       VALUES ('assinatura_diretoria', ?, NOW())
       ON DUPLICATE KEY UPDATE dados = VALUES(dados), atualizado_em = NOW()`,
      [JSON.stringify(dadosSalvar)]
    );

    console.log('[DIRETORIA] 🖋️ Nova assinatura oficial cadastrada para futuras deliberações.');

    return {
      sucesso: true,
      mensagem: 'Assinatura oficial da Diretoria cadastrada com sucesso!',
      dados: dadosSalvar
    };
  }

  /**
   * Delibera (Aprova ou Rejeita) uma cotação de compras
   */
  async deliberarCotacao(id, { acao, motivo, diretorNome, assinatura, senhaAprovacao, usuarioLogado, io = null }) {
    if (!['aprovar', 'rejeitar'].includes(acao)) {
      throw new Error("Ação inválida. Use 'aprovar' ou 'rejeitar'.");
    }

    const db = await getDb();
    const row = await db.get('SELECT * FROM requisicoes WHERE id = ?', [id]);
    if (!row) {
      throw new Error(`Requisição #${id} não encontrada.`);
    }

    let dados = {};
    try {
      dados = JSON.parse(row.dados_json || '{}');
    } catch (e) {
      dados = {};
    }

    const valorReq = Number(dados.valor_total_orcado || 0);
    const identificador = usuarioLogado?.username || usuarioLogado?.nome || diretorNome;
    const isMaster = await this.isMasterDiretoria(usuarioLogado?.username || identificador, usuarioLogado?.role);
    const delegado = isMaster ? null : await this.buscarAprovadorPorIdentificador(identificador);

    // Validações de alçada caso seja um Aprovador Delegado
    if (delegado) {
      if (delegado.ativo === false) {
        throw new Error('Seu cadastro de aprovador delegado está inativo. Contate o Diretor Administrador.');
      }

      // Validação de senha de aprovação se cadastrada
      if (delegado.senha_aprovacao_hash) {
        if (!senhaAprovacao) {
          throw new Error('A senha de aprovação é obrigatória para autorizar.');
        }
        const match = await bcrypt.compare(String(senhaAprovacao).trim(), delegado.senha_aprovacao_hash);
        if (!match) {
          throw new Error('Senha de aprovação incorreta.');
        }
      }

      // Validação de piso e teto
      const piso = Number(delegado.valor_minimo || 5000);
      if (valorReq < piso) {
        throw new Error(`Esta cotação (R$ ${valorReq.toFixed(2)}) está abaixo da sua alçada autorizada (mínimo: R$ ${piso.toFixed(2)}).`);
      }
      if (delegado.valor_maximo && valorReq > Number(delegado.valor_maximo)) {
        throw new Error(`Esta cotação (R$ ${valorReq.toFixed(2)}) excede a sua alçada individual máxima (R$ ${Number(delegado.valor_maximo).toFixed(2)}).`);
      }

      // Validação de teto mensal
      if (acao === 'aprovar') {
        const metricas = await this.calcularMetricasAprovador(delegado);
        if (metricas.totalAprovadoMes + valorReq > Number(delegado.limite_mensal)) {
          throw new Error(`Limite mensal de aprovação atingido! Você já utilizou R$ ${metricas.totalAprovadoMes.toFixed(2)} do seu teto de R$ ${Number(delegado.limite_mensal).toFixed(2)}. Saldo restante: R$ ${metricas.saldoDisponivel.toFixed(2)}.`);
        }
      }
    }

    const agora = new Date().toISOString();
    let nomeDiretor = delegado?.nome || diretorNome || 'Diretoria Executiva';

    if (!Array.isArray(dados.historico_deliberacoes)) {
      dados.historico_deliberacoes = [];
    }
    const rodadaNumero = dados.historico_deliberacoes.length + 1;

    if (acao === 'aprovar') {
      dados.status_aprovacao_diretoria = 'AUTORIZADO';
      dados.data_aprovacao_diretoria = agora;

      // Vincula a assinatura oficial da Diretoria ou do Delegado no momento exato da autorização (snapshot imutável)
      let assinaturaFinal = assinatura || delegado?.assinatura;
      if (!assinaturaFinal) {
        const cadastrada = await this.obterAssinaturaDiretoria();
        if (cadastrada?.assinatura) {
          assinaturaFinal = cadastrada.assinatura;
          if (!diretorNome || diretorNome === 'Diretoria Executiva') {
            nomeDiretor = cadastrada.nome || 'Kazunori Yamaguchi';
          }
        }
      }

      dados.diretor_aprovador = nomeDiretor;
      dados.assinatura_diretoria = assinaturaFinal || null;
      dados.motivo_rejeicao_diretoria = null;

      if (!Array.isArray(dados.historico_aprovacoes)) dados.historico_aprovacoes = [];
      dados.historico_aprovacoes.push({
        etapa: 'AUTORIZACAO_CONCEDIDA',
        rodada: rodadaNumero,
        data: agora,
        diretor: nomeDiretor,
        assinatura: !!dados.assinatura_diretoria,
        status: 'AUTORIZADO'
      });

      const reqSnapshot = this.parseRequisicaoDb(row);

      const itensAtivosDelib = this.filtrarItensPorFornecedoresAtivos(dados.itens || [], dados.fornecedores_desmarcados || []);
      const fretesSnapshotAprov = this.filtrarMapaFornecedoresAtivos(dados.fretes_por_fornecedor, dados.fornecedores_desmarcados, v => Number(v) || 0);
      const tiposFreteSnapshotAprov = this.filtrarMapaFornecedoresAtivos(dados.tipos_frete_por_fornecedor, dados.fornecedores_desmarcados, v => String(v || '').trim().toUpperCase());
      const descontosSnapshotAprov = this.filtrarMapaFornecedoresAtivos(dados.descontos_por_fornecedor, dados.fornecedores_desmarcados, v => v ? { ...v } : null);

      // Registro permanente e imutável da deliberação
      dados.historico_deliberacoes.push({
        id: `delib-${id}-${Date.now()}-${rodadaNumero}`,
        rodada: rodadaNumero,
        acao: 'aprovar',
        status: 'AUTORIZADO',
        data: agora,
        diretor: nomeDiretor,
        motivoRejeicao: null,
        valorEstimado: Number(dados.valor_total_orcado || 0),
        solicitante: reqSnapshot.solicitante,
        departamento: reqSnapshot.departamento,
        comprador: dados.comprador_envio || 'Comprador',
        numeroOS: reqSnapshot.numeroOS,
        projetoDestino: reqSnapshot.projetoDestino,
        sugestaoEntrega: reqSnapshot.sugestaoEntrega,
        dataPedidoAlmoxarifado: reqSnapshot.dataPedidoAlmoxarifado,
        usuarioCriacao: reqSnapshot.usuarioCriacao,
        criadoPor: reqSnapshot.criadoPor,
        categoriaCompra: reqSnapshot.categoriaCompra,
        origem: reqSnapshot.origem,
        observacoes: reqSnapshot.observacoes,
        justificativa: reqSnapshot.justificativa,
        observacao: dados.observacao_envio_diretoria || '',
        assinatura: dados.assinatura_diretoria,
        fretes_por_fornecedor: fretesSnapshotAprov,
        tipos_frete_por_fornecedor: tiposFreteSnapshotAprov,
        descontos_por_fornecedor: descontosSnapshotAprov,
        vencedores: JSON.parse(JSON.stringify(dados.vencedores_pre_aprovados || {})),
        itens: JSON.parse(JSON.stringify(itensAtivosDelib))
      });
    } else {
      const motivoFinal = motivo || 'Justificativa não informada.';
      dados.status_aprovacao_diretoria = 'REJEITADO';
      dados.data_rejeicao_diretoria = agora;
      dados.diretor_aprovador = nomeDiretor;
      dados.motivo_rejeicao_diretoria = motivoFinal;

      if (!Array.isArray(dados.historico_aprovacoes)) dados.historico_aprovacoes = [];
      dados.historico_aprovacoes.push({
        etapa: 'AUTORIZACAO_RECUSADA',
        rodada: rodadaNumero,
        data: agora,
        diretor: nomeDiretor,
        status: 'REJEITADO',
        motivo: motivoFinal
      });

      const reqSnapshot = this.parseRequisicaoDb(row);
      const itensAtivosRej = this.filtrarItensPorFornecedoresAtivos(dados.itens || [], dados.fornecedores_desmarcados || []);
      const fretesSnapshotRej = this.filtrarMapaFornecedoresAtivos(dados.fretes_por_fornecedor, dados.fornecedores_desmarcados, v => Number(v) || 0);
      const tiposFreteSnapshotRej = this.filtrarMapaFornecedoresAtivos(dados.tipos_frete_por_fornecedor, dados.fornecedores_desmarcados, v => String(v || '').trim().toUpperCase());
      const descontosSnapshotRej = this.filtrarMapaFornecedoresAtivos(dados.descontos_por_fornecedor, dados.fornecedores_desmarcados, v => v ? { ...v } : null);

      // Registro permanente e imutável da rejeição
      dados.historico_deliberacoes.push({
        id: `delib-${id}-${Date.now()}-${rodadaNumero}`,
        rodada: rodadaNumero,
        acao: 'rejeitar',
        status: 'REJEITADO',
        data: agora,
        diretor: nomeDiretor,
        motivoRejeicao: motivoFinal,
        valorEstimado: Number(dados.valor_total_orcado || 0),
        solicitante: reqSnapshot.solicitante,
        departamento: reqSnapshot.departamento,
        comprador: dados.comprador_envio || 'Comprador',
        numeroOS: reqSnapshot.numeroOS,
        projetoDestino: reqSnapshot.projetoDestino,
        sugestaoEntrega: reqSnapshot.sugestaoEntrega,
        dataPedidoAlmoxarifado: reqSnapshot.dataPedidoAlmoxarifado,
        usuarioCriacao: reqSnapshot.usuarioCriacao,
        criadoPor: reqSnapshot.criadoPor,
        categoriaCompra: reqSnapshot.categoriaCompra,
        origem: reqSnapshot.origem,
        observacoes: reqSnapshot.observacoes,
        justificativa: reqSnapshot.justificativa,
        observacao: dados.observacao_envio_diretoria || '',
        assinatura: null,
        fretes_por_fornecedor: fretesSnapshotRej,
        tipos_frete_por_fornecedor: tiposFreteSnapshotRej,
        descontos_por_fornecedor: descontosSnapshotRej,
        vencedores: JSON.parse(JSON.stringify(dados.vencedores_pre_aprovados || {})),
        itens: JSON.parse(JSON.stringify(itensAtivosRej))
      });

      dados.ultima_rejeicao = {
        rodada: rodadaNumero,
        motivo: motivoFinal,
        data: agora,
        diretor: nomeDiretor,
        valorEstimado: Number(dados.valor_total_orcado || 0)
      };

      // Arquiva automaticamente a cotação rejeitada no MariaDB (cotacoes_arquivadas)
      try {
        await db.run(
          `INSERT INTO cotacoes_arquivadas 
           (requisicao_id, fornecedor_id, fornecedor_nome, tipo_arquivamento, dados_json, texto_original_pdf, usuario_salvamento)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            String(id),
            'DIRETORIA',
            'Diretoria Executiva',
            'REJEITADA',
            JSON.stringify({
              titulo: `Cotação Rejeitada - Req #${id} (Rodada ${rodadaNumero})`,
              motivo: motivoFinal,
              diretor: nomeDiretor,
              data: agora,
              rodada: rodadaNumero,
              valor_total: Number(dados.valor_total_orcado || 0),
              itens: itensAtivosRej,
              requisicao_snapshot: {
                id,
                ...dados,
                itens: itensAtivosRej
              }
            }),
            `Motivo da Rejeição: ${motivoFinal}`,
            nomeDiretor
          ]
        );
      } catch (errArch) {
        console.warn('[DIRETORIA] Aviso ao arquivar rejeição em cotacoes_arquivadas:', errArch.message);
      }
    }

    const dadosJson = JSON.stringify(dados);
    await db.run(
      'UPDATE requisicoes SET dados_json = ?, atualizado_em = NOW() WHERE id = ?',
      [dadosJson, id]
    );

    await this.notificarDiretoria(io, {
      tipo: acao === 'aprovar' ? 'COTACAO_AUTORIZADA' : 'COTACAO_REJEITADA',
      titulo: `Req. #${String(id).split('-')[0]} ${acao === 'aprovar' ? 'autorizada' : 'rejeitada'} pela Diretoria`,
      mensagem: `A cotação da Req. #${String(id).split('-')[0]} foi ${acao === 'aprovar' ? 'autorizada' : 'rejeitada'} pela Diretoria.`,
      referenciaId: id,
      novoStatus: acao === 'aprovar' ? 'cotacao_autorizada' : 'cotacao_rejeitada',
      push: false
    });

    return {
      sucesso: true,
      acao,
      status: dados.status_aprovacao_diretoria,
      mensagem: acao === 'aprovar'
        ? `Cotação da Req. #${id} autorizada com sucesso pela Diretoria!`
        : `Cotação da Req. #${id} rejeitada. O registro foi arquivado e o setor de compras poderá renegociar.`,
      requisicao: {
        id: row.id,
        ...dados
      }
    };
  }

  /**
   * Delibera uma Ordem de Serviço (Alçada de manutenção > 5k)
   */
  async deliberarOS(codigoOuId, { acao, motivo, diretorNome, senhaAprovacao, usuarioLogado }) {
    const db = await getDb();
    const row = await db.get(
      'SELECT * FROM ordens_servico WHERE id = ? OR numero_os = ?',
      [codigoOuId, codigoOuId]
    );

    if (!row) {
      throw new Error(`Ordem de Serviço #${codigoOuId} não encontrada.`);
    }

    let dados = {};
    try {
      dados = JSON.parse(row.dados_json || '{}');
    } catch (e) {
      dados = {};
    }

    const valorOS = Number(row.valor_estimado || 0);
    const identificador = usuarioLogado?.username || usuarioLogado?.nome || diretorNome;
    const isMaster = await this.isMasterDiretoria(usuarioLogado?.username || identificador, usuarioLogado?.role);
    const delegado = isMaster ? null : await this.buscarAprovadorPorIdentificador(identificador);

    if (delegado) {
      if (delegado.ativo === false) {
        throw new Error('Seu cadastro de aprovador delegado está inativo. Contate o Diretor Administrador.');
      }

      if (delegado.senha_aprovacao_hash) {
        if (!senhaAprovacao) {
          throw new Error('A senha de aprovação é obrigatória para autorizar.');
        }
        const match = await bcrypt.compare(String(senhaAprovacao).trim(), delegado.senha_aprovacao_hash);
        if (!match) {
          throw new Error('Senha de aprovação incorreta.');
        }
      }

      const piso = Number(delegado.valor_minimo || 5000);
      if (valorOS < piso) {
        throw new Error(`Esta O.S. (R$ ${valorOS.toFixed(2)}) está abaixo da sua alçada autorizada (mínimo: R$ ${piso.toFixed(2)}).`);
      }
      if (delegado.valor_maximo && valorOS > Number(delegado.valor_maximo)) {
        throw new Error(`Esta O.S. (R$ ${valorOS.toFixed(2)}) excede a sua alçada individual máxima (R$ ${Number(delegado.valor_maximo).toFixed(2)}).`);
      }

      if (acao === 'aprovar') {
        const metricas = await this.calcularMetricasAprovador(delegado);
        if (metricas.totalAprovadoMes + valorOS > Number(delegado.limite_mensal)) {
          throw new Error(`Limite mensal de aprovação atingido! Você já utilizou R$ ${metricas.totalAprovadoMes.toFixed(2)} do seu teto de R$ ${Number(delegado.limite_mensal).toFixed(2)}. Saldo restante: R$ ${metricas.saldoDisponivel.toFixed(2)}.`);
        }
      }
    }

    const agora = new Date().toISOString();
    const novaSituacao = acao === 'aprovar' ? 'ATRIBUIDO_TECNICO' : 'REJEITADO_DIRETORIA';

    dados.situacao = novaSituacao;
    dados.dataAprovacaoDiretoria = agora;
    dados.diretorAprovador = delegado?.nome || diretorNome || 'Diretoria Executiva';
    if (acao === 'rejeitar') {
      dados.motivoRejeicaoDiretoria = motivo || 'Recusado pela Diretoria';
    }

    await db.run(
      `UPDATE ordens_servico 
       SET situacao = ?, dados_json = ?, atualizado_em = NOW() 
       WHERE id = ?`,
      [novaSituacao, JSON.stringify(dados), row.id]
    );

    return {
      sucesso: true,
      novaSituacao,
      mensagem: acao === 'aprovar' ? 'O.S. autorizada com sucesso!' : 'O.S. rejeitada pela Diretoria.'
    };
  }

  /**
   * Helper para extrair e normalizar com precisão absoluta todos os dados de procedência
   * da requisição (Almoxarifado vs Compras/Diretoria)
   */
  parseRequisicaoDb(row) {
    if (!row) return {};
    let d = {};
    try { d = JSON.parse(row.dados_json || '{}'); } catch (_) { }

    const origem = d.origem || (row.tipo === 'COMPRAS_DIRETORIA' ? 'compras_diretoria' : 'almoxarifado');
    const solicitante = d.solicitante || row.solicitante || (origem === 'compras_diretoria' ? 'Compras / Diretoria' : 'Almoxarifado');
    const usuarioCriacao = d.usuarioCriacao || d.criadoPor || d.usuario || (origem === 'compras_diretoria' ? 'Compras / Diretoria' : 'Almoxarifado');
    const criadoPor = d.criadoPor || d.usuarioCriacao || d.usuario || (origem === 'compras_diretoria' ? 'Compras / Diretoria' : 'Almoxarifado');
    const departamento = d.departamento || row.departamento || d.centroCusto || d.setor || (origem === 'compras_diretoria' ? 'DIRETORIA' : 'ALMOXARIFADO');
    const categoriaCompra = d.categoriaCompra || d.categoria || (origem === 'compras_diretoria' ? 'Compra de Material Para Uso e Consumo' : 'Reposição de Estoque');
    const sugestaoEntrega = d.sugestaoEntrega || d.previsaoEntrega || d.dataNecessidade || d.prazo || d.dataEntrega || null;
    const dataPedidoAlmoxarifado = d.dataPedidoAlmoxarifado || d.dataRequisicao || d.dataCriacao || d.data || row.data_criacao || null;
    const observacoes = d.observacao_solicitante || d.observacoes || d.justificativa || d.obs || (d.observacao && d.observacao !== d.observacao_envio_diretoria ? d.observacao : '') || '';
    const projetoDestino = (d.projetoDestino && d.projetoDestino !== 'Estoque Central')
      ? d.projetoDestino
      : ((row.numero_os && row.numero_os !== 'Estoque Central') ? row.numero_os : (d.numeroOS && d.numeroOS !== 'Estoque Central' ? d.numeroOS : null));

    return {
      ...d,
      id: row.id,
      codigo: row.id,
      origem,
      solicitante,
      usuarioCriacao,
      criadoPor,
      departamento,
      categoriaCompra,
      sugestaoEntrega,
      dataPedidoAlmoxarifado,
      dataCriacao: row.data_criacao || d.dataCriacao || d.data,
      observacoes,
      justificativa: observacoes,
      observacao_solicitante: observacoes,
      observacao_envio_diretoria: d.observacao_envio_diretoria || '',
      projetoDestino,
      urgencia: (d.urgencia || d.prioridade || 'NORMAL').toUpperCase(),
      prioridade: (d.prioridade || d.urgencia || 'NORMAL').toUpperCase(),
      itens: d.itens || []
    };
  }

  /**
   * Lista todas as pendências que exigem deliberação da Diretoria:
   * 1. Cotações de compras aguardando autorização;
   * 2. Ordens de Serviço aguardando diretoria.
   */
  async listarPendencias(usuarioLogado = {}) {
    const db = await getDb();
    const mapaFornecedores = await this.obterMapaFornecedores(db);

    // 1. Cotações de compras pendentes
    const reqRows = await db.all(
      `SELECT id, numero_os, tipo, solicitante, departamento, data_criacao, dados_json 
       FROM requisicoes 
       WHERE (status_compras != 'concluido' AND status_compras != 'cancelado') 
          OR status_compras IS NULL`
    );

    const cotacoesPendentes = [];
    for (const r of reqRows) {
      let d = {};
      try { d = JSON.parse(r.dados_json || '{}'); } catch (_) { }

      const statusDir = d.status_aprovacao_diretoria || r.status;
      if (statusDir === 'AGUARDANDO_AUTORIZACAO' || statusDir === 'aguardando_diretoria' || statusDir === 'AGUARDANDO_DESTRAVAMENTO') {
        const reqBase = this.parseRequisicaoDb(r);
        const itensAtivos = this.filtrarItensPorFornecedoresAtivos(reqBase.itens || [], d.fornecedores_desmarcados || []);
        const itensEnriquecidos = this.enriquecerItensComFornecedores(itensAtivos, mapaFornecedores);
        const fretesPend = this.filtrarMapaFornecedoresAtivos(d.fretes_por_fornecedor, d.fornecedores_desmarcados, v => Number(v) || 0);
        const tiposFretePend = this.filtrarMapaFornecedoresAtivos(d.tipos_frete_por_fornecedor, d.fornecedores_desmarcados, v => String(v || '').trim().toUpperCase());
        const descontosPend = this.filtrarMapaFornecedoresAtivos(d.descontos_por_fornecedor, d.fornecedores_desmarcados, v => v ? { ...v } : null);
        const rodadaAtual = (d.historico_deliberacoes?.length || 0) + 1;

        cotacoesPendentes.push({
          ...reqBase,
          id: r.id,
          codigo: r.id,
          tipoOrigem: 'COTACAO_COMPRAS',
          comprador: d.comprador_envio || d.comprador || 'Comprador (Suprimentos)',
          dataEnvio: d.data_envio_diretoria || reqBase.dataCriacao,
          valorEstimado: Number(d.valor_total_orcado || reqBase.valor_total_orcado || reqBase.valorEstimado || 0),
          vencedores: d.vencedores_pre_aprovados || {},
          fretes_por_fornecedor: fretesPend,
          tipos_frete_por_fornecedor: tiposFretePend,
          descontos_por_fornecedor: descontosPend,
          observacao_solicitante: reqBase.observacao_solicitante || reqBase.observacoes || '',
          observacoes: reqBase.observacao_solicitante || reqBase.observacoes || '',
          justificativa: reqBase.observacao_solicitante || reqBase.observacoes || '',
          observacao_envio_diretoria: d.observacao_envio_diretoria || '',
          observacao: d.observacao_envio_diretoria || '',
          itens: itensEnriquecidos,
          status_aprovacao_diretoria: d.status_aprovacao_diretoria,
          fornecedoresResumo: d.fornecedoresResumo || [],
          ultimaRejeicao: d.ultima_rejeicao || null,
          historicoDeliberacoes: d.historico_deliberacoes || [],
          tipoPendencia: statusDir === 'AGUARDANDO_DESTRAVAMENTO' ? 'SOLICITACAO_DESTRAVAMENTO' : 'APROVACAO_COTACAO',
          motivoSolicitacaoDestravamento: d.solicitacao_destravamento?.motivo || '',
          solicitacaoDestravamento: d.solicitacao_destravamento || null,
          rodadaAtual
        });
      }
    }

    // 2. Ordens de Serviço pendentes de alçada
    const osRows = await db.all(
      `SELECT id, numero_os, situacao, tipo, setor, centro_custo, requisitante, tecnico, 
              prioridade, valor_estimado, descricao, motivo, observacao, prazo, is_emergencia, data_criacao, dados_json 
       FROM ordens_servico 
       WHERE situacao = 'AGUARDANDO_DIRETORIA'`
    );

    const osPendentes = osRows.map(o => {
      let d = {};
      try { d = JSON.parse(o.dados_json || '{}'); } catch (_) { }
      return {
        ...d,
        id: o.id,
        codigo: o.numero_os || o.id,
        tipoOrigem: 'ORDEM_SERVICO',
        numeroOS: o.numero_os || o.id,
        solicitante: o.requisitante || 'Oficina',
        departamento: o.setor || 'MANUTENÇÃO',
        centroCusto: o.centro_custo,
        tecnico: o.tecnico,
        valorEstimado: Number(o.valor_estimado) || 0,
        descricao: o.descricao || '',
        motivo: o.motivo || '',
        observacaoChefe: o.observacao || d.observacaoChefe || '',
        prazo: o.prazo,
        isEmergencia: Boolean(o.is_emergencia),
        prioridade: o.is_emergencia ? 'URGENTE' : (o.prioridade || 'NORMAL').toUpperCase(),
        dataCriacao: o.data_criacao,
        itens: d.itens || d.itensCarrinho || []
      };
    });

    const todas = [...cotacoesPendentes, ...osPendentes];
    todas.sort((a, b) => {
      const aUrg = a.prioridade === 'URGENTE' || a.isEmergencia;
      const bUrg = b.prioridade === 'URGENTE' || b.isEmergencia;
      if (aUrg && !bUrg) return -1;
      if (!aUrg && bUrg) return 1;
      return new Date(b.dataEnvio || b.dataCriacao || 0) - new Date(a.dataEnvio || a.dataCriacao || 0);
    });

    const isMaster = await this.isMasterDiretoria(usuarioLogado.username, usuarioLogado.role);
    if (isMaster) {
      return {
        isMaster: true,
        pendencias: todas
      };
    }

    // Se for Aprovador Delegado:
    const delegado = await this.buscarAprovadorPorIdentificador(usuarioLogado.username || usuarioLogado.nome);
    if (!delegado || delegado.ativo === false) {
      return {
        isMaster: false,
        delegado: delegado ? {
          id: delegado.id,
          nome: delegado.nome,
          username: delegado.username,
          ativo: false,
          tem_senha: Boolean(delegado.senha_aprovacao_hash),
          tem_assinatura: Boolean(delegado.assinatura)
        } : null,
        pendencias: []
      };
    }

    const metricas = await this.calcularMetricasAprovador(delegado);
    const piso = Number(delegado.valor_minimo || 5000);
    const teto = delegado.valor_maximo ? Number(delegado.valor_maximo) : null;

    // Filtra estritamente pelo piso e teto da alçada definida pelo Diretor
    const pendenciasFiltradas = todas.filter(item => {
      const val = Number(item.valorEstimado || 0);
      if (val < piso) return false;
      if (teto !== null && val > teto) return false;
      return true;
    });

    return {
      isMaster: false,
      delegado: {
        id: delegado.id,
        nome: delegado.nome,
        username: delegado.username,
        ativo: delegado.ativo !== false,
        valor_minimo: piso,
        valor_maximo: teto,
        limite_mensal: Number(delegado.limite_mensal || 50000),
        assinatura: delegado.assinatura || null,
        tem_senha: Boolean(delegado.senha_aprovacao_hash),
        tem_assinatura: Boolean(delegado.assinatura),
        ...metricas
      },
      pendencias: pendenciasFiltradas
    };
  }

  /**
   * Lista o histórico de deliberações da Diretoria
   * Garante a coexistência de todas as rodadas: se uma cotação foi rejeitada e depois
   * reenviada/autorizada, cada decisão permanece eternamente registrada no histórico.
   */
  async listarHistorico(usuarioLogado = {}, filtroAprovador = null) {
    const db = await getDb();
    const mapaFornecedores = await this.obterMapaFornecedores(db);

    // Cotações com deliberações registradas
    const reqRows = await db.all(
      `SELECT id, status, status_compras, numero_os, solicitante, departamento, data_criacao, dados_json 
       FROM requisicoes 
       WHERE dados_json LIKE '%"status_aprovacao_diretoria"%' 
          OR dados_json LIKE '%"historico_deliberacoes"%'`
    );

    const cotacoesHistorico = [];
    for (const r of reqRows) {
      let d = {};
      try { d = JSON.parse(r.dados_json || '{}'); } catch (_) { }

      const reqBase = this.parseRequisicaoDb(r);

      // Se houver histórico de deliberações por rodada, desdobra cada deliberação individualmente
      if (Array.isArray(d.historico_deliberacoes) && d.historico_deliberacoes.length > 0) {
        d.historico_deliberacoes.forEach((delib, idx) => {
          const itensDelib = this.enriquecerItensComFornecedores(delib.itens || reqBase.itens || [], mapaFornecedores);
          const isAprov = delib.status === 'AUTORIZADO' || delib.acao === 'aprovar';
          const isCanceladaCompras = (r.status === 'cancelado' || r.status_compras === 'cancelado' || d.status === 'cancelado' || d.status_compras === 'cancelado');
          if (delib.substituida_por_reabertura === true) return;
          if (delib.oculta_por_destravamento === true && !isCanceladaCompras) return;
          const canceladaPeloCompras = isAprov && isCanceladaCompras;

          cotacoesHistorico.push({
            ...reqBase,
            id: r.id,
            deliberacaoId: delib.id || `delib-${r.id}-${idx}`,
            rodada: delib.rodada || (idx + 1),
            totalRodadas: d.historico_deliberacoes.length,
            statusAtualRequisicao: d.status_aprovacao_diretoria,
            codigo: r.id,
            tipoOrigem: 'COTACAO_COMPRAS',
            comprador: delib.comprador || d.comprador_envio || d.comprador || 'Comprador (Suprimentos)',
            valorEstimado: delib.valorEstimado ?? (d.valor_total_orcado || reqBase.valorEstimado || 0),
            status: canceladaPeloCompras ? 'REJEITADO' : (isAprov ? 'AUTORIZADO' : 'REJEITADO'),
            status_aprovacao_diretoria: isAprov ? 'AUTORIZADO' : 'REJEITADO',
            substituida_por_reabertura: Boolean(delib.substituida_por_reabertura),
            canceladaPeloCompras,
            motivoCancelamentoCompras: canceladaPeloCompras ? (d.cancelamento?.motivo || d.motivo_cancelamento || d.motivoCancelamento || 'Cancelado pelo setor de Compras') : null,
            canceladoPorCompras: canceladaPeloCompras ? (d.cancelamento?.canceladoPor || 'Compras') : null,
            dataCancelamentoCompras: canceladaPeloCompras ? (d.cancelamento?.dataHora || d.cancelado_em || null) : null,
            requisicao_cancelada: (r.status === 'cancelado' || d.status === 'cancelado' || d.status_compras === 'cancelado'),
            diretorAprovador: delib.diretor || d.diretor_aprovador,
            diretor_aprovador: delib.diretor || d.diretor_aprovador,
            assinatura_diretoria: delib.assinatura || (isAprov ? d.assinatura_diretoria : null),
            dataDeliberacao: delib.data,
            motivoRejeicao: delib.motivoRejeicao,
            vencedores: delib.vencedores || d.vencedores_pre_aprovados || {},
            fretes_por_fornecedor: delib.fretes_por_fornecedor || d.fretes_por_fornecedor || {},
            tipos_frete_por_fornecedor: delib.tipos_frete_por_fornecedor || d.tipos_frete_por_fornecedor || {},
            descontos_por_fornecedor: delib.descontos_por_fornecedor || d.descontos_por_fornecedor || {},
            observacao_solicitante: reqBase.observacao_solicitante || reqBase.observacoes || '',
            observacoes: reqBase.observacao_solicitante || reqBase.observacoes || '',
            justificativa: reqBase.observacao_solicitante || reqBase.observacoes || '',
            observacao_envio_diretoria: delib.observacao || d.observacao_envio_diretoria || '',
            observacao: delib.observacao || d.observacao_envio_diretoria || '',
            itens: itensDelib
          });
        });
      } else if (d.status_aprovacao_diretoria === 'AUTORIZADO' || d.status_aprovacao_diretoria === 'REJEITADO') {
        // Cotações legadas que ainda não possuíam o array historico_deliberacoes
        const canceladaLegado = d.status_aprovacao_diretoria === 'AUTORIZADO' && (r.status === 'cancelado' || r.status_compras === 'cancelado' || d.status === 'cancelado' || d.status_compras === 'cancelado');
        const itensAtivosLegado = this.filtrarItensPorFornecedoresAtivos(reqBase.itens || [], d.fornecedores_desmarcados || []);
        const itensEnriquecidos = this.enriquecerItensComFornecedores(itensAtivosLegado, mapaFornecedores);
        const fretesLegado = this.filtrarMapaFornecedoresAtivos(d.fretes_por_fornecedor, d.fornecedores_desmarcados, v => Number(v) || 0);
        const tiposFreteLegado = this.filtrarMapaFornecedoresAtivos(d.tipos_frete_por_fornecedor, d.fornecedores_desmarcados, v => String(v || '').trim().toUpperCase());
        const descontosLegado = this.filtrarMapaFornecedoresAtivos(d.descontos_por_fornecedor, d.fornecedores_desmarcados, v => v ? { ...v } : null);
        cotacoesHistorico.push({
          ...reqBase,
          id: r.id,
          deliberacaoId: `legado-${r.id}`,
          substituida_por_reabertura: false,
          canceladaPeloCompras: canceladaLegado,
          motivoCancelamentoCompras: canceladaLegado ? (d.cancelamento?.motivo || d.motivo_cancelamento || d.motivoCancelamento || 'Cancelado pelo setor de Compras') : null,
          canceladoPorCompras: canceladaLegado ? (d.cancelamento?.canceladoPor || 'Compras') : null,
          dataCancelamentoCompras: canceladaLegado ? (d.cancelamento?.dataHora || d.cancelado_em || null) : null,
          requisicao_cancelada: (r.status === 'cancelado' || d.status === 'cancelado' || d.status_compras === 'cancelado'),
          rodada: 1,
          totalRodadas: 1,
          statusAtualRequisicao: d.status_aprovacao_diretoria,
          codigo: r.id,
          tipoOrigem: 'COTACAO_COMPRAS',
          comprador: d.comprador_envio || d.comprador || 'Comprador (Suprimentos)',
          valorEstimado: Number(d.valor_total_orcado || reqBase.valorEstimado || 0),
          status: canceladaLegado ? 'REJEITADO' : d.status_aprovacao_diretoria,
          status_aprovacao_diretoria: d.status_aprovacao_diretoria,
          diretorAprovador: d.diretor_aprovador,
          diretor_aprovador: d.diretor_aprovador,
          assinatura_diretoria: d.assinatura_diretoria,
          dataDeliberacao: d.data_aprovacao_diretoria || d.data_rejeicao_diretoria,
          data_aprovacao_diretoria: d.data_aprovacao_diretoria,
          motivoRejeicao: d.motivo_rejeicao_diretoria,
          vencedores: d.vencedores_pre_aprovados || {},
          fretes_por_fornecedor: fretesLegado,
          tipos_frete_por_fornecedor: tiposFreteLegado,
          descontos_por_fornecedor: descontosLegado,
          observacao_solicitante: reqBase.observacao_solicitante || reqBase.observacoes || '',
          observacoes: reqBase.observacao_solicitante || reqBase.observacoes || '',
          justificativa: reqBase.observacao_solicitante || reqBase.observacoes || '',
          observacao_envio_diretoria: d.observacao_envio_diretoria || '',
          observacao: d.observacao_envio_diretoria || '',
          itens: itensEnriquecidos
        });
      }
    }

    // O.S. já deliberadas
    const osRows = await db.all(
      `SELECT id, numero_os, situacao, setor, centro_custo, requisitante, valor_estimado, descricao, data_criacao, dados_json 
       FROM ordens_servico 
       WHERE situacao != 'AGUARDANDO_DIRETORIA' 
         AND (dados_json LIKE '%dataAprovacaoDiretoria%' OR situacao = 'REJEITADO_DIRETORIA')`
    );

    const osHistorico = osRows.map(o => {
      let d = {};
      try { d = JSON.parse(o.dados_json || '{}'); } catch (_) { }
      return {
        id: o.id,
        codigo: o.numero_os || o.id,
        tipoOrigem: 'ORDEM_SERVICO',
        numeroOS: o.numero_os || o.id,
        solicitante: o.requisitante || 'Oficina',
        departamento: o.setor || 'MANUTENÇÃO',
        valorEstimado: Number(o.valor_estimado) || 0,
        status: o.situacao === 'REJEITADO_DIRETORIA' ? 'REJEITADO' : 'AUTORIZADO',
        situacao: o.situacao,
        diretorAprovador: d.diretorAprovador || 'Diretoria Executiva',
        dataDeliberacao: d.dataAprovacaoDiretoria || o.data_criacao,
        motivoRejeicao: d.motivoRejeicaoDiretoria,
        descricao: o.descricao || '',
        itens: d.itens || []
      };
    });

    const todoHistorico = [...cotacoesHistorico, ...osHistorico];
    todoHistorico.sort((a, b) => new Date(b.dataDeliberacao || 0) - new Date(a.dataDeliberacao || 0));

    const isMaster = await this.isMasterDiretoria(usuarioLogado.username, usuarioLogado.role);

    // Se for o DIRETOR ADMINISTRADOR (MASTER):
    if (isMaster) {
      let filtrado = todoHistorico;
      if (filtroAprovador && filtroAprovador !== 'todos') {
        const t = String(filtroAprovador).toLowerCase().trim();
        filtrado = todoHistorico.filter(h => {
          const dir = String(h.diretorAprovador || h.diretor_aprovador || '').toLowerCase();
          return dir.includes(t);
        });
      }

      // Agrupa resumo por aprovador para conferência do Administrador
      const resumoPorAprovador = {};
      for (const h of todoHistorico) {
        const nomeDir = h.diretorAprovador || h.diretor_aprovador || 'Diretoria Executiva';
        if (!resumoPorAprovador[nomeDir]) {
          resumoPorAprovador[nomeDir] = {
            nome: nomeDir,
            totalAprovado: 0,
            qtdAprovadas: 0,
            qtdRejeitadas: 0
          };
        }
        if (h.status === 'AUTORIZADO' && (h.requisicao_cancelada || h.substituida_por_reabertura)) {
          // Deliberação cancelada/substituída: não contabiliza no total aprovado
        } else if (h.status === 'AUTORIZADO') {
          resumoPorAprovador[nomeDir].totalAprovado += Number(h.valorEstimado || 0);
          resumoPorAprovador[nomeDir].qtdAprovadas += 1;
        } else {
          resumoPorAprovador[nomeDir].qtdRejeitadas += 1;
        }
      }

      return {
        isMaster: true,
        relatorioGeral: true,
        resumoAprovadores: Object.values(resumoPorAprovador),
        historico: filtrado
      };
    }

    // Se for APROVADOR DELEGADO:
    // Vê apenas o seu próprio relatório
    const delegado = await this.buscarAprovadorPorIdentificador(usuarioLogado.username || usuarioLogado.nome);
    const nomeDelegado = String(delegado?.nome || usuarioLogado.nome || '').toLowerCase().trim();
    const userDelegado = String(delegado?.username || usuarioLogado.username || '').toLowerCase().trim();

    const historicoDelegado = todoHistorico.filter(h => {
      const dir = String(h.diretorAprovador || h.diretor_aprovador || '').toLowerCase().trim();
      return (nomeDelegado && dir.includes(nomeDelegado)) || (userDelegado && dir.includes(userDelegado));
    });

    const metricas = delegado ? await this.calcularMetricasAprovador(delegado) : null;

    return {
      isMaster: false,
      relatorioGeral: false,
      delegado: delegado ? {
        id: delegado.id,
        nome: delegado.nome,
        username: delegado.username,
        ativo: delegado.ativo !== false,
        valor_minimo: Number(delegado.valor_minimo || 5000),
        valor_maximo: delegado.valor_maximo ? Number(delegado.valor_maximo) : null,
        limite_mensal: Number(delegado.limite_mensal || 50000),
        assinatura: delegado.assinatura || null,
        tem_senha: Boolean(delegado.senha_aprovacao_hash),
        tem_assinatura: Boolean(delegado.assinatura),
        ...metricas
      } : null,
      historico: historicoDelegado
    };
  }
}

export default new DiretoriaService();
