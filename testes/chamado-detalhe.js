require('./_ambiente-local');
// v10.4 — Ler o chamado inteiro pelo Conector SAP (ferramenta ver_chamado): timeline, status e anexos.
// Agente (modo interno Marsh): GET /agente-servico/chamados/:id/detalhe — administrador total lê qualquer chamado
// da empresa (com histórico de status); técnico comum só o seu chamado interno.
// Licença do cliente: POST /licencas-conector/chamados/:id/ver — só chamados do cliente da licença, sem o histórico
// de status interno; /chamados/:id/anexos/:aid/link só para anexo do próprio chamado.
// Servidor local: npm run dev:local
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../backend/db');
const { usuarioTeste, apagarUsuariosTeste } = require('./_usuarios-teste');
const BASE = 'http://localhost:3000/api';

let falhas = 0;
const ok = (c, msg) => { if (!c) falhas++; console.log(c ? 'OK  ' : 'FAIL', msg); };
const hash = s => crypto.createHash('sha256').update(s).digest('hex');

(async () => {
  const sufixo = Date.now();
  const novoCliente = async nome => (await pool.query(
    `INSERT INTO clientes (nome, razao_social, email, empresa_id, ativo) VALUES ($1, $2, $3, 1, TRUE) RETURNING id`,
    [`TESTE Detalhe ${nome}`, `TESTE DETALHE ${nome} LTDA`, `det-${nome.toLowerCase()}-${sufixo}@exemplo.com`])).rows[0].id;
  const cliA = await novoCliente('A');
  const cliB = await novoCliente('B');
  const dono = await usuarioTeste(pool, { tipo: 'admin_empresa' });
  await pool.query('UPDATE usuarios SET super_usuario = TRUE, nome = $2 WHERE id = $1', [dono, 'TESTE Dono Detalhe']);
  const tecnico = await usuarioTeste(pool, { tipo: 'tecnico' });
  const usuCli = await usuarioTeste(pool, { cliente_id: cliA });
  await pool.query(`UPDATE usuarios SET nome = 'TESTE Cliente Detalhe' WHERE id = $1`, [usuCli]);
  const emailDe = async id => (await pool.query('SELECT email FROM usuarios WHERE id = $1', [id])).rows[0].email;
  const [emailDono, emailTec] = [await emailDe(dono), await emailDe(tecnico)];
  const tokDono = jwt.sign({ id: dono, tipo: 'admin_empresa', empresa_id: 1, nome: 'TESTE Dono Detalhe' },
    process.env.JWT_SECRET, { expiresIn: '10m' });
  const api = async (auth, p, m = 'GET', body) => {
    const headers = { 'Content-Type': 'application/json' };
    if (auth) headers.Authorization = `Bearer ${auth}`;
    const r = await fetch(BASE + p, { method: m, headers, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const chaves = [];
  const licencas = [];

  try {
    // Chamado do cliente A (origem conector) com timeline de cliente e Marsh, um anexo e log de status
    const ch = (await pool.query(
      `INSERT INTO chamados (empresa_id, cliente_id, titulo, descricao, status, prioridade, ativo, origem, solicitante_nome,
                             pedido_original, especificacao, request_sap)
       VALUES (1, $1, 'TESTE detalhe do chamado', 'desc', 'em_andamento', 'alta', TRUE, 'conector', 'Aldecir Teste',
               'Trocar PIS por CPF', '# EF\nregra', 'UPDK970203') RETURNING id`, [cliA])).rows[0].id;
    await pool.query(`INSERT INTO atendimentos (chamado_id, usuario_id, tipo, descricao, data_atendimento)
      VALUES ($1, $2, 'comentario', 'Ajuste gravado DETALHE-MARSH', NOW() - INTERVAL '1 hour'),
             ($1, $3, 'comentario', 'Complemento da matricula DETALHE-CLIENTE', NOW())`, [ch, dono, usuCli]);
    await pool.query(`INSERT INTO chamados_status_log (chamado_id, empresa_id, usuario_id, status_anterior, status_novo, observacao)
      VALUES ($1, 1, $2, 'aberto', 'em_andamento', 'LOG-INTERNO')`, [ch, dono]);
    const anexo = (await pool.query(`INSERT INTO chamados_anexos (chamado_id, empresa_id, usuario_id, nome_original, storage_key,
      tamanho_bytes, mime_type) VALUES ($1, 1, $2, 'complemento.md', 'teste/inexistente', 10, 'text/markdown') RETURNING id`,
      [ch, usuCli])).rows[0].id;
    const chB = (await pool.query(`INSERT INTO chamados (empresa_id, cliente_id, titulo, status, ativo, origem)
      VALUES (1, $1, 'TESTE chamado do cliente B', 'aberto', TRUE, 'portal') RETURNING id`, [cliB])).rows[0].id;

    // ---------------- Agente (modo interno) ----------------
    const cria = await api(tokDono, '/agente/chaves', 'POST', { nome: 'Agente detalhe teste' });
    const chave = cria.body?.chave;
    const kid = (await api(tokDono, '/agente/chaves')).body?.find(k => k.nome === 'Agente detalhe teste')?.id;
    if (kid) chaves.push(kid);
    ok(cria.status === 201 && chave, 'dono cria a chave do agente');

    const q = e => `?autor_email=${encodeURIComponent(e)}`;
    ok((await api(null, `/agente-servico/chamados/${ch}/detalhe${q(emailDono)}`)).status === 401, '! sem chave -> 401');
    ok((await api(chave, `/agente-servico/chamados/${ch}/detalhe`)).status === 400, '! sem autor_email -> 400');
    ok((await api(chave, `/agente-servico/chamados/abc/detalhe${q(emailDono)}`)).status === 400, '! id inválido -> 400');
    const d = await api(chave, `/agente-servico/chamados/${ch}/detalhe${q(emailDono)}`);
    ok(d.status === 200 && d.body.numero === `#${ch}` && d.body.status === 'em_andamento' && d.body.request_sap === 'UPDK970203'
      && d.body.especificacao.includes('regra') && d.body.cliente.includes('DETALHE A'),
      `administrador total lê o chamado do cliente (${d.status})`);
    const tl = d.body?.atendimentos || [];
    ok(tl.length === 2 && tl[0].descricao.includes('DETALHE-MARSH') && tl[0].lado === 'marsh'
      && tl[1].descricao.includes('DETALHE-CLIENTE') && tl[1].lado === 'cliente' && tl[1].autor === 'TESTE Cliente Detalhe',
      'timeline completa, em ordem, com autor e lado (marsh/cliente)');
    ok((d.body?.anexos || []).length === 1 && d.body.anexos[0].nome === 'complemento.md' && d.body.anexos[0].id === anexo,
      'lista de anexos');
    ok((d.body?.status_log || []).some(l => l.observacao === 'LOG-INTERNO'), 'equipe vê o histórico de status');
    ok(!('usuario_hash' in (d.body || {})) && !('licenca_id' in (d.body || {})), 'sem hashes nem licença no detalhe');
    ok((await api(chave, `/agente-servico/chamados/${ch}/detalhe${q(emailTec)}`)).status === 404,
      '! técnico comum não lê chamado que não é interno dele -> 404');
    ok((await api(chave, `/agente-servico/chamados/999999999/detalhe${q(emailDono)}`)).status === 404, '! chamado inexistente -> 404');
    // Link do anexo: o storage pode não existir no ambiente local -> 503; o que importa é não ser 404
    const lkDono = await api(chave, `/agente-servico/chamados/${ch}/anexos/${anexo}${q(emailDono)}`);
    ok(lkDono.status !== 404, `administrador total chega ao anexo de chamado do portal (${lkDono.status})`);
    ok((await api(chave, `/agente-servico/chamados/${chB}/anexos/${anexo}${q(emailDono)}`)).status === 404,
      '! anexo de outro chamado -> 404');

    // ---------------- Licença do cliente ----------------
    const fim = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
    const lA = await api(tokDono, '/licencas', 'POST', { cliente_id: cliA, plano: 'leitura', sids: 'DEV', data_fim: fim });
    ok(lA.status === 201, `cria a licença do cliente A (${lA.status})`);
    licencas.push(lA.body.id);
    const mh = hash(`maquina-detalhe-${sufixo}`);
    const at = await api(null, '/licencas-conector/ativar', 'POST',
      { chave: lA.body.chave, maquina_hash: mh, nome_maquina: 'NB-DETALHE', versao: '0.9.10' });
    ok(at.status === 200, `ativa a máquina (${at.status})`);
    const base = { chave: lA.body.chave, usuario_hash: hash(`usuario-detalhe-${sufixo}`), maquina_hash: mh };

    const v = await api(null, `/licencas-conector/chamados/${ch}/ver`, 'POST', base);
    ok(v.status === 200 && v.body.atendimentos.length === 2 && v.body.anexos.length === 1,
      `licença lê o chamado do seu cliente com timeline e anexos (${v.status})`);
    ok(v.body && !('status_log' in v.body), 'licença NÃO recebe o histórico de status interno');
    ok((await api(null, `/licencas-conector/chamados/${chB}/ver`, 'POST', base)).status === 404,
      '! chamado de outro cliente -> 404');
    ok((await api(null, `/licencas-conector/chamados/${ch}/ver`, 'POST', { ...base, maquina_hash: hash('outra') })).status === 403,
      '! máquina não ativada -> 403');
    const lkLic = await api(null, `/licencas-conector/chamados/${ch}/anexos/${anexo}/link`, 'POST', base);
    ok(lkLic.status !== 404, `licença chega ao anexo do chamado (${lkLic.status})`);
    ok((await api(null, `/licencas-conector/chamados/${ch}/anexos/abc/link`, 'POST', base)).status === 400, '! anexo inválido -> 400');
    ok((await api(null, `/licencas-conector/chamados/${chB}/anexos/${anexo}/link`, 'POST', base)).status === 404,
      '! anexo de chamado de outro cliente -> 404');
  } catch (e) {
    falhas++;
    console.log('FAIL exceção:', e.message);
  } finally {
    const ids = [cliA, cliB];
    await pool.query(`DELETE FROM chamados_anexos WHERE chamado_id IN (SELECT id FROM chamados WHERE cliente_id = ANY($1))`, [ids]);
    await pool.query(`DELETE FROM atendimentos WHERE chamado_id IN (SELECT id FROM chamados WHERE cliente_id = ANY($1))`, [ids]);
    await pool.query(`DELETE FROM chamados_status_log WHERE chamado_id IN (SELECT id FROM chamados WHERE cliente_id = ANY($1))`, [ids]);
    await pool.query(`DELETE FROM chamados WHERE cliente_id = ANY($1)`, [ids]);
    for (const id of licencas) {
      await pool.query('DELETE FROM licencas_ativacoes WHERE licenca_id = $1', [id]).catch(() => {});
      await pool.query('DELETE FROM licencas WHERE id = $1', [id]).catch(() => {});
    }
    for (const id of chaves) await pool.query('DELETE FROM agente_chaves WHERE id = $1', [id]);
    await pool.query('DELETE FROM clientes WHERE id = ANY($1)', [ids]).catch(() => {});
    await apagarUsuariosTeste(pool);
    await pool.end();
    console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo OK');
    process.exit(falhas ? 1 : 0);
  }
})();
