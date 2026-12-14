require('./_ambiente-local');
// Portal do gestor (v11.1): (1) o admin dá o convite pendente de uma licença como aceito
// (POST /contratos-conector/:id/vagas/:vid/aceitar); (2) o portal não mostra as faturas da empresa a nenhum
// administrador da empresa (GET /financeiro/minhas-faturas), só as compras da própria pessoa.
const jwt = require('jsonwebtoken');
const pool = require('../backend/db');
const BASE = process.env.API_BASE || 'http://localhost:3000/api';

const ok = (c, msg) => { console.log(c ? 'OK  ' : 'FAIL', msg); if (!c) process.exitCode = 1; };

(async () => {
  const sufixo = Date.now();
  const cli = (await pool.query(
    `INSERT INTO clientes (nome, razao_social, email, empresa_id, ativo) VALUES ($1, $1, $2, 1, TRUE) RETURNING id`,
    [`TESTE GESTOR PORTAL ${sufixo}`, `gp-${sufixo}@exemplo.com`])).rows[0].id;
  const novoUsuario = async (nome, tipo, cliente_id, papel) => (await pool.query(
    `INSERT INTO usuarios (nome, email, senha, empresa_id, tipo, cliente_id, ativo, portal_papel)
     VALUES ($1, $2, 'x', 1, $3, $4, TRUE, $5) RETURNING id`,
    [nome, `gp-${nome.toLowerCase().replace(/\s+/g, '-')}-${sufixo}@exemplo.com`, tipo, cliente_id, papel])).rows[0].id;
  const uGestor = await novoUsuario('Gestor Portal', 'cliente', cli, 'gestor');
  const uConvidado = await novoUsuario('Convidado Portal', 'cliente', cli, 'aluno');
  const uAdmin = await novoUsuario('Admin Marsh GP', 'admin_empresa', null, null);
  const usuarios = [uGestor, uConvidado, uAdmin];
  const assinar = p => jwt.sign(p, process.env.JWT_SECRET, { expiresIn: '10m' });
  const tokAdmin = assinar({ id: uAdmin, tipo: 'admin_empresa', empresa_id: 1 });
  const tokGestor = assinar({ id: uGestor, tipo: 'cliente', empresa_id: 1, cliente_id: cli });

  const api = async (tok, p, m = 'GET', body) => {
    const r = await fetch(BASE + p, { method: m, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
      body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };

  let contrato = null, fatura = null;
  try {
    const fim = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
    contrato = (await pool.query(
      `INSERT INTO contratos_conector (empresa_id, cliente_id, gestor_usuario_id, data_fim) VALUES (1, $1, $2, $3) RETURNING id`,
      [cli, uGestor, fim])).rows[0].id;
    await pool.query('INSERT INTO clientes_admins (cliente_id, usuario_id) VALUES ($1, $2)', [cli, uGestor]);
    const vaga = (await pool.query(
      `INSERT INTO contratos_conector_vagas (contrato_id, perfil, usuario_id, estado, convidado_em)
       VALUES ($1, 'ambos', $2, 'convidada', NOW()) RETURNING id`, [contrato, uConvidado])).rows[0].id;

    // (1) Convite dado como aceito pelo admin
    ok((await api(tokGestor, `/contratos-conector/${contrato}/vagas/${vaga}/aceitar`, 'POST')).status === 403,
      '! cliente (gestor) não usa a rota de admin -> 403');
    const ac = await api(tokAdmin, `/contratos-conector/${contrato}/vagas/${vaga}/aceitar`, 'POST');
    const estado = (await pool.query('SELECT estado, convidado_em FROM contratos_conector_vagas WHERE id = $1', [vaga])).rows[0];
    ok(ac.status === 200 && estado.estado === 'ativa' && estado.convidado_em === null,
      `admin dá o convite como aceito -> licença ativa (${ac.status} ${ac.body?.mensagem || ac.body?.erro})`);
    const aud = (await pool.query(
      `SELECT 1 FROM auditoria WHERE acao = 'vaga.convite_aceito_pelo_admin' AND entidade_id = $1`, [vaga])).rows;
    ok(aud.length === 1, 'aceite registrado na auditoria');
    ok((await api(tokAdmin, `/contratos-conector/${contrato}/vagas/${vaga}/aceitar`, 'POST')).status === 400,
      '! licença sem convite pendente -> 400');

    // (2) Financeiro: fatura da empresa não aparece para o administrador da empresa
    fatura = (await pool.query(
      `INSERT INTO faturas (empresa_id, cliente_id, competencia, descricao, valor, data_vencimento, status)
       VALUES (1, $1, CURRENT_DATE, 'Fatura teste gestor', 100, CURRENT_DATE + 10, 'aberta') RETURNING id`, [cli])).rows[0].id;
    const fin = await api(tokGestor, '/financeiro/minhas-faturas');
    ok(fin.status === 200 && Array.isArray(fin.body?.faturas) && !fin.body.faturas.some(f => f.id === fatura),
      `gestor não vê a fatura da empresa no portal (${fin.status}, ${fin.body?.faturas?.length} fatura(s))`);
  } catch (err) {
    ok(false, `erro inesperado: ${err.message}`);
  } finally {
    if (fatura) await pool.query('DELETE FROM faturas WHERE id = $1', [fatura]).catch(e => console.error('limpeza fatura:', e.message));
    await pool.query(`DELETE FROM licencas WHERE cliente_id = $1`, [cli]).catch(() => {});
    if (contrato) {
      await pool.query('DELETE FROM contratos_conector_vagas WHERE contrato_id = $1', [contrato]).catch(() => {});
      await pool.query('DELETE FROM contratos_conector WHERE id = $1', [contrato]).catch(e => console.error('limpeza contrato:', e.message));
    }
    await pool.query('DELETE FROM clientes_admins WHERE cliente_id = $1', [cli]).catch(() => {});
    await pool.query('DELETE FROM usuarios WHERE id = ANY($1)', [usuarios]).catch(e => console.error('limpeza usuários:', e.message));
    await pool.query('DELETE FROM clientes WHERE id = $1', [cli]).catch(e => console.error('limpeza cliente:', e.message));
    await pool.end();
  }
})();
