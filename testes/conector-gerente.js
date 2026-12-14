require('./_ambiente-local');
// Gerente da equipe pelo Conector (meus_chamados todos=true): a licença de quem é gestor do contrato ou
// administrador da empresa (clientes_admins) lista os chamados de TODAS as licenças do mesmo contrato.
// Consultor comum continua vendo só a própria licença; licença de outro contrato não entra.
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../backend/db');
const BASE = process.env.API_BASE || 'http://localhost:3000/api';

const ok = (c, msg) => { console.log(c ? 'OK  ' : 'FAIL', msg); if (!c) process.exitCode = 1; };
const hash = s => crypto.createHash('sha256').update(s).digest('hex');

(async () => {
  const sufixo = Date.now();
  const cli = (await pool.query(
    `INSERT INTO clientes (nome, razao_social, email, empresa_id, ativo) VALUES ($1, $1, $2, 1, TRUE) RETURNING id`,
    [`TESTE GERENTE ${sufixo}`, `ger-${sufixo}@exemplo.com`])).rows[0].id;
  const novoUsuario = async (nome, tipo, cliente_id) => (await pool.query(
    `INSERT INTO usuarios (nome, email, senha, empresa_id, tipo, cliente_id, ativo, portal_papel)
     VALUES ($1, $2, 'x', 1, $3, $4, TRUE, $5) RETURNING id`,
    [nome, `ger-${nome.toLowerCase().replace(/\s+/g, '-')}-${sufixo}@exemplo.com`, tipo, cliente_id,
     tipo === 'cliente' ? 'aluno' : null])).rows[0].id;
  const uGestor = await novoUsuario('Gestor Contrato', 'cliente', cli);
  const uAdminEmp = await novoUsuario('Gerente Admin', 'cliente', cli);
  const uCons1 = await novoUsuario('Consultor Um', 'cliente', cli);
  const uCons2 = await novoUsuario('Consultor Dois', 'cliente', cli);
  const uOutro = await novoUsuario('Consultor Outro Contrato', 'cliente', cli);
  const uAdmin = await novoUsuario('Admin Marsh Gerente', 'admin_empresa', null);
  const usuarios = [uGestor, uAdminEmp, uCons1, uCons2, uOutro, uAdmin];
  const tokAdmin = jwt.sign({ id: uAdmin, tipo: 'admin_empresa', empresa_id: 1 }, process.env.JWT_SECRET, { expiresIn: '10m' });

  const api = async (tok, p, m = 'GET', body) => {
    const headers = { 'Content-Type': 'application/json' };
    if (tok) headers.Authorization = `Bearer ${tok}`;
    const r = await fetch(BASE + p, { method: m, headers, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const conector = (p, body) => api(null, `/licencas-conector${p}`, 'POST', body);

  const contratos = [];
  try {
    const fim = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
    const novoContrato = async () => {
      const id = (await pool.query(
        `INSERT INTO contratos_conector (empresa_id, cliente_id, gestor_usuario_id, data_fim, conexoes)
         VALUES (1, $1, $2, $3, $4::jsonb) RETURNING id`,
        [cli, uGestor, fim, JSON.stringify([{ sid: 'DEV', descricao: 'Desenvolvimento' }])])).rows[0].id;
      contratos.push(id);
      return id;
    };
    const k1 = await novoContrato();
    const k2 = await novoContrato();

    // Licença de vaga: cria pela API (chave) e liga à vaga do contrato e à pessoa
    const M = {}, U = {};
    const licencaDe = async (contrato, usuarioId, nome) => {
      const vaga = (await pool.query(
        `INSERT INTO contratos_conector_vagas (contrato_id, perfil, usuario_id) VALUES ($1, 'ambos', $2) RETURNING id`,
        [contrato, usuarioId])).rows[0].id;
      const l = await api(tokAdmin, '/licencas', 'POST',
        { cliente_id: cli, plano: 'desenvolvimento', sids: 'DEV', data_fim: fim, chamados_exigem_aprovacao: false });
      if (l.status !== 201) throw new Error(`licença ${nome}: ${l.status} ${JSON.stringify(l.body)}`);
      await pool.query('UPDATE licencas SET vaga_id = $1, usuario_id = $2 WHERE id = $3', [vaga, usuarioId, l.body.id]);
      M[nome] = hash(`ger-maq-${sufixo}-${nome}`);
      U[nome] = hash(`ger-usr-${sufixo}-${nome}`);
      const a = await conector('/ativar', { chave: l.body.chave, maquina_hash: M[nome], nome_maquina: nome, versao: '1.1.0' });
      if (a.status !== 200) throw new Error(`ativar ${nome}: ${a.status} ${JSON.stringify(a.body)}`);
      return l.body.chave;
    };
    const chGestor = await licencaDe(k1, uGestor, 'gestor');
    const chAdmin = await licencaDe(k1, uAdminEmp, 'admin');
    const chCons1 = await licencaDe(k1, uCons1, 'cons1');
    const chCons2 = await licencaDe(k1, uCons2, 'cons2');
    const chOutro = await licencaDe(k2, uOutro, 'outro');
    await pool.query('INSERT INTO clientes_admins (cliente_id, usuario_id) VALUES ($1, $2)', [cli, uAdminEmp]);

    const abrir = async (chave, nome, titulo) => {
      const r = await conector('/chamados', {
        chave, sid: 'DEV', usuario_hash: U[nome], maquina_hash: M[nome], nome_maquina: nome, versao: '1.1.0',
        titulo, tipo: 'duvida', modulo: 'FI', pedido: 'Pedido de teste do gerente.', solicitante_nome: `Pessoa ${nome}`
      });
      if (r.status !== 201) throw new Error(`abrir ${nome}: ${r.status} ${JSON.stringify(r.body)}`);
      return r.body.id;
    };
    const c1 = await abrir(chCons1, 'cons1', 'Chamado do consultor um');
    const c2 = await abrir(chCons2, 'cons2', 'Chamado do consultor dois');
    const cOutro = await abrir(chOutro, 'outro', 'Chamado de outro contrato');

    const listar = async (chave, nome, todos) => {
      const r = await conector('/chamados/listar', { chave, usuario_hash: U[nome], maquina_hash: M[nome], todos });
      if (!Array.isArray(r.body)) throw new Error(`listar ${nome}: ${r.status} ${JSON.stringify(r.body)}`);
      return r.body;
    };
    const ids = l => l.map(c => c.id);

    const gTodos = await listar(chGestor, 'gestor', true);
    ok(ids(gTodos).includes(c1) && ids(gTodos).includes(c2) && !ids(gTodos).includes(cOutro),
      `gestor do contrato, todos=true: vê os chamados da equipe do contrato e não os de outro contrato (${ids(gTodos)})`);
    ok(gTodos.find(c => c.id === c1)?.solicitante === 'Pessoa cons1', 'lista traz o solicitante de cada chamado');

    const aTodos = await listar(chAdmin, 'admin', true);
    ok(ids(aTodos).includes(c1) && ids(aTodos).includes(c2) && !ids(aTodos).includes(cOutro),
      `administrador da empresa, todos=true: vê a equipe do contrato da licença dele (${ids(aTodos)})`);

    ok((await listar(chGestor, 'gestor', false)).length === 0,
      'gestor sem todos: só os que ele abriu (nenhum)');
    const consTodos = await listar(chCons1, 'cons1', true);
    ok(ids(consTodos).includes(c1) && !ids(consTodos).includes(c2),
      `consultor comum, todos=true: continua só com a própria licença (${ids(consTodos)})`);
  } catch (err) {
    ok(false, `erro inesperado: ${err.message}`);
  } finally {
    await pool.query(`DELETE FROM chamados WHERE cliente_id = $1`, [cli]).catch(e => console.error('limpeza chamados:', e.message));
    await pool.query(`DELETE FROM licencas_ativacoes WHERE licenca_id IN (SELECT id FROM licencas WHERE cliente_id = $1)`, [cli]).catch(() => {});
    await pool.query(`DELETE FROM licencas WHERE cliente_id = $1`, [cli]).catch(e => console.error('limpeza licenças:', e.message));
    if (contratos.length) {
      await pool.query(`DELETE FROM contratos_conector_vagas WHERE contrato_id = ANY($1)`, [contratos]).catch(() => {});
      await pool.query(`DELETE FROM contratos_conector WHERE id = ANY($1)`, [contratos]).catch(e => console.error('limpeza contratos:', e.message));
    }
    await pool.query(`DELETE FROM clientes_admins WHERE cliente_id = $1`, [cli]).catch(() => {});
    await pool.query(`DELETE FROM usuarios WHERE id = ANY($1)`, [usuarios]).catch(e => console.error('limpeza usuários:', e.message));
    await pool.query(`DELETE FROM clientes WHERE id = $1`, [cli]).catch(e => console.error('limpeza cliente:', e.message));
    await pool.end();
  }
})();
