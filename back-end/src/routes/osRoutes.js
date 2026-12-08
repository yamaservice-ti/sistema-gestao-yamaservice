import express from 'express';
import getDb from '../config/database.js';
import { getJsonData, saveJsonData } from '../services/jsonDbService.js';
import notificationService from '../services/notificationService.js';
import { parseMonetaryValue } from '../utils/currency.js';
import { parseOdometroNumero, validarSaltoAbsurdoOdometro, normalizarIdentificadorFrota, buscarVeiculoPorPlacaNormalizada } from '../utils/odometroHelper.js';
import { localizarGeradoresDaOS } from '../utils/geradorHelper.js';

const router = express.Router();

// ============================================================
// HELPERS
// ============================================================

function isoToSql(isoStr) {
  if (!isoStr) return null;
  return isoStr.slice(0, 19).replace('T', ' ');
}

export function normalizarSetor(setor) {
  if (!setor) return null;
  const s = String(setor).trim().toUpperCase();
  if (s === 'MECÂNICA' || s === 'MECANICA') return 'MECANICA';
  if (s === 'SERRALHERIA' || s === 'SERRALHEIRO') return 'SERRALHEIRO';
  if (s === 'MEATLURGICA' || s === 'METALURGICA') return 'METALURGICA';
  return s;
}

// Migração e unificação de setores no banco de dados MariaDB
(async () => {
  try {
    const db = await getDb();
    await db.run("UPDATE ordens_servico SET setor = 'MECANICA' WHERE setor = 'MECÂNICA'");
    await db.run("UPDATE ordens_servico SET setor = 'SERRALHEIRO' WHERE setor = 'SERRALHERIA'");
    await db.run("UPDATE ordens_servico SET setor = 'METALURGICA' WHERE setor = 'MEATLURGICA'");
    console.log('[MIGRATION] Setores padronizados com sucesso no banco (MECANICA, SERRALHEIRO, METALURGICA).');
  } catch (err) {
    console.warn('[AVISO] Padronização de setores pendente ou banco em inicialização:', err.message);
  }
})();

async function obterMapProdutos(db) {
  try {
    const produtos = await db.all(`SELECT codigo, descricao, valor_unitario FROM produtos_omie`);
    const prodMap = new Map();
    produtos.forEach(p => {
      if (p.codigo) prodMap.set(p.codigo.trim().toUpperCase(), parseFloat(p.valor_unitario) || 0);
      if (p.descricao) prodMap.set(p.descricao.trim().toUpperCase(), parseFloat(p.valor_unitario) || 0);
    });
    return prodMap;
  } catch (e) {
    console.error('Erro ao carregar mapa de produtos:', e);
    return new Map();
  }
}

function enriquecerConsumiveisComPreco(consumiveis, prodMap) {
  if (!consumiveis || !Array.isArray(consumiveis)) return [];
  return consumiveis.map(c => {
    let vUnit = parseFloat(c.valor_unitario) || 0;
    if (!vUnit && prodMap) {
      const cod = (c.codigo || '').trim().toUpperCase();
      const desc = (c.descricao || '').trim().toUpperCase();
      vUnit = prodMap.get(cod) || prodMap.get(desc) || 0;
    }
    return {
      ...c,
      valor_unitario: vUnit
    };
  });
}


