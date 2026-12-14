require('./_ambiente-local');
// Mudar status do chamado (PUT /api/chamados/:id/status): equipe e cliente mudam; outra empresa não enxerga;
// status inválido recusa; fechar grava data de fechamento e voltar para ativo limpa; log e timeline registram.
const jwt = require('jsonwebtoken');
const pool = require('../backend/db');
const BASE = 'http://localhost:3000/api';
const ok = (c, msg) => console.log(c ? 'OK  ' : 'FAIL', msg);

(async () => {
  const sufixo = Date.now();
  const novoCliente = async nome => (await pool.query(
    `INSERT INTO clientes (nome, razao_social, email, empresa_id, ativo) VALUES ($1, $1, $2, 1, TRUE) RETURNING id`,
    [`TESTE STATUS ${nome}`, `st-${nome.toLowerCase()}-${sufixo}@exemplo.com`])).rows[0].id;
  const cliA = await novoCliente('A');
  const cliB = await novoCliente('B');
  const novoUsuario = async (nome, tipo, cliente_id) => (await pool.query(
    `INSERT INTO usuarios (nome, email, senha, empresa_id, tipo, cliente_id, ativo)
     VALUES ($1, $2, 'x', 1, $3, $4, TRUE) RETURNING id`,
    [nome, `st-${nome.toLowerCase().replace(/\s+/g, '-')}-${sufixo}@exemplo.com`, tipo, cliente_id])).rows[0].id;
  const uA = await novoUsuario('Cliente A Status', 'cliente', cliA);
  const uB = await novoUsuario('Cliente B Status', 'cliente', cliB);
  const uT = await novoUsuario('Tecnico Status', 'tecnico', null);
  // v10.6: técnico só mexe nos chamados dele; aqui ele atende o cliente A
  await pool.query('INSERT INTO usuarios_clientes_atendidos (usuario_id, cliente_id) VALUES ($1, $2)', [uT, cliA]);
  const assinar = p => jwt.sign(p, process.env.JWT_SECRET, { expiresIn: '10m' });
  const tokA = assinar({ id: uA, tipo: 'cliente', empresa_id: 1, cliente_id: cliA, nome: 'Cliente A Status' });
  const tokB = assinar({ id: uB, tipo: 'cliente', empresa_id: 1, cliente_id: cliB, nome: 'Cliente B Status' });
  const tokT = assinar({ id: uT, tipo: 'tecnico', empresa_id: 1, nome: 'Tecnico Status' });
  const api = async (tok, p, m = 'GET', body) => {
    const r = await fetch(BASE + p, { method: m, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
      body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };

  const chId = (await pool.query(
    `INSERT INTO chamados (empresa_id, cliente_id, aberto_por_usuario_id, titulo, descricao, status, prioridade, ativo)
     VALUES (1, $1, $2, 'Teste status', 'x', 'aberto', 'media', TRUE) RETURNING id`, [cliA, uA])).rows[0].id;
  const statusAtual = async () => (await pool.query('SELECT status, data_fechamento FROM chamados WHERE id = $1', [chId])).rows[0];

  try {
    let r = await api(tokB, `/chamados/${chId}/status`, 'PUT', { status: 'fechado' });
    ok(r.status === 404, `outra empresa não muda (${r.status})`);

    r = await api(tokT, `/chamados/${chId}/status`, 'PUT', { status: 'xyz' });
    ok(r.status === 400, `status inválido recusado (${r.status})`);

    r = await api(tokT, `/chamados/${chId}/status`, 'PUT', { status: 'em_andamento', observacao: 'Analisando.' });
    ok(r.status === 200 && (await statusAtual()).status === 'em_andamento', `equipe muda para em andamento (${r.status})`);

    r = await api(tokA, `/chamados/${chId}/status`, 'PUT', { status: 'aguardando_cliente' });
    ok(r.status === 200 && (await statusAtual()).status === 'aguardando_cliente', `cliente muda o status (${r.status})`);

    r = await api(tokA, `/chamados/${chId}/status`, 'PUT', { status: 'resolvido' });
    let st = await statusAtual();
    ok(r.status === 200 && st.status === 'resolvido' && st.data_fechamento, 'resolvido grava data de fechamento');

    r = await api(tokT, `/chamados/${chId}/status`, 'PUT', { status: 'em_andamento' });
    st = await statusAtual();
    ok(r.status === 200 && st.status === 'em_andamento' && !st.data_fechamento, 'voltar para ativo limpa a data de fechamento');

    const log = (await pool.query('SELECT status_novo FROM chamados_status_log WHERE chamado_id = $1 ORDER BY id', [chId])).rows;
    ok(log.map(l => l.status_novo).join(',') === 'em_andamento,aguardando_cliente,resolvido,em_andamento', 'log de status com as 4 trocas');
    const at = (await pool.query(`SELECT descricao FROM atendimentos WHERE chamado_id = $1 AND tipo = 'atualizacao' ORDER BY id`, [chId])).rows;
    ok(at.length === 4 && at[0].descricao.includes('Analisando.') && at[1].descricao.includes('pelo cliente'), 'trocas na timeline');

    r = await api(tokT, `/chamados/${chId}/status`, 'PUT', { status: 'em_andamento' });
    ok(r.status === 200 && (await pool.query('SELECT COUNT(*)::int n FROM chamados_status_log WHERE chamado_id = $1', [chId])).rows[0].n === 4,
      'mesmo status não registra de novo');
  } finally {
    await pool.query('DELETE FROM atendimentos WHERE chamado_id = $1', [chId]);
    await pool.query('DELETE FROM chamados_status_log WHERE chamado_id = $1', [chId]);
    await pool.query('DELETE FROM chamados WHERE id = $1', [chId]);
    await pool.query('DELETE FROM usuarios_clientes_atendidos WHERE usuario_id = $1', [uT]);
    await pool.query('DELETE FROM usuarios WHERE id = ANY($1)', [[uA, uB, uT]]);
    await pool.query('DELETE FROM clientes WHERE id = ANY($1)', [[cliA, cliB]]);
    await pool.end();
  }
})().catch(e => { console.error(e); process.exit(1); });
