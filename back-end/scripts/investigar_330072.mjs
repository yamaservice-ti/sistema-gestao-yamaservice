import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import getDb from '../src/config/database.js';
import { getJsonData } from '../src/services/jsonDbService.js';

async function investigar() {
  const db = await getDb();
  
  console.log('--- BUSCANDO EM REQUISICOES ---');
  const rows = await db.all("SELECT id, solicitante, status_compras, dados_json FROM requisicoes WHERE id LIKE '%330072%' OR dados_json LIKE '%330072%' OR dados_json LIKE '%CASMAPE%'");
  console.log('Total encontradas em requisicoes:', rows.length);
  for (const r of rows) {
    let d = {};
    try { d = JSON.parse(r.dados_json || '{}'); } catch (e) {}
    console.log('Req ID:', r.id, 'Numero:', d.numero || d.numeroRequisicao || r.id, 'Status:', r.status_compras);
    console.log('NF vinculada:', d.nota_fiscal_vinculada);
    console.log('Itens Req:', (d.itens || []).map(i => ({ codigo: i.codigo, desc: i.descricao, qtd: i.quantidade })));
    console.log('Recebimento Fisico:', d.recebimentoFisico);
    console.log('Divergencia:', JSON.stringify(d.divergencia, null, 2));
  }

  console.log('\n--- BUSCANDO EM PEDIDOS PENDENTES ---');
  const pendentes = await getJsonData('pedidos_pendentes') || [];
  const pMatch = pendentes.filter(p => 
    String(p.id).includes('330072') || 
    String(p.requisicaoOrigemId).includes('330072') || 
    String(p.fornecedor).toUpperCase().includes('CASMAPE')
  );
  console.log('Total em pedidos_pendentes:', pMatch.length);
  for (const p of pMatch) {
    console.log('Pedido ID:', p.id, 'ReqOrigem:', p.requisicaoOrigemId, 'Status:', p.status);
    console.log('Itens do Pedido:', p.itens);
    console.log('itensRecebidosConfirmados:', p.itensRecebidosConfirmados);
  }

  process.exit(0);
}

investigar().catch(err => {
  console.error(err);
  process.exit(1);
});
