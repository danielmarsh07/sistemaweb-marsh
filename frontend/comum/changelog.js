// ─────────────────────────────────────────────────────────────────────
// Histórico de versões do Sistema Marsh
// ─────────────────────────────────────────────────────────────────────
//
// TODA atualização publicada (commit enviado ao GitHub → deploy no Render) DEVE
// adicionar uma nova entrada no TOPO deste array, no mesmo commit. A versão que
// aparece no menu, no login, em /api/saude e na página Sistema → Versões vem
// daqui: este é o único lugar para mexer. O teste testes/versoes.js confere as regras.
//
// Linguagem dos destaques: de usuário. O que MUDOU para quem usa, não como foi feito
// (evite rota, tabela, endpoint, refactor...).
//
// REGRA DE NUMERAÇÃO: o número depois do ponto vai de .0 a .9. NUNCA .10 ou mais:
// depois de v2.9 vem v3.0. Assim a ordem nunca fica ambígua (v2.10 < v2.2 como texto).
// Mudança grande (módulo novo, visual novo) pode pular para o próximo número inteiro.
//
// REGRA DE DATA: `data` é a data da publicação NO HORÁRIO DE BRASÍLIA. Entre 21h e
// 23h59 em Brasília o UTC já virou o dia seguinte; confira com
//   new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
//
// Este arquivo roda no navegador (window.MARSH_CHANGELOG) e no servidor (require).

