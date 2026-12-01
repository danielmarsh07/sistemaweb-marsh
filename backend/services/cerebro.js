/**
 * Cérebro compartilhado do Conector SAP (adendo "cerebro" da licença).
 *
 * Cada cliente tem um conjunto de notas Markdown sobre os OBJETOS dele: só `Programas/*.md` e `Processos/*.md`
 * (conhecimento do programa, tabela ou processo; demandas, requests e o método da Marsh não passam por aqui).
 * Os conectores do cliente e a máquina da Marsh enviam e baixam essas notas; o portal guarda a última versão de
 * cada uma, com um número de versão global e crescente (sequence cerebro_notas_versao_seq) para baixar só o que
 * mudou desde a última sincronização.
 *
 * Gravação otimista: quem envia diz o hash da versão em que se baseou (hash_base).
 *   - nota nova (ou removida) e hash_base nulo        -> grava ("ok")
 *   - hash atual == hash enviado                       -> nada a fazer ("igual")
 *   - hash atual == hash_base                          -> grava nova versão ("ok")
 *   - senão                                            -> "conflito", devolve a versão atual para o cliente resolver
 * Conteúdo com cara de segredo (chave de licença, chave privada, senha, client secret) é recusado.
 */
const crypto = require('crypto');
const pool = require('../db');

const RE_CAMINHO = /^(Programas|Processos)\/[^/\\]{1,150}\.md$/;
const MAX_CONTEUDO = 300 * 1024;          // bytes por nota
const MAX_NOTAS = 300;                    // notas por chamada
const MAX_LOTE = 8 * 1024 * 1024;         // bytes somados de uma chamada
const MAX_BAIXAR = 500;                   // notas por resposta do baixar
const SEGREDOS = [
  [/MRSH-[A-Z0-9]{4}-/i, 'chave de licença'],
  [/-----BEGIN/, 'chave/certificado'],
  [/clientsecret/i, 'client secret'],
  [/password\s*[=:]/i, 'senha'],
  [/senha\s*[=:]\s*\S/i, 'senha']
];

const sha256 = t => crypto.createHash('sha256').update(String(t), 'utf8').digest('hex');

function caminhoValido(c) {
  return typeof c === 'string' && RE_CAMINHO.test(c) && !c.split('/').some(p => p === '..' || p === '.');
}

/** Confere o lote. Devolve { erro } (lote inteiro inválido) ou { itens } (cada um com .recusa se for o caso). */
function lerLote(notas, permiteRemover) {
  if (!Array.isArray(notas) || !notas.length) return { erro: 'notas deve ser uma lista com pelo menos uma nota.' };
  if (notas.length > MAX_NOTAS) return { erro: `No máximo ${MAX_NOTAS} notas por envio.` };
  let total = 0;
  const vistos = new Set();
  const itens = notas.map(n => {
    const caminho = typeof n?.caminho === 'string' ? n.caminho.replace(/\\/g, '/').trim() : '';
    const removido = permiteRemover && n?.removido === true;
    const conteudo = removido ? '' : (typeof n?.conteudo === 'string' ? n.conteudo : null);
    const hashBase = n?.hash_base ? String(n.hash_base).toLowerCase() : null;
    const it = { caminho, conteudo, removido, hash_base: hashBase };
    if (!caminhoValido(caminho)) return { ...it, recusa: 'caminho inválido (só Programas/<nome>.md ou Processos/<nome>.md)' };
    if (vistos.has(caminho)) return { ...it, recusa: 'nota repetida no mesmo envio' };
    vistos.add(caminho);
    if (!permiteRemover && n?.removido) return { ...it, recusa: 'o conector não remove notas' };
    if (conteudo === null) return { ...it, recusa: 'conteudo é obrigatório' };
    const bytes = Buffer.byteLength(conteudo, 'utf8');
    total += bytes;
    if (bytes > MAX_CONTEUDO) return { ...it, recusa: `nota acima de ${MAX_CONTEUDO / 1024} KB` };
    it.hash = sha256(conteudo);
    if (n?.hash && String(n.hash).toLowerCase() !== it.hash) return { ...it, recusa: 'hash não confere com o conteúdo' };
    if (!removido) {
      const s = SEGREDOS.find(([re]) => re.test(conteudo));
      if (s) return { ...it, recusa: `conteúdo parece ter segredo (${s[1]}): tire antes de compartilhar` };
    }
    return it;
  });
  if (total > MAX_LOTE) return { erro: `Envio acima de ${MAX_LOTE / 1048576} MB: mande em lotes menores.` };
  return { itens };
}

