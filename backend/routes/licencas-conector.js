/**
 * /api/licencas-conector — rotas PÚBLICAS chamadas pelo conector Claude <-> SAP no cliente.
 * Autenticação = a própria chave da licença (MRSH-...). Com limite de requisições.
 *
 * POST /ativar       { chave, maquina_hash, nome_maquina, usuario_windows?, versao? }
 *                                                        -> dados da licença + conexões SAP (instalador)
 * POST /validar      { chave, sid, versao, usuario_hash, maquina_hash, nome_maquina? } -> licença assinada (Ed25519)
 * POST /uso          { chave, sid, usuario_hash, data, contadores: { ferramenta: {chamadas, recusas} } }
 * GET  /chave-publica                                    -> PEM para conferir a assinatura
 * POST /chamados          { chave, sid, usuario_hash, maquina_hash, titulo, tipo, modulo, pedido, especificacao, ... }
 *                                                        -> abre chamado (ferramenta abrir_chamado do conector)
 * POST /chamados/listar   { chave, usuario_hash, maquina_hash, todos? } -> chamados do conector desta licença
 *                          (todos + licença do gestor do contrato ou admin da empresa: todas as licenças do contrato)
 * POST /chamados/:id/anexos  multipart: arquivo + chave, usuario_hash, maquina_hash -> anexo no chamado do consultor
 * POST /chamados/:id/ver   { chave, usuario_hash, maquina_hash } -> (v10.4) chamado do cliente da licença inteiro:
 *                                                        status, timeline e lista de anexos (o que o portal mostra)
 * POST /chamados/:id/anexos/:aid/link  { chave, usuario_hash, maquina_hash } -> link temporário do anexo
 * POST /log-producao     { chave, usuario_hash, maquina_hash, registros } -> log das consultas a sistemas de produção
 * POST /cerebro/baixar   { chave, usuario_hash, maquina_hash, desde } -> notas do Cérebro compartilhado com versão > desde
 * POST /cerebro/enviar   { chave, usuario_hash, maquina_hash, notas: [{ caminho, conteudo, hash, hash_base }] }
 *                                                        -> grava notas Programas/Processos (adendo "cerebro")
 *
 * Nunca recebe código-fonte nem dados do SAP: só contadores, hash do usuário e identificação da máquina.
 * Exceção consciente: /chamados recebe o texto que o consultor do cliente aprovou enviar (pedido +
 * especificação em markdown + nomes dos objetos Z) — é o próprio conteúdo do chamado — e os anexos que ele envia.
 * /log-producao recebe, só de sistemas marcados como produção, O QUE foi consultado (ferramenta e parâmetros,
 * ex.: o SELECT) para a auditoria do cliente; os dados retornados nunca saem da máquina.
 * /cerebro/* (só com o adendo "cerebro") recebe e devolve as notas Markdown de programas e processos do próprio
 * cliente, que os consultores dele escrevem com o Claude; segredos aparentes são recusados (services/cerebro.js).
 */
const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const pool = require('../db');
const { PLANOS, VALIDADE_DIAS, hashChave, chavePublicaPem, assinar, listaSids, conexoesDosSids,
        listaModulos } = require('../services/licenca');
const { notificarNovoChamado, notificarNovoAtendimento } = require('../services/email');
const cerebro = require('../services/cerebro');
const { detalheChamado, linkAnexo } = require('../services/chamado-detalhe');

const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { erro: 'Muitas requisições. Tente novamente em instantes.' }
});
router.use(limiter);

const RE_HASH = /^[a-f0-9]{64}$/;
const RE_SID = /^[A-Z0-9]{3}$/;
const RE_FERRAMENTA = /^[a-z_]{1,50}$/;

async function buscarLicenca(chave) {
  if (!/^MRSH-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(String(chave || '').trim())) return null;
  // Licença de vaga (contrato por vagas): os sistemas SAP valem SEMPRE os do contrato, lidos agora, e não a
  // cópia guardada na licença. A cópia podia ficar velha (Gabriel, 27/11/2026: licença com o ECC antigo enquanto
  // o contrato da Multiterminais já tinha só o Rise), e o conector recebia sistemas fora do contrato.
  const r = await pool.query(
    `SELECT l.*, COALESCE(c.razao_social, c.nome) AS cliente_nome, k.conexoes AS contrato_conexoes
     FROM licencas l JOIN clientes c ON c.id = l.cliente_id
     LEFT JOIN contratos_conector_vagas v ON v.id = l.vaga_id
     LEFT JOIN contratos_conector k ON k.id = v.contrato_id
     WHERE l.chave_hash = $1 AND l.ativo = TRUE`,
    [hashChave(chave)]
  );
  const l = r.rows[0];
  if (!l) return null;
  if (l.vaga_id && Array.isArray(l.contrato_conexoes)) {
    l.conexoes = l.contrato_conexoes;
    l.sids = l.contrato_conexoes.map(c => c.sid).join(',');
  }
  delete l.contrato_conexoes;
  return l;
}

const negar = (res, motivo, erro) => res.status(403).json({ erro, motivo });
const dataIso = d => new Date(d).toISOString().slice(0, 10);

/** Status e vencimento (comuns a /ativar e /validar). Devolve [motivo, erro] ou null. */
function recusaContrato(l) {
  if (l.status !== 'ativa') return [l.status, `Licença ${l.status}. Fale com a Marsh Consultoria.`];
  const fim = dataIso(l.data_fim);
  if (fim < dataIso(new Date())) return ['vencida', `Licença vencida em ${fim}. Fale com a Marsh Consultoria.`];
  return null;
}

