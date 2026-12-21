/**
 * Agente ABAP — Claude Code agendado na máquina da Marsh que analisa os chamados abertos pelo Conector SAP.
 *
 * /api/agente-servico (chave do agente no cabeçalho Authorization: Bearer MRSH-AG-..., sem login):
 *   GET  /chamados/pendentes            chamados do Conector em aberto e ainda sem análise (até 10, mais antigos primeiro)
 *   GET  /chamados/:id/anexos/:aid      link temporário para baixar um anexo do chamado
 *   POST /chamados/:id/analise          { analise (markdown), resumo?: { complexidade, horas, risco, cerebro },
 *                                         resposta?: texto ao solicitante (RASCUNHO; só sai quando a equipe envia) }
 *                                       grava (ou substitui) a análise interna e avisa os administradores por e-mail
 *   GET  /chamados/preparar             chamados com request SAP informada e sem preparo para ela
 *   POST /chamados/:id/preparo          { request, preparo (markdown) } preparo interno do desenvolvimento
 *   GET  /clientes                      clientes ativos (onde abrir chamado interno)
 *   POST /chamados/interno              chamado ABAP aberto pelo consultor Marsh no próprio nome (origem 'interno')
 *   POST /chamados/:id/andamento        ajuste feito + request na timeline (sem e-mail)
 *   POST /chamados/:id/encerrar-interno encerra o chamado interno (sem e-mail)
 *   POST /chamados/:id/status-interno   { status: aberto|em_andamento|aguardando_cliente, texto? } (sem e-mail)
 *   GET  /chamados/internos             chamados internos do autor (abertos; todos=true para todos)
 *   GET  /chamados/:id/detalhe          (v10.4) chamado inteiro: dados, timeline, anexos e histórico de status
 *                                       (administrador total: qualquer chamado; demais: o seu chamado interno)
 *   (v10.2) ADMINISTRADOR TOTAL: quando o autor_email é o DONO da chave (quem a criou) e é super usuário, as rotas
 *   andamento / status-interno / encerrar-interno / internos valem para QUALQUER chamado da empresa (inclusive os
 *   abertos pelo cliente) e QUALQUER status, inclusive reabrir. Em chamado que não é interno o solicitante recebe
 *   o aviso por e-mail (só ele). O poder vem da chave + usuário, não só do e-mail informado.
 *   GET  /cerebro/:cliente_id?desde=N   notas do Cérebro compartilhado do cliente com versão > N (máquina da Marsh)
 *   POST /cerebro/:cliente_id           { notas: [{ caminho, conteudo, hash, hash_base, removido? }] } grava/remove notas
 * /api/agente (login da equipe):
 *   GET|POST /chaves, DELETE /chaves/:id   (administrador) a chave aparece em texto só na criação
 *   GET  /chamados/:id/analise          análise interna, rascunho/resposta enviada e preparo (a equipe vê; o cliente nunca)
 *   POST /chamados/:id/resposta         { texto, reply_to } envia a resposta ao solicitante: vira atendimento e e-mail
 */
const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const pool = require('../db');
const storage = require('../services/storage');
const email = require('../services/email');
const cerebro = require('../services/cerebro');
const { registrarAtendimento, AtendimentoErro, ACOES } = require('../services/atendimento');
const { detalheChamado } = require('../services/chamado-detalhe');

const hashChave = c => crypto.createHash('sha256').update(String(c || '').trim()).digest('hex');
const ehAdmin = t => t === 'admin_empresa' || t === 'admin_sistema';
const COMPLEXIDADES = ['baixa', 'media', 'alta'];
const STATUS_ABERTOS = ['aberto', 'em_andamento', 'aguardando_cliente'];
const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Request SAP: <SID>K + 6 caracteres (ECC UPDK955200; Rise PRDK9Y020H, com letras)
const RE_REQUEST = /^[A-Z0-9]{3}K[A-Z0-9]{6}$/;
const textoOpcional = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

// ============================== SERVIÇO (chave do agente) ==============================
const servico = express.Router();
servico.use(express.json({ limit: '1mb' }));
servico.use(rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
  message: { erro: 'Muitas requisições do agente. Tente em instantes.' } }));

servico.use(async (req, res, next) => {
  const m = /^Bearer\s+MRSH-AG-([a-f0-9]{32})$/i.exec(req.headers.authorization || '');
  if (!m) return res.status(401).json({ erro: 'Chave do agente ausente ou inválida.' });
  try {
    const k = (await pool.query(
      'UPDATE agente_chaves SET ultimo_uso = NOW() WHERE chave_hash = $1 AND revogada = FALSE RETURNING id, empresa_id, criado_por_usuario_id',
      [hashChave(`MRSH-AG-${m[1].toLowerCase()}`)])).rows[0];
    if (!k) return res.status(401).json({ erro: 'Chave do agente revogada ou desconhecida.' });
    req.agente = k;
    next();
  } catch (err) { next(err); }
});

async function chamadoDoAgente(req) {
  return (await pool.query(
    `SELECT ch.id, ch.empresa_id, ch.titulo, ch.atribuido_para_usuario_id FROM chamados ch
     WHERE ch.id = $1 AND ch.empresa_id = $2 AND ch.origem = 'conector' AND ch.ativo = TRUE`,
    [req.params.id, req.agente.empresa_id])).rows[0] || null;
}

// ---- Cérebro compartilhado: a máquina da Marsh publica e recebe as notas de Programas/Processos do cliente ----
async function clienteDoAgente(req) {
  const id = Number(req.params.cliente_id);
  if (!Number.isInteger(id) || id <= 0) return null;
  return (await pool.query('SELECT id FROM clientes WHERE id = $1 AND empresa_id = $2',
    [id, req.agente.empresa_id])).rows[0] || null;
}

servico.get('/cerebro/:cliente_id', async (req, res) => {
  try {
    const cli = await clienteDoAgente(req);
    if (!cli) return res.status(404).json({ erro: 'Cliente não encontrado.' });
    res.json(await cerebro.baixar(cli.id, req.query.desde));
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao baixar o Cérebro', detalhe: err.message });
  }
});