/** Grava o lote do cliente numa transação (trava por cliente). Devolve a lista de resultados. */
async function gravar({ empresa_id, cliente_id, itens, autor }) {
  const client = await pool.connect();
  const resultados = [];
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1, $2)', [7301, cliente_id]);
    for (const it of itens) {
      if (it.recusa) { resultados.push({ caminho: it.caminho, status: 'recusado', erro: it.recusa }); continue; }
      const atual = (await client.query(
        'SELECT conteudo, hash, versao, removido FROM cerebro_notas WHERE cliente_id = $1 AND caminho = $2',
        [cliente_id, it.caminho])).rows[0];
      const existe = atual && !atual.removido;
      let grava = false;
      if (it.removido) {
        if (!atual || atual.removido) { resultados.push({ caminho: it.caminho, status: 'igual' }); continue; }
        grava = !it.hash_base || atual.hash === it.hash_base;
      } else if (!atual) {
        grava = true;                       // nota nova
      } else if (!existe) {
        // removida pela Marsh: só volta se quem envia a criou de novo (sem base); editar a antiga = conflito
        grava = !it.hash_base;
      } else if (atual.hash === it.hash) {
        resultados.push({ caminho: it.caminho, status: 'igual', versao: Number(atual.versao) });
        continue;
      } else {
        grava = atual.hash === it.hash_base;
      }
      if (!grava) {
        resultados.push({ caminho: it.caminho, status: 'conflito',
          atual: { conteudo: atual.removido ? '' : atual.conteudo, hash: atual.hash, versao: Number(atual.versao),
                   removido: atual.removido } });
        continue;
      }
      const r = await client.query(
        `INSERT INTO cerebro_notas (empresa_id, cliente_id, caminho, conteudo, hash, versao, removido, atualizado_por, atualizado_em)
         VALUES ($1, $2, $3, $4, $5, nextval('cerebro_notas_versao_seq'), $6, $7, NOW())
         ON CONFLICT (cliente_id, caminho) DO UPDATE SET conteudo = EXCLUDED.conteudo, hash = EXCLUDED.hash,
           versao = EXCLUDED.versao, removido = EXCLUDED.removido, atualizado_por = EXCLUDED.atualizado_por,
           atualizado_em = NOW()
         RETURNING versao`,
        [empresa_id, cliente_id, it.caminho, it.conteudo, it.hash, it.removido, String(autor || '').slice(0, 150)]);
      resultados.push({ caminho: it.caminho, status: 'ok', versao: Number(r.rows[0].versao) });
    }
    await client.query('COMMIT');
    return resultados;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Notas do cliente com versão maior que `desde`, em ordem de versão (até MAX_BAIXAR; `mais` se houver resto). */
async function baixar(cliente_id, desde) {
  const d = Number.isSafeInteger(Number(desde)) && Number(desde) > 0 ? Number(desde) : 0;
  const r = await pool.query(
    `SELECT caminho, conteudo, hash, versao, removido, atualizado_por, atualizado_em FROM cerebro_notas
     WHERE cliente_id = $1 AND versao > $2 ORDER BY versao LIMIT $3`, [cliente_id, d, MAX_BAIXAR + 1]);
  const mais = r.rows.length > MAX_BAIXAR;
  const notas = r.rows.slice(0, MAX_BAIXAR).map(n => ({ ...n, versao: Number(n.versao),
    conteudo: n.removido ? '' : n.conteudo }));
  const max = (await pool.query('SELECT COALESCE(MAX(versao), 0) AS v FROM cerebro_notas WHERE cliente_id = $1',
    [cliente_id])).rows[0].v;
  // versao_atual = até onde esta resposta cobre: com resto, a última versão entregue (o conector pede de novo)
  return { versao_atual: mais ? notas[notas.length - 1].versao : Number(max), notas, ...(mais ? { mais: true } : {}) };
}

module.exports = { lerLote, gravar, baixar, sha256, caminhoValido, MAX_NOTAS, MAX_CONTEUDO, MAX_LOTE, MAX_BAIXAR };
