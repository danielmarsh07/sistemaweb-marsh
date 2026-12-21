require('./_ambiente-local');
// v11.6 — atendente por área: usuário do cliente (de licença) com atende_areas {ABAP,FIORI} vê e atende os chamados
// ABAP/Fiori da própria empresa; não vê os funcionais nem os de outra empresa; não aprova chamado alheio; o comentário
// e a troca de status saem "pelo atendente". Só o admin define as áreas, e só para usuário de cliente.
const jwt = require('jsonwebtoken');
const pool = require('../backend/db');
const { usuarioTeste, apagarUsuariosTeste } = require('./_usuarios-teste');
const BASE = 'http://localhost:3000/api';

let falhas = 0;
const ok = (c, msg) => { if (!c) falhas++; console.log(c ? 'OK  ' : 'FAIL', msg); };
const tok = p => jwt.sign({ empresa_id: 1, ...p }, process.env.JWT_SECRET, { expiresIn: '5m' });

(async () => {
  const cliA = (await pool.query(
    `INSERT INTO clientes (nome, razao_social, email, empresa_id, ativo)
     VALUES ('TESTE Area A', 'TESTE AREA A LTDA', 'area-a@exemplo.com', 1, TRUE) RETURNING id`)).rows[0].id;
  const cliB = (await pool.query(
    `INSERT INTO clientes (nome, razao_social, email, empresa_id, ativo)
     VALUES ('TESTE Area B', 'TESTE AREA B LTDA', 'area-b@exemplo.com', 1, TRUE) RETURNING id`)).rows[0].id;
  const admin = await usuarioTeste(pool, { tipo: 'admin_empresa' });
  const atendente = await usuarioTeste(pool, { tipo: 'cliente', cliente_id: cliA, papel: 'aluno' });
  const colega = await usuarioTeste(pool, { tipo: 'cliente', cliente_id: cliA, papel: 'aluno' });
  const tecnico = await usuarioTeste(pool, { tipo: 'tecnico' });
  const tAdmin = tok({ id: admin, tipo: 'admin_empresa' });
  const tAtend = tok({ id: atendente, tipo: 'cliente', cliente_id: cliA });
  const api = async (t, p, m = 'GET', body) => {
    const r = await fetch(BASE + p, { method: m, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
      body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const novo = async (cliente, categoria, modulo, aberto_por) => (await pool.query(
    `INSERT INTO chamados (empresa_id, cliente_id, aberto_por_usuario_id, titulo, descricao, prioridade, categoria, modulo, status, ativo)
     VALUES (1, $1, $2, $3, 'x', 'media', $4, $5, 'aberto', TRUE) RETURNING id`,
    [cliente, aberto_por, `TESTE area ${categoria}/${modulo}`, categoria, modulo])).rows[0].id;

  try {
    const chAbap = await novo(cliA, 'ABAP', 'FI', colega);            // interno ABAP (módulo funcional)
    const chFiori = await novo(cliA, 'Conector SAP', 'FIORI', colega); // módulo Fiori
    const chFunc = await novo(cliA, 'Conector SAP', 'MM', colega);     // funcional: fora
    const chOutra = await novo(cliB, 'ABAP', 'ABAP', null);            // outra empresa: fora

    // Sem áreas: só os próprios (nenhum)
    let r = await api(tAtend, '/chamados?limit=200');
    const ids = b => (Array.isArray(b) ? b : (b && (b.chamados || b.dados)) || []).map(c => c.id);
    ok(r.status === 200 && !ids(r.body).includes(chAbap), 'sem áreas: usuário de licença não vê chamado da colega');
    ok((await api(tAtend, `/chamados/${chAbap}`)).status === 404, 'sem áreas: detalhe do chamado alheio = 404');

    // Definir áreas: só admin, só usuário de cliente, só áreas válidas
    ok((await api(tok({ id: tecnico, tipo: 'tecnico' }), `/usuarios/${atendente}/areas-atendimento`, 'PUT', { areas: ['ABAP'] })).status === 403,
      'técnico não define áreas (403)');
    ok((await api(tAdmin, `/usuarios/${tecnico}/areas-atendimento`, 'PUT', { areas: ['ABAP'] })).status === 400,
      'equipe Marsh não recebe áreas (400)');
    ok((await api(tAdmin, `/usuarios/${atendente}/areas-atendimento`, 'PUT', { areas: ['ABAP', 'XPTO'] })).status === 400,
      'área inválida recusada (400)');
    r = await api(tAdmin, `/usuarios/${atendente}/areas-atendimento`, 'PUT', { areas: ['abap', 'Fiori'] });
    ok(r.status === 200 && JSON.stringify(r.body.areas) === '["ABAP","FIORI"]', 'admin define ABAP e FIORI (normalizado)');
    ok(JSON.stringify((await api(tAdmin, `/usuarios/${atendente}/ficha`)).body.usuario.atende_areas) === '["ABAP","FIORI"]',
      'ficha devolve as áreas');
    ok(JSON.stringify((await api(tAtend, '/contratos-conector/eu')).body.atende_areas) === '["ABAP","FIORI"]',
      '/eu do portal devolve as áreas');

    // Visibilidade
    r = await api(tAtend, '/chamados?limit=200');
    const lista = ids(r.body);
    ok(lista.includes(chAbap) && lista.includes(chFiori), 'atendente vê os chamados ABAP e Fiori da empresa');
    ok(!lista.includes(chFunc), 'atendente não vê o chamado funcional (MM)');
    ok(!lista.includes(chOutra), 'atendente não vê chamado ABAP de outra empresa');
    ok((await api(tAtend, `/chamados/${chFiori}`)).status === 200, 'detalhe do chamado Fiori = 200');
    ok((await api(tAtend, `/chamados/${chFunc}`)).status === 404, 'detalhe do chamado funcional = 404');
    ok((await api(tAtend, `/chamados/${chOutra}`)).status === 404, 'detalhe do chamado de outra empresa = 404');

    // Atender: comentário e status saem "pelo atendente"
    r = await api(tAtend, '/atendimentos', 'POST', { chamado_id: chAbap, descricao: 'Analisando o fonte no DEV.' });
    ok(r.status === 201, 'atendente comenta no chamado ABAP');
    ok((await pool.query('SELECT status FROM chamados WHERE id = $1', [chAbap])).rows[0].status === 'em_andamento',
      'comentário passa o chamado para Em andamento');
    r = await api(tAtend, `/chamados/${chAbap}/status`, 'PUT', { status: 'aguardando_cliente' });
    ok(r.status === 200, 'atendente muda o status');
    const ult = (await pool.query(`SELECT descricao FROM atendimentos WHERE chamado_id = $1 ORDER BY id DESC LIMIT 1`, [chAbap])).rows[0];
    ok(/pelo atendente/.test(ult.descricao), 'timeline registra "pelo atendente"');
    r = await api(tAtend, `/chamados/${chFiori}/encerrar`, 'POST', { motivo: 'Ajustado no app.' });
    ok(r.status === 200, 'atendente encerra o chamado Fiori');
    ok((await api(tAtend, `/chamados/${chFunc}/status`, 'PUT', { status: 'fechado' })).status === 404,
      'atendente não mexe no chamado funcional (404)');

    // Aprovação continua só nos próprios
    await pool.query('UPDATE usuarios SET aprova_chamados_conector = TRUE WHERE id = $1', [atendente]);
    ok((await api(tAtend, `/chamados/${chAbap}/aprovacao`, 'POST', { decisao: 'aprovado' })).status === 404,
      'atendente não aprova chamado de outra pessoa');

    // Tirar as áreas devolve ao "só os próprios"
    await api(tAdmin, `/usuarios/${atendente}/areas-atendimento`, 'PUT', { areas: [] });
    ok((await api(tAtend, `/chamados/${chAbap}`)).status === 404, 'sem áreas de novo: volta a ver só os próprios');
  } catch (e) {
    falhas++; console.error('ERRO', e);
  } finally {
    await pool.query(`DELETE FROM atendimentos WHERE chamado_id IN (SELECT id FROM chamados WHERE cliente_id = ANY($1::int[]))`, [[cliA, cliB]]).catch(() => {});
    await pool.query(`DELETE FROM chamados_status_log WHERE chamado_id IN (SELECT id FROM chamados WHERE cliente_id = ANY($1::int[]))`, [[cliA, cliB]]).catch(() => {});
    await pool.query(`DELETE FROM chamados WHERE cliente_id = ANY($1::int[])`, [[cliA, cliB]]).catch(() => {});
    await apagarUsuariosTeste(pool);
    await pool.query(`DELETE FROM clientes WHERE id = ANY($1::int[])`, [[cliA, cliB]]).catch(() => {});
    await pool.end();
    console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo');
    process.exit(falhas ? 1 : 0);
  }
})();