async function saveTurnos(db, osId, servicosExecutados) {
  if (!servicosExecutados || !Array.isArray(servicosExecutados)) return;

  try {
    await db.run(`DELETE FROM os_equipe WHERE turno_id IN (SELECT id FROM os_turnos WHERE os_id = ?)`, [osId]);
    await db.run(`DELETE FROM os_pecas_utilizadas WHERE turno_id IN (SELECT id FROM os_turnos WHERE os_id = ?)`, [osId]);
    await db.run(`DELETE FROM os_veiculos_utilizados WHERE turno_id IN (SELECT id FROM os_turnos WHERE os_id = ?)`, [osId]);
    await db.run(`DELETE FROM os_turnos WHERE os_id = ?`, [osId]);
  } catch (errDel) {
    console.warn('[AVISO] Falha ao limpar turnos anteriores:', errDel.message);
  }

  for (const turno of servicosExecutados) {
    const turnoId = Date.now().toString() + Math.floor(Math.random() * 10000).toString();

    await db.run(`
      INSERT INTO os_turnos (id, os_id, data_apontamento, hora_inicio, hora_fim1, hora_inicio2, hora_fim, descricao_servico, is_saved)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      turnoId, osId, turno.data || null, turno.horaInicio || null, turno.horaFim1 || null, turno.horaInicio2 || null, turno.horaFim || null, turno.descricao || null, turno.isSaved ? 1 : 0
    ]);

    if (turno.maoDeObra && Array.isArray(turno.maoDeObra)) {
      for (const m of turno.maoDeObra) {
        if (!m.nome && !m.matricula) continue;
        const mId = Date.now().toString() + Math.floor(Math.random() * 10000).toString();
        await db.run(`INSERT INTO os_equipe (id, turno_id, matricula, nome, funcao, horas) VALUES (?, ?, ?, ?, ?, ?)`,
          [mId, turnoId, m.matricula || null, m.nome || null, m.funcao || null, parseFloat(m.horas) || 0]
        );
      }
    }

    if (turno.pecasUtilizadas && Array.isArray(turno.pecasUtilizadas)) {
      for (const p of turno.pecasUtilizadas) {
        if (!p.codigo && !p.descricao) continue;
        const pId = Date.now().toString() + Math.floor(Math.random() * 10000).toString();
        await db.run(`INSERT INTO os_pecas_utilizadas (id, turno_id, codigo, descricao, quantidade) VALUES (?, ?, ?, ?, ?)`,
          [pId, turnoId, p.codigo || null, p.descricao || null, parseFloat(p.quantidade) || 0]
        );
      }
    }

    if (turno.veiculosUtilizados && Array.isArray(turno.veiculosUtilizados)) {
      for (const v of turno.veiculosUtilizados) {
        if (!v.placa) continue;
        const vId = Date.now().toString() + Math.floor(Math.random() * 10000).toString();
        const kmIniVal = parseOdometroNumero(v.kmInicial);
        const kmFimVal = parseOdometroNumero(v.kmFinal);
        const kmTotVal = parseOdometroNumero(v.km, true) ?? 0;
        await db.run(`INSERT INTO os_veiculos_utilizados (id, turno_id, placa, km_inicial, km_final, km_total) VALUES (?, ?, ?, ?, ?, ?)`,
          [vId, turnoId, v.placa || null, kmIniVal, kmFimVal, kmTotVal]
        );
      }
    }
  }
}

// ============================================================
// GET /os — Listar todas as Ordens de Serviço
// ============================================================
router.get('/os', async (req, res) => {
  try {
    const db = await getDb();
    const rows = await db.all(`SELECT * FROM ordens_servico ORDER BY data_criacao DESC`);

    const turnos = await db.all(`SELECT * FROM os_turnos`);
    const equipe = await db.all(`SELECT * FROM os_equipe`);
    const pecas = await db.all(`SELECT * FROM os_pecas_utilizadas`);
    const veiculos = await db.all(`SELECT * FROM os_veiculos_utilizados`);
    const prodMap = await obterMapProdutos(db);

    const result = rows.map(row => {
      let dados = {};
      try { dados = JSON.parse(row.dados_json || '{}'); } catch { /* ignore */ }

      const osTurnos = turnos.filter(t => t.os_id === row.id).map(t => {
        return {
          data: t.data_apontamento,
          horaInicio: t.hora_inicio,
          horaFim1: t.hora_fim1,
          horaInicio2: t.hora_inicio2,
          horaFim: t.hora_fim,
          descricao: t.descricao_servico,
          isSaved: Boolean(t.is_saved),
          maoDeObra: equipe.filter(e => e.turno_id === t.id).map(e => ({
            matricula: e.matricula, nome: e.nome, funcao: e.funcao, horas: e.horas
          })),
          pecasUtilizadas: pecas.filter(p => p.turno_id === t.id).map(p => {
            const cod = (p.codigo || '').trim().toUpperCase();
            const desc = (p.descricao || '').trim().toUpperCase();
            const vUnit = prodMap.get(cod) || prodMap.get(desc) || 0;
            return {
              codigo: p.codigo,
              descricao: p.descricao,
              quantidade: p.quantidade,
              valor_unitario: vUnit
            };
          }),
          veiculosUtilizados: veiculos.filter(v => v.turno_id === t.id).map(v => ({
            placa: v.placa, kmInicial: v.km_inicial, kmFinal: v.km_final, km: v.km_total
          }))
        };
      });

      let consumiveisTratados = enriquecerConsumiveisComPreco(dados.consumiveis, prodMap);

      const turnosFinais = dados.servicosExecutados && Array.isArray(dados.servicosExecutados) && dados.servicosExecutados.length > 0
        ? dados.servicosExecutados
        : (osTurnos.length > 0 ? osTurnos : []);

      // Fallback e Enriquecimento: se consumiveis está vazio mas existem peças nos turnos
      if ((!consumiveisTratados || consumiveisTratados.length === 0) && turnosFinais.length > 0) {
        const extraidos = [];
        turnosFinais.forEach(t => {
          (t.pecasUtilizadas || []).forEach(p => {
            if (p.descricao || p.codigo) {
              const cod = (p.codigo || '').trim().toUpperCase();
              const desc = (p.descricao || '').trim().toUpperCase();
              const vUnit = parseFloat(p.valor_unitario) || prodMap.get(cod) || prodMap.get(desc) || 0;
              const existente = extraidos.find(x => (p.codigo && x.codigo === p.codigo) || (p.descricao && x.descricao === p.descricao));
              if (existente) {
                existente.quantidade += (parseFloat(p.quantidade) || 0);
                if (p.fotoNota && !existente.fotoNota) existente.fotoNota = p.fotoNota;
              } else {
                extraidos.push({
                  data: t.data || '',
                  codigo: p.codigo || (p.tipo === 'EXTERNA' ? 'EXTERNO' : ''),
                  descricao: p.descricao || '',
                  quantidade: parseFloat(p.quantidade) || 0,
                  valor_unitario: vUnit,
                  tipo: p.tipo || (p.codigo === 'EXTERNO' ? 'EXTERNA' : 'ESTOQUE'),
                  fotoNota: p.fotoNota || ''
                });
              }
            }
          });
        });
        if (extraidos.length > 0) {
          consumiveisTratados = extraidos;
        }
      }

      // Sincronização inversa: se turnosFinais tem apenas 1 turno e suas pecasUtilizadas estão vazias, mas consumiveisTratados tem itens, popula o turno
      const totalPecasEmTurnos = turnosFinais.reduce((acc, t) => acc + (t.pecasUtilizadas || []).length, 0);
      if (totalPecasEmTurnos === 0 && consumiveisTratados && consumiveisTratados.length > 0 && turnosFinais.length > 0) {
        turnosFinais[0].pecasUtilizadas = consumiveisTratados.map(c => ({
          codigo: c.codigo || '',
          descricao: c.descricao || '',
          quantidade: parseFloat(c.quantidade) || 1,
          unidade: c.unidade || 'UN',
          valor_unitario: parseFloat(c.valor_unitario) || 0,
          tipo: c.tipo || (c.codigo === 'EXTERNO' ? 'EXTERNA' : 'ESTOQUE'),
          fotoNota: c.fotoNota || ''
        }));
      }

      const dataFormatadaFallback = row.data_criacao ? new Date(row.data_criacao).toISOString().slice(0, 10) : '';
      const horaFormatadaFallback = row.data_criacao ? new Date(row.data_criacao).toISOString().slice(11, 16) : '';
      const descricaoSincronizada = dados.descricaoProblema || dados.descricao || row.descricao || '';

      return {
        id: row.id,
        codigo: row.numero_os,
        situacao: row.situacao,
        tipo: row.tipo,
        setor: normalizarSetor(row.setor || dados.setor),
        centroCusto: row.centro_custo,
        requisitante: row.requisitante,
        tecnicoResponsavel: row.tecnico,
        prioridade: row.prioridade,
        complexidade: row.complexidade,
        valorEstimado: row.valor_estimado,
        motivo: row.motivo || dados.motivo,
        observacao: row.observacao || dados.observacao,
        resultado: row.resultado || dados.resultado,
        prazo: row.prazo || dados.prazo,
        isEmergencia: Boolean(row.is_emergencia || dados.isEmergencia),
        dataCriacao: row.data_criacao,
        ...dados,
        descricao: descricaoSincronizada,
        descricaoProblema: descricaoSincronizada,
        data: dados.data || dataFormatadaFallback,
        hora: dados.hora || horaFormatadaFallback,
        consumiveis: consumiveisTratados,
        servicosExecutados: turnosFinais
      };
    });

    res.json(result);
  } catch (error) {
    res.status(500).json({ message: 'Erro ao ler ordens de serviço', error: error.message });
  }
});

// ============================================================
// GET /os/proximo-codigo — Calcular próximo código da OS do mês
// ============================================================
router.get('/os/proximo-codigo', async (req, res) => {
  try {
    const db = await getDb();
    const dataReq = req.query.data || new Date().toISOString().split('T')[0];
    const [ano, mes] = dataReq.split('-');
    const sufixo = `${mes}${ano.slice(-2)}`;

    const rows = await db.all(
      `SELECT numero_os FROM ordens_servico WHERE numero_os LIKE ?`,
      [`%-${sufixo}`]
    );

    let proximoNumero = 1;
    if (rows.length > 0) {
      const numeros = rows.map(r => {
        const numStr = (r.numero_os || '').replace(/^#/, '').split('-')[0];
        return parseInt(numStr, 10) || 0;
      });
      proximoNumero = Math.max(...numeros) + 1;
    }

    const proximoCodigo = `${proximoNumero.toString().padStart(2, '0')}-${sufixo}`;
    res.json({ proximoCodigo });
  } catch (error) {
    res.status(500).json({ message: 'Erro ao calcular próximo código', error: error.message });
  }
});

// ============================================================
// POST /os — Criar nova Ordem de Serviço
// ============================================================
router.post('/os', async (req, res) => {
  try {
    const db = await getDb();

    // === TRAVA ANTI-DUPLICAÇÃO ===
    // Evita submissão idêntica acidental (duplo clique) nos últimos 10 segundos
    const requisitanteDuplicidade = req.body.requisitante ? String(req.body.requisitante).trim() : null;
    const setorDuplicidade = req.body.setor ? String(req.body.setor).trim() : null;
    const centroCustoDuplicidade = req.body.centroCusto ? String(req.body.centroCusto).trim().toUpperCase() : '';
    const descricaoDuplicidade = req.body.descricao ? String(req.body.descricao).trim() : null;

    try {
      if (requisitanteDuplicidade && setorDuplicidade && descricaoDuplicidade) {
        // Reduzido para 10 segundos para barrar apenas duplo clique sem bloquear ordens sucessivas em lote
        const limiteTempo = new Date(Date.now() - 10 * 1000).toISOString().replace('T', ' ').slice(0, 19);
        const sqlDuplicidade = `
          SELECT * FROM ordens_servico 
          WHERE requisitante = ? 
            AND setor = ? 
            AND UPPER(TRIM(COALESCE(centro_custo, ''))) = ?
            AND descricao = ? 
            AND data_criacao >= ?
        `;
        const dup = await db.get(sqlDuplicidade, [
          requisitanteDuplicidade,
          setorDuplicidade,
          centroCustoDuplicidade,
          descricaoDuplicidade,
          limiteTempo
        ]);
        if (dup) {
          let dupOsCompleta = {};
          try { dupOsCompleta = JSON.parse(dup.dados_json); } catch { /* erro ignorado */ }
          console.log(`[ANTI-DUPLICAÇÃO] Duplo clique prevenido para Centro de Custo: ${centroCustoDuplicidade || '(sem centro)'}`);
          return res.status(200).json({
            message: 'Ordem de Serviço já cadastrada (duplo clique prevenido)',
            isDuplicataBloqueada: true,
            os: { id: dup.id, codigo: dup.numero_os, ...dupOsCompleta }
          });
        }
      }
    } catch (dupErr) {
      console.warn('Aviso ao verificar duplicidade (ignorado para não travar cadastro):', dupErr.message);
    }
    // === FIM TRAVA ANTI-DUPLICAÇÃO ===

    let situacaoInicial = req.body.situacao;
    if (typeof situacaoInicial === 'string') {
      situacaoInicial = situacaoInicial.trim().replace(/\s+/g, '_');
    }

    const STATUS_VALIDOS = [
      'EMERGENCIA_CHEFE_SETOR', 'AGUARDANDO_CHEFE_SETOR', 'AGUARDANDO_GERENTE_SERVICOS',
      'AGUARDANDO_DIRETORIA', 'ATRIBUIDO_TECNICO', 'AGUARDANDO_ALMOXARIFADO',
      'PECAS_ENTREGUES', 'EM_ANDAMENTO', 'AGUARDANDO_INSUMO',
      'CONCLUIDO', 'CANCELADO', 'REJEITADO_DIRETORIA'
    ];

    if (!situacaoInicial || !STATUS_VALIDOS.includes(situacaoInicial)) {
      if (req.body.isEmergencia) {
        situacaoInicial = 'EMERGENCIA_CHEFE_SETOR';
      } else if (req.body.tipo === 'INVESTIMENTO' && parseMonetaryValue(req.body.valorEstimado) > 5000) {
        situacaoInicial = 'AGUARDANDO_DIRETORIA';
      } else if (req.body.tipo === 'INVESTIMENTO' && parseMonetaryValue(req.body.valorEstimado) > 1000) {
        situacaoInicial = 'AGUARDANDO_GERENTE_SERVICOS';
      } else {
        situacaoInicial = 'AGUARDANDO_CHEFE_SETOR';
      }
    }

    let finalCodigo = req.body.codigo ? String(req.body.codigo).replace(/^#/, '').trim() : '';
    let inseridoSucesso = false;
    let tentativas = 0;
    const maxTentativas = 10;
    let osCompleta = null;

    while (!inseridoSucesso && tentativas < maxTentativas) {
      if (!finalCodigo || tentativas > 0) {
        const dataReq = req.body.data || new Date().toISOString().split('T')[0];
        const [ano, mes] = dataReq.split('-');
        const sufixo = `${mes}${ano.slice(-2)}`;
        const rows = await db.all(`SELECT numero_os FROM ordens_servico WHERE numero_os LIKE ?`, [`%-${sufixo}`]);
        let proximoNumero = 1;
        if (rows.length > 0) {
          const numeros = rows.map(r => parseInt((r.numero_os || '').replace(/^#/, '').split('-')[0], 10) || 0);
          proximoNumero = Math.max(...numeros) + 1 + tentativas;
        }
        finalCodigo = `${proximoNumero.toString().padStart(2, '0')}-${sufixo}`;
      }

      const valorEstimado = parseMonetaryValue(req.body.valorEstimado) ||
        (req.body.itensCarrinho ? req.body.itensCarrinho.reduce((acc, i) => acc + (parseMonetaryValue(i.quantidade) * parseMonetaryValue(i.valor_unitario)), 0) : 0);

      const id = Date.now().toString() + Math.floor(Math.random() * 10000).toString();
      const dataCriacao = new Date().toISOString();

      const setorCanonico = normalizarSetor(req.body.setor);
      osCompleta = {
        id,
        dataCriacao,
        ...req.body,
        setor: setorCanonico,
        codigo: finalCodigo,
        situacao: situacaoInicial,
        valorEstimado: valorEstimado || 0
      };

      const osParaJson = { ...osCompleta };
      const dadosJson = JSON.stringify(osParaJson);

      try {
        const queryInsert = `INSERT INTO ordens_servico 
          (id, numero_os, situacao, tipo, setor, centro_custo, requisitante, tecnico, prioridade, complexidade, valor_estimado, data_criacao, dados_json, descricao, motivo, observacao, resultado, prazo, is_emergencia)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
        const params = [
          id,
          finalCodigo,
          situacaoInicial || null,
          req.body.tipo || null,
          setorCanonico || null,
          req.body.centroCusto || null,
          req.body.requisitante || null,
          req.body.tecnicoResponsavel || null,
          req.body.prioridade || null,
          req.body.complexidade || null,
          valorEstimado || 0,
          isoToSql(dataCriacao),
          dadosJson,
          req.body.descricao || null,
          req.body.motivo || null,
          req.body.observacao || null,
          req.body.resultado || null,
          req.body.prazo || null,
          req.body.isEmergencia ? 1 : 0
        ];

        await db.run(queryInsert, params);
        await saveTurnos(db, id, req.body.servicosExecutados);

        inseridoSucesso = true;
      } catch (err) {
        const isDuplicate =
          (err.message && (err.message.includes('UNIQUE constraint') || err.message.includes('Duplicate entry') || err.message.includes('ER_DUP_ENTRY'))) ||
          err.code === 'ER_DUP_ENTRY' ||
          err.errno === 1062;

        if (isDuplicate) {
          console.warn(`Código de OS conflitante (${finalCodigo}). Tentando recalcular próximo... (tentativa ${tentativas + 1})`);
          finalCodigo = null;
          tentativas++;
        } else {
          console.error('Erro real ao inserir OS:', err);
          throw err;
        }
      }
    }

    if (!inseridoSucesso) {
      throw new Error('Falha contínua ao gerar o código único da O.S. Tente novamente mais tarde.');
    }

    try {
      if (req.app && req.app.get('io')) {
        notificationService.notificarMudancaStatus(req.app.get('io'), {
          tipo: 'os',
          id: osCompleta.id,
          novoStatus: osCompleta.situacao,
          mensagem: `Nova OS gerada: ${osCompleta.codigo} - ${osCompleta.situacao}`
        });
      }
    } catch (socketErr) {
      console.warn('Aviso ao emitir socket de OS:', socketErr.message);
    }

    res.status(201).json({
      message: 'Ordem de Serviço salva com sucesso',
      os: osCompleta
    });
  } catch (error) {
    console.error('Erro global ao salvar OS:', error);
    res.status(500).json({ message: 'Erro ao salvar Ordem de Serviço', error: error.message });
  }
});

