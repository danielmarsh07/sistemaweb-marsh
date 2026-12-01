require('./_ambiente-local');
// Cérebro compartilhado (adendo "cerebro"): conector baixa/envia notas Programas/Processos do próprio cliente;
// a máquina da Marsh (chave do agente) baixa, envia e remove. Conflito, igual, caminho inválido, segredo, isolamento.
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../backend/db');
const BASE = 'http://localhost:3000/api';

let falhas = 0;
const ok = (c, msg) => { console.log(c ? 'OK  ' : 'FAIL', msg); if (!c) falhas++; };
const hash = s => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

(async () => {
  const novoCliente = async nome => (await pool.query(
    `INSERT INTO clientes (nome, razao_social, email, empresa_id, ativo) VALUES ($1, $1, 'cerebro@exemplo.com', 1, TRUE)
     RETURNING id`, [nome])).rows[0].id;
  const cliA = await novoCliente('TESTE Cerebro A');
  const cliB = await novoCliente('TESTE Cerebro B');
  const tokAdmin = jwt.sign({ id: 1, tipo: 'admin_empresa', empresa_id: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' });
  const api = async (auth, p, m = 'GET', body) => {
    const headers = { 'Content-Type': 'application/json' };
    if (auth) headers.Authorization = `Bearer ${auth}`;
    const r = await fetch(BASE + p, { method: m, headers, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const lids = [];
  try {
    const fim = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
    const licenca = async (cli, modulos, maquina) => {
      const c = await api(tokAdmin, '/licencas', 'POST', { cliente_id: cli, plano: 'leitura', sids: 'DEV', data_fim: fim,
        titular_nome: 'Fulano Teste', modulos });
      lids.push(c.body.id);
      const M = hash(maquina), uh = hash('u-' + maquina);
      await api(null, '/licencas-conector/ativar', 'POST', { chave: c.body.chave, maquina_hash: M, nome_maquina: maquina });
      return { chave: c.body.chave, usuario_hash: uh, maquina_hash: M };
    };
    const semAdendo = await licenca(cliA, ['debug'], 'NB-SEM');
    const a1 = await licenca(cliA, ['cerebro'], 'NB-A1');
    const a2 = await licenca(cliA, ['cerebro'], 'NB-A2');
    const b1 = await licenca(cliB, ['cerebro'], 'NB-B1');
    const baixar = (cred, desde = 0) => api(null, '/licencas-conector/cerebro/baixar', 'POST', { ...cred, desde });
    const enviar = (cred, notas) => api(null, '/licencas-conector/cerebro/enviar', 'POST', { ...cred, notas });

    let r = await api(null, '/licencas-conector/validar', 'POST', { ...a1, sid: 'DEV', versao: '0.9.9' });
    if (r.status === 503) console.log('--   /validar sem LICENCA_CHAVE_PRIVADA local: adendo assinado não conferido');
    else ok(JSON.parse(r.body.licenca_json).modulos.includes('cerebro'), `adendo "cerebro" na licença assinada (${r.status})`);

    r = await baixar(semAdendo);
    ok(r.status === 403 && /não contratado/.test(r.body?.erro), `! sem adendo -> 403 (${r.status})`);
    r = await baixar({ ...a1, maquina_hash: hash('outra') });
    ok(r.status === 403 && r.body?.motivo === 'maquina', `! máquina não ativada -> 403 (${r.status})`);

    const t1 = '# ZPROG\nO que faz.\n';
    r = await enviar(a1, [{ caminho: 'Programas/ZPROG.md', conteudo: t1, hash: hash(t1), hash_base: null }]);
    ok(r.status === 200 && r.body.resultados[0].status === 'ok', `envia nota nova (${JSON.stringify(r.body)})`);
    const v1 = r.body.resultados[0].versao;

    r = await baixar(a2);
    const n = r.body.notas?.find(x => x.caminho === 'Programas/ZPROG.md');
    ok(r.status === 200 && n?.conteudo === t1 && n.hash === hash(t1) && n.atualizado_por === 'Fulano Teste (NB-A1)',
      `outro conector do mesmo cliente baixa (${n?.atualizado_por})`);
    ok(r.body.versao_atual === v1, 'versao_atual = última versão');
    ok((await baixar(a2, v1)).body.notas.length === 0, 'desde = versão atual: nada novo');

    r = await enviar(a2, [{ caminho: 'Programas/ZPROG.md', conteudo: t1, hash_base: null }]);
    ok(r.body.resultados[0].status === 'igual', `mesmo conteúdo -> igual (${r.body.resultados[0].status})`);

    const t2 = t1 + 'Regra nova.\n';
    r = await enviar(a2, [{ caminho: 'Programas/ZPROG.md', conteudo: t2, hash_base: hash(t1) }]);
    ok(r.body.resultados[0].status === 'ok' && r.body.resultados[0].versao > v1, 'edição sobre a base atual -> ok');

    const t3 = t1 + 'Outra regra.\n';
    r = await enviar(a1, [{ caminho: 'Programas/ZPROG.md', conteudo: t3, hash_base: hash(t1) }]);
    const c = r.body.resultados[0];
    ok(c.status === 'conflito' && c.atual?.conteudo === t2 && c.atual?.hash === hash(t2), `base velha -> conflito com a atual (${c.status})`);

    r = await enviar(a1, [
      { caminho: '../segredo.md', conteudo: 'x', hash_base: null },
      { caminho: 'Demandas/DEM-0001.md', conteudo: 'x', hash_base: null },
      { caminho: 'Processos/sub/x.md', conteudo: 'x', hash_base: null },
      { caminho: 'Processos/FI - Pagamento.md', conteudo: 'senha: abc123', hash_base: null },
      { caminho: 'Processos/FI - Chave.md', conteudo: 'licença MRSH-AB12-CD34-EF56', hash_base: null },
      { caminho: 'Processos/FI - Hash.md', conteudo: 'texto', hash: hash('outro'), hash_base: null },
      { caminho: 'Processos/FI - Remover.md', conteudo: 'x', removido: true, hash_base: null },
      { caminho: 'Processos/FI - Ok.md', conteudo: 'Processo de pagamento.\n', hash_base: null }
    ]);
    const st = r.body.resultados.map(x => x.status).join(',');
    ok(st === 'recusado,recusado,recusado,recusado,recusado,recusado,recusado,ok', `caminhos/segredo/hash/removido recusados, válida grava (${st})`);

    r = await enviar(a1, Array.from({ length: 301 }, (_, i) => ({ caminho: `Programas/Z${i}.md`, conteudo: 'x', hash_base: null })));
    ok(r.status === 400, `! mais de 300 notas -> 400 (${r.status})`);

    r = await baixar(b1);
    ok(r.status === 200 && r.body.notas.length === 0, `outro cliente não vê as notas (${r.body.notas?.length})`);
    r = await enviar(b1, [{ caminho: 'Programas/ZPROG.md', conteudo: 'do B', hash_base: null }]);
    ok(r.body.resultados[0].status === 'ok', 'mesmo caminho em outro cliente é outra nota');
    ok((await baixar(a2)).body.notas.find(x => x.caminho === 'Programas/ZPROG.md')?.conteudo === t2, 'nota do A intacta');

    // Máquina da Marsh (chave do agente)
    const nova = await api(tokAdmin, '/agente/chaves', 'POST', { nome: 'Agente cerebro teste' });
    const chave = nova.body.chave;
    ok((await api(null, `/agente-servico/cerebro/${cliA}`)).status === 401, '! interno sem chave -> 401');
    r = await api(chave, `/agente-servico/cerebro/${cliA}?desde=0`);
    ok(r.status === 200 && r.body.notas.length === 2, `interno baixa as notas do cliente (${r.body.notas?.length})`);
    ok((await api(chave, '/agente-servico/cerebro/999999')).status === 404, '! cliente inexistente -> 404');
    const t4 = t2 + 'Revisado pela Marsh.\n';
    r = await api(chave, `/agente-servico/cerebro/${cliA}`, 'POST', { notas: [
      { caminho: 'Programas/ZPROG.md', conteudo: t4, hash_base: hash(t2) },
      { caminho: 'Processos/FI - Ok.md', removido: true, hash_base: hash('Processo de pagamento.\n') }
    ] });
    ok(r.status === 200 && r.body.resultados.every(x => x.status === 'ok'), `interno grava e remove (${JSON.stringify(r.body)})`);
    r = await baixar(a1, v1);
    const rem = r.body.notas.find(x => x.caminho === 'Processos/FI - Ok.md');
    const ed = r.body.notas.find(x => x.caminho === 'Programas/ZPROG.md');
    ok(rem?.removido === true && rem.conteudo === '' && ed?.atualizado_por === 'Marsh (Daniel)' && ed.conteudo === t4,
      'conector recebe a remoção e a revisão da Marsh');
    r = await enviar(a1, [{ caminho: 'Processos/FI - Ok.md', conteudo: 'editada', hash_base: hash('Processo de pagamento.\n') }]);
    ok(r.body.resultados[0].status === 'conflito' && r.body.resultados[0].atual?.removido === true,
      'editar nota removida pela Marsh -> conflito (removido)');
  } finally {
    await pool.query('DELETE FROM cerebro_notas WHERE cliente_id = ANY($1)', [[cliA, cliB]]);
    await pool.query("DELETE FROM agente_chaves WHERE nome LIKE 'Agente cerebro teste%'");
    if (lids.length) {
      await pool.query('DELETE FROM licencas_ativacoes WHERE licenca_id = ANY($1)', [lids]);
      await pool.query('DELETE FROM licencas_uso WHERE licenca_id = ANY($1)', [lids]);
    }
    await pool.query('DELETE FROM licencas WHERE cliente_id = ANY($1)', [[cliA, cliB]]);
    await pool.query('DELETE FROM clientes WHERE id = ANY($1)', [[cliA, cliB]]);
    await pool.end();
  }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo OK');
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