servico.post('/cerebro/:cliente_id', async (req, res) => {
  try {
    const cli = await clienteDoAgente(req);
    if (!cli) return res.status(404).json({ erro: 'Cliente não encontrado.' });
    const { erro, itens } = cerebro.lerLote(req.body?.notas, true);
    if (erro) return res.status(400).json({ erro });
    res.json({ resultados: await cerebro.gravar({ empresa_id: req.agente.empresa_id, cliente_id: cli.id, itens,
                                                  autor: 'Marsh (Daniel)' }) });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao gravar no Cérebro', detalhe: err.message });
  }
});

servico.get('/chamados/pendentes', async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT ch.id, ch.titulo, ch.status, ch.prioridade, ch.sid, ch.modulo, ch.tipo_demanda, ch.aprovacao_cliente,
              ch.pedido_original, ch.especificacao, ch.objetos_sap, ch.solicitante_nome, ch.data_abertura,
              COALESCE(cl.razao_social, cl.nome) AS cliente_nome, ch.cliente_id,
              COALESCE((SELECT json_agg(json_build_object('id', a.id, 'nome', a.nome_original, 'tipo', a.mime_type,
                        'bytes', a.tamanho_bytes) ORDER BY a.id) FROM chamados_anexos a WHERE a.chamado_id = ch.id), '[]') AS anexos
       FROM chamados ch JOIN clientes cl ON cl.id = ch.cliente_id
       WHERE ch.empresa_id = $1 AND ch.origem = 'conector' AND ch.ativo = TRUE AND ch.status = ANY($2)
         AND ch.aprovacao_cliente IS DISTINCT FROM 'recusado'
         AND NOT EXISTS (SELECT 1 FROM chamados_analises x WHERE x.chamado_id = ch.id)
       ORDER BY ch.data_abertura, ch.id LIMIT 10`, [req.agente.empresa_id, STATUS_ABERTOS]);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao listar chamados pendentes', detalhe: err.message });
  }
});

servico.get('/chamados/:id/anexos/:aid', async (req, res) => {
  try {
    // v10.4: além do chamado do Conector (fila do agente), o administrador total baixa anexo de qualquer chamado
    // da empresa e o consultor, do seu chamado interno (autor_email na query, como em /chamados/internos)
    let permitido = !!(await chamadoDoAgente(req));
    if (!permitido && req.query.autor_email) {
      req.body = { autor_email: req.query.autor_email };
      const autor = await autorInterno(req);
      permitido = !!autor && !!(await chamadoAlvo(req, adminTotal(req, autor), autor));
    }
    if (!permitido) return res.status(404).json({ erro: 'Chamado não encontrado.' });
    const a = (await pool.query('SELECT storage_key, nome_original FROM chamados_anexos WHERE id = $1 AND chamado_id = $2',
      [req.params.aid, req.params.id])).rows[0];
    if (!a) return res.status(404).json({ erro: 'Anexo não encontrado.' });
    if (!storage.disponivel) return res.status(503).json({ erro: 'Storage indisponível.' });
    res.json({ url: await storage.getDownloadUrl(a.storage_key, a.nome_original), nome: a.nome_original });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao gerar o link do anexo', detalhe: err.message });
  }
});

servico.post('/chamados/:id/analise', async (req, res) => {
  const analise = typeof req.body?.analise === 'string' ? req.body.analise.trim() : '';
  if (analise.length < 20 || analise.length > 200000) return res.status(400).json({ erro: 'analise: markdown de 20 a 200.000 caracteres.' });
  const r0 = req.body?.resumo && typeof req.body.resumo === 'object' ? req.body.resumo : {};
  const resumo = {
    complexidade: COMPLEXIDADES.includes(String(r0.complexidade || '').toLowerCase()) ? String(r0.complexidade).toLowerCase() : null,
    horas: Number.isFinite(Number(r0.horas)) && Number(r0.horas) >= 0 && Number(r0.horas) <= 2000 ? Math.round(Number(r0.horas) * 10) / 10 : null,
    risco: r0.risco ? String(r0.risco).slice(0, 300) : null,
    cerebro: r0.cerebro && /^[A-Za-z0-9 _.\-]{1,80}$/.test(String(r0.cerebro)) ? String(r0.cerebro) : null
  };
  const resposta = textoOpcional(req.body?.resposta, 20000);
  try {
    const ch = await chamadoDoAgente(req);
    if (!ch) return res.status(404).json({ erro: 'Chamado do Conector não encontrado.' });
    // Reanálise sem resposta nova mantém o rascunho anterior
    const r = await pool.query(
      `INSERT INTO chamados_analises (chamado_id, empresa_id, analise, resumo, agente_chave_id, resposta_rascunho)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6)
       ON CONFLICT (chamado_id) DO UPDATE SET analise = EXCLUDED.analise, resumo = EXCLUDED.resumo,
         agente_chave_id = EXCLUDED.agente_chave_id, atualizado_em = NOW(),
         resposta_rascunho = COALESCE(EXCLUDED.resposta_rascunho, chamados_analises.resposta_rascunho)
       RETURNING (xmax = 0) AS nova`,
      [ch.id, ch.empresa_id, analise, JSON.stringify(resumo), req.agente.id, resposta]);
    const base = process.env.APP_URL || 'https://marshconsultoria.com.br';
    // Aviso só para o ABAP responsável pelo chamado (ou quem gerou a chave), não para toda a equipe
    email.notificarDonoAgente({
      agente_chave_id: req.agente.id,
      chamado: ch,
      assunto: `Agente ABAP: análise do chamado #${ch.id} — ${ch.titulo}`,
      titulo: `Análise do chamado #${ch.id}`,
      linhas: [['Chamado', `#${ch.id} — ${ch.titulo}`], ['Complexidade', resumo.complexidade],
        ['Estimativa', resumo.horas != null ? `${String(resumo.horas).replace('.', ',')} h` : null],
        ['Risco', resumo.risco], ['Cérebro', resumo.cerebro],
        ['Resposta ao solicitante', resposta ? 'Rascunho pronto: revise e envie no detalhe do chamado.' : null],
        ['Resumo', analise.replace(/[#*`>|]/g, '').slice(0, 700) + (analise.length > 700 ? '…' : '')]],
      link: `${base}/dashboard.html`
    }).catch(() => {});
    res.status(r.rows[0].nova ? 201 : 200).json({ mensagem: `Análise do chamado #${ch.id} gravada.` });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao gravar a análise', detalhe: err.message });
  }
});