// ============================================================
// PUT /os/:codigo — Atualizar Ordem de Serviço
// ============================================================
router.put('/os/:codigo', async (req, res) => {
  try {
    const db = await getDb();
    const { codigo } = req.params;
    const updates = req.body;

    if (updates.situacao && typeof updates.situacao === 'string') {
      updates.situacao = updates.situacao.trim().replace(/\s+/g, '_');
    }

    if (updates.valorEstimado !== undefined) {
      updates.valorEstimado = parseMonetaryValue(updates.valorEstimado);
    }


    const codigoDecodificado = decodeURIComponent(codigo).trim();

    const row = await db.get(
      `SELECT * FROM ordens_servico WHERE UPPER(numero_os) = UPPER(?) OR id = ?`,
      [codigoDecodificado, codigoDecodificado]
    );

    if (!row) {
      return res.status(404).json({ message: `Ordem de Serviço ${codigo} não encontrada.` });
    }

    let dadosAntigos = {};
    try { dadosAntigos = JSON.parse(row.dados_json || '{}'); } catch { /* ignore */ }

    const catAlvoReq = updates.categoriaAlvoOS !== undefined ? updates.categoriaAlvoOS : dadosAntigos.categoriaAlvoOS;
    const isFrotaReq = updates.isFrotaPropria !== undefined ? updates.isFrotaPropria : dadosAntigos.isFrotaPropria;
    const isAlvoOutrosReq = catAlvoReq === 'OUTROS' || isFrotaReq === false;

    // === Trava Global Anti-Retrocesso e Validação de Salto / Dígitos Repetidos na Conclusão ===
    const veiculosNoDiarioReq = (updates.servicosExecutados || []).reduce((acc, s) => {
      if (s.veiculosUtilizados && Array.isArray(s.veiculosUtilizados)) {
        acc.push(...s.veiculosUtilizados);
      }
      return acc;
    }, []);
    const todosVeiculosNaOSReq = [...(updates.veiculos || []), ...veiculosNoDiarioReq];
    const placaCCReq = (updates.centroCusto || row.centro_custo || '').trim().toUpperCase();
    const placaCCReqNorm = normalizarIdentificadorFrota(placaCCReq);
    if (!isAlvoOutrosReq && placaCCReqNorm && !todosVeiculosNaOSReq.some(v => normalizarIdentificadorFrota(v.placa) === placaCCReqNorm)) {
      todosVeiculosNaOSReq.push({
        placa: placaCCReq,
        kmFinal: updates.kmManutencao || updates.kmRodado || '',
        confirmarSalto: updates.confirmarSalto
      });
    }

    const estaConcluindoOS = updates.situacao === 'CONCLUIDO';
    const confirmarSaltoGlobal = Boolean(updates.confirmarSalto);

    for (const vOs of todosVeiculosNaOSReq) {
      if (!vOs.placa) continue;
      const kmIniInput = parseOdometroNumero(vOs.kmInicial);
      const kmFimInput = parseOdometroNumero(vOs.kmFinal);
      const kmInput = kmFimInput || parseOdometroNumero(updates.kmManutencao || updates.kmRodado) || kmIniInput || 0;

      const vRow = await buscarVeiculoPorPlacaNormalizada(db, vOs.placa);
      if (vRow) {
        let dadosVeiculo = {};
        try { dadosVeiculo = JSON.parse(vRow.dados_json || '{}'); } catch { /* ignore */ }

        const statusVeic = String(vRow.status || dadosVeiculo.status || 'Ativo').trim().toUpperCase();
        if (statusVeic !== 'ATIVO') {
          continue;
        }

        if (estaConcluindoOS && kmInput > 0) {
          const parteInteira = String(Math.floor(Math.abs(kmInput)));
          if (parteInteira.length >= 5 && /^(\d)\1+$/.test(parteInteira)) {
            return res.status(400).json({
              message: `Valor inválido para ${vOs.placa} (${kmInput.toLocaleString('pt-BR')}): não é permitido informar sequência de dígitos repetidos (ex: 222.222). Informe a leitura real do painel.`
            });
          }
          if (kmIniInput !== null && kmFimInput !== null && kmFimInput < kmIniInput) {
            return res.status(400).json({
              message: `O KM/Horímetro Final (${kmFimInput.toLocaleString('pt-BR')}) do veículo ${vOs.placa} não pode ser menor que o Inicial (${kmIniInput.toLocaleString('pt-BR')}).`
            });
          }
        }

        const kmAtualBd = parseOdometroNumero(dadosVeiculo.kmAtual) || 0;
        const isMaqFrota = dadosVeiculo.tipoEquipamento === 'MAQUINA' || String(dadosVeiculo.tipoMedicao || '').toUpperCase().includes('HORA') || normalizarIdentificadorFrota(vRow.placa).startsWith('TRA');

        if (estaConcluindoOS && kmInput > 0) {
          const checkSalto = validarSaltoAbsurdoOdometro(kmInput, kmAtualBd, isMaqFrota);
          const saltoConfirmadoItem = confirmarSaltoGlobal || Boolean(vOs.confirmarSalto);
          if (checkSalto.bloqueado && !saltoConfirmadoItem) {
            return res.status(400).json({
              message: `[${vRow.placa}] ${checkSalto.mensagem}`,
              alertaSalto: true,
              placa: vRow.placa
            });
          }
        }

        if (kmInput > 0 && kmAtualBd > 0 && kmInput < kmAtualBd) {
          const diferenca = kmAtualBd - kmInput;
          console.log(`[FROTA] O.S. com KM retroativo para placa ${vOs.placa} (OS: ${kmInput}, Frota Atual: ${kmAtualBd}, Dif: ${diferenca} km). O odômetro atual da frota permanece preservado em ${kmAtualBd} km.`);
        }
      } else if (!isAlvoOutrosReq) {
        // Verifica se é gerador (com busca normalizada por código GGE, nome ou granja)
        const gRows = await localizarGeradoresDaOS(db, { centroCusto: vOs.placa }, [vOs.placa]);
        const gRow = gRows.length > 0 ? gRows[0] : null;
        if (gRow) {
          let dadosGerador = {};
          try { dadosGerador = JSON.parse(gRow.dados_json || '{}'); } catch { /* ignore */ }
          const statusGer = String(gRow.status || dadosGerador.status || 'Ativo').trim().toUpperCase();
          if (statusGer !== 'ATIVO') {
            continue;
          }

          const hAtualBd = parseOdometroNumero(dadosGerador.horimetroAtual) || 0;
          const hInput = kmInput;

          if (estaConcluindoOS && hInput > 0) {
            const parteInteiraG = String(Math.floor(Math.abs(hInput)));
            if (parteInteiraG.length >= 5 && /^(\d)\1+$/.test(parteInteiraG)) {
              return res.status(400).json({
                message: `Valor inválido para ${gRow.codigo || gRow.nome} (${hInput.toLocaleString('pt-BR')}): não é permitido informar sequência de dígitos repetidos.`
              });
            }
            const checkSaltoG = validarSaltoAbsurdoOdometro(hInput, hAtualBd, true);
            const saltoConfirmadoItem = confirmarSaltoGlobal || Boolean(vOs.confirmarSalto);
            if (checkSaltoG.bloqueado && !saltoConfirmadoItem) {
              return res.status(400).json({
                message: `[${gRow.codigo || gRow.nome}] ${checkSaltoG.mensagem}`,
                alertaSalto: true,
                placa: gRow.codigo || gRow.nome
              });
            }
          }

          if (hInput > 0 && hAtualBd > 0 && hInput < hAtualBd) {
            const diferenca = hAtualBd - hInput;
            console.log(`[GERADORES] O.S. com horímetro retroativo para ${vOs.placa} (OS: ${hInput}, Frota Atual: ${hAtualBd}, Dif: ${diferenca} h). O horímetro atual permanece preservado em ${hAtualBd} h.`);
          }
        }
      }
    }

    const prodMap = await obterMapProdutos(db);
    const consumiveisAtualizados = enriquecerConsumiveisComPreco(updates.consumiveis || dadosAntigos.consumiveis, prodMap);

    // === Sistema de Auditoria / Histórico de Edições com Diff ===
    const historico = dadosAntigos.historicoEdicoes || [];

    // Regra de Ouro: Auditoria só deve ser gerada se a O.S. já estava FINALIZADA (CONCLUIDO/CANCELADO)
    // E foi desbloqueada com autorização administrativa (editorResponsavel).
    // O preenchimento inicial (seja em andamento ou primeira conclusão) é o ciclo normal e não gera log de auditoria.
    const sitAntigaNorm = (row.situacao || dadosAntigos.situacao || '').trim().replace(/\s+/g, '_').toUpperCase();
    const osJaEstavaFinalizada = sitAntigaNorm === 'CONCLUIDO' || sitAntigaNorm === 'CANCELADO';

    if (osJaEstavaFinalizada && updates.editorResponsavel) {
      const alteracoes = [];
      const camposIgnorados = ['editorResponsavel', 'motivoEdicao', 'historicoEdicoes'];

      // Montamos um objeto consolidado do que seria o novo estado para comparar
      const novoEstadoCalculado = { ...updates, consumiveis: consumiveisAtualizados };

      for (const key in novoEstadoCalculado) {
        if (camposIgnorados.includes(key)) continue;

        const valAntigo = dadosAntigos[key];
        const valNovo = novoEstadoCalculado[key];

        // Comparação robusta para strings, números, arrays e objetos
        const strAntigo = JSON.stringify(valAntigo !== undefined ? valAntigo : null);
        const strNovo = JSON.stringify(valNovo !== undefined ? valNovo : null);

        if (strAntigo !== strNovo) {
          alteracoes.push({
            campo: key,
            de: valAntigo,
            para: valNovo
          });
        }
      }

      if (alteracoes.length > 0 || (updates.motivoEdicao && updates.motivoEdicao.trim())) {
        historico.push({
          data: new Date().toISOString(),
          editor: updates.editorResponsavel,
          motivo: updates.motivoEdicao || 'Edição administrativa pós-fechamento',
          alteracoes: alteracoes.length > 0 ? alteracoes : null
        });
      }
    }

    const agora = new Date().toISOString();

    const descricaoNovaSincronizada = updates.descricaoProblema !== undefined
      ? updates.descricaoProblema
      : (updates.descricao !== undefined ? updates.descricao : (dadosAntigos.descricaoProblema || dadosAntigos.descricao || row.descricao));

    const osAtualizada = {
      ...dadosAntigos,
      ...updates,
      descricao: descricaoNovaSincronizada,
      descricaoProblema: descricaoNovaSincronizada,
      consumiveis: consumiveisAtualizados,
      historicoEdicoes: historico,
      dataHoraPreenchimentoSistema: agora
    };

    // Trava de Fechamento: Se a situação mudar para CONCLUIDO agora, carimba a data de fechamento
    if (osAtualizada.situacao === 'CONCLUIDO' && dadosAntigos.situacao !== 'CONCLUIDO') {
      osAtualizada.dataHoraFechamentoOficial = agora;
    } else if (osAtualizada.situacao === 'CONCLUIDO' && dadosAntigos.situacao === 'CONCLUIDO') {
      osAtualizada.dataHoraFechamentoOficial = dadosAntigos.dataHoraFechamentoOficial || agora;
    }

    // Limpar campos temporários de edição para não inflar o JSON
    delete osAtualizada.editorResponsavel;
    delete osAtualizada.motivoEdicao;

    if (osAtualizada.setor) {
      osAtualizada.setor = normalizarSetor(osAtualizada.setor);
    }

    const osParaJson = { ...osAtualizada };
    const dadosJson = JSON.stringify(osParaJson);

    await db.run(
      `UPDATE ordens_servico 
       SET situacao = ?, tipo = ?, setor = ?, centro_custo = ?, requisitante = ?, tecnico = ?,
           prioridade = ?, complexidade = ?, valor_estimado = ?, atualizado_em = ?, dados_json = ?,
           descricao = ?, motivo = ?, observacao = ?, resultado = ?, prazo = ?, is_emergencia = ?
       WHERE id = ?`,
      [
        osAtualizada.situacao || row.situacao,
        osAtualizada.tipo || row.tipo,
        normalizarSetor(osAtualizada.setor || row.setor),
        osAtualizada.centroCusto || row.centro_custo,
        osAtualizada.requisitante || row.requisitante,
        osAtualizada.tecnicoResponsavel || row.tecnico,
        osAtualizada.prioridade || row.prioridade,
        osAtualizada.complexidade || row.complexidade,
        osAtualizada.valorEstimado !== undefined ? osAtualizada.valorEstimado : row.valor_estimado,
        isoToSql(agora),
        dadosJson,
        osAtualizada.descricao || row.descricao,
        osAtualizada.motivo || row.motivo,
        osAtualizada.observacao || row.observacao,
        osAtualizada.resultado || row.resultado,
        osAtualizada.prazo || row.prazo,
        osAtualizada.isEmergencia ? 1 : 0,
        row.id
      ]
    );

    await saveTurnos(db, row.id, osAtualizada.servicosExecutados);

    // === Automação de Frota: atualizar KM quando OS é CONCLUIDA ===
    const veiculosNoDiario = (osAtualizada.servicosExecutados || []).reduce((acc, s) => {
      if (s.veiculosUtilizados && Array.isArray(s.veiculosUtilizados)) {
        acc.push(...s.veiculosUtilizados);
      }
      return acc;
    }, []);
    const todosVeiculosNaOS = [...(osAtualizada.veiculos || []), ...veiculosNoDiario];

    // Fallback: se o centroCusto/placaVeiculo não estiver no array de veículos (e não for alvo externo/outros), adiciona para não perder a automação
    const isAlvoOutrosFinal = osAtualizada.categoriaAlvoOS === 'OUTROS' || osAtualizada.isFrotaPropria === false;
    const placaCentroCusto = (osAtualizada.centroCusto || osAtualizada.placaVeiculo || '').trim().toUpperCase();
    const placaCentroCustoNorm = normalizarIdentificadorFrota(placaCentroCusto);
    if (!isAlvoOutrosFinal && placaCentroCustoNorm && !todosVeiculosNaOS.some(v => normalizarIdentificadorFrota(v.placa) === placaCentroCustoNorm)) {
      todosVeiculosNaOS.push({
        placa: placaCentroCusto,
        kmFinal: osAtualizada.kmManutencao || osAtualizada.kmRodado || '',
        trocouOleo: osAtualizada.trocouOleo,
        fezRevisao: osAtualizada.fezRevisao
      });
    }

    const strDescricao = (osAtualizada.descricao || '').toUpperCase();
    const strDescricaoServ = (osAtualizada.descricaoServico || '').toUpperCase();
    const strServicos = (osAtualizada.servicosExecutados || []).map(s => (s.descricao || '').toUpperCase()).join(' ');
    const textoParaBusca = `${strDescricao} ${strDescricaoServ} ${strServicos}`;
    const trocouOleoTexto = textoParaBusca.includes('TROCA DE ÓLEO') || textoParaBusca.includes('TROCA DE OLEO') || textoParaBusca.includes('TROCOU OLEO') || textoParaBusca.includes('TROCA OLEO') || textoParaBusca.includes('TROCA ÓLEO');
    const fezRevisaoTexto = textoParaBusca.includes('REVISÃO') || textoParaBusca.includes('REVISAO');

    if (osAtualizada.situacao === 'CONCLUIDO' && todosVeiculosNaOS.length > 0) {
      try {
        for (const vOs of todosVeiculosNaOS) {
          if (!vOs.placa) continue;
          const vRow = await buscarVeiculoPorPlacaNormalizada(db, vOs.placa);
          if (!vRow) continue;

          let dadosVeiculo = {};
          try { dadosVeiculo = JSON.parse(vRow.dados_json || '{}'); } catch { /* ignore */ }

          // Só atualiza frota_veiculos se o equipamento estiver Ativo (ausência de status em legado = Ativo)
          const statusVeic = String(vRow.status || dadosVeiculo.status || 'Ativo').trim().toUpperCase();
          if (statusVeic !== 'ATIVO') continue;

          const kmRegistro = parseOdometroNumero(vOs.kmFinal || osAtualizada.kmManutencao || osAtualizada.kmRodado || vOs.kmInicial) || 0;
          const parteInteiraKm = kmRegistro > 0 ? String(Math.floor(Math.abs(kmRegistro))) : '';
          const ehSequenciaRepetida = parteInteiraKm.length >= 5 && /^(\d)\1+$/.test(parteInteiraKm);
          const kmAtualExistente = parseOdometroNumero(dadosVeiculo.kmAtual) || 0;
          const isMaqFrota = dadosVeiculo.tipoEquipamento === 'MAQUINA' || String(dadosVeiculo.tipoMedicao || '').toUpperCase().includes('HORA') || normalizarIdentificadorFrota(vRow.placa).startsWith('TRA');
          
          const saltoCheck = validarSaltoAbsurdoOdometro(kmRegistro, kmAtualExistente, isMaqFrota);
          const ehSaltoExagerado = saltoCheck.bloqueado && !updates.confirmarSalto && !osAtualizada.confirmarSalto && !vOs.confirmarSalto;

          if (kmRegistro > 0 && !ehSequenciaRepetida && !ehSaltoExagerado) {
            // Blindagem Anti-Retrocesso: só avança o kmAtual se for maior que o registrado na frota,
            // ou se for uma edição auditada por administrador pós-fechamento (correção de erro).
            if (kmRegistro > kmAtualExistente || (osJaEstavaFinalizada && updates.editorResponsavel)) {
              dadosVeiculo.kmAtual = kmRegistro;
            }
            const trocouOleo = vOs.trocouOleo !== undefined ? Boolean(vOs.trocouOleo) : (osAtualizada.trocouOleo !== undefined ? Boolean(osAtualizada.trocouOleo) : trocouOleoTexto);
            const fezRevisao = vOs.fezRevisao !== undefined ? Boolean(vOs.fezRevisao) : (osAtualizada.fezRevisao !== undefined ? Boolean(osAtualizada.fezRevisao) : fezRevisaoTexto);

            // Permite atualização de marco zero mesmo em lançamento retroativo ou correção auditada
            if (trocouOleo && (kmRegistro >= (parseOdometroNumero(dadosVeiculo.kmTrocaOleo) || 0) || (osJaEstavaFinalizada && updates.editorResponsavel))) {
              dadosVeiculo.kmTrocaOleo = kmRegistro;
            }
            if (fezRevisao && (kmRegistro >= (parseOdometroNumero(dadosVeiculo.kmRevisao) || 0) || (osJaEstavaFinalizada && updates.editorResponsavel))) {
              dadosVeiculo.kmRevisao = kmRegistro;
            }
            dadosVeiculo.ultimaAtualizacao = agora;

            await db.run(
              `UPDATE frota_veiculos SET dados_json = ? WHERE id = ?`,
              [JSON.stringify(dadosVeiculo), vRow.id]
            );
            console.log(`[FROTA] KM processado para placa ${vRow.placa}: O.S.=${kmRegistro} | FrotaAtual=${dadosVeiculo.kmAtual} | Oleo=${dadosVeiculo.kmTrocaOleo || '-'} | Rev=${dadosVeiculo.kmRevisao || '-'}`);
          }
        }
      } catch (err) {
        console.error('Erro na automação da frota:', err);
      }
    }

    // === Automação de Geradores (GGE): atualizar Horímetro/Data quando OS é CONCLUIDA ===
    if (osAtualizada.situacao === 'CONCLUIDO' && !isAlvoOutrosFinal) {
      try {
        const referencias = todosVeiculosNaOS.map(v => v.placa).filter(Boolean);
        const geradoresAlvo = await localizarGeradoresDaOS(db, osAtualizada, referencias);

        for (const gRow of geradoresAlvo) {
          let dadosGerador = {};
          try { dadosGerador = JSON.parse(gRow.dados_json || '{}'); } catch { /* erro ignorado */ }

          const statusGer = String(gRow.status || dadosGerador.status || 'Ativo').trim().toUpperCase();
          if (statusGer !== 'ATIVO') continue;

          // Determina se esta O.S. envolve troca de óleo ou revisão para o gerador
          const tipoOSUpper = (osAtualizada.tipo || '').toUpperCase();
          const ehPreventiva = tipoOSUpper === 'PERIODICO' || tipoOSUpper === 'PREVENTIVA' || Boolean(osAtualizada.geradorId);
          const trocouOleoG = osAtualizada.trocouOleo !== undefined
            ? Boolean(osAtualizada.trocouOleo)
            : (todosVeiculosNaOS.some(v => v.trocouOleo) || trocouOleoTexto || (ehPreventiva && textoParaBusca.includes('FILTRO')));
          const fezRevisaoG = osAtualizada.fezRevisao !== undefined
            ? Boolean(osAtualizada.fezRevisao)
            : (todosVeiculosNaOS.some(v => v.fezRevisao) || fezRevisaoTexto || ehPreventiva);

          // Busca o horímetro em cascata com parseOdometroNumero (sem depender de parseFloat direto)
          let hVal = parseOdometroNumero(osAtualizada.kmManutencao) || parseOdometroNumero(osAtualizada.kmRodado) || 0;
          if (!hVal) {
            for (const vOs of todosVeiculosNaOS) {
              const cand = parseOdometroNumero(vOs.kmFinal) || parseOdometroNumero(vOs.kmInicial) || 0;
              if (cand > 0) {
                hVal = cand;
                break;
              }
            }
          }
          if (!hVal) {
            const regexHorimetro = /Horímetro Atual:\s*([\d.,]+)/i;
            const match = (osAtualizada.descricao || '').match(regexHorimetro);
            if (match && match[1]) {
              hVal = parseOdometroNumero(match[1]) || 0;
            }
          }

          // Data real do serviço para cálculo correto de intervalos em meses (inclusive retroativos)
          const dataServico = (osAtualizada.dataFim || osAtualizada.data || new Date().toISOString().split('T')[0]).slice(0, 10);

          if (!isNaN(hVal) && hVal > 0) {
            // Blindagem Anti-Retrocesso: horimetroAtual nunca retrocede
            if (hVal > (parseOdometroNumero(dadosGerador.horimetroAtual) || 0)) {
              dadosGerador.horimetroAtual = hVal;
            }

            if (fezRevisaoG && hVal >= (parseOdometroNumero(dadosGerador.horimetroUltimaRevisao) || 0)) {
              dadosGerador.horimetroUltimaRevisao = hVal;
            }
            if (trocouOleoG && hVal >= (parseOdometroNumero(dadosGerador.horimetroTrocaOleo) || 0)) {
              dadosGerador.horimetroTrocaOleo = hVal;
            }
          }

          if (fezRevisaoG) {
            const dataRevAnt = dadosGerador.dataUltimaRevisao ? String(dadosGerador.dataUltimaRevisao).slice(0, 10) : '';
            if (!dataRevAnt || dataServico >= dataRevAnt) {
              dadosGerador.dataUltimaRevisao = dataServico;
            }
          }
          if (trocouOleoG) {
            const dataOleoAnt = dadosGerador.dataTrocaOleo ? String(dadosGerador.dataTrocaOleo).slice(0, 10) : '';
            if (!dataOleoAnt || dataServico >= dataOleoAnt) {
              dadosGerador.dataTrocaOleo = dataServico;
            }
          }

          dadosGerador.ultimaAtualizacao = agora;
          await db.run(`UPDATE frota_geradores SET dados_json = ? WHERE id = ?`, [JSON.stringify(dadosGerador), gRow.id]);
          console.log(`[GERADORES] Manutenção processada para ${gRow.codigo || gRow.nome}: Horímetro O.S.=${hVal || '-'} | Atual=${dadosGerador.horimetroAtual || '-'} | Data=${dataServico}`);
        }
      } catch (err) {
        console.error('Erro na automação de geradores:', err);
      }
    }

    if (req.body.situacao) {
      notificationService.notificarMudancaStatus(req.app.get('io'), {
        tipo: 'os',
        id: osAtualizada.id,
        novoStatus: osAtualizada.situacao,
        mensagem: `OS ${osAtualizada.codigo} atualizada para: ${osAtualizada.situacao}`
      });
    }

    res.json({
      message: 'Ordem de Serviço atualizada com sucesso',
      os: osAtualizada
    });
  } catch (error) {
    console.error('[ERRO AO ATUALIZAR OS / PUT /os/:codigo]:', error);
    res.status(500).json({ message: 'Erro ao atualizar Ordem de Serviço', error: error.message });
  }
});

