require('./_ambiente-local');
// Portal do cliente: "Meus chamados". GET /chamados traz em cada chamado `meu` (de quem está vendo) e
// `quem_abriu_chave` (a pessoa, para o filtro "Aberto por" da tela). Meu = abri no portal, o Conector abriu pela
// licença da minha vaga ou o solicitante tem o meu e-mail. O cliente continua vendo só a própria empresa, e o
// usuário de vaga (aluno) só os próprios. A troca de status pelo cliente segue funcionando.
// Servidor local: npm run dev:local (PORT opcional: BASE_TESTE=http://localhost:3107/api)
const jwt = require('jsonwebtoken');
const pool = require('../backend/db');
const { usuarioTeste, apagarUsuariosTeste } = require('./_usuarios-teste');
const BASE = process.env.BASE_TESTE || 'http://localhost:3000/api';

let falhas = 0;
let licenca = null;
const ok = (c, msg) => { if (!c) falhas++; console.log(c ? 'OK  ' : 'FAIL', msg); };

(async () => {
  const novoCliente = nome => pool.query(`INSERT INTO clientes (nome, razao_social, email, empresa_id, ativo)
    VALUES ($1, $1, 'meus@exemplo.com', 1, TRUE) RETURNING id`, [nome]).then(r => r.rows[0].id);
  const cli = await novoCliente('TESTE Meus Chamados');
  const outro = await novoCliente('TESTE Outra Empresa');
  const api = async (tok, p, opt = {}) => {
    const r = await fetch(BASE + p, { ...opt, headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' } });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  try {
    const eu = await usuarioTeste(pool, { cliente_id: cli });
    const colega = await usuarioTeste(pool, { cliente_id: cli });
    await pool.query(`UPDATE usuarios SET nome = 'TESTE Colega' WHERE id = $1`, [colega]);
    const emailEu = (await pool.query('SELECT email FROM usuarios WHERE id = $1', [eu])).rows[0].email;
    const emailColega = (await pool.query('SELECT email FROM usuarios WHERE id = $1', [colega])).rows[0].email;
    const tok = id => jwt.sign({ id, tipo: 'cliente', empresa_id: 1, cliente_id: cli }, process.env.JWT_SECRET, { expiresIn: '5m' });
    licenca = (await pool.query(`INSERT INTO licencas (cliente_id, usuario_id, data_fim, chave_hash, chave_prefixo)
      VALUES ($1, $2, CURRENT_DATE + 30, $3, 'TESTE') RETURNING id`, [cli, eu, `teste-hash-meus-${eu}`])).rows[0].id;

    const novo = (sql, params) => pool.query(sql, params).then(r => r.rows[0].id);
    const portalEu = await novo(`INSERT INTO chamados (empresa_id, cliente_id, aberto_por_usuario_id, titulo, status, prioridade, ativo)
      VALUES (1, $1, $2, 'TESTE meu pelo portal', 'aberto', 'alta', TRUE) RETURNING id`, [cli, eu]);
    const conectorEu = await novo(`INSERT INTO chamados (empresa_id, cliente_id, titulo, status, ativo, origem, licenca_id, solicitante_nome)
      VALUES (1, $1, 'TESTE meu pelo Conector (vaga)', 'em_andamento', TRUE, 'conector', $2, 'Apelido') RETURNING id`, [cli, licenca]);
    const emailEuConector = await novo(`INSERT INTO chamados (empresa_id, cliente_id, titulo, status, ativo, origem, solicitante_nome, solicitante_email)
      VALUES (1, $1, 'TESTE meu pelo e-mail', 'fechado', TRUE, 'conector', 'Eu', $2) RETURNING id`, [cli, emailEu.toUpperCase()]);
    const doColega = await novo(`INSERT INTO chamados (empresa_id, cliente_id, aberto_por_usuario_id, titulo, status, ativo)
      VALUES (1, $1, $2, 'TESTE do colega', 'em_andamento', TRUE) RETURNING id`, [cli, colega]);
    const deFora = await novo(`INSERT INTO chamados (empresa_id, cliente_id, titulo, status, ativo)
      VALUES (1, $1, 'TESTE outra empresa', 'aberto', TRUE) RETURNING id`, [outro]);

    // Gestor/usuário comum do cliente: vê a empresa toda, com meu e quem_abriu_chave
    const l = await api(tok(eu), '/chamados?limit=200');
    const lista = l.body?.chamados || [];
    const por = id => lista.find(c => c.id === id) || {};
    ok(l.status === 200 && lista.length === 4, `cliente vê os 4 da empresa (${l.status}, ${lista.length})`);
    ok(!lista.some(c => c.id === deFora), 'chamado de outra empresa não aparece');
    ok(por(portalEu).meu === true && por(conectorEu).meu === true && por(emailEuConector).meu === true,
      `meus: portal, Conector pela vaga e solicitante com o meu e-mail (${[portalEu, conectorEu, emailEuConector].map(i => por(i).meu)})`);
    ok(por(doColega).meu === false, 'chamado do colega não é meu');
    ok(por(doColega).quem_abriu_chave === emailColega.toLowerCase() && por(doColega).quem_abriu_nome === 'TESTE Colega',
      `quem abriu o do colega: ${por(doColega).quem_abriu_chave} / ${por(doColega).quem_abriu_nome}`);
    ok(por(portalEu).quem_abriu_chave === emailEu.toLowerCase() && por(emailEuConector).quem_abriu_chave === emailEu.toLowerCase(),
      'portal e Conector com o meu e-mail têm a mesma chave de pessoa');

    // Visto pelo colega: o meu vira dele = false, o dele = true
    const lc = (await api(tok(colega), '/chamados?limit=200')).body?.chamados || [];
    ok((lc.find(c => c.id === doColega) || {}).meu === true && (lc.find(c => c.id === portalEu) || {}).meu === false,
      '"meu" depende de quem está vendo');

    // Paginação usada pelo portal (carrega página a página)
    const p1 = await api(tok(eu), '/chamados?limit=3&page=1');
    const p2 = await api(tok(eu), '/chamados?limit=3&page=2');
    ok(p1.body?.paginacao?.total_paginas === 2 && (p1.body.chamados.length + p2.body.chamados.length) === 4,
      'duas páginas somam os 4 chamados');

    // Usuário de vaga (aluno): só os próprios
    await pool.query(`UPDATE usuarios SET portal_papel = 'aluno' WHERE id = $1`, [colega]);
    const la = (await api(tok(colega), '/chamados?limit=200')).body?.chamados || [];
    ok(la.length === 1 && la[0].id === doColega && la[0].meu === true, `aluno vê só o dele (${la.map(c => c.id)})`);
    await pool.query(`UPDATE usuarios SET portal_papel = NULL WHERE id = $1`, [colega]);

    // Mudar status pelo cliente (mesmo recurso da equipe)
    const st = await api(tok(eu), `/chamados/${doColega}/status`, { method: 'PUT', body: JSON.stringify({ status: 'aguardando_cliente', observacao: 'teste' }) });
    ok(st.status === 200, `cliente muda o status de um chamado da empresa (${st.status})`);
    const stFora = await api(tok(eu), `/chamados/${deFora}/status`, { method: 'PUT', body: JSON.stringify({ status: 'fechado' }) });
    ok(stFora.status === 404, `! cliente não muda status de outra empresa -> 404 (${stFora.status})`);
  } catch (e) {
    falhas++;
    console.error('ERRO', e);
  } finally {
    for (const c of [cli, outro]) {
      await pool.query(`DELETE FROM atendimentos WHERE chamado_id IN (SELECT id FROM chamados WHERE cliente_id = $1)`, [c]).catch(() => {});
      await pool.query(`DELETE FROM chamados_status_log WHERE chamado_id IN (SELECT id FROM chamados WHERE cliente_id = $1)`, [c]).catch(() => {});
      await pool.query(`DELETE FROM chamados WHERE cliente_id = $1`, [c]);
    }
    if (licenca) await pool.query('DELETE FROM licencas WHERE id = $1', [licenca]);
    await apagarUsuariosTeste(pool);
    await pool.query('DELETE FROM clientes WHERE id = ANY($1)', [[cli, outro]]);
    await pool.end();
    console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo OK');
    process.exit(falhas ? 1 : 0);
  }
})();
