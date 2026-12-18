// ===== CONFIG =====
const API_URL = '/api';

// ===== AUTH =====
const token = localStorage.getItem('token');
const usuario = JSON.parse(localStorage.getItem('usuario') || 'null');

if (!token) {
  window.location.href = '/login.html';
}

if (usuario) {
  const el = document.getElementById('usuario-nome');
  if (el) el.textContent = usuario.nome;

  // Abaixo de "MARSH" vai "Consultoria" (como no login); outra empresa aparece pelo próprio nome
  const emp = document.getElementById('sidebar-empresa');
  const nomeEmp = (usuario.empresa_nome || '').trim();
  if (emp) emp.textContent = !nomeEmp || /^marsh( consultoria)?$/i.test(nomeEmp) ? 'Consultoria' : nomeEmp;

  // Rodapé do menu: iniciais e perfil do usuário
  const partes = (usuario.nome || '').trim().split(/\s+/).filter(Boolean);
  const iniciais = ((partes[0] || '?')[0] + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
  const av = document.getElementById('usuario-avatar');
  if (av) av.textContent = iniciais;
  const perfis = { admin_sistema: 'Administrador do sistema', admin_empresa: 'Administrador',
                   tecnico: 'Técnico', cliente: 'Cliente' };
  const pf = document.getElementById('usuario-perfil');
  if (pf) pf.textContent = perfis[usuario.tipo] || '';

  // Banner da visão geral: saudação pelo horário + data por extenso
  const hora = new Date().getHours();
  const saud = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite';
  const hs = document.getElementById('hero-saudacao');
  if (hs) hs.textContent = `${saud}, ${partes[0] || ''}`.trim();
  const hr = document.getElementById('hero-resumo');
  if (hr) {
    const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    hr.textContent = `Hoje é ${hoje}. Aqui está o resumo do Sistema Marsh.`;
  }
}

// Botão do cabeçalho: alterna entre o Sereno claro e o escuro
function alternarClaroEscuro() {
  if (!window.Theme) return;
  const escuros = ['sereno-escuro', 'dark'];
  Theme.set(escuros.includes(Theme.get()) ? 'sereno' : 'sereno-escuro');
}

// Helper: fetch com token automático
async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...(options.headers || {})
    }
  });

  if (res.status === 401) {
    localStorage.removeItem('token');
    localStorage.removeItem('usuario');
    window.location.href = '/login.html';
    return null;
  }

  return res;
}

function logout() {
  localStorage.removeItem('token');
  localStorage.removeItem('usuario');
  window.location.href = '/login.html';
}

// ===== STATE =====
let currentPage = 'dashboard';
let clienteEmEdicao = null;
let fornecedorEmEdicao = null;
let tecnologiaEmEdicao = null;
let chamadoEmEdicao = null;
let usuarioEmEdicao = null;
let transacaoEmEdicao = null;
let categoriaTransEmEdicao = null;

// Caches das listagens (para filtragem/ordenacao client-side)
let _clientesCache = [];
let _fornecedoresCache = [];
let _usuariosCache = [];
let _transacoesCache = [];
let _clientesChamadosCache = [];
let _categoriasTransCache = [];

// ===== PERFIL TÉCNICO =====
// Técnico vê só os próprios dados e chamados: o menu fica com estas telas e qualquer outra (pelo endereço ou
// atalho) volta para a Visão geral. O backend também barra (middleware escopo-tecnico).
const PAGINAS_TECNICO = ['dashboard', 'chamados', 'configuracoes', 'roteiro', 'versoes'];
const ehPerfilTecnico = () => !!usuario && usuario.tipo === 'tecnico';

function aplicarPerfilTecnico() {
  if (!ehPerfilTecnico()) return;
  document.querySelectorAll('.sidebar .nav-link[data-page], .bottom-nav-item[data-page]').forEach(l => {
    if (!PAGINAS_TECNICO.includes(l.dataset.page)) l.hidden = true;
  });
  document.querySelectorAll('.sidebar .nav-group').forEach(g => {
    if (![...g.querySelectorAll('.nav-link[data-page]')].some(l => !l.hidden)) g.hidden = true;
  });
  const hr = document.getElementById('hero-resumo');
  if (hr) hr.textContent = hr.textContent.replace('resumo do Sistema Marsh', 'resumo dos seus chamados');
}

// ===== INIT =====
document.addEventListener('DOMContentLoaded', () => {
  aplicarPerfilTecnico();
  setupEventListeners();
  iniciarMenuGrupos();
  loadDashboard();
  iniciarHistoricoNavegacao();
});

// ===== EVENT LISTENERS =====
function setupEventListeners() {
  // Navegação
  document.querySelectorAll('.nav-link, .bottom-nav-item[data-page]').forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const page = link.dataset.page;
      showPage(page);
    });
  });
  iniciarMenuMobile();

  // Versão atual no rodapé do menu (vem de /changelog.js); clicar abre o histórico
  const versaoEl = document.getElementById('versao-sistema');
  if (versaoEl && window.MARSH_VERSAO) {
    versaoEl.textContent = `Sistema Marsh ${window.MARSH_VERSAO}`;
    versaoEl.addEventListener('click', (e) => { e.preventDefault(); showPage('versoes'); });
  }

  // Botões de novo
  document.getElementById('btn-novo-cliente').addEventListener('click', async () => {
    clienteEmEdicao = null;
    resetForm('#form-cliente');
    document.getElementById('modal-cliente-titulo').textContent = 'Novo Cliente';
    await renderTecnologiasClienteCheckboxes([]);
    showModal('#modal-cliente');
  });

  document.getElementById('btn-novo-fornecedor').addEventListener('click', () => {
    fornecedorEmEdicao = null;
    resetForm('#form-fornecedor');
    document.getElementById('modal-fornecedor-titulo').textContent = 'Novo Fornecedor';
    showModal('#modal-fornecedor');
  });

  document.getElementById('btn-novo-usuario').addEventListener('click', async () => {
    usuarioEmEdicao = null;
    resetForm('#form-usuario');
    document.getElementById('modal-usuario-titulo').textContent = 'Novo Usuário';
    document.getElementById('campo-convite-usuario').style.display = '';
    document.querySelector('#form-usuario [name="enviar_convite"]').checked = true;
    alternarConviteUsuario();
    toggleClienteSelect();
    await preencherSelectClientesUsuario();
    showModal('#modal-usuario');
  });

  document.getElementById('btn-nova-tecnologia').addEventListener('click', () => {
    tecnologiaEmEdicao = null;
    resetForm('#form-tecnologia');
    document.getElementById('modal-tecnologia-titulo').textContent = 'Nova Tecnologia';
    showModal('#modal-tecnologia');
  });

  document.getElementById('btn-novo-chamado').addEventListener('click', async () => {
    chamadoEmEdicao = null;
    resetForm('#form-chamado');
    document.getElementById('modal-chamado-titulo').textContent = 'Novo Chamado';
    document.getElementById('campo-status-chamado').style.display = 'none';
    document.getElementById('campo-anexos-chamado').style.display = 'block';
    limparEstadoNovoChamado();
    await preencherSelectsChamado();
    showModal('#modal-chamado');
  });

  inicializarDropzoneChamado();

  document.getElementById('btn-nova-transacao').addEventListener('click', () => {
    transacaoEmEdicao = null;
    resetForm('#form-transacao');
    document.getElementById('modal-transacao-titulo').textContent = 'Nova Transação';
    document.getElementById('transacao-id').value = '';
    popularSelectCategoriaTransacao('', '');
    resetRepetirTransacao(true); // mostra bloco repetir
    const btn = document.getElementById('btn-salvar-transacao');
    if (btn) btn.textContent = 'Salvar';
    showModal('#modal-transacao');
  });

  // Quando o tipo muda no modal de transação, atualiza as categorias disponíveis
  const formTrans = document.getElementById('form-transacao');
  if (formTrans) {
    formTrans.tipo.addEventListener('change', (e) => {
      popularSelectCategoriaTransacao(e.target.value, '');
    });
    formTrans.data?.addEventListener('change', atualizarPreviewRepetir);
  }

  // Bloco "Repetir lançamento" — toggle + preview
  const repetirCheck = document.getElementById('repetir-transacao-check');
  if (repetirCheck) {
    repetirCheck.addEventListener('change', () => {
      document.getElementById('repetir-transacao-opcoes').style.display =
        repetirCheck.checked ? 'block' : 'none';
      atualizarPreviewRepetir();
    });
    document.getElementById('repetir-periodicidade')?.addEventListener('change', atualizarPreviewRepetir);
    document.getElementById('repetir-data-final')?.addEventListener('change', atualizarPreviewRepetir);
  }

  document.getElementById('btn-nova-categoria-trans').addEventListener('click', () => {
    categoriaTransEmEdicao = null;
    resetForm('#form-categoria-transacao');
    document.getElementById('modal-categoria-transacao-titulo').textContent = 'Nova Categoria';
    document.getElementById('categoria-transacao-id').value = '';
    document.getElementById('categoria-trans-ativo-group').style.display = 'none';
    const btn = document.getElementById('btn-salvar-categoria-trans');
    if (btn) btn.textContent = 'Salvar';
    showModal('#modal-categoria-transacao');
  });

  document.getElementById('form-categoria-transacao').addEventListener('submit', (e) => {
    e.preventDefault();
    salvarCategoriaTransacao();
  });

  // Fechar modais
  document.querySelectorAll('.btn-close').forEach(btn => {
    btn.addEventListener('click', (e) => {
      closeModal(e.target.closest('.modal'));
    });
  });

  document.querySelectorAll('.btn-cancel').forEach(btn => {
    btn.addEventListener('click', (e) => {
      closeModal(e.target.closest('.modal'));
    });
  });

  // Modal em modo página (detalhe do chamado): Esc volta para a lista, se nada estiver aberto por cima
  // (outra janela, lightbox de anexo) e o foco não estiver num campo de texto.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const pagina = document.querySelector('.modal.modal-pagina.show');
    if (!pagina) return;
    if (document.querySelectorAll('.modal.show').length > 1) return;
    if (document.querySelector('.lightbox-dash.show')) return;
    if (e.target.closest && e.target.closest('input, textarea, select')) return;
    closeModal(pagina);
  });

  // Fecha o modal só quando o usuário clicou no backdrop (mousedown E mouseup no backdrop).
  // Evita fechar quando o usuário começa a selecionar texto dentro do form e solta o mouse fora.
  document.querySelectorAll('.modal').forEach(modal => {
    let mousedownNoBackdrop = false;
    modal.addEventListener('mousedown', (e) => {
      mousedownNoBackdrop = (e.target === modal);
    });
    modal.addEventListener('mouseup', (e) => {
      if (mousedownNoBackdrop && e.target === modal) {
        closeModal(modal);
      }
      mousedownNoBackdrop = false;
    });
  });

  // Submits
  document.getElementById('form-cliente').addEventListener('submit', (e) => {
    e.preventDefault();
    salvarCliente();
  });

  document.getElementById('form-fornecedor').addEventListener('submit', (e) => {
    e.preventDefault();
    salvarFornecedor();
  });

  document.getElementById('form-tecnologia').addEventListener('submit', (e) => {
    e.preventDefault();
    salvarTecnologia();
  });

  document.getElementById('btn-novo-curso').addEventListener('click', abrirNovoCurso);
  document.getElementById('form-curso').addEventListener('submit', (e) => { e.preventDefault(); salvarCurso(); });
  document.getElementById('form-aula').addEventListener('submit', (e) => { e.preventDefault(); salvarAula(); });

  document.getElementById('btn-nova-licenca').addEventListener('click', abrirNovaLicenca);
  document.getElementById('form-licenca').addEventListener('submit', (e) => {
    e.preventDefault();
    salvarLicenca();
  });

  document.getElementById('form-chamado').addEventListener('submit', (e) => {
    e.preventDefault();
    salvarChamado();
  });

  document.getElementById('form-atendimento').addEventListener('submit', (e) => {
    e.preventDefault();
    salvarAtendimento();
  });

  document.getElementById('form-usuario').addEventListener('submit', (e) => {
    e.preventDefault();
    salvarUsuario();
  });

  document.getElementById('form-reset-senha').addEventListener('submit', (e) => {
    e.preventDefault();
    salvarResetSenha();
  });

  document.getElementById('form-minha-senha').addEventListener('submit', (e) => {
    e.preventDefault();
    alterarMinhaSenha();
  });

  document.getElementById('form-transacao').addEventListener('submit', (e) => {
    e.preventDefault();
    salvarTransacao();
  });
}

// ===== MENU LATERAL: grupos recolhíveis =====
const MENU_GRUPOS_KEY = 'menuGruposFechados';

function lerGruposFechados() {
  try { return JSON.parse(localStorage.getItem(MENU_GRUPOS_KEY) || '[]'); } catch { return []; }
}

function abrirFecharGrupo(grupo, aberto, salvar = true) {
  const btn = grupo.querySelector('.nav-group-title');
  btn.setAttribute('aria-expanded', String(aberto));
  // Itens escondidos não recebem foco pelo Tab
  grupo.querySelectorAll('.nav-link').forEach(a => { a.tabIndex = aberto ? 0 : -1; });
  if (!salvar) return;
  const fechados = new Set(lerGruposFechados());
  if (aberto) fechados.delete(grupo.dataset.grupo); else fechados.add(grupo.dataset.grupo);
  try { localStorage.setItem(MENU_GRUPOS_KEY, JSON.stringify([...fechados])); } catch {}
}

function iniciarMenuGrupos() {
  const fechados = lerGruposFechados();
  document.querySelectorAll('.nav-group').forEach(grupo => {
    abrirFecharGrupo(grupo, !fechados.includes(grupo.dataset.grupo), false);
    grupo.querySelector('.nav-group-title').addEventListener('click', () => {
      const aberto = grupo.querySelector('.nav-group-title').getAttribute('aria-expanded') === 'true';
      abrirFecharGrupo(grupo, !aberto);
    });
  });
}

// Marca o grupo da página atual (fica destacado quando recolhido)
function marcarGrupoAtivo(page) {
  document.querySelectorAll('.nav-group').forEach(grupo => {
    grupo.classList.toggle('tem-ativo', !!grupo.querySelector(`.nav-link[data-page="${page}"]`));
  });
}

// ===== MENU MOBILE (gaveta com todas as telas) =====
// No celular a barra de baixo tem só 4 atalhos + "Menu"; a gaveta é montada a partir do menu lateral,
// então qualquer tela nova no menu aparece aqui sem mexer no HTML.
const PAGINAS_BARRA_MOBILE = ['dashboard', 'chamados', 'clientes', 'faturamento'];

function montarMenuMobile() {
  const corpo = document.getElementById('menu-mobile-corpo');
  if (!corpo) return;
  corpo.textContent = '';
  const item = link => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'menu-mobile-item';
    b.dataset.page = link.dataset.page;
    if (link.dataset.page === currentPage) b.classList.add('active');
    const icone = link.querySelector('svg.icon');
    if (icone) b.appendChild(icone.cloneNode(true));
    const rotulo = document.createElement('span');
    rotulo.textContent = [...link.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join(' ').trim();
    b.appendChild(rotulo);
    const badge = link.querySelector('.nav-badge');
    if (badge && !badge.hidden && badge.textContent.trim() !== '0') {
      const s = document.createElement('span');
      s.className = 'menu-mobile-badge';
      s.textContent = badge.textContent.trim();
      b.appendChild(s);
    }
    b.addEventListener('click', () => { fecharMenuMobile(); showPage(b.dataset.page); });
    return b;
  };
  const secao = (titulo, links) => {
    if (!links.length) return;
    const div = document.createElement('section');
    div.className = 'menu-mobile-secao';
    if (titulo) {
      const h = document.createElement('h3');
      h.textContent = titulo;
      div.appendChild(h);
    }
    const grade = document.createElement('div');
    grade.className = 'menu-mobile-grade';
    links.forEach(l => grade.appendChild(item(l)));
    div.appendChild(grade);
    corpo.appendChild(div);
  };
  const nav = document.querySelector('.sidebar nav');
  if (!nav) return;
  // Links soltos no topo (Visão geral) e depois cada grupo, na ordem do menu lateral; grupos escondidos pelo perfil ficam de fora
  secao(null, [...nav.querySelectorAll(':scope > .nav-link[data-page]')]);
  nav.querySelectorAll(':scope > .nav-group').forEach(g => {
    if (g.hidden || g.style.display === 'none') return;
    const titulo = g.querySelector('.nav-group-title span');
    secao(titulo ? titulo.textContent.trim() : '', [...g.querySelectorAll('.nav-link[data-page]')].filter(l => !l.hidden && l.style.display !== 'none'));
  });
  const usuario = document.getElementById('menu-mobile-usuario');
  if (usuario) {
    const nome = (document.getElementById('usuario-nome') || {}).textContent || '';
    usuario.textContent = [nome, window.MARSH_VERSAO ? `Sistema Marsh ${window.MARSH_VERSAO}` : ''].filter(Boolean).join(' · ');
  }
}

function abrirMenuMobile() {
  const menu = document.getElementById('menu-mobile');
  if (!menu) return;
  montarMenuMobile();
  menu.hidden = false;
  document.body.classList.add('menu-mobile-aberto');
  requestAnimationFrame(() => menu.classList.add('aberto'));
  const fechar = menu.querySelector('.menu-mobile-topo [data-fechar-menu]');
  if (fechar) fechar.focus({ preventScroll: true });
}

function fecharMenuMobile() {
  const menu = document.getElementById('menu-mobile');
  if (!menu || menu.hidden) return;
  menu.classList.remove('aberto');
  document.body.classList.remove('menu-mobile-aberto');
  setTimeout(() => { if (!menu.classList.contains('aberto')) menu.hidden = true; }, 220);
}

function iniciarMenuMobile() {
  const btn = document.getElementById('btn-menu-mobile');
  const menu = document.getElementById('menu-mobile');
  if (!btn || !menu) return;
  btn.addEventListener('click', () => (menu.hidden ? abrirMenuMobile() : fecharMenuMobile()));
  menu.querySelectorAll('[data-fechar-menu]').forEach(el => el.addEventListener('click', fecharMenuMobile));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharMenuMobile(); });
}

// ===== HISTÓRICO DE NAVEGAÇÃO =====
// Cada tela vira uma entrada no histórico do navegador: o gesto de voltar do iPhone (arrastar da borda)
// e o botão voltar do Android passam a voltar para a tela anterior em vez de sair do sistema.
function iniciarHistoricoNavegacao() {
  window.addEventListener('popstate', e => {
    const page = e.state && e.state.page;
    fecharMenuMobile();
    if (page && document.getElementById(`${page}-page`)) showPage(page, { semHistorico: true });
  });
  // Abrir já numa tela pelo endereço (ex.: /dashboard.html#versoes)
  const inicial = decodeURIComponent(location.hash.slice(1));
  if (inicial && inicial !== 'dashboard' && document.getElementById(`${inicial}-page`)) {
    history.replaceState({ page: 'dashboard' }, '', location.pathname);
    showPage(inicial);
  } else {
    history.replaceState({ page: 'dashboard' }, '', location.pathname);
  }
}

// ===== NAVIGATION =====
function showPage(page, opcoes = {}) {
  if (!page) return;
  if (ehPerfilTecnico() && !PAGINAS_TECNICO.includes(page)) page = 'dashboard';
  if (!opcoes.semHistorico && history.state && history.state.page !== page) {
    history.pushState({ page }, '', `#${page}`);
  }
  document.querySelectorAll('.nav-link, .bottom-nav-item').forEach(link => link.classList.remove('active'));
  document.querySelectorAll(`[data-page="${page}"]`).forEach(el => el.classList.add('active'));
  const btnMenu = document.getElementById('btn-menu-mobile');
  if (btnMenu) btnMenu.classList.toggle('active', !PAGINAS_BARRA_MOBILE.includes(page));
  marcarGrupoAtivo(page);

  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const pageEl = document.getElementById(`${page}-page`);
  if (pageEl) pageEl.classList.add('active');

  const titles = {
    dashboard: 'Visão geral',
    clientes: 'Clientes',
    fornecedores: 'Fornecedores',
    tecnologias: 'Tecnologias',
    chamados: 'Chamados',
    transacoes: 'Transações Financeiras',
    'categorias-transacao': 'Categorias de Transação',
    usuarios: 'Usuários do Sistema',
    configuracoes: 'Configurações',
    licencas: 'Licenças',
    treinamentos: 'Treinamentos',
    faturamento: 'Faturamento',
    contratos: 'Contratos',
    'contas-pagar': 'Contas a pagar',
    'fluxo-caixa': 'Fluxo de caixa',
    dre: 'DRE gerencial',
    funil: 'Funil de vendas',
    'simulador-conector': 'Simulador Conector SAP',
    loja: 'Loja de cursos',
    'precos-conector': 'Preços Conector SAP',
    'beneficios-conector': 'Benefícios do Conector',
    'contratos-conector': 'Contratos do Conector',
    relatorios: 'Relatórios',
    roteiro: 'Roteiro de uso',
    versoes: 'Versões',
    'visao-mensal': 'Visão mensal',
    'consumo-ia': 'Consumo de IA',
    'contas-financeiras': 'Contas e cartões',
    'categorias-despesa': 'Categorias de despesa',
    alertas: 'Alertas do sistema',
    'marketing-calendario': 'Calendário de posts',
    'marketing-metricas': 'Métricas do Instagram',
    'marketing-conta': 'Conta do Instagram'
  };
  document.getElementById('page-title').textContent = titles[page] || page;

  currentPage = page;

  if (page === 'clientes') loadClientes();
  if (page === 'fornecedores') loadFornecedores();
  if (page === 'tecnologias') loadTecnologias();
  if (page === 'chamados') { aplicarFiltroPadraoChamados(); loadChamados(); }
  if (page === 'transacoes') loadTransacoes();
  if (page === 'categorias-transacao') loadCategoriasTransacao();
  if (page === 'usuarios') loadUsuarios();
  // Cards do roteiro marcados "roteiro-so-admin" (ex.: cadastro de servidor SAP) só aparecem para administradores
  if (page === 'roteiro') {
    const ehAdmin = !!usuario && ['admin_empresa', 'admin_sistema'].includes(usuario.tipo);
    document.querySelectorAll('.roteiro-so-admin').forEach(card => { card.hidden = !ehAdmin; });
  }
  if (page === 'configuracoes') renderThemePicker();
  if (page === 'licencas') loadLicencas();
  if (page === 'treinamentos') loadCursos();
  if (page === 'faturamento') loadFaturamento();
  if (page === 'contratos') loadContratos();
  if (page === 'contas-pagar') loadContasPagar();
  if (page === 'fluxo-caixa') loadFluxoCaixa();
  if (page === 'dre') loadDre();
  if (page === 'funil') loadFunil();
  if (page === 'simulador-conector') loadSimuladorConector();
  if (page === 'precos-conector') loadPaginaPrecosConector();
  if (page === 'beneficios-conector') loadBeneficiosConector();
  if (page === 'loja') loadLoja();
  if (page === 'contratos-conector') loadContratosConector();
  if (page === 'relatorios') loadRelatorios();
  if (page === 'visao-mensal') loadVisaoMensal();
  if (page === 'consumo-ia') loadConsumoIa();
  if (page === 'contas-financeiras') loadPaginaContasFinanceiras();
  if (page === 'categorias-despesa') loadPaginaCategoriasDespesa();
  if (page === 'alertas') loadAlertas();
  if (page === 'marketing-calendario') loadCalendarioMarketing();
  if (page === 'marketing-metricas') loadMetricasMarketing();
  if (page === 'marketing-conta') loadContaMarketing();
  if (page === 'versoes') renderVersoes();
}

// ===== VERSÕES (histórico em /changelog.js) =====
function renderVersoes() {
  const lista = document.getElementById('versoes-lista');
  const versoes = window.MARSH_CHANGELOG || [];
  if (!versoes.length) { lista.innerHTML = '<p class="fin-muted">Histórico indisponível.</p>'; return; }
  const dataLonga = iso => {
    const [a, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(a, m - 1, d)).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' });
  };
  lista.innerHTML = versoes.map((v, i) => `
    <article class="rel-card versao-card${i === 0 ? ' atual' : ''}">
      <header class="versao-cabecalho">
        <span class="versao-numero">${escapeHtml(v.versao)}</span>
        ${i === 0 ? '<span class="versao-selo">Versão atual</span>' : ''}
        <time datetime="${escapeHtml(v.data)}">${escapeHtml(dataLonga(v.data))}</time>
      </header>
      <ul>${v.destaques.map(d => `<li>${escapeHtml(d)}</li>`).join('')}</ul>
    </article>`).join('');
}

// ===== SEÇÕES RECOLHÍVEIS (Visão geral) =====
// .secao-recolhivel[data-secao] com h3.secao-titulo + .secao-corpo: o título vira botão que recolhe/expande.
// A escolha fica guardada por seção neste navegador.
function iniciarSecoesRecolhiveis() {
  document.querySelectorAll('.secao-recolhivel[data-secao]').forEach(secao => {
    const titulo = secao.querySelector(':scope > .secao-titulo');
    const corpo = secao.querySelector(':scope > .secao-corpo');
    if (!titulo || !corpo || titulo.querySelector('.secao-toggle')) return;
    const chave = `secao-recolhida:${secao.dataset.secao}`;
    corpo.id = corpo.id || `${secao.dataset.secao}-corpo`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'secao-toggle';
    btn.setAttribute('aria-controls', corpo.id);
    btn.innerHTML = `<span>${titulo.innerHTML}</span><span class="secao-chevron" aria-hidden="true"></span>`;
    titulo.textContent = '';
    titulo.appendChild(btn);
    const aplicar = recolhida => {
      corpo.hidden = recolhida;
      secao.classList.toggle('recolhida', recolhida);
      btn.setAttribute('aria-expanded', String(!recolhida));
      btn.title = recolhida ? 'Expandir' : 'Recolher';
    };
    let recolhida = false;
    try { recolhida = localStorage.getItem(chave) === '1'; } catch { /* sem storage */ }
    aplicar(recolhida);
    btn.addEventListener('click', () => {
      const nova = !corpo.hidden;
      aplicar(nova);
      try { nova ? localStorage.setItem(chave, '1') : localStorage.removeItem(chave); } catch { /* sem storage */ }
    });
  });
}
document.addEventListener('DOMContentLoaded', iniciarSecoesRecolhiveis);

// ===== CONFIGURAÇÕES / THEME PICKER =====
function renderThemePicker() {
  const root = document.getElementById('theme-picker');
  if (!root || !window.Theme) return;
  const ativo = window.Theme.get();
  const temas = window.Theme.list();
  root.innerHTML = temas.map(t => `
    <div class="theme-card ${t.id === ativo ? 'is-active' : ''}" data-theme-id="${t.id}" role="button" tabindex="0" aria-pressed="${t.id === ativo}">
      <span class="theme-card-check" aria-hidden="true">✓</span>
      <div class="theme-preview" style="background:${t.swatches[0]}">
        <div class="theme-preview-sidebar" style="background:${t.sidebar}; border-right:1px solid ${t.borda}"></div>
        <div class="theme-preview-main">
          <span class="theme-preview-bar long"  style="background:${t.swatches[3]}; opacity:0.85"></span>
          <span class="theme-preview-bar short" style="background:${t.swatches[2]}"></span>
          <span class="theme-preview-card"      style="background:${t.swatches[1]}; border-color:${t.borda}"></span>
        </div>
      </div>
      <div class="theme-card-info">
        <span class="theme-card-nome">${escapeHtml(t.nome)}</span>
        <span class="theme-card-desc">${escapeHtml(t.descricao)}</span>
      </div>
      <div class="theme-card-swatches" aria-hidden="true">
        ${t.swatches.map(c => `<span class="theme-swatch" style="background:${c}"></span>`).join('')}
      </div>
    </div>
  `).join('');

  root.querySelectorAll('.theme-card').forEach(card => {
    card.addEventListener('click', () => aplicarTema(card.dataset.themeId));
    card.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); aplicarTema(card.dataset.themeId); }
    });
  });
}

