import { Bot, type Api } from "grammy";
import type { UserFromGetMe } from "grammy/types";
import { IntraClient } from "./auth/intraClient";
import { redirectUri } from "./auth/oauth";
import type { Config } from "./config";
import type { Repository } from "./db/repository";
import { registerAdminGroupCleanup } from "./handlers/adminScope";
import { registerAdmins } from "./handlers/admins";
import { registerAdminCommands } from "./handlers/commands.admin";
import { registerUserCommands } from "./handlers/commands.user";
import { registerChatMember } from "./handlers/chatMember";
import { registerHelp } from "./handlers/help";
import { registerJoinRequest } from "./handlers/joinRequest";
import { registerLink } from "./handlers/link";
import { registerProtection } from "./handlers/protection";
import type { Services } from "./services/context";
import { msg } from "./messages";
import { alertAdmins, reportError } from "./services/telegram";

export interface AppOptions {
  config: Config;
  repo: Repository;
  intra?: IntraClient;
  botInfo?: UserFromGetMe;
  now?: () => Date;
  /** Hook para testes interceptarem chamadas à Bot API. */
  configureApi?: (api: Api) => void;
}

export interface App {
  bot: Bot;
  services: Services;
}

export function createApp(opts: AppOptions): App {
  const { config } = opts;
  const bot = new Bot(config.telegramBotToken, opts.botInfo ? { botInfo: opts.botInfo } : {});
  opts.configureApi?.(bot.api);

  const intra =
    opts.intra ??
    new IntraClient({
      baseUrl: config.intraApiBaseUrl,
      clientId: config.intraClientId,
      clientSecret: config.intraClientSecret,
      nextClientSecret: config.intraClientSecretNext,
      redirectUri: redirectUri(config.publicBaseUrl),
    });

  const services: Services = {
    config,
    repo: opts.repo,
    intra,
    api: bot.api,
    now: opts.now ?? (() => new Date()),
    botUsername: () => (bot.isInited() ? bot.botInfo.username : "FlavinhoBot"),
  };

  intra.onSecretFallback = () =>
    void alertAdmins(services, "intra_secret_rotation", msg.alertaSecretRotacao).catch(
      () => undefined,
    );

  registerChatMember(bot, services); // primeiro: só observa e chama next()
  registerJoinRequest(bot, services);
  registerAdminGroupCleanup(bot, services);
  registerHelp(bot, services);
  registerProtection(bot, services);
  registerAdmins(bot, services);
  registerLink(bot, services);
  registerAdminCommands(bot, services);
  registerUserCommands(bot, services);

  bot.catch(async (err) => {
    await reportError(
      services,
      `update:${Object.keys(err.ctx.update).find((k) => k !== "update_id")}`,
      err.error,
    );
  });

  return { bot, services };
}