// ============================================================
// Correção Auditada de KM / Horímetro de Veículo no Histórico da O.S.
// ============================================================
router.patch('/:codigo/corrigir-km-veiculo', async (req, res) => {
  try {
    const db = await getDb();
    const { codigo } = req.params;
    const {
      placa,
      kmInicialNovo,
      kmFinalNovo,
      motivo,
      usuario,
      atualizarCadastroVeiculo,
      novoKmAtualVeiculo
    } = req.body;

    if (!placa) {
      return res.status(400).json({ message: 'Placa/Identificação do equipamento é obrigatória.' });
    }
    if (!motivo || String(motivo).trim().length < 3) {
      return res.status(400).json({ message: 'Informe o motivo da correção para registro no histórico de auditoria.' });
    }

    const codigoDecodificado = decodeURIComponent(codigo).trim();
    const row = await db.get(
      `SELECT * FROM ordens_servico WHERE UPPER(numero_os) = UPPER(?) OR id = ?`,
      [codigoDecodificado, codigoDecodificado]
    );

    if (!row) {
      return res.status(404).json({ message: `Ordem de Serviço ${codigo} não encontrada.` });
    }

    let dadosOS = {};
    try { dadosOS = JSON.parse(row.dados_json || '{}'); } catch { dadosOS = {}; }

    const placaNorm = String(placa).trim().toUpperCase();
    const placaIdentNorm = normalizarIdentificadorFrota(placa);
    const kIniNovo = parseOdometroNumero(kmInicialNovo);
    const kFimNovo = parseOdometroNumero(kmFinalNovo);

    if (kIniNovo !== null && kFimNovo !== null && kFimNovo < kIniNovo) {
      return res.status(400).json({ message: 'O KM/Horímetro Final não pode ser menor que o Inicial.' });
    }

    const kRodadoNovo = (kIniNovo !== null && kFimNovo !== null && kFimNovo >= kIniNovo)
      ? parseFloat((kFimNovo - kIniNovo).toFixed(1))
      : (kIniNovo !== null && kFimNovo !== null && kFimNovo === kIniNovo ? 0 : '');

    let kmInicialAnterior = '';
    let kmFinalAnterior = '';
    let kmRodadoAnterior = '';
    let encontrouNaRaiz = false;

    if (Array.isArray(dadosOS.veiculos)) {
      dadosOS.veiculos = dadosOS.veiculos.map(v => {
        if (normalizarIdentificadorFrota(v.placa) === placaIdentNorm) {
          encontrouNaRaiz = true;
          kmInicialAnterior = v.kmInicial !== undefined ? v.kmInicial : '';
          kmFinalAnterior = v.kmFinal !== undefined ? v.kmFinal : '';
          kmRodadoAnterior = v.km !== undefined ? v.km : '';
          return {
            ...v,
            kmInicial: kIniNovo,
            kmFinal: kFimNovo,
            km: kRodadoNovo,
            corrigidoManualmente: true,
            ultimaCorrecaoKmEm: new Date().toISOString()
          };
        }
        return v;
      });
    }

    if (Array.isArray(dadosOS.servicosExecutados)) {
      dadosOS.servicosExecutados = dadosOS.servicosExecutados.map(s => {
        if (Array.isArray(s.veiculosUtilizados)) {
          const novosVeicTurno = s.veiculosUtilizados.map(v => {
            if (normalizarIdentificadorFrota(v.placa) === placaIdentNorm) {
              if (!encontrouNaRaiz) {
                kmInicialAnterior = v.kmInicial !== undefined ? v.kmInicial : kmInicialAnterior;
                kmFinalAnterior = v.kmFinal !== undefined ? v.kmFinal : kmFinalAnterior;
                kmRodadoAnterior = v.km !== undefined ? v.km : kmRodadoAnterior;
              }
              return {
                ...v,
                kmInicial: kIniNovo,
                kmFinal: kFimNovo,
                km: kRodadoNovo,
                corrigidoManualmente: true
              };
            }
            return v;
          });
          return { ...s, veiculosUtilizados: novosVeicTurno };
        }
        return s;
      });
    }

    if (normalizarIdentificadorFrota(dadosOS.centroCusto) === placaIdentNorm) {
      dadosOS.kmManutencao = kFimNovo !== '' && kFimNovo !== null ? String(kFimNovo) : '';
      dadosOS.kmRodado = kFimNovo !== '' && kFimNovo !== null ? String(kFimNovo) : '';
    }

    const agora = new Date().toISOString();
    const registroCorrecao = {
      id: `CORR-KM-${Date.now()}`,
      data: agora,
      codigoOS: dadosOS.codigo || row.numero_os,
      placa: placaNorm,
      usuario: usuario || 'Administrador',
      motivo: String(motivo).trim(),
      kmInicialAnterior: kmInicialAnterior !== '' ? kmInicialAnterior : null,
      kmFinalAnterior: kmFinalAnterior !== '' ? kmFinalAnterior : null,
      kmRodadoAnterior: kmRodadoAnterior !== '' ? kmRodadoAnterior : null,
      kmInicialNovo: kIniNovo !== '' ? kIniNovo : null,
      kmFinalNovo: kFimNovo !== '' ? kFimNovo : null,
      kmRodadoNovo: kRodadoNovo !== '' ? kRodadoNovo : null
    };

    dadosOS.historicoCorrecoesKm = [
      registroCorrecao,
      ...(Array.isArray(dadosOS.historicoCorrecoesKm) ? dadosOS.historicoCorrecoesKm : [])
    ];

    dadosOS.historicoEdicoes = [
      ...(Array.isArray(dadosOS.historicoEdicoes) ? dadosOS.historicoEdicoes : []),
      {
        data: agora,
        editor: usuario || 'Administrador',
        motivo: `[Correção de KM/Horímetro - ${placaNorm}] ${String(motivo).trim()}`,
        alteracoes: [
          {
            campo: `KM/Horímetro (${placaNorm})`,
            de: `Inicial: ${kmInicialAnterior || '-'} | Final: ${kmFinalAnterior || '-'}`,
            para: `Inicial: ${kIniNovo !== '' ? kIniNovo : '-'} | Final: ${kFimNovo !== '' ? kFimNovo : '-'}`
          }
        ]
      }
    ];

    await db.run(
      `UPDATE ordens_servico SET atualizado_em = ?, dados_json = ? WHERE id = ?`,
      [isoToSql(agora), JSON.stringify(dadosOS), row.id]
    );

    if (Array.isArray(dadosOS.servicosExecutados)) {
      await saveTurnos(db, row.id, dadosOS.servicosExecutados);
    }

    // Se solicitado atualizar também o cadastro oficial do veículo ou registrar auditoria na ficha do veículo
    let veiculoAtualizado = null;
    const vRow = await buscarVeiculoPorPlacaNormalizada(db, placaNorm);
    if (vRow) {
      let dadosVeiculo = {};
      try { dadosVeiculo = JSON.parse(vRow.dados_json || '{}'); } catch { dadosVeiculo = {}; }

      dadosVeiculo.historicoCorrecoesKm = [
        registroCorrecao,
        ...(Array.isArray(dadosVeiculo.historicoCorrecoesKm) ? dadosVeiculo.historicoCorrecoesKm : [])
      ];

      if (atualizarCadastroVeiculo) {
        const kmAlvoCadastro = parseOdometroNumero(novoKmAtualVeiculo !== undefined ? novoKmAtualVeiculo : kFimNovo);
        if (kmAlvoCadastro !== null) {
          dadosVeiculo.kmAtual = kmAlvoCadastro;

          // Se a O.S. envolvia troca de óleo ou revisão, sincroniza os marcos no veículo
          const eraOleo = Boolean(dadosOS.trocouOleo || (Array.isArray(dadosOS.veiculos) && dadosOS.veiculos.some(v => normalizarIdentificadorFrota(v.placa) === placaIdentNorm && v.trocouOleo)));
          const eraRevisao = Boolean(dadosOS.fezRevisao || (Array.isArray(dadosOS.veiculos) && dadosOS.veiculos.some(v => normalizarIdentificadorFrota(v.placa) === placaIdentNorm && v.fezRevisao)));
          if (eraOleo) {
            dadosVeiculo.kmTrocaOleo = kmAlvoCadastro;
          }
          if (eraRevisao) {
            dadosVeiculo.kmRevisao = kmAlvoCadastro;
          }
          dadosVeiculo.ultimaAtualizacao = agora;
        }
      }

      await db.run(
        `UPDATE frota_veiculos SET dados_json = ? WHERE id = ?`,
        [JSON.stringify(dadosVeiculo), vRow.id]
      );
      veiculoAtualizado = { ...dadosVeiculo, id: vRow.id, placa: vRow.placa };
    }

    res.json({
      message: 'KM / Horímetro corrigido e registrado no histórico com sucesso.',
      os: dadosOS,
      correcao: registroCorrecao,
      veiculo: veiculoAtualizado
    });
  } catch (error) {
    console.error('[ERRO AO CORRIGIR KM NA OS]:', error);
    res.status(500).json({ message: 'Erro ao corrigir KM / Horímetro na O.S.', error: error.message });
  }
});