/** Campos da máquina vindos do corpo. Devolve { erro } ou { maquina }. */
function lerMaquina(body, nomeObrigatorio) {
  const maquina_hash = String(body?.maquina_hash || '').trim().toLowerCase();
  const nome_maquina = String(body?.nome_maquina || '').trim();
  const usuario_windows = String(body?.usuario_windows || '').trim();
  if (!RE_HASH.test(maquina_hash)) return { erro: 'maquina_hash deve ter 64 caracteres hexadecimais.' };
  if (nomeObrigatorio && !nome_maquina) return { erro: 'nome_maquina é obrigatório.' };
  if (nome_maquina.length > 100) return { erro: 'nome_maquina deve ter até 100 caracteres.' };
  if (usuario_windows.length > 100) return { erro: 'usuario_windows deve ter até 100 caracteres.' };
  return {
    maquina: {
      maquina_hash,
      nome_maquina: nome_maquina || null,
      usuario_windows: usuario_windows || null,
      versao: String(body?.versao || '').trim().slice(0, 30) || null
    }
  };
}

/**
 * Regra de máquina (usada por /ativar e /validar):
 * - máquina revogada nesta licença -> recusa 'maquina_revogada';
 * - máquina nova com o limite de máquinas não revogadas atingido -> recusa 'maquinas';
 * - senão grava/atualiza a ativação (nome, usuário, versão, última validação).
 * Roda numa transação com a linha da licença travada, para duas ativações simultâneas não furarem o limite.
 * Devolve [motivo, erro] ou null.
 */
async function registrarMaquina(l, m) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM licencas WHERE id = $1 FOR UPDATE', [l.id]);
    const atual = await client.query(
      'SELECT revogada FROM licencas_ativacoes WHERE licenca_id = $1 AND maquina_hash = $2',
      [l.id, m.maquina_hash]);
    if (atual.rows[0]?.revogada) {
      await client.query('ROLLBACK');
      return ['maquina_revogada', 'Esta máquina foi desativada nesta licença. Fale com a Marsh Consultoria.'];
    }
    if (!atual.rows.length && l.max_maquinas) {
      const n = (await client.query(
        'SELECT COUNT(*)::int AS n FROM licencas_ativacoes WHERE licenca_id = $1 AND revogada = FALSE',
        [l.id])).rows[0].n;
      if (n >= l.max_maquinas) {
        await client.query('ROLLBACK');
        return ['maquinas', `Limite de ${l.max_maquinas} máquina(s) da licença atingido. Fale com a Marsh Consultoria.`];
      }
    }
    await client.query(
      `INSERT INTO licencas_ativacoes (licenca_id, maquina_hash, nome_maquina, usuario_windows, versao_conector, ultima_validacao)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (licenca_id, maquina_hash) DO UPDATE SET
         nome_maquina = COALESCE(EXCLUDED.nome_maquina, licencas_ativacoes.nome_maquina),
         usuario_windows = COALESCE(EXCLUDED.usuario_windows, licencas_ativacoes.usuario_windows),
         versao_conector = COALESCE(EXCLUDED.versao_conector, licencas_ativacoes.versao_conector),
         ultima_validacao = NOW()`,
      [l.id, m.maquina_hash, m.nome_maquina, m.usuario_windows, m.versao]);
    await client.query('COMMIT');
    return null;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

router.get('/chave-publica', (req, res) => {
  const pem = chavePublicaPem();
  if (!pem) return res.status(503).json({ erro: 'Assinatura de licença não configurada no servidor.' });
  res.type('text/plain').send(pem);
});

// POST /ativar — chamado pelo instalador: registra a máquina e devolve o que ele pré-preenche
router.post('/ativar', async (req, res) => {
  const { erro, maquina } = lerMaquina(req.body, true);
  if (erro) return res.status(400).json({ erro });
  try {
    const l = await buscarLicenca(req.body?.chave);
    if (!l) return negar(res, 'chave', 'Licença inválida.');
    const recusa = recusaContrato(l) || await registrarMaquina(l, maquina);
    if (recusa) return negar(res, ...recusa);

    await pool.query(
      'UPDATE licencas SET ultima_validacao = NOW(), versao_conector = COALESCE($1, versao_conector) WHERE id = $2',
      [maquina.versao, l.id]);

    const sids = listaSids(l.sids);
    res.json({
      cliente: l.cliente_nome,
      titular_nome: l.titular_nome,
      titular_email: l.titular_email,
      plano: l.plano,
      permite_escrita: !!PLANOS[l.plano]?.permite_escrita,
      data_fim: dataIso(l.data_fim),
      sids,
      conexoes: conexoesDosSids(l.conexoes, sids),
      max_maquinas: l.max_maquinas
    });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao ativar licença', detalhe: err.message });
  }
});