// POST /chamados/:id/fechar — o agente (Claude do Daniel) encerra um chamado do Conector já entregue e testado:
// { texto } com a solução em linguagem do solicitante. Mesmo efeito do "Encerrar" da equipe no portal; o texto
// vai por e-mail só a quem abriu o chamado (cópia ao ABAP responsável). Autor = ABAP responsável pelo chamado.
servico.post('/chamados/:id/fechar', async (req, res) => {
  const texto = typeof req.body?.texto === 'string' ? req.body.texto.trim() : '';
  if (texto.length < 20 || texto.length > 20000) return res.status(400).json({ erro: 'texto: solução de 20 a 20.000 caracteres.' });
  try {
    const ch0 = await chamadoDoAgente(req);
    if (!ch0) return res.status(404).json({ erro: 'Chamado do Conector não encontrado.' });
    const ch = (await pool.query('SELECT * FROM chamados WHERE id = $1', [ch0.id])).rows[0];
    if (ch.status === 'resolvido' || ch.status === 'fechado') {
      return res.status(409).json({ erro: `O chamado #${ch.id} já está encerrado (${ch.status}).` });
    }
    const autorId = ch.atribuido_para_usuario_id || null;
    const nome = (autorId && (await pool.query('SELECT nome FROM usuarios WHERE id = $1', [autorId])).rows[0]?.nome) || 'Equipe Marsh';
    const descricao = `Chamado encerrado pela Marsh (${nome}).\n\n${texto}`;
    const client = await pool.connect();
    let chamado, atendimento;
    try {
      await client.query('BEGIN');
      const up = await client.query(
        `UPDATE chamados SET status = 'fechado', data_fechamento = NOW(), atualizado_por_usuario_id = $2, data_atualizacao = NOW()
         WHERE id = $1 AND status NOT IN ('resolvido', 'fechado') RETURNING *`, [ch.id, autorId]);
      if (!up.rows.length) {
        await client.query('ROLLBACK');
        return res.status(409).json({ erro: `O chamado #${ch.id} já está encerrado.` });
      }
      chamado = up.rows[0];
      atendimento = (await client.query(
        `INSERT INTO atendimentos (chamado_id, usuario_id, tipo, descricao, data_atendimento)
         VALUES ($1, $2, 'fechamento', $3, NOW()) RETURNING *`, [ch.id, autorId, descricao])).rows[0];
      await client.query(
        `INSERT INTO chamados_status_log (chamado_id, empresa_id, usuario_id, status_anterior, status_novo, observacao)
         VALUES ($1, $2, $3, $4, 'fechado', 'Encerrado pelo Agente ABAP (chave do agente)')`,
        [ch.id, ch.empresa_id, autorId, ch.status]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    email.notificarNovoAtendimento({
      atendimento, chamado, remetente_tipo: 'tecnico', remetente_nome: nome, empresa_id: chamado.empresa_id
    }).catch(() => {});
    res.json({ mensagem: `Chamado #${chamado.id} encerrado.`, status: chamado.status });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao encerrar o chamado', detalhe: err.message });
  }
});

// Request SAP informada no chamado e ainda sem preparo para ELA (trocar a request pede novo preparo)
servico.get('/chamados/preparar', async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT ch.id, ch.titulo, ch.sid, ch.modulo, ch.tipo_demanda, ch.request_sap, ch.objetos_sap, ch.especificacao,
              COALESCE(cl.razao_social, cl.nome) AS cliente_nome, x.analise, x.resumo
       FROM chamados ch JOIN clientes cl ON cl.id = ch.cliente_id JOIN chamados_analises x ON x.chamado_id = ch.id
       WHERE ch.empresa_id = $1 AND ch.origem = 'conector' AND ch.ativo = TRUE AND ch.status = ANY($2)
         AND ch.aprovacao_cliente IS DISTINCT FROM 'recusado' AND ch.request_sap IS NOT NULL
         AND x.preparo_request IS DISTINCT FROM ch.request_sap
       ORDER BY ch.request_sap_em, ch.id LIMIT 10`, [req.agente.empresa_id, STATUS_ABERTOS]);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao listar chamados para preparar', detalhe: err.message });
  }
});

servico.post('/chamados/:id/preparo', async (req, res) => {
  const preparo = typeof req.body?.preparo === 'string' ? req.body.preparo.trim() : '';
  const request = String(req.body?.request || '').trim().toUpperCase();
  if (preparo.length < 20 || preparo.length > 200000) return res.status(400).json({ erro: 'preparo: markdown de 20 a 200.000 caracteres.' });
  if (!RE_REQUEST.test(request)) return res.status(400).json({ erro: 'request inválida (ex.: UPDK955200).' });
  try {
    const ch = await chamadoDoAgente(req);
    if (!ch) return res.status(404).json({ erro: 'Chamado do Conector não encontrado.' });
    const r = await pool.query(
      `UPDATE chamados_analises x SET preparo = $1, preparo_request = $2, preparo_em = NOW()
       FROM chamados ch WHERE x.chamado_id = $3 AND ch.id = x.chamado_id AND ch.request_sap = $2
       RETURNING x.chamado_id`, [preparo, request, ch.id]);
    if (!r.rows.length) return res.status(409).json({ erro: 'A request do chamado mudou ou o chamado ainda não tem análise.' });
    const base = process.env.APP_URL || 'https://marshconsultoria.com.br';
    email.notificarDonoAgente({
      agente_chave_id: req.agente.id,
      chamado: ch,
      assunto: `Agente ABAP: desenvolvimento do chamado #${ch.id} preparado (${request})`,
      titulo: `Preparo do chamado #${ch.id}`,
      linhas: [['Chamado', `#${ch.id} — ${ch.titulo}`], ['Request', request],
        ['Próximo passo', 'Revisar o diff e gravar no DEV (conector sap, com a request).'],
        ['Resumo', preparo.replace(/[#*`>|]/g, '').slice(0, 700) + (preparo.length > 700 ? '…' : '')]],
      link: `${base}/dashboard.html`
    }).catch(() => {});
    res.json({ mensagem: `Preparo do chamado #${ch.id} gravado.` });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao gravar o preparo', detalhe: err.message });
  }
});

// ============================== CHAMADOS INTERNOS (chave do agente) ==============================
// O consultor da Marsh abre pelo Claude (Conector SAP em modo interno) um chamado ABAP no cliente, no PRÓPRIO
// nome, e registra cada ajuste feito (o que mudou + request SAP). origem 'interno': não passa por aprovação do
// gestor, não entra na fila de análise do agente e não envia e-mail — fica na timeline do chamado (o cliente vê
// no portal). Autor e responsável = usuário da equipe indicado por autor_email (mesma empresa da chave).
const TIPOS_INTERNO = ['melhoria', 'erro', 'nova_funcionalidade', 'duvida'];
const MODULOS_INTERNO = ['FI', 'CO', 'SD', 'MM', 'PP', 'PM', 'QM', 'HR', 'BASIS', 'ABAP', 'FIORI', 'CPI', 'FISCAL', 'OUTRO'];
const PRIORIDADES_INTERNO = ['baixa', 'media', 'alta', 'critica'];
const RE_SID = /^[A-Z0-9]{3}$/;

async function autorInterno(req) {
  const emailAutor = String(req.body?.autor_email || '').trim().toLowerCase();
  if (!RE_EMAIL.test(emailAutor)) return null;
  // v10.5: junto, os clientes que o consultor atende (usuarios_clientes_atendidos)
  return (await pool.query(
    `SELECT u.id, u.nome, u.tipo, u.super_usuario,
            COALESCE((SELECT array_agg(a.cliente_id) FROM usuarios_clientes_atendidos a WHERE a.usuario_id = u.id), '{}')
              AS clientes_atendidos
       FROM usuarios u WHERE LOWER(u.email) = $1 AND u.empresa_id = $2 AND u.ativo = TRUE
       AND COALESCE(u.tipo, '') <> 'cliente' AND u.cliente_id IS NULL`, [emailAutor, req.agente.empresa_id])).rows[0] || null;
}

// v10.2 — administrador total: o autor é o dono da chave (quem a criou no portal) E é super usuário. Só assim:
// trocar MARSH_AUTOR_EMAIL numa chave de outra pessoa não dá esse poder.
const adminTotal = (req, autor) => !!autor && autor.super_usuario === true
  && Number(autor.id) === Number(req.agente.criado_por_usuario_id);

// v10.5 — consultor que atende o cliente do chamado (ficha do usuário > Clientes que atende): nesse chamado age
// como o administrador total (qualquer origem e qualquer status, solicitante avisado por e-mail), só nos seus clientes.
const atendeCliente = (autor, clienteId) => !!autor && clienteId != null
  && (autor.clientes_atendidos || []).map(Number).includes(Number(clienteId));
// Poder pleno no chamado: administrador total ou consultor que atende o cliente dele
const plenoNoChamado = (admin, autor, ch) => !!ch && (admin || atendeCliente(autor, ch.cliente_id));

// Chamado que o autor pode mexer: o administrador total, qualquer chamado ativo da empresa; os demais, o interno
// e (v10.5) qualquer chamado dos clientes que atendem.
async function chamadoAlvo(req, admin, autor) {
  if (!admin && !(autor?.clientes_atendidos || []).length) return chamadoInterno(req);
  const ch = (await pool.query(`SELECT * FROM chamados WHERE id = $1 AND empresa_id = $2 AND ativo = TRUE`,
    [req.params.id, req.agente.empresa_id])).rows[0] || null;
  if (!ch || admin || ch.origem === 'interno' || atendeCliente(autor, ch.cliente_id)) return ch;
  return null;
}

// Administrador total: grava pelo serviço único (services/atendimento.js). Chamado interno segue sem e-mail;
// chamado do cliente avisa só o solicitante (regra do notificarNovoAtendimento).
async function atendimentoAdmin(res, ch, autor, { acao, texto, request, minutos }) {
  try {
    const r = await registrarAtendimento({
      chamado: ch, usuario: { id: autor.id, nome: autor.nome, tipo: autor.tipo || 'admin_empresa' },
      acao, descricao: texto, request, tempo: minutos, origem: 'Claude, Conector SAP',
      notificar: ch.origem !== 'interno'
    });
    return res.status(r.semMudanca ? 200 : 201).json({
      id: r.atendimento?.id || null, status: r.chamado.status,
      mensagem: `${r.mensagem}${request ? ` Request ${request}.` : ''}${ch.origem !== 'interno' && !r.semMudanca ? ' Solicitante avisado por e-mail.' : ''}`
    });
  } catch (err) {
    if (err instanceof AtendimentoErro) return res.status(err.status).json({ erro: err.message });
    throw err;
  }
}

async function chamadoInterno(req) {
  return (await pool.query(
    `SELECT * FROM chamados WHERE id = $1 AND empresa_id = $2 AND origem = 'interno' AND ativo = TRUE`,
    [req.params.id, req.agente.empresa_id])).rows[0] || null;
}

// GET /clientes — clientes ativos da empresa (para escolher onde abrir o chamado)
servico.get('/clientes', async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT id, nome, razao_social FROM clientes WHERE empresa_id = $1 AND COALESCE(ativo, TRUE) = TRUE ORDER BY nome`,
      [req.agente.empresa_id]);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao listar clientes', detalhe: err.message });
  }
});

// POST /chamados/interno — { autor_email, cliente (id ou nome), titulo, tipo, modulo, prioridade?, pedido,
//   especificacao?, objetos?: [{tipo, nome}], sid?, request? }
servico.post('/chamados/interno', async (req, res) => {
  const b = req.body || {};
  const titulo = typeof b.titulo === 'string' ? b.titulo.trim() : '';
  const tipo = String(b.tipo || '').trim().toLowerCase();
  const modulo = String(b.modulo || '').trim().toUpperCase();
  const prioridade = String(b.prioridade || 'media').trim().toLowerCase();
  const pedido = typeof b.pedido === 'string' ? b.pedido.trim() : '';
  const especificacao = textoOpcional(b.especificacao, 200000);
  const sid = String(b.sid || '').trim().toUpperCase();
  const request = String(b.request || '').trim().toUpperCase();
  if (titulo.length < 5 || titulo.length > 200) return res.status(400).json({ erro: 'titulo: de 5 a 200 caracteres.' });
  if (!TIPOS_INTERNO.includes(tipo)) return res.status(400).json({ erro: `tipo deve ser um de: ${TIPOS_INTERNO.join(', ')}.` });
  if (!MODULOS_INTERNO.includes(modulo)) return res.status(400).json({ erro: `modulo deve ser um de: ${MODULOS_INTERNO.join(', ')}.` });
  if (!PRIORIDADES_INTERNO.includes(prioridade)) return res.status(400).json({ erro: `prioridade deve ser uma de: ${PRIORIDADES_INTERNO.join(', ')}.` });
  if (pedido.length < 5 || pedido.length > 20000) return res.status(400).json({ erro: 'pedido: de 5 a 20.000 caracteres.' });
  if (sid && !RE_SID.test(sid)) return res.status(400).json({ erro: 'sid inválido (ex.: PRD).' });
  if (request && !RE_REQUEST.test(request)) return res.status(400).json({ erro: 'request inválida (ex.: PRDK9Y020H).' });
  const objetos = [];
  for (const o of Array.isArray(b.objetos) ? b.objetos.slice(0, 100) : []) {
    const nome = String(o?.nome || '').trim().toUpperCase();
    if (/^[A-Z0-9_/]{1,60}$/.test(nome)) objetos.push({ tipo: String(o?.tipo || '').trim().toUpperCase().slice(0, 10), nome });
  }
  try {
    const autor = await autorInterno(req);
    if (!autor) return res.status(400).json({ erro: 'autor_email não é um usuário ativo da equipe Marsh.' });
    const ref = String(b.cliente ?? '').trim();
    if (!ref) return res.status(400).json({ erro: 'cliente obrigatório (id ou nome).' });
    const clientes = (await pool.query(
      `SELECT id, nome, razao_social FROM clientes WHERE empresa_id = $1 AND COALESCE(ativo, TRUE) = TRUE
         AND (CAST(id AS TEXT) = $2 OR nome ILIKE $3 OR razao_social ILIKE $3) ORDER BY id LIMIT 5`,
      [req.agente.empresa_id, ref, `%${ref.replace(/[%_\\]/g, '\\$&')}%`])).rows;
    const exato = clientes.find(c => String(c.id) === ref);
    if (!exato && clientes.length !== 1) {
      return res.status(400).json({ erro: clientes.length ? `Cliente ambíguo: ${clientes.map(c => `${c.id} ${c.nome}`).join('; ')}` : 'Cliente não encontrado.' });
    }
    const cli = exato || clientes[0];
    const descricao = especificacao ? `${pedido}\n\n---\n\n${especificacao}` : pedido;
    const client = await pool.connect();
    let chamado;
    try {
      await client.query('BEGIN');
      chamado = (await client.query(
        `INSERT INTO chamados (empresa_id, cliente_id, aberto_por_usuario_id, atribuido_para_usuario_id, titulo, descricao,
           prioridade, categoria, status, ativo, origem, sid, modulo, tipo_demanda, pedido_original, especificacao,
           objetos_sap, solicitante_nome, request_sap, request_sap_em, request_sap_por_usuario_id)
         VALUES ($1, $2, $3, $3, $4, $5, $6, 'ABAP', 'em_andamento', TRUE, 'interno', $7, $8, $9, $10, $11, $12::jsonb, $13,
           $14::varchar, CASE WHEN $14::varchar IS NULL THEN NULL ELSE NOW() END, CASE WHEN $14::varchar IS NULL THEN NULL ELSE $3::int END)
         RETURNING *`,
        [req.agente.empresa_id, cli.id, autor.id, titulo, descricao, prioridade, sid || null, modulo, tipo, pedido,
         especificacao, JSON.stringify(objetos), autor.nome, request || null])).rows[0];
      await client.query(
        `INSERT INTO chamados_status_log (chamado_id, empresa_id, usuario_id, status_anterior, status_novo, observacao)
         VALUES ($1, $2, $3, NULL, 'em_andamento', $4)`,
        [chamado.id, chamado.empresa_id, autor.id, `Chamado ABAP aberto por ${autor.nome} (Claude, Conector SAP interno)`]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    res.status(201).json({ id: chamado.id, numero: `#${chamado.id}`, status: chamado.status,
      cliente: cli.razao_social || cli.nome, mensagem: `Chamado #${chamado.id} aberto em ${cli.nome} no nome de ${autor.nome}.` });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao abrir o chamado interno', detalhe: err.message });
  }
});