// ============================================================
// Rotas de Serviços Padrão (ainda usam json_collections — OK)
// ============================================================

router.get('/servicos-padrao', async (req, res) => {
  try {
    const servicos = await getJsonData('servicos_padrao') || {};
    res.json(servicos);
  } catch (error) {
    res.status(500).json({ message: 'Erro interno ao ler serviços padrão', error: error.message });
  }
});

router.post('/servicos-padrao', async (req, res) => {
  try {
    const { setor, servico } = req.body;
    if (!setor || !servico) return res.status(400).json({ message: 'Setor e serviço são obrigatórios' });

    let servicos = await getJsonData('servicos_padrao') || {};
    if (!servicos[setor]) servicos[setor] = [];
    if (!servicos[setor].includes(servico)) servicos[setor].push(servico);

    await saveJsonData('servicos_padrao', servicos);
    res.json({ message: 'Serviço adicionado com sucesso', servicos });
  } catch (error) {
    res.status(500).json({ message: 'Erro interno', error: error.message });
  }
});

router.delete('/servicos-padrao', async (req, res) => {
  try {
    const { setor, servico } = req.body;
    if (!setor || !servico) return res.status(400).json({ message: 'Setor e serviço são obrigatórios' });

    let servicos = await getJsonData('servicos_padrao') || {};
    if (servicos[setor]) {
      servicos[setor] = servicos[setor].filter(s => s !== servico);
      await saveJsonData('servicos_padrao', servicos);
    }
    res.json({ message: 'Serviço excluído com sucesso', servicos });
  } catch (error) {
    res.status(500).json({ message: 'Erro interno', error: error.message });
  }
});