router.post('/validar', async (req, res) => {
  const { chave, versao } = req.body || {};
  const sid = String(req.body?.sid || '').toUpperCase();
  const usuario_hash = String(req.body?.usuario_hash || '').toLowerCase();
  if (!RE_SID.test(sid) || !RE_HASH.test(usuario_hash)) {
    return res.status(400).json({ erro: 'sid e usuario_hash são obrigatórios.' });
  }
  // maquina_hash é obrigatório (conector 0.4.0+): sem ele o limite de máquinas e a revogação não valeriam
  const { erro: erroMaquina, maquina } = lerMaquina(req.body, false);
  if (erroMaquina) return res.status(400).json({ erro: 'Conector desatualizado: reinstale pelo portal da Marsh.' });
  try {
    const l = await buscarLicenca(chave);
    if (!l) return negar(res, 'chave', 'Licença inválida.');
    const recusa = recusaContrato(l);
    if (recusa) return negar(res, ...recusa);
    const fim = dataIso(l.data_fim);

    const sids = listaSids(l.sids);
    if (!sids.includes(sid)) return negar(res, 'sid', `Sistema ${sid} não está nesta licença (${sids.join(', ')}).`);

    if (l.max_usuarios) {
      const u = await pool.query(
        `SELECT COUNT(DISTINCT usuario_hash)::int AS n,
                BOOL_OR(usuario_hash = $2) AS ja_conta
         FROM licencas_uso WHERE licenca_id = $1 AND data >= CURRENT_DATE - 30`,
        [l.id, usuario_hash]);
      const { n, ja_conta } = u.rows[0];
      if (!ja_conta && n >= l.max_usuarios) {
        return negar(res, 'usuarios', `Limite de ${l.max_usuarios} usuários da licença atingido.`);
      }
    }

    const recusaMaquina = await registrarMaquina(l, maquina);
    if (recusaMaquina) return negar(res, ...recusaMaquina);

    await pool.query('UPDATE licencas SET ultima_validacao = NOW(), versao_conector = $1 WHERE id = $2',
      [String(versao || '').slice(0, 30) || null, l.id]);

    const agora = new Date();
    const fimContrato = new Date(`${fim}T23:59:59Z`);
    const expira = new Date(Math.min(agora.getTime() + VALIDADE_DIAS * 86400000, fimContrato.getTime()));
    const payload = {
      licenca_id: l.id,
      cliente: l.cliente_nome,
      titular: l.titular_nome || null, // conector 0.6.0+: solicitante padrão dos chamados

      plano: l.plano,
      permite_escrita: !!PLANOS[l.plano]?.permite_escrita,
      sids,
      max_usuarios: l.max_usuarios,
      contrato_ate: fim,
      sid,
      usuario_hash,
      // Sistemas SAP do próprio cliente: o conector recusa URL/mandante fora desta lista
      // producao (assinada): o conector 0.6.0+ trata o SID como produção, sempre só leitura, com log na Marsh
      conexoes: conexoesDosSids(l.conexoes, sids).map(c => ({ sid: c.sid, url: c.url, mandante: c.mandante,
        ...(c.producao ? { producao: true } : {}) })),
      emitida_em: agora.toISOString(),
      expira_em: expira.toISOString(),
      // A licença assinada fica presa àquela máquina (cache copiado para outra não serve)
      maquina_hash: maquina.maquina_hash,
      // Adendos contratados (conector 0.9.8+: dados_rh libera infotipos de RH; debug e cpi já eram lidos daqui)
      modulos: listaModulos(l.modulos)
    };
    try {
      // Fora da parte assinada: última atualização publicada, quando é mais nova que a do conector. O pacote
      // tem assinatura própria (chave de atualização que não fica no portal), conferida pelo conector.
      const ult = (await pool.query('SELECT versao FROM conector_atualizacoes ORDER BY id DESC LIMIT 1')).rows[0];
      const atualizacao = ult && compararVersao(ult.versao, versao) > 0 ? { versao: ult.versao } : undefined;
      res.json({ ...assinar(payload), ...(atualizacao ? { atualizacao } : {}) });
    } catch (e) {
      res.status(503).json({ erro: 'Assinatura de licença não configurada no servidor.' });
    }
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao validar licença', detalhe: err.message });
  }
});