async function aplicarTema(id) {
  if (!window.Theme) return;
  await window.Theme.set(id);
  // Atualiza estado visual dos cards
  document.querySelectorAll('.theme-card').forEach(c => {
    const isAtivo = c.dataset.themeId === id;
    c.classList.toggle('is-active', isAtivo);
    c.setAttribute('aria-pressed', isAtivo);
  });
}

// ===== DASHBOARD =====
async function loadDashboard() {
  const tbodyRecent = document.getElementById('dashboard-chamados-tbody');
  if (tbodyRecent && tbodyRecent.querySelector('.text-center')) {
    tbodyRecent.innerHTML = skeletonRows(6, 3);
  }
  try {
    const [resumo, chamadosResp] = await Promise.all([
      apiFetch(`${API_URL}/empresas/resumo`).then(r => r ? r.json() : {}),
      apiFetch(`${API_URL}/chamados?status=aberto&limit=10`).then(r => r ? r.json() : {})
    ]);
    loadDashboardFinanceiro();
    const chamados = Array.isArray(chamadosResp) ? chamadosResp : (chamadosResp.chamados || []);

    if (resumo) {
      animateCounter(document.getElementById('total-clientes'), resumo.clientes || 0);
      if (resumo.chamados) {
        const abertos = parseInt(resumo.chamados.abertos || 0) + parseInt(resumo.chamados.em_andamento || 0);
        animateCounter(document.getElementById('total-chamados-abertos'), abertos);
      }
    }

    // Chamados recentes
    renderDashboardChamados(Array.isArray(chamados) ? chamados.slice(0, 5) : []);
  } catch (err) {
    console.error('Erro ao carregar dashboard:', err);
  }
}

// Cards e lista financeira da visão geral (só administradores enxergam o financeiro)
async function loadDashboardFinanceiro() {
  const blocos = document.querySelectorAll('.dash-fin');
  if (!usuario || !['admin_empresa', 'admin_sistema'].includes(usuario.tipo)) {
    blocos.forEach(b => { b.hidden = true; });
    return;
  }
  const hoje = new Date();
  const comp = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
  const [rr, rf] = await Promise.all([
    apiFetch(`${API_URL}/financeiro/resumo?competencia=${comp}`),
    apiFetch(`${API_URL}/financeiro/faturas?status=pendentes`)
  ]);
  if (!rr || !rf || !rr.ok || !rf.ok) { blocos.forEach(b => { b.hidden = true; }); return; }
  const r = await rr.json();
  animateCounter(document.getElementById('dash-contratos'), r.contratos || 0);
  animateCounter(document.getElementById('dash-mrr'), r.mrr || 0, { formatter: formatMoeda });
  animateCounter(document.getElementById('dash-areceber'), r.a_receber || 0, { formatter: formatMoeda });
  animateCounter(document.getElementById('dash-vencido'), r.vencido || 0, { formatter: formatMoeda });
  document.getElementById('dash-vencido').style.color = r.vencido > 0 ? '#b42318' : '';

  const abertas = (await rf.json()).sort((a, b) => a.data_vencimento.localeCompare(b.data_vencimento)).slice(0, 6);
  const tbody = document.getElementById('dash-recebimentos-tbody');
  tbody.innerHTML = abertas.length ? abertas.map(f => `
    <tr style="cursor:pointer" onclick="document.getElementById('fin-competencia').value='${f.competencia.slice(0, 7)}';showPage('faturamento')">
      <td data-label="Cliente"><strong>${escapeHtml(f.cliente_nome)}</strong></td>
      <td data-label="Competência">${f.competencia.slice(5, 7)}/${f.competencia.slice(0, 4)}</td>
      <td data-label="A receber" class="fin-num">${formatMoeda(f.valor_liquido ?? f.valor)}</td>
      <td data-label="Vencimento">${diaBr(f.data_vencimento)}</td>
      <td data-label="Situação">${f.vencida
        ? '<span class="fin-pill" style="--pill:#b42318">Vencida</span>'
        : '<span class="fin-pill" style="--pill:#1d6fd8">Em aberto</span>'}</td>
    </tr>`).join('')
    : '<tr><td colspan="5" class="text-center">Nenhuma fatura em aberto.</td></tr>';
}

// Olho dos cards em R$ do início: um clique mostra (ou oculta) todos os valores de uma vez; ao abrir a tela, ficam ocultos
function alternarValores(ev) {
  ev.stopPropagation(); // o card navega ao clicar
  const grade = ev.currentTarget.closest('.stats-grid');
  const ocultar = !grade.classList.contains('valores-ocultos');
  grade.classList.toggle('valores-ocultos', ocultar);
  const texto = ocultar ? 'Mostrar valores' : 'Ocultar valores';
  grade.querySelectorAll('.olho-valor').forEach(b => {
    b.querySelector('use').setAttribute('href', ocultar ? '#i-eye-off' : '#i-eye');
    b.title = texto;
    b.setAttribute('aria-label', texto);
    b.setAttribute('aria-pressed', String(!ocultar));
  });
}

function renderDashboardChamados(chamados) {
  const tbody = document.getElementById('dashboard-chamados-tbody');
  if (!chamados || chamados.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="text-center">Nenhum chamado aberto</td></tr>';
    return;
  }
  tbody.innerHTML = chamados.map(ch => `
    <tr style="cursor:pointer" onclick="abrirDetalheChamado(${ch.id})">
      <td data-label="#">#${ch.id}</td>
      <td data-label="Título">${escapeHtml(ch.titulo)}</td>
      <td data-label="Cliente">${escapeHtml(ch.cliente_nome || '-')}</td>
      <td data-label="Status">${badgeStatus(ch.status)}</td>
      <td data-label="Prioridade">${badgePrioridade(ch.prioridade)}</td>
      <td data-label="Abertura">${formatData(ch.data_criacao)}</td>
    </tr>
  `).join('');
}

// ===== CLIENTES =====
async function loadClientes() {
  const tbody = document.getElementById('clientes-tbody');
  if (tbody && _clientesCache.length === 0) tbody.innerHTML = skeletonRows(7);
  const res = await apiFetch(`${API_URL}/clientes`);
  if (!res) return;
  _clientesCache = await res.json();
  popularSelectsClientes(_clientesCache);
  renderClientes();
}

function popularSelectsClientes(lista) {
  const segmentos = [...new Set(lista.map(c => c.segmento).filter(Boolean))].sort();
  const ufs = [...new Set(lista.map(c => c.uf).filter(Boolean))].sort();
  preencherSelectOptions('filtro-clientes-segmento', segmentos);
  preencherSelectOptions('filtro-clientes-uf', ufs);
}

function renderClientes() {
  const tbody = document.getElementById('clientes-tbody');
  const contador = document.getElementById('filtro-clientes-contador');

  const busca = (document.getElementById('filtro-clientes-busca')?.value || '').trim().toLowerCase();
  const status = document.getElementById('filtro-clientes-status')?.value || '';
  const segmento = document.getElementById('filtro-clientes-segmento')?.value || '';
  const porte = document.getElementById('filtro-clientes-porte')?.value || '';
  const uf = document.getElementById('filtro-clientes-uf')?.value || '';
  const ordem = document.getElementById('filtro-clientes-ordenar')?.value || 'razao_asc';

  let lista = _clientesCache.filter(c => {
    if (status && c.status !== status) return false;
    if (segmento && c.segmento !== segmento) return false;
    if (porte && c.porte !== porte) return false;
    if (uf && c.uf !== uf) return false;
    if (busca) {
      const alvo = [
        c.razao_social, c.nome, c.nome_fantasia, c.cpf_cnpj,
        c.responsavel_nome, c.email, c.telefone, c.celular, c.cidade
      ].filter(Boolean).join(' ').toLowerCase();
      if (!alvo.includes(busca)) return false;
    }
    return true;
  });

  lista = ordenarClientes(lista, ordem);

  if (contador) contador.textContent = `${lista.length} de ${_clientesCache.length}`;

  if (!lista.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center">${_clientesCache.length === 0 ? 'Nenhum cliente cadastrado' : 'Nenhum cliente para os filtros aplicados'}</td></tr>`;
    return;
  }

  tbody.innerHTML = lista.map(c => `
    <tr>
      <td data-label="Razão Social">
        <a href="#" class="link-ficha" onclick="abrirFichaCliente(${c.id}); return false;"><strong>${escapeHtml(c.razao_social || c.nome)}</strong></a>
        ${c.nome_fantasia ? `<br><small style="color:#94a3b8">${escapeHtml(c.nome_fantasia)}</small>` : ''}
        ${auditMeta(c)}
      </td>
      <td data-label="CNPJ/CPF">${escapeHtml(c.cpf_cnpj || '-')}</td>
      <td data-label="Responsável">${escapeHtml(c.responsavel_nome || c.email || '-')}</td>
      <td data-label="Telefone">${escapeHtml(c.telefone || c.celular || '-')}</td>
      <td data-label="Status">${badgeStatusGeral(c.status)}</td>
      <td data-label="Chamados">
        ${parseInt(c.chamados_abertos) > 0
          ? `<span class="badge badge-aberto">${c.chamados_abertos} aberto(s)</span>`
          : '<span style="color:#94a3b8">0</span>'
        }
      </td>
      <td data-label="Ações" class="td-acoes">
        <button class="btn btn-icon" title="Visualizar" aria-label="Visualizar" onclick="abrirFichaCliente(${c.id})">${iconSVG('eye')}</button>
        <button class="btn btn-icon btn-edit" title="Editar" aria-label="Editar" onclick="editarCliente(${c.id})">${iconSVG('edit')}</button>
        <button class="btn btn-icon btn-danger" title="Remover" aria-label="Remover" onclick="deletarCliente(${c.id})">${iconSVG('trash')}</button>
      </td>
    </tr>
  `).join('');
}

function ordenarClientes(lista, ordem) {
  const arr = [...lista];
  switch (ordem) {
    case 'razao_desc':
      return arr.sort((a, b) => (b.razao_social || b.nome || '').localeCompare(a.razao_social || a.nome || '', 'pt-BR'));
    case 'recentes':
      return arr.sort((a, b) => new Date(b.data_criacao || 0) - new Date(a.data_criacao || 0));
    case 'antigos':
      return arr.sort((a, b) => new Date(a.data_criacao || 0) - new Date(b.data_criacao || 0));
    case 'chamados_desc':
      return arr.sort((a, b) => (parseInt(b.chamados_abertos) || 0) - (parseInt(a.chamados_abertos) || 0));
    case 'razao_asc':
    default:
      return arr.sort((a, b) => (a.razao_social || a.nome || '').localeCompare(b.razao_social || b.nome || '', 'pt-BR'));
  }
}

let _filtroClientesTimer = null;
function onFiltroClientesChange(debounce = false) {
  if (debounce) {
    clearTimeout(_filtroClientesTimer);
    _filtroClientesTimer = setTimeout(renderClientes, 250);
  } else {
    renderClientes();
  }
}

async function salvarCliente() {
  const form = document.getElementById('form-cliente');

  // Validação client-side de CPF/CNPJ (não bloqueia se vazio)
  if (form.cpf_cnpj.value && !validarDocumentoFront(form.cpf_cnpj.value)) {
    alert('CPF/CNPJ inválido. Verifique os dígitos.');
    form.cpf_cnpj.focus();
    return;
  }

  const dados = {
    razao_social: form.razao_social.value,
    nome_fantasia: form.nome_fantasia.value,
    cpf_cnpj: form.cpf_cnpj.value,
    status: form.status.value,
    inscricao_estadual: form.inscricao_estadual.value,
    inscricao_municipal: form.inscricao_municipal.value,
    email: form.email.value,
    telefone: form.telefone.value,
    celular: form.celular.value,
    site: form.site.value,
    responsavel_nome: form.responsavel_nome.value,
    responsavel_email: form.responsavel_email.value,
    email_financeiro: form.email_financeiro.value,
    responsavel_telefone: form.responsavel_telefone.value,
    cep: form.cep.value,
    logradouro: form.logradouro.value,
    numero: form.numero.value,
    complemento: form.complemento.value,
    bairro: form.bairro.value,
    cidade: form.cidade.value,
    uf: form.uf.value,
    data_inicio_contrato: form.data_inicio_contrato.value || null,
    data_fim_contrato: form.data_fim_contrato.value || null,
    observacoes: form.observacoes.value,
    segmento: form.segmento ? form.segmento.value : null,
    porte: form.porte ? form.porte.value : null,
    tier_sla: form.tier_sla ? form.tier_sla.value : null
  };

  try {
    const url = clienteEmEdicao ? `${API_URL}/clientes/${clienteEmEdicao}` : `${API_URL}/clientes`;
    const method = clienteEmEdicao ? 'PUT' : 'POST';
    const res = await apiFetch(url, { method, body: JSON.stringify(dados) });
    if (!res) return;

    if (!res.ok) {
      const err = await res.json();
      alert((err.erro || 'Erro ao salvar') + (err.detalhe ? '\n\nDetalhe: ' + err.detalhe : ''));
      return;
    }

    const payload = await res.json();
    const clienteId = clienteEmEdicao || payload?.cliente?.id;

    // Sincroniza tecnologias vinculadas
    if (clienteId) {
      const idsDesejados = _lerTecnologiasSelecionadasForm();
      let idsAtuais = [];
      if (clienteEmEdicao) {
        // Cliente em edição: busca novamente as vinculadas pra fazer o diff
        const rGet = await apiFetch(`${API_URL}/clientes/${clienteId}`);
        if (rGet && rGet.ok) {
          const cAtual = await rGet.json();
          idsAtuais = (cAtual.tecnologias || []).map(t => t.id);
        }
      }
      await _sincronizarTecnologiasDoCliente(clienteId, idsDesejados, idsAtuais);
    }

    alert(clienteEmEdicao ? 'Cliente atualizado!' : 'Cliente criado!');
    closeModal(document.getElementById('modal-cliente'));
    loadClientes();
    loadDashboard();
  } catch (err) {
    alert('Erro ao salvar cliente: ' + err.message);
  }
}

async function editarCliente(id) {
  const res = await apiFetch(`${API_URL}/clientes/${id}`);
  if (!res) return;
  const c = await res.json();

  clienteEmEdicao = id;
  const form = document.getElementById('form-cliente');

  const fields = ['razao_social','nome_fantasia','cpf_cnpj','inscricao_estadual',
    'inscricao_municipal','email','telefone','celular','site','responsavel_nome',
    'responsavel_email','email_financeiro','responsavel_telefone','cep','logradouro','numero',
    'complemento','bairro','cidade','uf','observacoes',
    'segmento','porte','tier_sla'];

  fields.forEach(f => {
    if (form[f]) form[f].value = c[f] || '';
  });

  if (form.status) form.status.value = c.status || 'ativo';
  if (form.uf) form.uf.value = c.uf || '';
  if (form.data_inicio_contrato) form.data_inicio_contrato.value = c.data_inicio_contrato ? c.data_inicio_contrato.split('T')[0] : '';
  if (form.data_fim_contrato) form.data_fim_contrato.value = c.data_fim_contrato ? c.data_fim_contrato.split('T')[0] : '';

  // Popula checkboxes com tecnologias vinculadas (do GET /clientes/:id que já retorna a lista)
  const idsAtuais = (c.tecnologias || []).map(t => t.id);
  await renderTecnologiasClienteCheckboxes(idsAtuais);

  document.getElementById('modal-cliente-titulo').textContent = 'Editar Cliente';
  showModal('#modal-cliente');
}

// Cache da lista de tecnologias da empresa (evita refetch a cada abertura do modal)
let _tecnologiasEmpresaCache = null;
async function _carregarTecnologiasDaEmpresa() {
  if (_tecnologiasEmpresaCache) return _tecnologiasEmpresaCache;
  const res = await apiFetch(`${API_URL}/tecnologias`);
  if (!res) return [];
  _tecnologiasEmpresaCache = await res.json();
  return _tecnologiasEmpresaCache;
}

// Renderiza checkboxes de tecnologias no form-cliente, marcando as do array idsMarcados
async function renderTecnologiasClienteCheckboxes(idsMarcados = []) {
  const grid = document.getElementById('cliente-tecnologias-checkboxes');
  if (!grid) return;
  grid.innerHTML = '<span class="tec-empty-hint">Carregando tecnologias...</span>';

  const tecnologias = await _carregarTecnologiasDaEmpresa();
  if (!tecnologias || tecnologias.length === 0) {
    grid.innerHTML = '<span class="tec-empty-hint">Nenhuma tecnologia cadastrada. Cadastre em <strong>Tecnologias</strong> primeiro.</span>';
    return;
  }

  const marcadas = new Set(idsMarcados);
  grid.innerHTML = tecnologias.map(t => {
    const checked = marcadas.has(t.id) ? 'checked' : '';
    const active  = marcadas.has(t.id) ? 'is-active' : '';
    return `
      <label class="tec-checkbox-item ${active}" data-tec-id="${t.id}">
        <input type="checkbox" value="${t.id}" ${checked}>
        <span class="tec-checkbox-label">
          <strong>${escapeHtml(t.nome)}</strong>
          ${t.categoria ? `<small>${escapeHtml(t.categoria)}</small>` : ''}
        </span>
      </label>
    `;
  }).join('');

  // Toggle visual ao marcar/desmarcar
  grid.querySelectorAll('.tec-checkbox-item input[type="checkbox"]').forEach(cb => {
    cb.addEventListener('change', (e) => {
      e.target.closest('.tec-checkbox-item').classList.toggle('is-active', e.target.checked);
    });
  });
}

// Lê os ids marcados no form-cliente
function _lerTecnologiasSelecionadasForm() {
  return Array.from(document.querySelectorAll('#cliente-tecnologias-checkboxes input[type="checkbox"]:checked'))
    .map(cb => parseInt(cb.value, 10))
    .filter(Number.isFinite);
}

// Sincroniza os vínculos cliente_tecnologias: adiciona o que falta, remove o que sobra.
// Erros individuais não bloqueiam o save geral — só logamos.
async function _sincronizarTecnologiasDoCliente(clienteId, idsDesejados, idsAtuais) {
  const atuais   = new Set(idsAtuais);
  const desejados = new Set(idsDesejados);

  const adicionar = [...desejados].filter(id => !atuais.has(id));
  const remover   = [...atuais].filter(id => !desejados.has(id));

  await Promise.allSettled([
    ...adicionar.map(tec_id =>
      apiFetch(`${API_URL}/clientes/${clienteId}/tecnologias`, {
        method: 'POST',
        body: JSON.stringify({ tecnologia_id: tec_id })
      })
    ),
    ...remover.map(tec_id =>
      apiFetch(`${API_URL}/clientes/${clienteId}/tecnologias/${tec_id}`, { method: 'DELETE' })
    )
  ]);
}

async function deletarCliente(id) {
  if (!confirm('Deseja remover este cliente? Esta ação é reversível pelo administrador.')) return;
  const res = await apiFetch(`${API_URL}/clientes/${id}`, { method: 'DELETE' });
  if (!res) return;
  if (!res.ok) { const e = await res.json(); alert(e.erro); return; }
  alert('Cliente removido!');
  loadClientes();
  loadDashboard();
}

// ===== FORNECEDORES =====
async function loadFornecedores() {
  const tbody = document.getElementById('fornecedores-tbody');
  if (tbody && _fornecedoresCache.length === 0) tbody.innerHTML = skeletonRows(6);
  const res = await apiFetch(`${API_URL}/fornecedores`);
  if (!res) return;
  _fornecedoresCache = await res.json();
  popularSelectsFornecedores(_fornecedoresCache);
  renderFornecedores();
}

function popularSelectsFornecedores(lista) {
  const ufs = [...new Set(lista.map(f => f.uf).filter(Boolean))].sort();
  preencherSelectOptions('filtro-fornecedores-uf', ufs);
}

function renderFornecedores() {
  const tbody = document.getElementById('fornecedores-tbody');
  const contador = document.getElementById('filtro-fornecedores-contador');

  const busca = (document.getElementById('filtro-fornecedores-busca')?.value || '').trim().toLowerCase();
  const tipo = document.getElementById('filtro-fornecedores-tipo')?.value || '';
  const status = document.getElementById('filtro-fornecedores-status')?.value || '';
  const uf = document.getElementById('filtro-fornecedores-uf')?.value || '';
  const ordem = document.getElementById('filtro-fornecedores-ordenar')?.value || 'razao_asc';

  let lista = _fornecedoresCache.filter(f => {
    if (tipo && f.tipo !== tipo) return false;
    if (status && f.status !== status) return false;
    if (uf && f.uf !== uf) return false;
    if (busca) {
      const alvo = [f.razao_social, f.nome, f.nome_fantasia, f.cnpj, f.contato_nome, f.email, f.telefone, f.ramo, f.cidade]
        .filter(Boolean).join(' ').toLowerCase();
      if (!alvo.includes(busca)) return false;
    }
    return true;
  });

  const arr = [...lista];
  switch (ordem) {
    case 'razao_desc': arr.sort((a, b) => (b.razao_social || b.nome || '').localeCompare(a.razao_social || a.nome || '', 'pt-BR')); break;
    case 'recentes': arr.sort((a, b) => new Date(b.data_criacao || 0) - new Date(a.data_criacao || 0)); break;
    case 'antigos': arr.sort((a, b) => new Date(a.data_criacao || 0) - new Date(b.data_criacao || 0)); break;
    default: arr.sort((a, b) => (a.razao_social || a.nome || '').localeCompare(b.razao_social || b.nome || '', 'pt-BR'));
  }

  if (contador) contador.textContent = `${arr.length} de ${_fornecedoresCache.length}`;

  if (!arr.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center">${_fornecedoresCache.length === 0 ? 'Nenhum fornecedor cadastrado' : 'Nenhum fornecedor para os filtros aplicados'}</td></tr>`;
    return;
  }

  tbody.innerHTML = arr.map(f => `
    <tr>
      <td data-label="Razão Social">
        <strong>${escapeHtml(f.razao_social || f.nome)}</strong>
        ${f.nome_fantasia ? `<br><small style="color:#94a3b8">${escapeHtml(f.nome_fantasia)}</small>` : ''}
        ${auditMeta(f)}
      </td>
      <td data-label="CNPJ">${escapeHtml(f.cnpj || '-')}</td>
      <td data-label="Tipo">${f.tipo ? escapeHtml(capitalize(f.tipo)) : escapeHtml(f.ramo || '-')}</td>
      <td data-label="Contato">${escapeHtml(f.contato_nome || f.email || '-')}</td>
      <td data-label="Status">${badgeStatusGeral(f.status)}</td>
      <td data-label="Ações" class="td-acoes">
        <button class="btn btn-icon" title="Visualizar" aria-label="Visualizar" onclick="visualizarRegistro(editarFornecedor, ${f.id}, '#modal-fornecedor')">${iconSVG('eye')}</button>
        <button class="btn btn-icon btn-edit" title="Editar" aria-label="Editar" onclick="editarFornecedor(${f.id})">${iconSVG('edit')}</button>
        <button class="btn btn-icon btn-danger" title="Remover" aria-label="Remover" onclick="deletarFornecedor(${f.id})">${iconSVG('trash')}</button>
      </td>
    </tr>
  `).join('');
}

let _filtroFornecedoresTimer = null;
function onFiltroFornecedoresChange(debounce = false) {
  if (debounce) {
    clearTimeout(_filtroFornecedoresTimer);
    _filtroFornecedoresTimer = setTimeout(renderFornecedores, 250);
  } else {
    renderFornecedores();
  }
}

async function salvarFornecedor() {
  const form = document.getElementById('form-fornecedor');

  // Validação client-side de CNPJ (não bloqueia se vazio)
  if (form.cnpj.value && !validarCNPJFront(form.cnpj.value)) {
    alert('CNPJ inválido. Verifique os dígitos.');
    form.cnpj.focus();
    return;
  }

  const dados = {
    razao_social: form.razao_social.value,
    nome_fantasia: form.nome_fantasia.value,
    cnpj: form.cnpj.value,
    tipo: form.tipo.value,
    ramo: form.ramo.value,
    status: form.status.value,
    email: form.email.value,
    telefone: form.telefone.value,
    celular: form.celular.value,
    site: form.site.value,
    contato_nome: form.contato_nome.value,
    contato_email: form.contato_email.value,
    observacoes: form.observacoes.value,
    cep: form.cep ? form.cep.value : null,
    logradouro: form.logradouro ? form.logradouro.value : null,
    numero: form.numero ? form.numero.value : null,
    complemento: form.complemento ? form.complemento.value : null,
    bairro: form.bairro ? form.bairro.value : null,
    cidade: form.cidade ? form.cidade.value : null,
    uf: form.uf ? form.uf.value : null
  };

  try {
    const url = fornecedorEmEdicao ? `${API_URL}/fornecedores/${fornecedorEmEdicao}` : `${API_URL}/fornecedores`;
    const method = fornecedorEmEdicao ? 'PUT' : 'POST';
    const res = await apiFetch(url, { method, body: JSON.stringify(dados) });
    if (!res) return;

    if (!res.ok) {
      const err = await res.json();
      alert(err.erro || 'Erro ao salvar');
      return;
    }

    alert(fornecedorEmEdicao ? 'Fornecedor atualizado!' : 'Fornecedor criado!');
    closeModal(document.getElementById('modal-fornecedor'));
    loadFornecedores();
    loadDashboard();
  } catch (err) {
    alert('Erro ao salvar fornecedor: ' + err.message);
  }
}

async function editarFornecedor(id) {
  const res = await apiFetch(`${API_URL}/fornecedores/${id}`);
  if (!res) return;
  const f = await res.json();

  fornecedorEmEdicao = id;
  const form = document.getElementById('form-fornecedor');

  const fields = ['razao_social','nome_fantasia','cnpj','ramo','email','telefone',
    'celular','site','contato_nome','contato_email','observacoes',
    'cep','logradouro','numero','complemento','bairro','cidade','uf'];
  fields.forEach(field => {
    if (form[field]) form[field].value = f[field] || '';
  });
  if (form.tipo) form.tipo.value = f.tipo || '';
  if (form.status) form.status.value = f.status || 'ativo';

  document.getElementById('modal-fornecedor-titulo').textContent = 'Editar Fornecedor';
  showModal('#modal-fornecedor');
}

async function deletarFornecedor(id) {
  if (!confirm('Deseja remover este fornecedor?')) return;
  const res = await apiFetch(`${API_URL}/fornecedores/${id}`, { method: 'DELETE' });
  if (!res) return;
  if (!res.ok) { const e = await res.json(); alert(e.erro); return; }
  alert('Fornecedor removido!');
  loadFornecedores();
  loadDashboard();
}

