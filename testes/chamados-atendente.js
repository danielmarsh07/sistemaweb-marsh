require('./_ambiente-local');
// v10.5 — consultor da equipe Marsh que atende um cliente (ficha do usuário > Clientes que atende): pelo Conector
// (chave do agente + autor_email dele) lê e atende QUALQUER chamado desse cliente, e só desse cliente.
// Servidor local: npm run dev:local
const jwt = require('jsonwebtoken');
const pool = require('../backend/db');
const { usuarioTeste, apagarUsuariosTeste } = require('./_usuarios-teste');
const BASE = 'http://localhost:3000/api';

let falhas = 0;
const ok = (c, msg) => { if (!c) falhas++; console.log(c ? 'OK  ' : 'FAIL', msg); };

(async () => {
  const novoCliente = async nome => (await pool.query(`INSERT INTO clientes (nome, razao_social, email, empresa_id, ativo)
    VALUES ($1, $1, 'atende@exemplo.com', 1, TRUE) RETURNING id`, [nome])).rows[0].id;
  const cliA = await novoCliente('TESTE Atende A');
  const cliB = await novoCliente('TESTE Atende B');
  const tokAdmin = jwt.sign({ id: 1, tipo: 'admin_empresa', empresa_id: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' });
  const api = async (auth, p, m = 'GET', body) => {
    const headers = { 'Content-Type': 'application/json' };
    if (auth) headers.Authorization = `Bearer ${auth}`;
    const r = await fetch(BASE + p, { method: m, headers, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  let chaveId = null;
  const tecnico = await usuarioTeste(pool, { tipo: 'tecnico' });
  const emailTec = (await pool.query('SELECT email FROM usuarios WHERE id = $1', [tecnico])).rows[0].email;
  const usuCliente = await usuarioTeste(pool, { cliente_id: cliA });

  try {
    const cria = await api(tokAdmin, '/agente/chaves', 'POST', { nome: 'Agente atende teste' });
    const chave = cria.body.chave;
    chaveId = (await api(tokAdmin, '/agente/chaves')).body.find(k => k.nome === 'Agente atende teste')?.id;

    const chamado = async (cli, origem) => (await pool.query(`INSERT INTO chamados (empresa_id, cliente_id, titulo, status, ativo, origem,
      solicitante_nome) VALUES (1, $1, 'chamado do cliente', 'aberto', TRUE, $2, 'Fulano') RETURNING id`, [cli, origem])).rows[0].id;
    const chA = await chamado(cliA, 'conector');
    const chAportal = await chamado(cliA, null);
    const chB = await chamado(cliB, 'conector');
    const q = `autor_email=${encodeURIComponent(emailTec)}`;
    const andamento = (id, extra = {}) => api(chave, `/agente-servico/chamados/${id}/andamento`, 'POST',
      { autor_email: emailTec, texto: 'Analisado o programa e ajustado no UPD.', ...extra });

    // Sem vínculo: nada do cliente
    ok((await andamento(chA)).status === 404, '! sem vínculo: andamento em chamado do cliente -> 404');
    ok((await api(chave, `/agente-servico/chamados/${chA}/detalhe?${q}`)).status === 404, '! sem vínculo: detalhe -> 404');

    // Vincular: validações
    const put = (id, clientes, tok = tokAdmin) => api(tok, `/usuarios/${id}/clientes-atendidos`, 'PUT', { clientes });
    ok((await put(usuCliente, [cliA])).status === 400, '! usuário de cliente não atende -> 400');
    ok((await put(tecnico, [99999999])).status === 400, '! cliente inexistente -> 400');
    ok((await put(tecnico, 'x')).status === 400, '! lista inválida -> 400');
    const tokTec = jwt.sign({ id: tecnico, tipo: 'tecnico', empresa_id: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' });
    ok((await put(tecnico, [cliA], tokTec)).status === 403, '! técnico não se vincula sozinho -> 403');
    const v = await put(tecnico, [cliA, cliA]);
    ok(v.status === 200 && v.body.clientes.length === 1, `vincula o cliente A (${v.status})`);
    const ficha = await api(tokAdmin, `/usuarios/${tecnico}/ficha`);
    ok(ficha.status === 200 && ficha.body.clientes_atendidos.some(c => c.id === cliA), 'ficha mostra o cliente atendido');

    // Com vínculo: lê, lista e atende os chamados do cliente A (qualquer origem); B continua fechado
    const det = await api(chave, `/agente-servico/chamados/${chA}/detalhe?${q}`);
    ok(det.status === 200, `lê o chamado do Conector do cliente A (${det.status})`);
    const ls = await api(chave, `/agente-servico/chamados/internos?${q}`);
    ok(ls.status === 200 && ls.body.some(c => c.id === chA) && ls.body.some(c => c.id === chAportal) && !ls.body.some(c => c.id === chB),
      'lista os chamados do cliente A e não os do B');
    const an = await andamento(chA, { acao: 'em_andamento', request: 'UPDK970185' });
    ok(an.status === 201 && an.body.status === 'em_andamento', `atende o chamado do cliente A com status (${an.status})`);
    const st = await api(chave, `/agente-servico/chamados/${chAportal}/status-interno`, 'POST',
      { autor_email: emailTec, status: 'aguardando_cliente', texto: 'Aguardando o teste do usuário.' });
    ok(st.status === 201 || st.status === 200, `muda o status do chamado do portal do cliente A (${st.status})`);
    ok((await andamento(chB)).status === 404, '! chamado do cliente B -> 404');
    ok((await api(chave, `/agente-servico/chamados/${chB}/detalhe?${q}`)).status === 404, '! detalhe do cliente B -> 404');
    ok((await api(chave, `/agente-servico/chamados/${chB}/status-interno`, 'POST', { autor_email: emailTec, status: 'aberto' })).status === 404,
      '! status do cliente B -> 404');
    const en = await api(chave, `/agente-servico/chamados/${chA}/encerrar-interno`, 'POST',
      { autor_email: emailTec, texto: 'Ajuste transportado e validado pelo usuário.' });
    ok(en.status === 200 && (await pool.query('SELECT status FROM chamados WHERE id = $1', [chA])).rows[0].status === 'fechado',
      'encerra o chamado do cliente A');

    // Desvincular tira o acesso
    ok((await put(tecnico, [])).status === 200, 'desvincula');
    ok((await andamento(chAportal)).status === 404, '! depois de desvincular -> 404');
  } catch (e) {
    falhas++;
    console.error('ERRO', e);
  } finally {
    for (const cli of [cliA, cliB]) {
      await pool.query(`DELETE FROM atendimentos WHERE chamado_id IN (SELECT id FROM chamados WHERE cliente_id = $1)`, [cli]);
      await pool.query(`DELETE FROM chamados_status_log WHERE chamado_id IN (SELECT id FROM chamados WHERE cliente_id = $1)`, [cli]);
      await pool.query(`DELETE FROM chamados WHERE cliente_id = $1`, [cli]);
    }
    if (chaveId) await pool.query('DELETE FROM agente_chaves WHERE id = $1', [chaveId]);
    await pool.query('DELETE FROM usuarios_clientes_atendidos WHERE usuario_id = $1', [tecnico]);
    await apagarUsuariosTeste(pool);
    await pool.query('DELETE FROM clientes WHERE id = ANY($1::int[])', [[cliA, cliB]]);
    await pool.end();
    console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo OK');
    process.exit(falhas ? 1 : 0);
  }
})();
