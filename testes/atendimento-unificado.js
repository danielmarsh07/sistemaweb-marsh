require('./_ambiente-local');
// v10.2 — Registrar Atendimento com um campo só (Ação) e administrador total no Conector.
// Portal: POST /chamados/:id/atendimento grava atendimento + status + log numa transação, com a transição no
// próprio item; comentário exige texto; tipo antigo "solucao" vira Resolvido; cliente só no próprio chamado.
// Conector: dono da chave + super usuário age em qualquer chamado e status (avisa só o solicitante);
// técnico comum continua restrito ao chamado interno.
// Servidor local: npm run dev:local
const jwt = require('jsonwebtoken');
const pool = require('../backend/db');
const { usuarioTeste, apagarUsuariosTeste } = require('./_usuarios-teste');
const BASE = 'http://localhost:3000/api';

let falhas = 0;
const ok = (c, msg) => { if (!c) falhas++; console.log(c ? 'OK  ' : 'FAIL', msg); };

(async () => {
  const cli = (await pool.query(`INSERT INTO clientes (nome, razao_social, email, empresa_id, ativo)
    VALUES ('TESTE Atend', 'TESTE ATEND LTDA', 'atend@exemplo.com', 1, TRUE) RETURNING id`)).rows[0].id;
  const cli2 = (await pool.query(`INSERT INTO clientes (nome, razao_social, email, empresa_id, ativo)
    VALUES ('TESTE Atend B', 'TESTE ATEND B LTDA', 'atendb@exemplo.com', 1, TRUE) RETURNING id`)).rows[0].id;
  const tecnico = await usuarioTeste(pool, { tipo: 'tecnico' });
  const dono = await usuarioTeste(pool, { tipo: 'admin_empresa' });
  await pool.query('UPDATE usuarios SET super_usuario = TRUE, nome = $2 WHERE id = $1', [dono, 'TESTE Dono']);
  const usuCli = await usuarioTeste(pool, { cliente_id: cli });
  const usuCli2 = await usuarioTeste(pool, { cliente_id: cli2 });
  const emailDe = async id => (await pool.query('SELECT email FROM usuarios WHERE id = $1', [id])).rows[0].email;
  const [emailTec, emailDono, emailCli] = [await emailDe(tecnico), await emailDe(dono), await emailDe(usuCli)];
  const assinar = p => jwt.sign({ empresa_id: 1, ...p }, process.env.JWT_SECRET, { expiresIn: '10m' });
  const tokTec = assinar({ id: tecnico, tipo: 'tecnico', nome: 'TESTE Tecnico' });
  const tokDono = assinar({ id: dono, tipo: 'admin_empresa', nome: 'TESTE Dono' });
  const tokCli = assinar({ id: usuCli, tipo: 'cliente', cliente_id: cli, nome: 'TESTE Cliente' });
  const tokCli2 = assinar({ id: usuCli2, tipo: 'cliente', cliente_id: cli2, nome: 'TESTE Cliente B' });
  const api = async (auth, p, m = 'GET', body) => {
    const headers = { 'Content-Type': 'application/json' };
    if (auth) headers.Authorization = `Bearer ${auth}`;
    const r = await fetch(BASE + p, { method: m, headers, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const novoChamado = async (origem = null) => (await pool.query(
    // v10.6: no portal o técnico só mexe em chamado dele; aqui o chamado é atribuído a ele (no Conector o
    // atribuído não conta: lá vale o vínculo "Clientes que atende", que este técnico não tem)
    `INSERT INTO chamados (empresa_id, cliente_id, aberto_por_usuario_id, titulo, descricao, status, prioridade, ativo, origem,
       atribuido_para_usuario_id)
     VALUES (1, $1, $2, 'TESTE atendimento unificado', 'x', 'aberto', 'media', TRUE, $3, $4) RETURNING id`,
    [cli, usuCli, origem, tecnico])).rows[0].id;
  const chamado = async id => (await pool.query('SELECT * FROM chamados WHERE id = $1', [id])).rows[0];
  const ultimoAt = async id => (await pool.query('SELECT * FROM atendimentos WHERE chamado_id = $1 ORDER BY id DESC LIMIT 1', [id])).rows[0];
  const qtd = async (tab, id) => (await pool.query(`SELECT COUNT(*)::int AS n FROM ${tab} WHERE chamado_id = $1`, [id])).rows[0].n;
  const emailsAntes = (await pool.query('SELECT COALESCE(MAX(id), 0) AS m FROM emails_enviados')).rows[0].m;
  const chaves = [];

  try {
    // ---------------- Portal: POST /chamados/:id/atendimento ----------------
    const id = await novoChamado();
    const p = `/chamados/${id}/atendimento`;
    ok((await api(tokTec, p, 'POST', { acao: 'comentario' })).status === 400, '! comentário sem texto -> 400');
    ok((await api(tokTec, p, 'POST', { acao: 'xyz', descricao: 'x' })).status === 400, '! ação inválida -> 400');
    ok((await api(tokCli2, p, 'POST', { acao: 'comentario', descricao: 'outro cliente' })).status === 404, '! cliente de outra empresa -> 404');

    let r = await api(tokTec, p, 'POST', { acao: 'comentario', descricao: 'Analisando o dump.', tempo_gasto_minutos: 15 });
    let at = await ultimoAt(id);
    ok(r.status === 201 && (await chamado(id)).status === 'em_andamento', `comentário em chamado aberto -> em andamento (${r.status})`);
    ok(at.tipo === 'comentario' && at.status_anterior === 'aberto' && at.status_novo === 'em_andamento' && at.tempo_gasto_minutos === 15,
      'comentário guarda a transição automática e o tempo');

    r = await api(tokTec, p, 'POST', { acao: 'aguardando_cliente' });
    at = await ultimoAt(id);
    ok(r.status === 201 && (await chamado(id)).status === 'aguardando_cliente', 'só status (sem texto) muda');
    ok(at.tipo === 'atualizacao' && /Em andamento para Aguardando cliente pela Marsh/.test(at.descricao),
      'sem texto, a timeline recebe "Status alterado de ... para ..."');

    r = await api(tokTec, p, 'POST', { acao: 'aguardando_cliente' });
    ok(r.status === 200 && r.body.semMudanca === true, 'mesmo status sem texto -> 200 sem gravar');

    const atAntes = await qtd('atendimentos', id), logAntes = await qtd('chamados_status_log', id);
    r = await api(tokTec, p, 'POST', { acao: 'resolvido', descricao: 'Corrigido na request UPDK970185.' });
    let c = await chamado(id);
    at = await ultimoAt(id);
    ok(r.status === 201 && c.status === 'resolvido' && c.data_fechamento, 'resolvido com texto grava data de fechamento');
    ok(await qtd('atendimentos', id) === atAntes + 1 && await qtd('chamados_status_log', id) === logAntes + 1,
      'um atendimento e um log por ação (antes eram dois itens)');
    ok(at.descricao === 'Corrigido na request UPDK970185.' && at.status_anterior === 'aguardando_cliente' && at.status_novo === 'resolvido',
      'texto do usuário + transição no mesmo item');

    r = await api(tokCli, p, 'POST', { acao: 'comentario', descricao: 'Obrigado, conferi.' });
    ok(r.status === 201 && (await chamado(id)).status === 'resolvido', 'comentário em encerrado é aceito e não reabre');

    r = await api(tokTec, p, 'POST', { acao: 'aberto', descricao: 'Voltou a ocorrer.' });
    c = await chamado(id);
    ok(r.status === 201 && c.status === 'aberto' && !c.data_fechamento, 'voltar para aberto limpa a data de fechamento');

    // Rota antiga /atendimentos (portal do cliente e integrações)
    r = await api(tokTec, '/atendimentos', 'POST', { chamado_id: id, tipo: 'solucao', descricao: 'Resolvido de novo.' });
    ok(r.status === 201 && (await chamado(id)).status === 'resolvido', 'tipo antigo "solucao" vira Resolvido');
    r = await api(tokTec, '/atendimentos', 'POST', { chamado_id: id, tipo: 'escalamento', descricao: 'Escalado.' });
    ok(r.status === 201 && (await ultimoAt(id)).tipo === 'comentario', 'tipo antigo "escalamento" vira comentário');

    // ---------------- Conector: administrador total x técnico comum ----------------
    const criaChave = async (tok, nome) => {
      const k = await api(tok, '/agente/chaves', 'POST', { nome });
      chaves.push(nome);
      return k.body.chave;
    };
    const chaveDono = await criaChave(tokDono, 'TESTE chave dono');
    // Criar chave é só para administrador: a do técnico (dono = técnico) vai direto no banco local
    const hex = require('crypto').randomBytes(16).toString('hex');
    const chaveTec = `MRSH-AG-${hex}`;
    await pool.query(`INSERT INTO agente_chaves (empresa_id, nome, chave_hash, prefixo, criado_por_usuario_id)
      VALUES (1, 'TESTE chave tecnico', $1, $2, $3)`,
      [require('crypto').createHash('sha256').update(chaveTec).digest('hex'), chaveTec.slice(0, 14), tecnico]);
    chaves.push('TESTE chave tecnico');
    ok(chaveDono && chaveTec, 'chaves criadas');

    const doCliente = await novoChamado('conector');
    const s = `/agente-servico/chamados/${doCliente}`;
    ok((await api(chaveTec, `${s}/andamento`, 'POST', { autor_email: emailTec, texto: 'Tentando no do cliente.' })).status === 404,
      '! técnico comum não registra em chamado do cliente -> 404');
    ok((await api(chaveTec, `${s}/andamento`, 'POST', { autor_email: emailDono, texto: 'Com e-mail do dono na chave alheia.' })).status === 404,
      '! e-mail do dono numa chave de outra pessoa não dá acesso total -> 404');

    r = await api(chaveDono, `${s}/andamento`, 'POST',
      { autor_email: emailDono, texto: 'Análise concluída, ajuste no ZMMR0001_F01.', request: 'UPDK970185', tempo_minutos: 45 });
    at = await ultimoAt(doCliente);
    c = await chamado(doCliente);
    ok(r.status === 201 && at.usuario_id === dono && at.descricao.includes('Request SAP: UPDK970185') && c.request_sap === 'UPDK970185',
      `administrador registra andamento no chamado do cliente com request (${r.status})`);
    ok(c.status === 'em_andamento', 'andamento em chamado aberto -> em andamento');

    r = await api(chaveDono, `${s}/andamento`, 'POST', { autor_email: emailDono, acao: 'resolvido', texto: 'Corrigido e transportado.' });
    ok(r.status === 201 && (await chamado(doCliente)).status === 'resolvido', 'administrador resolve pelo andamento (ação)');

    r = await api(chaveDono, `${s}/status-interno`, 'POST', { autor_email: emailDono, status: 'em_andamento', texto: 'Reaberto para ajuste.' });
    ok(r.status === 201 && (await chamado(doCliente)).status === 'em_andamento', 'administrador reabre chamado encerrado');

    r = await api(chaveDono, `${s}/encerrar-interno`, 'POST', { autor_email: emailDono, texto: 'Encerrado com o OK do solicitante.' });
    ok(r.status === 200 && (await chamado(doCliente)).status === 'fechado', 'administrador encerra chamado do cliente');

    const lsDono = await api(chaveDono, `/agente-servico/chamados/internos?autor_email=${encodeURIComponent(emailDono)}&todos=true`);
    const lsTec = await api(chaveTec, `/agente-servico/chamados/internos?autor_email=${encodeURIComponent(emailTec)}&todos=true`);
    ok(lsDono.status === 200 && lsDono.body.some(x => x.id === doCliente && x.origem === 'conector'), 'administrador lista os chamados do cliente');
    ok(lsTec.status === 200 && !lsTec.body.some(x => x.id === doCliente), 'técnico comum não lista chamado do cliente');

    // Interno do técnico: pode mudar para status abertos pelo andamento, sem e-mail
    const ab = await api(chaveTec, '/agente-servico/chamados/interno', 'POST', { autor_email: emailTec, cliente: String(cli),
      titulo: 'TESTE interno atend', tipo: 'erro', modulo: 'ABAP', pedido: 'Teste do andamento com ação.' });
    const interno = ab.body.id;
    r = await api(chaveTec, `/agente-servico/chamados/${interno}/andamento`, 'POST',
      { autor_email: emailTec, acao: 'aguardando_cliente', texto: 'Aguardando a request.' });
    ok(r.status === 201 && (await chamado(interno)).status === 'aguardando_cliente', 'técnico muda o status do próprio interno pelo andamento');
    ok((await api(chaveTec, `/agente-servico/chamados/${interno}/andamento`, 'POST',
      { autor_email: emailTec, acao: 'fechado', texto: 'Fechando pelo andamento.' })).status === 400,
      '! técnico não encerra pelo andamento (usa encerrar-interno) -> 400');

    await new Promise(res => setTimeout(res, 1000));
    const mail = async idc => (await pool.query(
      `SELECT para FROM emails_enviados WHERE id > $1 AND assunto ~ $2`, [emailsAntes, `#${idc}([^0-9]|$)`])).rows;
    const mCli = await mail(doCliente);
    ok(mCli.length >= 1 && mCli.every(m => String(m.para).includes(emailCli)), `e-mails do chamado do cliente só para o solicitante (${mCli.length})`);
    ok((await mail(interno)).length === 0, 'chamado interno sem e-mail');
  } catch (e) {
    falhas++;
    console.error('ERRO', e);
  } finally {
    const ids = `SELECT id FROM chamados WHERE cliente_id IN ($1, $2)`;
    await pool.query(`DELETE FROM atendimentos WHERE chamado_id IN (${ids})`, [cli, cli2]);
    await pool.query(`DELETE FROM chamados_status_log WHERE chamado_id IN (${ids})`, [cli, cli2]);
    await pool.query(`DELETE FROM chamados WHERE cliente_id IN ($1, $2)`, [cli, cli2]);
    await pool.query(`DELETE FROM agente_chaves WHERE nome = ANY($1)`, [chaves]);
    await apagarUsuariosTeste(pool);
    await pool.query('DELETE FROM clientes WHERE id IN ($1, $2)', [cli, cli2]);
    await pool.end();
    console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo OK');
    process.exit(falhas ? 1 : 0);
  }
})();