/** '0.9.10' x '0.9.9' por número (não por texto). Versão ilegível conta como 0. */
function compararVersao(a, b) {
  const pa = String(a || '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  }
  return 0;
}

// POST /atualizacao — { chave, usuario_hash, maquina_hash, versao } -> { url } (link temporário do pacote de
// atualização). Só para licença ativa e máquina já ativada e não revogada. O conector confere a assinatura do
// pacote (chave de atualização da Marsh) antes de usar: o portal só guarda e entrega.
router.post('/atualizacao', async (req, res) => {
  try {
    const ctx = await autenticarConector(req, res, false);
    if (!ctx) return;
    const versao = String(req.body?.versao || '').trim();
    const r = await pool.query('SELECT versao, storage_key, nome_arquivo FROM conector_atualizacoes WHERE versao = $1 ORDER BY id DESC LIMIT 1', [versao]);
    if (!r.rows.length) return res.status(404).json({ erro: `Atualização ${versao} não publicada.` });
    if (!storage.disponivel) return res.status(503).json({ erro: 'Armazenamento indisponível.' });
    const a = r.rows[0];
    res.json({ versao: a.versao, url: await storage.getDownloadUrl(a.storage_key, a.nome_arquivo, 600) });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao buscar a atualização', detalhe: err.message });
  }
});

router.post('/uso', async (req, res) => {
  const { chave, contadores } = req.body || {};
  const sid = String(req.body?.sid || '').toUpperCase();
  const usuario_hash = String(req.body?.usuario_hash || '').toLowerCase();
  const data = String(req.body?.data || '');
  if (!RE_SID.test(sid) || !RE_HASH.test(usuario_hash) || !/^\d{4}-\d{2}-\d{2}$/.test(data)) {
    return res.status(400).json({ erro: 'sid, usuario_hash e data (AAAA-MM-DD) são obrigatórios.' });
  }
  const dias = Math.abs(Date.now() - Date.parse(`${data}T12:00:00Z`)) / 86400000;
  if (!(dias <= 3)) return res.status(400).json({ erro: 'Data fora da janela aceita.' });
  const itens = Object.entries(contadores || {});
  if (!itens.length || itens.length > 50) return res.status(400).json({ erro: 'Contadores inválidos.' });

  try {
    const l = await buscarLicenca(chave);
    if (!l) return negar(res, 'chave', 'Licença inválida.');

    for (const [ferramenta, c] of itens) {
      const chamadas = Number(c?.chamadas) || 0;
      const recusas = Number(c?.recusas) || 0;
      if (!RE_FERRAMENTA.test(ferramenta) || chamadas < 0 || recusas < 0 ||
          chamadas > 100000 || recusas > 100000) continue;
      await pool.query(
        `INSERT INTO licencas_uso (licenca_id, data, sid, usuario_hash, ferramenta, chamadas, recusas)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (licenca_id, data, sid, usuario_hash, ferramenta)
         DO UPDATE SET chamadas = licencas_uso.chamadas + EXCLUDED.chamadas,
                       recusas  = licencas_uso.recusas  + EXCLUDED.recusas`,
        [l.id, data, sid, usuario_hash, ferramenta, Math.floor(chamadas), Math.floor(recusas)]
      );
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao registrar uso', detalhe: err.message });
  }
});

// ===== CHAMADOS PELO CONECTOR (ferramenta abrir_chamado) =====

const { TIPOS_DEMANDA, MODULOS } = require('../services/sap');
const PRIORIDADES = ['baixa', 'media', 'alta', 'critica'];
const RE_OBJETO = /^[A-Z0-9_/]+$/;
const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Teto de chamados por licença por hora (CONECTOR_CHAMADOS_POR_HORA só para teste/ajuste fino)
const CHAMADOS_POR_HORA = parseInt(process.env.CONECTOR_CHAMADOS_POR_HORA || '20', 10);

/** Texto do corpo: string (ou número) aparada; qualquer outra coisa vira null. */
const textoCorpo = v => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : null);

/**
 * Autenticação das rotas de chamado: chave válida, licença ativa e dentro da validade, SID da licença
 * (quando exigido) e máquina JÁ ativada pelo instalador e não revogada. Aqui nunca se ativa máquina nova.
 * Responde o erro e devolve null, ou devolve { l, sid, usuario_hash, maquina_hash, nome_maquina }.
 */
async function autenticarConector(req, res, exigirSid) {
  const b = req.body || {};
  const sid = String(b.sid || '').trim().toUpperCase();
  const usuario_hash = String(b.usuario_hash || '').trim().toLowerCase();
  const maquina_hash = String(b.maquina_hash || '').trim().toLowerCase();
  if (exigirSid && !RE_SID.test(sid)) { res.status(400).json({ erro: 'sid é obrigatório (3 letras/números, ex.: DEV).' }); return null; }
  if (!RE_HASH.test(usuario_hash)) { res.status(400).json({ erro: 'usuario_hash deve ter 64 caracteres hexadecimais.' }); return null; }
  if (!RE_HASH.test(maquina_hash)) { res.status(400).json({ erro: 'maquina_hash deve ter 64 caracteres hexadecimais.' }); return null; }

  const l = await buscarLicenca(b.chave);
  if (!l) { negar(res, 'chave', 'Licença inválida.'); return null; }
  const recusa = recusaContrato(l);
  if (recusa) { negar(res, ...recusa); return null; }
  if (exigirSid) {
    const sids = listaSids(l.sids);
    if (!sids.includes(sid)) { negar(res, 'sid', `Sistema ${sid} não está nesta licença (${sids.join(', ')}).`); return null; }
  }
  const m = await pool.query(
    'SELECT nome_maquina, revogada FROM licencas_ativacoes WHERE licenca_id = $1 AND maquina_hash = $2',
    [l.id, maquina_hash]);
  if (!m.rows.length) { negar(res, 'maquina', 'Máquina não ativada nesta licença. Rode o instalador.'); return null; }
  if (m.rows[0].revogada) {
    negar(res, 'maquina_revogada', 'Esta máquina foi desativada nesta licença. Fale com a Marsh Consultoria.');
    return null;
  }
  return { l, sid: exigirSid ? sid : null, usuario_hash, maquina_hash, nome_maquina: m.rows[0].nome_maquina };
}

/** Campos do chamado. Devolve { erro } ou { dados } já normalizados. */
function lerChamado(b) {
  const titulo = textoCorpo(b.titulo) || '';
  if (titulo.length < 5 || titulo.length > 200) return { erro: 'titulo é obrigatório, de 5 a 200 caracteres.' };

  const tipo = String(b.tipo || '').trim().toLowerCase();
  if (!TIPOS_DEMANDA.includes(tipo)) return { erro: `tipo inválido (${TIPOS_DEMANDA.join(', ')}).` };

  const modulo = String(b.modulo || '').trim().toUpperCase();
  if (!MODULOS.includes(modulo)) return { erro: `modulo inválido (${MODULOS.join(', ')}).` };

  const prioridade = b.prioridade === undefined || b.prioridade === null || b.prioridade === ''
    ? 'media' : String(b.prioridade).trim().toLowerCase();
  if (!PRIORIDADES.includes(prioridade)) return { erro: `prioridade inválida (${PRIORIDADES.join(', ')}).` };

  const pedido = textoCorpo(b.pedido) || '';
  if (!pedido) return { erro: 'pedido é obrigatório (o que o consultor pediu, com as palavras dele).' };
  if (pedido.length > 20000) return { erro: 'pedido deve ter até 20.000 caracteres.' };

  if (b.especificacao !== undefined && b.especificacao !== null && typeof b.especificacao !== 'string') {
    return { erro: 'especificacao deve ser texto (markdown).' };
  }
  const especificacao = (b.especificacao || '').trim();
  if (!especificacao && tipo !== 'duvida') return { erro: 'especificacao é obrigatória (exceto para tipo duvida).' };
  if (especificacao.length > 200000) return { erro: 'especificacao deve ter até 200.000 caracteres.' };

  let objetos = [];
  if (b.objetos !== undefined && b.objetos !== null) {
    if (!Array.isArray(b.objetos)) return { erro: 'objetos deve ser uma lista de { tipo, nome }.' };
    if (b.objetos.length > 100) return { erro: 'objetos: no máximo 100 itens.' };
    for (const [i, o] of b.objetos.entries()) {
      const ot = String(o?.tipo || '').trim().toUpperCase();
      const on = String(o?.nome || '').trim().toUpperCase();
      if (!ot || ot.length > 10 || !RE_OBJETO.test(ot)) {
        return { erro: `objetos[${i}].tipo inválido: até 10 caracteres A-Z, 0-9, _ ou / (ex.: PROG, CLAS).` };
      }
      if (!on || on.length > 60 || !RE_OBJETO.test(on)) {
        return { erro: `objetos[${i}].nome inválido: até 60 caracteres A-Z, 0-9, _ ou / (ex.: ZSDR0099).` };
      }
      objetos.push({ tipo: ot, nome: on });
    }
  }

  const solicitante_nome = textoCorpo(b.solicitante_nome) || '';
  if (!solicitante_nome) return { erro: 'solicitante_nome é obrigatório.' };
  if (solicitante_nome.length > 150) return { erro: 'solicitante_nome deve ter até 150 caracteres.' };
  const solicitante_email = textoCorpo(b.solicitante_email) || '';
  if (solicitante_email && !(RE_EMAIL.test(solicitante_email) && solicitante_email.length <= 150)) {
    return { erro: 'solicitante_email inválido.' };
  }
  const nome_maquina = textoCorpo(b.nome_maquina) || '';
  if (nome_maquina.length > 100) return { erro: 'nome_maquina deve ter até 100 caracteres.' };

  return {
    dados: { titulo, tipo, modulo, prioridade, pedido, especificacao: especificacao || null, objetos,
             solicitante_nome, solicitante_email: solicitante_email || null, nome_maquina: nome_maquina || null }
  };
}

/** Nome comparável: minúsculo, sem acento e com um espaço entre as palavras. */
const normalizarNome = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Solicitante do Conector sem e-mail: procura o usuário ativo do MESMO cliente pelo nome digitado - primeiro o
 * nome completo igual, depois as palavras digitadas como começo do nome ("Alexandre" -> "Alexandre Beda").
 * Só usa se houver exatamente um candidato; assim o chamado nasce com o nome completo e o e-mail da pessoa, entra
 * na conta dela no filtro "Quem abriu" e os retornos chegam a ela. Ambíguo ou sem candidato: fica como digitado.
 */
async function resolverSolicitante(db, cliente_id, nome) {
  const alvo = normalizarNome(nome);
  if (!cliente_id || !alvo) return null;
  const us = (await db.query(
    `SELECT nome, email FROM usuarios WHERE cliente_id = $1 AND ativo = TRUE AND NULLIF(TRIM(email), '') IS NOT NULL`,
    [cliente_id])).rows;
  const iguais = us.filter(u => normalizarNome(u.nome) === alvo);
  if (iguais.length) return iguais.length === 1 ? iguais[0] : null;
  const prefixo = us.filter(u => (normalizarNome(u.nome) + ' ').startsWith(alvo + ' '));
  return prefixo.length === 1 ? prefixo[0] : null;
}

/** Descrição curta do chamado (a especificação inteira fica na coluna própria). */
function descricaoCurta(pedido, temEspecificacao, sid) {
  const texto = pedido.length > 2000 ? `${pedido.slice(0, 2000)}…` : pedido;
  const rodape = temEspecificacao
    ? `Especificação anexa ao chamado (Conector SAP, sistema ${sid}).`
    : `Aberto pelo Conector SAP (sistema ${sid}).`;
  return `${texto}\n\n${rodape}`;
}

// POST /chamados — o consultor do cliente aprovou a especificação no Claude e o conector abre o chamado
router.post('/chamados', async (req, res) => {
  try {
    const auth = await autenticarConector(req, res, true);
    if (!auth) return;
    const { erro, dados: d } = lerChamado(req.body || {});
    if (erro) return res.status(400).json({ erro });
    const { l, sid } = auth;
    const nomeMaquina = d.nome_maquina || auth.nome_maquina || 'máquina sem nome';
    // Licença de vaga (ligada a um usuário do portal): quem pede é o próprio usuário, que revisou a especificação
    // com a IA e mandou abrir. O pedido dele já é a aprovação: o chamado nasce aprovado por ele e vai direto para
    // a fila de desenvolvimento (sem botão de aprovar; Gabriel/Multiterminais, 27/11/2026). Licença sem usuário
    // do portal continua com a regra chamados_exigem_aprovacao (gestor aprova no portal).
    const aprovadoPeloSolicitante = !!(l.vaga_id && l.usuario_id);
    const aprovacao = aprovadoPeloSolicitante || l.chamados_exigem_aprovacao === false ? 'aprovado' : 'pendente';

    const client = await pool.connect();
    let chamado;
    try {
      await client.query('BEGIN');
      // Trava a licença: duas aberturas simultâneas não furam o limite por hora
      await client.query('SELECT id FROM licencas WHERE id = $1 FOR UPDATE', [l.id]);
      const n = (await client.query(
        `SELECT COUNT(*)::int AS n FROM chamados
         WHERE licenca_id = $1 AND origem = 'conector' AND data_criacao >= NOW() - INTERVAL '1 hour'`,
        [l.id])).rows[0].n;
      if (n >= CHAMADOS_POR_HORA) {
        await client.query('ROLLBACK');
        return res.status(429).json({
          erro: `Limite de ${CHAMADOS_POR_HORA} chamados por hora desta licença atingido. Tente mais tarde ou fale com a Marsh Consultoria.`,
          motivo: 'limite_chamados'
        });
      }
      // Sem e-mail e sem vaga ligada a usuário: identifica a pessoa pelo nome (ver resolverSolicitante)
      if (!d.solicitante_email && !aprovadoPeloSolicitante) {
        const u = await resolverSolicitante(client, l.cliente_id, d.solicitante_nome);
        if (u) { d.solicitante_nome = u.nome; d.solicitante_email = u.email; }
      }
      const r = await client.query(
        `INSERT INTO chamados (
           empresa_id, cliente_id, aberto_por_usuario_id, titulo, descricao, prioridade, categoria, status, ativo,
           origem, licenca_id, sid, modulo, tipo_demanda, pedido_original, especificacao, objetos_sap,
           solicitante_nome, solicitante_email, usuario_hash, maquina_hash, aprovacao_cliente,
           atribuido_para_usuario_id, aprovado_por_usuario_id, data_aprovacao
         ) VALUES ($1, $2, NULL, $3, $4, $5, 'Conector SAP', 'aberto', TRUE,
           'conector', $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14, $15, $16, $17,
           (SELECT abap_padrao_usuario_id FROM empresas WHERE id = $1),
           $18::int, CASE WHEN $18::int IS NOT NULL THEN NOW() END)
         RETURNING *`,
        [l.empresa_id || 1, l.cliente_id, d.titulo, descricaoCurta(d.pedido, !!d.especificacao, sid), d.prioridade,
         l.id, sid, d.modulo, d.tipo, d.pedido, d.especificacao, JSON.stringify(d.objetos),
         d.solicitante_nome, d.solicitante_email, auth.usuario_hash, auth.maquina_hash, aprovacao,
         aprovadoPeloSolicitante ? l.usuario_id : null]);
      chamado = r.rows[0];
      await client.query(
        `INSERT INTO chamados_status_log (chamado_id, empresa_id, usuario_id, status_anterior, status_novo, observacao)
         VALUES ($1, $2, $4, NULL, 'aberto', $3)`,
        [chamado.id, chamado.empresa_id,
         `Chamado aberto pelo Conector SAP (${nomeMaquina}, ${sid}) por ${d.solicitante_nome}` +
         (aprovacao === 'pendente' ? ' — aguardando aprovação do gestor do cliente'
           : aprovadoPeloSolicitante ? ' — aprovado pelo próprio solicitante ao abrir' : ''),
         aprovadoPeloSolicitante ? l.usuario_id : null]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }

    notificarNovoChamado({
      chamado,
      empresa_id: chamado.empresa_id,
      aberto_por: `${d.solicitante_nome} (Conector SAP, ${l.cliente_nome})`
    }).catch(() => {});

    res.status(201).json({
      id: chamado.id,
      numero: `#${chamado.id}`,
      status: chamado.status,
      aprovacao_cliente: chamado.aprovacao_cliente,
      mensagem: aprovacao === 'pendente'
        ? `Chamado #${chamado.id} aberto. Ele aguarda a aprovação do gestor de ${l.cliente_nome} no portal da Marsh antes de entrar na fila de desenvolvimento.`
        : aprovadoPeloSolicitante
          ? `Chamado #${chamado.id} aberto e já aprovado por você: ele entrou na fila de desenvolvimento da Marsh Consultoria.`
          : `Chamado #${chamado.id} aberto e liberado para a equipe da Marsh Consultoria.`
    });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao abrir chamado', detalhe: err.message });
  }
});

// POST /chamados/:id/anexos — multipart (campo "arquivo" + chave, usuario_hash, maquina_hash): print, PDF,
// planilha ou evidência do chamado que ESTE consultor abriu pelo conector. O tipo vem da extensão (não do cliente).
const multer = require('multer');
const storage = require('../services/storage');
const ANEXO_MAX_MB = parseInt(process.env.ANEXO_MAX_MB || '10', 10);
const ANEXOS_POR_CHAMADO = 20;
const TIPOS_ANEXO = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf',
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', log: 'text/plain', json: 'application/json',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};
const uploadAnexo = multer({ storage: multer.memoryStorage(), limits: { fileSize: ANEXO_MAX_MB * 1024 * 1024, files: 1 } });

router.post('/chamados/:id/anexos', (req, res) => {
  uploadAnexo.single('arquivo')(req, res, async (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ erro: `Arquivo maior que ${ANEXO_MAX_MB} MB.` });
      return res.status(400).json({ erro: 'Erro no upload.', detalhe: err.message });
    }
    try {
      const auth = await autenticarConector(req, res, false);
      if (!auth) return;
      if (!storage.disponivel) return res.status(503).json({ erro: 'Anexos indisponíveis no momento. Anexe pelo portal da Marsh.' });
      const f = req.file;
      if (!f) return res.status(400).json({ erro: 'Nenhum arquivo enviado (campo "arquivo").' });
      const nome = String(f.originalname || '').replace(/[\\/]/g, '_').slice(-200);
      const mime = TIPOS_ANEXO[(nome.split('.').pop() || '').toLowerCase()];
      if (!mime) return res.status(400).json({ erro: `Tipo de arquivo não aceito (${Object.keys(TIPOS_ANEXO).join(', ')}).` });
      const ch = (await pool.query(
        `SELECT id, empresa_id, usuario_hash,
                (SELECT COUNT(*)::int FROM chamados_anexos a WHERE a.chamado_id = ch.id) AS anexos
         FROM chamados ch WHERE ch.id = $1 AND ch.licenca_id = $2 AND ch.origem = 'conector' AND ch.ativo = TRUE`,
        [req.params.id, auth.l.id])).rows[0];
      if (!ch || ch.usuario_hash !== auth.usuario_hash) return res.status(404).json({ erro: 'Chamado não encontrado entre os seus chamados.' });
      if (ch.anexos >= ANEXOS_POR_CHAMADO) return res.status(400).json({ erro: `No máximo ${ANEXOS_POR_CHAMADO} anexos por chamado.` });
      const key = await storage.upload({ chamadoId: ch.id, nomeOriginal: nome, buffer: f.buffer, mimeType: mime });
      const a = (await pool.query(
        `INSERT INTO chamados_anexos (chamado_id, empresa_id, usuario_id, nome_original, storage_key, tamanho_bytes, mime_type)
         VALUES ($1, $2, NULL, $3, $4, $5, $6) RETURNING id, nome_original, tamanho_bytes`,
        [ch.id, ch.empresa_id, nome, key, f.size, mime])).rows[0];
      res.status(201).json({ mensagem: `Anexo ${a.nome_original} incluído no chamado #${ch.id}.`, anexo: a });
    } catch (e) {
      if (!res.headersSent) res.status(500).json({ erro: 'Erro ao anexar arquivo', detalhe: e.message });
    }
  });
});