// ===== TECNOLOGIAS =====
async function loadTecnologias() {
  const tbodyPre = document.getElementById('tecnologias-tbody');
  if (tbodyPre && tbodyPre.querySelector('.text-center')) tbodyPre.innerHTML = skeletonRows(7);
  const res = await apiFetch(`${API_URL}/tecnologias`);
  if (!res) return;
  const lista = await res.json();
  const tbody = document.getElementById('tecnologias-tbody');

  if (!lista.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="text-center">Nenhuma tecnologia cadastrada</td></tr>';
    return;
  }

  tbody.innerHTML = lista.map(t => `
    <tr>
      <td data-label="Nome">
        <strong>${escapeHtml(t.nome)}</strong>
        ${auditMeta(t)}
      </td>
      <td data-label="Categoria">${escapeHtml(t.categoria || '-')}</td>
      <td data-label="Fabricante">${escapeHtml(t.fabricante || '-')}</td>
      <td data-label="Versão">${escapeHtml(t.versao || '-')}</td>
      <td data-label="Clientes">${t.total_clientes || 0} cliente(s)</td>
      <td data-label="Status">${badgeStatusTec(t.status)}</td>
      <td data-label="Ações" class="td-acoes">
        <button class="btn btn-icon" title="Visualizar" aria-label="Visualizar" onclick="visualizarRegistro(editarTecnologia, ${t.id}, '#modal-tecnologia')">${iconSVG('eye')}</button>
        <button class="btn btn-icon btn-edit" title="Editar" aria-label="Editar" onclick="editarTecnologia(${t.id})">${iconSVG('edit')}</button>
        <button class="btn btn-icon btn-danger" title="Remover" aria-label="Remover" onclick="deletarTecnologia(${t.id})">${iconSVG('trash')}</button>
      </td>
    </tr>
  `).join('');
}

async function salvarTecnologia() {
  const form = document.getElementById('form-tecnologia');
  const dados = {
    nome: form.nome.value,
    categoria: form.categoria.value,
    descricao: form.descricao.value,
    fabricante: form.fabricante.value,
    versao: form.versao.value,
    status: form.status.value
  };

  try {
    const url = tecnologiaEmEdicao ? `${API_URL}/tecnologias/${tecnologiaEmEdicao}` : `${API_URL}/tecnologias`;
    const method = tecnologiaEmEdicao ? 'PUT' : 'POST';
    const res = await apiFetch(url, { method, body: JSON.stringify(dados) });
    if (!res) return;

    if (!res.ok) { const e = await res.json(); alert(e.erro); return; }

    alert(tecnologiaEmEdicao ? 'Tecnologia atualizada!' : 'Tecnologia criada!');
    closeModal(document.getElementById('modal-tecnologia'));
    _tecnologiasEmpresaCache = null; // invalida cache pro form-cliente reler
    loadTecnologias();
    loadDashboard();
  } catch (err) {
    alert('Erro: ' + err.message);
  }
}

async function editarTecnologia(id) {
  const res = await apiFetch(`${API_URL}/tecnologias/${id}`);
  if (!res) return;
  const t = await res.json();

  tecnologiaEmEdicao = id;
  const form = document.getElementById('form-tecnologia');
  form.nome.value = t.nome || '';
  form.descricao.value = t.descricao || '';
  form.fabricante.value = t.fabricante || '';
  form.versao.value = t.versao || '';
  if (form.categoria) form.categoria.value = t.categoria || '';
  if (form.status) form.status.value = t.status || 'ativa';

  document.getElementById('modal-tecnologia-titulo').textContent = 'Editar Tecnologia';
  showModal('#modal-tecnologia');
}

async function deletarTecnologia(id) {
  if (!confirm('Deseja remover esta tecnologia?')) return;
  const res = await apiFetch(`${API_URL}/tecnologias/${id}`, { method: 'DELETE' });
  if (!res) return;
  if (!res.ok) { const e = await res.json(); alert(e.erro); return; }
  alert('Tecnologia removida!');
  loadTecnologias();
  loadDashboard();
}

// ===== LICENÇAS (conector Claude <-> SAP) =====
let licencaEmEdicao = null;
let _licencasCache = [];

const PLANOS_LICENCA = { leitura: 'Leitura', desenvolvimento: 'Desenvolvimento', empresa: 'Empresa' };
const FERRAMENTAS_CONECTOR = {
  get_source: 'Leitura de fonte', search_object: 'Busca de objetos', where_used: 'Lista de utilização',
  get_table_structure: 'Estrutura de tabela', get_data_element: 'Elemento de dados', get_domain: 'Domínio',
  read_table_data: 'Consulta a dados', run_select: 'Consulta SQL', syntax_check: 'Verificação de sintaxe',
  check_update: 'Prévia de gravação', update_source: 'Gravação com request', activate: 'Ativação',
  connection_info: 'Conexão', abrir_chamado: 'Abertura de chamado', meus_chamados: 'Consulta de chamados',
  anexar_chamado: 'Anexo em chamado'
};

// Datas: DATE do Postgres chega como "AAAA-MM-DD" ou ISO à meia-noite UTC; TIMESTAMP chega como instante (UTC).
// Data pura fica como está; instante vira o dia/hora de Brasília (senão, depois das 21h aparece o dia seguinte).
const FUSO_BR = 'America/Sao_Paulo';
const ehDataPura = s => /^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/.test(s);
const isoLocal = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: FUSO_BR });
const diaIso = v => {
  if (!v) return '';
  const s = v instanceof Date ? v.toISOString() : String(v);
  const d = new Date(s);
  return ehDataPura(s) || isNaN(d) ? s.slice(0, 10) : isoLocal(d);
};
const diaBr = v => { const d = diaIso(v); return d ? d.split('-').reverse().join('/') : '-'; };

function badgeLicenca(l) {
  const hoje = isoLocal();
  const fim = diaIso(l.data_fim);
  const dias = Math.round((Date.parse(fim) - Date.parse(hoje)) / 86400000);
  let txt, cor;
  if (l.status === 'suspensa') { txt = 'Suspensa'; cor = '#f59e0b'; }
  else if (fim < hoje) { txt = 'Vencida'; cor = '#ef4444'; }
  else if (dias <= 30) { txt = `Renova em ${dias} dia(s)`; cor = '#f59e0b'; }
  else { txt = 'Ativa'; cor = '#10b981'; }
  return chipLicenca(txt, cor);
}

const chipLicenca = (txt, cor) =>
  `<span style="background:${cor}20; color:${cor}; padding:2px 8px; border-radius:20px; font-size:0.78rem; font-weight:600">${txt}</span>`;

// ===== Instalador do conector: versão publicada e envio de um zip novo =====
async function loadInstaladorConector() {
  const info = document.getElementById('instalador-conector-info');
  if (!info) return;
  const res = await apiFetch(`${API_URL}/licencas/instaladores`);
  if (!res || !res.ok) { info.textContent = 'Não foi possível consultar o instalador.'; return; }
  const { storage, instaladores } = await res.json();
  const atual = instaladores[0];
  const btn = document.getElementById('btn-publicar-instalador');
  btn.disabled = !storage;
  if (!storage) {
    info.textContent = 'Storage (S3/R2) não configurado no servidor: configure as variáveis S3_* no Render para publicar.';
  } else if (atual) {
    const mb = (Number(atual.tamanho_bytes) / 1048576).toFixed(1);
    const quando = new Date(atual.data_publicacao).toLocaleString('pt-BR', { timeZone: FUSO_BR });
    info.innerHTML = `Versão <strong>${escapeHtml(atual.versao)}</strong> (${mb} MB), publicada em ${escapeHtml(quando)}. ` +
      `É a que o portal entrega aos clientes com licença ativa. SHA-256: <code>${escapeHtml(atual.sha256.slice(0, 16))}…</code>`;
  } else {
    info.textContent = 'Nenhum instalador publicado: o portal mostra "Instalador em preparação".';
  }
}

