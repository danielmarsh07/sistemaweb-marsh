// Anexos do chamado pelo portal do cliente (POST /api/chamados/:id/anexos): o tipo é decidido pela extensão,
// não pelo que o navegador informa (PDF como octet-stream no Windows, foto HEIC do iPhone, XML/MSG/LOG sem tipo),
// o nome com acento chega inteiro e o que é recusado vem com motivo claro.
// Precisa do servidor local com storage (s3mock), como no marketing.js:
//   docker run -d --name marsh-s3mock -p 9090:9090 -e initialBuckets=marsh-teste adobe/s3mock
//   S3_BUCKET=marsh-teste S3_ENDPOINT=http://localhost:9090 S3_REGION=us-east-1 S3_ACCESS_KEY_ID=teste S3_SECRET_ACCESS_KEY=teste npm run dev:local
require('./_ambiente-local');
const jwt = require('jsonwebtoken');
const pool = require('../backend/db');
const { usuarioTeste, apagarUsuariosTeste } = require('./_usuarios-teste');

const API = process.env.API_TESTE || 'http://localhost:3000/api';

(async () => {
  let falhas = 0;
  const ok = (c, msg) => { if (!c) falhas++; console.log(c ? 'OK  ' : 'FAIL', msg); };
  const tok = (id, cliente_id) => jwt.sign({ id, nome: 'TESTE', empresa_id: 1, tipo: 'cliente', cliente_id, sv: 0 },
    process.env.JWT_SECRET, { expiresIn: '5m' });
  const clientes = [];
  try {
    const novoCliente = async nome => {
      const id = (await pool.query(`INSERT INTO clientes (nome, razao_social, empresa_id, ativo) VALUES ($1, $1, 1, TRUE) RETURNING id`, [nome])).rows[0].id;
      clientes.push(id); return id;
    };
    const cli = await novoCliente('TESTE Anexos portal');
    const outro = await novoCliente('TESTE Anexos outro');
    const pessoa = await usuarioTeste(pool, { tipo: 'cliente', cliente_id: cli });
    const pessoaOutra = await usuarioTeste(pool, { tipo: 'cliente', cliente_id: outro });
    await pool.query(`INSERT INTO contratos_conector (cliente_id, gestor_usuario_id, status, data_inicio, data_fim, conexoes)
      VALUES ($1, $2, 'ativo', CURRENT_DATE - 30, CURRENT_DATE + 300, $3)`,
      [cli, pessoa, JSON.stringify([{ sid: 'DEV', descricao: 'DEV', url: 'https://sap.exemplo.com', mandante: '100', idioma: 'PT' }])]);
    const t = tok(pessoa, cli);
    const tOutra = tok(pessoaOutra, outro);

    const criado = await fetch(`${API}/chamados`, { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
      body: JSON.stringify({ titulo: 'TESTE anexos', sid: 'DEV', tipo_demanda: 'erro' }) });
    const chamadoId = (await criado.json()).chamado?.id;
    ok(criado.status === 201 && chamadoId, `chamado aberto pelo portal (${criado.status})`);

    // Envia como o navegador: o "tipo" do Blob é o que o navegador informaria (vazio = não soube)
    const anexar = async (nome, conteudo, tipo, token = t, id = chamadoId) => {
      const fd = new FormData();
      fd.append('arquivo', new Blob([conteudo], tipo ? { type: tipo } : {}), nome);
      const r = await fetch(`${API}/chamados/${id}/anexos`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
      return { status: r.status, body: await r.json().catch(() => null) };
    };

    let r = await anexar('evidencia.png', Buffer.from('89504e470d0a1a0a', 'hex'), 'image/png');
    if (r.status === 503) {
      ok(false, 'servidor sem storage (503): suba com o s3mock (ver cabeçalho do teste)');
    } else {
      ok(r.status === 201, `PNG comum aceito (${r.status} ${r.body?.erro || ''})`);
      r = await anexar('Relatório de erro MIGO.pdf', '%PDF-1.4 teste', 'application/octet-stream');
      ok(r.status === 201 && r.body.anexo.mime_type === 'application/pdf',
        `PDF que o Windows manda como octet-stream é aceito como PDF (${r.status} ${r.body?.erro || r.body?.anexo?.mime_type})`);
      ok(r.body?.anexo?.nome_original === 'Relatório de erro MIGO.pdf', `nome com acento chega inteiro ("${r.body?.anexo?.nome_original}")`);
      r = await anexar('nota.pdf', '%PDF-1.4', 'application/x-pdf');
      ok(r.status === 201 && r.body.anexo.mime_type === 'application/pdf', 'PDF como application/x-pdf aceito');
      r = await anexar('IMG_4512.HEIC', 'heic', 'image/heic');
      ok(r.status === 201 && r.body.anexo.mime_type === 'image/heic', 'foto do iPhone (HEIC, extensão maiúscula) aceita');
      r = await anexar('NFe35261200000000000000550010000012341000012345.xml', '<nfeProc/>', '');
      ok(r.status === 201 && r.body.anexo.mime_type === 'application/xml', 'XML de NF-e sem tipo do navegador aceito');
      r = await anexar('RE Erro na MIRO.msg', 'msg', '');
      ok(r.status === 201 && r.body.anexo.mime_type === 'application/vnd.ms-outlook', 'e-mail do Outlook (.msg) aceito');
      r = await anexar('ST22.log', 'dump', '');
      ok(r.status === 201 && r.body.anexo.mime_type === 'text/plain', '.log aceito como texto');
      r = await anexar('arquivo-sem-extensao', '%PDF', 'application/pdf');
      ok(r.status === 201 && r.body.anexo.mime_type === 'application/pdf', 'sem extensão vale o tipo do navegador, se for aceito');

      const salvos = (await pool.query('SELECT nome_original, mime_type, usuario_id FROM chamados_anexos WHERE chamado_id = $1', [chamadoId])).rows;
      ok(salvos.length === 8 && salvos.every(s => s.usuario_id === pessoa), `8 anexos gravados no chamado, em nome de quem enviou (${salvos.length})`);
      const det = await fetch(`${API}/chamados/${chamadoId}`, { headers: { Authorization: `Bearer ${t}` } });
      const anexosDet = (await det.json()).anexos || [];
      ok(anexosDet.some(a => a.nome_original === 'Relatório de erro MIGO.pdf'), 'detalhe do chamado lista o anexo com o nome certo');
    }

    r = await anexar('setup.exe', 'MZ', 'application/x-msdownload');
    ok(r.status === 400 && /não aceito \(\.exe\)/.test(r.body?.erro || ''), `! .exe recusado com motivo (${r.body?.erro})`);
    r = await anexar('script.bat', 'echo', 'image/png');
    ok(r.status === 400, '! extensão fora da lista recusada mesmo com tipo de imagem do navegador');
    r = await anexar('sem-extensao', 'x', '');
    ok(r.status === 400, '! sem extensão e sem tipo -> recusado');
    r = await anexar('grande.pdf', Buffer.alloc(10 * 1024 * 1024 + 10), 'application/pdf');
    ok(r.status === 413 && /10 MB/.test(r.body?.erro || ''), `! maior que 10 MB -> 413 (${r.status})`);
    r = await anexar('evidencia.png', 'x', 'image/png', tOutra);
    ok(r.status === 404, '! cliente de outra empresa não anexa no chamado -> 404');
    const vazio = await fetch(`${API}/chamados/${chamadoId}/anexos`, { method: 'POST', headers: { Authorization: `Bearer ${t}` }, body: new FormData() });
    ok(vazio.status === 400, '! envio sem arquivo -> 400');
  } catch (err) {
    falhas++;
    console.error('FAIL erro:', err);
  } finally {
    if (clientes.length) {
      const chs = (await pool.query('SELECT id FROM chamados WHERE cliente_id = ANY($1)', [clientes])).rows.map(c => c.id);
      for (const tab of ['chamados_anexos', 'chamados_status_log', 'atendimentos']) {
        await pool.query(`DELETE FROM ${tab} WHERE chamado_id = ANY($1)`, [chs]).catch(() => {});
      }
      await pool.query('DELETE FROM chamados WHERE id = ANY($1)', [chs]);
      await pool.query('DELETE FROM contratos_conector WHERE cliente_id = ANY($1)', [clientes]);
    }
    await apagarUsuariosTeste(pool);
    if (clientes.length) await pool.query('DELETE FROM clientes WHERE id = ANY($1)', [clientes]).catch(e => console.error('limpeza clientes:', e.message));
    await pool.end();
    console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
    process.exit(falhas ? 1 : 0);
  }
})();
