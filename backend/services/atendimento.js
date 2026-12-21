/**
 * Registrar Atendimento — serviço único (v10.2).
 *
 * Antes o formulário tinha dois campos que se sobrepunham: "Tipo" (Comentário, Contato com cliente,
 * Escalamento, Solução) e "Mudar status". Cada entrada (portal, Ivy, Conector) gravava do seu jeito, em duas
 * chamadas, sem transação, gerando dois itens na timeline e às vezes dois e-mails.
 *
 * Agora há um campo só, a AÇÃO:
 *   comentario          grava o texto e mantém o status (chamado Aberto passa para Em andamento);
 *   aberto | em_andamento | aguardando_cliente | resolvido | fechado
 *                       muda o status; o texto é opcional (sem texto, a timeline recebe "Status alterado de X para Y").
 *
 * Tudo numa transação: atendimento (com status_anterior/status_novo quando o status muda), status do chamado,
 * data de fechamento (grava ao resolver/fechar, limpa ao voltar para um status ativo) e chamados_status_log.
 * Um item na timeline e, no máximo, um e-mail: equipe -> só o solicitante (cópia ao ABAP responsável);
 * cliente -> só o ABAP responsável (regra de notificarNovoAtendimento).
 *
 * Tipos antigos (contato_cliente, escalamento, solucao) não são mais gravados; o histórico continua com o rótulo
 * original na tela. Escalar = trocar o responsável (PUT /chamados/:id/responsavel).
 */
const pool = require('../db');
const { notificarNovoAtendimento } = require('./email');

const ROTULO_STATUS = {
  aberto: 'Aberto', em_andamento: 'Em andamento', aguardando_cliente: 'Aguardando cliente',
  resolvido: 'Resolvido', fechado: 'Fechado'
};
const STATUS = Object.keys(ROTULO_STATUS);
const ACOES = ['comentario', ...STATUS];
const ENCERRADOS = ['resolvido', 'fechado'];
const RE_REQUEST = /^[A-Z0-9]{3}K[A-Z0-9]{6}$/;

class AtendimentoErro extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status; }
}

// Tipos antigos (tela anterior, Ivy, integrações) viram a ação nova
function acaoDeTipoAntigo(tipo) {
  const t = String(tipo || '').trim().toLowerCase();
  if (t === 'solucao') return 'resolvido';
  return 'comentario'; // comentario, contato_cliente, escalamento, escalonamento
}

function normalizarAcao(acao) {
  const a = String(acao || 'comentario').trim().toLowerCase().replace(/\s+/g, '_');
  return a === 'reabrir' ? 'aberto' : a;
}

/**
 * @param {object} o
 * @param {object} o.chamado     linha de chamados (id, empresa_id, status, titulo, cliente_id, aberto_por_usuario_id,
 *                               solicitante_email, licenca_id, atribuido_para_usuario_id)
 * @param {object} o.usuario     { id, nome, tipo } quem registra (tipo 'cliente' = usuário do cliente)
 * @param {string} o.acao        'comentario' ou um dos 5 status
 * @param {string} [o.descricao] texto (obrigatório no comentário)
 * @param {number} [o.tempo]     minutos gastos
 * @param {string} [o.request]   request SAP (Conector): passa a ser a request do chamado
 * @param {string} [o.origem]    complemento da observação do log (ex.: 'Claude, Conector SAP')
 * @param {boolean} [o.notificar=true] false = sem e-mail (chamado interno do Conector)
 */
