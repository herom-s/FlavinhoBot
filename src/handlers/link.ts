import type { Bot } from "grammy";
import { errorMessage } from "../logger";
import { msg } from "../messages";
import { linkMember } from "../services/access";
import type { Services } from "../services/context";
import { adminReply, adminScope } from "./adminScope";
import { findTarget, repliedTarget } from "./admins";
import { LOGIN_RE } from "./peerfinder";

/** /vincular <login> <@user | id>, ou respondendo uma mensagem da pessoa. */
export function registerLink(bot: Bot, s: Services): void {
  bot.filter(adminScope(s)).command("vincular", async (ctx) => {
    const [login = "", who] = ctx.match.trim().split(/\s+/);
    if (!LOGIN_RE.test(login)) return void (await adminReply(s, ctx, msg.usoVincular));
    const target = who ? await findTarget(s, who) : repliedTarget(ctx);
    if (!target) {
      return void (await adminReply(s, ctx, who ? msg.vincularNaoAchei(who) : msg.usoVincular));
    }

    let user;
    try {
      user = await s.intra.getUser(login.toLowerCase());
    } catch (err) {
      return void (await adminReply(s, ctx, msg.erroIntra(errorMessage(err).slice(0, 120))));
    }
    if (!user) return void (await adminReply(s, ctx, msg.ondeNaoEncontrado(login)));

    const label = target.label ?? String(target.id);
    const outcome = await linkMember(s, target, user, ctx.from!.id);
    switch (outcome.kind) {
      case "linked":
        return void (await adminReply(s, ctx, msg.vinculado(user.login, label, outcome.dmSent)));
      case "denied":
        return void (await adminReply(s, ctx, msg.vincularNegado(user.login, outcome.motivo)));
      case "telegram_taken":
        return void (await adminReply(s, ctx, msg.vincularOcupado(label, outcome.login)));
    }
  });
}
