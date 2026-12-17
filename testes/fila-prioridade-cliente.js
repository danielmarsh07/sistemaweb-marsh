require('./_ambiente-local');
// Fila de prioridade da empresa (v11.2): o administrador da empresa (gestor) define no portal a ordem em que quer que
// a Marsh atenda os chamados em aberto (PUT /chamados/ordem-cliente). Confere: só o gestor grava; a lista parcial
// (tela filtrada) troca de lugar só entre si; concluído sai da fila; chamado de outro cliente é recusado; a listagem
// devolve ordem_cliente.
// v11.3: fila compartilhada com a Marsh. O administrador da Marsh grava informando cliente_id; técnico não grava;
// fila_vista desatualizada (o outro lado mexeu) -> 409 sem gravar; GET /ordem-cliente/ultima diz quem mudou por
// último; a listagem ordem=fila_cliente põe os sem posição no fim, mais antigos primeiro.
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
  const uTec = (await pool.query(
    `INSERT INTO usuarios (nome, email, senha, empresa_id, tipo, ativo) VALUES ('Tecnico Fila', $1, 'x', 1, 'tecnico', TRUE) RETURNING id`,
    [`fp-tec-${sufixo}@exemplo.com`])).rows[0].id;
  const assinar = p => jwt.sign(p, process.env.JWT_SECRET, { expiresIn: '10m' });
  const tokGestor = assinar({ id: uGestor, tipo: 'cliente', empresa_id: 1, cliente_id: cli });
  const tokComum = assinar({ id: uComum, tipo: 'cliente', empresa_id: 1, cliente_id: cli });
  const tokAdmin = assinar({ id: uAdmin, tipo: 'admin_empresa', empresa_id: 1 });
  const tokTec = assinar({ id: uTec, tipo: 'tecnico', empresa_id: 1 });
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

    // ===== v11.3: Marsh na mesma fila =====
    ok((await api(tokTec, '/chamados/ordem-cliente', 'PUT', { cliente_id: cli, ids: [D, E] })).status === 403,
      '! técnico da Marsh não muda a fila -> 403');
    ok((await api(tokAdmin, '/chamados/ordem-cliente', 'PUT', { ids: [D, E] })).status === 400,
      '! administrador da Marsh sem cliente_id -> 400');
    const r4 = await api(tokAdmin, '/chamados/ordem-cliente', 'PUT', { cliente_id: cli, ids: [D, E, C, B], fila_vista: [E, C, B, D] });
    ok(r4.status === 200 && JSON.stringify(await filaNoBanco()) === JSON.stringify([D, E, C, B]),
      `administrador da Marsh grava a fila do cliente: D, E, C, B (${r4.status} ${r4.body?.erro || ''})`);
    ok(r4.body?.ultima?.lado === 'marsh' && r4.body?.ultima?.usuario_nome === 'Admin Fila', 'resposta traz a última mudança (Marsh)');

    // Gestor com a tela velha (ainda E, C, B, D): recusado, nada muda
    const r5 = await api(tokGestor, '/chamados/ordem-cliente', 'PUT', { ids: [B, C], fila_vista: [E, C, B, D] });
    ok(r5.status === 409 && JSON.stringify(await filaNoBanco()) === JSON.stringify([D, E, C, B]),
      `! fila vista desatualizada -> 409 sem gravar (${r5.status})`);
    ok(/Admin Fila/.test(r5.body?.erro || ''), 'o 409 diz quem mudou a fila');

    const u1 = await api(tokGestor, '/chamados/ordem-cliente/ultima');
    ok(u1.status === 200 && u1.body?.ultima?.lado === 'marsh', 'gestor vê que a última mudança foi da Marsh');
    const u2 = await api(tokAdmin, `/chamados/ordem-cliente/ultima?cliente_id=${cli}`);
    ok(u2.status === 200 && u2.body?.ultima?.usuario_nome === 'Admin Fila', 'painel consulta a última mudança pelo cliente_id');

    // Gestor com a tela em dia (id desconhecido na fila vista é ignorado): B e D trocam entre si -> B, E, C, D
    const r6 = await api(tokGestor, '/chamados/ordem-cliente', 'PUT', { ids: [B, D], fila_vista: [D, E, C, B, 999999999] });
    ok(r6.status === 200 && JSON.stringify(await filaNoBanco()) === JSON.stringify([B, E, C, D]),
      `gestor com a fila em dia grava: B, E, C, D (${r6.status} ${r6.body?.erro || ''})`);

    // Listagem do painel na ordem da fila: sem posição no fim, mais antigos primeiro (G mais antigo que F)
    const F = await novoChamado(cli, 'Fila F', 0);
    const G = await novoChamado(cli, 'Fila G', 6);
    const lf = await api(tokAdmin, `/chamados?cliente_id=${cli}&status=em_aberto&ordem=fila_cliente&limit=200`);
    const ordemLista = (lf.body?.chamados || []).map(c => c.id);
    ok(JSON.stringify(ordemLista) === JSON.stringify([B, E, C, D, G, F]),
      `listagem ordem=fila_cliente: B, E, C, D, G, F (${JSON.stringify(ordemLista)})`);

    const aud = (await pool.query(
      `SELECT 1 FROM auditoria WHERE acao = 'chamado.fila_cliente' AND entidade_id = $1`, [cli])).rows;
    ok(aud.length === 5, `cada gravação na auditoria (${aud.length})`);

    // Listagem: o usuário comum da empresa vê a posição
    const lista = await api(tokComum, '/chamados?limit=200');
    const e = (lista.body?.chamados || []).find(c => c.id === E);
    ok(lista.status === 200 && e && e.ordem_cliente === 2, 'listagem devolve ordem_cliente (E = 2º)');
  } catch (err) {
    ok(false, `erro inesperado: ${err.message}`);
  } finally {
    await pool.query(`DELETE FROM auditoria WHERE acao = 'chamado.fila_cliente' AND entidade_id = $1`, [cli]).catch(() => {});
    await pool.query('DELETE FROM chamados WHERE cliente_id = ANY($1)', [[cli, outroCli]]).catch(e => console.error('limpeza chamados:', e.message));
    await pool.query('DELETE FROM clientes_admins WHERE cliente_id = $1', [cli]).catch(() => {});
    await pool.query('DELETE FROM usuarios WHERE id = ANY($1)', [[uGestor, uComum, uAdmin, uTec]]).catch(e => console.error('limpeza usuários:', e.message));
    await pool.query('DELETE FROM clientes WHERE id = ANY($1)', [[cli, outroCli]]).catch(e => console.error('limpeza clientes:', e.message));
    await pool.end();
  }
})();