// POST /chamados/:id/andamento — { autor_email, texto, request?, tempo_minutos?, acao? } registra o ajuste na timeline
// (sem e-mail). Com request, ela passa a ser a request do chamado.
// v10.2: acao (comentario | aberto | em_andamento | aguardando_cliente | resolvido | fechado) muda o status junto.
// Administrador total: qualquer chamado e qualquer ação; os demais, só o chamado interno ainda aberto.
servico.post('/chamados/:id/andamento', async (req, res) => {
  const texto = typeof req.body?.texto === 'string' ? req.body.texto.trim() : '';
  const request = String(req.body?.request || '').trim().toUpperCase();
  const minutos = Number.isInteger(req.body?.tempo_minutos) && req.body.tempo_minutos >= 0 && req.body.tempo_minutos <= 6000
    ? req.body.tempo_minutos : 0;
  if (texto.length < 10 || texto.length > 20000) return res.status(400).json({ erro: 'texto: de 10 a 20.000 caracteres.' });
  if (request && !RE_REQUEST.test(request)) return res.status(400).json({ erro: 'request inválida (ex.: PRDK9Y020H).' });
  try {
    const autor = await autorInterno(req);
    if (!autor) return res.status(400).json({ erro: 'autor_email não é um usuário ativo da equipe Marsh.' });
    const admin = adminTotal(req, autor);
    const ch = await chamadoAlvo(req, admin, autor);
    if (!ch) return res.status(404).json({ erro: admin ? 'Chamado não encontrado.' : 'Chamado interno não encontrado.' });
    const acao = String(req.body?.acao || 'comentario').trim().toLowerCase();
    // v10.5: o consultor que atende o cliente tem o mesmo poder do administrador total nesse chamado
    if (plenoNoChamado(admin, autor, ch)) return await atendimentoAdmin(res, ch, autor, { acao, texto, request, minutos });
    if (acao !== 'comentario' && !STATUS_ABERTOS.includes(acao)) {
      return res.status(400).json({ erro: `acao deve ser comentario ou ${STATUS_ABERTOS.join(', ')} (para encerrar use encerrar-interno).` });
    }
    if (ch.status === 'resolvido' || ch.status === 'fechado') {
      return res.status(409).json({ erro: `O chamado #${ch.id} já está encerrado (${ch.status}).` });
    }
    if (acao !== 'comentario') return await atendimentoAdmin(res, { ...ch }, autor, { acao, texto, request, minutos });
    const descricao = request ? `${texto}\n\nRequest SAP: ${request}` : texto;
    const at = (await pool.query(
      `INSERT INTO atendimentos (chamado_id, usuario_id, tipo, descricao, tempo_gasto_minutos, data_atendimento)
       VALUES ($1, $2, 'comentario', $3, $4, NOW()) RETURNING id`, [ch.id, autor.id, descricao, minutos])).rows[0];
    await pool.query(
      `UPDATE chamados SET data_atualizacao = NOW(), atualizado_por_usuario_id = $2,
         request_sap = COALESCE($3::varchar, request_sap),
         request_sap_em = CASE WHEN $3::varchar IS NULL THEN request_sap_em ELSE NOW() END,
         request_sap_por_usuario_id = CASE WHEN $3::varchar IS NULL THEN request_sap_por_usuario_id ELSE $2::int END
       WHERE id = $1`, [ch.id, autor.id, request || null]);
    res.status(201).json({ id: at.id, mensagem: `Andamento registrado no chamado #${ch.id}${request ? ` (request ${request})` : ''}.` });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao registrar o andamento', detalhe: err.message });
  }
});

