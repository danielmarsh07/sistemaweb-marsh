// Perfil Técnico (usuarios.tipo = 'tecnico'): colaborador da equipe que só enxerga os próprios dados e os
// próprios chamados. Nada de cadastros, comercial, financeiro, marketing, usuários ou chamados de outros clientes.
//
// "Chamado do técnico" = atribuído a ele, aberto por ele ou de um cliente que ele atende (ficha do usuário >
// Clientes que atende, tabela usuarios_clientes_atendidos — o mesmo vínculo do Conector, v10.5).
//
// O perfil vem do token (tipo); trocar o tipo de um usuário incrementa sessao_versao, então o token antigo morre.
const pool = require('../db');
const { chamadoDaRequisicao } = require('./chamados-do-aluno');

const ehTecnico = req => !!req.usuario && req.usuario.tipo === 'tecnico';
const ehAdmin = req => !!req.usuario && ['admin_empresa', 'admin_sistema'].includes(req.usuario.tipo);

const SQL_CLIENTES_ATENDIDOS = n => `(SELECT a.cliente_id FROM usuarios_clientes_atendidos a WHERE a.usuario_id = $${n})`;

// Condição SQL "chamado do técnico" ($n = id do usuário; alias ch)
const condicaoTecnico = n =>
  `(ch.atribuido_para_usuario_id = $${n} OR ch.aberto_por_usuario_id = $${n} OR ch.cliente_id IN ${SQL_CLIENTES_ATENDIDOS(n)})`;

async function chamadoDoTecnico(chamadoId, usuarioId) {
  if (!/^\d+$/.test(String(chamadoId))) return false;
  const r = await pool.query(`SELECT 1 FROM chamados ch WHERE ch.id = $1 AND ${condicaoTecnico(2)}`, [chamadoId, usuarioId]);
  return r.rows.length > 0;
}

async function clienteDoTecnico(clienteId, usuarioId) {
  if (!/^\d+$/.test(String(clienteId))) return false;
  const r = await pool.query('SELECT 1 FROM usuarios_clientes_atendidos WHERE usuario_id = $1 AND cliente_id = $2',
    [usuarioId, clienteId]);
  return r.rows.length > 0;
}

const negar = res => res.status(403).json({ erro: 'Seu perfil (Técnico) acessa só os seus dados e os seus chamados.' });

// Rotas só de administrador (fornecedores, transações, categorias...): técnico e cliente ficam de fora
function apenasAdmin(req, res, next) {
  if (!ehAdmin(req)) return res.status(403).json({ erro: 'Acesso restrito aos administradores.' });
  next();
}

// /api/chamados, /api/chamados/:id/anexos e /api/atendimentos
async function chamadosDoTecnico(req, res, next) {
  if (!ehTecnico(req)) return next();
  try {
    req.soDoTecnico = true;
    const ehAtendimentos = req.baseUrl.endsWith('/atendimentos');
    // Excluir chamado (e apagar registro de atendimento de outra pessoa) é do administrador
    if (req.method === 'DELETE' && !ehAtendimentos && /^\/\d+\/?$/.test(req.path)) return negar(res);
    if (ehAtendimentos && req.method === 'DELETE') {
      const m = req.path.match(/^\/(\d+)\/?$/);
      const r = m && await pool.query(
        `SELECT 1 FROM atendimentos a JOIN chamados ch ON ch.id = a.chamado_id
          WHERE a.id = $1 AND a.usuario_id = $2 AND ${condicaoTecnico(2)}`, [m[1], req.usuario.id]);
      if (!r || !r.rows.length) return res.status(404).json({ erro: 'Atendimento não encontrado' });
      return next();
    }
    // Trocar o responsável padrão da empresa já é só do admin (rota confere); trocar o do chamado segue abaixo
    const id = chamadoDaRequisicao(req);
    if (id && !await chamadoDoTecnico(id, req.usuario.id)) return res.status(404).json({ erro: 'Chamado não encontrado' });
    // Abrir chamado ou mudar o cliente dele: só para cliente que ele atende
    const body = req.body || {};
    const criando = !ehAtendimentos && req.method === 'POST' && (req.path === '/' || req.path === '');
    const editando = !ehAtendimentos && req.method === 'PUT' && /^\/\d+\/?$/.test(req.path);
    if ((criando || (editando && body.cliente_id)) && !await clienteDoTecnico(body.cliente_id, req.usuario.id)) {
      return res.status(403).json({ erro: 'Você só abre chamado para os clientes que atende. Peça o vínculo ao administrador.' });
    }
    if (req.method === 'GET' && req.path === '/sistemas-sap' && req.query.cliente_id &&
        !await clienteDoTecnico(req.query.cliente_id, req.usuario.id)) {
      return res.json([]);
    }
    next();
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao conferir o acesso', detalhe: err.message });
  }
}