// ============================================================
// ============================================================
// Rotas de Custos de Funcionários
// ============================================================

router.get('/custos-funcionarios', async (req, res) => {
  try {
    const db = await getDb();
    const relatorios = await db.all(`SELECT * FROM relatorios_custos ORDER BY data_inicio ASC`);
    const funcionarios = await db.all(`SELECT * FROM relatorios_custos_funcionarios`);

    const resultado = relatorios.map(rel => {
      return {
        id: rel.id,
        dataInicio: rel.data_inicio,
        dataFim: rel.data_fim,
        horasUteis: rel.horas_uteis,
        dataFechamento: rel.data_fechamento,
        funcionarios: funcionarios.filter(f => f.relatorio_id === rel.id).map(f => ({
          cpf: f.cpf,
          nome: f.nome,
          cargo: f.cargo,
          horasTrabalhadas: f.horas_trabalhadas,
          folhaMensal: f.folha_mensal,
          ferias: f.ferias,
          desligado: f.desligado,
          fgts: f.fgts
        }))
      };
    });

    res.json(resultado);
  } catch (error) {
    res.status(500).json({ message: 'Erro ao ler custos', error: error.message });
  }
});

router.post('/custos-funcionarios', async (req, res) => {
  try {
    const db = await getDb();
    const relatorios = req.body;

    for (const rel of relatorios) {
      const existe = await db.get(`SELECT id FROM relatorios_custos WHERE id = ?`, [rel.id]);
      if (!existe) {
        await db.run(
          `INSERT INTO relatorios_custos (id, data_inicio, data_fim, horas_uteis, data_fechamento) VALUES (?, ?, ?, ?, ?)`,
          [rel.id, rel.dataInicio, rel.dataFim, rel.horasUteis, isoToSql(rel.dataFechamento)]
        );

        if (rel.funcionarios && Array.isArray(rel.funcionarios)) {
          for (const f of rel.funcionarios) {
            const fId = Date.now().toString() + Math.random().toString(36).substring(7);
            await db.run(
              `INSERT INTO relatorios_custos_funcionarios (id, relatorio_id, cpf, nome, cargo, horas_trabalhadas, folha_mensal, ferias, desligado, fgts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [fId, rel.id, f.cpf, f.nome, f.cargo, f.horasTrabalhadas, f.folhaMensal, f.ferias, f.desligado, f.fgts]
            );
          }
        }
      }
    }

    res.json({ message: 'Custos salvos com sucesso' });
  } catch (error) {
    console.error('❌ ERRO AO SALVAR CUSTOS-FUNCIONARIOS:', error);
    res.status(500).json({ message: 'Erro ao salvar custos', error: error.message });
  }
});

export default router;