// POST /log-producao — { chave, usuario_hash, maquina_hash, registros: [{ id, ts, sid, usuario, ferramenta,
// parametros, linhas, status, erro, ms }] }: consultas feitas em sistemas marcados "producao" (até 200 por envio).
// Guarda o que foi consultado (ferramenta + parâmetros, ex.: o SELECT); nunca recebe os dados retornados.
const RE_REGISTRO = /^[A-Za-z0-9-]{8,40}$/;
router.post('/log-producao', async (req, res) => {
  try {
    const regs = req.body?.registros;
    if (!Array.isArray(regs) || !regs.length || regs.length > 200) {
      return res.status(400).json({ erro: 'registros deve ser uma lista de 1 a 200 itens.' });
    }
    const auth = await autenticarConector(req, res, false);
    if (!auth) return;
    const sids = listaSids(auth.l.sids);
    let gravados = 0;
    for (const r of regs) {
      const sid = String(r?.sid || '').toUpperCase();
      const ts = Date.parse(r?.ts);
      const parametros = r?.parametros && typeof r.parametros === 'object' && !Array.isArray(r.parametros) ? r.parametros : {};
      const json = JSON.stringify(parametros);
      if (!RE_REGISTRO.test(String(r?.id || '')) || !sids.includes(sid) || !RE_FERRAMENTA.test(String(r?.ferramenta || ''))
          || !Number.isFinite(ts) || Math.abs(Date.now() - ts) > 31 * 86400000 || json.length > 8000) continue;
      const ins = await pool.query(
        `INSERT INTO conector_log_producao (licenca_id, cliente_id, registro_id, ts, sid, usuario_sap, ferramenta, parametros,
           linhas, status, erro, ms, maquina_hash, nome_maquina)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14)
         ON CONFLICT (licenca_id, registro_id) DO NOTHING`,
        [auth.l.id, auth.l.cliente_id, r.id, new Date(ts).toISOString(), sid,
         String(r.usuario || '').toUpperCase().slice(0, 40) || null, r.ferramenta, json,
         Number.isInteger(r.linhas) ? r.linhas : null, r.status === 'erro' ? 'erro' : 'ok',
         r.erro ? String(r.erro).slice(0, 500) : null, Number.isInteger(r.ms) ? r.ms : null,
         auth.maquina_hash, auth.nome_maquina]);
      gravados += ins.rowCount;
    }
    res.json({ ok: true, recebidos: regs.length, gravados });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao registrar o log de produção', detalhe: err.message });
  }
});

