/**
 * Todos os textos do FlavinhoBot. Mensagens do Telegram usam parse_mode HTML.
 * Regra do bordão: "elegante" só aparece quando falta acesso — nunca em mensagens de sucesso.
 */
import type { CommandInfo } from "./commands";
import type { DenyReason } from "./domain/eligibility";

export const escapeHtml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const dataBr = (d: Date): string =>
  d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

export const msg = {
  // ---------- entrada / verificação ----------
  pedidoVerificacao:
    "Tá elegante hoje, hein, jovem? 👀 Cadê o cordão? Aqui o cordão é a Intra: confirma que você é " +
    "cadete ou alumni da 42 e eu libero a entrada. Leva 30 segundos.\n\n" +
    "🔒 <b>Privacidade:</b> eu só guardo seu ID e @ do Telegram, seu login e ID da Intra, seu status " +
    "(cadete/alumni), campus e as datas da verificação — só pra controlar o acesso à comunidade. " +
    "Nada de senha, e-mail ou notas. Ao clicar no botão você concorda com isso (/privacidade).\n\n" +
    "O link vale por 10 minutos.",
  botaoEntrar: "🔑 Entrar com a Intra 42",

  aprovado: (login: string) =>
    `Agora sim, jovem <b>${escapeHtml(login)}</b>! ✅ Cordão no pescoço, pode entrar na 42 Comunidade. ` +
    "Dá uma olhada nos links úteis 👇",
  botaoConvites: "🎟️ Convites para os grupos",
  jaVerificado: "Opa, jovem, já te conheço! Pode passar 😄",
  jaVerificadoStart:
    "Opa, jovem, já te conheço! 😄 Toca no botão aí embaixo que eu gero seus convites para os grupos.",
  convites: (minutos: number) =>
    `Bora, jovem! Aqui estão seus convites 🎟️ Cada link é só seu, vale uma entrada e expira em ${minutos} minutos.`,
  semChatsProtegidos: "Ainda não tem nenhum grupo configurado, jovem. Fala com um admin: /ajuda",
  conviteFalhou: (n: number) =>
    `⚠️ Não consegui gerar ${n} convite(s). Os admins já foram avisados.`,
  precisaVerificarAntes:
    "Tá elegante, jovem 👀 Primeiro pega o cordão: manda /start pra verificar pela Intra.",

  linkExpirado: "Esse link venceu, jovem. Elegante assim não dá 😅 Manda /start que eu gero outro.",
  pedidoExpirado:
    "Seu pedido pra entrar ficou parado tempo demais e eu precisei recusar, jovem. " +
    "Sem estresse: é só pedir pra entrar de novo ou mandar /start aqui 😉",

  negado: (motivo: DenyReason): string => {
    switch (motivo) {
      case "pisciner_ou_sem_cursus":
        return (
          "Calma, jovem! Parece que você ainda está na Piscine. A comunidade é para cadetes e alumni, " +
          "então por enquanto você vai ter que continuar elegante 😅 Boa sorte na Piscine! 🏊 " +
          "Quando virar cadete, volta aqui que eu te dou o cordão."
        );
      case "cursus_nao_iniciado":
        return (
          "Quase lá, jovem! Seu 42cursus ainda não começou, então por enquanto segue elegante 😅 " +
          "Assim que começar, manda /start que eu te dou o cordão."
        );
      case "campus_nao_permitido":
        return (
          "Opa, jovem, tá elegante por aqui 👀 Essa comunidade é da 42 São Paulo e não achei esse " +
          "campus na sua conta. Se achar que é engano, fala com um admin: /ajuda"
        );
      case "blackhole":
      case "cursus_encerrado":
      case "conta_inativa":
      case "conta_nao_encontrada":
        return (
          "Ih, jovem, tá elegante… não consegui confirmar um cursus ativo na sua conta. " +
          "Se achar que é engano, fala com um admin: /ajuda"
        );
      case "conta_compartilhada":
        return (
          "Tá elegante, jovem 👀 Essa conta da Intra já está ligada a outro Telegram. " +
          "Cada login vale um cordão só. Se isso for engano, fala com um admin: /ajuda"
        );
      case "denylist":
        return "Desculpa, jovem, não consigo liberar sua entrada. Se quiser conversar, fala com um admin: /ajuda";
    }
  },
  revisao: "Se quiser pedir uma revisão, fala com um admin: /ajuda",

  // ---------- comandos de usuário ----------
  start:
    "Fala, jovem! 👋 Eu sou o <b>Flavinho</b>, o porteiro da 42 Comunidade. " +
    "Aqui só entra cadete ou alumni da 42, e quem confirma isso é a Intra.",
  statusVerificado: (login: string, status: string, ate: Date) =>
    `Tudo certo, jovem! ✅ Você está verificado como <b>${escapeHtml(login)}</b> (${escapeHtml(status)}).\n` +
    `Próxima checagem automática até ${dataBr(ate)}.`,
  statusVencido: (login: string) =>
    `Jovem <b>${escapeHtml(login)}</b>, sua verificação precisa ser renovada. Manda /start 😉`,
  statusRevogado:
    "Tá elegante, jovem 👀 Na última checagem não consegui confirmar seu acesso. " +
    "Manda /start pra verificar de novo ou fala com um admin: /ajuda",
  statusNaoVerificado:
    "Você ainda não pegou o cordão, jovem 👀 Manda /start pra verificar pela Intra.",
  links: "Links úteis da comunidade 👇",
  grupos: "Os grupos da 42 Comunidade 👇",

  // ---------- peerfinder ----------
  ondeUso:
    "Uso: <code>/onde login</code> (login da Intra) ou <code>/onde @usuario</code> (@ do Telegram). " +
    "Ex.: <code>/onde caide-so</code>",
  ondeArrobaDesconhecido: (arroba: string) =>
    `Não conheço ${escapeHtml(arroba)}, jovem. O @ só funciona com quem já pegou o cordão comigo; ` +
    "tenta pelo login da Intra.",
  ondeOnline: (login: string, host: string, desde: string) =>
    `📍 <b>${escapeHtml(login)}</b> está no campus, em <code>${escapeHtml(host)}</code> desde ${desde}.`,
  ondeOutroCampus: (login: string, host: string, campusId: number) =>
    `📍 <b>${escapeHtml(login)}</b> está logado em <code>${escapeHtml(host)}</code>, mas em outro campus (${campusId}).`,
  ondeOffline: (login: string, quando: string, host: string) =>
    `💤 <b>${escapeHtml(login)}</b> não está logado agora. Última vez: ${quando}, em <code>${escapeHtml(host)}</code>.`,
  ondeNunca: (login: string) => `<b>${escapeHtml(login)}</b> nunca logou num computador do campus.`,
  ondeNaoEncontrado: (login: string) =>
    `Não achei <b>${escapeHtml(login)}</b> na Intra. Confere o login, jovem.`,
  ondeErro: "A Intra não respondeu agora. Tenta de novo daqui a pouco.",

  // ---------- proteção de grupos (admins) ----------
  novoChat: (title: string, chatId: number) =>
    `🆕 Fui adicionado como admin ao chat <b>${escapeHtml(title)}</b> (id <code>${chatId}</code>). ` +
    "Quer que eu proteja este grupo? A partir daí, só entra quem tem o cordão.",
  botaoProteger: "✅ Proteger este grupo",
  botaoIgnorar: "Ignorar",
  protegido: (title: string, by: string) =>
    `✅ <b>${escapeHtml(title)}</b> agora é protegido (por ${escapeHtml(by)}).\n` +
    "Confira: grupo privado, link de convite com aprovação de admin, sem links antigos de entrada direta. " +
    "Depois rode /sincronizar.",
  desprotegido: (title: string, by: string) =>
    `🔓 <b>${escapeHtml(title)}</b> não é mais protegido (por ${escapeHtml(by)}). ` +
    "Eu paro de controlar a entrada lá; quem já está no grupo continua.",
  ignorado: (title: string, by: string) =>
    `Ok, não vou proteger <b>${escapeHtml(title)}</b> (${escapeHtml(by)}). Se mudar de ideia: /proteger`,
  naoProtegerAdmin: "O chat de admins não pode ser protegido: é onde ficam os alertas e comandos.",
  soAdmins: "Só admins do bot podem fazer isso.",
  escolhaProteger: "Qual grupo eu devo proteger? (só aparecem grupos onde já estou)",
  escolhaDesproteger: "Qual grupo eu devo deixar de proteger?",
  nenhumParaProteger:
    "Não conheço nenhum grupo sem proteção. Me adicione como admin no grupo e eu aviso aqui.",
  nenhumProtegido: "Nenhum grupo protegido no momento.",

  abraPrivado: (botUsername: string) =>
    `Não consegui te responder no privado, jovem. Abre @${escapeHtml(botUsername)}, manda /start e tenta de novo.`,

  // ---------- descrição dos grupos ----------
  descricaoUso:
    "Mande <code>/descricao seu texto</code> <b>dentro do grupo</b> que você quer descrever. " +
    "Eu apago o comando de lá e te confirmo aqui. <code>/descricao</code> sozinho mostra a atual; " +
    "<code>/descricao apagar</code> volta a usar a descrição do Telegram.",
  descricaoAtual: (title: string, text: string | null) =>
    text
      ? `📝 Descrição de <b>${escapeHtml(title)}</b> no /grupos:\n\n${escapeHtml(text)}`
      : `<b>${escapeHtml(title)}</b> ainda não tem descrição. Mande <code>/descricao seu texto</code> no grupo.`,
  descricaoSalva: (title: string, text: string) =>
    `✅ Descrição de <b>${escapeHtml(title)}</b> salva. É assim que vai aparecer no /grupos:\n\n${escapeHtml(text)}`,
  descricaoRemovida: (title: string) =>
    `🗑️ Descrição de <b>${escapeHtml(title)}</b> apagada. Volto a usar a do Telegram, se houver.`,
  descricaoLonga: (max: number) =>
    `Essa descrição passou de ${max} caracteres. Encurta um pouco, jovem.`,

  // ---------- admins do bot ----------
  botaoTornarAdmin: "➕ Tornar admin",
  adminAdicionado: (who: string, id: number, by: string) =>
    `✅ ${escapeHtml(who)} (<code>${id}</code>) agora é admin do bot (por ${escapeHtml(by)}). ` +
    'Os comandos já funcionam; para o menu "/" aparecer no privado, a pessoa precisa ter dado /start no bot.',
  adminRemovido: (who: string, by: string) =>
    `🗑️ ${escapeHtml(who)} não é mais admin do bot (por ${escapeHtml(by)}).`,
  naoRemoverDono:
    "Esse é um dono do bot (ADMIN_IDS no GitHub) e não pode ser removido pelo Telegram.",
  jaEhAdmin: (who: string) => `${escapeHtml(who)} já é admin do bot.`,
  listaAdmins: (lines: string[]) =>
    `🛠️ <b>Admins do bot</b>\n${lines.join("\n")}\n\n` +
    "Donos vêm do ADMIN_IDS no GitHub e não podem ser removidos aqui. " +
    "Para adicionar: responda uma mensagem da pessoa com /novo_admin, ou /novo_admin &lt;id ou @user&gt;.",
  usoNovoAdmin:
    "Uso: responda uma mensagem da pessoa com /novo_admin, ou /novo_admin &lt;telegram_id&gt;, " +
    "ou /novo_admin @user (o @ só funciona se eu já tiver visto a pessoa). " +
    "Dica: se ela mandar /help aqui no chat de admins, aparece um botão para tornar admin.",
  usoRemoverAdmin:
    "Uso: responda uma mensagem da pessoa com /remover_admin, ou /remover_admin &lt;telegram_id | @user&gt;. " +
    "Ou use /admins e toque no botão.",
  semDescricao: "<i>(sem descrição ainda)</i>",
  gruposVerificado: "Quer entrar? Toca no botão que eu gero seus convites 🎟️",
  gruposNaoVerificado: "Pra entrar, primeiro pega o cordão: manda /start 😉",
  privacidade:
    "🔒 <b>Privacidade (LGPD)</b>\n\n" +
    "<b>O que eu guardo:</b> seu ID e @ do Telegram, seu login e ID da Intra, seu status " +
    "(cadete, alumni, staff ou liberação manual), seu campus e as datas de verificação e consentimento.\n\n" +
    "<b>Pra quê:</b> controlar o acesso aos grupos da 42 Comunidade e revalidar o acesso " +
    "de tempos em tempos. Também uso a ligação entre seu @ e seu login no peerfinder: quem tem o " +
    "cordão pode mandar <code>/onde @seu_usuario</code> pra ver em qual computador do campus você está " +
    "(a localização vem da Intra na hora; eu não guardo).\n\n" +
    "<b>O que eu NÃO guardo:</b> senha (eu nunca vejo), tokens, e-mail, nome, foto, telefone ou notas.\n\n" +
    "Registros de verificações negadas são apagados em até 90 dias.\n" +
    "Quer apagar tudo? Manda /apagar_dados.",
  apagarConfirmar:
    "Tem certeza, jovem? Isso apaga seus dados e te remove de todos os grupos da comunidade. " +
    "Pra voltar depois, é só verificar de novo.",
  botaoApagarSim: "Sim, apagar tudo",
  botaoApagarNao: "Cancelar",
  apagado: "Pronto, jovem. Seus dados foram apagados e você saiu dos grupos. Até mais! 👋",
  apagarCancelado: "Beleza, jovem, não apaguei nada 😉",
  ajuda:
    "Precisa de ajuda, jovem? Fala com um dos admins da comunidade no privado ou manda mensagem " +
    "no grupo Geral. Se for problema com a verificação, conta seu login da Intra que a gente resolve.",
  rateLimited: "Calma, jovem, uma coisa de cada vez 😅 Tenta de novo em um minutinho.",
  apenasPrivado: "Esse comando é só no privado, jovem 😉",

  // ---------- /vincular ----------
  usoVincular:
    "Uso: <code>/vincular login @usuario</code> (ou o ID do Telegram, ou respondendo uma mensagem da pessoa).\n" +
    "Serve pra quem a Intra não deixa logar, como em freeze. Confirme antes que o login é mesmo da pessoa.",
  vincularNaoAchei: (who: string) =>
    `Não conheço <b>${escapeHtml(who)}</b>: pelo @ só acho quem já vi nos grupos ou já verificou. ` +
    "Use o ID do Telegram (a pessoa descobre no @userinfobot) ou responda uma mensagem dela.",
  vinculado: (login: string, who: string, dmSent: boolean) =>
    `🔗 <b>${escapeHtml(login)}</b> agora está ligado a ${escapeHtml(who)} e tem o cordão. ` +
    (dmSent
      ? "Mandei os links e o botão de convites no privado."
      : "Não consegui mandar DM: peça pra pessoa abrir o bot e mandar /start pra pegar os convites."),
  vincularNegado: (login: string, motivo: DenyReason) =>
    `❌ Não vinculei <b>${escapeHtml(login)}</b>: ${motivoAdmin[motivo]}.`,
  vincularOcupado: (who: string, login: string) =>
    `❌ Não vinculei: ${escapeHtml(who)} já está ligado ao login <b>${escapeHtml(login)}</b>.`,
  vinculadoAviso:
    "Um admin ligou esse login ao seu Telegram. Pra ver o que eu guardo, manda /privacidade; " +
    "se não for você ou quiser apagar tudo, manda /apagar_dados.",
  erroIntra: (error: string) => `Erro ao consultar a Intra: ${escapeHtml(error)}`,

  // ---------- avisos nos chats ----------
  avisoGrandfather: (prazo: Date, botUsername: string) =>
    `Jovens, tem gente elegante por aqui 👀 Quem entrou antes de mim, faz /start comigo no privado ` +
    `(@${escapeHtml(botUsername)}) até ${dataBr(prazo)} para pegar o cordão.`,

  // ---------- DM de remoção ----------
  removido:
    "Oi, jovem. Na revalidação periódica não consegui mais confirmar seu acesso pela Intra, então " +
    "precisei te tirar dos grupos da 42 Comunidade. Se achar que é engano, manda /start ou /ajuda 💙",
  removidoNaoVerificado:
    "Oi, jovem. O prazo pra verificar pela Intra acabou e precisei te tirar dos grupos da 42 Comunidade. " +
    "Sem ressentimentos: manda /start aqui que eu te devolvo o cordão 💙",

  // ---------- páginas HTML (callback do OAuth) ----------
  paginaSucessoTitulo: "Tudo certo, jovem! ✅",
  paginaSucesso: "Verificação concluída. Pode voltar ao Telegram.",
  paginaNegadaTitulo: "Não deu dessa vez",
  paginaNegada: "Mandei os detalhes no Telegram. Pode voltar pra lá.",
  paginaExpiradaTitulo: "Link vencido",
  paginaErroTitulo: "Ops!",
  paginaErro: "Algo deu errado do nosso lado. Tenta de novo pelo Telegram com /start.",
  paginaCancelada: "Login cancelado. Quando quiser, é só mandar /start no Telegram.",
  paginaRateLimited: "Muitas tentativas seguidas. Espera um minutinho e tenta de novo.",
  paginaCodigoVencido:
    "Esse login demorou demais ou a página foi recarregada, e a Intra não aceitou. " +
    "Sem estresse: volta pro Telegram, manda /start e faz o login de novo.",
  paginaIntraForaTitulo: "A Intra não respondeu",
  paginaIntraFora:
    "A Intra parece estar fora do ar ou lenta agora. Tenta de novo daqui a alguns minutos.",

  // ---------- alertas aos admins sobre a Intra ----------
  alertaSecret:
    "🔑 <b>A Intra recusou o SECRET do app</b> (invalid_client): ninguém consegue logar nem ser revalidado. " +
    "Abra o app FlavinhoBot em profile.intra.42.fr/oauth/applications, copie o SECRET válido " +
    "(ou o NEXT SECRET) e atualize <code>INTRA_CLIENT_SECRET</code> (ou <code>INTRA_CLIENT_SECRET_NEXT</code>) " +
    "no GitHub; depois rode o deploy.",
  alertaSecretRotacao:
    "🔄 <b>O SECRET atual da Intra foi recusado, mas o NEXT funcionou</b>, então o login continua normal. " +
    "Quando der: copie o valor de <code>INTRA_CLIENT_SECRET_NEXT</code> para <code>INTRA_CLIENT_SECRET</code> " +
    "no GitHub e, quando a Intra mostrar um novo NEXT SECRET, coloque-o em <code>INTRA_CLIENT_SECRET_NEXT</code>.",
  alertaIntraFora: (onde: string) =>
    `🌩️ A Intra não respondeu em <b>${escapeHtml(onde)}</b> (fora do ar, lenta ou limitando). ` +
    "Não é preciso fazer nada; se continuar por horas, confira status da 42.",
} as const;

