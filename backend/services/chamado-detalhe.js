/**
 * Detalhe do chamado para o Claude ler pelo Conector SAP (v10.4): dados, timeline completa, anexos e,
 * só para a equipe Marsh, o histórico de status. Usado por:
 *   - /api/agente-servico/chamados/:id/detalhe   (modo interno Marsh, chave MRSH-AG)
 *   - /api/conector/chamados/:id/ver             (licença do cliente; só chamados do cliente da licença)
 * A timeline (atendimentos) é a mesma que o cliente vê no portal: não há comentário interno nela.
 * Análise interna, preparo e rascunhos do agente NÃO saem daqui (ficam em chamados_analises).
 */
const pool = require('../db');
const storage = require('./storage');

const LIMITE_TEXTO = 20000;
const corta = (t, max = LIMITE_TEXTO) => (typeof t === 'string' && t.length > max ? `${t.slice(0, max)}…` : t);

/**
 * Monta o detalhe do chamado. Quem chama já conferiu o acesso ao chamado.
 * @param {number} id
 * @param {{ equipe: boolean }} opcoes  equipe=true inclui o histórico de status (interno da Marsh)
 */
async function detalheChamado(id, { equipe }) {
  const ch = (await pool.query(
    `SELECT ch.id, ch.titulo, ch.status, ch.prioridade, ch.modulo, ch.sid, ch.tipo_demanda, ch.request_sap,
            ch.aprovacao_cliente, COALESCE(ch.origem, 'portal') AS origem, ch.solicitante_nome,
            ch.data_abertura, ch.data_atualizacao, ch.data_fechamento,
            ch.descricao, ch.pedido_original, ch.especificacao, ch.objetos_sap,
            COALESCE(cl.razao_social, cl.nome) AS cliente, ur.nome AS responsavel
     FROM chamados ch
     LEFT JOIN clientes cl ON cl.id = ch.cliente_id
     LEFT JOIN usuarios ur ON ur.id = ch.atribuido_para_usuario_id
     WHERE ch.id = $1 AND ch.ativo = TRUE`, [id])).rows[0];
  if (!ch) return null;

  // Autor de cada linha: usuário do portal (Marsh ou cliente) ou, sem usuário, o Conector SAP / sistema
  const atendimentos = (await pool.query(
    `SELECT a.id, a.tipo, a.descricao, a.data_atendimento, a.status_anterior, a.status_novo,
            u.nome AS autor, CASE WHEN u.tipo = 'cliente' OR u.cliente_id IS NOT NULL THEN 'cliente'
                                  WHEN u.id IS NULL THEN 'sistema' ELSE 'marsh' END AS lado
     FROM atendimentos a LEFT JOIN usuarios u ON u.id = a.usuario_id
     WHERE a.chamado_id = $1
     ORDER BY a.data_atendimento ASC, a.id ASC`, [id])).rows
    .map(a => ({ ...a, autor: a.autor || 'Conector SAP / sistema', descricao: corta(a.descricao) }));

  const anexos = (await pool.query(
    `SELECT a.id, a.nome_original AS nome, a.mime_type AS tipo, a.tamanho_bytes AS bytes, a.data_upload,
            COALESCE(u.nome, 'Conector SAP') AS enviado_por
     FROM chamados_anexos a LEFT JOIN usuarios u ON u.id = a.usuario_id
     WHERE a.chamado_id = $1 ORDER BY a.data_upload ASC, a.id ASC`, [id])).rows;

  const saida = {
    ...ch,
    numero: `#${ch.id}`,
    descricao: corta(ch.descricao),
    pedido_original: corta(ch.pedido_original),
    especificacao: corta(ch.especificacao, 60000),
    atendimentos,
    anexos
  };

  if (equipe) {
    saida.status_log = (await pool.query(
      `SELECT l.status_anterior, l.status_novo, l.observacao, l.data_mudanca, COALESCE(u.nome, 'sistema') AS por
       FROM chamados_status_log l LEFT JOIN usuarios u ON u.id = l.usuario_id
       WHERE l.chamado_id = $1 ORDER BY l.data_mudanca ASC`, [id])).rows
      .map(l => ({ ...l, observacao: corta(l.observacao, 2000) }));
  }
  return saida;
}

/** Link temporário de um anexo do chamado (null se o anexo não é do chamado). */
async function linkAnexo(chamadoId, anexoId) {
  const a = (await pool.query(
    'SELECT storage_key, nome_original, mime_type, tamanho_bytes FROM chamados_anexos WHERE id = $1 AND chamado_id = $2',
    [anexoId, chamadoId])).rows[0];
  if (!a) return null;
  if (!storage.disponivel) {
    const e = new Error('Storage indisponível.');
    e.status = 503;
    throw e;
  }
  return { url: await storage.getDownloadUrl(a.storage_key, a.nome_original), nome: a.nome_original,
    tipo: a.mime_type, bytes: a.tamanho_bytes };
}

module.exports = { detalheChamado, linkAnexo };
