require('./_ambiente-local');
// Conector 0.9.8: adendos da licença (dados_rh, debug, cpi) assinados no /validar e atualização automática
// (/validar avisa versão nova; POST /atualizacao só para máquina ativada). Precisa de LICENCA_CHAVE_PRIVADA.
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../backend/db');
const BASE = 'http://localhost:3000/api';

let falhas = 0;
const ok = (c, msg) => { console.log(c ? 'OK  ' : 'FAIL', msg); if (!c) falhas++; };
const hash = s => crypto.createHash('sha256').update(s).digest('hex');

(async () => {
  const cli = (await pool.query(
    `INSERT INTO clientes (nome, razao_social, email, empresa_id, ativo)
     VALUES ('TESTE Adendo', 'TESTE ADENDO LTDA', 'adendo@exemplo.com', 1, TRUE) RETURNING id`)).rows[0].id;
  const tokAdmin = jwt.sign({ id: 1, tipo: 'admin_empresa', empresa_id: 1 }, process.env.JWT_SECRET, { expiresIn: '5m' });
  const api = async (tok, p, m = 'GET', body) => {
    const headers = { 'Content-Type': 'application/json' };
    if (tok) headers.Authorization = `Bearer ${tok}`;
    const r = await fetch(BASE + p, { method: m, headers, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const conector = (p, body) => api(null, `/licencas-conector${p}`, 'POST', body);
  const atuIds = [];
  let lid;
  try {
    const fim = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
    const cria = await api(tokAdmin, '/licencas', 'POST', { cliente_id: cli, plano: 'leitura', sids: 'PRD', data_fim: fim,
      modulos: ['dados_rh', 'inexistente', 'DEBUG'] });
    ok(cria.status === 201, `cria licença com adendos (${cria.status})`);
    lid = cria.body.id;
    const chave = cria.body.chave;
    const lista = (await api(tokAdmin, '/licencas')).body.find(l => l.id === lid);
    ok(lista?.modulos === 'dados_rh,debug', `adendo desconhecido descartado, nomes normalizados (${lista?.modulos})`);

    const M = hash('maquina-adendo'), uh = hash('usuario-adendo');
    ok((await conector('/ativar', { chave, maquina_hash: M, nome_maquina: 'NB-ADENDO' })).status === 200, '/ativar');
    const validar = versao => conector('/validar', { chave, sid: 'PRD', versao, usuario_hash: uh, maquina_hash: M });
    let v = await validar('0.9.8');
    ok(v.status === 200, `/validar (${v.status} ${v.body?.erro || ''})`);
    const lic = JSON.parse(v.body.licenca_json);
    ok(JSON.stringify(lic.modulos) === '["dados_rh","debug"]', `modulos na parte assinada (${JSON.stringify(lic.modulos)})`);
    ok(v.body.atualizacao === undefined, 'sem atualização publicada: /validar não oferece nada');

    ok((await api(tokAdmin, `/licencas/${lid}`, 'PUT', { modulos: [] })).status === 200, 'PUT tira os adendos');
    v = await validar('0.9.8');
    ok(JSON.stringify(JSON.parse(v.body.licenca_json).modulos) === '[]', 'sem adendos: modulos vazio');
    ok((await api(tokAdmin, `/licencas/${lid}`, 'PUT', { observacoes: 'x' })).status === 200, 'PUT sem modulos');
    ok((await api(tokAdmin, '/licencas')).body.find(l => l.id === lid)?.modulos === '', 'PUT sem o campo não mexe nos adendos');

    // Atualização publicada (linha direta: o upload depende do storage S3)
    atuIds.push((await pool.query(
      `INSERT INTO conector_atualizacoes (versao, storage_key, nome_arquivo, tamanho_bytes, sha256)
       VALUES ('0.9.10', 'conector/teste.zip', 'MarshSAP-Conector-atualizacao-0.9.10.zip', 1, $1) RETURNING id`,
      ['0'.repeat(64)])).rows[0].id);
    v = await validar('0.9.8');
    ok(v.body.atualizacao?.versao === '0.9.10', `versão nova oferecida, comparação numérica 0.9.10 > 0.9.8 (${JSON.stringify(v.body.atualizacao)})`);
    v = await validar('0.9.10');
    ok(v.body.atualizacao === undefined, 'conector já na última versão: nada oferecido');
    v = await validar('1.0.0');
    ok(v.body.atualizacao === undefined, 'conector mais novo que a publicada: nada oferecido');

    const pedir = (extra = {}) => conector('/atualizacao', { chave, usuario_hash: uh, maquina_hash: M, versao: '0.9.10', ...extra });
    let r = await pedir({ maquina_hash: hash('outra') });
    ok(r.status === 403 && r.body?.motivo === 'maquina', `! /atualizacao de máquina não ativada -> 403 (${r.status} ${r.body?.motivo})`);
    r = await pedir({ chave: 'MRSH-AAAA-BBBB-CCCC' });
    ok(r.status === 403, `! /atualizacao com chave errada -> 403 (${r.status})`);
    r = await pedir({ versao: '9.9.9' });
    ok(r.status === 404, `! /atualizacao de versão não publicada -> 404 (${r.status})`);
    r = await pedir();
    ok([200, 503].includes(r.status), `/atualizacao da máquina ativada: link (200) ou storage ausente no local (503) -> ${r.status}`);
  } finally {
    if (atuIds.length) await pool.query('DELETE FROM conector_atualizacoes WHERE id = ANY($1)', [atuIds]);
    if (lid) {
      await pool.query('DELETE FROM licencas_ativacoes WHERE licenca_id = $1', [lid]);
      await pool.query('DELETE FROM licencas_uso WHERE licenca_id = $1', [lid]);
    }
    await pool.query('DELETE FROM licencas WHERE cliente_id = $1', [cli]);
    await pool.query('DELETE FROM clientes WHERE id = $1', [cli]);
    await pool.end();
  }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo OK');
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