// POST /chamados/:id/fechar — o consultor encerra pelo Claude (ferramenta fechar_chamado) um chamado que ELE
// abriu pelo conector: { chave, usuario_hash, maquina_hash, motivo }. Mesmo efeito do "Encerrar" do portal
// (status fechado, atendimento de fechamento, histórico) e aviso ao ABAP responsável.
router.post('/chamados/:id/fechar', async (req, res) => {
  try {
    const auth = await autenticarConector(req, res, false);
    if (!auth) return;
    const motivo = textoCorpo(req.body?.motivo) || '';
    if (motivo.length < 10 || motivo.length > 5000) {
      return res.status(400).json({ erro: 'motivo é obrigatório, de 10 a 5.000 caracteres (por que o chamado pode ser encerrado).' });
    }
    if (!/^\d+$/.test(String(req.params.id))) return res.status(400).json({ erro: 'Número de chamado inválido.' });
    const ch = (await pool.query(
      `SELECT * FROM chamados WHERE id = $1 AND licenca_id = $2 AND origem = 'conector' AND ativo = TRUE`,
      [req.params.id, auth.l.id])).rows[0];
    if (!ch || ch.usuario_hash !== auth.usuario_hash) {
      return res.status(404).json({ erro: 'Chamado não encontrado entre os seus chamados (só quem abriu pode encerrar pelo conector).' });
    }
    if (ch.status === 'resolvido' || ch.status === 'fechado') {
      return res.status(409).json({ erro: `O chamado #${ch.id} já está encerrado (${ch.status}).` });
    }

    const nome = ch.solicitante_nome || 'consultor';
    const texto = `Chamado encerrado pelo consultor ${nome} (Conector SAP, ${auth.nome_maquina || 'máquina sem nome'}).\n\n${motivo}`;
    const client = await pool.connect();
    let chamado, atendimento;
    try {
      await client.query('BEGIN');
      // A condição de status no UPDATE segura dois encerramentos simultâneos
      const up = await client.query(
        `UPDATE chamados SET status = 'fechado', data_fechamento = NOW(), data_atualizacao = NOW()
         WHERE id = $1 AND status NOT IN ('resolvido', 'fechado') RETURNING *`, [ch.id]);
      if (!up.rows.length) {
        await client.query('ROLLBACK');
        return res.status(409).json({ erro: `O chamado #${ch.id} já está encerrado.` });
      }
      chamado = up.rows[0];
      atendimento = (await client.query(
        `INSERT INTO atendimentos (chamado_id, usuario_id, tipo, descricao, data_atendimento)
         VALUES ($1, NULL, 'fechamento', $2, NOW()) RETURNING *`, [ch.id, texto])).rows[0];
      await client.query(
        `INSERT INTO chamados_status_log (chamado_id, empresa_id, usuario_id, status_anterior, status_novo, observacao)
         VALUES ($1, $2, NULL, $3, 'fechado', $4)`,
        [ch.id, ch.empresa_id, ch.status, `Encerrado pelo consultor ${nome} via Conector SAP: ${motivo}`.slice(0, 5000)]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }

    // Quem encerrou é o cliente: o aviso vai só ao ABAP responsável
    notificarNovoAtendimento({
      atendimento, chamado, remetente_tipo: 'cliente', remetente_nome: `${nome} (Conector SAP)`, empresa_id: chamado.empresa_id
    }).catch(() => {});

    res.json({ id: chamado.id, numero: `#${chamado.id}`, status: chamado.status, data_fechamento: chamado.data_fechamento,
      mensagem: `Chamado #${chamado.id} encerrado.` });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao encerrar chamado', detalhe: err.message });
  }
});

// POST /chamados/listar — chamados do conector desta licença (só os do usuário, salvo todos: true)
router.post('/chamados/listar', async (req, res) => {
  try {
    const auth = await autenticarConector(req, res, false);
    if (!auth) return;
    const todos = req.body?.todos === true;
    const params = [auth.l.id];
    let filtroUsuario = '';
    if (!todos) { filtroUsuario = 'AND ch.usuario_hash = $2'; params.push(auth.usuario_hash); }
    // Gerente da equipe: licença de quem é gestor do contrato ou administrador da empresa (clientes_admins).
    // Com todos: true ele acompanha os chamados de TODAS as licenças do mesmo contrato, não só os da própria.
    let filtroLicenca = 'ch.licenca_id = $1';
    let limite = 30;
    if (todos && auth.l.vaga_id && auth.l.usuario_id) {
      const g = (await pool.query(
        `SELECT v.contrato_id FROM contratos_conector_vagas v JOIN contratos_conector k ON k.id = v.contrato_id
         WHERE v.id = $1 AND (k.gestor_usuario_id = $2
           OR EXISTS (SELECT 1 FROM clientes_admins a WHERE a.usuario_id = $2 AND a.cliente_id = k.cliente_id))`,
        [auth.l.vaga_id, auth.l.usuario_id])).rows[0];
      if (g) {
        // $1 passa a ser o contrato (com todos: true não há $2 do usuário)
        filtroLicenca = `ch.licenca_id IN (SELECT l2.id FROM licencas l2 JOIN contratos_conector_vagas v2 ON v2.id = l2.vaga_id
                                           WHERE v2.contrato_id = $1)`;
        params[0] = g.contrato_id;
        limite = 100;
      }
    }
    // A timeline (atendimentos) é toda visível ao cliente no portal: não há comentário interno.
    // O histórico de status (chamados_status_log) é interno e não sai daqui.
    const r = await pool.query(
      `SELECT ch.id, ch.titulo, ch.status, ch.aprovacao_cliente, ch.prioridade, ch.modulo, ch.sid,
              ch.data_abertura, ch.solicitante_nome,
              GREATEST(ch.data_abertura, ch.data_atualizacao, ch.data_aprovacao, ch.data_fechamento,
                       (SELECT MAX(a.data_atendimento) FROM atendimentos a WHERE a.chamado_id = ch.id)) AS ultima_atualizacao,
              (SELECT a.descricao FROM atendimentos a WHERE a.chamado_id = ch.id
                ORDER BY a.data_atendimento DESC, a.id DESC LIMIT 1) AS ultimo_comentario
       FROM chamados ch
       WHERE ${filtroLicenca} AND ch.origem = 'conector' AND ch.ativo = TRUE ${filtroUsuario}
       ORDER BY ch.data_abertura DESC, ch.id DESC
       LIMIT ${limite}`, params);
    res.json(r.rows.map(c => ({
      id: c.id,
      numero: `#${c.id}`,
      titulo: c.titulo,
      status: c.status,
      aprovacao_cliente: c.aprovacao_cliente,
      prioridade: c.prioridade,
      modulo: c.modulo,
      sid: c.sid,
      solicitante: c.solicitante_nome || null,
      data_abertura: c.data_abertura,
      ultima_atualizacao: c.ultima_atualizacao,
      ultimo_comentario: c.ultimo_comentario && c.ultimo_comentario.length > 2000
        ? `${c.ultimo_comentario.slice(0, 2000)}…` : c.ultimo_comentario
    })));
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao listar chamados', detalhe: err.message });
  }
});

// v10.4 — POST /chamados/:id/ver e /chamados/:id/anexos/:aid/link: o consultor lê pelo Claude um chamado do
// cliente da licença inteiro (status, timeline, anexos), o mesmo que o portal do cliente mostra. O histórico de
// status interno, a análise e o preparo do agente não saem daqui.
async function chamadoDoCliente(req, res) {
  const auth = await autenticarConector(req, res, false);
  if (!auth) return null;
  if (!/^\d+$/.test(String(req.params.id))) { res.status(400).json({ erro: 'Número de chamado inválido.' }); return null; }
  const ch = (await pool.query(
    'SELECT id FROM chamados WHERE id = $1 AND cliente_id = $2 AND ativo = TRUE',
    [req.params.id, auth.l.cliente_id])).rows[0];
  if (!ch) { res.status(404).json({ erro: 'Chamado não encontrado entre os chamados do seu cliente.' }); return null; }
  return ch;
}

router.post('/chamados/:id/ver', async (req, res) => {
  try {
    const ch = await chamadoDoCliente(req, res);
    if (!ch) return;
    res.json(await detalheChamado(ch.id, { equipe: false }));
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao ler o chamado', detalhe: err.message });
  }
});

router.post('/chamados/:id/anexos/:aid/link', async (req, res) => {
  try {
    const ch = await chamadoDoCliente(req, res);
    if (!ch) return;
    if (!/^\d+$/.test(String(req.params.aid))) return res.status(400).json({ erro: 'Número de anexo inválido.' });
    const link = await linkAnexo(ch.id, req.params.aid);
    if (!link) return res.status(404).json({ erro: 'Anexo não encontrado neste chamado.' });
    res.json(link);
  } catch (err) {
    res.status(err.status || 500).json({ erro: err.status ? err.message : 'Erro ao gerar o link do anexo', detalhe: err.message });
  }
});

// ===== CÉREBRO COMPARTILHADO (adendo "cerebro") =====
// Notas de Programas/ e Processos/ do cliente da licença, trocadas entre os conectores dele e a Marsh.

async function autenticarCerebro(req, res) {
  const auth = await autenticarConector(req, res, false);
  if (!auth) return null;
  if (!listaModulos(auth.l.modulos).includes('cerebro')) {
    res.status(403).json({ erro: 'Cérebro compartilhado não contratado nesta licença.', motivo: 'modulo' });
    return null;
  }
  return auth;
}

router.post('/cerebro/baixar', async (req, res) => {
  try {
    const auth = await autenticarCerebro(req, res);
    if (!auth) return;
    res.json(await cerebro.baixar(auth.l.cliente_id, req.body?.desde));
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao baixar o Cérebro', detalhe: err.message });
  }
});

router.post('/cerebro/enviar', async (req, res) => {
  try {
    const auth = await autenticarCerebro(req, res);
    if (!auth) return;
    const { erro, itens } = cerebro.lerLote(req.body?.notas, false);
    if (erro) return res.status(400).json({ erro });
    const quem = auth.l.titular_nome || auth.l.cliente_nome || 'Conector';
    const autor = auth.nome_maquina ? `${quem} (${auth.nome_maquina})` : quem;
    const resultados = await cerebro.gravar({ empresa_id: auth.l.empresa_id || 1, cliente_id: auth.l.cliente_id,
                                              itens, autor });
    res.json({ resultados });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao gravar no Cérebro', detalhe: err.message });
  }
});

module.exports = router;