async function publicarInstaladorConector(arquivo) {
  const info = document.getElementById('instalador-conector-info');
  const btn = document.getElementById('btn-publicar-instalador');
  const form = new FormData();
  form.append('arquivo', arquivo);
  btn.disabled = true;
  info.textContent = `Enviando ${arquivo.name} (${(arquivo.size / 1048576).toFixed(1)} MB)...`;
  try {
    // fetch direto: o apiFetch fixa Content-Type JSON, e o upload precisa do multipart do navegador
    const res = await fetch(`${API_URL}/licencas/instaladores`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    const corpo = await res.json().catch(() => ({}));
    // detalhe = mensagem do storage (ex.: "The specified bucket does not exist"): ajuda a achar a variável errada
    if (!res.ok) { alert((corpo.erro || `Falha ao publicar (HTTP ${res.status}).`) + (corpo.detalhe ? `\n\nMotivo: ${corpo.detalhe}` : '')); }
    else alert(corpo.mensagem);
  } finally {
    btn.disabled = false;
    loadInstaladorConector();
  }
}

document.getElementById('btn-publicar-instalador')?.addEventListener('click', () =>
  document.getElementById('instalador-conector-arquivo').click());
document.getElementById('instalador-conector-arquivo')?.addEventListener('change', ev => {
  const arq = ev.target.files[0];
  ev.target.value = '';
  if (arq) publicarInstaladorConector(arq);
});

// Agente ABAP: chave de serviço (MRSH-AG-...) que o agente agendado usa para ler os chamados do Conector
// e gravar a análise interna. Aparece em texto só na criação; revogar corta o acesso na hora.
async function loadAgenteAbap() {
  const caixa = document.getElementById('agente-abap');
  if (!caixa || !usuarioEhAdmin()) return;
  caixa.hidden = false;
  const info = document.getElementById('agente-abap-info');
  const res = await apiFetch(`${API_URL}/agente/chaves`);
  if (!res || !res.ok) { info.textContent = 'Não foi possível consultar as chaves do agente.'; return; }
  const ativas = (await res.json()).filter(k => !k.revogada);
  info.innerHTML = ativas.length
    ? ativas.map(k => `<strong>${escapeHtml(k.nome)}</strong> (${escapeHtml(k.prefixo)}…) · último uso: ${k.ultimo_uso ? formatDataHora(k.ultimo_uso) : 'nunca'}
        <a href="#" onclick="revogarChaveAgente(${k.id}); return false;">revogar</a>`).join('<br>')
    : 'Nenhuma chave ativa: o agente não consegue ler os chamados. Gere uma e coloque no .env da pasta SAP (MARSH_AGENTE_CHAVE).';
}

async function gerarChaveAgente() {
  const nome = prompt('Nome da chave (ex.: Agente ABAP - notebook Daniel):', 'Agente ABAP');
  if (nome === null) return;
  const res = await apiFetch(`${API_URL}/agente/chaves`, { method: 'POST', body: JSON.stringify({ nome }) });
  if (!res) return;
  const r = await res.json();
  if (!res.ok) { alert(r.erro); return; }
  prompt(`${r.mensagem}\nCole no .env da pasta SAP como MARSH_AGENTE_CHAVE=`, r.chave);
  loadAgenteAbap();
}

async function revogarChaveAgente(id) {
  if (!confirm('Revogar esta chave? O agente para de ler os chamados até receber uma chave nova.')) return;
  const res = await apiFetch(`${API_URL}/agente/chaves/${id}`, { method: 'DELETE' });
  if (!res) return;
  const r = await res.json();
  alert(r.mensagem || r.erro);
  loadAgenteAbap();
}

// Análise interna do agente no detalhe do chamado do Conector
async function carregarAnaliseAgente(ch) {
  const alvo = document.getElementById('detalhe-chamado-analise');
  if (!alvo) return;
  alvo.innerHTML = '';
  if (ch.origem !== 'conector') return;
  const res = await apiFetch(`${API_URL}/agente/chamados/${ch.id}/analise`);
  if (!res || !res.ok) return;
  const a = await res.json();
  const r = (a && a.resumo) || {};
  const chips = [
    r.complexidade && chipLicenca(`Complexidade ${r.complexidade}`, r.complexidade === 'alta' ? '#dc2626' : r.complexidade === 'media' ? '#f59e0b' : '#10b981'),
    r.horas != null && chipLicenca(`${String(r.horas).replace('.', ',')} h estimadas`, '#1d6fd8'),
    r.cerebro && chipLicenca(`Cérebro: ${escapeHtml(r.cerebro)}`, '#7c3aed')
  ].filter(Boolean).join(' ');
  alvo.innerHTML = a ? `
    <div class="cc-bloco">
      <div class="cc-topo"><span class="cc-titulo">Análise da Marsh (agente ABAP)</span>
        <span class="cc-selo" title="Só a equipe Marsh vê">interno</span></div>
      <p class="fin-muted" style="margin:4px 0 8px">${escapeHtml(a.agente || 'Agente')} · ${formatDataHora(a.atualizado_em)} ${chips}</p>
      ${r.risco ? `<p><strong>Risco:</strong> ${escapeHtml(r.risco)}</p>` : ''}
      <div class="cc-md">${ChamadoConector.markdownSeguro(a.analise)}</div>
    </div>
    ${blocoRespostaSolicitante(ch, a)}
    ${a.preparo ? `
    <div class="cc-bloco">
      <div class="cc-topo"><span class="cc-titulo">Desenvolvimento preparado pelo agente</span>
        <span class="cc-selo" title="Só a equipe Marsh vê">interno</span></div>
      <p class="fin-muted" style="margin:4px 0 8px">Request <code>${escapeHtml(a.preparo_request || '-')}</code> · ${formatDataHora(a.preparo_em)}
        ${a.preparo_request && ch.request_sap && a.preparo_request !== ch.request_sap ? ' · <strong>request trocada: novo preparo na próxima rodada</strong>' : ''}</p>
      <div class="cc-md">${ChamadoConector.markdownSeguro(a.preparo)}</div>
    </div>` : ''}`
    : `<p class="fin-muted" style="margin:8px 0">Análise do agente ABAP: ainda não feita (ele confere os chamados novos a cada 2 horas).</p>`;
}

// Resposta ao solicitante: rascunho do agente, editável; só sai quando a equipe clica em Enviar
function blocoRespostaSolicitante(ch, a) {
  if (a.resposta_enviada) {
    return `
    <div class="cc-bloco">
      <div class="cc-topo"><span class="cc-titulo">Resposta enviada ao solicitante</span></div>
      <p class="fin-muted" style="margin:4px 0 8px">${escapeHtml(a.resposta_enviada_por_nome || '-')} · ${formatDataHora(a.resposta_enviada_em)}</p>
      <div class="cc-pedido">${escapeHtml(a.resposta_enviada)}</div>
    </div>`;
  }
  if (!a.resposta_rascunho) return '';
  // Só quem abriu o chamado (e-mail do solicitante ou do dono da licença do Conector); sem ele, não envia
  const para = a.destino_email;
  return `
    <div class="cc-bloco">
      <div class="cc-topo"><span class="cc-titulo">Resposta ao solicitante (rascunho do agente)</span>
        <span class="cc-selo" title="Só sai quando você enviar">não enviada</span></div>
      <p class="fin-muted" style="margin:4px 0 8px">${para
        ? `Para: <strong>${escapeHtml(para)}</strong> (só quem abriu o chamado). Revise o texto: ele vira comentário no chamado e e-mail assinado com o seu nome.`
        : '<strong>Sem e-mail de quem abriu o chamado</strong> (nem no chamado, nem na licença do Conector): o envio fica bloqueado.'}</p>
      <textarea id="resposta-solicitante-texto" rows="12" style="width:100%;font:inherit;padding:8px;box-sizing:border-box">${escapeHtml(a.resposta_rascunho)}</textarea>
      <label style="display:block;margin:8px 0 4px;font-size:13px">Responder para (o solicitante responde a este e-mail)</label>
      <input id="resposta-solicitante-replyto" type="email" style="width:100%;padding:6px;box-sizing:border-box"
        value="${escapeHtml(a.email_resposta_marsh || '')}" placeholder="seu e-mail no cliente, ex.: nome@cliente.com.br">
      <div class="cc-acoes" style="margin-top:8px">
        <button type="button" class="cc-btn cc-btn-primario" onclick="enviarRespostaSolicitante(${ch.id})"${para ? '' : ' disabled'}>Enviar ao solicitante</button>
      </div>
    </div>`;
}

async function enviarRespostaSolicitante(id) {
  const texto = document.getElementById('resposta-solicitante-texto').value.trim();
  const reply_to = document.getElementById('resposta-solicitante-replyto').value.trim();
  if (texto.length < 20) { alert('Escreva a resposta (mínimo 20 caracteres).'); return; }
  if (!confirm('Enviar esta resposta ao solicitante? Ela vira comentário no chamado e sai por e-mail.')) return;
  const res = await apiFetch(`${API_URL}/agente/chamados/${id}/resposta`, { method: 'POST', body: JSON.stringify({ texto, reply_to }) });
  if (!res) return;
  const r = await res.json().catch(() => ({}));
  if (!res.ok) { alert(r.erro || 'Erro ao enviar a resposta.'); return; }
  alert(r.mensagem);
  await abrirDetalheChamado(id);
  loadChamados();
}

async function loadLicencas() {
  loadInstaladorConector();
  loadAgenteAbap();
  const tbody = document.getElementById('licencas-tbody');
  if (tbody && tbody.querySelector('.text-center')) tbody.innerHTML = skeletonRows(10);
  const res = await apiFetch(`${API_URL}/licencas`);
  if (!res) return;
  if (!res.ok) { const e = await res.json(); tbody.innerHTML = `<tr><td colspan="10" class="text-center">${escapeHtml(e.erro)}</td></tr>`; return; }
  _licencasCache = await res.json();

  if (!_licencasCache.length) {
    tbody.innerHTML = '<tr><td colspan="10" class="text-center">Nenhuma licença cadastrada. Use "+ Nova licença".</td></tr>';
    return;
  }
  tbody.innerHTML = _licencasCache.map(l => `
    <tr>
      <td data-label="Cliente">
        <strong>${escapeHtml(l.cliente_nome)}</strong>
        <span class="licenca-prefixo">${escapeHtml(l.chave_prefixo)}-••••-••••</span>
      </td>
      <td data-label="Titular">
        ${l.titular_nome ? escapeHtml(l.titular_nome) : '-'}
        ${l.titular_email ? `<span class="licenca-prefixo">${escapeHtml(l.titular_email)}</span>` : ''}
      </td>
      <td data-label="Plano">${escapeHtml(PLANOS_LICENCA[l.plano] || l.plano)}</td>
      <td data-label="Usuários (30 dias)">${l.usuarios_ativos} / ${l.max_usuarios ? l.max_usuarios : '∞'}</td>
      <td data-label="Máquinas" data-sort="${l.maquinas_ativas}" title="${l.maquinas_online_24h} online nas últimas 24h">
        <span class="licenca-online${l.maquinas_online_24h ? ' on' : ''}"></span>${l.maquinas_ativas} / ${l.max_maquinas ? l.max_maquinas : '∞'}
        <span class="licenca-prefixo">${l.maquinas_online_24h} online 24h</span>
      </td>
      <td data-label="Sistemas">${escapeHtml(l.sids.replace(/,/g, ', '))}</td>
      <td data-label="Validade">${diaBr(l.data_fim)}</td>
      <td data-label="Status">${badgeLicenca(l)}</td>
      <td data-label="Último contato">${l.ultima_validacao ? new Date(l.ultima_validacao).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: FUSO_BR }) : 'nunca'}</td>
      <td data-label="Ações" class="td-acoes">
        <button class="btn btn-icon" title="Ver licença (dados, servidores e uso)" aria-label="Ver licença" onclick="verUsoLicenca(${l.id})">${iconSVG('eye')}</button>
        <button class="btn btn-icon" title="Máquinas" aria-label="Máquinas" onclick="verMaquinasLicenca(${l.id})">${iconSVG('monitor')}</button>
        <button class="btn btn-icon btn-edit" title="Editar" aria-label="Editar" onclick="editarLicenca(${l.id})">${iconSVG('edit')}</button>
        <button class="btn btn-icon" title="Gerar nova chave" aria-label="Gerar nova chave" onclick="novaChaveLicenca(${l.id})">${iconSVG('key')}</button>
        <button class="btn btn-icon btn-danger" title="Cancelar licença" aria-label="Cancelar licença" onclick="cancelarLicenca(${l.id})">${iconSVG('ban')}</button>
      </td>
    </tr>
  `).join('');
}

async function preencherClientesLicenca(selecionado) {
  const sel = document.querySelector('#form-licenca select[name="cliente_id"]');
  const res = await apiFetch(`${API_URL}/clientes`);
  if (!res) return;
  const clientes = await res.json();
  sel.innerHTML = '<option value="">Selecione...</option>' + clientes.map(c =>
    `<option value="${c.id}">${escapeHtml(c.nome_fantasia || c.razao_social || c.nome)}</option>`).join('');
  if (selecionado) sel.value = selecionado;
}

// Licença nova: os sistemas SAP vêm do contrato do Conector vigente do cliente (se a grade ainda estiver vazia)
async function sistemasDoContratoNaLicenca() {
  const form = document.getElementById('form-licenca');
  if (licencaEmEdicao || !form.cliente_id.value || lerConexoesLicenca().length) return;
  const res = await apiFetch(`${API_URL}/contratos-conector`);
  if (!res || !res.ok) return;
  const k = (await res.json()).find(c => String(c.cliente_id) === form.cliente_id.value && c.vigente && (c.conexoes || []).length);
  if (!k || licencaEmEdicao || lerConexoesLicenca().length) return;
  renderConexoesLicenca(k.conexoes);
  form.sids.value = k.conexoes.map(c => c.sid).join(', ');
}

async function abrirNovaLicenca() {
  licencaEmEdicao = null;
  resetForm('#form-licenca');
  const form = document.getElementById('form-licenca');
  form.sids.value = 'DEV';
  form.data_inicio.value = isoLocal();
  const fim = new Date(); fim.setFullYear(fim.getFullYear() + 1);
  form.data_fim.value = isoLocal(fim);
  form.cliente_id.disabled = false;
  form.chamados_exigem_aprovacao.checked = true;
  ['dados_rh', 'debug', 'cpi', 'cerebro'].forEach(m => { form['modulo_' + m].checked = false; });
  renderConexoesLicenca([]);
  document.getElementById('licenca-status-row').style.display = 'none';
  document.getElementById('modal-licenca-titulo').textContent = 'Nova licença';
  await preencherClientesLicenca();
  showModal('#modal-licenca');
}

async function editarLicenca(id) {
  const l = _licencasCache.find(x => x.id === id);
  if (!l) return;
  licencaEmEdicao = id;
  await preencherClientesLicenca(l.cliente_id);
  const form = document.getElementById('form-licenca');
  form.cliente_id.disabled = true; // licença não troca de cliente: cancele e crie outra
  form.plano.value = l.plano;
  form.sids.value = l.sids.replace(/,/g, ', ');
  form.max_usuarios.value = l.max_usuarios || '';
  form.data_inicio.value = diaIso(l.data_inicio);
  form.data_fim.value = diaIso(l.data_fim);
  form.status.value = l.status === 'suspensa' ? 'suspensa' : 'ativa';
  form.observacoes.value = l.observacoes || '';
  form.titular_nome.value = l.titular_nome || '';
  form.titular_email.value = l.titular_email || '';
  form.max_maquinas.value = l.max_maquinas || '';
  form.chamados_exigem_aprovacao.checked = l.chamados_exigem_aprovacao !== false;
  const mods = String(l.modulos || '').split(',');
  ['dados_rh', 'debug', 'cpi', 'cerebro'].forEach(m => { form['modulo_' + m].checked = mods.includes(m); });
  renderConexoesLicenca(l.conexoes || []);
  document.getElementById('licenca-status-row').style.display = '';
  document.getElementById('modal-licenca-titulo').textContent = `Editar licença — ${l.cliente_nome}`;
  showModal('#modal-licenca');
}

async function salvarLicenca() {
  const form = document.getElementById('form-licenca');
  const dados = {
    plano: form.plano.value,
    sids: form.sids.value,
    max_usuarios: form.max_usuarios.value,
    data_inicio: form.data_inicio.value,
    data_fim: form.data_fim.value,
    observacoes: form.observacoes.value,
    titular_nome: form.titular_nome.value,
    titular_email: form.titular_email.value,
    max_maquinas: form.max_maquinas.value,
    chamados_exigem_aprovacao: form.chamados_exigem_aprovacao.checked,
    modulos: ['dados_rh', 'debug', 'cpi', 'cerebro'].filter(m => form['modulo_' + m].checked),
    conexoes: lerConexoesLicenca()
  };
  if (licencaEmEdicao) dados.status = form.status.value;
  else dados.cliente_id = form.cliente_id.value;

  try {
    const url = licencaEmEdicao ? `${API_URL}/licencas/${licencaEmEdicao}` : `${API_URL}/licencas`;
    const res = await apiFetch(url, { method: licencaEmEdicao ? 'PUT' : 'POST', body: JSON.stringify(dados) });
    if (!res) return;
    const r = await res.json();
    if (!res.ok) { alert(r.erro); return; }
    closeModal(document.getElementById('modal-licenca'));
    if (r.chave) mostrarChaveLicenca(r.chave); else alert('Licença atualizada!');
    loadLicencas();
  } catch (err) {
    alert('Erro: ' + err.message);
  }
}

// Grade de conexões SAP (SID, descrição, URL, mandante, idioma — sem usuário/senha). A mesma grade serve
// à licença e ao contrato do Conector: tbodyId escolhe qual (padrão: a da licença).
const MAX_CONEXOES_LICENCA = 10;
const TBODY_CONEXOES_LICENCA = 'licenca-conexoes-tbody';

// URL gravada com a porta (https://host:porta) -> { base, porta } para a tela; porta padrão do protocolo = vazia
function separarPortaUrl(url) {
  try {
    const u = new URL(url);
    const porta = u.port;
    u.port = '';
    return { base: u.origin + (u.pathname === '/' ? '' : u.pathname), porta };
  } catch (e) { return { base: url || '', porta: '' }; }
}

function linhaConexaoLicenca(c = {}) {
  const { base, porta } = separarPortaUrl(c.url);
  return `
    <tr>
      <td><input class="cx-sid" maxlength="3" placeholder="DEV" value="${escapeHtml(c.sid || '')}" aria-label="SID"></td>
      <td><input class="cx-descricao" maxlength="100" placeholder="Desenvolvimento" value="${escapeHtml(c.descricao || '')}" aria-label="Descrição"></td>
      <td><input class="cx-url" placeholder="https://servidor" value="${escapeHtml(base)}" aria-label="URL"></td>
      <td><input class="cx-porta" maxlength="5" inputmode="numeric" placeholder="44300" value="${escapeHtml(porta)}" aria-label="Porta"></td>
      <td><input class="cx-mandante" maxlength="3" inputmode="numeric" placeholder="100" value="${escapeHtml(c.mandante || '')}" aria-label="Mandante"></td>
      <td><input class="cx-idioma" maxlength="2" placeholder="PT" value="${escapeHtml(c.idioma || 'PT')}" aria-label="Idioma"></td>
      <td class="cx-producao-cel"><input type="checkbox" class="cx-producao" ${c.producao ? 'checked' : ''}
            title="Produção: o Conector só lê e registra cada consulta no log da Marsh" aria-label="Produção"></td>
      <td><button type="button" class="btn btn-icon btn-danger" title="Remover conexão" aria-label="Remover conexão"
            onclick="removerConexaoLicenca(this)">${iconSVG('x')}</button></td>
    </tr>`;
}

function renderConexoesLicenca(lista, tbodyId = TBODY_CONEXOES_LICENCA) {
  const tbody = document.getElementById(tbodyId);
  tbody.innerHTML = lista.length
    ? lista.map(linhaConexaoLicenca).join('')
    : '<tr class="cx-vazio-linha"><td colspan="8" class="cx-vazio">Nenhuma conexão. Use "+ Conexão".</td></tr>';
}

function adicionarConexaoLicenca(tbodyId = TBODY_CONEXOES_LICENCA) {
  const tbody = document.getElementById(tbodyId);
  if (tbody.querySelectorAll('tr:not(.cx-vazio-linha)').length >= MAX_CONEXOES_LICENCA) {
    alert(`No máximo ${MAX_CONEXOES_LICENCA} sistemas SAP.`);
    return;
  }
  const vazio = tbody.querySelector('.cx-vazio-linha');
  if (vazio) vazio.remove();
  tbody.insertAdjacentHTML('beforeend', linhaConexaoLicenca());
  tbody.lastElementChild.querySelector('.cx-sid').focus();
}

function removerConexaoLicenca(btn) {
  const tbody = btn.closest('tbody');
  btn.closest('tr').remove();
  if (!tbody.querySelector('tr')) renderConexoesLicenca([], tbody.id);
}

// Linhas totalmente vazias são ignoradas; o resto o servidor valida
function lerConexoesLicenca(tbodyId = TBODY_CONEXOES_LICENCA) {
  return [...document.querySelectorAll(`#${tbodyId} tr:not(.cx-vazio-linha)`)].map(tr => ({
    sid: tr.querySelector('.cx-sid').value.trim().toUpperCase(),
    descricao: tr.querySelector('.cx-descricao').value.trim(),
    url: tr.querySelector('.cx-url').value.trim(),
    porta: tr.querySelector('.cx-porta').value.trim(),
    mandante: tr.querySelector('.cx-mandante').value.trim(),
    idioma: tr.querySelector('.cx-idioma').value.trim().toUpperCase(),
    producao: tr.querySelector('.cx-producao').checked
  })).filter(c => c.sid || c.descricao || c.url || c.porta || c.mandante);
}

function mostrarChaveLicenca(chave) {
  document.getElementById('licenca-chave-texto').textContent = chave;
  showModal('#modal-licenca-chave');
}

async function copiarChaveLicenca() {
  const chave = document.getElementById('licenca-chave-texto').textContent;
  try { await navigator.clipboard.writeText(chave); alert('Chave copiada!'); }
  catch (e) { prompt('Copie a chave:', chave); }
}

async function novaChaveLicenca(id) {
  if (!confirm('Gerar uma nova chave? A chave atual deixa de funcionar imediatamente e o cliente precisará atualizar o conector.')) return;
  const res = await apiFetch(`${API_URL}/licencas/${id}/nova-chave`, { method: 'POST' });
  if (!res) return;
  const r = await res.json();
  if (!res.ok) { alert(r.erro); return; }
  mostrarChaveLicenca(r.chave);
}

async function cancelarLicenca(id) {
  const l = _licencasCache.find(x => x.id === id);
  if (!confirm(`Cancelar a licença de ${l ? l.cliente_nome : 'este cliente'}? O conector deixa de funcionar quando a licença em cache expirar (até 7 dias). O histórico de uso é mantido.`)) return;
  const res = await apiFetch(`${API_URL}/licencas/${id}`, { method: 'DELETE' });
  if (!res) return;
  if (!res.ok) { const e = await res.json(); alert(e.erro); return; }
  loadLicencas();
}

// Ficha da licença (olho): dados, servidores SAP (os mesmos que aparecem ao abrir chamado), uso dos últimos 30 dias
// e máquinas. Os dados vêm da listagem; o uso, de /licencas/:id/uso.
async function verUsoLicenca(id) {
  const l = _licencasCache.find(x => x.id === id);
  if (!l) return;
  const modal = document.getElementById('modal-licenca-uso');
  const corpo = document.getElementById('licenca-uso-corpo');
  document.getElementById('modal-licenca-uso-titulo').textContent = l.cliente_nome;
  document.getElementById('licenca-ficha-sub').textContent =
    [`Licença ${PLANOS_LICENCA[l.plano] || l.plano}`, `${l.chave_prefixo}-••••-••••`, `válida até ${diaBr(l.data_fim)}`].join(' · ');
  document.getElementById('licenca-ficha-editar').onclick = () => { closeModal(modal); editarLicenca(id); };

  // Servidores SAP: as conexões cadastradas + SIDs da licença ainda sem dados de conexão
  const conexoes = Array.isArray(l.conexoes) ? l.conexoes : [];
  const semConexao = String(l.sids || '').split(',').map(s => s.trim().toUpperCase())
    .filter(s => s && !conexoes.some(c => String(c.sid).toUpperCase() === s));
  const linhasSap = [...conexoes.map(c => {
    const { base, porta } = separarPortaUrl(c.url);
    return `
      <tr>
        <td data-label="SID"><strong>${escapeHtml(c.sid)}</strong></td>
        <td data-label="Descrição">${escapeHtml(c.descricao || '—')}</td>
        <td data-label="Mandante">${escapeHtml(c.mandante || '—')}</td>
        <td data-label="Idioma">${escapeHtml(c.idioma || '—')}</td>
        <td data-label="URL" class="licenca-url">${base ? escapeHtml(base) : '—'}</td>
        <td data-label="Porta">${porta ? escapeHtml(porta) : '<span class="fin-muted">padrão</span>'}</td>
        <td data-label="Produção">${c.producao ? chipLicenca('Produção · só leitura', '#dc2626') : '—'}</td>
      </tr>`;
  }), ...semConexao.map(sid => `
      <tr>
        <td data-label="SID"><strong>${escapeHtml(sid)}</strong></td>
        <td data-label="Descrição" colspan="6"><span class="fin-muted">sem dados de conexão (descrição, mandante, URL): complete em Editar licença</span></td>
      </tr>`)];
  const temProducao = conexoes.some(c => c.producao);
  const servidores = linhasSap.length ? `
    <div class="table-container"><table>
      <thead><tr><th>SID</th><th>Descrição</th><th>Mandante</th><th>Idioma</th><th>URL</th><th>Porta</th><th>Produção</th></tr></thead>
      <tbody>${linhasSap.join('')}</tbody></table></div>
    <p class="ficha-resumo">${linhasSap.length} servidor(es). Enquanto a licença estiver ativa, eles aparecem para o cliente ao abrir chamado.</p>`
    : fichaVazio('Nenhum servidor cadastrado. Use Editar licença para incluir.');

  corpo.innerHTML = [
    fichaCaixa('Dados da licença', `
      <div class="ficha-campos">
        ${fichaLinha('Cliente', escapeHtml(l.cliente_nome))}
        ${fichaLinha('Titular', escapeHtml([l.titular_nome, l.titular_email].filter(Boolean).join(' · ')) || '—')}
        ${fichaLinha('Plano', escapeHtml(PLANOS_LICENCA[l.plano] || l.plano))}
        ${fichaLinha('Status', badgeLicenca(l))}
        ${fichaLinha('Vigência', `${diaBr(l.data_inicio)} a ${diaBr(l.data_fim)}`)}
        ${fichaLinha('Chave', `${escapeHtml(l.chave_prefixo)}-••••-••••`)}
        ${fichaLinha('Usuários (30 dias)', `${l.usuarios_ativos} de ${l.max_usuarios || 'ilimitados'}`)}
        ${fichaLinha('Máquinas', `${l.maquinas_ativas} de ${l.max_maquinas || 'ilimitadas'} · ${l.maquinas_online_24h} online nas últimas 24h`)}
        ${fichaLinha('Adendos', escapeHtml(String(l.modulos || '').split(',').filter(Boolean).map(m => ({ dados_rh: 'Dados de RH', debug: 'Execução e debug', cpi: 'CPI / BTP', cerebro: 'Cérebro compartilhado' })[m] || m).join(' · ')) || '—')}
        ${fichaLinha('Chamados do Conector', l.licenca_de_vaga ? 'já entram aprovados pelo próprio usuário da vaga'
          : l.chamados_exigem_aprovacao !== false ? 'precisam da aprovação do cliente' : 'entram sem aprovação')}
        ${fichaLinha('Último contato', l.ultima_validacao ? formatDataHora(l.ultima_validacao) + (l.versao_conector ? ` · versão ${escapeHtml(l.versao_conector)}` : '') : 'nunca')}
        ${fichaLinha('Observações', escapeHtml(l.observacoes || ''))}
      </div>`, null, 'ficha-caixa-larga'),
    fichaCaixa('Servidores SAP', servidores, null, 'ficha-caixa-larga'),
    temProducao ? fichaCaixa('Consultas à produção', '<div id="licenca-ficha-producao"><p class="fin-muted">Carregando...</p></div>',
      { texto: 'Exportar log do cliente (CSV)', acao: `exportarLogProducao(${l.cliente_id})` }, 'ficha-caixa-larga') : '',
    fichaCaixa('Uso nos últimos 30 dias', '<div id="licenca-ficha-uso"><p class="fin-muted">Carregando...</p></div>',
      { texto: 'Máquinas', acao: `closeModal(document.getElementById('modal-licenca-uso')); verMaquinasLicenca(${id})` }, 'ficha-caixa-larga')
  ].join('');
  showModal('#modal-licenca-uso');
  if (temProducao) carregarLogProducaoLicenca(id);

  const alvo = document.getElementById('licenca-ficha-uso');
  const res = await apiFetch(`${API_URL}/licencas/${id}/uso`);
  if (!res) return;
  const u = await res.json();
  if (!res.ok) { alvo.innerHTML = `<p class="fin-muted">${escapeHtml(u.erro)}</p>`; return; }

  const total = u.por_ferramenta.reduce((s, f) => s + f.chamadas, 0);
  const recusas = u.por_ferramenta.reduce((s, f) => s + f.recusas, 0);
  alvo.innerHTML = `
    <div class="licenca-uso-resumo">
      <div><span>Chamadas</span><strong>${total.toLocaleString('pt-BR')}</strong></div>
      <div><span>Usuários ativos</span><strong>${u.usuarios_ativos}${l.max_usuarios ? ' / ' + l.max_usuarios : ''}</strong></div>
      <div><span>Recusadas pelas travas</span><strong>${recusas.toLocaleString('pt-BR')}</strong></div>
      <div><span>Sistemas usados</span><strong>${u.por_sid.map(s => escapeHtml(s.sid)).join(', ') || '-'}</strong></div>
    </div>
    <p class="ficha-resumo">Somente contadores enviados pelo conector — nenhum código-fonte ou dado do SAP do cliente.</p>
    ${u.por_ferramenta.length ? `
    <div class="table-container"><table>
      <thead><tr><th>Operação</th><th>Chamadas</th><th>Recusadas</th></tr></thead>
      <tbody>${u.por_ferramenta.map(f => `
        <tr>
          <td data-label="Operação"><strong>${escapeHtml(FERRAMENTAS_CONECTOR[f.ferramenta] || f.ferramenta)}</strong></td>
          <td data-label="Chamadas">${f.chamadas.toLocaleString('pt-BR')}</td>
          <td data-label="Recusadas">${f.recusas.toLocaleString('pt-BR')}</td>
        </tr>`).join('')}
      </tbody></table></div>` : fichaVazio('Nenhum uso registrado ainda.')}`;
}

// Consultas aos sistemas de produção (conexão marcada "Produção"): o que foi consultado, por quem e onde.
// Nunca os dados retornados — esses não saem da máquina do consultor.
async function carregarLogProducaoLicenca(id) {
  const alvo = document.getElementById('licenca-ficha-producao');
  const res = await apiFetch(`${API_URL}/licencas/log-producao?licenca_id=${id}`);
  if (!res || !alvo) return;
  const lista = await res.json();
  if (!res.ok) { alvo.innerHTML = `<p class="fin-muted">${escapeHtml(lista.erro)}</p>`; return; }
  const consulta = p => Object.entries(p || {}).filter(([, v]) => v !== '' && v != null)
    .map(([k, v]) => `${k}=${v}`).join(' · ');
  alvo.innerHTML = lista.length ? `
    <div class="table-container"><table>
      <thead><tr><th>Quando</th><th>SID</th><th>Usuário SAP</th><th>Operação</th><th>Consulta</th><th>Linhas</th></tr></thead>
      <tbody>${lista.slice(0, 50).map(g => `
        <tr>
          <td data-label="Quando">${formatDataHora(g.ts)}</td>
          <td data-label="SID"><strong>${escapeHtml(g.sid)}</strong></td>
          <td data-label="Usuário SAP">${escapeHtml(g.usuario_sap || '—')}<small class="fin-muted" style="display:block">${escapeHtml(g.nome_maquina || '')}</small></td>
          <td data-label="Operação">${escapeHtml(FERRAMENTAS_CONECTOR[g.ferramenta] || g.ferramenta)}${g.status === 'erro' ? ' ' + chipLicenca('erro', '#dc2626') : ''}</td>
          <td data-label="Consulta" class="licenca-url">${escapeHtml(consulta(g.parametros)) || '—'}</td>
          <td data-label="Linhas">${g.linhas ?? '—'}</td>
        </tr>`).join('')}
      </tbody></table></div>
    <p class="ficha-resumo">${lista.length >= 300 ? 'As 300 consultas mais recentes' : `${lista.length} consulta(s)`} desta licença
      (as 50 últimas acima). O que foi consultado, nunca os dados retornados. O CSV traz o log completo do cliente.</p>`
    : fichaVazio('Nenhuma consulta à produção registrada ainda.');
}

async function exportarLogProducao(clienteId) {
  const res = await apiFetch(`${API_URL}/licencas/log-producao?cliente_id=${clienteId}&formato=csv`);
  if (!res) return;
  if (!res.ok) { const e = await res.json().catch(() => ({})); alert(e.erro || 'Não foi possível exportar o log.'); return; }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `log-producao-cliente-${clienteId}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// Máquinas ativadas pelo instalador: revogar libera a vaga; reativar respeita o limite
let licencaMaquinasAtual = null;
const dataHoraBr = v => (v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: FUSO_BR }) : 'nunca');

async function verMaquinasLicenca(id) {
  licencaMaquinasAtual = id;
  const l = _licencasCache.find(x => x.id === id);
  const corpo = document.getElementById('licenca-maquinas-corpo');
  document.getElementById('modal-licenca-maquinas-titulo').textContent = `Máquinas ativadas — ${l ? l.cliente_nome : ''}`;
  corpo.textContent = 'Carregando...';
  showModal('#modal-licenca-maquinas');

  const res = await apiFetch(`${API_URL}/licencas/${id}/maquinas`);
  if (!res) return;
  const lista = await res.json();
  if (!res.ok) { corpo.textContent = lista.erro; return; }

  const ativas = lista.filter(m => !m.revogada).length;
  const online = lista.filter(m => !m.revogada && m.ultima_validacao &&
    Date.now() - new Date(m.ultima_validacao).getTime() < 86400000).length;
  corpo.innerHTML = `
    <div class="licenca-uso-resumo">
      <div><span>Ativas</span><strong>${ativas}${l && l.max_maquinas ? ' / ' + l.max_maquinas : ''}</strong></div>
      <div><span>Online (24h)</span><strong>${online}</strong></div>
      <div><span>Revogadas</span><strong>${lista.length - ativas}</strong></div>
      <div><span>Limite</span><strong>${l && l.max_maquinas ? l.max_maquinas : '∞'}</strong></div>
    </div>
    <p class="pagina-descricao">A máquina revogada deixa de ativar e validar; o conector dela para em até 7 dias.</p>
    ${lista.length ? `
    <div class="table-container"><table>
      <thead><tr><th>Máquina</th><th>Usuário Windows</th><th>Versão</th><th>Primeira ativação</th><th>Última validação</th><th>Status</th><th>Ações</th></tr></thead>
      <tbody>${lista.map(m => `
        <tr>
          <td data-label="Máquina"><strong>${escapeHtml(m.nome_maquina || '-')}</strong></td>
          <td data-label="Usuário Windows">${escapeHtml(m.usuario_windows || '-')}</td>
          <td data-label="Versão">${escapeHtml(m.versao_conector || '-')}</td>
          <td data-label="Primeira ativação">${dataHoraBr(m.primeira_ativacao)}</td>
          <td data-label="Última validação">${dataHoraBr(m.ultima_validacao)}</td>
          <td data-label="Status">${m.revogada
            ? `<span style="background:#ef444420; color:#ef4444; padding:2px 8px; border-radius:20px; font-size:0.78rem; font-weight:600">Revogada</span>`
            : `<span style="background:#10b98120; color:#10b981; padding:2px 8px; border-radius:20px; font-size:0.78rem; font-weight:600">Ativa</span>`}</td>
          <td data-label="Ações" class="td-acoes">${m.revogada
            ? `<button class="btn btn-secondary btn-sm" onclick="alterarMaquinaLicenca(${m.id}, 'reativar')">Reativar</button>`
            : `<button class="btn btn-secondary btn-sm" onclick="alterarMaquinaLicenca(${m.id}, 'revogar')">Revogar</button>`}</td>
        </tr>`).join('')}
      </tbody></table></div>` : '<p class="text-center">Nenhuma máquina ativada ainda. O cliente ativa ao rodar o instalador com a chave.</p>'}
  `;
}

async function alterarMaquinaLicenca(mid, acao) {
  if (acao === 'revogar' && !confirm('Revogar esta máquina? O conector dela deixa de funcionar em até 7 dias e a vaga é liberada.')) return;
  const res = await apiFetch(`${API_URL}/licencas/${licencaMaquinasAtual}/maquinas/${mid}/${acao}`, { method: 'POST' });
  if (!res) return;
  const r = await res.json();
  if (!res.ok) { alert(r.erro); return; }
  await loadLicencas();
  verMaquinasLicenca(licencaMaquinasAtual);
}

// ===== TREINAMENTOS (cursos em vídeo do portal) =====
let cursoEmEdicao = null;
let cursoAulasAtual = null;   // curso aberto no modal de aulas (com a lista de aulas)
let aulaEmEdicao = null;
let cursoLiberarAtual = null;
let _cursosCache = [];

function badgeCurso(status) {
  const pub = status === 'publicado';
  const cor = pub ? '#10b981' : '#64748b';
  return `<span style="background:${cor}20; color:${cor}; padding:2px 8px; border-radius:20px; font-size:0.78rem; font-weight:600">${pub ? 'Publicado' : 'Rascunho'}</span>`;
}

const TRILHAS_CURSO = { abap: 'IA no ABAP', funcional: 'IA para Funcionais', portal: 'Portal Marsh', conector: 'Conector SAP' };

async function loadCursos() {
  const tbody = document.getElementById('cursos-tbody');
  if (tbody && tbody.querySelector('.text-center')) tbody.innerHTML = skeletonRows(6);
  const res = await apiFetch(`${API_URL}/treinamentos/cursos`);
  if (!res) return;
  if (!res.ok) { const e = await res.json(); tbody.innerHTML = `<tr><td colspan="6" class="text-center">${escapeHtml(e.erro)}</td></tr>`; return; }
  _cursosCache = await res.json();
  if (!_cursosCache.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="text-center">Nenhum curso. Use "+ Novo curso".</td></tr>';
    return;
  }
  tbody.innerHTML = _cursosCache.map(c => `
    <tr>
      <td data-label="Curso">
        <strong>${escapeHtml(c.titulo)}</strong>
        <span class="licenca-prefixo">${escapeHtml([c.carga_horaria, TRILHAS_CURSO[c.trilha] && `Trilha ${TRILHAS_CURSO[c.trilha]}`].filter(Boolean).join(' · '))}</span>
      </td>
      <td data-label="Aulas">${c.total_aulas}</td>
      <td data-label="Com vídeo">${c.aulas_com_video} / ${c.total_aulas}</td>
      <td data-label="Clientes">${c.total_clientes}</td>
      <td data-label="Status">${badgeCurso(c.status)}</td>
      <td data-label="Ações" class="td-acoes">
        <button class="btn btn-secondary btn-sm" onclick="abrirAulas(${c.id})">Aulas</button>
        <button class="btn btn-secondary btn-sm" onclick="abrirLiberar(${c.id})">Liberar</button>
        <button class="btn btn-icon" title="Progresso dos alunos" aria-label="Progresso dos alunos" onclick="verProgressoCurso(${c.id})">${iconSVG('eye')}</button>
        <button class="btn btn-icon btn-edit" title="Editar curso" aria-label="Editar curso" onclick="editarCurso(${c.id})">${iconSVG('edit')}</button>
        <button class="btn btn-icon btn-danger" title="Remover curso" aria-label="Remover curso" onclick="removerCurso(${c.id})">${iconSVG('trash')}</button>
      </td>
    </tr>
  `).join('');
}

function abrirNovoCurso() {
  cursoEmEdicao = null;
  resetForm('#form-curso');
  document.getElementById('modal-curso-titulo').textContent = 'Novo curso';
  showModal('#modal-curso');
}

function editarCurso(id) {
  const c = _cursosCache.find(x => x.id === id);
  if (!c) return;
  cursoEmEdicao = id;
  const f = document.getElementById('form-curso');
  f.titulo.value = c.titulo || '';
  f.descricao.value = c.descricao || '';
  f.capa.value = c.capa || 'geral';
  f.carga_horaria.value = c.carga_horaria || '';
  f.status.value = c.status || 'rascunho';
  f.trilha.value = c.trilha || '';
  document.getElementById('modal-curso-titulo').textContent = 'Editar curso';
  showModal('#modal-curso');
}

async function salvarCurso() {
  const f = document.getElementById('form-curso');
  const dados = { titulo: f.titulo.value, descricao: f.descricao.value, capa: f.capa.value,
                  carga_horaria: f.carga_horaria.value, status: f.status.value, trilha: f.trilha.value };
  const url = cursoEmEdicao ? `${API_URL}/treinamentos/cursos/${cursoEmEdicao}` : `${API_URL}/treinamentos/cursos`;
  const res = await apiFetch(url, { method: cursoEmEdicao ? 'PUT' : 'POST', body: JSON.stringify(dados) });
  if (!res) return;
  const r = await res.json();
  if (!res.ok) { alert(r.erro); return; }
  closeModal(document.getElementById('modal-curso'));
  loadCursos();
}

async function removerCurso(id) {
  const c = _cursosCache.find(x => x.id === id);
  if (!confirm(`Remover o curso "${c ? c.titulo : ''}"? Ele some do portal dos clientes.`)) return;
  const res = await apiFetch(`${API_URL}/treinamentos/cursos/${id}`, { method: 'DELETE' });
  if (!res) return;
  if (!res.ok) { const e = await res.json(); alert(e.erro); return; }
  loadCursos();
}

async function abrirAulas(id) {
  const res = await apiFetch(`${API_URL}/treinamentos/cursos/${id}`);
  if (!res) return;
  cursoAulasAtual = await res.json();
  if (!res.ok) { alert(cursoAulasAtual.erro); return; }
  document.getElementById('modal-aulas-titulo').textContent = `Aulas — ${cursoAulasAtual.titulo}`;
  limparFormAula();
  renderAulas();
  showModal('#modal-aulas');
}

function renderAulas() {
  const el = document.getElementById('aulas-lista');
  const aulas = cursoAulasAtual.aulas || [];
  const resumo = document.getElementById('aulas-resumo');
  if (!aulas.length) { el.innerHTML = '<p class="text-center">Nenhuma aula ainda.</p>'; if (resumo) resumo.textContent = ''; return; }
  // Resumo: quantas aulas e quantas ainda sem vídeo (a lista rola quando passa da altura)
  const semVideo = aulas.filter(a => !a.video_url).length;
  if (resumo) {
    resumo.innerHTML = `<strong>${aulas.length} aula${aulas.length > 1 ? 's' : ''}</strong> · ${aulas.length - semVideo} com vídeo` +
      (semVideo ? ` · <span class="aula-sem-video">${semVideo} sem vídeo</span>` : '') +
      (aulas.length > 5 ? ' <span class="aulas-rolar">— role a lista para ver todas</span>' : '');
  }
  // O número mostrado é a posição (Aula 1, 2, 3...), igual aos arquivos aula-01, aula-02...; a ordem continua no formulário
  el.innerHTML = aulas.map((a, i) => `
    <div class="aula-item${a.video_url ? '' : ' sem-video'}">
      <span class="aula-ordem" title="Aula ${i + 1} (ordem ${a.ordem})">${i + 1}</span>
      <div class="aula-info">
        <strong>${escapeHtml(a.titulo)}</strong>
        <span>${escapeHtml(a.modulo || '')}${a.duracao_min ? ` · ${a.duracao_min} min` : ''}
          · ${a.video_url ? 'com vídeo' : '<em class="aula-sem-video">sem vídeo</em>'}${a.material_url ? ' · material' : ''}</span>
      </div>
      <button class="btn btn-icon btn-edit" title="Editar aula" aria-label="Editar aula" onclick="editarAula(${a.id})">${iconSVG('edit')}</button>
      <button class="btn btn-icon btn-danger" title="Remover aula" aria-label="Remover aula" onclick="removerAula(${a.id})">${iconSVG('trash')}</button>
    </div>
  `).join('');
}

function limparFormAula() {
  aulaEmEdicao = null;
  resetForm('#form-aula');
  document.getElementById('form-aula-titulo').textContent = 'Nova aula';
  document.getElementById('btn-salvar-aula').textContent = 'Adicionar aula';
}

function editarAula(id) {
  const a = (cursoAulasAtual.aulas || []).find(x => x.id === id);
  if (!a) return;
  aulaEmEdicao = id;
  const f = document.getElementById('form-aula');
  f.modulo.value = a.modulo || '';
  f.titulo.value = a.titulo || '';
  f.video_url.value = a.video_url || '';
  f.duracao_min.value = a.duracao_min || '';
  f.material_url.value = a.material_url || '';
  f.ordem.value = a.ordem ?? '';
  f.descricao.value = a.descricao || '';
  document.getElementById('form-aula-titulo').textContent = `Editando: ${a.titulo}`;
  document.getElementById('btn-salvar-aula').textContent = 'Salvar aula';
  f.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function salvarAula() {
  const f = document.getElementById('form-aula');
  const dados = { modulo: f.modulo.value, titulo: f.titulo.value, video_url: f.video_url.value,
                  duracao_min: f.duracao_min.value, material_url: f.material_url.value, descricao: f.descricao.value };
  if (f.ordem.value !== '') dados.ordem = f.ordem.value;
  const url = aulaEmEdicao ? `${API_URL}/treinamentos/aulas/${aulaEmEdicao}`
                           : `${API_URL}/treinamentos/cursos/${cursoAulasAtual.id}/aulas`;
  const res = await apiFetch(url, { method: aulaEmEdicao ? 'PUT' : 'POST', body: JSON.stringify(dados) });
  if (!res) return;
  const r = await res.json();
  if (!res.ok) { alert(r.erro); return; }
  await abrirAulas(cursoAulasAtual.id);
  loadCursos();
}

async function removerAula(id) {
  if (!confirm('Remover esta aula?')) return;
  const res = await apiFetch(`${API_URL}/treinamentos/aulas/${id}`, { method: 'DELETE' });
  if (!res) return;
  if (!res.ok) { const e = await res.json(); alert(e.erro); return; }
  await abrirAulas(cursoAulasAtual.id);
  loadCursos();
}

async function abrirLiberar(id) {
  const [rc, rcl] = await Promise.all([
    apiFetch(`${API_URL}/treinamentos/cursos/${id}`),
    apiFetch(`${API_URL}/clientes`)
  ]);
  if (!rc || !rcl) return;
  cursoLiberarAtual = await rc.json();
  const clientes = await rcl.json();
  const liberados = new Set((cursoLiberarAtual.liberacoes || []).map(l => l.cliente_id));
  document.getElementById('modal-liberar-titulo').textContent = `Liberar — ${cursoLiberarAtual.titulo}`;
  document.getElementById('liberar-lista').innerHTML = clientes.length ? clientes.map(c => `
    <label class="liberar-item">
      <input type="checkbox" value="${c.id}" ${liberados.has(c.id) ? 'checked' : ''}>
      <span>${escapeHtml(c.nome_fantasia || c.razao_social || c.nome)}</span>
    </label>`).join('') : '<p class="text-center">Nenhum cliente cadastrado.</p>';
  showModal('#modal-liberar');
}

async function salvarLiberacoes() {
  const ids = [...document.querySelectorAll('#liberar-lista input:checked')].map(i => Number(i.value));
  const res = await apiFetch(`${API_URL}/treinamentos/cursos/${cursoLiberarAtual.id}/liberacoes`,
    { method: 'PUT', body: JSON.stringify({ cliente_ids: ids }) });
  if (!res) return;
  const r = await res.json();
  if (!res.ok) { alert(r.erro); return; }
  closeModal(document.getElementById('modal-liberar'));
  if (cursoLiberarAtual.status !== 'publicado' && ids.length) {
    alert(`${r.mensagem}\n\nAtenção: o curso ainda está como RASCUNHO e não aparece no portal até ser publicado.`);
  }
  loadCursos();
}

async function verProgressoCurso(id) {
  const c = _cursosCache.find(x => x.id === id);
  document.getElementById('modal-progresso-titulo').textContent = `Progresso — ${c ? c.titulo : ''}`;
  const corpo = document.getElementById('progresso-corpo');
  corpo.textContent = 'Carregando...';
  showModal('#modal-progresso');
  const res = await apiFetch(`${API_URL}/treinamentos/cursos/${id}/progresso`);
  if (!res) return;
  const lista = await res.json();
  if (!res.ok) { corpo.textContent = lista.erro; return; }
  const progresso = !lista.length
    ? '<p class="text-center">Nenhum aluno ainda (libere o curso para um cliente, inclua no benefício do Conector ou libere para uma pessoa).</p>'
    : `<div class="table-container"><table>
    <thead><tr><th>Aluno</th><th>Cliente</th><th>Progresso</th><th>Acesso</th></tr></thead>
    <tbody>${lista.map(p => {
      const pct = p.total ? Math.round(100 * p.concluidas / p.total) : 0;
      return `<tr>
        <td data-label="Aluno"><strong>${escapeHtml(p.nome)}</strong></td>
        <td data-label="Cliente">${escapeHtml(p.cliente || '—')}</td>
        <td data-label="Progresso"><div class="barra-progresso"><i style="width:${pct}%"></i></div>
          <span class="licenca-prefixo">${p.concluidas} de ${p.total} aulas (${pct}%)${p.concluido_em ? ' · concluído' : ''}</span></td>
        <td data-label="Acesso">${p.acesso_atual ? 'Sim' : '<span class="fin-muted">Não (histórico guardado)</span>'}</td>
      </tr>`; }).join('')}
    </tbody></table></div>`;
  corpo.innerHTML = `${progresso}
    <div class="form-section-title">Origem dos acessos</div>
    <div id="acessos-curso">Carregando…</div>
    <div class="form-actions" style="justify-content:flex-start">
      <button type="button" class="btn btn-secondary" onclick="liberarCursoParaPessoa(${id})">+ Liberar para uma pessoa</button>
    </div>`;
  carregarAcessosCurso(id);
}

const ORIGEM_ACESSO = { beneficio: 'Licença do Conector', compra: 'Compra', liberacao: 'Empresa', manual: 'Liberação individual' };
async function carregarAcessosCurso(id) {
  const box = document.getElementById('acessos-curso');
  const res = await apiFetch(`${API_URL}/treinamentos/cursos/${id}/acessos`);
  if (!res || !res.ok) { box.textContent = 'Não foi possível carregar.'; return; }
  const itens = await res.json();
  if (!itens.length) { box.innerHTML = '<p class="fin-muted">Nenhum acesso registrado ainda.</p>'; return; }
  box.innerHTML = `<div class="table-container"><table>
    <thead><tr><th>Pessoa</th><th>Origem</th><th>Situação</th><th></th></tr></thead>
    <tbody>${itens.map(d => `<tr>
      <td data-label="Pessoa"><strong>${escapeHtml(d.nome)}</strong><span class="licenca-prefixo">${escapeHtml(d.email)}${d.cliente ? ' · ' + escapeHtml(d.cliente) : ''}</span></td>
      <td data-label="Origem">${escapeHtml(ORIGEM_ACESSO[d.origem] || d.origem)}${d.origem_descricao ? `<span class="licenca-prefixo">${escapeHtml(d.origem_descricao)}</span>` : ''}</td>
      <td data-label="Situação">${d.status === 'ativo' ? `Ativo${d.fim ? ` até ${diaBr(d.fim)}` : ''}` : `<span class="fin-muted">${d.status === 'expirado' ? 'Expirado' : 'Revogado'}${d.motivo ? ': ' + escapeHtml(d.motivo) : ''}</span>`}</td>
      <td data-label="Ações" class="td-acoes">${d.status === 'ativo' && ['manual', 'compra'].includes(d.origem)
        ? `<button class="btn btn-secondary btn-sm" onclick="revogarAcessoCurso(${d.id}, ${id})">Revogar</button>` : ''}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

async function liberarCursoParaPessoa(id) {
  const email = prompt('E-mail da pessoa (usuário do portal):');
  if (!email) return;
  const fim = prompt('Válido até (AAAA-MM-DD). Vazio = sem prazo:', '') || '';
  const res = await apiFetch(`${API_URL}/treinamentos/cursos/${id}/acessos`, { method: 'POST', body: JSON.stringify({ email: email.trim(), fim: fim.trim() || null }) });
  if (!res) return;
  const r = await res.json();
  alert(r.mensagem || r.erro);
  if (res.ok) verProgressoCurso(id);
}

async function revogarAcessoCurso(direitoId, cursoId) {
  if (!confirm('Revogar este acesso? A pessoa deixa de abrir o curso; o progresso fica guardado.')) return;
  const res = await apiFetch(`${API_URL}/treinamentos/acessos/${direitoId}`, { method: 'DELETE' });
  if (!res) return;
  const r = await res.json();
  if (!res.ok) { alert(r.erro); return; }
  verProgressoCurso(cursoId);
}

// ===== CHAMADOS =====
async function preencherSelectsChamado() {
  const [clientes, tecnologias] = await Promise.all([
    apiFetch(`${API_URL}/clientes`).then(r => r ? r.json() : []),
    apiFetch(`${API_URL}/tecnologias`).then(r => r ? r.json() : [])
  ]);

  const selCli = document.getElementById('select-cliente-chamado');
  selCli.innerHTML = '<option value="">Selecione o cliente...</option>' +
    clientes.map(c => `<option value="${c.id}">${c.razao_social || c.nome}</option>`).join('');

  const selTec = document.getElementById('select-tecnologia-chamado');
  selTec.innerHTML = '<option value="">Nenhuma tecnologia</option>' +
    tecnologias.map(t => `<option value="${t.id}">${t.nome} ${t.categoria ? '(' + t.categoria + ')' : ''}</option>`).join('');

  if (!selCli.dataset.sapPronto) {
    selCli.dataset.sapPronto = '1';
    selCli.addEventListener('change', () => carregarServidoresChamado(selCli.value));
  }
  await carregarServidoresChamado('');
}

// Servidores SAP do chamado: os das licenças ativas do Conector do cliente e do contrato vigente (o servidor recusa outro SID).
// manter = SID atual de um chamado em edição, mantido na lista mesmo que o contrato já tenha vencido.
async function carregarServidoresChamado(clienteId, manter) {
  const sel = document.getElementById('select-sid-chamado');
  const selMod = document.getElementById('select-modulo-chamado');
  const d = await apiFetch(`${API_URL}/chamados/sistemas-sap${clienteId ? `?cliente_id=${clienteId}` : ''}`)
    .then(r => (r && r.ok ? r.json() : { sistemas: [], modulos: [] }));
  if (selMod.options.length <= 1) selMod.insertAdjacentHTML('beforeend', d.modulos.map(m => `<option value="${m}">${m}</option>`).join(''));
  const sistemas = d.sistemas.slice();
  if (manter && !sistemas.some(s => s.sid === manter)) sistemas.push({ sid: manter, descricao: 'fora do contrato vigente' });
  sel.innerHTML = !clienteId ? '<option value="">Escolha o cliente primeiro</option>'
    : (sistemas.length ? '<option value="">Não informado</option>' : '<option value="">Sem servidor nas licenças do Conector</option>') +
      sistemas.map(s => `<option value="${escapeHtml(s.sid)}">${escapeHtml(s.sid)}${s.descricao ? ` · ${escapeHtml(s.descricao)}` : ''}</option>`).join('');
  sel.value = manter || '';
}

let chamadosPaginacao = { page: 1, limit: 25 };
let chamadosOrdem = {}; // { ordem, direcao } — definido pelo clique no cabeçalho (tabela-ordenavel.js)

async function loadChamados() {
  const tbodyPre = document.getElementById('chamados-tbody');
  if (tbodyPre && tbodyPre.querySelector('.text-center')) tbodyPre.innerHTML = skeletonRows(8);
  const status = document.getElementById('filtro-status')?.value || '';
  const prioridade = document.getElementById('filtro-prioridade')?.value || '';
  const busca = document.getElementById('filtro-busca')?.value?.trim() || '';
  const clienteId = document.getElementById('filtro-chamados-cliente')?.value || '';
  const dataDe = document.getElementById('filtro-chamados-data-de')?.value || '';
  const dataAte = document.getElementById('filtro-chamados-data-ate')?.value || '';
  const origem = document.getElementById('filtro-chamados-origem')?.value || '';
  const solicitante = document.getElementById('filtro-chamados-solicitante')?.value || '';

  // popula select de clientes (uma vez) e o de quem abriu (contagens atualizadas a cada carga)
  await popularSelectClientesChamados();
  await popularSelectSolicitantesChamados();

  // v11.3: modo "Fila do cliente" (precisa de um cliente escolhido): lista toda a fila em aberto dele, sem paginação
  if (filaClienteAtiva && !clienteId) filaClienteAtiva = false;
  atualizarModoFilaCliente();
  if (filaClienteAtiva) return loadFilaCliente(clienteId);

  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (prioridade) params.set('prioridade', prioridade);
  if (busca) params.set('busca', busca);
  if (clienteId) params.set('cliente_id', clienteId);
  if (solicitante) params.set('solicitante', solicitante);
  if (dataDe) params.set('data_de', dataDe);
  if (dataAte) params.set('data_ate', dataAte);
  // Origem: conector | manual; "pendente"/"aprovado" = conector com aquela situação da aprovação do cliente
  if (origem === 'pendente' || origem === 'aprovado') { params.set('origem', 'conector'); params.set('aprovacao', origem); }
  else if (origem) params.set('origem', origem);
  if (chamadosOrdem.ordem) { params.set('ordem', chamadosOrdem.ordem); params.set('direcao', chamadosOrdem.direcao); }
  params.set('page', chamadosPaginacao.page);
  params.set('limit', chamadosPaginacao.limit);

  const res = await apiFetch(`${API_URL}/chamados?${params.toString()}`);
  if (!res) return;
  const data = await res.json();
  const lista = Array.isArray(data) ? data : (data.chamados || []);
  const paginacao = data.paginacao || { total: lista.length, page: 1, limit: lista.length, total_paginas: 1 };
  const tbody = document.getElementById('chamados-tbody');

  renderPaginacaoChamados(paginacao);

  if (!lista.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="text-center">Nenhum chamado encontrado</td></tr>';
    return;
  }

  tbody.innerHTML = lista.map(ch => htmlLinhaChamado(ch)).join('');
}

// Linha da tabela de chamados. fila = { i, n, mover } no modo "Fila do cliente": controles de posição na coluna #
// (setas, topo e posição só para o administrador; técnico só vê a posição) e a linha arrastável.
function htmlLinhaChamado(ch, fila = null) {
    const naoLidos = parseInt(ch.atendimentos_nao_lidos) || 0;
    const classes = [naoLidos > 0 ? 'row-novidade' : '', fila && fila.mover ? 'fila-movel' : ''].filter(Boolean).join(' ');
    const arrastar = fila && fila.mover ? ` draggable="true" data-fila-id="${ch.id}" ondragstart="filaPainelDragStart(event, ${ch.id})"
      ondragend="filaPainelDragEnd(event)" ondragover="filaPainelDragOver(event)" ondragleave="filaPainelDragLeave(event)" ondrop="filaPainelDrop(event, ${ch.id})"` : '';
    const posTxt = ch.ordem_cliente ? `${ch.ordem_cliente}º` : '–';
    const controleFila = !fila ? '' : fila.mover ? `
        <div class="fila-painel-controle">
          <button type="button" class="fila-seta" title="Levar ao topo da fila" aria-label="Levar o chamado #${ch.id} ao topo"
            onclick="moverFilaPainel(${ch.id}, 0)"${fila.i === 0 ? ' disabled' : ''}>⤒</button>
          <button type="button" class="fila-seta" title="Subir na fila" aria-label="Subir o chamado #${ch.id}"
            onclick="moverFilaPainel(${ch.id}, ${fila.i - 1})"${fila.i === 0 ? ' disabled' : ''}>▲</button>
          <button type="button" class="fila-pos${ch.ordem_cliente ? '' : ' fila-pos-vazia'}" title="Clique para mover para outra posição"
            aria-label="Mover o chamado #${ch.id} para outra posição" onclick="perguntarPosicaoFilaPainel(${ch.id})">${posTxt}</button>
          <button type="button" class="fila-seta" title="Descer na fila" aria-label="Descer o chamado #${ch.id}"
            onclick="moverFilaPainel(${ch.id}, ${fila.i + 1})"${fila.i === fila.n - 1 ? ' disabled' : ''}>▼</button>
        </div>` : `<div class="fila-painel-controle"><span class="fila-pos${ch.ordem_cliente ? '' : ' fila-pos-vazia'}">${posTxt}</span></div>`;
    return `
    <tr${classes ? ` class="${classes}"` : ''}${arrastar}>
      <td data-label="#">${controleFila}<strong>#${ch.id}</strong></td>
      <td data-label="Título" class="td-titulo" style="max-width:240px;" title="${escapeHtml(ch.titulo)}">
        <div class="td-titulo-inner" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap">
          ${escapeHtml(ch.titulo)}
          ${naoLidos > 0 ? `<span class="badge-novo-dash" title="${naoLidos} não lido(s)">${naoLidos}</span>` : ''}
        </div>
        ${ch.origem === 'conector' ? `<div class="cc-selos-linha">${ChamadoConector.selos(ch)}</div>`
          : ch.sid ? `<div class="cc-selos-linha"><span class="cc-selo" title="Servidor SAP">${escapeHtml(ch.sid)}${ch.modulo ? ` · ${escapeHtml(ch.modulo)}` : ''}</span></div>` : ''}
        ${auditMeta(ch)}
      </td>
      <td data-label="Cliente">${escapeHtml(ch.cliente_nome || '-')}${ch.quem_abriu_nome
        ? `<br><small class="ch-quem-abriu" title="Quem abriu o chamado">Aberto por ${escapeHtml(ch.quem_abriu_nome)}</small>` : ''}</td>
      <td data-label="Tecnologia">${escapeHtml(ch.tecnologia_nome || '-')}</td>
      <td data-label="Status">${badgeStatus(ch.status)}${badgeSlaInline(ch.sla)}</td>
      <td data-label="Prioridade">${badgePrioridade(ch.prioridade)}${ch.ordem_cliente && !['resolvido', 'fechado'].includes(ch.status)
        ? `<br><small class="ch-fila-cliente" title="Posição na fila de prioridade do cliente (definida pelo administrador do cliente e pela Marsh; botão Fila do cliente)" style="font-weight:600">Fila do cliente: ${ch.ordem_cliente}º</small>` : ''}${ch.avaliacao_nota ? `<br><small style="color:#f59e0b">${'★'.repeat(ch.avaliacao_nota)}</small>` : ''}</td>
      <td data-label="Abertura">${formatData(ch.data_criacao)}</td>
      <td data-label="Ações" class="td-acoes">
        <button class="btn btn-icon btn-edit" title="Ver detalhes" aria-label="Ver detalhes" onclick="abrirDetalheChamado(${ch.id})">${iconSVG('eye')}</button>
        <button class="btn btn-icon btn-edit" title="Editar" aria-label="Editar" onclick="editarChamado(${ch.id})">${iconSVG('edit')}</button>
        <button class="btn btn-icon btn-danger" title="Remover" aria-label="Remover" onclick="deletarChamado(${ch.id})">${iconSVG('trash')}</button>
      </td>
    </tr>
    `;
}

// ===== FILA DE PRIORIDADE DO CLIENTE (painel) =====
// A fila é uma só, compartilhada com o administrador da empresa no portal (chamados.ordem_cliente). Aqui o
// administrador da Marsh (só ele; técnico só vê) reordena: arrastar a linha, setas, topo ou digitar a posição.
// Cada gravação manda a fila inteira na nova ordem e a fila que estava na tela (fila_vista): se o cliente mexeu
// nesse meio tempo, o servidor recusa e a lista recarrega. Os demais filtros não valem neste modo.
let filaClienteAtiva = false;
let filaClienteIds = []; // fila na tela (ids, na ordem)
let filaClienteId = null;
let salvandoFilaPainel = false;

function alternarFilaCliente() {
  const clienteId = document.getElementById('filtro-chamados-cliente')?.value || '';
  if (!filaClienteAtiva && !clienteId) { alert('Escolha o cliente para ver e ajustar a fila de prioridade dele.'); return; }
  filaClienteAtiva = !filaClienteAtiva;
  chamadosPaginacao.page = 1;
  loadChamados();
}

function atualizarModoFilaCliente() {
  const btn = document.getElementById('btn-fila-cliente');
  if (btn) {
    btn.classList.toggle('ativo', filaClienteAtiva);
    btn.setAttribute('aria-pressed', filaClienteAtiva ? 'true' : 'false');
    btn.textContent = filaClienteAtiva ? 'Sair da fila do cliente' : 'Fila do cliente';
  }
  const dica = document.getElementById('fila-cliente-dica');
  if (dica && !filaClienteAtiva) { dica.hidden = true; dica.innerHTML = ''; }
}

async function loadFilaCliente(clienteId) {
  const tbody = document.getElementById('chamados-tbody');
  const lista = [];
  for (let page = 1; page <= 10; page++) {
    const res = await apiFetch(`${API_URL}/chamados?cliente_id=${encodeURIComponent(clienteId)}&status=em_aberto&ordem=fila_cliente&limit=200&page=${page}`);
    if (!res || !res.ok) break;
    const data = await res.json();
    lista.push(...(data.chamados || []));
    if (!data.paginacao || page >= data.paginacao.total_paginas) break;
  }
  filaClienteId = clienteId;
  filaClienteIds = lista.map(ch => ch.id);
  renderPaginacaoChamados({ total_paginas: 1 });

  const mover = usuarioEhAdmin();
  const r = await apiFetch(`${API_URL}/chamados/ordem-cliente/ultima?cliente_id=${encodeURIComponent(clienteId)}`);
  const ultima = r && r.ok ? ((await r.json().catch(() => ({}))).ultima || null) : null;
  const dica = document.getElementById('fila-cliente-dica');
  if (dica) {
    const nomeCli = document.getElementById('filtro-chamados-cliente')?.selectedOptions[0]?.textContent || 'cliente';
    const quando = ultima ? new Date(ultima.quando).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' às') : '';
    dica.hidden = false;
    dica.innerHTML = `<strong>Fila de prioridade de ${escapeHtml(nomeCli)}</strong> · ${lista.length} chamado(s) em aberto, na ordem de atendimento. ` +
      (mover ? 'Arraste a linha, use as setas, ⤒ para o topo ou clique na posição para digitar outra. A mesma fila aparece para o administrador do cliente no portal.'
        : 'Só o administrador da Marsh e o administrador do cliente mudam esta ordem.') +
      ' Os outros filtros não valem neste modo.' +
      (ultima ? `<br><small>Última alteração: ${escapeHtml(ultima.usuario_nome)} (${ultima.lado === 'marsh' ? 'Marsh' : 'cliente'}), em ${quando}.</small>` : '<br><small>O cliente ainda não definiu a fila: sem posição, vale a ordem de abertura (mais antigos primeiro).</small>');
  }
  if (!lista.length) { tbody.innerHTML = '<tr><td colspan="8" class="text-center">Nenhum chamado em aberto deste cliente</td></tr>'; return; }
  tbody.innerHTML = lista.map((ch, i) => htmlLinhaChamado(ch, { i, n: lista.length, mover })).join('');
}

async function salvarFilaPainel(novaOrdem) {
  if (salvandoFilaPainel) return;
  salvandoFilaPainel = true;
  try {
    const res = await apiFetch(`${API_URL}/chamados/ordem-cliente`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cliente_id: Number(filaClienteId), ids: novaOrdem, fila_vista: filaClienteIds }) });
    const r = res ? await res.json().catch(() => ({})) : {};
    if (!res || !res.ok) alert(r.erro || 'Não foi possível salvar a fila de prioridade.');
  } finally {
    salvandoFilaPainel = false;
    loadChamados();
  }
}

// Move o chamado para o índice destino (0 = topo) da fila na tela
function moverFilaPainel(id, destino) {
  const ids = filaClienteIds.slice();
  const i = ids.indexOf(id);
  if (i < 0) return;
  const d = Math.min(Math.max(0, destino), ids.length - 1);
  if (d === i) return;
  ids.splice(i, 1);
  ids.splice(d, 0, id);
  salvarFilaPainel(ids);
}

function perguntarPosicaoFilaPainel(id) {
  const atual = filaClienteIds.indexOf(id) + 1;
  const txt = prompt(`Mover o chamado #${id} para qual posição da fila? (1 a ${filaClienteIds.length}; hoje está em ${atual}º)`, String(atual));
  if (txt == null) return;
  const n = parseInt(txt, 10);
  if (!Number.isInteger(n) || n < 1) { alert('Informe um número de posição (1 = o primeiro da fila).'); return; }
  moverFilaPainel(id, n - 1);
}

// Arrastar e soltar a linha: solta antes ou depois da linha de destino, conforme a metade em que o mouse está
let filaPainelArrastando = null;
function filaPainelDragStart(ev, id) {
  filaPainelArrastando = id;
  ev.dataTransfer.effectAllowed = 'move';
  try { ev.dataTransfer.setData('text/plain', String(id)); } catch { /* navegador antigo */ }
  ev.currentTarget.classList.add('fila-arrastando');
}
function filaPainelDragEnd(ev) {
  filaPainelArrastando = null;
  ev.currentTarget.classList.remove('fila-arrastando');
  document.querySelectorAll('.fila-alvo-antes, .fila-alvo-depois').forEach(el => el.classList.remove('fila-alvo-antes', 'fila-alvo-depois'));
}
function filaPainelDragOver(ev) {
  if (filaPainelArrastando == null) return;
  ev.preventDefault();
  const el = ev.currentTarget, r = el.getBoundingClientRect();
  const antes = ev.clientY < r.top + r.height / 2;
  el.classList.toggle('fila-alvo-antes', antes);
  el.classList.toggle('fila-alvo-depois', !antes);
}
function filaPainelDragLeave(ev) { ev.currentTarget.classList.remove('fila-alvo-antes', 'fila-alvo-depois'); }
function filaPainelDrop(ev, alvoId) {
  ev.preventDefault();
  const origem = filaPainelArrastando;
  const antes = ev.currentTarget.classList.contains('fila-alvo-antes');
  filaPainelDragEnd({ currentTarget: ev.currentTarget });
  if (origem == null || origem === alvoId) return;
  const ids = filaClienteIds.filter(id => id !== origem);
  const k = ids.indexOf(alvoId);
  if (k < 0) return;
  ids.splice(antes ? k : k + 1, 0, origem);
  salvarFilaPainel(ids);
}

async function popularSelectClientesChamados() {
  const sel = document.getElementById('filtro-chamados-cliente');
  if (!sel || _clientesChamadosCache.length) return;
  try {
    const r = await apiFetch(`${API_URL}/clientes`);
    if (!r) return;
    _clientesChamadosCache = await r.json();
    const atual = sel.value;
    sel.innerHTML = '<option value="">Todos os clientes</option>' +
      _clientesChamadosCache.map(c => `<option value="${c.id}">${escapeHtml(c.razao_social || c.nome)}</option>`).join('');
    if (atual) sel.value = atual;
  } catch (e) { /* silencioso */ }
}

// Filtro "Quem abriu": pessoas com chamado em aberto ou já fechado (portal ou Conector SAP), com as contagens.
// Só a equipe Marsh recebe a lista; para quem não pode ver, o select fica escondido.
async function popularSelectSolicitantesChamados() {
  const sel = document.getElementById('filtro-chamados-solicitante');
  if (!sel) return;
  try {
    const r = await apiFetch(`${API_URL}/chamados/solicitantes`);
    if (!r || !r.ok) { sel.style.display = 'none'; return; }
    const pessoas = await r.json();
    const atual = sel.value;
    const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
    sel.innerHTML = '<option value="">Todas as pessoas</option>' + pessoas.map(p =>
      `<option value="${escapeHtml(p.email)}" title="${p.email.startsWith('nome:') ? 'Sem e-mail cadastrado' : escapeHtml(p.email)}">` +
      `${escapeHtml(p.nome || p.email.replace(/^nome:/, ''))} · ` +
      `${plural(p.abertos, 'aberto', 'abertos')} · ${plural(p.fechados, 'fechado', 'fechados')}</option>`).join('');
    if (atual) sel.value = atual;
    sel.style.display = '';
  } catch (e) { /* silencioso */ }
}

function badgeSlaInline(sla) {
  if (!sla || sla.sla_status === 'concluido' || sla.sla_status === 'ok') return '';
  if (sla.sla_status === 'estourado') return '<br><small style="color:#ef4444; font-weight:600">⏱ SLA estourado</small>';
  const h = Math.max(0, Math.floor(sla.restante_minutos / 60));
  return `<br><small style="color:#f59e0b; font-weight:600">⏱ ${h}h restantes</small>`;
}

function renderPaginacaoChamados(p) {
  const container = document.getElementById('chamados-paginacao');
  if (!container) return;
  if (p.total_paginas <= 1) { container.innerHTML = ''; return; }

  container.innerHTML = `
    <button class="btn btn-secondary" ${p.page <= 1 ? 'disabled' : ''} onclick="mudarPaginaChamados(${p.page - 1})">← Anterior</button>
    <span style="font-size:12.5px; color:#64748b">Página ${p.page} de ${p.total_paginas} · ${p.total} chamado(s)</span>
    <button class="btn btn-secondary" ${p.page >= p.total_paginas ? 'disabled' : ''} onclick="mudarPaginaChamados(${p.page + 1})">Próxima →</button>
  `;
}

function mudarPaginaChamados(p) {
  chamadosPaginacao.page = p;
  loadChamados();
}

// Toda vez que a lista de chamados é exibida: já vem em "Em aberto" (não concluídos) e nos últimos 40 dias
// (data de criação, dia de Brasília). Os demais filtros (cliente, pessoa, origem...) ficam como estavam.
const DIAS_PADRAO_CHAMADOS = 40;
function aplicarFiltroPadraoChamados() {
  const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const de = new Date(`${hoje}T12:00:00Z`);
  de.setUTCDate(de.getUTCDate() - DIAS_PADRAO_CHAMADOS);
  const st = document.getElementById('filtro-status');
  const dDe = document.getElementById('filtro-chamados-data-de');
  const dAte = document.getElementById('filtro-chamados-data-ate');
  if (st) st.value = 'em_aberto';
  if (dDe) dDe.value = de.toISOString().slice(0, 10);
  if (dAte) dAte.value = '';
  chamadosPaginacao.page = 1;
}

function onFiltroChamadosChange() {
  chamadosPaginacao.page = 1;
  loadChamados();
}

let _buscaTimer = null;
function onBuscaChamadosChange() {
  clearTimeout(_buscaTimer);
  _buscaTimer = setTimeout(() => {
    chamadosPaginacao.page = 1;
    loadChamados();
  }, 350);
}

// ===== ANEXOS PENDENTES (modal Novo Chamado) =====
let arquivosPendentesChamado = [];
let errosPendentesChamado = new Map(); // arquivo -> motivo da última falha de envio (mostrado na lista)
let chamadoNovoCriadoDash = null; // chamado já criado nesta janela: nova tentativa só reenvia os anexos
let enviandoAnexosDash = false; // enquanto envia, a janela não fecha

// Janela do Novo Chamado limpa: sem chamado pendente, campos liberados, botões no estado inicial
function limparEstadoNovoChamado() {
  arquivosPendentesChamado = [];
  errosPendentesChamado = new Map();
  chamadoNovoCriadoDash = null;
  travarCamposChamadoDash(false);
  renderListaPendentesChamado();
  const progresso = document.getElementById('upload-progresso-chamado');
  progresso.style.display = 'none';
  progresso.classList.remove('com-falha');
  document.getElementById('progress-fill-chamado').style.width = '0%';
  document.getElementById('btn-concluir-sem-anexos-chamado').style.display = 'none';
  const btn = document.getElementById('btn-salvar-chamado');
  btn.disabled = false;
  btn.textContent = 'Salvar Chamado';
}

// Depois que o chamado foi criado, os campos ficam travados: a janela passa a servir só para reenviar anexos
function travarCamposChamadoDash(travar) {
  document.querySelectorAll('#form-chamado input[name], #form-chamado select[name], #form-chamado textarea[name]')
    .forEach(el => { el.disabled = travar; });
}

async function concluirNovoChamadoDash() {
  const tinhaChamado = !!chamadoNovoCriadoDash;
  limparEstadoNovoChamado();
  closeModal(document.getElementById('modal-chamado'));
  if (tinhaChamado) { loadChamados(); loadDashboard(); }
}

function inicializarDropzoneChamado() {
  const dropzone = document.getElementById('dropzone-chamado');
  const fileInput = document.getElementById('file-input-chamado');
  if (!dropzone || !fileInput) return;

  fileInput.addEventListener('change', e => {
    adicionarArquivosChamado(Array.from(e.target.files || []));
    fileInput.value = '';
  });

  ['dragenter', 'dragover'].forEach(ev =>
    dropzone.addEventListener(ev, e => { e.preventDefault(); dropzone.classList.add('dragover'); })
  );
  ['dragleave', 'drop'].forEach(ev =>
    dropzone.addEventListener(ev, e => { e.preventDefault(); dropzone.classList.remove('dragover'); })
  );
  dropzone.addEventListener('drop', e => {
    e.preventDefault();
    adicionarArquivosChamado(Array.from(e.dataTransfer.files || []));
  });
}

function adicionarArquivosChamado(arquivos) {
  const recusados = [];
  for (const arq of arquivos) {
    const problema = problemaNoArquivo(arq);
    if (problema) { recusados.push(`"${arq.name}" ${problema}.`); continue; }
    arquivosPendentesChamado.push(arq);
  }
  renderListaPendentesChamado();
  if (recusados.length) alert(`Arquivo(s) não incluído(s):\n\n${recusados.join('\n')}`);
}

function renderListaPendentesChamado() {
  const ul = document.getElementById('lista-pendentes-chamado');
  if (!ul) return;
  ul.innerHTML = arquivosPendentesChamado.map((a, i) => {
    const erro = errosPendentesChamado.get(a);
    return `
    <li class="${erro ? 'com-erro' : ''}">
      <span class="nome" title="${escapeHtml(a.name)}">📎 ${escapeHtml(a.name)}
        ${erro ? `<small class="erro-envio">Não enviado: ${escapeHtml(erro)}</small>` : ''}</span>
      <span class="tamanho">${formatarTamanhoDash(a.size)}</span>
      <button type="button" class="remover" onclick="removerPendenteChamado(${i})" title="Remover">×</button>
    </li>`;
  }).join('');
}

function removerPendenteChamado(i) {
  errosPendentesChamado.delete(arquivosPendentesChamado[i]);
  arquivosPendentesChamado.splice(i, 1);
  renderListaPendentesChamado();
}

async function salvarChamado() {
  if (enviandoAnexosDash) return;
  // Chamado já criado nesta janela (algum anexo falhou antes): só reenvia os anexos, sem criar outro chamado
  if (!chamadoEmEdicao && chamadoNovoCriadoDash) {
    await enviarAnexosNovoChamadoDash();
    return;
  }
  const form = document.getElementById('form-chamado');
  const dados = {
    titulo: form.titulo.value,
    descricao: form.descricao.value,
    cliente_id: form.cliente_id.value || null,
    tecnologia_id: form.tecnologia_id.value || null,
    prioridade: form.prioridade.value,
    categoria: form.categoria.value,
    sid: form.sid.value || null,
    modulo: form.modulo.value || null,
    tipo_demanda: form.tipo_demanda.value || null
  };

  if (chamadoEmEdicao) {
    dados.status = form.status?.value;
  }

  try {
    const url = chamadoEmEdicao ? `${API_URL}/chamados/${chamadoEmEdicao}` : `${API_URL}/chamados`;
    const method = chamadoEmEdicao ? 'PUT' : 'POST';
    const res = await apiFetch(url, { method, body: JSON.stringify(dados) });
    if (!res) return;
    if (!res.ok) { const e = await res.json(); alert(e.erro); return; }

    const data = await res.json();

    // Novo chamado: envia os anexos pendentes; se algum falhar, a janela fica aberta para tentar de novo
    if (!chamadoEmEdicao && data.chamado) {
      chamadoNovoCriadoDash = data.chamado;
      travarCamposChamadoDash(true);
      await enviarAnexosNovoChamadoDash();
      return;
    }

    arquivosPendentesChamado = [];
    closeModal(document.getElementById('modal-chamado'));
    loadChamados();
    loadDashboard();
  } catch (err) {
    alert('Erro: ' + err.message);
  }
}

// Envia, um por um, os anexos que ainda estão na lista. O que foi enviado sai da lista; o que falhou fica,
// com o motivo, e a janela continua aberta para tentar de novo (no mesmo chamado) ou concluir sem eles.
async function enviarAnexosNovoChamadoDash() {
  const btn = document.getElementById('btn-salvar-chamado');
  const progresso = document.getElementById('upload-progresso-chamado');
  const fill = document.getElementById('progress-fill-chamado');
  const status = document.getElementById('upload-status-chamado');
  const btnConcluir = document.getElementById('btn-concluir-sem-anexos-chamado');
  const id = chamadoNovoCriadoDash.id;

  if (arquivosPendentesChamado.length === 0) { await concluirNovoChamadoDash(); return; }

  enviandoAnexosDash = true;
  btn.disabled = true;
  btnConcluir.style.display = 'none';
  progresso.style.display = 'block';
  progresso.classList.remove('com-falha');
  fill.style.width = '0%';
  progresso.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  const fila = arquivosPendentesChamado.slice();
  const falharam = [];
  let sessaoExpirada = false;
  for (let i = 0; i < fila.length; i++) {
    btn.textContent = `Enviando anexo ${i + 1} de ${fila.length}...`;
    status.textContent = `Chamado #${id} criado. Enviando anexo ${i + 1} de ${fila.length}: ${fila[i].name}`;
    const r = sessaoExpirada ? { ok: false, erro: 'sessão expirada' } : await enviarArquivoChamado(id, fila[i]);
    if (r.ok) errosPendentesChamado.delete(fila[i]);
    else {
      errosPendentesChamado.set(fila[i], r.erro);
      falharam.push(fila[i]);
      if (r.sessaoExpirada) sessaoExpirada = true;
    }
    fill.style.width = `${((i + 1) / fila.length) * 100}%`;
  }
  enviandoAnexosDash = false;

  if (falharam.length === 0) { await concluirNovoChamadoDash(); return; }

  if (sessaoExpirada) {
    alert(`O chamado #${id} foi criado, mas a sessão expirou antes de enviar os anexos. Entre de novo e anexe pelo detalhe do chamado.`);
    logout();
    return;
  }

  arquivosPendentesChamado = falharam;
  renderListaPendentesChamado();
  progresso.classList.add('com-falha');
  status.textContent = `Chamado #${id} criado, mas ${falharam.length} anexo(s) não foram enviados. ` +
    'Veja o motivo na lista acima: remova ou troque o arquivo e tente de novo, ou conclua sem eles.';
  btn.disabled = false;
  btn.textContent = 'Tentar enviar os anexos de novo';
  btnConcluir.style.display = '';
  document.getElementById('dropzone-chamado').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function editarChamado(id) {
  const res = await apiFetch(`${API_URL}/chamados/${id}`);
  if (!res) return;
  const ch = await res.json();

  chamadoEmEdicao = id;
  limparEstadoNovoChamado(); // a janela é a mesma do Novo Chamado: sai sem campos travados nem botões de reenvio
  await preencherSelectsChamado();

  const form = document.getElementById('form-chamado');
  form.titulo.value = ch.titulo || '';
  form.descricao.value = ch.descricao || '';
  form.cliente_id.value = ch.cliente_id || '';
  form.tecnologia_id.value = ch.tecnologia_id || '';
  form.prioridade.value = ch.prioridade || 'media';
  form.categoria.value = ch.categoria || '';
  await carregarServidoresChamado(ch.cliente_id || '', ch.sid || '');
  form.modulo.value = ch.modulo || '';
  form.tipo_demanda.value = ch.tipo_demanda || '';

  // Mostrar campo de status ao editar; esconder anexos (uso o painel do detalhe)
  document.getElementById('campo-status-chamado').style.display = 'block';
  document.getElementById('campo-anexos-chamado').style.display = 'none';
  if (form.status) form.status.value = ch.status || 'aberto';

  document.getElementById('modal-chamado-titulo').textContent = `Editar Chamado #${id}`;
  showModal('#modal-chamado');
}

async function deletarChamado(id) {
  if (!confirm('Deseja remover este chamado?')) return;
  const res = await apiFetch(`${API_URL}/chamados/${id}`, { method: 'DELETE' });
  if (!res) return;
  if (!res.ok) { const e = await res.json(); alert(e.erro); return; }
  alert('Chamado removido!');
  loadChamados();
  loadDashboard();
}

// ===== DETALHE DO CHAMADO + ATENDIMENTOS =====
// Aprovar chamado do conector em nome do cliente: só administradores (técnico não)
const usuarioEhAdmin = () => !!usuario && (usuario.tipo === 'admin_empresa' || usuario.tipo === 'admin_sistema');

async function abrirDetalheChamado(id) {
  const res = await apiFetch(`${API_URL}/chamados/${id}`);
  if (!res) return;
  const ch = await res.json();

  document.getElementById('detalhe-chamado-titulo').textContent = `Chamado #${ch.id} — ${ch.titulo}`;
  document.getElementById('atendimento-chamado-id').value = ch.id;

  document.getElementById('detalhe-chamado-info').innerHTML = `
    <div class="detalhe-chamado-grid">
      <div><strong>Cliente:</strong> ${escapeHtml(ch.cliente_nome || '-')}</div>
      <div><strong>Tecnologia:</strong> ${escapeHtml(ch.tecnologia_nome || '-')}</div>
      ${ch.origem !== 'conector' && (ch.sid || ch.modulo || ch.tipo_demanda) ? `
      <div><strong>Servidor SAP:</strong> ${escapeHtml(ch.sid || '-')}${ch.modulo ? ` · ${escapeHtml(ch.modulo)}` : ''}</div>
      <div><strong>Tipo:</strong> ${escapeHtml({ erro: 'Erro', duvida: 'Dúvida', melhoria: 'Melhoria', nova_funcionalidade: 'Nova funcionalidade' }[ch.tipo_demanda] || '-')}</div>` : ''}
      <div><strong>Status:</strong> ${badgeStatus(ch.status)}</div>
      <div><strong>Prioridade:</strong> ${badgePrioridade(ch.prioridade)}</div>
      ${ch.sla && ch.sla.sla_status !== 'concluido' ? `<div><strong>SLA:</strong> ${badgeSlaInlineDetalhe(ch.sla)}</div>` : ''}
      <div><strong>Categoria:</strong> ${escapeHtml(ch.categoria || '-')}</div>
      <div><strong>Abertura:</strong> ${formatData(ch.data_abertura)}</div>
      <div><strong>Aberto por:</strong> ${escapeHtml(ch.aberto_por_nome || '-')}</div>
      <div id="detalhe-responsavel"><strong>ABAP responsável:</strong> ${escapeHtml(ch.atribuido_para_nome || '-')}</div>
      ${ch.avaliacao ? `<div><strong>Avaliação:</strong> <span class="detalhe-chamado-stars">${'★'.repeat(ch.avaliacao.nota)}${'☆'.repeat(5 - ch.avaliacao.nota)}</span></div>` : ''}
    </div>
    ${ch.descricao && ch.origem !== 'conector' ? `<div class="detalhe-chamado-descricao"><strong>Descrição:</strong><br>${escapeHtml(ch.descricao)}</div>` : ''}
    ${ch.avaliacao && ch.avaliacao.comentario ? `<div class="detalhe-chamado-comentario"><strong>Comentário do cliente:</strong><br><em>"${escapeHtml(ch.avaliacao.comentario)}"</em></div>` : ''}
  `;
  document.getElementById('detalhe-chamado-conector').innerHTML = ChamadoConector.blocoHtml(ch, {
    painel: true,
    podeAprovar: usuarioEhAdmin(),
    rotuloAprovar: 'Aprovar em nome do cliente'
  });
  // Depois de aprovar/recusar: recarrega o detalhe e a lista
  ChamadoConector.aoDecidir = async (cid) => { await abrirDetalheChamado(cid); loadChamados(); };
  carregarAnaliseAgente(ch);
  carregarResponsavel(ch);

  renderTimeline(ch.atendimentos || []);
  renderAnexosDashboard(ch);
  resetForm('#form-atendimento');
  document.getElementById('atendimento-chamado-id').value = ch.id;
  document.getElementById('form-atendimento').dataset.statusAtual = ch.status;

  showModal('#modal-detalhe-chamado');

  // Marca atendimentos como lidos para o usuário atual
  apiFetch(`${API_URL}/chamados/${id}/marcar-lido`, { method: 'POST' }).catch(() => {});
}

// Recarrega o chamado aberto (botão Atualizar e Ivy) sem perder o atendimento que está sendo digitado
async function recarregarDetalheChamado() {
  const modal = document.getElementById('modal-detalhe-chamado');
  const id = parseInt(document.getElementById('atendimento-chamado-id').value, 10);
  if (!modal || !modal.classList.contains('show') || !id) return false;
  const form = document.getElementById('form-atendimento');
  const rascunho = Array.from(form.elements).filter(e => e.name && e.type !== 'hidden').map(e => [e, e.value]);
  const caixas = [modal, modal.querySelector('.modal-content')].filter(Boolean).map(el => [el, el.scrollTop]);
  await abrirDetalheChamado(id);
  rascunho.forEach(([e, v]) => { e.value = v; });
  caixas.forEach(([el, top]) => { el.scrollTop = top; });
  return true;
}

async function atualizarDetalheChamado(btn) {
  if (btn) btn.disabled = true;
  try {
    await recarregarDetalheChamado();
    if (typeof currentPage !== 'undefined' && currentPage === 'chamados') loadChamados();
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ABAP responsável pelo chamado: com quem abriu, é o único que recebe os e-mails do chamado
async function carregarResponsavel(ch) {
  const el = document.getElementById('detalhe-responsavel');
  if (!el) return;
  const res = await apiFetch(`${API_URL}/chamados/responsaveis`);
  if (!res || !res.ok) return;
  const { responsaveis, padrao_usuario_id } = await res.json();
  const atual = ch.atribuido_para_usuario_id || padrao_usuario_id;
  const padrao = responsaveis.find(u => u.id === padrao_usuario_id);
  // Campo no padrão dos botões do Conector (cc-btn): select e Salvar na mesma linha, opção de padrão abaixo
  el.innerHTML = `<strong>ABAP responsável:</strong>
    <div class="resp-linha">
      <select id="detalhe-responsavel-sel" class="resp-select" aria-label="ABAP responsável">
        ${atual ? '' : '<option value="">(escolha)</option>'}
        ${responsaveis.map(u => `<option value="${u.id}"${u.id === atual ? ' selected' : ''}>${escapeHtml(u.nome)}</option>`).join('')}
      </select>
      <button type="button" class="cc-btn" onclick="salvarResponsavel(${ch.id})">Salvar</button>
    </div>
    ${usuarioEhAdmin() ? `<label class="resp-padrao">
      <input type="checkbox" id="detalhe-responsavel-padrao">
      <span>Também padrão dos chamados novos <em>(hoje: ${escapeHtml(padrao ? padrao.nome : 'nenhum')})</em></span></label>` : ''}`;
}

async function salvarResponsavel(id) {
  const usuario_id = document.getElementById('detalhe-responsavel-sel').value;
  if (!usuario_id) { alert('Escolha o ABAP responsável.'); return; }
  const padrao = !!document.getElementById('detalhe-responsavel-padrao')?.checked;
  const res = await apiFetch(`${API_URL}/chamados/${id}/responsavel`, { method: 'PUT', body: JSON.stringify({ usuario_id, padrao }) });
  if (!res) return;
  const r = await res.json().catch(() => ({}));
  if (!res.ok) { alert(r.erro || 'Erro ao trocar o responsável.'); return; }
  alert(r.mensagem);
  await abrirDetalheChamado(id);
  loadChamados();
}

function renderAnexosDashboard(ch) {
  let wrapper = document.getElementById('anexos-dashboard');
  if (!wrapper) {
    wrapper = document.createElement('div');
    wrapper.id = 'anexos-dashboard';
    wrapper.style.cssText = 'padding: 0 0.5rem 0.75rem; margin-bottom:0.75rem;';
    const timeline = document.getElementById('timeline-atendimentos');
    timeline.parentNode.insertBefore(wrapper, timeline);
  }
  const anexos = ch.anexos || [];
  const imagens = anexos.filter(a => a.preview_url);
  const arquivos = anexos.filter(a => !a.preview_url);

  wrapper.innerHTML = `
    <h4 class="anexos-dash-title">Anexos ${anexos.length ? `(${anexos.length})` : ''}</h4>

    ${imagens.length ? `
      <div class="thumbs-grid-dash">
        ${imagens.map(a => `
          <div class="thumb-card-dash">
            <div class="thumb-img-dash" style="background-image:url('${escapeHtml(a.preview_url)}')"
                 data-url="${escapeHtml(a.preview_url)}" data-legenda="${escapeHtml(a.nome_original)}"
                 onclick="abrirLightboxDashFromCard(this)"></div>
            <div class="thumb-info-dash">
              <span title="${escapeHtml(a.nome_original)}">${escapeHtml(a.nome_original)}</span>
              <div class="thumb-actions-dash">
                <small>${formatarTamanhoDash(a.tamanho_bytes)} · ${escapeHtml(a.enviado_por_nome || '')}</small>
                <button class="btn btn-danger" onclick="removerAnexoDashboard(${ch.id}, ${a.id})">×</button>
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    ` : ''}

    ${arquivos.length ? `
      <ul class="anexos-dash-list">
        ${arquivos.map(a => `
          <li>
            <span class="anexo-nome" title="${escapeHtml(a.nome_original)}">📎 ${escapeHtml(a.nome_original)}</span>
            <span class="anexo-meta">${formatarTamanhoDash(a.tamanho_bytes)} · ${escapeHtml(a.enviado_por_nome || '')}</span>
            <button class="btn btn-edit" onclick="baixarAnexoDashboard(${ch.id}, ${a.id})">Baixar</button>
            <button class="btn btn-danger" onclick="removerAnexoDashboard(${ch.id}, ${a.id})">×</button>
          </li>
        `).join('')}
      </ul>
    ` : ''}

    ${anexos.length === 0 ? '<p class="anexos-dash-vazio">Nenhum anexo.</p>' : ''}

    <label class="anexos-dash-upload" id="btn-upload-dash">
      <span class="btn-upload-texto">+ Enviar anexo</span>
      <input type="file" id="upload-anexo-dash" multiple hidden accept="${ACCEPT_ANEXO}" onchange="enviarAnexoDashboard(${ch.id}, this)">
    </label>
    <small class="anexos-dash-hint">${DICA_ANEXO}</small>
  `;
}

// Wrapper que pega url+legenda dos data-attributes; evita XSS via onclick com strings.
function abrirLightboxDashFromCard(el) {
  abrirLightboxDash(el.dataset.url, el.dataset.legenda);
}

function abrirLightboxDash(url, legenda) {
  let lb = document.getElementById('lightbox-dash');
  if (!lb) {
    lb = document.createElement('div');
    lb.id = 'lightbox-dash';
    lb.className = 'lightbox-dash';
    lb.onclick = () => lb.classList.remove('show');
    document.body.appendChild(lb);
  }
  // Constrói o conteúdo via DOM API (textContent/setAttribute escapam por padrão).
  lb.innerHTML = '';
  const btnFechar = document.createElement('button');
  btnFechar.className = 'lightbox-dash-fechar';
  btnFechar.innerHTML = '&times;';
  btnFechar.onclick = (e) => { e.stopPropagation(); lb.classList.remove('show'); };
  const img = document.createElement('img');
  img.className = 'lightbox-dash-img';
  img.src = url;
  img.alt = legenda || '';
  img.onclick = (e) => e.stopPropagation();
  const cap = document.createElement('div');
  cap.className = 'lightbox-dash-legenda';
  cap.textContent = legenda || '';
  lb.appendChild(btnFechar);
  lb.appendChild(img);
  lb.appendChild(cap);
  lb.classList.add('show');
}

function formatarTamanhoDash(bytes) {
  if (!bytes) return '';
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

// ===== ANEXOS: regras comuns ao detalhe e ao Novo Chamado (mesmas do portal do cliente) =====
// Extensões aceitas. O servidor confere de novo (backend/services/tipos-anexo.js) e é ele quem decide;
// aqui é só para avisar na hora, antes de enviar.
const EXTENSOES_ANEXO = ['png', 'jpg', 'jpeg', 'jfif', 'gif', 'webp', 'bmp', 'svg', 'heic', 'heif', 'tif', 'tiff',
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'xlsm', 'ppt', 'pptx', 'txt', 'log', 'csv', 'md', 'json', 'xml',
  'msg', 'eml', 'zip', 'rar', '7z'];
const ACCEPT_ANEXO = EXTENSOES_ANEXO.map(e => '.' + e).join(',');
const ANEXO_MAX_BYTES = 10 * 1024 * 1024;
const DICA_ANEXO = 'Imagens (inclusive HEIC), PDF, Office, XML, TXT/LOG, MSG/EML e ZIP · até 10 MB cada';

// Motivo para recusar o arquivo antes de enviar, ou null se estiver ok
function problemaNoArquivo(arq) {
  if (arq.size > ANEXO_MAX_BYTES) return 'tem mais de 10 MB';
  if (arq.size === 0) return 'está vazio (se estiver no OneDrive/Google Drive, baixe para o computador antes)';
  const m = /\.([a-z0-9]{1,5})$/i.exec(arq.name || '');
  if (m && !EXTENSOES_ANEXO.includes(m[1].toLowerCase())) return `é do tipo .${m[1].toLowerCase()}, que não é aceito`;
  return null;
}

// Envia UM arquivo ao chamado. Não mostra nada: devolve { ok } ou { ok: false, erro, sessaoExpirada }
async function enviarArquivoChamado(chamadoId, arquivo) {
  const fd = new FormData();
  fd.append('arquivo', arquivo);
  let r;
  try {
    r = await fetch(`${API_URL}/chamados/${chamadoId}/anexos`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` },
      body: fd
    });
  } catch {
    // Queda de conexão, ou o navegador não conseguiu ler o arquivo (ex.: arquivo só na nuvem do OneDrive)
    return { ok: false, erro: 'não foi possível enviar: a conexão caiu ou o arquivo não pôde ser lido. Confira e tente de novo.' };
  }
  if (r.status === 401) {
    return { ok: false, sessaoExpirada: true, erro: 'sua sessão expirou. Entre de novo e anexe pelo detalhe do chamado.' };
  }
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    return { ok: false, erro: e.erro || (r.status === 413 ? 'arquivo maior que 10 MB' : `o servidor recusou (erro ${r.status})`) };
  }
  return { ok: true };
}

// Anexo pelo detalhe do chamado: aceita vários arquivos, mostra "Enviando..." e avisa o que falhou
async function enviarAnexoDashboard(chamadoId, input) {
  const arquivos = Array.from(input.files || []);
  input.value = '';
  if (!arquivos.length) return;

  const falhas = [];
  const validos = [];
  for (const arq of arquivos) {
    const problema = problemaNoArquivo(arq);
    if (problema) falhas.push(`"${arq.name}" ${problema}.`);
    else validos.push(arq);
  }

  const label = document.getElementById('btn-upload-dash');
  const texto = label && label.querySelector('.btn-upload-texto');
  if (label) { label.classList.add('enviando'); input.disabled = true; }

  let enviados = 0;
  let sessaoExpirada = false;
  for (let i = 0; i < validos.length; i++) {
    if (texto) texto.textContent = validos.length > 1 ? `Enviando ${i + 1} de ${validos.length}...` : 'Enviando...';
    const r = await enviarArquivoChamado(chamadoId, validos[i]);
    if (r.ok) { enviados++; continue; }
    falhas.push(`"${validos[i].name}": ${r.erro}`);
    if (r.sessaoExpirada) { sessaoExpirada = true; break; }
  }

  if (label) { label.classList.remove('enviando'); input.disabled = false; }
  if (texto) texto.textContent = '+ Enviar anexo';

  if (falhas.length) {
    const cabecalho = enviados ? `${enviados} anexo(s) enviado(s), mas estes não foram:` : 'Não foi possível anexar:';
    alert(`${cabecalho}\n\n${falhas.join('\n')}`);
  }
  if (sessaoExpirada) { logout(); return; }
  if (enviados) await abrirDetalheChamado(chamadoId);
}

async function baixarAnexoDashboard(chamadoId, anexoId) {
  const res = await apiFetch(`${API_URL}/chamados/${chamadoId}/anexos/${anexoId}/download`);
  if (!res || !res.ok) { alert('Erro ao baixar.'); return; }
  const data = await res.json();
  window.open(data.url, '_blank');
}

async function removerAnexoDashboard(chamadoId, anexoId) {
  if (!confirm('Remover este anexo?')) return;
  const res = await apiFetch(`${API_URL}/chamados/${chamadoId}/anexos/${anexoId}`, { method: 'DELETE' });
  if (!res || !res.ok) { const e = res ? await res.json() : {}; alert(e.erro || 'Erro ao remover.'); return; }
  await abrirDetalheChamado(chamadoId);
}

function badgeSlaInlineDetalhe(sla) {
  if (!sla) return '';
  if (sla.sla_status === 'estourado') return '<span style="color:#ef4444; font-weight:600">⏱ Estourado</span>';
  const h = Math.max(0, Math.floor(sla.restante_minutos / 60));
  const cor = sla.sla_status === 'alerta' ? '#f59e0b' : '#10b981';
  return `<span style="color:${cor}; font-weight:600">⏱ ${h}h restantes</span>`;
}

function renderTimeline(atendimentos) {
  const container = document.getElementById('timeline-atendimentos');
  if (!atendimentos.length) {
    container.innerHTML = '<p style="color:#94a3b8; font-size:0.9rem; text-align:center; padding:1rem 0;">Nenhum atendimento registrado ainda.</p>';
    return;
  }

  container.innerHTML = atendimentos.map(a => `
    <div class="timeline-item">
      <div class="timeline-badge badge-tipo-${escapeHtml(a.tipo)}"></div>
      <div class="timeline-content">
        <div class="timeline-header">
          <span class="timeline-tipo">${badgeTipoAtendimento(a.tipo)}</span>
          ${a.status_novo ? `<span class="timeline-transicao">${escapeHtml(ROTULO_STATUS_ATEND[a.status_anterior] || a.status_anterior || '')} → ${escapeHtml(ROTULO_STATUS_ATEND[a.status_novo] || a.status_novo)}</span>` : ''}
          <span class="timeline-meta">${escapeHtml(a.usuario_nome || 'Sistema')} — ${formatDataHora(a.data_atendimento)}</span>
          ${a.tempo_gasto_minutos > 0 ? `<span style="color:#94a3b8; font-size:0.78rem">⏱ ${a.tempo_gasto_minutos}min</span>` : ''}
        </div>
        <div class="timeline-desc">${escapeHtml(a.descricao)}</div>
      </div>
    </div>
  `).join('');
}

// v10.2: Registrar Atendimento com um campo só (Ação). Comentário exige descrição e mantém o status; os demais
// itens mudam o status, com descrição opcional. Uma chamada só ao servidor (POST /chamados/:id/atendimento),
// que grava tudo numa transação e manda no máximo um e-mail (só ao solicitante).
// Se o chamado ficou resolvido/fechado, o pop-up fecha e volta para a listagem.
const ROTULO_STATUS_ATEND = { aberto: 'Aberto', em_andamento: 'Em andamento', aguardando_cliente: 'Aguardando cliente',
  resolvido: 'Resolvido', fechado: 'Fechado' };

async function salvarAtendimento() {
  const form = document.getElementById('form-atendimento');
  const chamadoId = parseInt(form.chamado_id.value);
  const dados = {
    acao: form.acao.value,
    descricao: form.descricao.value.trim(),
    tempo_gasto_minutos: parseInt(form.tempo_gasto_minutos.value) || 0
  };
  if (dados.acao === 'comentario' && !dados.descricao) {
    alert('Escreva a descrição do comentário (ou escolha uma ação que mude o status).');
    form.descricao.focus();
    return;
  }
  if (dados.acao !== 'comentario' && dados.acao === form.dataset.statusAtual && !dados.descricao) {
    alert(`O chamado já está como ${ROTULO_STATUS_ATEND[dados.acao]}.`);
    return;
  }

  try {
    const res = await apiFetch(`${API_URL}/chamados/${chamadoId}/atendimento`, { method: 'POST', body: JSON.stringify(dados) });
    if (!res) return;
    const r = await res.json().catch(() => ({}));
    if (!res.ok) { alert(r.erro || 'Erro ao registrar o atendimento.'); return; }
    const statusFinal = r.chamado?.status || form.dataset.statusAtual;

    loadChamados();
    loadDashboard();
    if (statusFinal === 'resolvido' || statusFinal === 'fechado') {
      closeModal(document.getElementById('modal-detalhe-chamado'));
      return;
    }
    // Recarregar o detalhe do chamado
    await abrirDetalheChamado(chamadoId);
  } catch (err) {
    alert('Erro: ' + err.message);
  }
}

// ===== TRANSAÇÕES =====
let _transacoesFiltroPadraoAplicado = false;

async function loadTransacoes() {
  const tbody = document.getElementById('transacoes-tbody');
  if (tbody && _transacoesCache.length === 0) tbody.innerHTML = skeletonRows(6);
  await Promise.all([
    (async () => {
      const res = await apiFetch(`${API_URL}/transacoes`);
      if (!res) return;
      const dados = await res.json();
      _transacoesCache = dados.transacoes || [];
    })(),
    fetchCategoriasTransCache()
  ]);
  popularSelectsTransacoes(_transacoesCache);
  popularSelectAnoTransacoes(_transacoesCache);

  // Na primeira abertura da tela, pré-seleciona mês/ano atual.
  if (!_transacoesFiltroPadraoAplicado) {
    aplicarFiltroMesAtualTransacoes();
    _transacoesFiltroPadraoAplicado = true;
  }

  renderTransacoes();
}

function aplicarFiltroMesAtualTransacoes() {
  const hoje = new Date();
  const mes = hoje.getMonth() + 1;
  const ano = hoje.getFullYear();
  const selMes = document.getElementById('filtro-transacoes-mes');
  const selAno = document.getElementById('filtro-transacoes-ano');
  if (selMes) selMes.value = String(mes);
  if (selAno) {
    // garante que o ano corrente existe como opção
    if (!Array.from(selAno.options).some(o => o.value === String(ano))) {
      const op = document.createElement('option');
      op.value = String(ano); op.textContent = String(ano);
      selAno.appendChild(op);
    }
    selAno.value = String(ano);
  }
  sincronizarDatasComMesAno();
}

function popularSelectAnoTransacoes(lista) {
  const sel = document.getElementById('filtro-transacoes-ano');
  if (!sel) return;
  const anos = [...new Set(lista.map(t => t.data ? new Date(t.data).getFullYear() : null).filter(Boolean))]
    .sort((a, b) => b - a);
  const anoAtual = new Date().getFullYear();
  if (!anos.includes(anoAtual)) anos.unshift(anoAtual);

  const atual = sel.value;
  sel.innerHTML = '<option value="">Ano — todos</option>' +
    anos.map(a => `<option value="${a}">${a}</option>`).join('');
  if (atual && anos.map(String).includes(atual)) sel.value = atual;
}

function sincronizarDatasComMesAno() {
  const mes = document.getElementById('filtro-transacoes-mes')?.value || '';
  const ano = document.getElementById('filtro-transacoes-ano')?.value || '';
  const elDe = document.getElementById('filtro-transacoes-data-de');
  const elAte = document.getElementById('filtro-transacoes-data-ate');
  if (!elDe || !elAte) return;

  if (!mes && !ano) {
    elDe.value = '';
    elAte.value = '';
    return;
  }
  const anoNum = ano ? parseInt(ano, 10) : new Date().getFullYear();
  if (mes) {
    const mesNum = parseInt(mes, 10);
    const inicio = new Date(anoNum, mesNum - 1, 1);
    const fim = new Date(anoNum, mesNum, 0); // último dia do mês
    elDe.value = isoLocal(inicio);
    elAte.value = isoLocal(fim);
  } else {
    // Ano inteiro
    elDe.value = `${anoNum}-01-01`;
    elAte.value = `${anoNum}-12-31`;
  }
}

function onFiltroMesAnoChange() {
  sincronizarDatasComMesAno();
  renderTransacoes();
}

async function fetchCategoriasTransCache() {
  const res = await apiFetch(`${API_URL}/categorias-transacao`);
  if (!res) return;
  _categoriasTransCache = await res.json();
}

function popularSelectsTransacoes(lista) {
  // Filtro de categoria: usa cadastro (mais confiável que extrair das transações).
  const fonteFiltro = _categoriasTransCache.length
    ? _categoriasTransCache.filter(c => c.ativo).map(c => c.nome)
    : lista.map(t => t.categoria).filter(Boolean);
  const categoriasFiltro = [...new Set(fonteFiltro)].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  preencherSelectOptions('filtro-transacoes-categoria', categoriasFiltro);
}

// Popula o select de categoria do modal de transação conforme o tipo selecionado.
function popularSelectCategoriaTransacao(tipo, valorAtual) {
  const sel = document.getElementById('select-categoria-transacao');
  if (!sel) return;
  if (!tipo) {
    sel.innerHTML = '<option value="">Selecione o tipo primeiro...</option>';
    sel.disabled = true;
    return;
  }
  sel.disabled = false;
  const cats = _categoriasTransCache
    .filter(c => c.tipo === tipo && c.ativo)
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  if (!cats.length) {
    sel.innerHTML = '<option value="">Nenhuma categoria cadastrada para este tipo</option>';
    return;
  }
  sel.innerHTML = '<option value="">Selecione...</option>' +
    cats.map(c => `<option value="${escapeHtml(c.nome)}"${c.nome === valorAtual ? ' selected' : ''}>${escapeHtml(c.nome)}</option>`).join('');
}

function renderTransacoes() {
  const tbody = document.getElementById('transacoes-tbody');

  const busca = (document.getElementById('filtro-transacoes-busca')?.value || '').trim().toLowerCase();
  const tipo = document.getElementById('filtro-transacoes-tipo')?.value || '';
  const categoria = document.getElementById('filtro-transacoes-categoria')?.value || '';
  const dataDe = document.getElementById('filtro-transacoes-data-de')?.value || '';
  const dataAte = document.getElementById('filtro-transacoes-data-ate')?.value || '';
  const ordem = document.getElementById('filtro-transacoes-ordenar')?.value || 'data_desc';

  const dataDeMs = dataDe ? new Date(dataDe + 'T00:00:00').getTime() : null;
  const dataAteMs = dataAte ? new Date(dataAte + 'T23:59:59').getTime() : null;

  let lista = _transacoesCache.filter(t => {
    if (tipo && t.tipo !== tipo) return false;
    if (categoria && t.categoria !== categoria) return false;
    if (dataDeMs || dataAteMs) {
      const dms = t.data ? new Date(t.data).getTime() : 0;
      if (dataDeMs && dms < dataDeMs) return false;
      if (dataAteMs && dms > dataAteMs) return false;
    }
    if (busca) {
      const alvo = [t.categoria, t.descricao].filter(Boolean).join(' ').toLowerCase();
      if (!alvo.includes(busca)) return false;
    }
    return true;
  });

  // Ordenação
  switch (ordem) {
    case 'data_asc': lista.sort((a, b) => new Date(a.data || 0) - new Date(b.data || 0)); break;
    case 'valor_desc': lista.sort((a, b) => parseFloat(b.valor) - parseFloat(a.valor)); break;
    case 'valor_asc': lista.sort((a, b) => parseFloat(a.valor) - parseFloat(b.valor)); break;
    case 'categoria_asc': lista.sort((a, b) => (a.categoria || '').localeCompare(b.categoria || '', 'pt-BR')); break;
    case 'tipo': lista.sort((a, b) => (a.tipo || '').localeCompare(b.tipo || '') || (new Date(b.data || 0) - new Date(a.data || 0))); break;
    case 'data_desc':
    default: lista.sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0));
  }

  // Totais (sobre o filtro)
  let totEntradas = 0, totSaidas = 0, qtdEntradas = 0, qtdSaidas = 0;
  lista.forEach(t => {
    const v = parseFloat(t.valor) || 0;
    if (t.tipo === 'entrada') { totEntradas += v; qtdEntradas++; }
    else if (t.tipo === 'saída') { totSaidas += v; qtdSaidas++; }
  });
  const saldo = totEntradas - totSaidas;

  // Saldo em Caixa acumulado (toda a base, ignora filtros)
  let caixaEntradas = 0, caixaSaidas = 0;
  _transacoesCache.forEach(t => {
    const v = parseFloat(t.valor) || 0;
    if (t.tipo === 'entrada') caixaEntradas += v;
    else if (t.tipo === 'saída') caixaSaidas += v;
  });
  const saldoCaixa = caixaEntradas - caixaSaidas;

  const elCaixa = document.getElementById('totais-saldo-caixa');
  if (elCaixa) {
    elCaixa.textContent = formatMoeda(saldoCaixa);
    elCaixa.style.color = saldoCaixa < 0 ? '#ef4444' : (saldoCaixa > 0 ? '#10b981' : '');
  }

  const elEntradas = document.getElementById('totais-entradas');
  const elSaidas = document.getElementById('totais-saidas');
  const elSaldo = document.getElementById('totais-saldo');
  if (elEntradas) elEntradas.textContent = formatMoeda(totEntradas);
  if (elSaidas) elSaidas.textContent = formatMoeda(totSaidas);
  if (elSaldo) {
    elSaldo.textContent = formatMoeda(saldo);
    elSaldo.style.color = saldo < 0 ? '#ef4444' : (saldo > 0 ? '#10b981' : '');
  }
  const elQtdE = document.getElementById('totais-qtd-entradas');
  const elQtdS = document.getElementById('totais-qtd-saidas');
  const elQtdT = document.getElementById('totais-qtd-total');
  if (elQtdE) elQtdE.textContent = `${qtdEntradas} lançamento(s)`;
  if (elQtdS) elQtdS.textContent = `${qtdSaidas} lançamento(s)`;
  if (elQtdT) elQtdT.textContent = `${lista.length} de ${_transacoesCache.length} lançamento(s)`;

  if (!lista.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center">${_transacoesCache.length === 0 ? 'Nenhuma transação cadastrada' : 'Nenhuma transação para os filtros aplicados'}</td></tr>`;
    return;
  }

  tbody.innerHTML = lista.map(t => `
    <tr>
      <td data-label="Data">${formatData(t.data)}</td>
      <td data-label="Tipo"><span class="badge badge-${t.tipo === 'entrada' ? 'resolvido' : 'alta'}">${t.tipo === 'entrada' ? 'Entrada' : 'Saída'}</span></td>
      <td data-label="Categoria">
        ${escapeHtml(t.categoria)}
        ${auditMeta(t)}
      </td>
      <td data-label="Descrição">${escapeHtml(t.descricao || '-')}</td>
      <td data-label="Valor"><strong style="color:${t.tipo === 'entrada' ? '#10b981' : '#ef4444'}">${t.tipo === 'saída' ? '- ' : ''}${formatMoeda(t.valor)}</strong></td>
      <td data-label="Ações" class="td-acoes">
        <button class="btn btn-icon btn-edit" title="Editar" aria-label="Editar" onclick="editarTransacao(${t.id})">${iconSVG('edit')}</button>
        <button class="btn btn-icon btn-danger" title="Deletar" aria-label="Deletar" onclick="deletarTransacao(${t.id})">${iconSVG('trash')}</button>
      </td>
    </tr>
  `).join('');
}