(function (raiz) {
  const CHANGELOG = [
    { versao: 'v11.7', data: '2026-12-28', destaques: [
      'Novo produto no site: Monitor de Notas SAP, com página própria (notas-sap.html), link "Notas SAP" no menu e destaque na seção Soluções',
      'A página explica o aviso diário das notas fiscais e da Reforma Tributária que faltam aplicar no SAP do cliente, os planos Básico, Completo e Completo + aplicação, e abre o contato para o piloto'
    ] },
    { versao: 'v11.6', data: '2026-12-21', destaques: [
      'Usuário do cliente pode atender os chamados de ABAP e Fiori da própria empresa: o administrador marca as áreas na ficha do usuário (Cadastros → Usuários)',
      'Quem atende por área vê esses chamados no portal, comenta, muda o status e encerra, e o solicitante recebe o aviso por e-mail; os chamados funcionais e a aprovação de chamado de outra pessoa continuam fora',
      'Novo módulo Fiori nos chamados'
    ] },
    { versao: 'v11.5', data: '2026-12-18', destaques: [
      'Botão Atualizar dentro do chamado, no sistema e no portal, sem perder o texto que está sendo digitado',
      'O que a Ivy registra num chamado aparece na hora no chamado aberto, sem precisar sair e voltar'
    ] },
    { versao: 'v11.4', data: '2026-12-17', destaques: [
      'Chamado aberto pelo Conector só com o primeiro nome do solicitante (ex.: "Alexandre") agora é reconhecido como do usuário do cliente com esse nome, quando só houver um: entra na conta dele no filtro "Quem abriu" e os retornos chegam ao e-mail dele'
    ] },
    { versao: 'v11.3', data: '2026-12-17', destaques: [
      'Painel: botão "Fila do cliente" mostra todos os chamados em aberto do cliente escolhido na ordem de atendimento; o administrador da Marsh reordena arrastando a linha, pelas setas, levando ao topo ou digitando a posição',
      'A fila de prioridade é uma só para o cliente e a Marsh, e as duas telas mostram quem fez a última alteração e quando',
      'Portal: botão "Priorizar chamados" para o administrador da empresa, mais os atalhos levar ao topo e digitar a posição',
      'Se a fila mudou do outro lado enquanto você ordenava, a mudança não é gravada por cima: a lista recarrega para você conferir'
    ] },
    { versao: 'v11.2', data: '2026-12-15', destaques: [
      'Portal do cliente: o administrador da empresa define a fila de prioridade dos chamados em aberto, arrastando os cartões ou pelas setas (ordenação "Fila de prioridade da empresa")',
      'A posição na fila aparece para todos da empresa e, no painel da Marsh, junto da prioridade de cada chamado'
    ] },
    { versao: 'v11.1', data: '2026-12-14', destaques: [
      'Portal: o administrador da empresa abre a lista de chamados em "Todos da empresa", para acompanhar a equipe',
      'Portal: o Financeiro (faturas da empresa) não aparece mais para gestores; as faturas continuam chegando por e-mail',
      'Contratos do Conector: botão "Dar convite como aceito" na licença com convite pendente, para a licença valer na hora'
    ] },
    { versao: 'v11.0', data: '2026-12-14', destaques: [
      'Gerente da equipe pelo Conector SAP: o gestor do contrato ou administrador da empresa, pedindo "meus chamados, todos" ao Claude, acompanha os chamados de todas as licenças do contrato',
      'A lista de chamados do Conector passa a trazer quem abriu cada chamado'
    ] },
    { versao: 'v10.9', data: '2026-12-14', destaques: [
      'Portal do cliente: o detalhe do chamado ganha o fundo do tema e cada parte (resumo, Conector, anexos, histórico e comentário) num cartão, como no painel'
    ] },
    { versao: 'v10.8', data: '2026-12-14', destaques: [
      'A lista de Chamados do painel abre sempre filtrada em "Em aberto" (aberto, em andamento e aguardando cliente) e nos últimos 40 dias',
      'Novo status no filtro: "Em aberto (não concluídos)"'
    ] },
    { versao: 'v10.7', data: '2026-12-14', destaques: [
      'Detalhe do chamado no painel com o fundo do tema em vez do branco liso, e cada parte (resumo, Conector, histórico) num cartão',
      'Resumo do chamado no tema Sereno em tom claro, no lugar do cinza escuro',
      'Campo "ABAP responsável" mais caprichado: lista e botão Salvar no padrão dos botões do Conector e opção de padrão mais visível'
    ] },
    { versao: 'v10.6', data: '2026-12-14', destaques: [
      'Perfil Técnico só vê os seus dados e os seus chamados: os atribuídos a ele, os que ele abriu e os dos clientes que atende (ficha do usuário > Clientes que atende)',
      'Para o Técnico, o menu fica com Visão geral, Chamados, Configurações, Roteiro de uso e Versões; cadastros, comercial, financeiro, marketing, alertas e usuários ficam fechados',
      'Corrigido: os cards financeiros da Visão geral apareciam (com o valor oculto) para quem não é administrador',
      'O detalhe do chamado agora abre como uma página inteira no computador, no painel e no portal do cliente: os textos (pedido, especificação, histórico) usam toda a largura da tela',
      'No detalhe do chamado, o botão "← Chamados" ou a tecla Esc voltam para a lista'
    ] },
    { versao: 'v10.5', data: '2026-12-14', destaques: [
      'Consultores da equipe Marsh podem atender pelo Conector SAP todos os chamados dos clientes que acompanham, não só os que abriram',
      'Na ficha do usuário da equipe aparece "Clientes que atende pelo Conector", para marcar de quais clientes ele cuida'
    ] },
    { versao: 'v10.4', data: '2026-12-09', destaques: [
      'O Conector SAP passa a ler o chamado inteiro: descrição, comentários da Marsh e do cliente, status e anexos',
      'Quem usa licença do Conector lê só os chamados da própria empresa e não vê o histórico interno da equipe',
      'Anexos de texto do chamado (como planilhas em CSV ou notas) podem ser baixados e lidos direto pelo Conector'
    ] },
    { versao: 'v10.3', data: '2026-12-09', destaques: [
      'Portal do cliente: a lista de chamados abre só com os seus chamados em aberto, dos mais recentes para os mais antigos',
      'Novos filtros no portal: de quem (meus, todos da empresa ou uma pessoa), status, prioridade, origem (Conector SAP ou portal), período, busca por título ou número e ordem da lista. A escolha fica guardada para a próxima visita',
      'Cada chamado da lista mostra quem abriu, e os números do Início seguem a pessoa escolhida. Clicar num número abre a lista já filtrada',
      'Quem usa licença do Conector continua vendo só os próprios chamados'
    ] },
    { versao: 'v10.2', data: '2026-12-08', destaques: [
      'Registrar Atendimento com um campo só, "Ação": Comentário mantém o status; Em andamento, Aguardando cliente, Voltar para aberto, Resolvido e Fechado mudam o status, com descrição opcional',
      'Saíram os tipos "Contato com cliente" e "Escalamento" (escalar é trocar o responsável); o histórico antigo continua aparecendo como era',
      'Um registro só por atendimento: a timeline mostra a troca de status no próprio item (ex.: Em andamento → Resolvido) e o solicitante recebe um e-mail só',
      'Ivy e Conector SAP do administrador: registram andamento e mudam o status de qualquer chamado, inclusive os abertos pelo cliente, avisando só o solicitante'
    ] },
    { versao: 'v10.1', data: '2026-12-04', destaques: [
      'Chamados da equipe: se um anexo falhar no Novo Chamado, a janela continua aberta com o motivo, para trocar o arquivo e tentar de novo no mesmo chamado ou concluir sem ele',
      'Chamados da equipe: arquivo de tipo não aceito ou maior que 10 MB é avisado na hora de escolher, e o detalhe do chamado aceita vários anexos de uma vez, com aviso de "Enviando..."',
      'Lista de anexos do Novo Chamado legível no tema claro'
    ] },
    { versao: 'v10.0', data: '2026-12-04', destaques: [
      'Anexos do chamado no portal: PDF e planilha que o Windows não reconhecia, foto do iPhone (HEIC), XML de nota, e-mail do Outlook (MSG/EML), LOG, RAR e 7Z agora são aceitos',
      'Se um anexo falhar ao abrir o chamado, a janela continua aberta mostrando o motivo: dá para trocar o arquivo e tentar de novo no mesmo chamado, sem abrir outro, ou concluir sem ele',
      'Arquivo de tipo não aceito ou maior que 10 MB é avisado na hora em que é escolhido',
      'No detalhe do chamado dá para enviar vários anexos de uma vez, com aviso de "Enviando..." e do que não foi',
      'Nome de anexo com acento aparece certo (antes saía "RelatÃ³rio") e a lista de anexos ficou legível nos temas claros'
    ] },
    { versao: 'v9.9', data: '2026-12-03', destaques: [
      'Site: o topo agora diz "PRD só leitura · grava só em DEV, com auditoria" no lugar de "nunca produção"',
      'Site: seção de segurança ampliada, com proteção de dados sensíveis, auditoria, perfis e a relação com a IA',
      'Site: novo bloco "Proteção por área" (ABAP e Fiori, Fiscal e DRC, CPI e BTP, RH)',
      'Site: piloto atualizado para o SAP Rise S/4HANA e texto de LGPD corrigido também na página de conectores'
    ] },
    { versao: 'v9.8', data: '2026-12-02', destaques: [
      'Chamados (equipe): "Mudar status" agora fica no Registrar Atendimento, ao lado do Tipo e do Tempo',
      'Para só mudar o status, a descrição não é mais obrigatória',
      'Ao encerrar com Solução (ou mudar para Resolvido/Fechado), o pop-up fecha e volta para a lista de chamados'
    ] },
    { versao: 'v9.7', data: '2026-12-02', destaques: [
      'Chamados: botão "Mudar status" no detalhe do chamado, para a equipe e para o cliente no portal (aberto, em andamento, aguardando cliente, resolvido ou fechado)',
      'Cada mudança de status fica no histórico do chamado e avisa o outro lado'
    ] },
    { versao: 'v9.6', data: '2026-12-01', destaques: [
      'Cérebro compartilhado: os conectores da empresa compartilham o conhecimento de programas e processos com a Marsh',
      'Novo adendo "Cérebro compartilhado" na licença do Conector SAP'
    ] },
    { versao: 'v9.5', data: '2026-12-01', destaques: [
      'Licença do Conector SAP ganha adendos: Dados de RH (consulta aos infotipos com nº pessoal, documentos e banco continuam mascarados), Execução e debug, e CPI / BTP',
      'Atualização automática do Conector SAP: a partir da versão 0.9.8, quem já tem o conector recebe as novas versões sozinho, sem reinstalar',
      'Em Instaladores, o pacote de atualização do Conector é publicado no mesmo lugar do instalador'
    ] },
    { versao: 'v9.4', data: '2026-11-27', destaques: [
      'E-mails do sistema: quando o cliente responde, a resposta chega na caixa da Marsh no domínio marshconsultoria.com.br (antes ia para o noreply e se perdia)',
      'Remetente, caixa de resposta e e-mail de contato do rodapé e da proposta agora são configuráveis, todos no domínio da Marsh'
    ] },
    { versao: 'v9.3', data: '2026-11-27', destaques: [
      'Chamados: a lista mostra, embaixo do cliente, quem abriu cada chamado',
      'Filtro por quem abriu agora inclui os chamados do Conector SAP abertos sem e-mail (pela pessoa da vaga da licença ou pelo cadastro com o mesmo nome no cliente)',
    ] },
    { versao: 'v9.2', data: '2026-11-27', destaques: [
      'Chamados: novo filtro por quem abriu o chamado, com todas as pessoas que já abriram chamado (pelo portal ou pelo Conector SAP) e quantos estão em aberto e fechados de cada uma',
    ] },
    { versao: 'v9.1', data: '2026-11-27', destaques: [
      'Chamados ABAP internos: o consultor da Marsh muda pelo Claude o status do chamado entre aberto, em andamento e aguardando cliente, com o motivo na linha do tempo e sem enviar e-mail',
    ] },
    { versao: 'v9.0', data: '2026-11-27', destaques: [
      'Conector SAP: o chamado que o usuário da vaga abre pelo Claude já entra aprovado por ele mesmo e vai direto para a fila de desenvolvimento da Marsh, sem precisar do botão de aprovar',
    ] },
    { versao: 'v8.9', data: '2026-11-27', destaques: [
      'Chamados ABAP internos: o consultor da Marsh abre pelo Claude um chamado no cliente, no próprio nome, registra cada ajuste com a request SAP usada e encerra, sem enviar e-mail',
      'Chamados internos aparecem no filtro "Manual" da lista de chamados',
      'Request SAP do Rise (com letras, ex.: PRDK9Y020H) aceita no preparo do Agente ABAP',
    ] },
    { versao: 'v8.8', data: '2026-11-27', destaques: [
      'Portal do cliente: em "Minha licença do Conector SAP", o campo Sistemas SAP mostra só os sistemas liberados no contrato da empresa (os mesmos que o conector usa)',
    ] },
    { versao: 'v8.7', data: '2026-11-27', destaques: [
      'Conector SAP: quem está numa vaga do contrato recebe sempre os sistemas SAP cadastrados no contrato. Se o contrato muda (por exemplo, do ECC para o S/4HANA), o conector de cada pessoa passa a usar os sistemas novos, sem sobrar sistema antigo',
    ] },
    { versao: 'v8.6', data: '2026-11-25', destaques: [
      'Conector SAP: o consultor encerra pelo próprio Claude um chamado que ele abriu (entregue e testado, ou que não é mais necessário), informando o motivo; o encerramento aparece no histórico do chamado e o ABAP responsável é avisado',
      'Agente ABAP da Marsh: encerra o chamado do Conector depois de entregue, com o texto da solução, que vai por e-mail só para quem abriu',
    ] },
    { versao: 'v8.5', data: '2026-11-25', destaques: [
      'Portal do cliente: novo botão "Encerrar chamado" no detalhe de um chamado em aberto. Quem abriu (ou o gestor da empresa) encerra o chamado quando o problema foi resolvido ou o pedido não é mais necessário, com um comentário opcional; o encerramento aparece no histórico, o ABAP responsável é avisado e depois dá para avaliar o atendimento ou reabrir',
    ] },
    { versao: 'v8.3', data: '2026-11-04', destaques: [
      'Roteiro de uso: novo card "Cadastro de servidor SAP no Conector", visível só para administradores, com as transações onde levantar SID, mandante, host, porta HTTPS, serviço ADT, certificado e autorizações de cada sistema do cliente',
    ] },
    { versao: 'v8.2', data: '2026-10-23', destaques: [
      'Chamados: cada chamado tem um ABAP responsável (no detalhe do chamado, campo "ABAP responsável", com a opção de definir o padrão dos chamados novos). Todo e-mail do chamado vai só para quem abriu e para esse responsável: chamado novo, comentário do cliente, mudança de status, comentário da equipe e avisos do agente ABAP. A equipe toda não recebe mais',
    ] },
    { versao: 'v8.1', data: '2026-10-23', destaques: [
      'Chamados: o e-mail de mudança de status (inclusive fechar e resolver) e o de comentário da equipe vão só para quem abriu o chamado, com cópia para quem fez a ação na Marsh. Os demais usuários da empresa do cliente não recebem mais',
    ] },
    { versao: 'v8.0', data: '2026-10-23', destaques: [
      'Agente ABAP: os avisos de análise e de desenvolvimento preparado chegam só para quem gerou a chave do agente, e não mais para toda a equipe',
    ] },
    { versao: 'v7.9', data: '2026-10-22', destaques: [
      'E-mails do sistema com a identidade da tela de login: cabeçalho azul com o símbolo e o nome Marsh, botões no azul do portal',
      'Resposta ao solicitante por e-mail: o texto chega em parágrafos, com subtítulos e listas (antes vinha tudo emendado), e assinatura com o e-mail de contato',
    ] },
    { versao: 'v7.8', data: '2026-10-22', destaques: [
      'Resposta ao solicitante (chamados do Conector): o e-mail vai só para quem abriu o chamado, nunca para os demais usuários da empresa. O painel mostra o destinatário antes de enviar e bloqueia o envio quando não há e-mail de quem abriu',
    ] },
    { versao: 'v7.7', data: '2026-10-22', destaques: [
      'Chamados do Conector: o agente ABAP deixa pronto um rascunho de resposta ao solicitante; a equipe revisa, ajusta e clica em "Enviar ao solicitante": a resposta aparece no chamado e chega por e-mail assinada por quem enviou, com "responder para" no e-mail do consultor',
      'Chamados do Conector: campo "Request SAP" com o botão "Informar request", no portal e no painel; com a request informada, o agente ABAP prepara o desenvolvimento e a equipe recebe o aviso para revisar e gravar',
    ] },
    { versao: 'v7.6', data: '2026-10-22', destaques: [
      'Contratos do Conector e de cursos: a janela ficou mais larga e os botões das licenças (Passar para alguém, Liberar, Mudar perfil...) não ficam mais cortados para fora da tela',
      'Janelas grandes mantêm o título e o botão de fechar fixos no topo enquanto você rola até o fim',
    ] },
    { versao: 'v7.5', data: '2026-10-22', destaques: [
      'Chamados do Conector: o usuário de licença autorizado pela empresa passa a ver "Aprovar" e "Recusar" nos próprios chamados, sem depender do gestor'
    ] },
    { versao: 'v7.4', data: '2026-10-22', destaques: [
      'Licenças do Conector: depois de "Nova chave", o portal da pessoa e o instalador baixado passam a trazer a chave nova, e não mais a antiga, que o instalador recusava como "Licença inválida"'
    ] },
    { versao: 'v7.3', data: '2026-10-21', destaques: [
      'Licença do Conector excluída por engano na tela Licenças volta a valer sozinha enquanto a pessoa ocupa a vaga do contrato: o instalador deixa de pedir os cursos de quem já tem a licença liberada',
      'Atualizar os sistemas SAP do contrato não reativa mais, pela metade, uma licença que foi excluída'
    ] },
    { versao: 'v7.2', data: '2026-10-20', destaques: [
      'Financeiro → Consumo de IA: gasto diário e do mês na OpenAI e na Anthropic, buscado direto nas contas a cada 6 horas',
      'Saldo estimado de crédito pelas recargas lançadas, com aviso por e-mail quando ficar abaixo do limite'
    ] },
    { versao: 'v7.1', data: '2026-10-20', destaques: [
      'Agente ABAP: analisa sozinho os chamados novos do Conector e deixa no chamado a "Análise da Marsh" (causa, correção sugerida, horas, riscos), que só a equipe vê, com aviso por e-mail',
      'Licenças → Agente ABAP: gerar e revogar a chave que o agente usa'
    ] },
    { versao: 'v7.0', data: '2026-10-20', destaques: [
      'Conector 0.6.0: chamados abertos no nome da pessoa da licença, com prints e evidências anexados, e nova skill que guia da análise em QAS e PRD até o chamado com a correção ABAP',
      'Sistemas de produção sempre somente leitura no Conector, com cada consulta registrada no log da Marsh'
    ] },
    { versao: 'v6.9', data: '2026-10-20', destaques: [
      'Sistemas SAP com a marca "Produção": o Conector só lê nesse sistema, em qualquer perfil',
      'Log das consultas à produção na ficha da licença (quem, máquina, operação e o que foi consultado), com exportação em CSV do log do cliente',
      'Chamados abertos pelo Conector podem levar anexos: prints de tela, evidências e planilhas'
    ] },
    { versao: 'v6.8', data: '2026-10-20', destaques: [
      'Corrigidas as horas que apareciam no fuso do computador e não no de Brasília: último contato e máquinas do Conector, histórico das licenças, comercial, cadastros, financeiro e loja'
    ] },
    { versao: 'v6.7', data: '2026-10-20', destaques: [
      'Sistemas SAP com campo Porta (contrato, licença e portal do gestor): o instalador do Conector já recebe o servidor com a porta certa',
      'A ficha da licença mostra a porta de cada servidor SAP ("padrão" quando não informada)'
    ] },
    { versao: 'v6.6', data: '2026-10-20', destaques: [
      'Instalador do Conector 0.5.0 assinado pela Marsh Consultoria, feito para não ser barrado por antivírus corporativo',
      'O portal explica como instalar em computador de empresa (TI confia no certificado da Marsh) e em computador sem TI'
    ] },
    { versao: 'v6.5', data: '2026-10-20', destaques: [
      'Licença do Conector mais protegida: cada validação exige a identificação do computador, então o limite de máquinas e a revogação sempre valem'
    ] },
    { versao: 'v6.4', data: '2026-10-20', destaques: [
      'Sistemas SAP do contrato do Conector na mesma tabela das licenças, com até 10 sistemas (ex.: DEV, QAS, PRD, S/4HANA, Fiori)',
      'Saiu o campo "Máx. de SIDs" do contrato; no portal o gestor também cadastra até 10 sistemas',
      'Licença nova já vem com os sistemas do contrato do cliente ao escolhê-lo',
      'As licenças das pessoas e o instalador do Conector recebem os sistemas novos do contrato na hora'
    ] },
    { versao: 'v6.3', data: '2026-10-20', destaques: [
      'Contrato do Conector pode liberar a licença sem os cursos: quem ocupa a vaga já recebe a chave e o instalador no portal',
      'O certificado continua saindo só quando a pessoa conclui as aulas do perfil'
    ] },
    { versao: 'v6.2', data: '2026-10-19', destaques: [
      'Em Licenças, o botão do olho agora abre a ficha completa da licença: titular, plano, status, vigência, limites de usuários e máquinas, último contato e os servidores SAP com descrição, mandante, idioma e URL',
      'Servidor cadastrado na licença sem os dados de conexão aparece com um aviso para completar; a ficha também traz o uso dos últimos 30 dias e atalhos para Editar licença e Máquinas',
      'Etiquetas de status nas fichas (cliente, usuário, licença) não ficam mais esticadas'
    ] },
    { versao: 'v6.1', data: '2026-10-19', destaques: [
      'Os servidores SAP que aparecem ao abrir chamado agora vêm das licenças do Conector cadastradas para o cliente (tela Licenças), com descrição e mandante de lá; os sistemas do contrato vigente também continuam valendo',
      'Basta cadastrar um servidor novo (PI, S/4 DEV, PRD...) na licença ativa do cliente para ele aparecer no chamado, já na próxima vez que o formulário for aberto, sem precisar atualizar o portal; licença vencida ou suspensa não libera servidor'
    ] },
    { versao: 'v6.0', data: '2026-10-19', destaques: [
      'Corrigidas as datas que apareciam com o dia seguinte depois das 21h (abertura de chamados, fichas e listas): agora tudo segue o horário de Brasília',
      'Datas e horas dos chamados, inclusive os abertos pelo Conector, aparecem no horário de Brasília mesmo para quem acessa de outro fuso',
      'O "hoje" usado nas telas (vencimento de licenças, datas sugeridas em formulários e filtros por mês) também segue o dia de Brasília'
    ] },
    { versao: 'v5.9', data: '2026-10-19', destaques: [
      'Quem usa uma licença do Conector agora tem a aba Chamados no portal: abre chamado escolhendo o servidor SAP e acompanha só os chamados dele (os que abriu e os que o Conector abriu pela licença dele)',
      'O gestor do contrato continua vendo todos os chamados da empresa, agora com quem abriu cada um; aprovar chamado do Conector segue sendo só do gestor',
      'Nova ficha do usuário em Usuários (botão do olho ou clique no nome): dados da pessoa, licença do Conector e vagas, cursos liberados com o progresso e a lista de chamados, com atalhos para simular o acesso e editar o cadastro',
      'O botão de simular acesso ganhou um ícone próprio (entrar como), já que o olho agora abre a ficha'
    ] },
    { versao: 'v5.8', data: '2026-10-19', destaques: [
      'Novo Simulador de acesso: em Usuários, o botão do olho abre o sistema ou o portal exatamente como aquele usuário vê, só para visualizar (nada pode ser alterado), por até 1 hora',
      'Durante a simulação uma faixa laranja mostra quem está sendo simulado, com o botão "Voltar ao meu acesso"; cada simulação fica registrada na auditoria',
      'Abertura de chamado no portal focada em SAP: o cliente escolhe o servidor (só os habilitados no contrato ativo do Conector), o tipo (erro, dúvida, melhoria, nova funcionalidade), o módulo e a transação',
      'O servidor SAP e o módulo aparecem na lista e no detalhe dos chamados, no portal e no sistema, e também no e-mail de chamado novo; a equipe pode escolher ou trocar o servidor ao cadastrar ou editar'
    ] },
    { versao: 'v5.7', data: '2026-10-19', destaques: [
      'Contrato criado ou editado que já vale no mês ganha o rascunho de fatura na hora (antes só aparecia na próxima geração ou com "Gerar faturas do mês")',
      'Editar o contrato (valor, vencimento, descrição) atualiza os rascunhos ainda não aprovados; faturas aprovadas não mudam',
      'Mudar o preço ou as licenças do Conector também atualiza o rascunho do mês',
      'Contrato do Conector ganhou o botão "Tornar cortesia (sem cobrança)": tira os rascunhos e a cobrança, e as licenças continuam'
    ] },
    { versao: 'v5.6', data: '2026-10-19', destaques: [
      'Corrigido o erro ao excluir um usuário que ocupava uma licença do Conector: a licença (ou vaga de curso) fica livre e o usuário é excluído',
      'Quem é gestor de contrato, tem certificado, licença emitida ou compras na loja é desativado (com o motivo na mensagem) em vez de dar erro'
    ] },
    { versao: 'v5.5', data: '2026-10-19', destaques: [
      'Contrato de cursos agora é por pessoas: você define os cursos e o número de vagas, e só quem está numa vaga vê os cursos (antes valia para a empresa inteira)',
      'Ao criar o contrato de cursos já dá para informar as pessoas (nome e e-mail) e o gestor; quem é novo recebe o convite na hora',
      'O gestor da empresa vê os contratos de cursos no portal (Licenças da empresa) e convida, libera ou reenvia o convite das vagas',
      'Licença do Conector ganhou o botão "Mudar perfil" (ex.: Funcional → ABAP + Funcional): a pessoa já vê os cursos novos e a cobrança acerta só a diferença',
      'O contrato de cursos da Multiterminais virou 2 vagas livres: coloque nelas quem deve fazer os cursos'
    ] },
    { versao: 'v5.4', data: '2026-10-19', destaques: [
      'Visão geral: Receita recorrente, A receber e Vencido abrem com os valores ocultos; o olho mostra ou oculta os três de uma vez'
    ] },
    { versao: 'v5.3', data: '2026-10-19', destaques: [
      'Portal: a aba Financeiro da empresa aparece só para o gestor; quem recebeu curso ou licença do Conector pela empresa não vê mais as faturas dela',
      'Quem compra pela loja continua vendo as faturas das próprias compras'
    ] },
    { versao: 'v5.2', data: '2026-10-18', destaques: [
      'Novo botão "Ver a nota fiscal (PDF)" nas faturas com nota emitida',
      'Nota emitida pelo Asaas abre o PDF oficial; nota do modo teste abre a nota pronta para imprimir ou salvar em PDF, com a tarja "sem valor fiscal"'
    ] },
    { versao: 'v5.1', data: '2026-10-18', destaques: [
      'Nova chave em Configuração do faturamento: emissão da NFS-e em Produção (Asaas) ou Teste (QAS)',
      'No modo Teste, ao aprovar a fatura a nota fica como "Emitida (teste)" e o processo segue normal, sem enviar nada ao Asaas',
      'No modo Teste, os e-mails automáticos (fatura e lembretes) vão só para o e-mail de cópia; o cliente só recebe se você usar "Enviar por e-mail"',
      'Notas com erro podem ser resolvidas no modo Teste pelo botão "Emitir NFS-e"; o portal do cliente não mostra número de nota de teste'
    ] },
    { versao: 'v5.0', data: '2026-10-18', destaques: [
      'Corrigida a tela de Configuração do faturamento, que cortava o fim e não tinha barra de rolagem; agora ela é mais larga e rola até o botão Salvar',
      'Toda janela mais alta que a tela passa a rolar por dentro, em vez de esconder o final'
    ] },
    { versao: 'v4.9', data: '2026-10-18', destaques: [
      'Visão mensal mostra os impostos de cada mês, calculados sozinhos pelas notas emitidas: ISS, PIS e COFINS no mês seguinte à nota; IRPJ e CSLL no mês seguinte ao fim do trimestre',
      'Nova linha "Guardar para o IRPJ/CSLL trimestral": quanto separar a cada mês para os impostos do trimestre',
      'Clique no valor do imposto para ver o cálculo, nota por nota; ao lançar a guia em Contas a pagar, a estimativa daquele mês sai do total',
      'Alíquotas do Lucro Presumido editáveis em Configuração do faturamento'
    ] },
    { versao: 'v4.8', data: '2026-10-18', destaques: [
      'Botão "Excluir" na tela da conta a pagar: dá para excluir direto da Visão mensal, sem ir em Contas a pagar',
      'Na Visão mensal, lançar um mês vazio de uma série ou assinatura (o "+") fica na mesma linha, sem abrir outra com o mesmo nome',
      'Exclusões de contas a pagar passam a ficar registradas no histórico de auditoria (quem excluiu, quando e o quê)'
    ] },
    { versao: 'v4.7', data: '2026-10-16', destaques: [
      'Site: página nova dos Conectores, com ECC, S/4HANA, Fiori e BTP, a situação de cada um, os perfis (ABAP/Fiori, Funcional, Apps Fiori e Basis) e o roteiro',
      'Página inicial do site com o link para os Conectores no menu e no cartão do Conector SAP'
    ] },
    { versao: 'v4.6', data: '2026-10-16', destaques: [
      'Portal do cliente com a cara do sistema: menu lateral, cabeçalho, mesmos cartões, cores e temas (claro e escuro)',
      'Cada assunto numa tela própria: Início, Chamados, Treinamentos, Minha licença, Licenças da empresa, Conector SAP, Financeiro e Meus pedidos. Só aparece o que a pessoa tem',
      'Início com os números dos chamados e atalhos para cada área',
      'No celular: barra de baixo com os atalhos principais e o Menu com todas as telas, igual ao sistema; o voltar do celular volta para a tela anterior',
      'Corrigido: o botão "Material de apoio" aparecia em aulas sem material'
    ] },
    { versao: 'v4.5', data: '2026-10-16', destaques: [
      'Proposta aceita vira contrato do Conector: em "Gerar contrato", a proposta feita pelo simulador já traz as licenças por perfil, o preço, o gestor e a cobrança; é só conferir e gerar',
      'Contrato do Conector por pacote Empresa: preço fechado até 5 ou até 10 usuários e um valor por usuário acima de 10, igual à proposta',
      'Cobrança das licenças anual ou mensal: no mensal, licenças a mais entram na próxima fatura; no anual, sai a fatura proporcional',
      'No pacote Empresa, ao passar de faixa (ex.: de 5 para 6 usuários) a conta mostra a diferença e a fatura proporcional'
    ] },
    { versao: 'v4.4', data: '2026-10-16', destaques: [
      'Um botão só para contratar: "+ Novo contrato" (na ficha do cliente e em Contratos) pergunta o tipo (Serviço, Licenças do Conector ou Cursos) e abre o formulário certo',
      'Preço especial por cliente sem mexer na tabela: cada contrato de licenças guarda o seu preço por perfil, com o preço de lista e o desconto ao lado. O próximo contrato do mesmo cliente já vem com esse preço',
      'Licenças a mais no meio do contrato geram a fatura proporcional aos meses que faltam e atualizam a anuidade; licenças a menos reduzem a próxima anuidade. A conta aparece antes de confirmar',
      'Novo contrato de Cursos para a empresa: escolha os cursos e a validade; cortesia (gratuito), pagamento único, mensal ou anual. Vale para todas as pessoas da empresa no portal',
      'Ficha do cliente: todos os contratos numa caixa só (licenças do Conector dentro do contrato), botão "+ Liberar cursos para a empresa" e a origem de cada curso',
      'Visão mensal: contrato anual aparece só no mês em que é cobrado (antes era estimado todo mês)'
    ] },
    { versao: 'v4.3', data: '2026-10-16', destaques: [
      'Contratos mais claros: os botões agora dizem "+ Contrato de serviço" e "+ Licenças do Conector (com cobrança)", na ficha do cliente e em Contratos',
      'Licenças do Conector se criam num lugar só: o formulário define as licenças e já monta a cobrança anual. Escolher "Produto" no contrato de serviço leva direto para lá',
      'No contrato do Conector, cada perfil (ABAP, Funcional, ABAP + Funcional) mostra o preço da tabela e quanto soma no ano enquanto você escolhe as quantidades; no fim aparece o total explicado'
    ] },
    { versao: 'v4.2', data: '2026-10-16', destaques: [
      'Venda das licenças do Conector pelo site: na Loja, crie uma oferta "Licenças do Conector SAP" e divulgue o link',
      'O comprador escolhe quantas licenças de cada perfil (ABAP, Funcional, ABAP + Funcional) e vê o total na hora, com o preço da tabela Preços Conector SAP',
      'Pago: nasce o contrato do Conector por 12 meses, quem comprou vira administrador da empresa no portal (e pode usar uma licença) e recebe o acesso por e-mail',
      'Em produção a cobrança anual entra no Financeiro já com a 1ª anuidade paga e renovação automática; estorno cancela as licenças',
      'Tabela de preços ganhou o preço próprio do perfil ABAP + Funcional (começa igual ao de Desenvolvimento)'
    ] },
    { versao: 'v4.1', data: '2026-10-16', destaques: [
      'Fatura vencida gera um alerta para você no dia seguinte (além do lembrete ao cliente)',
      'Licenças do Conector com 30 dias de atraso (ajustável em Configuração) ficam suspensas sozinhas, com os cursos inclusos; pagou, voltam na hora',
      'O motivo da suspensão aparece na ficha do cliente e no portal da empresa',
      'Contrato com "Renovar automaticamente": no fim da vigência ganha mais 12 meses (o contrato do Conector acompanha); sem a opção, é encerrado',
      'Avisos 30, 7 e 1 dia antes do fim da vigência, para você e, nas licenças do Conector, para os administradores da empresa',
      'Todo e-mail que o sistema envia fica registrado (para quem, assunto e se saiu)',
      'Roteiro de uso reescrito com o fluxo novo: cliente, contratos, licenças por convite, cursos, loja, faturamento, atraso e renovação'
    ] },
    { versao: 'v4.0', data: '2026-10-16', destaques: [
      'Nova Loja de cursos (Comercial → Loja de cursos): ofertas com página própria para divulgar (WhatsApp, anúncio, site), preço promocional com prazo, período de venda e duração do acesso (padrão 12 meses)',
      'A pessoa se cadastra com nome, e-mail e CPF/CNPJ e paga com PIX, boleto ou cartão no Asaas; confirmado o pagamento, o curso é liberado na hora e ela recebe o acesso por e-mail',
      'Modo teste (homologação): a oferta usa o ambiente de testes do Asaas, nada é cobrado, não gera fatura, e o botão "Simular pagamento" libera o curso para conferir o fluxo inteiro',
      'Cupons de desconto (percentual ou em reais), por oferta ou geral, com validade e limite de usos',
      'Estorno ou contestação tiram o curso comprado (o progresso fica); pedido não pago expira sozinho e devolve o cupom; clique duplo não cria dois pedidos',
      'Quem já tem conta (inclusive de uma empresa) compra com a mesma conta; o portal mostra "Meus pedidos"',
      'Venda em produção paga vira receita no Financeiro (fatura paga, sem nota automática)',
      'Corrigido: a ficha do cliente não rola mais para o lado e os textos não saem das caixas'
    ] },
    { versao: 'v3.9', data: '2026-10-16', destaques: [
      'Ficha do cliente virou o painel de controle da empresa: contratos, faturas, licenças do Conector, administradores, usuários, cursos e atividade recente num lugar só',
      'Clique num contrato, contrato do Conector ou usuário dentro da ficha para abrir e editar; ao salvar ou fechar, a ficha volta sozinha já atualizada',
      'Botões na ficha: "+ Novo contrato", "+ Contrato de licenças" e "+ Administrador", já com o cliente escolhido',
      'Ficha mostra o valor recorrente por mês e o anual das licenças, o tipo e a cobrança de cada contrato, convites pendentes e quem ainda não criou a senha',
      'Usuários aparecem com o papel: administrador da empresa, licença ABAP/Funcional (ou convite) e acesso amplo',
      'Cursos da empresa com quantas pessoas têm cada um e por qual caminho (licença, empresa ou individual)'
    ] },
    { versao: 'v3.8', data: '2026-10-16', destaques: [
      'Nova página Cadastros → Benefícios do Conector: escolha quais cursos gratuitos vêm com cada licença (ABAP, Funcional, ABAP + Funcional); já vem com a regra atual',
      'Curso gratuito vale só enquanto a licença estiver ativa: revogada, suspensa ou com o contrato vencido, o curso sai na hora; renovou, volta — com o progresso de onde parou',
      'O sistema registra por que cada pessoa tem cada curso (licença do Conector, compra, empresa ou liberação individual), até quando e por que acabou',
      'Quem tem o mesmo curso por dois caminhos (ex.: licença e compra) não perde o curso quando um deles acaba',
      'Portal: cada curso mostra de onde vem o acesso ("Incluso na licença do Conector", "Liberado pela empresa", "Seu até...")',
      'Painel: o progresso do curso mostra também quem já perdeu o acesso (o histórico fica), a origem de cada acesso e o botão "Liberar para uma pessoa"',
      'O certificado do Conector passa a seguir os cursos marcados no benefício do perfil'
    ] },
    { versao: 'v3.7', data: '2026-10-16', destaques: [
      'Portal: nova área "Licenças do Conector SAP da empresa" com o resumo de cada contrato (contratadas, em uso, convites pendentes e disponíveis)',
      'Convidar pessoa escolhendo só o tipo de licença: o sistema reserva a próxima disponível e nunca passa do total contratado, mesmo com vários convites ao mesmo tempo',
      'Convite pendente reserva a licença até a pessoa criar a senha; dá para reenviar ou cancelar, e o convite que expira sem aceite libera a licença sozinho',
      'A empresa pode ter vários administradores no portal (nunca fica sem nenhum); ser administrador não ocupa licença',
      'Revogar a licença tira o Conector e os cursos dela na hora, mas a pessoa continua com a conta, o progresso e o certificado',
      'Histórico das licenças de cada contrato: convites, aceites, revogações e expirações, com quem fez e quando (no portal e no painel)',
      'Painel: administradores da empresa do cliente direto no contrato do Conector'
    ] },
    { versao: 'v3.6', data: '2026-10-16', destaques: [
      'Contratos agora têm tipo (serviço ou produto) e cobrança mensal ou anual: o contrato anual gera uma fatura por ano, no mês escolhido, com o período coberto na descrição',
      'As faturas do mês são geradas como rascunho automaticamente (a partir do dia escolhido em Configuração) e você recebe um e-mail para revisar; aprovada, a nota fiscal e o e-mail ao cliente seguem sozinhos',
      'Fatura cancelada de propósito não é recriada pela geração automática',
      'Cada contrato tem histórico: quem mudou o quê e quando (valor, vencimento, vigência, status…)',
      'Botão "Aplicar reajuste" no contrato (percentual ou novo valor) e aviso de "reajuste pendente" no mês do índice',
      'Contrato do Conector pode nascer com a cobrança anual no Financeiro, com o valor sugerido pela tabela de Preços Conector SAP; contratos antigos ganham o botão "Criar cobrança anual"',
      'Gerar contrato a partir da oportunidade copia os itens da proposta aceita, e o valor único vira uma fatura avulsa em rascunho',
      'Aprovar a mesma fatura duas vezes seguidas não emite nota nem envia e-mail em dobro'
    ] },
    { versao: 'v3.5', data: '2026-10-16', destaques: [
      'Usuário desativado, com senha redefinida ou que mudou de empresa sai do sistema na hora (antes podia continuar logado por até 8 horas)',
      'Corrigido: usuário do portal sem empresa vinculada não vê mais chamados de outros clientes',
      'Corrigido: reativar um usuário do portal não apaga mais a empresa dele',
      'A mesma pessoa não ocupa duas vagas do mesmo contrato do Conector, mesmo com cliques simultâneos',
      'Gerar contrato da oportunidade com dois cliques não cria mais dois contratos',
      'Cliente com o mesmo CPF/CNPJ é recusado mesmo digitado com ou sem pontuação',
      'Notas fiscais e pagamentos do Asaas: aviso repetido não é processado de novo, a nota não é emitida em dobro após uma falha de conexão e o cliente recebe a fatura por e-mail uma vez só',
      'Mudanças em usuários e nas vagas do Conector ficam registradas (quem fez, quando, antes e depois)'
    ] },
    {
      versao: 'v3.4',
      data: '2026-10-16',
      destaques: [
        'Quem conclui os cursos do perfil ganha na hora o certificado, com código que qualquer pessoa pode conferir no site',
        'Junto com o certificado sai a licença do Conector só da pessoa (1 computador), com a chave visível no portal dela',
        'O instalador baixado pelo portal já vem com a chave: na instalação a pessoa só informa usuário e senha do SAP',
        'Gestor e Marsh acompanham certificado e licença de cada vaga',
      ],
    },
    {
      versao: 'v3.3',
      data: '2026-10-15',
      destaques: [
        'Novo: contratos do Conector SAP por vagas (Produtos SAP → Contratos por vagas), com vagas ABAP, Funcional ou Ambos',
        'O gestor do contrato passa cada vaga para uma pessoa pelo portal, acompanha o progresso e cadastra os sistemas SAP',
        'Quem ocupa uma vaga vê no portal só os cursos do seu perfil',
        'Cursos ganharam o campo Trilha, que define quais vagas veem cada curso',
      ],
    },
    {
      versao: 'v3.2',
      data: '2026-10-15',
      destaques: [
        'Nova página Cadastros → Preços Conector SAP: a tabela de preços do simulador agora também pode ser aberta e editada pelo menu',
      ],
    },
    {
      versao: 'v3.1',
      data: '2026-10-15',
      destaques: [
        'Removida a voz robótica da Ivy: ela fala sempre com a voz natural',
      ],
    },
    {
      versao: 'v3.0',
      data: '2026-10-14',
      destaques: [
        'Cursos com videoaulas: IA no Desenvolvimento ABAP (12 aulas), IA para Consultores Funcionais (10), Portal do Cliente (6) e Conector SAP (6) cadastrados com duração e descrição de cada aula.',
        'Na lista de aulas do curso: resumo de quantas aulas têm vídeo, numeração a partir de 1 (igual aos arquivos de vídeo), aulas sem vídeo destacadas e lista mais alta, com aviso para rolar.',
      ],
    },
    {
      versao: 'v2.9',
      data: '2026-10-14',
      destaques: [
        'A Ivy agora executa ações por voz no comercial: cria oportunidades (de cliente ou prospect), muda a etapa no funil (inclusive marcar como perdida, com o motivo) e anota no histórico.',
        'Também agenda, reagenda e cancela posts do Instagram que já estão no calendário, sempre no horário de Brasília.',
        'Toda ação por voz mostra um resumo e só grava depois que você confirma.',
        'A Ivy responde sobre os cursos: quantas aulas cada um tem, quais ainda estão sem vídeo e o progresso de cada aluno.',
      ],
    },
    {
      versao: 'v2.8',
      data: '2026-10-14',
      destaques: [
        'No celular, a barra de baixo agora tem 5 botões fixos (Início, Chamados, Clientes, Faturas e Menu) que cabem na tela inteira, sem precisar arrastar para o lado.',
        'O botão Menu abre uma gaveta com todas as telas do sistema, agrupadas como no computador — inclusive Marketing, DRE, Fluxo de caixa, Alertas e Versões, que antes não tinham acesso pelo celular.',
        'O gesto de voltar do iPhone (arrastar da borda) e o voltar do Android agora voltam para a tela anterior do sistema, em vez de sair do aplicativo.',
        'A barra de baixo e o topo respeitam a área da barrinha de gestos e do recorte da tela do iPhone, sem cortar os botões.',
      ],
    },
    {
      versao: 'v2.7',
      data: '2026-10-14',
      destaques: [
        'Nova página Sistema → Versões com o histórico de todas as atualizações do sistema; o número da versão atual aparece no rodapé do menu e na tela de login.',
        'A Ivy passou a ser de uso exclusivo do super usuário (o dono do sistema). Administradores, técnicos e clientes não veem mais o botão, e ela saiu do portal do cliente.',
        'A Ivy responde qualquer pergunta sobre o sistema: mostra a estrutura do banco de dados, faz consultas livres (só leitura, com senhas e tokens ocultos) e explica como cada módulo funciona a partir da documentação.',
      ],
    },
    {
      versao: 'v2.6',
      data: '2026-10-14',
      destaques: [
        'O assistente de voz agora se chama Ivy: novo visual em tela cheia com o robô da Marsh, que pisca, segue o mouse e mexe a boca enquanto fala.',
        'Voz feminina e natural (o efeito robótico ficou opcional, num botão no topo da Ivy).',
        'A Ivy passou a responder sobre o comercial (funil, propostas e preço do Conector), contratos, DRE, projeção de caixa, Instagram, alertas e licenças, com os mesmos números das telas.',
        'Ela também lista os chamados abertos pelo Conector SAP e os que aguardam aprovação do cliente.',
      ],
    },
    {
      versao: 'v2.5',
      data: '2026-10-13',
      destaques: [
        'Novo site institucional "SAP + IA" com a mesma identidade visual da tela de login.',
        'Novo menu Marketing: calendário de posts do Instagram com prévia do feed e do carrossel, agendamento e publicação automática no horário marcado.',
        'Importação de uma agenda inteira de posts (arquivo de agenda + imagens) e páginas de métricas (seguidores, alcance e interações) e de conexão da conta do Instagram.',
      ],
    },
    {
      versao: 'v2.4',
      data: '2026-10-13',
      destaques: [
        'Licenças do Conector SAP com ativação por máquina, conexões com os sistemas SAP do cliente e download do instalador; o instalador novo é publicado pelo próprio painel.',
        'Simulador de preço do Conector SAP no Comercial, com tabela de preços editável e geração da proposta em PDF.',
        'Chamados abertos direto pelo Conector SAP, com aprovação do gestor do cliente antes de entrar na fila da fábrica.',
      ],
    },
    {
      versao: 'v2.3',
      data: '2026-10-12',
      destaques: [
        'O assistente de voz passou a lançar e consultar despesas, contas, faturas e saldo do financeiro novo (só administradores).',
        'Listagens com ordenação por coluna e filtros.',
        'Visão geral e visão mensal com blocos que recolhem e expandem.',
        'Usuário novo recebe e-mail de boas-vindas; aparece um alerta quando o envio de e-mails está desligado.',
      ],
    },
    {
      versao: 'v2.2',
      data: '2026-10-10',
      destaques: [
        'Controle mensal do financeiro: visão mês a mês, cartões de crédito, assinaturas e separação entre gastos pessoais e da empresa.',
        'Menu Cadastros reorganizado e ficha 360 do cliente (contratos, faturas, chamados e licenças num lugar só).',
        'Alertas de falha do sistema (Sistema → Alertas) e convite/recuperação de senha por e-mail.',
        'A NFS-e recusada mostra o motivo; exclusão definitiva de usuários; mais segurança no portal do cliente.',
        'Itens do menu lateral em ordem alfabética.',
      ],
    },
    {
      versao: 'v2.1',
      data: '2026-10-10',
      destaques: [
        'Financeiro completo: contas a pagar (com recorrência), fluxo de caixa realizado e previsto e DRE gerencial.',
        'Novo módulo Comercial: funil de vendas e propostas com link para o cliente aceitar online.',
        'Relatórios, receita recorrente (MRR) e cobrança por PIX pelo Asaas.',
        'Página Sistema → Roteiro de uso explicando a jornada do cliente no sistema.',
      ],
    },
    {
      versao: 'v2.0',
      data: '2026-10-09',
      destaques: [
        'Visual novo "Marsh Sereno": logo novo, menu azul-céu recolhível e nova tela de login.',
        'Faturamento mensal dos contratos com emissão de NFS-e pelo Asaas.',
        'Novos módulos de Licenças do Conector SAP e Treinamentos.',
      ],
    },
    {
      versao: 'v1.6',
      data: '2026-05-22',
      destaques: [
        'Modo HUD em tela cheia no assistente de voz, que passou a se apresentar como JARVIS.',
        'Chamados abertos e atendimentos registrados por voz também disparam os e-mails de aviso.',
      ],
    },
    {
      versao: 'v1.5',
      data: '2026-05-21',
      destaques: [
        'Assistente de voz: lança transações, cadastra clientes e fornecedores e abre chamados falando.',
        'Visual animado do assistente (holograma e nebulosa em tela cheia) que reage à voz.',
        'Clientes podem abrir chamados de telemedicina por voz no portal.',
        'Tecnologias contratadas no cadastro do cliente, com formulário de chamado adequado a cada uma.',
      ],
    },
    {
      versao: 'v1.4',
      data: '2026-05-14',
      destaques: [
        'Categorias de transação, cartões de saldo em caixa e filtro por mês e ano.',
        'Repetir um lançamento em várias datas de uma vez.',
      ],
    },
    {
      versao: 'v1.3',
      data: '2026-05-13',
      destaques: [
        'No celular, as tabelas viram cartões e todas as ações ficam acessíveis.',
        'Novo visual escuro, filtros e totalizador no financeiro, carregamento mais rápido.',
        'Configurações com 3 temas (escuro, claro e enterprise) salvos por usuário.',
      ],
    },
    {
      versao: 'v1.2',
      data: '2026-04-29',
      destaques: [
        'Cadastros completos com validação de CPF e CNPJ e registro de quem criou e editou cada item.',
        'Chamados com SLA, pesquisa de satisfação, reabertura, busca, paginação e aviso de não lido.',
        'Anexos nos chamados, já na abertura, com pré-visualização de imagens.',
        'Reforço de segurança no portal do cliente.',
      ],
    },
    {
      versao: 'v1.1',
      data: '2026-04-08',
      destaques: [
        'Várias empresas no mesmo sistema, portal do cliente e gestão de usuários.',
        'Avisos por e-mail.',
        'Site atualizado com CPI, IA e agentes e apps integradas ao SAP.',
      ],
    },
    {
      versao: 'v1.0',
      data: '2026-03-27',
      destaques: [
        'Primeira versão do Sistema Marsh: painel com clientes, fornecedores, chamados e financeiro, com login.',
        'Site institucional com acesso ao sistema.',
        'Instalável como aplicativo no celular e com layout adaptado para telas pequenas.',
      ],
    },
  ];

  const api = { CHANGELOG, VERSAO_ATUAL: CHANGELOG[0].versao };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { raiz.MARSH_CHANGELOG = CHANGELOG; raiz.MARSH_VERSAO = api.VERSAO_ATUAL; }
})(typeof window !== 'undefined' ? window : globalThis);
