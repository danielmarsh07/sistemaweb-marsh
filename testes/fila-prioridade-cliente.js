require('./_ambiente-local');
// Fila de prioridade da empresa (v11.2): o administrador da empresa (gestor) define no portal a ordem em que quer que
// a Marsh atenda os chamados em aberto (PUT /chamados/ordem-cliente). Confere: só o gestor grava; a lista parcial
// (tela filtrada) troca de lugar só entre si; concluído sai da fila; chamado de outro cliente é recusado; a listagem
// devolve ordem_cliente.
const jwt = require('jsonwebtoken');
const pool = require('../backend/db');
const BASE = process.env.API_BASE || 'http://localhost:3000/api';

const ok = (c, msg) => { console.log(c ? 'OK  ' : 'FAIL', msg); if (!c) process.exitCode = 1; };

(async () => {
  const sufixo = Date.now();
  const novoCliente = async nome => (await pool.query(
    `INSERT INTO clientes (nome, razao_social, email, empresa_id, ativo) VALUES ($1, $1, $2, 1, TRUE) RETURNING id`,
    [`${nome} ${sufixo}`, `fp-${nome.toLowerCase().replace(/\s+/g, '-')}-${sufixo}@exemplo.com`])).rows[0].id;
  const cli = await novoCliente('TESTE FILA');
  const outroCli = await novoCliente('TESTE FILA OUTRO');
  const novoUsuario = async (nome, cliente_id, papel) => (await pool.query(
    `INSERT INTO usuarios (nome, email, senha, empresa_id, tipo, cliente_id, ativo, portal_papel)
     VALUES ($1, $2, 'x', 1, 'cliente', $3, TRUE, $4) RETURNING id`,
    [nome, `fp-${nome.toLowerCase().replace(/\s+/g, '-')}-${sufixo}@exemplo.com`, cliente_id, papel])).rows[0].id;
  const uGestor = await novoUsuario('Gestor Fila', cli, 'gestor');
  const uComum = await novoUsuario('Usuario Fila', cli, null);
  const uAdmin = (await pool.query(
    `INSERT INTO usuarios (nome, email, senha, empresa_id, tipo, ativo) VALUES ('Admin Fila', $1, 'x', 1, 'admin_empresa', TRUE) RETURNING id`,
    [`fp-admin-${sufixo}@exemplo.com`])).rows[0].id;
  const assinar = p => jwt.sign(p, process.env.JWT_SECRET, { expiresIn: '10m' });
  const tokGestor = assinar({ id: uGestor, tipo: 'cliente', empresa_id: 1, cliente_id: cli });
  const tokComum = assinar({ id: uComum, tipo: 'cliente', empresa_id: 1, cliente_id: cli });
  const tokSimulado = assinar({ id: uGestor, tipo: 'cliente', empresa_id: 1, cliente_id: cli, simulado_por: uAdmin });

  const api = async (tok, p, m = 'GET', body) => {
    const r = await fetch(BASE + p, { method: m, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
      body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const novoChamado = async (cliente_id, titulo, diasAtras, status = 'aberto') => (await pool.query(
    `INSERT INTO chamados (empresa_id, cliente_id, titulo, descricao, status, prioridade, data_criacao)
     VALUES (1, $1, $2, 'teste fila', $3, 'media', NOW() - ($4 || ' days')::interval) RETURNING id`,
    [cliente_id, titulo, status, String(diasAtras)])).rows[0].id;
  const filaNoBanco = async () => (await pool.query(
    `SELECT id FROM chamados WHERE cliente_id = $1 AND ordem_cliente IS NOT NULL ORDER BY ordem_cliente`, [cli])).rows.map(r => r.id);

  try {
    await pool.query('INSERT INTO clientes_admins (cliente_id, usuario_id) VALUES ($1, $2)', [cli, uGestor]);
    // Sem posição: fila = mais antigos primeiro -> A, B, C, D
    const A = await novoChamado(cli, 'Fila A', 4);
    const B = await novoChamado(cli, 'Fila B', 3);
    const C = await novoChamado(cli, 'Fila C', 2);
    const D = await novoChamado(cli, 'Fila D', 1);
    const fechado = await novoChamado(cli, 'Fila fechado', 5, 'fechado');
    const deOutro = await novoChamado(outroCli, 'Fila de outro cliente', 1);

    ok((await api(tokComum, '/chamados/ordem-cliente', 'PUT', { ids: [D, A] })).status === 403,
      '! usuário comum da empresa não define a fila -> 403');
    ok((await api(tokSimulado, '/chamados/ordem-cliente', 'PUT', { ids: [D, A] })).status === 403,
      '! simulação de acesso (somente visualização) -> 403');
    ok((await api(tokGestor, '/chamados/ordem-cliente', 'PUT', { ids: [] })).status === 400, '! lista vazia -> 400');
    ok((await api(tokGestor, '/chamados/ordem-cliente', 'PUT', { ids: [A, A] })).status === 400, '! id repetido -> 400');
    ok((await api(tokGestor, '/chamados/ordem-cliente', 'PUT', { ids: [A, deOutro] })).status === 400,
      '! chamado de outro cliente -> 400');
    ok((await api(tokGestor, '/chamados/ordem-cliente', 'PUT', { ids: [A, fechado] })).status === 400,
      '! chamado concluído não entra na fila -> 400');

    // Fila inteira: D, B, A, C
    const r1 = await api(tokGestor, '/chamados/ordem-cliente', 'PUT', { ids: [D, B, A, C] });
    ok(r1.status === 200, `gestor salva a fila (${r1.status} ${r1.body?.mensagem || r1.body?.erro})`);
    ok(JSON.stringify(await filaNoBanco()) === JSON.stringify([D, B, A, C]), 'fila gravada: D, B, A, C');

    // Lista parcial (tela filtrada só com B e C): troca os dois entre si nas posições 2 e 4 -> D, C, A, B
    const r2 = await api(tokGestor, '/chamados/ordem-cliente', 'PUT', { ids: [C, B] });
    ok(r2.status === 200 && JSON.stringify(await filaNoBanco()) === JSON.stringify([D, C, A, B]),
      'lista parcial troca só entre si: D, C, A, B');

    // Chamado novo entra no fim; concluído sai da fila na próxima gravação
    const E = await novoChamado(cli, 'Fila E', 0);
    await pool.query(`UPDATE chamados SET status = 'resolvido' WHERE id = $1`, [A]);
    const r3 = await api(tokGestor, '/chamados/ordem-cliente', 'PUT', { ids: [E, D] });
    ok(r3.status === 200 && JSON.stringify(await filaNoBanco()) === JSON.stringify([E, C, B, D]),
      `novo entra no fim e concluído sai da fila: E, C, B, D (${JSON.stringify(await filaNoBanco())})`);

    const aud = (await pool.query(
      `SELECT 1 FROM auditoria WHERE acao = 'chamado.fila_cliente' AND entidade_id = $1`, [cli])).rows;
    ok(aud.length === 3, `cada gravação na auditoria (${aud.length})`);

    // Listagem: o usuário comum da empresa vê a posição
    const lista = await api(tokComum, '/chamados?limit=200');
    const e = (lista.body?.chamados || []).find(c => c.id === E);
    ok(lista.status === 200 && e && e.ordem_cliente === 1, 'listagem devolve ordem_cliente (E = 1º)');
  } catch (err) {
    ok(false, `erro inesperado: ${err.message}`);
  } finally {
    await pool.query(`DELETE FROM auditoria WHERE acao = 'chamado.fila_cliente' AND entidade_id = $1`, [cli]).catch(() => {});
    await pool.query('DELETE FROM chamados WHERE cliente_id = ANY($1)', [[cli, outroCli]]).catch(e => console.error('limpeza chamados:', e.message));
    await pool.query('DELETE FROM clientes_admins WHERE cliente_id = $1', [cli]).catch(() => {});
    await pool.query('DELETE FROM usuarios WHERE id = ANY($1)', [[uGestor, uComum, uAdmin]]).catch(e => console.error('limpeza usuários:', e.message));
    await pool.query('DELETE FROM clientes WHERE id = ANY($1)', [[cli, outroCli]]).catch(e => console.error('limpeza clientes:', e.message));
    await pool.end();
  }
})();