let _filtroTransacoesTimer = null;
function onFiltroTransacoesChange(debounce = false) {
  if (debounce) {
    clearTimeout(_filtroTransacoesTimer);
    _filtroTransacoesTimer = setTimeout(renderTransacoes, 250);
  } else {
    renderTransacoes();
  }
}

function limparFiltrosTransacoes() {
  ['filtro-transacoes-busca','filtro-transacoes-tipo','filtro-transacoes-categoria',
   'filtro-transacoes-data-de','filtro-transacoes-data-ate',
   'filtro-transacoes-mes','filtro-transacoes-ano'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  const ord = document.getElementById('filtro-transacoes-ordenar');
  if (ord) ord.value = 'data_desc';
  renderTransacoes();
}

async function editarTransacao(id) {
  const t = _transacoesCache.find(x => x.id === id);
  if (!t) { alert('Transação não encontrada.'); return; }

  if (!_categoriasTransCache.length) await fetchCategoriasTransCache();

  transacaoEmEdicao = id;
  const form = document.getElementById('form-transacao');
  resetForm('#form-transacao');

  document.getElementById('modal-transacao-titulo').textContent = `Editar Transação #${id}`;
  document.getElementById('transacao-id').value = id;
  form.tipo.value = t.tipo || '';
  form.valor.value = t.valor != null ? parseFloat(t.valor) : '';
  form.descricao.value = t.descricao || '';
  if (form.data) form.data.value = t.data ? String(t.data).split('T')[0] : '';

  popularSelectCategoriaTransacao(t.tipo || '', t.categoria || '');
  resetRepetirTransacao(false); // esconde bloco repetir em modo edição

  const btn = document.getElementById('btn-salvar-transacao');
  if (btn) btn.textContent = 'Salvar Alterações';

  showModal('#modal-transacao');
}

function resetRepetirTransacao(visivel) {
  const bloco = document.getElementById('bloco-repetir-transacao');
  const check = document.getElementById('repetir-transacao-check');
  const opcoes = document.getElementById('repetir-transacao-opcoes');
  const periodicidade = document.getElementById('repetir-periodicidade');
  const dataFinal = document.getElementById('repetir-data-final');
  const preview = document.getElementById('repetir-preview');
  if (!bloco) return;
  bloco.style.display = visivel ? 'block' : 'none';
  if (check) check.checked = false;
  if (opcoes) opcoes.style.display = 'none';
  if (periodicidade) periodicidade.value = 'mensal';
  if (dataFinal) dataFinal.value = '';
  if (preview) preview.textContent = 'Defina a data final para ver a quantidade.';
}

function atualizarPreviewRepetir() {
  const preview = document.getElementById('repetir-preview');
  if (!preview) return;
  const check = document.getElementById('repetir-transacao-check');
  if (!check || !check.checked) return;

  const form = document.getElementById('form-transacao');
  const dataBase = form.data?.value || isoLocal();
  const periodicidade = document.getElementById('repetir-periodicidade').value;
  const dataFinalStr = document.getElementById('repetir-data-final').value;

  if (!dataFinalStr) {
    preview.textContent = 'Defina a data final para ver a quantidade.';
    return;
  }
  const base = new Date(dataBase + 'T00:00:00');
  const fim = new Date(dataFinalStr + 'T00:00:00');
  if (fim < base) {
    preview.textContent = '⚠ Data final é anterior à data inicial.';
    return;
  }

  let qtd = 0;
  if (periodicidade === 'diaria') {
    qtd = Math.floor((fim - base) / 86400000) + 1;
  } else {
    const diaOriginal = base.getDate();
    let i = 0;
    while (true) {
      const d = new Date(base.getFullYear(), base.getMonth() + i, 1);
      const ult = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(diaOriginal, ult));
      if (d > fim) break;
      qtd += 1;
      i += 1;
      if (i > 600) break;
    }
  }
  if (qtd > 600) {
    preview.textContent = `⚠ Geraria ${qtd} lançamentos — reduza o intervalo (máx 600).`;
  } else {
    preview.textContent = `Serão criados ${qtd} lançamento(s).`;
  }
}