async function registrarAtendimento(o) {
  const ch = o.chamado;
  const usuario = o.usuario || {};
  const acao = normalizarAcao(o.acao);
  const descricao = typeof o.descricao === 'string' ? o.descricao.trim() : '';
  const tempo = Number.isInteger(o.tempo) && o.tempo >= 0 && o.tempo <= 6000 ? o.tempo : 0;
  const request = String(o.request || '').trim().toUpperCase();
  const isCliente = usuario.tipo === 'cliente';

  if (!ACOES.includes(acao)) throw new AtendimentoErro(400, `Ação inválida. Use: ${ACOES.join(', ')}.`);
  if (descricao.length > 20000) throw new AtendimentoErro(400, 'Descrição deve ter até 20.000 caracteres.');
  if (request && !RE_REQUEST.test(request)) throw new AtendimentoErro(400, 'Request inválida (ex.: UPDK970185).');
  if (acao === 'comentario' && !descricao) throw new AtendimentoErro(400, 'Escreva a descrição do atendimento.');
  // Comentário em chamado encerrado é aceito (como antes) e não reabre: reabrir é escolher um status ativo.

  // Status de destino: a ação, ou (comentário em chamado Aberto) Em andamento
  let statusNovo = acao === 'comentario' ? (ch.status === 'aberto' ? 'em_andamento' : null) : acao;
  if (statusNovo === ch.status) statusNovo = null;
  if (!statusNovo && !descricao) {
    return { semMudanca: true, mensagem: `O chamado #${ch.id} já está como ${ROTULO_STATUS[ch.status]}.`,
      chamado: { id: ch.id, status: ch.status } };
  }

  const nome = usuario.nome || 'usuário';
  // v11.6: tipo 'atendente' = usuário do cliente que atende a área do chamado (ex.: ABAP/Fiori) — fala como atendimento
  const quem = usuario.tipo === 'atendente' ? 'pelo atendente' : isCliente ? 'pelo cliente' : 'pela Marsh';
  const mudouPorAcao = acao !== 'comentario' && statusNovo;
  const texto = descricao ||
    `Status alterado de ${ROTULO_STATUS[ch.status] || ch.status} para ${ROTULO_STATUS[statusNovo]} ${quem} (${nome}).`;
  const tipo = mudouPorAcao ? 'atualizacao' : 'comentario';
  const encerra = statusNovo && ENCERRADOS.includes(statusNovo);
  const textoComRequest = request ? `${texto}\n\nRequest SAP: ${request}` : texto;

  const client = await pool.connect();
  let chamado = ch, atendimento;
  try {
    await client.query('BEGIN');
    if (statusNovo) {
      // A condição de status segura duas trocas simultâneas a partir do mesmo status
      const up = await client.query(
        `UPDATE chamados SET status = $1,
           data_fechamento = CASE WHEN $2 THEN COALESCE(data_fechamento, NOW()) ELSE NULL END,
           atualizado_por_usuario_id = $3, data_atualizacao = NOW()
         WHERE id = $4 AND empresa_id = $5 AND status = $6 RETURNING *`,
        [statusNovo, encerra, usuario.id || null, ch.id, ch.empresa_id, ch.status]);
      if (!up.rows.length) {
        await client.query('ROLLBACK');
        throw new AtendimentoErro(409, 'O status do chamado mudou enquanto isso. Abra de novo e confira.');
      }
      chamado = up.rows[0];
    }
    atendimento = (await client.query(
      `INSERT INTO atendimentos (chamado_id, usuario_id, tipo, descricao, tempo_gasto_minutos, data_atendimento,
         status_anterior, status_novo)
       VALUES ($1, $2, $3, $4, $5, NOW(), $6, $7) RETURNING *`,
      [ch.id, usuario.id || null, tipo, textoComRequest, tempo,
       statusNovo ? ch.status : null, statusNovo || null])).rows[0];
    if (statusNovo) {
      const obs = mudouPorAcao
        ? `${descricao ? descricao.slice(0, 500) : 'Status alterado'}${o.origem ? ` (${o.origem})` : ''}`
        : 'Mudança automática via atendimento (comentario)';
      await client.query(
        `INSERT INTO chamados_status_log (chamado_id, empresa_id, usuario_id, status_anterior, status_novo, observacao)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [ch.id, ch.empresa_id, usuario.id || null, ch.status, statusNovo, obs]);
    }
    // Chamado sem troca de status também fica com a data da última atualização (e a request, se veio)
    const upd = await client.query(
      `UPDATE chamados SET data_atualizacao = NOW(), atualizado_por_usuario_id = $2,
         request_sap = COALESCE($3::varchar, request_sap),
         request_sap_em = CASE WHEN $3::varchar IS NULL THEN request_sap_em ELSE NOW() END,
         request_sap_por_usuario_id = CASE WHEN $3::varchar IS NULL THEN request_sap_por_usuario_id ELSE $2::int END
       WHERE id = $1 RETURNING *`, [ch.id, usuario.id || null, request || null]);
    chamado = upd.rows[0] || chamado;
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }

  atendimento.usuario_nome = nome;
  if (o.notificar !== false) {
    notificarNovoAtendimento({
      atendimento, chamado, remetente_tipo: usuario.tipo || 'admin_empresa', remetente_nome: nome,
      empresa_id: ch.empresa_id
    }).catch(() => {});
  }

  const mensagem = statusNovo
    ? `Chamado #${ch.id}: ${ROTULO_STATUS[ch.status]} -> ${ROTULO_STATUS[statusNovo]}.`
    : `Atendimento registrado no chamado #${ch.id}.`;
  return { mensagem, atendimento, chamado: { id: chamado.id, status: chamado.status, data_fechamento: chamado.data_fechamento },
    statusAnterior: ch.status, statusNovo };
}

module.exports = { registrarAtendimento, acaoDeTipoAntigo, AtendimentoErro, ACOES, ROTULO_STATUS };
