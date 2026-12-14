require('./_ambiente-local');
// v10.6 — perfil Técnico: colaborador novo da equipe vê só os próprios dados e chamados (atribuídos a ele, abertos
// por ele ou dos clientes que atende). Cadastros, comercial, financeiro, marketing e usuários ficam fechados.
// Servidor local: npm run dev:local
const jwt = require('jsonwebtoken');
const pool = require('../backend/db');
const { usuarioTeste, apagarUsuariosTeste } = require('./_usuarios-teste');
const BASE = process.env.BASE_TESTE || 'http://localhost:3000/api';

let falhas = 0;
const ok = (c, msg) => { if (!c) falhas++; console.log(c ? 'OK  ' : 'FAIL', msg); };

(async () => {
  const novoCliente = async nome => (await pool.query(`INSERT INTO clientes (nome, razao_social, email, empresa_id, ativo)
    VALUES ($1, $1, 'tecnico@exemplo.com', 1, TRUE) RETURNING id`, [nome])).rows[0].id;
  const cliA = await novoCliente('TESTE Tecnico A');
  const cliB = await novoCliente('TESTE Tecnico B');
  const cliC = await novoCliente('TESTE Tecnico C');
  const tecnico = await usuarioTeste(pool, { tipo: 'tecnico' });
  const outroTec = await usuarioTeste(pool, { tipo: 'tecnico' });
  const tok = (id, tipo) => jwt.sign({ id, tipo, empresa_id: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' });
  const tokTec = tok(tecnico, 'tecnico');
  const tokAdmin = tok(1, 'admin_empresa');
  const api = async (auth, p, m = 'GET', body) => {
    const r = await fetch(BASE + p, { method: m, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
      body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const chamado = async (cli, extra = {}) => (await pool.query(`INSERT INTO chamados (empresa_id, cliente_id, titulo, status, ativo,
    atribuido_para_usuario_id, aberto_por_usuario_id) VALUES (1, $1, 'TESTE tecnico', 'aberto', TRUE, $2, $3) RETURNING id`,
    [cli, extra.atribuido || outroTec, extra.aberto || outroTec])).rows[0].id;

  try {
    await pool.query('INSERT INTO usuarios_clientes_atendidos (usuario_id, cliente_id) VALUES ($1, $2)', [tecnico, cliA]);
    const chA = await chamado(cliA);                         // cliente que ele atende
    const chAtrib = await chamado(cliB, { atribuido: tecnico }); // atribuído a ele
    const chAberto = await chamado(cliB, { aberto: tecnico });   // aberto por ele
    const chOutro = await chamado(cliC);                     // de outro: não pode ver

    // Telas fechadas
    for (const p of ['/fornecedores', '/transacoes', '/categorias-transacao', '/financeiro/resumo', '/comercial/funil',
      '/alertas', '/marketing/posts', '/usuarios', '/consumo-ia', '/contratos-conector', '/licencas', '/empresas']) {
      const r = await api(tokTec, p);
      ok(r.status === 403 || r.status === 404, `! ${p} -> ${r.status}`);
    }
    ok((await api(tokTec, `/clientes/${cliA}`)).status === 403, '! ficha/detalhe de cliente -> 403');
    ok((await api(tokTec, '/clientes', 'POST', { nome: 'x' })).status === 403, '! criar cliente -> 403');
    ok((await api(tokTec, '/tecnologias', 'POST', { nome: 'x' })).status === 403, '! criar tecnologia -> 403');

    // Clientes: só os que atende, sem dados cadastrais
    const cl = await api(tokTec, '/clientes');
    ok(cl.status === 200 && cl.body.length === 1 && cl.body[0].id === cliA && cl.body[0].email === undefined,
      `lista só o cliente A, sem dados cadastrais (${cl.status})`);

    // Chamados: só os dele
    const ls = await api(tokTec, '/chamados?limit=200');
    const ids = (ls.body?.chamados || []).map(c => c.id);
    ok(ls.status === 200 && [chA, chAtrib, chAberto].every(i => ids.includes(i)) && !ids.includes(chOutro),
      'lista os chamados dele (cliente atendido, atribuído, aberto) e não o de outro');
    ok((await api(tokTec, `/chamados/${chA}`)).status === 200, 'abre o chamado do cliente A');
    ok((await api(tokTec, `/chamados/${chOutro}`)).status === 404, '! abre chamado de outro -> 404');
    ok((await api(tokTec, `/atendimentos/chamado/${chOutro}`)).status === 404, '! atendimentos de outro -> 404');
    ok((await api(tokTec, `/chamados/${chOutro}`, 'PUT', { titulo: 'x' })).status === 404, '! edita chamado de outro -> 404');
    ok((await api(tokTec, `/chamados/${chA}`, 'PUT', { cliente_id: cliC })).status === 403, '! move chamado para cliente que não atende -> 403');
    ok((await api(tokTec, `/chamados/${chA}`, 'DELETE')).status === 403, '! exclui chamado -> 403');
    ok((await api(tokTec, '/chamados', 'POST', { titulo: 'x', cliente_id: cliC })).status === 403, '! abre chamado para cliente C -> 403');
    const sol = await api(tokTec, '/chamados/solicitantes');
    ok(sol.status === 200, `filtro "quem abriu" responde (${sol.status})`);

    // Resumo da Visão geral só com os números dele
    const rs = await api(tokTec, '/empresas/resumo');
    ok(rs.status === 200 && rs.body.clientes === 1 && Number(rs.body.chamados.total) === 3,
      `resumo com 1 cliente e 3 chamados (${JSON.stringify(rs.body)})`);

    // Admin continua vendo tudo
    const la = await api(tokAdmin, '/chamados?limit=200');
    ok(la.body.chamados.some(c => c.id === chOutro), 'admin continua vendo todos os chamados');
    ok((await api(tokAdmin, '/fornecedores')).status === 200, 'admin continua vendo fornecedores');
  } catch (e) {
    falhas++;
    console.error('ERRO', e);
  } finally {
    for (const cli of [cliA, cliB, cliC]) {
      await pool.query(`DELETE FROM chamados_status_log WHERE chamado_id IN (SELECT id FROM chamados WHERE cliente_id = $1)`, [cli]);
      await pool.query(`DELETE FROM atendimentos WHERE chamado_id IN (SELECT id FROM chamados WHERE cliente_id = $1)`, [cli]);
      await pool.query(`DELETE FROM chamados WHERE cliente_id = $1`, [cli]);
    }
    await pool.query('DELETE FROM usuarios_clientes_atendidos WHERE usuario_id = $1', [tecnico]);
    await apagarUsuariosTeste(pool);
    await pool.query('DELETE FROM clientes WHERE id = ANY($1::int[])', [[cliA, cliB, cliC]]);
    await pool.end();
    console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo OK');
    process.exit(falhas ? 1 : 0);
  }
})();