async function salvarTransacao() {
  const form = document.getElementById('form-transacao');
  const dados = {
    tipo: form.tipo.value,
    valor: parseFloat(form.valor.value),
    categoria: form.categoria.value,
    descricao: form.descricao.value,
    data: form.data?.value || null
  };

  if (!transacaoEmEdicao) {
    const check = document.getElementById('repetir-transacao-check');
    if (check && check.checked) {
      const periodicidade = document.getElementById('repetir-periodicidade').value;
      const dataFinal = document.getElementById('repetir-data-final').value;
      if (!dataFinal) { alert('Informe a data final para a repetição.'); return; }
      dados.repetir = { periodicidade, data_final: dataFinal };
    }
  }

  try {
    const url = transacaoEmEdicao ? `${API_URL}/transacoes/${transacaoEmEdicao}` : `${API_URL}/transacoes`;
    const method = transacaoEmEdicao ? 'PUT' : 'POST';
    const res = await apiFetch(url, { method, body: JSON.stringify(dados) });
    if (!res) return;
    if (!res.ok) { const e = await res.json(); alert(e.erro || 'Erro ao salvar'); return; }
    const body = await res.json().catch(() => ({}));
    if (transacaoEmEdicao) {
      alert('Transação atualizada!');
    } else if (body.transacoes && body.transacoes.length > 1) {
      alert(`${body.transacoes.length} lançamentos criados!`);
    } else {
      alert('Transação criada!');
    }
    transacaoEmEdicao = null;
    closeModal(document.getElementById('modal-transacao'));
    loadTransacoes();
    loadDashboard();
  } catch (err) {
    alert('Erro: ' + err.message);
  }
}