// POST /chamados/:id/encerrar-interno — { autor_email, texto } encerra o chamado interno (sem e-mail)
servico.post('/chamados/:id/encerrar-interno', async (req, res) => {
  const texto = typeof req.body?.texto === 'string' ? req.body.texto.trim() : '';
  if (texto.length < 10 || texto.length > 20000) return res.status(400).json({ erro: 'texto: de 10 a 20.000 caracteres.' });
  try {
    const autor = await autorInterno(req);
    if (!autor) return res.status(400).json({ erro: 'autor_email não é um usuário ativo da equipe Marsh.' });
    const admin = adminTotal(req, autor);
    const ch = await chamadoAlvo(req, admin, autor);
    if (!ch) return res.status(404).json({ erro: admin ? 'Chamado não encontrado.' : 'Chamado interno não encontrado.' });
    let atendimento, chamadoFechado;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const up = await client.query(
        `UPDATE chamados SET status = 'fechado', data_fechamento = NOW(), atualizado_por_usuario_id = $2, data_atualizacao = NOW()
         WHERE id = $1 AND status NOT IN ('resolvido', 'fechado') RETURNING *`, [ch.id, autor.id]);
      if (!up.rows.length) {
        await client.query('ROLLBACK');
        return res.status(409).json({ erro: `O chamado #${ch.id} já está encerrado.` });
      }
      chamadoFechado = up.rows[0];
      atendimento = (await client.query(
        `INSERT INTO atendimentos (chamado_id, usuario_id, tipo, descricao, data_atendimento, status_anterior, status_novo)
         VALUES ($1, $2, 'fechamento', $3, NOW(), $4, 'fechado') RETURNING *`, [ch.id, autor.id, texto, ch.status])).rows[0];
      await client.query(
        `INSERT INTO chamados_status_log (chamado_id, empresa_id, usuario_id, status_anterior, status_novo, observacao)
         VALUES ($1, $2, $3, $4, 'fechado', $5)`,
        [ch.id, ch.empresa_id, autor.id, ch.status, `Encerrado por ${autor.nome} (Claude, Conector SAP${ch.origem === 'interno' ? ' interno' : ''})`]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    // Chamado do cliente encerrado pelo administrador: avisa só o solicitante
    const avisa = ch.origem !== 'interno';
    if (avisa) {
      email.notificarNovoAtendimento({ atendimento, chamado: chamadoFechado, remetente_tipo: autor.tipo || 'admin_empresa',
        remetente_nome: autor.nome, empresa_id: ch.empresa_id }).catch(() => {});
    }
    res.json({ mensagem: `Chamado #${ch.id} encerrado.${avisa ? ' Solicitante avisado por e-mail.' : ''}`, status: 'fechado' });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao encerrar o chamado interno', detalhe: err.message });
  }
});

// POST /chamados/:id/status-interno — { autor_email, status, texto? } muda o status de um chamado interno ainda
// aberto entre aberto / em_andamento / aguardando_cliente (sem e-mail). Encerrar continua sendo /encerrar-interno.
// Registra no log de status e, com texto, na timeline.
// v10.2: o administrador total muda qualquer chamado para qualquer um dos 5 status (inclusive reabrir um encerrado).
servico.post('/chamados/:id/status-interno', async (req, res) => {
  const status = String(req.body?.status || '').trim().toLowerCase();
  const texto = typeof req.body?.texto === 'string' ? req.body.texto.trim().slice(0, 20000) : '';
  try {
    const autor = await autorInterno(req);
    if (!autor) return res.status(400).json({ erro: 'autor_email não é um usuário ativo da equipe Marsh.' });
    const admin = adminTotal(req, autor);
    // v10.5: o consultor que atende o cliente do chamado também muda para qualquer um dos 5 status
    const chP = (admin || autor.clientes_atendidos.length) ? await chamadoAlvo(req, admin, autor) : null;
    if (admin || plenoNoChamado(admin, autor, chP)) {
      if (!ACOES.includes(status) || status === 'comentario') {
        return res.status(400).json({ erro: 'status deve ser um de: aberto, em_andamento, aguardando_cliente, resolvido, fechado.' });
      }
      if (!chP) return res.status(404).json({ erro: 'Chamado não encontrado.' });
      return await atendimentoAdmin(res, chP, autor, { acao: status, texto, request: '', minutos: 0 });
    }
    if (!STATUS_ABERTOS.includes(status)) {
      return res.status(400).json({ erro: `status deve ser um de: ${STATUS_ABERTOS.join(', ')} (para encerrar use encerrar-interno).` });
    }
    const ch = await chamadoInterno(req);
    if (!ch) return res.status(404).json({ erro: 'Chamado interno não encontrado.' });
    if (ch.status === 'resolvido' || ch.status === 'fechado') {
      return res.status(409).json({ erro: `O chamado #${ch.id} já está encerrado (${ch.status}).` });
    }
    if (ch.status === status) return res.json({ mensagem: `O chamado #${ch.id} já está como ${status}.`, status });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const up = await client.query(
        `UPDATE chamados SET status = $3, atualizado_por_usuario_id = $2, data_atualizacao = NOW()
         WHERE id = $1 AND status = $4 RETURNING id`, [ch.id, autor.id, status, ch.status]);
      if (!up.rows.length) {
        await client.query('ROLLBACK');
        return res.status(409).json({ erro: `O status do chamado #${ch.id} mudou enquanto isso; tente de novo.` });
      }
      if (texto) {
        await client.query(
          `INSERT INTO atendimentos (chamado_id, usuario_id, tipo, descricao, data_atendimento)
           VALUES ($1, $2, 'comentario', $3, NOW())`, [ch.id, autor.id, texto]);
      }
      await client.query(
        `INSERT INTO chamados_status_log (chamado_id, empresa_id, usuario_id, status_anterior, status_novo, observacao)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [ch.id, ch.empresa_id, autor.id, ch.status, status, `Status alterado por ${autor.nome} (Claude, Conector SAP interno)`]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    res.json({ mensagem: `Chamado #${ch.id}: ${ch.status} -> ${status}.`, status });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao mudar o status do chamado interno', detalhe: err.message });
  }
});

// GET /chamados/internos?autor_email=&todos= — chamados internos abertos (ou todos) do autor
servico.get('/chamados/internos', async (req, res) => {
  try {
    req.body = { autor_email: req.query.autor_email };
    const autor = await autorInterno(req);
    if (!autor) return res.status(400).json({ erro: 'autor_email não é um usuário ativo da equipe Marsh.' });
    const todos = req.query.todos === 'true';
    // v10.2: administrador total vê todos os chamados da empresa (internos, do Conector e do portal)
    // v10.5: o consultor vê os seus internos e todos os chamados dos clientes que atende
    const admin = adminTotal(req, autor);
    const r = await pool.query(
      `SELECT ch.id, ch.titulo, ch.status, ch.prioridade, ch.modulo, ch.tipo_demanda, ch.sid, ch.request_sap,
              ch.data_abertura, ch.data_fechamento, COALESCE(cl.razao_social, cl.nome) AS cliente,
              COALESCE(ch.origem, 'portal') AS origem, ch.solicitante_nome,
              (SELECT COUNT(*)::int FROM atendimentos a WHERE a.chamado_id = ch.id) AS andamentos
       FROM chamados ch JOIN clientes cl ON cl.id = ch.cliente_id
       WHERE ch.empresa_id = $1 AND ch.ativo = TRUE
         ${admin ? 'AND $2::int IS NOT NULL' : `AND ((ch.origem = 'interno' AND ch.aberto_por_usuario_id = $2)
           OR ch.cliente_id IN (SELECT a.cliente_id FROM usuarios_clientes_atendidos a WHERE a.usuario_id = $2))`}
         ${todos ? '' : `AND ch.status NOT IN ('resolvido', 'fechado')`}
       ORDER BY ch.id DESC LIMIT 100`, [req.agente.empresa_id, autor.id]);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao listar os chamados internos', detalhe: err.message });
  }
});

// GET /chamados/:id/detalhe?autor_email= — v10.4: o chamado inteiro para o Claude ler (dados, timeline, anexos e
// histórico de status). Administrador total: qualquer chamado da empresa; os demais, só o seu chamado interno.
servico.get('/chamados/:id/detalhe', async (req, res) => {
  if (!/^\d+$/.test(String(req.params.id))) return res.status(400).json({ erro: 'Número de chamado inválido.' });
  try {
    req.body = { autor_email: req.query.autor_email };
    const autor = await autorInterno(req);
    if (!autor) return res.status(400).json({ erro: 'autor_email não é um usuário ativo da equipe Marsh.' });
    const admin = adminTotal(req, autor);
    const ch = await chamadoAlvo(req, admin, autor);
    if (!ch) return res.status(404).json({ erro: admin ? 'Chamado não encontrado.' : 'Chamado interno não encontrado.' });
    res.json(await detalheChamado(ch.id, { equipe: true }));
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao ler o chamado', detalhe: err.message });
  }
});

// ============================== EQUIPE (login) ==============================
const equipe = express.Router();

equipe.get('/chamados/:id/analise', async (req, res) => {
  try {
    const r = (await pool.query(
      `SELECT x.analise, x.resumo, x.criado_em, x.atualizado_em, k.nome AS agente,
              x.resposta_rascunho, x.resposta_enviada, x.resposta_enviada_em, ue.nome AS resposta_enviada_por_nome,
              x.preparo, x.preparo_request, x.preparo_em,
              ch.solicitante_email, cl.email_resposta_marsh,
              COALESCE(ch.solicitante_email, (SELECT u.email FROM licencas l JOIN usuarios u ON u.id = l.usuario_id
                WHERE l.id = ch.licenca_id)) AS destino_email
       FROM chamados_analises x LEFT JOIN agente_chaves k ON k.id = x.agente_chave_id
       JOIN chamados ch ON ch.id = x.chamado_id JOIN clientes cl ON cl.id = ch.cliente_id
       LEFT JOIN usuarios ue ON ue.id = x.resposta_enviada_por
       WHERE x.chamado_id = $1 AND x.empresa_id = $2`, [req.params.id, req.usuario.empresa_id || 1])).rows[0];
    res.json(r || null);
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao buscar a análise', detalhe: err.message });
  }
});

// Envia a resposta (revisada) ao solicitante: atendimento visível no portal + e-mail com Reply-To do consultor
// no cliente (guardado no cliente para o próximo envio). Vai SÓ para quem abriu o chamado: o e-mail do
// solicitante ou, sem ele, o do dono da licença do Conector que abriu. Nunca para os demais usuários do
// cliente (por isso não usa notificarNovoAtendimento). Sem nenhum dos dois, não envia.
equipe.post('/chamados/:id/resposta', async (req, res) => {
  const empresa_id = req.usuario.empresa_id || 1;
  const texto = typeof req.body?.texto === 'string' ? req.body.texto.trim() : '';
  const replyTo = String(req.body?.reply_to || '').trim().toLowerCase();
  if (texto.length < 20 || texto.length > 20000) return res.status(400).json({ erro: 'Resposta de 20 a 20.000 caracteres.' });
  if (replyTo && (!RE_EMAIL.test(replyTo) || replyTo.length > 150)) return res.status(400).json({ erro: 'E-mail de resposta inválido.' });
  try {
    const ch = (await pool.query(
      `SELECT ch.*, x.chamado_id AS tem_analise FROM chamados ch LEFT JOIN chamados_analises x ON x.chamado_id = ch.id
       WHERE ch.id = $1 AND ch.empresa_id = $2 AND ch.ativo = TRUE AND ch.origem = 'conector'`, [req.params.id, empresa_id])).rows[0];
    if (!ch) return res.status(404).json({ erro: 'Chamado do Conector não encontrado.' });
    if (!ch.tem_analise) return res.status(409).json({ erro: 'O chamado ainda não tem análise do agente.' });
    const nome = (await pool.query('SELECT nome FROM usuarios WHERE id = $1', [req.usuario.id])).rows[0]?.nome || 'Equipe Marsh';
    const dono = ch.solicitante_email ? null : (await pool.query(
      `SELECT u.email FROM licencas l JOIN usuarios u ON u.id = l.usuario_id WHERE l.id = $1`, [ch.licenca_id])).rows[0]?.email;
    const destino = ch.solicitante_email || dono;
    if (!destino) {
      return res.status(409).json({ erro: 'Não há e-mail de quem abriu o chamado (nem no chamado, nem na licença do Conector). Nada foi enviado.' });
    }
    const para = [destino];

    const statusNovo = ch.status === 'aberto' ? 'em_andamento' : ch.status;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO atendimentos (chamado_id, usuario_id, tipo, descricao, data_atendimento) VALUES ($1, $2, 'comentario', $3, NOW())`,
        [ch.id, req.usuario.id, texto]);
      await client.query(
        `UPDATE chamados_analises SET resposta_enviada = $1, resposta_enviada_em = NOW(), resposta_enviada_por = $2 WHERE chamado_id = $3`,
        [texto, req.usuario.id, ch.id]);
      if (statusNovo !== ch.status) {
        await client.query(`UPDATE chamados SET status = $1, atualizado_por_usuario_id = $2, data_atualizacao = NOW() WHERE id = $3`,
          [statusNovo, req.usuario.id, ch.id]);
        await client.query(
          `INSERT INTO chamados_status_log (chamado_id, empresa_id, usuario_id, status_anterior, status_novo, observacao)
           VALUES ($1, $2, $3, $4, $5, 'Resposta da análise enviada ao solicitante')`, [ch.id, empresa_id, req.usuario.id, ch.status, statusNovo]);
      }
      if (replyTo) await client.query('UPDATE clientes SET email_resposta_marsh = $1 WHERE id = $2', [replyTo, ch.cliente_id]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }

    const enviado = await email.enviarRespostaSolicitante({
      para, chamado: ch, assinatura: nome, replyTo: replyTo || null, texto, request: ch.request_sap
    }).catch(() => false);
    res.json({ mensagem: enviado ? `Resposta enviada a ${para.join(', ')}.`
      : 'Resposta gravada no chamado, mas o e-mail não saiu (veja Alertas).', enviado });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao enviar a resposta', detalhe: err.message });
  }
});

equipe.use('/chaves', (req, res, next) => {
  if (!ehAdmin(req.usuario.tipo)) return res.status(403).json({ erro: 'Apenas administradores gerenciam a chave do agente.' });
  next();
});

equipe.get('/chaves', async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT id, nome, prefixo, criado_em, ultimo_uso, revogada FROM agente_chaves
       WHERE empresa_id = $1 ORDER BY revogada, criado_em DESC`, [req.usuario.empresa_id || 1]);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao listar as chaves do agente', detalhe: err.message });
  }
});

equipe.post('/chaves', async (req, res) => {
  const nome = String(req.body?.nome || '').trim().slice(0, 100) || 'Agente ABAP';
  const chave = `MRSH-AG-${crypto.randomBytes(16).toString('hex')}`;
  try {
    await pool.query(
      `INSERT INTO agente_chaves (empresa_id, nome, chave_hash, prefixo, criado_por_usuario_id) VALUES ($1, $2, $3, $4, $5)`,
      [req.usuario.empresa_id || 1, nome, hashChave(chave), chave.slice(0, 14), req.usuario.id]);
    res.status(201).json({ mensagem: 'Chave criada. Copie agora: ela não será exibida de novo.', chave });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao criar a chave do agente', detalhe: err.message });
  }
});

equipe.delete('/chaves/:id', async (req, res) => {
  try {
    const r = await pool.query('UPDATE agente_chaves SET revogada = TRUE WHERE id = $1 AND empresa_id = $2 RETURNING id',
      [req.params.id, req.usuario.empresa_id || 1]);
    if (!r.rows.length) return res.status(404).json({ erro: 'Chave não encontrada.' });
    res.json({ mensagem: 'Chave revogada: o agente para de acessar na hora.' });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao revogar a chave', detalhe: err.message });
  }
});

module.exports = { servico, equipe, hashChave };