// /api/clientes: o técnico só lista (id e nome) os clientes que atende, para abrir/filtrar chamado
async function clientesDoTecnico(req, res, next) {
  if (!ehTecnico(req)) return next();
  if (req.method !== 'GET' || (req.path !== '/' && req.path !== '')) return negar(res);
  try {
    const r = await pool.query(
      `SELECT c.id, c.nome, c.razao_social, COALESCE(c.razao_social, c.nome) AS nome_exibicao
         FROM clientes c
        WHERE c.empresa_id = $1 AND c.ativo = TRUE AND c.id IN ${SQL_CLIENTES_ATENDIDOS(2)}
        ORDER BY COALESCE(c.razao_social, c.nome)`, [req.usuario.empresa_id || 1, req.usuario.id]);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao buscar clientes', detalhe: err.message });
  }
}

// /api/empresas: o técnico só vê o resumo da Visão geral, contado sobre os chamados e clientes dele
async function empresasDoTecnico(req, res, next) {
  if (!ehTecnico(req)) return next();
  if (req.method !== 'GET' || req.path !== '/resumo') return negar(res);
  try {
    const empresa_id = req.usuario.empresa_id || 1;
    const [cli, ch] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS n FROM clientes c
                   WHERE c.empresa_id = $1 AND c.ativo = TRUE AND c.id IN ${SQL_CLIENTES_ATENDIDOS(2)}`, [empresa_id, req.usuario.id]),
      pool.query(`SELECT
          COUNT(*) FILTER (WHERE status = 'aberto') AS abertos,
          COUNT(*) FILTER (WHERE status = 'em_andamento') AS em_andamento,
          COUNT(*) FILTER (WHERE status = 'resolvido') AS resolvidos,
          COUNT(*) FILTER (WHERE status = 'fechado') AS fechados,
          COUNT(*) AS total
         FROM chamados ch WHERE ch.empresa_id = $1 AND ch.ativo = TRUE AND ${condicaoTecnico(2)}`, [empresa_id, req.usuario.id])
    ]);
    res.json({ clientes: cli.rows[0].n, fornecedores: 0, tecnologias: 0, chamados: ch.rows[0] });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao buscar resumo', detalhe: err.message });
  }
}

// /api/tecnologias: técnico só lê a lista (combo do chamado); cadastro é do administrador
function tecnologiasDoTecnico(req, res, next) {
  if (ehTecnico(req) && req.method !== 'GET') return negar(res);
  next();
}

// /api/agente (análise interna e resposta do agente ABAP): técnico só nos chamados dele
async function agenteDoTecnico(req, res, next) {
  if (!ehTecnico(req)) return next();
  try {
    const m = req.path.match(/^\/chamados\/(\d+)(\/|$)/);
    if (!m) return negar(res);
    if (!await chamadoDoTecnico(m[1], req.usuario.id)) return res.status(404).json({ erro: 'Chamado não encontrado' });
    next();
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao conferir o acesso', detalhe: err.message });
  }
}

module.exports = {
  ehTecnico, condicaoTecnico, apenasAdmin,
  chamadosDoTecnico, clientesDoTecnico, empresasDoTecnico, tecnologiasDoTecnico, agenteDoTecnico
};