async function deletarTransacao(id) {
  if (!confirm('Deseja deletar esta transação?')) return;
  const res = await apiFetch(`${API_URL}/transacoes/${id}`, { method: 'DELETE' });
  if (!res) return;
  alert('Transação deletada!');
  loadTransacoes();
  loadDashboard();
}

// ===== CATEGORIAS DE TRANSAÇÃO =====
async function loadCategoriasTransacao() {
  const tbody = document.getElementById('categorias-transacao-tbody');
  if (tbody && _categoriasTransCache.length === 0) tbody.innerHTML = skeletonRows(5);
  await fetchCategoriasTransCache();
  renderCategoriasTransacao();
}

function renderCategoriasTransacao() {
  const tbody = document.getElementById('categorias-transacao-tbody');
  if (!tbody) return;

  const busca = (document.getElementById('filtro-cat-trans-busca')?.value || '').trim().toLowerCase();
  const tipo = document.getElementById('filtro-cat-trans-tipo')?.value || '';
  const status = document.getElementById('filtro-cat-trans-status')?.value || '';

  let lista = _categoriasTransCache.filter(c => {
    if (tipo && c.tipo !== tipo) return false;
    if (status === 'ativo' && !c.ativo) return false;
    if (status === 'inativo' && c.ativo) return false;
    if (busca) {
      const alvo = [c.nome, c.descricao].filter(Boolean).join(' ').toLowerCase();
      if (!alvo.includes(busca)) return false;
    }
    return true;
  });

  if (!lista.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center">${_categoriasTransCache.length === 0 ? 'Nenhuma categoria cadastrada' : 'Nenhuma categoria para os filtros aplicados'}</td></tr>`;
    return;
  }

  tbody.innerHTML = lista.map(c => `
    <tr>
      <td data-label="Nome"><strong>${escapeHtml(c.nome)}</strong>${auditMeta(c)}</td>
      <td data-label="Tipo"><span class="badge badge-${c.tipo === 'entrada' ? 'resolvido' : 'alta'}">${c.tipo === 'entrada' ? 'Entrada' : 'Saída'}</span></td>
      <td data-label="Descrição">${escapeHtml(c.descricao || '-')}</td>
      <td data-label="Uso">${c.total_uso || 0} transação(ões)</td>
      <td data-label="Status">${c.ativo ? '<span class="badge badge-resolvido">Ativa</span>' : '<span class="badge badge-baixa">Inativa</span>'}</td>
      <td data-label="Ações" class="td-acoes">
        <button class="btn btn-icon btn-edit" title="Editar" aria-label="Editar" onclick="editarCategoriaTransacao(${c.id})">${iconSVG('edit')}</button>
        <button class="btn btn-icon btn-danger" title="Excluir" aria-label="Excluir" onclick="deletarCategoriaTransacao(${c.id})">${iconSVG('trash')}</button>
      </td>
    </tr>
  `).join('');
}

let _filtroCatTransTimer = null;
function onFiltroCategoriasTransChange(debounce = false) {
  if (debounce) {
    clearTimeout(_filtroCatTransTimer);
    _filtroCatTransTimer = setTimeout(renderCategoriasTransacao, 250);
  } else {
    renderCategoriasTransacao();
  }
}

function limparFiltrosCategoriasTrans() {
  ['filtro-cat-trans-busca', 'filtro-cat-trans-tipo', 'filtro-cat-trans-status'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  renderCategoriasTransacao();
}

async function editarCategoriaTransacao(id) {
  const c = _categoriasTransCache.find(x => x.id === id);
  if (!c) { alert('Categoria não encontrada.'); return; }

  categoriaTransEmEdicao = id;
  const form = document.getElementById('form-categoria-transacao');
  resetForm('#form-categoria-transacao');

  document.getElementById('modal-categoria-transacao-titulo').textContent = `Editar Categoria #${id}`;
  document.getElementById('categoria-transacao-id').value = id;
  form.nome.value = c.nome || '';
  form.tipo.value = c.tipo || '';
  form.descricao.value = c.descricao || '';
  document.getElementById('cat-trans-ativo').checked = !!c.ativo;
  document.getElementById('categoria-trans-ativo-group').style.display = '';

  const btn = document.getElementById('btn-salvar-categoria-trans');
  if (btn) btn.textContent = 'Salvar Alterações';

  showModal('#modal-categoria-transacao');
}

async function salvarCategoriaTransacao() {
  const form = document.getElementById('form-categoria-transacao');
  const dados = {
    nome: form.nome.value.trim(),
    tipo: form.tipo.value,
    descricao: form.descricao.value
  };
  if (categoriaTransEmEdicao) {
    dados.ativo = document.getElementById('cat-trans-ativo').checked;
  }

  try {
    const url = categoriaTransEmEdicao
      ? `${API_URL}/categorias-transacao/${categoriaTransEmEdicao}`
      : `${API_URL}/categorias-transacao`;
    const method = categoriaTransEmEdicao ? 'PUT' : 'POST';
    const res = await apiFetch(url, { method, body: JSON.stringify(dados) });
    if (!res) return;
    if (!res.ok) {
      const e = await res.json();
      alert(e.erro || 'Erro ao salvar categoria');
      return;
    }
    alert(categoriaTransEmEdicao ? 'Categoria atualizada!' : 'Categoria criada!');
    categoriaTransEmEdicao = null;
    closeModal(document.getElementById('modal-categoria-transacao'));
    await loadCategoriasTransacao();
  } catch (err) {
    alert('Erro: ' + err.message);
  }
}

async function deletarCategoriaTransacao(id) {
  const c = _categoriasTransCache.find(x => x.id === id);
  if (!c) return;
  const aviso = c.total_uso > 0
    ? `Esta categoria é usada em ${c.total_uso} transação(ões). Em vez de excluir, ela será desativada (transações antigas mantêm a categoria). Continuar?`
    : 'Deseja excluir esta categoria?';
  if (!confirm(aviso)) return;

  const res = await apiFetch(`${API_URL}/categorias-transacao/${id}`, { method: 'DELETE' });
  if (!res) return;
  if (!res.ok) {
    const e = await res.json();
    alert(e.erro || 'Erro ao excluir categoria');
    return;
  }
  const data = await res.json();
  alert(data.mensagem || 'Categoria excluída!');
  await loadCategoriasTransacao();
}

// ===== USUÁRIOS =====
async function preencherSelectClientesUsuario() {
  const res = await apiFetch(`${API_URL}/clientes`);
  if (!res) return;
  const lista = await res.json();
  const sel = document.getElementById('select-cliente-usuario');
  sel.innerHTML = '<option value="">Selecione o cliente...</option>' +
    lista.map(c => `<option value="${c.id}">${c.razao_social || c.nome}</option>`).join('');
}

function toggleClienteSelect() {
  const tipo = document.querySelector('#form-usuario [name="tipo"]').value;
  const campo = document.getElementById('campo-cliente-usuario');
  const sel = document.getElementById('select-cliente-usuario');
  if (tipo === 'cliente') {
    campo.style.display = 'block';
    sel.required = true;
  } else {
    campo.style.display = 'none';
    sel.required = false;
  }
}

async function loadUsuarios() {
  const tbody = document.getElementById('usuarios-tbody');
  if (tbody && _usuariosCache.length === 0) tbody.innerHTML = skeletonRows(6);
  const res = await apiFetch(`${API_URL}/usuarios`);
  if (!res) return;
  _usuariosCache = await res.json();
  popularSelectsUsuarios(_usuariosCache);
  renderUsuarios();
}

function popularSelectsUsuarios(lista) {
  const clientes = [...new Map(lista
    .filter(u => u.cliente_id && u.cliente_nome)
    .map(u => [u.cliente_id, u.cliente_nome])
  ).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'pt-BR'));

  const sel = document.getElementById('filtro-usuarios-cliente');
  if (!sel) return;
  const atual = sel.value;
  sel.innerHTML = '<option value="">Todos os vínculos</option><option value="sem_vinculo">Sem vínculo</option>' +
    clientes.map(([id, nome]) => `<option value="${id}">${escapeHtml(nome)}</option>`).join('');
  if (atual) sel.value = atual;
}