const commandList = (list: CommandInfo[], suffix = ""): string =>
  list
    .map(
      (c) =>
        `/${c.command}${suffix}${c.usage ? ` ${escapeHtml(c.usage)}` : ""}: ${escapeHtml(c.description)}`,
    )
    .join("\n");

export const help = {
  /** Admin, no privado ou no chat de admins. Em grupo, os comandos precisam do @ do bot. */
  admin: (commands: CommandInfo[], botUsername: string, inGroup: boolean): string =>
    "🛠️ <b>Comandos de admin</b>\n\n" +
    commandList(commands) +
    "\n\n" +
    (inGroup
      ? `Aqui no grupo o @ do bot é opcional: <code>/stats</code> e <code>/stats@${escapeHtml(botUsername)}</code> funcionam igual.`
      : "Esses comandos funcionam aqui no privado e no chat de admins.") +
    "\nNos grupos protegidos eles também funcionam: eu apago o comando do grupo e respondo no seu privado." +
    "\nPara mudar a descrição de um grupo, edite a descrição no próprio Telegram e rode /sincronizar.",

  /** Alguém fora de ADMIN_IDS pedindo /help no chat de admins. */
  naoAdmin: (userId: number, firstName: string): string =>
    `${escapeHtml(firstName)}, você ainda não está na lista de admins do bot, então os comandos de admin não funcionam pra você. ` +
    `Seu ID é <code>${userId}</code>: um admin pode tocar no botão abaixo para te incluir.`,

  /** Membro comum, no privado. */
  usuario: (commands: CommandInfo[]): string =>
    "Fala, jovem! 👋 Isso aqui é o que eu sei fazer:\n\n" +
    commandList(commands) +
    "\n\nTravou em algo? Manda /ajuda.",

  /** Dentro de um grupo protegido (visível para todos do grupo). */
  grupo: (botUsername: string): string => {
    const bot = escapeHtml(botUsername);
    return (
      "Oi, jovens! 👋 Eu sou o <b>Flavinho</b>, o porteiro da 42 Comunidade. " +
      "Todo mundo aqui passou pela verificação da Intra: só entra cadete ou alumni da 42.\n\n" +
      `No meu privado (@${bot}) dá pra:\n` +
      "• /grupos: ver todos os grupos da comunidade e do que cada um trata\n" +
      "• /start: pegar convites para os outros grupos\n" +
      "• /status: ver até quando vale sua verificação\n" +
      "• /privacidade e /apagar_dados: seus dados, suas regras\n\n" +
      "Dúvidas ou problemas? Fala com um admin."
    );
  },
};

/** Texto curto para logs/admins (sem PII). */
export const motivoAdmin: Record<DenyReason, string> = {
  campus_nao_permitido: "campus não permitido",
  pisciner_ou_sem_cursus: "pisciner / sem 42cursus",
  cursus_nao_iniciado: "42cursus não iniciado",
  blackhole: "provável blackhole",
  cursus_encerrado: "cursus encerrado",
  conta_inativa: "conta inativa (possível ban)",
  denylist: "denylist",
  conta_compartilhada: "Intra já ligada a outro Telegram",
  conta_nao_encontrada: "conta não encontrada na Intra",
};
