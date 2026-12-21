// Chamados de quem ocupa uma vaga do Conector (portal_papel = 'aluno'): pode abrir chamado e acompanhar
// SÓ os próprios — os que abriu no portal e os que o Conector abriu pela licença dele. Os da empresa toda
// continuam com o gestor, e aprovar chamado do Conector é só do gestor.
//
// v11.6 — atendente por área: o administrador marca na ficha do usuário do cliente as áreas que ele atende
// (usuarios.atende_areas, ex.: {ABAP,FIORI}). Ele passa a ver e atender também os chamados DA PRÓPRIA EMPRESA
// dessas áreas (categoria ou módulo do chamado), mesmo sendo usuário de licença: comentar, mudar status e
// encerrar, com o solicitante avisado por e-mail (lado "atendente", ver ladoDoRemetente). Aprovar continua
// só nos próprios.
// Usado em /api/chamados (inclusive anexos) e /api/atendimentos. O papel vem do banco, como no bloquear-aluno.
const pool = require('../db');

const AREAS_ATENDIMENTO = ['ABAP', 'FIORI'];

// Condição SQL "chamado da pessoa" ($n = id do usuário), para a listagem (alias ch) e para a conferência por id
const condicaoProprios = n =>
  `(ch.aberto_por_usuario_id = $${n} OR ch.licenca_id IN (SELECT id FROM licencas WHERE usuario_id = $${n}))`;

// Condição SQL "chamado de uma das áreas" ($n = text[] das áreas, alias ch). Quem chama limita à empresa.
const condicaoArea = n =>
  `(UPPER(COALESCE(ch.categoria, '')) = ANY($${n}::text[]) OR UPPER(COALESCE(ch.modulo, '')) = ANY($${n}::text[]))`;

// Listagem do usuário de vaga: os próprios e, se for atendente, os das áreas dele (a rota já limita à empresa)
const condicaoDoAluno = (nUsuario, nAreas) => nAreas
  ? `(${condicaoProprios(nUsuario)} OR ${condicaoArea(nAreas)})`
  : condicaoProprios(nUsuario);

const normalizarAreas = lista => [...new Set((Array.isArray(lista) ? lista : [])
  .map(a => String(a || '').trim().toUpperCase()).filter(a => AREAS_ATENDIMENTO.includes(a)))];

// Mesmo teste em JS, para a linha do chamado já lida
const chamadoNaArea = (ch, areas) => !!ch && Array.isArray(areas) && areas.length > 0 &&
  (areas.includes(String(ch.categoria || '').toUpperCase()) || areas.includes(String(ch.modulo || '').toUpperCase()));

/**
 * Lado de quem registra no chamado: 'atendente' quando o usuário do cliente atende a área do chamado da própria
 * empresa e o chamado não é dele (aí o aviso vai ao solicitante, como a equipe); senão o tipo do usuário.
 */
function ladoDoRemetente(req, ch) {
  const u = req.usuario || {};
  if (u.tipo !== 'cliente') return u.tipo;
  const atende = chamadoNaArea(ch, req.atendeAreas) && Number(ch.cliente_id) === Number(u.cliente_id) &&
    Number(ch.aberto_por_usuario_id) !== Number(u.id);
  return atende ? 'atendente' : 'cliente';
}

function chamadoDaRequisicao(req) {
  if (req.baseUrl.endsWith('/atendimentos')) {
    const m = req.path.match(/^\/chamado\/(\d+)/);
    if (m) return m[1];
    if (req.method === 'POST' && req.path === '/') return String((req.body || {}).chamado_id || '') || null;
    return null; // DELETE /:id de atendimento: cliente já não pode
  }
  const m = req.path.match(/^\/(\d+)(\/|$)/);
  return m ? m[1] : null;
}

async function chamadosDoAluno(req, res, next) {
  if (!req.usuario || req.usuario.tipo !== 'cliente') return next();
  try {
    const u = (await pool.query(
      'SELECT portal_papel, aprova_chamados_conector, atende_areas FROM usuarios WHERE id = $1', [req.usuario.id])).rows[0] || {};
    const areas = normalizarAreas(u.atende_areas);
    if (areas.length) req.atendeAreas = areas;
    if (u.portal_papel !== 'aluno') return next();
    req.soProprios = true;
    const id = chamadoDaRequisicao(req);
    if (id && !/^\d+$/.test(id)) return res.status(404).json({ erro: 'Chamado não encontrado' });
    // Aprovar é do gestor; o aluno só aprova os próprios chamados se o cliente o autorizou (aprova_chamados_conector).
    // O atendente por área não aprova chamado de outra pessoa.
    if (/^\/\d+\/aprovacao$/.test(req.path)) {
      if (!u.aprova_chamados_conector) {
        return res.status(403).json({ erro: 'A aprovação de chamados do Conector é feita pelo gestor do contrato.' });
      }
      const r = await pool.query(`SELECT 1 FROM chamados ch WHERE ch.id = $1 AND ${condicaoProprios(2)}`, [id, req.usuario.id]);
      if (!r.rows.length) return res.status(404).json({ erro: 'Chamado não encontrado' });
      return next();
    }
    if (id) {
      const r = areas.length
        ? await pool.query(
          `SELECT 1 FROM chamados ch WHERE ch.id = $1
              AND (${condicaoProprios(2)} OR (ch.cliente_id = $3 AND ${condicaoArea(4)}))`,
          [id, req.usuario.id, req.usuario.cliente_id || null, areas])
        : await pool.query(`SELECT 1 FROM chamados ch WHERE ch.id = $1 AND ${condicaoProprios(2)}`, [id, req.usuario.id]);
      if (!r.rows.length) return res.status(404).json({ erro: 'Chamado não encontrado' });
    }
    next();
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao conferir o acesso', detalhe: err.message });
  }
}

module.exports = chamadosDoAluno;
module.exports.condicaoProprios = condicaoProprios;
module.exports.condicaoArea = condicaoArea;
module.exports.condicaoDoAluno = condicaoDoAluno;
module.exports.chamadoDaRequisicao = chamadoDaRequisicao;
module.exports.chamadoNaArea = chamadoNaArea;
module.exports.ladoDoRemetente = ladoDoRemetente;
module.exports.normalizarAreas = normalizarAreas;
module.exports.AREAS_ATENDIMENTO = AREAS_ATENDIMENTO;