function renderUsuarios() {
  const tbody = document.getElementById('usuarios-tbody');
  const contador = document.getElementById('filtro-usuarios-contador');

  const busca = (document.getElementById('filtro-usuarios-busca')?.value || '').trim().toLowerCase();
  const perfil = document.getElementById('filtro-usuarios-perfil')?.value || '';
  const status = document.getElementById('filtro-usuarios-status')?.value || '';
  const cliente = document.getElementById('filtro-usuarios-cliente')?.value || '';
  const ordem = document.getElementById('filtro-usuarios-ordenar')?.value || 'nome_asc';

  let lista = _usuariosCache.filter(u => {
    if (perfil && u.tipo !== perfil) return false;
    if (status === 'ativo' && u.ativo === false) return false;
    if (status === 'inativo' && u.ativo !== false) return false;
    if (cliente === 'sem_vinculo' && u.cliente_id) return false;
    if (cliente && cliente !== 'sem_vinculo' && String(u.cliente_id) !== String(cliente)) return false;
    if (busca) {
      const alvo = [u.nome, u.email, u.cliente_nome].filter(Boolean).join(' ').toLowerCase();
      if (!alvo.includes(busca)) return false;
    }
    return true;
  });

  switch (ordem) {
    case 'nome_desc': lista.sort((a, b) => (b.nome || '').localeCompare(a.nome || '', 'pt-BR')); break;
    case 'perfil': lista.sort((a, b) => (a.tipo || '').localeCompare(b.tipo || '') || (a.nome || '').localeCompare(b.nome || '', 'pt-BR')); break;
    case 'recentes': lista.sort((a, b) => new Date(b.data_criacao || 0) - new Date(a.data_criacao || 0)); break;
    case 'nome_asc':
    default: lista.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'));
  }

  if (contador) contador.textContent = `${lista.length} de ${_usuariosCache.length}`;

  if (!lista.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center">${_usuariosCache.length === 0 ? 'Nenhum usuário cadastrado' : 'Nenhum usuário para os filtros aplicados'}</td></tr>`;
    return;
  }

  const tipoLabel = {
    admin_sistema: { label: 'Admin Sistema', color: '#ef4444' },
    admin_empresa: { label: 'Administrador', color: '#0d6efd' },
    tecnico:       { label: 'Técnico',        color: '#f59e0b' },
    cliente:       { label: 'Cliente',         color: '#10b981' }
  };

  tbody.innerHTML = lista.map(u => {
    const t = tipoLabel[u.tipo] || { label: escapeHtml(u.tipo), color: '#64748b' };
    const ehVoce = u.id === usuario?.id;
    return `
      <tr>
        <td data-label="Nome"><a href="#" class="link-ficha" onclick="event.preventDefault(); abrirFichaUsuario(${u.id})"><strong>${escapeHtml(u.nome)}</strong></a>${ehVoce ? ' <small style="color:#94a3b8">(você)</small>' : ''}</td>
        <td data-label="Email">${escapeHtml(u.email)}</td>
        <td data-label="Perfil"><span style="background:${t.color}20;color:${t.color};padding:2px 8px;border-radius:20px;font-size:0.78rem;font-weight:600">${t.label}</span></td>
        <td data-label="Vinculado a">${escapeHtml(u.cliente_nome || '') || (u.tipo === 'cliente' ? '<span style="color:#ef4444">⚠ sem vínculo</span>' : '—')}</td>
        <td data-label="Status">${u.ativo !== false
          ? '<span style="background:#10b98120;color:#10b981;padding:2px 8px;border-radius:20px;font-size:0.78rem;font-weight:600">Ativo</span>'
          : '<span style="background:#ef444420;color:#ef4444;padding:2px 8px;border-radius:20px;font-size:0.78rem;font-weight:600">Inativo</span>'
        }</td>
        <td data-label="Ações" class="td-acoes">
          <button class="btn btn-icon" title="Ver ficha (dados, cursos e chamados)" aria-label="Ver ficha" onclick="abrirFichaUsuario(${u.id})">${iconSVG('eye')}</button>
          ${ehVoce || u.ativo === false ? '' : `<button class="btn btn-icon" title="Simular acesso (ver o sistema como este usuário)" aria-label="Simular acesso" onclick="simularAcessoUsuario(${u.id})">${iconSVG('login')}</button>`}
          <button class="btn btn-icon btn-edit" title="Editar" aria-label="Editar" onclick="abrirEditarUsuario(${u.id}, '${u.nome.replace(/'/g, "\\'")}', '${u.email}', '${u.tipo}', ${u.cliente_id || 'null'})">${iconSVG('edit')}</button>
          <button class="btn btn-icon btn-edit" title="Redefinir senha" aria-label="Redefinir senha" onclick="abrirResetSenha(${u.id}, '${u.nome.replace(/'/g, "\\'")}')">${iconSVG('key')}</button>
          ${u.ativo !== false
            ? `<button class="btn btn-icon btn-danger" title="${ehVoce ? 'Não pode desativar a si mesmo' : 'Desativar'}" aria-label="Desativar" onclick="desativarUsuario(${u.id})"${ehVoce ? ' disabled' : ''}>${iconSVG('ban')}</button>`
            : `<button class="btn btn-icon btn-edit" title="Reativar" aria-label="Reativar" onclick="reativarUsuario(${u.id})">${iconSVG('check')}</button>`
          }
          ${ehVoce || u.ativo === false ? '' : `<button class="btn btn-icon btn-edit" title="Enviar link para criar senha (convite)" aria-label="Enviar link para criar senha" onclick="enviarLinkSenhaUsuario(${u.id})">${iconSVG('mail')}</button>`}
          ${ehVoce ? '' : `<button class="btn btn-icon btn-danger" title="Excluir definitivamente" aria-label="Excluir definitivamente" onclick="excluirUsuario(${u.id})">${iconSVG('trash')}</button>`}
        </td>
      </tr>
    `;
  }).join('');
}

// Simulador de acesso: entra como o usuário (só visualização) e volta pela faixa "Voltar ao meu acesso" (simulacao.js)
async function simularAcessoUsuario(id) {
  const u = _usuariosCache.find(x => x.id === id);
  if (!u || !window.MarshSimulacao) return;
  if (!confirm(`Simular o acesso de ${u.nome}?\n\nVocê vai ver o sistema exatamente como essa pessoa vê, por até 1 hora, só para visualizar (nada pode ser alterado). Para sair, use "Voltar ao meu acesso".`)) return;
  const res = await apiFetch(`${API_URL}/usuarios/${id}/simular`, { method: 'POST' });
  if (!res) return;
  const data = await res.json();
  if (!res.ok) { alert(data.erro || 'Não foi possível simular o acesso.'); return; }
  window.MarshSimulacao.iniciar(data.token, data.usuario);
}

let _filtroUsuariosTimer = null;
function onFiltroUsuariosChange(debounce = false) {
  if (debounce) {
    clearTimeout(_filtroUsuariosTimer);
    _filtroUsuariosTimer = setTimeout(renderUsuarios, 250);
  } else {
    renderUsuarios();
  }
}

async function abrirEditarUsuario(id, nome, email, tipo, cliente_id) {
  usuarioEmEdicao = { id };
  resetForm('#form-usuario');
  document.getElementById('modal-usuario-titulo').textContent = 'Editar Usuário';

  // Senha não obrigatória na edição (troca de senha: botão de chave ou "enviar link" na lista)
  document.getElementById('campo-senha-usuario').style.display = 'none';
  document.getElementById('campo-convite-usuario').style.display = 'none';
  document.querySelector('#form-usuario [name="senha"]').required = false;

  await preencherSelectClientesUsuario();

  document.querySelector('#form-usuario [name="nome"]').value = nome;
  document.querySelector('#form-usuario [name="email"]').value = email;
  document.querySelector('#form-usuario [name="email"]').disabled = true;
  document.querySelector('#form-usuario [name="tipo"]').value = tipo;

  toggleClienteSelect();

  if (cliente_id) {
    document.getElementById('select-cliente-usuario').value = cliente_id;
  }

  showModal('#modal-usuario');
}

async function salvarUsuario() {
  const form = document.getElementById('form-usuario');
  const emailField = document.querySelector('#form-usuario [name="email"]');

  const dados = {
    nome: form.nome.value,
    tipo: form.tipo.value,
    cliente_id: form.cliente_id?.value || null
  };

  try {
    let res;
    if (usuarioEmEdicao) {
      // Edição — PUT
      res = await apiFetch(`${API_URL}/usuarios/${usuarioEmEdicao.id}`, {
        method: 'PUT',
        body: JSON.stringify(dados)
      });
    } else {
      // Criação — POST
      dados.email = emailField.value;
      dados.enviar_convite = form.enviar_convite.checked;
      if (!dados.enviar_convite) dados.senha = form.senha.value;
      res = await apiFetch(`${API_URL}/usuarios`, {
        method: 'POST',
        body: JSON.stringify(dados)
      });
    }

    if (!res) return;

    if (!res.ok) {
      const err = await res.json();
      alert(err.erro || 'Erro ao salvar usuário');
      return;
    }

    const r = await res.json();
    alert(usuarioEmEdicao ? 'Usuário atualizado!' : (r.mensagem || 'Usuário criado!'));
    emailField.disabled = false;
    closeModal(document.getElementById('modal-usuario'));
    loadUsuarios();
  } catch (err) {
    alert('Erro: ' + err.message);
  }
}

function abrirResetSenha(id, nome) {
  document.getElementById('reset-usuario-id').value = id;
  document.getElementById('reset-usuario-nome').textContent = nome;
  document.querySelector('#form-reset-senha [name="nova_senha"]').value = '';
  showModal('#modal-reset-senha');
}

async function salvarResetSenha() {
  const id = document.getElementById('reset-usuario-id').value;
  const nova_senha = document.querySelector('#form-reset-senha [name="nova_senha"]').value;

  const res = await apiFetch(`${API_URL}/usuarios/${id}/senha`, {
    method: 'PUT',
    body: JSON.stringify({ nova_senha })
  });
  if (!res) return;

  if (!res.ok) { const e = await res.json(); alert(e.erro); return; }
  alert('Senha redefinida com sucesso!');
  closeModal(document.getElementById('modal-reset-senha'));
}

async function desativarUsuario(id) {
  if (!confirm('Deseja desativar este usuário? Ele perderá o acesso imediatamente.')) return;
  const res = await apiFetch(`${API_URL}/usuarios/${id}`, { method: 'DELETE' });
  if (!res) return;
  if (!res.ok) { const e = await res.json(); alert(e.erro); return; }
  loadUsuarios();
}

// Novo usuário: com convite, a senha some (o usuário cria pelo link); sem convite, a senha é obrigatória
function alternarConviteUsuario() {
  const convite = document.querySelector('#form-usuario [name="enviar_convite"]').checked;
  document.getElementById('campo-senha-usuario').style.display = convite ? 'none' : 'block';
  document.querySelector('#form-usuario [name="senha"]').required = !convite;
}

async function enviarLinkSenhaUsuario(id) {
  const u = _usuariosCache.find(x => x.id === id);
  if (!confirm(`Enviar para ${u ? u.email : 'o usuário'} um link para criar uma nova senha?\n\nO link vale 72 horas. A senha atual continua valendo até ele criar a nova.`)) return;
  const res = await apiFetch(`${API_URL}/usuarios/${id}/convite`, { method: 'POST' });
  if (!res) return;
  const r = await res.json();
  alert(r.mensagem || r.erro);
}

async function alterarMinhaSenha() {
  const form = document.getElementById('form-minha-senha');
  if (form.nova_senha.value !== form.confirma.value) { alert('As duas senhas novas não conferem.'); return; }
  const res = await apiFetch(`${API_URL}/usuarios/me/senha`, {
    method: 'PUT', body: JSON.stringify({ senha_atual: form.senha_atual.value, nova_senha: form.nova_senha.value })
  });
  if (!res) return;
  const r = await res.json();
  alert(r.mensagem || r.erro);
  if (res.ok) form.reset();
}

async function excluirUsuario(id) {
  const u = _usuariosCache.find(x => x.id === id);
  if (!confirm(`Excluir definitivamente "${u ? u.nome : ''}"?\n\nSe o usuário tiver histórico (chamados, comentários), ele não é apagado: fica desativado para preservar o histórico.`)) return;
  const res = await apiFetch(`${API_URL}/usuarios/${id}/definitivo`, { method: 'DELETE' });
  if (!res) return;
  const r = await res.json();
  alert(r.mensagem || r.erro);
  loadUsuarios();
}

async function reativarUsuario(id) {
  const res = await apiFetch(`${API_URL}/usuarios/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ ativo: true })
  });
  if (!res) return;
  if (!res.ok) { const e = await res.json(); alert(e.erro); return; }
  alert('Usuário reativado!');
  loadUsuarios();
}

// ===== MODO VISUALIZAÇÃO (ícone de olho nas listagens) =====
// Abre o próprio formulário de edição com tudo travado; "Editar" destrava sem fechar.
async function visualizarRegistro(editar, id, modalSel) {
  await editar(id);
  const modal = document.querySelector(modalSel);
  if (!modal || !modal.classList.contains('show')) return;
  modal.classList.add('modo-leitura');
  modal.querySelectorAll('form input, form select, form textarea').forEach(el => {
    if (!el.disabled) { el.disabled = true; el.dataset.leitura = '1'; }
  });
  const titulo = modal.querySelector('.modal-header h3');
  if (titulo) {
    titulo.dataset.tituloEdicao = titulo.textContent;
    titulo.textContent = titulo.textContent.replace(/^Editar\b/i, 'Visualizar');
  }
  const acoes = modal.querySelector('.form-actions');
  if (acoes && !acoes.querySelector('.btn-sair-leitura')) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-primary btn-sair-leitura';
    b.textContent = 'Editar';
    b.addEventListener('click', () => sairModoLeitura(modal));
    acoes.appendChild(b);
  }
}

function sairModoLeitura(modal) {
  if (!modal.classList.contains('modo-leitura')) return;
  modal.classList.remove('modo-leitura');
  modal.querySelectorAll('[data-leitura]').forEach(el => { el.disabled = false; delete el.dataset.leitura; });
  const titulo = modal.querySelector('.modal-header h3');
  if (titulo && titulo.dataset.tituloEdicao) { titulo.textContent = titulo.dataset.tituloEdicao; delete titulo.dataset.tituloEdicao; }
}

// ===== UTILITIES =====
function showModal(selector) {
  document.querySelector(selector).classList.add('show');
}

function closeModal(modal) {
  if (!modal) return;
  // Novo Chamado: não fecha durante o envio dos anexos; fechado com o chamado já criado (anexo que falhou),
  // limpa a janela e atualiza a lista para o chamado aparecer
  if (modal.id === 'modal-chamado') {
    if (enviandoAnexosDash) return;
    if (chamadoNovoCriadoDash) { limparEstadoNovoChamado(); loadChamados(); loadDashboard(); }
  }
  sairModoLeitura(modal);
  modal.classList.remove('show');
  // Editor aberto a partir da ficha do cliente: fechou ou salvou, a ficha volta (atualizada)
  if (window._fichaRetorno && modal.id !== 'modal-ficha-cliente') {
    setTimeout(() => {
      if (window._fichaRetorno && !document.querySelector('.modal.show')) abrirFichaCliente(window._fichaRetorno);
    }, 80);
  }
}

function resetForm(selector) {
  const f = document.querySelector(selector);
  if (f) f.reset();
}

// ===== ESCAPE HTML =====
// Aplica em qualquer dado user-controlled (titulo, descricao, nomes, anexos, etc)
// antes de injetar via innerHTML em template strings. Defesa contra XSS persistente.
function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatMoeda(valor) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valor || 0);
}

function formatData(val) {
  return diaBr(val);
}

function formatDataHora(val) {
  if (!val) return '-';
  return new Date(val).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: FUSO_BR });
}

function capitalize(str) {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

// Ícones Lucide (subset) — substitui emojis nos botões de ação.
// Stroke=currentColor para herdar a cor do botão. 16x16 com stroke 2.
const _ICONS = {
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M10.85 12.15 19 4"/><path d="m18 5 2 2"/><path d="m15 8 2 2"/>',
  ban: '<circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  login: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/>'
};
function iconSVG(name, size = 16) {
  const body = _ICONS[name];
  if (!body) return '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

/**
 * Gera linhas-fantasma para uma tabela enquanto a API responde.
 * @param {number} cols - quantas colunas (= colspan da tabela)
 * @param {number} rows - quantas linhas-fantasma (default 5)
 */
function skeletonRows(cols, rows = 5) {
  const padroes = ['sk-md', 'sk-lg', 'sk-sm', 'sk-pill', 'sk-md', 'sk-sm', 'sk-lg'];
  let html = '';
  for (let r = 0; r < rows; r++) {
    html += '<tr class="skeleton-row">';
    for (let c = 0; c < cols; c++) {
      const tipo = padroes[(r + c) % padroes.length];
      html += `<td><span class="skeleton-bar ${tipo}"></span></td>`;
    }
    html += '</tr>';
  }
  return html;
}

/**
 * Anima um contador numérico de 0 (ou valor atual) até o valor final.
 * Aceita inteiros ou strings tipo "R$ 1.234,56" — preserva o prefixo/sufixo.
 */
function animateCounter(el, valorFinal, opts = {}) {
  if (!el) return;
  const dur = opts.duration ?? 700;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.textContent = opts.formatter ? opts.formatter(valorFinal) : String(valorFinal);
    return;
  }
  el.classList.add('is-counting');
  const start = performance.now();
  const from = 0;
  const to = Number(valorFinal) || 0;
  function step(now) {
    const t = Math.min(1, (now - start) / dur);
    // easeOutCubic
    const eased = 1 - Math.pow(1 - t, 3);
    const v = from + (to - from) * eased;
    el.textContent = opts.formatter ? opts.formatter(v) : Math.round(v).toString();
    if (t < 1) requestAnimationFrame(step);
    else { el.classList.remove('is-counting'); el.textContent = opts.formatter ? opts.formatter(to) : String(to); }
  }
  requestAnimationFrame(step);
}

/**
 * Cola o efeito ripple em qualquer botão acionado por clique.
 * Coordenadas relativas ao botão alimentam --ripple-x/y no CSS.
 */
function _bindRipple() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-primary, .btn-login, .btn-edit:not(.btn-icon), .btn-danger:not(.btn-icon)');
    if (!btn || btn.disabled) return;
    const rect = btn.getBoundingClientRect();
    btn.style.setProperty('--ripple-x', `${e.clientX - rect.left}px`);
    btn.style.setProperty('--ripple-y', `${e.clientY - rect.top}px`);
    btn.classList.remove('is-rippling');
    void btn.offsetWidth; // força reflow para reiniciar animação
    btn.classList.add('is-rippling');
    setTimeout(() => btn.classList.remove('is-rippling'), 600);
  });
}
document.addEventListener('DOMContentLoaded', _bindRipple);

// Preenche um <select> de filtro mantendo a 1ª <option> (placeholder) e o valor atualmente selecionado.
function preencherSelectOptions(selectId, valores) {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  const placeholder = sel.querySelector('option:first-child');
  const placeholderHTML = placeholder ? placeholder.outerHTML : '';
  const atual = sel.value;
  sel.innerHTML = placeholderHTML + valores
    .map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
  if (atual && valores.includes(atual)) sel.value = atual;
}

// Validação de CPF/CNPJ no client-side (mesma lógica do services/validacao.js)
function _digits(s) { return String(s || '').replace(/\D/g, ''); }

function validarCPFFront(cpf) {
  const d = _digits(cpf);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  let s = 0;
  for (let i = 0; i < 9; i++) s += parseInt(d[i]) * (10 - i);
  let v = (s * 10) % 11; if (v === 10) v = 0;
  if (v !== parseInt(d[9])) return false;
  s = 0;
  for (let i = 0; i < 10; i++) s += parseInt(d[i]) * (11 - i);
  v = (s * 10) % 11; if (v === 10) v = 0;
  return v === parseInt(d[10]);
}

function validarCNPJFront(cnpj) {
  const d = _digits(cnpj);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const p1 = [5,4,3,2,9,8,7,6,5,4,3,2];
  let s = 0;
  for (let i = 0; i < 12; i++) s += parseInt(d[i]) * p1[i];
  let v = s % 11; v = v < 2 ? 0 : 11 - v;
  if (v !== parseInt(d[12])) return false;
  const p2 = [6, ...p1];
  s = 0;
  for (let i = 0; i < 13; i++) s += parseInt(d[i]) * p2[i];
  v = s % 11; v = v < 2 ? 0 : 11 - v;
  return v === parseInt(d[13]);
}

function validarDocumentoFront(doc) {
  const d = _digits(doc);
  if (d.length === 11) return validarCPFFront(d);
  if (d.length === 14) return validarCNPJFront(d);
  return false;
}

// Linha de auditoria: "Criado por X em DD/MM • Editado por Y em DD/MM"
// Aceita tanto criado_por_nome (clientes/fornecedores/etc) quanto aberto_por_nome (chamados).
function auditMeta(item) {
  if (!item) return '';
  const criadoPor = item.criado_por_nome || item.aberto_por_nome;
  const dataCriacao = item.data_criacao || item.data_abertura;
  const atualizadoPor = item.atualizado_por_nome;
  const dataAtualizacao = item.data_atualizacao;

  if (!criadoPor && !dataCriacao && !atualizadoPor && !dataAtualizacao) return '';

  const partes = [];
  if (criadoPor || dataCriacao) {
    let p = 'Criado';
    if (criadoPor) p += ` por ${criadoPor}`;
    if (dataCriacao) p += ` em ${formatData(dataCriacao)}`;
    partes.push(p);
  }
  if (atualizadoPor || dataAtualizacao) {
    let p = 'Editado';
    if (atualizadoPor) p += ` por ${atualizadoPor}`;
    if (dataAtualizacao) p += ` em ${formatData(dataAtualizacao)}`;
    partes.push(p);
  }

  const texto = partes.join(' • ');
  const tooltip = [
    criadoPor || dataCriacao ? `Criado${criadoPor ? ' por ' + criadoPor : ''}${dataCriacao ? ' em ' + formatDataHora(dataCriacao) : ''}` : '',
    atualizadoPor || dataAtualizacao ? `Última edição${atualizadoPor ? ' por ' + atualizadoPor : ''}${dataAtualizacao ? ' em ' + formatDataHora(dataAtualizacao) : ''}` : ''
  ].filter(Boolean).join('\n');

  // Escapa antes de injetar no innerHTML — nome do usuário pode conter HTML.
  return `<div class="audit-meta" title="${escapeHtml(tooltip)}">${escapeHtml(texto)}</div>`;
}

// ===== BADGES =====
function badgeStatus(status) {
  const map = {
    aberto: { label: 'Aberto', color: '#0d6efd' },
    em_andamento: { label: 'Em andamento', color: '#f59e0b' },
    aguardando_cliente: { label: 'Aguardando', color: '#8b5cf6' },
    resolvido: { label: 'Resolvido', color: '#10b981' },
    fechado: { label: 'Fechado', color: '#64748b' }
  };
  const s = map[status] || { label: status, color: '#64748b' };
  return `<span style="background:${s.color}20; color:${s.color}; padding:2px 8px; border-radius:20px; font-size:0.78rem; font-weight:600">${s.label}</span>`;
}

function badgePrioridade(prioridade) {
  const map = {
    critica: { label: 'Crítica', color: '#ef4444' },
    alta: { label: 'Alta', color: '#f97316' },
    media: { label: 'Média', color: '#f59e0b' },
    baixa: { label: 'Baixa', color: '#10b981' }
  };
  const p = map[prioridade] || { label: prioridade, color: '#64748b' };
  return `<span style="background:${p.color}20; color:${p.color}; padding:2px 8px; border-radius:20px; font-size:0.78rem; font-weight:600">${p.label}</span>`;
}

function badgeStatusGeral(status) {
  const color = status === 'ativo' ? '#10b981' : status === 'suspenso' ? '#f59e0b' : '#ef4444';
  return `<span style="background:${color}20; color:${color}; padding:2px 8px; border-radius:20px; font-size:0.78rem; font-weight:600">${capitalize(status || 'ativo')}</span>`;
}

function badgeStatusTec(status) {
  const color = status === 'ativa' ? '#10b981' : '#ef4444';
  return `<span style="background:${color}20; color:${color}; padding:2px 8px; border-radius:20px; font-size:0.78rem; font-weight:600">${capitalize(status || 'ativa')}</span>`;
}

function badgeTipoAtendimento(tipo) {
  const map = {
    comentario: { label: 'Comentário', color: '#64748b' },
    contato_cliente: { label: 'Contato c/ cliente', color: '#0d6efd' },
    escalamento: { label: 'Escalamento', color: '#f59e0b' },
    solucao: { label: 'Solução', color: '#10b981' },
    reabertura: { label: 'Reabertura', color: '#0d6efd' },
    aprovacao: { label: 'Aprovação do cliente', color: '#10b981' },
    recusa: { label: 'Recusa do cliente', color: '#ef4444' },
    fechamento: { label: 'Encerramento', color: '#10b981' },
    atualizacao: { label: 'Mudança de status', color: '#8b5cf6' },
    escalonamento: { label: 'Escalamento', color: '#f59e0b' } // gravado pela Ivy antes da v10.2
  };
  const t = map[tipo] || { label: escapeHtml(tipo), color: '#64748b' };
  return `<span style="background:${t.color}20; color:${t.color}; padding:2px 6px; border-radius:4px; font-size:0.78rem; font-weight:600">${t.label}</span>`;
}


// IIFE do Assistente de Voz movido para public/assistente-voz.js
