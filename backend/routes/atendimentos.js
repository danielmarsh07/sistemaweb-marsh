const express = require('express');
const router = express.Router();
const pool = require('../db');
const { registrarAtendimento, acaoDeTipoAntigo, AtendimentoErro } = require('../services/atendimento');
const { ladoDoRemetente } = require('../middleware/chamados-do-aluno');

// GET - Listar atendimentos de um chamado
router.get('/chamado/:chamado_id', async (req, res) => {
  const empresa_id = req.usuario.empresa_id || 1;
  const isCliente = req.usuario.tipo === 'cliente';
  try {
    // Garante que o chamado pertence à empresa (e ao cliente, se for cliente)
    let q = 'SELECT id, cliente_id FROM chamados WHERE id = $1 AND empresa_id = $2 AND ativo = TRUE';
    const params = [req.params.chamado_id, empresa_id];
    if (isCliente) {
      if (!req.usuario.cliente_id) {
        return res.status(403).json({ erro: 'Usuário não vinculado a um cliente.' });
      }
      q += ' AND cliente_id = $3';
      params.push(req.usuario.cliente_id);
    }
    const chamadoOk = await pool.query(q, params);
    if (chamadoOk.rows.length === 0) {
      return res.status(404).json({ erro: 'Chamado não encontrado' });
    }

    const result = await pool.query(
      `SELECT a.*, u.nome as usuario_nome
       FROM atendimentos a
       LEFT JOIN usuarios u ON u.id = a.usuario_id
       WHERE a.chamado_id = $1
       ORDER BY a.data_atendimento ASC`,
      [req.params.chamado_id]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao buscar atendimentos', detalhe: err.message });
  }
});

// POST - Registrar atendimento em um chamado
// v10.2: continua aceitando o formato antigo { chamado_id, tipo, descricao } (portal do cliente, integrações),
// mas grava pelo serviço único (services/atendimento.js): Solução vira a ação Resolvido; Contato com cliente e
// Escalamento viram Comentário. Aceita também { acao } direto.
router.post('/', async (req, res) => {
  const empresa_id = req.usuario.empresa_id || 1;
  const isCliente = req.usuario.tipo === 'cliente';
  const { chamado_id, tipo, acao, descricao, tempo_gasto_minutos } = req.body || {};
  if (!chamado_id || !String(descricao || '').trim()) {
    return res.status(400).json({ erro: 'chamado_id e descrição são obrigatórios' });
  }
  try {
    let q = `SELECT * FROM chamados WHERE id = $1 AND empresa_id = $2 AND ativo = TRUE`;
    const params = [chamado_id, empresa_id];
    if (isCliente) {
      if (!req.usuario.cliente_id) return res.status(403).json({ erro: 'Usuário não vinculado a um cliente.' });
      q += ' AND cliente_id = $3';
      params.push(req.usuario.cliente_id);
    }
    const ch = (await pool.query(q, params)).rows[0];
    if (!ch) return res.status(404).json({ erro: 'Chamado não encontrado' });
    // Cliente só comenta por esta rota (mudar status é pela rota própria)
    const acaoFinal = isCliente ? 'comentario' : (acao || acaoDeTipoAntigo(tipo));
    const r = await registrarAtendimento({
      // v11.6: atendente da área (usuário do cliente) comenta como atendimento: o aviso vai ao solicitante
      chamado: ch, usuario: { id: req.usuario.id, nome: req.usuario.nome, tipo: ladoDoRemetente(req, ch) },
      acao: acaoFinal, descricao, tempo: parseInt(tempo_gasto_minutos, 10) || 0
    });
    res.status(201).json({ mensagem: 'Atendimento registrado com sucesso!', atendimento: r.atendimento, chamado: r.chamado });
  } catch (err) {
    if (err instanceof AtendimentoErro) return res.status(err.status).json({ erro: err.message });
    res.status(500).json({ erro: 'Erro ao registrar atendimento', detalhe: err.message });
  }
});

// DELETE - Remover atendimento
router.delete('/:id', async (req, res) => {
  if (req.usuario.tipo === 'cliente') {
    return res.status(403).json({ erro: 'Cliente não pode remover atendimentos.' });
  }
  const empresa_id = req.usuario.empresa_id || 1;
  try {
    // Verifica que o atendimento pertence a um chamado da empresa
    const check = await pool.query(
      `SELECT a.id FROM atendimentos a
       JOIN chamados ch ON ch.id = a.chamado_id
       WHERE a.id = $1 AND ch.empresa_id = $2`,
      [req.params.id, empresa_id]
    );
    if (check.rows.length === 0) {
      return res.status(404).json({ erro: 'Atendimento não encontrado' });
    }

    await pool.query('DELETE FROM atendimentos WHERE id = $1', [req.params.id]);
    res.json({ mensagem: 'Atendimento removido com sucesso!' });
  } catch (err) {
    res.status(500).json({ erro: 'Erro ao remover atendimento', detalhe: err.message });
  }
});

module.exports = router;
