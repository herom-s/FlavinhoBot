import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IntraUser } from "../src/domain/eligibility";
import { resetUserRateLimit } from "../src/handlers/commands.user";
import { resetHelpRateLimit } from "../src/handlers/help";
import { resetAlertThrottle } from "../src/services/telegram";
import { resetAuthRateLimits } from "../src/http/authRoutes";
import { runDailyJobs } from "../src/jobs/reverify";
import blackhole from "./fixtures/blackhole.json";
import cadete from "./fixtures/cadete.json";
import pisciner from "./fixtures/pisciner.json";
import {
  ADMIN_CHAT,
  ADMIN_ID,
  APP_TOKEN,
  BASE_URL,
  CHAT_A,
  CHAT_B,
  botPromoted,
  callbackQuery,
  groupCommand,
  Harness,
  joinRequestUpdate,
  privateCommand,
  stateFromCall,
  USER_TOKEN,
  WEBHOOK_SECRET,
} from "./helpers/harness";

const USER = 4242;
const clone = (f: unknown) => structuredClone(f) as IntraUser;

let logs: string[];
beforeEach(() => {
  resetAuthRateLimits();
  resetHelpRateLimit();
  resetUserRateLimit();
  resetAlertThrottle();
  logs = [];
  for (const m of ["log", "warn", "error"] as const) {
    vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.join(" ")));
  }
});
afterEach(() => vi.restoreAllMocks());

/** Join request → botão → /auth/start → /auth/callback. Retorna a resposta do callback. */
async function verifyViaJoinRequest(h: Harness, userId: number, chatId: number) {
  await h.update(joinRequestUpdate(userId, chatId));
  const state = stateFromCall(h.callsOf("sendMessage").at(-1));
  const start = await h.request(`${BASE_URL}/auth/start?state=${state}`);
  expect(start.status).toBe(302);
  const location = new URL(start.headers.get("location")!);
  expect(location.origin + location.pathname).toBe("https://api.intra.42.fr/oauth/authorize");
  expect(location.searchParams.get("state")).toBe(state);
  expect(location.searchParams.get("redirect_uri")).toBe(`${BASE_URL}/auth/callback`);
  const callback = await h.request(`${BASE_URL}/auth/callback?code=abc&state=${state}`);
  return { state, callback };
}

describe("webhook", () => {
  it("retorna 401 sem o secret ou com secret errado", async () => {
    const h = new Harness();
    const body = JSON.stringify({ update_id: 1, ...privateCommand(USER, "/start") });
    expect((await h.request(`${BASE_URL}/webhook`, { method: "POST", body })).status).toBe(401);
    const wrong = await h.request(`${BASE_URL}/webhook`, {
      method: "POST",
      body,
      headers: { "x-telegram-bot-api-secret-token": `${WEBHOOK_SECRET}x` },
    });
    expect(wrong.status).toBe(401);
    expect(h.calls).toHaveLength(0);
  });

  it("aceita o secret certo e /health responde", async () => {
    const h = new Harness();
    expect((await h.update(privateCommand(USER, "/ajuda"))).status).toBe(200);
    expect(h.callsOf("sendMessage")).toHaveLength(1);
    expect((await h.request(`${BASE_URL}/health`)).status).toBe(200);
  });
});

describe("entrada via join request", () => {
  it("cadete ativo: DM com login, aprova após o callback e descarta o token", async () => {
    const h = new Harness();
    h.me = clone(cadete);
    await h.update(joinRequestUpdate(USER, CHAT_A));

    const dm = h.callsOf("sendMessage")[0]!;
    expect(dm.payload.chat_id).toBe(USER);
    expect(String(dm.payload.text)).toContain("elegante");
    expect(await h.repo.listJoinRequestsForUser(USER)).toHaveLength(1);

    const state = stateFromCall(dm);
    await h.request(`${BASE_URL}/auth/start?state=${state}`);
    const res = await h.request(`${BASE_URL}/auth/callback?code=abc&state=${state}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Tudo certo");

    const member = await h.repo.getMember(USER);
    expect(member).toMatchObject({ intraLogin: "cadete", status: "cadete_ativo", campusId: 20 });
    expect(h.callsOf("approveChatJoinRequest")).toEqual([
      { method: "approveChatJoinRequest", payload: { chat_id: CHAT_A, user_id: USER } },
    ]);
    expect(await h.repo.listJoinRequestsForUser(USER)).toHaveLength(0);
    const welcome = h.callsOf("sendMessage").at(-1)!;
    expect(String(welcome.payload.text)).toContain("Agora sim");
    expect(String(welcome.payload.text)).not.toContain("elegante");

    // nenhum token no banco nem nos logs
    const dump = h.sqlite.dumpAll();
    expect(dump).not.toContain(USER_TOKEN);
    expect(dump).not.toContain(APP_TOKEN);
    expect(dump).not.toContain(state);
    expect(logs.join("\n")).not.toContain(USER_TOKEN);
    expect(logs.join("\n")).not.toContain(String(USER));
  });

  it("verificação única: segundo chat é aprovado direto, sem novo login", async () => {
    const h = new Harness();
    h.me = clone(cadete);
    await verifyViaJoinRequest(h, USER, CHAT_A);
    const before = h.callsOf("sendMessage").length;

    await h.update(joinRequestUpdate(USER, CHAT_B));
    expect(h.callsOf("approveChatJoinRequest").at(-1)!.payload).toEqual({
      chat_id: CHAT_B,
      user_id: USER,
    });
    const dms = h.callsOf("sendMessage").slice(before);
    expect(dms).toHaveLength(1);
    expect(String(dms[0]!.payload.text)).toContain("já te conheço");
  });

  it("pisciner é recusado com mensagem da Piscine", async () => {
    const h = new Harness();
    h.me = clone(pisciner);
    const { callback } = await verifyViaJoinRequest(h, USER, CHAT_A);
    expect(callback.status).toBe(403);
    expect(h.callsOf("declineChatJoinRequest")[0]!.payload).toEqual({
      chat_id: CHAT_A,
      user_id: USER,
    });
    expect(String(h.callsOf("sendMessage").at(-1)!.payload.text)).toContain("Piscine");
    expect(await h.repo.getMember(USER)).toBeNull();
  });

  it("blackhole vencido é recusado", async () => {
    const h = new Harness();
    h.me = clone(blackhole);
    const { callback } = await verifyViaJoinRequest(h, USER, CHAT_A);
    expect(callback.status).toBe(403);
    expect(h.callsOf("approveChatJoinRequest")).toHaveLength(0);
    expect(await h.repo.countAuditSince("denied", "2000-01-01")).toBe(1);
  });

  it("uma conta da Intra não libera dois Telegrams e avisa os admins", async () => {
    const h = new Harness();
    h.me = clone(cadete);
    await verifyViaJoinRequest(h, USER, CHAT_A);
    const { callback } = await verifyViaJoinRequest(h, USER + 1, CHAT_A);
    expect(callback.status).toBe(403);
    expect(await h.repo.getMember(USER + 1)).toBeNull();
    expect(h.callsOf("declineChatJoinRequest").at(-1)!.payload.user_id).toBe(USER + 1);
    const alert = h.callsOf("sendMessage").find((c) => c.payload.chat_id === ADMIN_CHAT);
    expect(String(alert?.payload.text)).toContain("compartilhamento");
  });

  it("state reutilizado é rejeitado", async () => {
    const h = new Harness();
    h.me = clone(cadete);
    const { state } = await verifyViaJoinRequest(h, USER, CHAT_A);
    const again = await h.request(`${BASE_URL}/auth/callback?code=abc&state=${state}`);
    expect(again.status).toBe(400);
    expect(await again.text()).toContain("venceu");
    expect((await h.request(`${BASE_URL}/auth/start?state=${state}`)).status).toBe(400);
  });

  it("state expirado (>10 min) é rejeitado", async () => {
    const h = new Harness();
    h.me = clone(cadete);
    await h.update(joinRequestUpdate(USER, CHAT_A));
    const state = stateFromCall(h.callsOf("sendMessage")[0]);
    h.advance(10 * 60 * 1000 + 1);
    expect((await h.request(`${BASE_URL}/auth/start?state=${state}`)).status).toBe(400);
    expect((await h.request(`${BASE_URL}/auth/callback?code=abc&state=${state}`)).status).toBe(400);
    expect(h.intraCalls).toHaveLength(0);
  });

  it("state malformado nem chega no banco", async () => {
    const h = new Harness();
    expect((await h.request(`${BASE_URL}/auth/callback?code=x&state=' OR 1=1 --`)).status).toBe(
      400,
    );
  });

  it("aprovação idempotente: HIDE_REQUESTER_MISSING conta como sucesso", async () => {
    const h = new Harness();
    h.me = clone(cadete);
    await verifyViaJoinRequest(h, USER, CHAT_A);
    h.apiFailures.set("approveChatJoinRequest", {
      error_code: 400,
      description: "Bad Request: HIDE_REQUESTER_MISSING",
    });
    const res = await h.update(joinRequestUpdate(USER, CHAT_A));
    expect(res.status).toBe(200);
    expect(await h.repo.listJoinRequestsForUser(USER)).toHaveLength(0);
    expect(h.callsOf("sendMessage").some((c) => c.payload.chat_id === ADMIN_CHAT)).toBe(false);
  });

  it("denylist recusa direto", async () => {
    const h = new Harness();
    h.me = clone(cadete);
    await verifyViaJoinRequest(h, USER, CHAT_A);
    await h.update(privateCommand(ADMIN_ID, "/deny cadete compartilhou a conta"));
    expect(h.callsOf("unbanChatMember").map((c) => c.payload.chat_id)).toEqual([CHAT_A, CHAT_B]);

    await h.update(joinRequestUpdate(USER, CHAT_B));
    expect(h.callsOf("declineChatJoinRequest").at(-1)!.payload).toEqual({
      chat_id: CHAT_B,
      user_id: USER,
    });
  });

  it("ignora join requests de chats não protegidos", async () => {
    const h = new Harness();
    await h.update(joinRequestUpdate(USER, -999));
    expect(h.calls).toHaveLength(0);
  });
});

describe("erros da Intra no login", () => {
  async function loginAttempt(h: Harness) {
    h.me = clone(cadete);
    await h.update(joinRequestUpdate(USER, CHAT_A));
    const state = stateFromCall(h.callsOf("sendMessage").at(-1));
    return h.request(`${BASE_URL}/auth/callback?code=abc&state=${state}`);
  }
  const adminAlerts = (h: Harness) =>
    h
      .callsOf("sendMessage")
      .filter((c) => c.payload.chat_id === ADMIN_CHAT)
      .map((c) => String(c.payload.text));

  it("SECRET recusado e sem NEXT: alerta específico para os admins", async () => {
    const h = new Harness();
    h.validSecrets.clear();
    const res = await loginAttempt(h);
    expect(res.status).toBe(502);
    expect(adminAlerts(h).join("\n")).toContain("A Intra recusou o SECRET do app");
  });

  it("SECRET atual recusado, NEXT aceito: login funciona, avisa a rotação e passa a usar o NEXT", async () => {
    const h = new Harness({ INTRA_CLIENT_SECRET_NEXT: "secret-novo" });
    h.validSecrets.clear();
    h.validSecrets.add("secret-novo");
    const res = await loginAttempt(h);
    expect(res.status).toBe(200);
    expect(await h.repo.getMember(USER)).not.toBeNull();
    expect(h.tokenSecrets).toEqual(["intra-client-secret", "secret-novo"]);
    expect(adminAlerts(h).join("\n")).toContain("o NEXT funcionou");

    h.tokenSecrets.length = 0;
    await runDailyJobs(h.app.services); // token de app: já começa pelo NEXT
    await h.repo.upsertMember({
      ...(await h.repo.getMember(USER))!,
      lastCheckedAt: "2026-01-01T00:00:00.000Z",
    });
    h.intraUsers.set(100001, clone(cadete));
    await runDailyJobs(h.app.services);
    expect(h.tokenSecrets[0]).toBe("secret-novo");
  });

  it("code vencido (invalid_grant): a pessoa tenta de novo e os admins não são incomodados", async () => {
    const h = new Harness();
    h.intraQueue.push(new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }));
    const res = await loginAttempt(h);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("demorou demais");
    expect(adminAlerts(h)).toHaveLength(0);
  });

  it("Intra fora do ar: página explica e admins recebem um aviso", async () => {
    const h = new Harness();
    for (let i = 0; i < 4; i++) h.intraQueue.push(new Response("bad gateway", { status: 502 }));
    const res = await loginAttempt(h);
    expect(res.status).toBe(503);
    expect(await res.text()).toContain("fora do ar");
    expect(adminAlerts(h).join("\n")).toContain("A Intra não respondeu em <b>login</b>");
  });

  it("a revalidação diária também avisa quando o SECRET é recusado", async () => {
    const h = new Harness();
    await h.repo.upsertMember({
      telegramId: USER,
      telegramUsername: null,
      intraId: 100001,
      intraLogin: "cadete",
      status: "cadete_ativo",
      campusId: 20,
      verifiedAt: "2026-01-01T00:00:00.000Z",
      lastCheckedAt: "2026-01-01T00:00:00.000Z",
      consentAt: "2026-01-01T00:00:00.000Z",
      revokedReason: null,
    });
    h.validSecrets.clear();
    await runDailyJobs(h.app.services);
    expect(adminAlerts(h).join("\n")).toContain("A Intra recusou o SECRET do app");
  });
});

describe("fluxo /start", () => {
  it("verifica e depois gera convites de uso único para todos os chats", async () => {
    const h = new Harness();
    h.me = clone(cadete);
    await h.update(privateCommand(USER, "/start entrar"));
    const state = stateFromCall(h.callsOf("sendMessage").at(-1));
    expect((await h.request(`${BASE_URL}/auth/callback?code=abc&state=${state}`)).status).toBe(200);

    await h.update(callbackQuery(USER, "invites"));
    const invites = h.callsOf("createChatInviteLink");
    expect(invites.map((c) => c.payload.chat_id)).toEqual([CHAT_A, CHAT_B]);
    const expected = Math.floor(h.clock.getTime() / 1000) + 15 * 60;
    for (const c of invites) {
      expect(c.payload.member_limit).toBe(1);
      expect(c.payload.expire_date).toBe(expected);
    }
  });

  it("botão de convites exige verificação", async () => {
    const h = new Harness();
    await h.update(callbackQuery(USER, "invites"));
    expect(h.callsOf("createChatInviteLink")).toHaveLength(0);
    expect(String(h.callsOf("sendMessage")[0]!.payload.text)).toContain("elegante");
  });

  it("/apagar_dados apaga o membro e remove dos grupos", async () => {
    const h = new Harness();
    h.me = clone(cadete);
    await verifyViaJoinRequest(h, USER, CHAT_A);
    await h.update(privateCommand(USER, "/apagar_dados"));
    expect(await h.repo.getMember(USER)).not.toBeNull();
    await h.update(callbackQuery(USER, "apagar:sim"));
    expect(await h.repo.getMember(USER)).toBeNull();
    expect(h.callsOf("unbanChatMember")).toHaveLength(2);
    expect(h.sqlite.dumpAll()).not.toContain("cadete");
  });
});

describe("descrição dos grupos", () => {
  it("/grupos explica cada grupo com a descrição do Telegram (atualizada no /sincronizar)", async () => {
    const h = new Harness();
    await h.update(privateCommand(ADMIN_ID, "/sincronizar"));
    await h.update(privateCommand(USER, "/grupos"));
    const reply = h.callsOf("sendMessage").at(-1)!;
    const text = String(reply.payload.text);
    expect(text).toContain(`<b>Chat ${CHAT_A}</b>\nSobre o chat ${CHAT_A}`);
    expect(text).toContain(`<b>Chat ${CHAT_B}</b>\nSobre o chat ${CHAT_B}`);
    expect(text).toContain("/start");
    expect(reply.payload.reply_markup).toBeUndefined();
  });

  it("/grupos mostra a descrição inteira, mesmo longa (regras de um grupo, por exemplo)", async () => {
    const h = new Harness();
    const longa = `‼️ COMUNICADO ‼️\n\n${"Regra importante do grupo. ".repeat(25)}FIM-DAS-REGRAS`;
    await h.repo.setChatDescription(CHAT_A, longa, h.clock.toISOString());
    await h.update(privateCommand(USER, "/grupos"));
    expect(String(h.callsOf("sendMessage").at(-1)!.payload.text)).toContain("FIM-DAS-REGRAS");
  });

  it("/descricao no grupo: apaga o comando, salva, e vale por cima da do Telegram", async () => {
    const h = new Harness();
    await h.update(
      groupCommand(ADMIN_ID, CHAT_A, "/descricao Vagas e processos seletivos.\nSem spam."),
    );
    expect(h.callsOf("deleteMessage")[0]!.payload).toMatchObject({ chat_id: CHAT_A });
    expect(h.callsOf("sendMessage").at(-1)!.payload.chat_id).toBe(ADMIN_ID);

    await h.update(privateCommand(ADMIN_ID, "/sincronizar")); // Telegram devolve outra descrição
    await h.update(privateCommand(USER, "/grupos"));
    const text = String(h.callsOf("sendMessage").at(-1)!.payload.text);
    expect(text).toContain("Vagas e processos seletivos.\nSem spam.");
    expect(text).not.toContain(`Sobre o chat ${CHAT_A}`);

    await h.update(groupCommand(ADMIN_ID, CHAT_A, "/descricao apagar"));
    await h.update(privateCommand(USER, "/grupos"));
    expect(String(h.callsOf("sendMessage").at(-1)!.payload.text)).toContain(
      `Sobre o chat ${CHAT_A}`,
    );
  });

  it("/descricao fora de um grupo explica como usar; não-admin no grupo é ignorado", async () => {
    const h = new Harness();
    await h.update(privateCommand(ADMIN_ID, "/descricao qualquer coisa"));
    expect(String(h.callsOf("sendMessage").at(-1)!.payload.text)).toContain("dentro do grupo");
    const before = h.calls.length;
    await h.update(groupCommand(USER, CHAT_A, "/descricao hackeado"));
    expect(h.calls).toHaveLength(before);
  });

  it("grupo sem descrição aparece como tal, e verificado ganha o botão de convites", async () => {
    const h = new Harness();
    h.me = clone(cadete);
    await verifyViaJoinRequest(h, USER, CHAT_A);
    await h.update(privateCommand(USER, "/grupos"));
    const reply = h.callsOf("sendMessage").at(-1)!;
    expect(String(reply.payload.text)).toContain("sem descrição ainda");
    expect(JSON.stringify(reply.payload.reply_markup)).toContain('"callback_data":"invites"');
  });

  it("a mensagem de convites também explica os grupos", async () => {
    const h = new Harness();
    h.me = clone(cadete);
    await h.update(privateCommand(ADMIN_ID, "/sincronizar"));
    await verifyViaJoinRequest(h, USER, CHAT_A);
    await h.update(callbackQuery(USER, "invites"));
    const invites = h.callsOf("sendMessage").at(-1)!;
    expect(String(invites.payload.text)).toContain(`Sobre o chat ${CHAT_B}`);
  });

  it("o cron atualiza as descrições com o orçamento que sobra", async () => {
    const h = new Harness();
    const report = await runDailyJobs(h.app.services);
    expect(report.chatsRefreshed).toBe(2);
    const info = await h.repo.getChatInfo([CHAT_A]);
    expect(info.get(CHAT_A)?.description).toBe(`Sobre o chat ${CHAT_A}`);
  });
});

describe("/help", () => {
  const lastText = (h: Harness) => String(h.callsOf("sendMessage").at(-1)?.payload.text ?? "");

  it("admin no privado recebe os comandos de admin", async () => {
    const h = new Harness();
    await h.update(privateCommand(ADMIN_ID, "/help"));
    expect(lastText(h)).toContain("Comandos de admin");
    expect(lastText(h)).toContain("/allow &lt;login&gt; &lt;motivo&gt;");
    expect(lastText(h)).not.toContain("/allow@");
  });

  it("admin no chat de admins recebe os comandos sem exigir o @ do bot", async () => {
    const h = new Harness();
    await h.update(groupCommand(ADMIN_ID, ADMIN_CHAT, "/help@FlavinhoBot"));
    const reply = h.callsOf("sendMessage").at(-1)!;
    expect(reply.payload.chat_id).toBe(ADMIN_CHAT);
    expect(lastText(h)).toContain("/stats: ");
    expect(lastText(h)).not.toContain("/quem@");
    expect(lastText(h)).toContain("opcional");
  });

  it("membro no privado recebe só os comandos de usuário", async () => {
    const h = new Harness();
    await h.update(privateCommand(USER, "/help"));
    expect(lastText(h)).toContain("/grupos");
    expect(lastText(h)).not.toContain("/allow");
  });

  it("no grupo protegido explica o bot, respondendo à mensagem, no máximo 1x por minuto por pessoa", async () => {
    const h = new Harness();
    await h.update(groupCommand(USER, CHAT_A, "/help"));
    const reply = h.callsOf("sendMessage").at(-1)!;
    expect(reply.payload.chat_id).toBe(CHAT_A);
    expect(reply.payload.reply_parameters).toMatchObject({ message_id: 50 });
    expect(lastText(h)).toContain("porteiro");
    expect(lastText(h)).toContain("@FlavinhoBot");
    expect(lastText(h)).not.toContain("/allow");

    await h.update(groupCommand(USER, CHAT_A, "/help"));
    expect(h.callsOf("sendMessage")).toHaveLength(1);

    await h.update(groupCommand(USER + 1, CHAT_A, "/help"));
    expect(h.callsOf("sendMessage")).toHaveLength(2);
  });

  it("quem não é admin pedindo /help no chat de admins recebe o aviso com o próprio ID", async () => {
    const h = new Harness();
    await h.update(groupCommand(USER, ADMIN_CHAT, "/help"));
    expect(h.callsOf("sendMessage").at(-1)!.payload.chat_id).toBe(ADMIN_CHAT);
    expect(lastText(h)).toContain(`<code>${USER}</code>`);
    expect(JSON.stringify(h.callsOf("sendMessage").at(-1)!.payload.reply_markup)).toContain(
      `"callback_data":"addadmin:${USER}"`,
    );
    expect(lastText(h)).not.toContain("Comandos de admin");
  });

  it("admin pedindo /help num grupo protegido recebe a explicação pública, não a de admin", async () => {
    const h = new Harness();
    await h.update(groupCommand(ADMIN_ID, CHAT_B, "/help"));
    expect(lastText(h)).toContain("porteiro");
    expect(lastText(h)).not.toContain("Comandos de admin");
  });

  it("ignora /help em grupos que não são da comunidade", async () => {
    const h = new Harness();
    await h.update(groupCommand(USER, -777, "/help"));
    expect(h.calls).toHaveLength(0);
  });
});

describe("proteger grupos pelo Telegram", () => {
  const NEW_CHAT = -1003;
  const buttons = (call: { payload: Record<string, unknown> } | undefined) =>
    JSON.stringify(call?.payload.reply_markup ?? {});

  it("bot promovido num grupo novo pergunta no chat de admins, com botão de proteger", async () => {
    const h = new Harness();
    await h.update(botPromoted(NEW_CHAT, "Moradia"));
    const ask = h.callsOf("sendMessage").find((c) => c.payload.chat_id === ADMIN_CHAT)!;
    expect(String(ask.payload.text)).toContain("Moradia");
    expect(buttons(ask)).toContain(`"callback_data":"proteger:${NEW_CHAT}"`);
    expect(buttons(ask)).toContain(`"callback_data":"ignorar:${NEW_CHAT}"`);
  });

  it("admin toca em proteger: o grupo passa a ser protegido na hora", async () => {
    const h = new Harness();
    await h.update(botPromoted(NEW_CHAT, "Moradia"));
    await h.update(joinRequestUpdate(USER, NEW_CHAT));
    expect(await h.repo.listJoinRequestsForUser(USER)).toHaveLength(0);

    await h.update(callbackQuery(ADMIN_ID, `proteger:${NEW_CHAT}`));
    expect(String(h.callsOf("editMessageText").at(-1)!.payload.text)).toContain(
      "agora é protegido",
    );

    await h.update(joinRequestUpdate(USER, NEW_CHAT));
    expect(await h.repo.listJoinRequestsForUser(USER)).toHaveLength(1);
    expect((await h.request(`${BASE_URL}/health`).then((r) => r.json())) as object).toMatchObject({
      chats: 3,
    });
  });

  it("quem não é admin não consegue proteger", async () => {
    const h = new Harness();
    await h.update(botPromoted(NEW_CHAT, "Moradia"));
    await h.update(callbackQuery(USER, `proteger:${NEW_CHAT}`));
    expect(h.callsOf("answerCallbackQuery").at(-1)!.payload).toMatchObject({ show_alert: true });
    await h.update(joinRequestUpdate(USER, NEW_CHAT));
    expect(await h.repo.listJoinRequestsForUser(USER)).toHaveLength(0);
  });

  it("/desproteger tira um grupo do env da lista", async () => {
    const h = new Harness();
    await h.update(privateCommand(ADMIN_ID, "/desproteger"));
    expect(buttons(h.callsOf("sendMessage").at(-1))).toContain(`desproteger:${CHAT_B}`);

    await h.update(callbackQuery(ADMIN_ID, `desproteger:${CHAT_B}`));
    await h.update(joinRequestUpdate(USER, CHAT_B));
    expect(await h.repo.listJoinRequestsForUser(USER)).toHaveLength(0);
    await h.update(joinRequestUpdate(USER, CHAT_A));
    expect(await h.repo.listJoinRequestsForUser(USER)).toHaveLength(1);
  });

  it("/proteger lista os grupos conhecidos sem proteção, mas nunca o chat de admins", async () => {
    const h = new Harness();
    await h.update(botPromoted(NEW_CHAT, "Moradia"));
    await h.update(botPromoted(ADMIN_CHAT, "Admins"));
    await h.update(privateCommand(ADMIN_ID, "/proteger"));
    const list = buttons(h.callsOf("sendMessage").at(-1));
    expect(list).toContain(`proteger:${NEW_CHAT}`);
    expect(list).not.toContain(`proteger:${ADMIN_CHAT}`);
    expect(list).not.toContain(`proteger:${CHAT_A}`);
  });

  it("o chat de admins não pode ser protegido nem por botão forjado", async () => {
    const h = new Harness();
    await h.update(callbackQuery(ADMIN_ID, `proteger:${ADMIN_CHAT}`));
    expect(String(h.callsOf("editMessageText").at(-1)!.payload.text)).toContain("não pode");
    await h.update(groupCommand(USER, ADMIN_CHAT, "/help"));
    expect(String(h.callsOf("sendMessage").at(-1)!.payload.text)).not.toContain("porteiro");
  });
});

describe("admins pelo Telegram", () => {
  const OTHER = 777001;
  const stats = async (h: Harness, userId: number) => {
    const before = h.callsOf("sendMessage").length;
    await h.update(privateCommand(userId, "/stats"));
    return h.callsOf("sendMessage").length > before;
  };

  it("botão no /help do chat de admins torna a pessoa admin", async () => {
    const h = new Harness();
    expect(await stats(h, OTHER)).toBe(false);
    await h.update(callbackQuery(ADMIN_ID, `addadmin:${OTHER}`));
    expect(String(h.callsOf("editMessageText").at(-1)!.payload.text)).toContain("agora é admin");
    expect(h.callsOf("setMyCommands").at(-1)!.payload).toMatchObject({
      scope: { type: "chat", chat_id: OTHER },
    });
    expect(await stats(h, OTHER)).toBe(true);
  });

  it("quem não é admin não consegue tornar ninguém admin", async () => {
    const h = new Harness();
    await h.update(callbackQuery(USER, `addadmin:${USER}`));
    expect(h.callsOf("answerCallbackQuery").at(-1)!.payload).toMatchObject({ show_alert: true });
    expect(await stats(h, USER)).toBe(false);
  });

  it("/novo_admin respondendo uma mensagem, e /remover_admin tira de novo", async () => {
    const h = new Harness();
    const reply = privateCommand(ADMIN_ID, "/novo_admin");
    (reply.message as Record<string, unknown>).reply_to_message = {
      message_id: 3,
      date: 0,
      chat: reply.message.chat,
      from: { id: OTHER, is_bot: false, first_name: "Ana", username: "ana42" },
      text: "oi",
    };
    await h.update(reply);
    expect(String(h.callsOf("sendMessage").at(-1)!.payload.text)).toContain("@ana42");
    expect(await stats(h, OTHER)).toBe(true);

    await h.update(privateCommand(ADMIN_ID, `/remover_admin ${OTHER}`));
    expect(String(h.callsOf("sendMessage").at(-1)!.payload.text)).toContain("não é mais admin");
    expect(await stats(h, OTHER)).toBe(false);
  });

  it("/novo_admin @user só funciona para quem o bot já viu", async () => {
    const h = new Harness();
    await h.update(privateCommand(ADMIN_ID, "/novo_admin @desconhecido"));
    expect(String(h.callsOf("sendMessage").at(-1)!.payload.text)).toContain("Uso:");

    await h.repo.markSeen(OTHER, CHAT_A, "conhecido", h.clock.toISOString());
    await h.update(privateCommand(ADMIN_ID, "/novo_admin @conhecido"));
    expect(await stats(h, OTHER)).toBe(true);
  });

  it("donos (ADMIN_IDS) não podem ser removidos pelo Telegram", async () => {
    const h = new Harness();
    await h.update(privateCommand(ADMIN_ID, `/remover_admin ${ADMIN_ID}`));
    expect(String(h.callsOf("sendMessage").at(-1)!.payload.text)).toContain("dono");
    expect(await stats(h, ADMIN_ID)).toBe(true);
  });

  it("/admins lista donos e adicionados, com botão para remover os adicionados", async () => {
    const h = new Harness();
    await h.update(callbackQuery(ADMIN_ID, `addadmin:${OTHER}`));
    await h.update(privateCommand(ADMIN_ID, "/admins"));
    const last = h.callsOf("sendMessage").at(-1)!;
    expect(String(last.payload.text)).toContain(`${ADMIN_ID}</code> (dono)`);
    expect(JSON.stringify(last.payload.reply_markup)).toContain(`rmadmin:${OTHER}`);
    expect(JSON.stringify(last.payload.reply_markup)).not.toContain(`rmadmin:${ADMIN_ID}`);
  });
});

describe("comandos de admin nos grupos protegidos", () => {
  it("apaga o comando do grupo e responde no privado do admin", async () => {
    const h = new Harness();
    await h.update(groupCommand(ADMIN_ID, CHAT_A, "/stats"));
    expect(h.callsOf("deleteMessage")[0]!.payload).toEqual({ chat_id: CHAT_A, message_id: 50 });
    const replies = h.callsOf("sendMessage");
    expect(replies).toHaveLength(1);
    expect(replies[0]!.payload.chat_id).toBe(ADMIN_ID);
    expect(String(replies[0]!.payload.text)).toContain("Estatísticas");
  });

  it("funciona com o @ do bot e com comandos de outros módulos (/admins, /proteger)", async () => {
    const h = new Harness();
    await h.update(groupCommand(ADMIN_ID, CHAT_B, "/admins@FlavinhoBot"));
    await h.update(groupCommand(ADMIN_ID, CHAT_B, "/proteger"));
    expect(h.callsOf("deleteMessage")).toHaveLength(2);
    expect(h.callsOf("sendMessage").every((c) => c.payload.chat_id === ADMIN_ID)).toBe(true);
  });

  it("/novo_admin respondendo a mensagem de alguém no grupo", async () => {
    const h = new Harness();
    const cmd = groupCommand(ADMIN_ID, CHAT_A, "/novo_admin");
    (cmd.message as Record<string, unknown>).reply_to_message = {
      message_id: 40,
      date: 0,
      chat: cmd.message.chat,
      from: { id: 888002, is_bot: false, first_name: "Bia", username: "bia42" },
      text: "oi",
    };
    await h.update(cmd);
    expect(String(h.callsOf("sendMessage").at(-1)!.payload.text)).toContain("@bia42");
    expect(h.callsOf("sendMessage").at(-1)!.payload.chat_id).toBe(ADMIN_ID);
  });

  it("quem não é admin: nada é apagado nem respondido", async () => {
    const h = new Harness();
    await h.update(groupCommand(USER, CHAT_A, "/stats"));
    expect(h.calls).toHaveLength(0);
  });

  it("/help continua público no grupo e não é apagado", async () => {
    const h = new Harness();
    await h.update(groupCommand(ADMIN_ID, CHAT_A, "/help"));
    expect(h.callsOf("deleteMessage")).toHaveLength(0);
    expect(h.callsOf("sendMessage")[0]!.payload.chat_id).toBe(CHAT_A);
  });

  it("em grupo que não é protegido, ignora", async () => {
    const h = new Harness();
    await h.update(groupCommand(ADMIN_ID, -555, "/stats"));
    expect(h.calls).toHaveLength(0);
  });
});

describe("peerfinder (/onde)", () => {
  const verify = (h: Harness) =>
    h.repo.upsertMember({
      telegramId: USER,
      telegramUsername: null,
      intraId: 1,
      intraLogin: "eu",
      status: "cadete_ativo",
      campusId: 20,
      verifiedAt: h.clock.toISOString(),
      lastCheckedAt: h.clock.toISOString(),
      consentAt: h.clock.toISOString(),
      revokedReason: null,
    });
  const ask = async (h: Harness, text: string) => {
    await h.update(privateCommand(USER, text));
    return String(h.callsOf("sendMessage").at(-1)!.payload.text);
  };

  it("mostra o computador de quem está logado agora", async () => {
    const h = new Harness();
    await verify(h);
    h.intraLocations.set("caide-so", [
      { host: "c1r2s3", begin_at: "2026-11-15T11:00:00.000Z", end_at: null, campus_id: 20 },
    ]);
    const text = await ask(h, "/onde caide-so");
    expect(text).toContain("<code>c1r2s3</code>");
    expect(text).toContain("15/11, 08:00");
    expect(h.intraCalls.at(-1)).toContain("sort=-begin_at");
  });

  it("quem não está logado, quem nunca logou e login inexistente", async () => {
    const h = new Harness();
    await verify(h);
    h.intraLocations.set("fora", [
      {
        host: "c2r1s1",
        begin_at: "2026-11-14T11:00:00.000Z",
        end_at: "2026-11-14T20:00:00.000Z",
        campus_id: 20,
      },
    ]);
    h.intraLocations.set("novato", []);
    expect(await ask(h, "/onde fora")).toContain("não está logado agora");
    expect(await ask(h, "/onde novato")).toContain("nunca logou");
    expect(await ask(h, "/peer ninguem")).toContain("Não achei");
  });

  it("aceita o @ do Telegram de quem tem o cordão", async () => {
    const h = new Harness();
    await verify(h);
    await h.repo.upsertMember({
      telegramId: 555,
      telegramUsername: "caide",
      intraId: 192627,
      intraLogin: "caide-so",
      status: "cadete_ativo",
      campusId: 20,
      verifiedAt: h.clock.toISOString(),
      lastCheckedAt: h.clock.toISOString(),
      consentAt: h.clock.toISOString(),
      revokedReason: null,
    });
    h.intraLocations.set("caide-so", [
      { host: "c3r4s5", begin_at: "2026-11-15T11:00:00.000Z", end_at: null, campus_id: 20 },
    ]);
    const text = await ask(h, "/onde @Caide");
    expect(text).toContain("@Caide (caide-so)");
    expect(text).toContain("<code>c3r4s5</code>");
  });

  it("@ de quem não tem o cordão não é resolvido (nem consulta a Intra)", async () => {
    const h = new Harness();
    await verify(h);
    await h.repo.markSeen(777, CHAT_A, "fantasma", h.clock.toISOString());
    expect(await ask(h, "/onde @fantasma")).toContain("Não conheço @fantasma");
    expect(h.intraCalls).toHaveLength(0);
  });

  it("admin usa no chat de admins (sem precisar do cordão) e num grupo protegido", async () => {
    const h = new Harness();
    h.intraLocations.set("caide-so", [
      { host: "c1r2s3", begin_at: "2026-11-15T11:00:00.000Z", end_at: null, campus_id: 20 },
    ]);
    await h.update(groupCommand(ADMIN_ID, ADMIN_CHAT, "/onde caide-so"));
    const inAdminChat = h.callsOf("sendMessage").at(-1)!;
    expect(inAdminChat.payload.chat_id).toBe(ADMIN_CHAT);
    expect(String(inAdminChat.payload.text)).toContain("<code>c1r2s3</code>");

    await h.update(groupCommand(ADMIN_ID, CHAT_A, "/peer caide-so"));
    expect(h.callsOf("deleteMessage").at(-1)!.payload).toMatchObject({ chat_id: CHAT_A });
    expect(h.callsOf("sendMessage").at(-1)!.payload.chat_id).toBe(ADMIN_ID);
  });

  it("exige o cordão e um login válido", async () => {
    const h = new Harness();
    expect(await ask(h, "/onde caide-so")).toContain("elegante");
    await verify(h);
    expect(await ask(h, "/onde")).toContain("Uso:");
    expect(h.intraCalls).toHaveLength(0);
  });
});

describe("/intra", () => {
  it("mostra os campos da Intra e a decisão do bot, sem gravar nada", async () => {
    const h = new Harness();
    h.intraUsers.set(100004, clone(blackhole));
    await h.update(privateCommand(ADMIN_ID, "/intra blackhole"));
    const text = String(h.callsOf("sendMessage").at(-1)!.payload.text);
    expect(text).toContain("❌ Não entra: provável blackhole");
    expect(text).toContain("<b>42cursus</b>");
    expect(text).toContain("⚫ blackhole 01/09/2025 (já passou há");
    expect(text).toContain("fim 01/09/2025");
    expect(text).not.toContain("freeze");
    expect(text).toContain("<b>Conta</b>: inativa");
    expect(text).not.toContain("Sem a liberação manual");
    expect(await h.repo.getMember(USER)).toBeNull();
  });

  it("com /allow, mostra também o que as regras sozinhas decidiriam", async () => {
    const h = new Harness();
    h.intraUsers.set(100004, clone(blackhole));
    await h.update(privateCommand(ADMIN_ID, "/allow blackhole freeze"));
    await h.update(privateCommand(ADMIN_ID, "/intra blackhole"));
    const text = String(h.callsOf("sendMessage").at(-1)!.payload.text);
    expect(text).toContain("✅ Pode entrar: liberação manual");
    expect(text).toContain("Sem a liberação manual: ❌ Não entra: provável blackhole");
    expect(text).toContain("Motivo da liberação: freeze");
  });

  it("não funciona para quem não é admin", async () => {
    const h = new Harness();
    h.intraUsers.set(100004, clone(blackhole));
    await h.update(privateCommand(USER, "/intra blackhole"));
    expect(h.calls).toHaveLength(0);
  });
});

describe("/vincular", () => {
  const lastText = (h: Harness) => String(h.callsOf("sendMessage").at(-1)!.payload.text);
  const setup = () => {
    const h = new Harness();
    const user = { ...clone(cadete), "active?": false }; // freeze com a conta inativa
    h.intraUsers.set(user.id, user);
    return { h, user };
  };

  it("dá o cordão sem OAuth, aprova o pedido pendente e registra o admin", async () => {
    const { h, user } = setup();
    await h.update(joinRequestUpdate(USER, CHAT_A));
    await h.update(privateCommand(ADMIN_ID, `/vincular cadete ${USER}`));
    expect(await h.repo.getMember(USER)).toMatchObject({
      intraId: user.id,
      status: "cadete_ativo",
      revokedReason: null,
    });
    expect(h.callsOf("approveChatJoinRequest")[0]!.payload).toMatchObject({
      chat_id: CHAT_A,
      user_id: USER,
    });
    expect(await h.repo.countAuditSince("linked", "2026-01-01")).toBe(1);

    await h.update(privateCommand(USER, "/start"));
    expect(h.callsOf("createChatInviteLink")).toHaveLength(2);
  });

  it("aceita @ de quem o bot já viu e recupera quem foi removido", async () => {
    const { h } = setup();
    await h.repo.markSeen(USER, CHAT_A, "maria", h.clock.toISOString());
    await h.update(privateCommand(ADMIN_ID, "/vincular cadete @maria"));
    await h.repo.updateMemberCheck(USER, h.clock.toISOString(), null, "conta_inativa");
    await h.update(privateCommand(ADMIN_ID, "/vincular cadete @maria"));
    expect(await h.repo.getMember(USER)).toMatchObject({
      telegramUsername: "maria",
      revokedReason: null,
    });
  });

  it("não vincula cursus encerrado, login de outro Telegram nem Telegram com outro login", async () => {
    const { h } = setup();
    h.intraUsers.set(100004, clone(blackhole));
    await h.update(privateCommand(ADMIN_ID, `/vincular blackhole ${USER}`));
    expect(await h.repo.getMember(USER)).toBeNull();

    await h.update(privateCommand(ADMIN_ID, `/vincular cadete ${USER}`));
    await h.update(privateCommand(ADMIN_ID, `/vincular cadete ${USER + 1}`));
    expect(await h.repo.getMember(USER + 1)).toBeNull();

    h.intraUsers.set(777, { ...clone(cadete), id: 777, login: "outro" });
    await h.update(privateCommand(ADMIN_ID, `/vincular outro ${USER}`));
    expect((await h.repo.getMember(USER))?.intraLogin).toBe("cadete");
  });

  it("num tópico, não confunde quem criou o tópico com a pessoa respondida", async () => {
    const { h } = setup();
    const cmd = privateCommand(ADMIN_ID, "/vincular cadete");
    const reply = {
      message_id: 3,
      date: 0,
      chat: cmd.message.chat,
      from: { id: USER, is_bot: false, first_name: "Ana" },
    };
    const message = cmd.message as Record<string, unknown>;
    message.reply_to_message = { ...reply, forum_topic_created: { name: "t", icon_color: 0 } };
    await h.update(cmd);
    expect(await h.repo.getMember(USER)).toBeNull();
    message.reply_to_message = { ...reply, text: "oi" };
    await h.update(cmd);
    expect(await h.repo.getMember(USER)).not.toBeNull();
  });

  it("avisa o admin quando a DM não chega, e ignora quem não é admin", async () => {
    const { h } = setup();
    await h.update(privateCommand(USER, `/vincular cadete ${USER}`));
    expect(await h.repo.getMember(USER)).toBeNull();
    h.apiFailures.set("sendMessage", { error_code: 403, description: "Forbidden" });
    await h.update(privateCommand(ADMIN_ID, `/vincular cadete ${USER}`));
    expect(lastText(h)).toContain("Não consegui mandar DM");
    expect(await h.repo.getMember(USER)).not.toBeNull();
  });
});

describe("/reverificar", () => {
  it("devolve o acesso a quem foi removido em freeze, sem novo login", async () => {
    const h = new Harness({ AUTO_REMOVE: "true" });
    const user = { ...clone(cadete), "active?": false };
    h.intraUsers.set(user.id, user);
    await h.update(privateCommand(ADMIN_ID, `/vincular cadete ${USER}`));
    await h.repo.updateMemberCheck(USER, h.clock.toISOString(), null, "conta_inativa");
    await h.update(privateCommand(ADMIN_ID, "/reverificar cadete"));
    await h.update(privateCommand(USER, "/start"));
    expect(h.callsOf("createChatInviteLink")).toHaveLength(2);
    expect(h.callsOf("unbanChatMember")).toHaveLength(0);
  });
});

describe("/stats por grupo", () => {
  it("mostra total, com cordão e sem cordão, contando quem já estava no grupo e verificou", async () => {
    const h = new Harness();
    const lineFor = async (chatId: number) => {
      await h.update(privateCommand(ADMIN_ID, "/stats"));
      return (
        String(h.callsOf("sendMessage").at(-1)!.payload.text)
          .split("\n")
          .find((l) => l.includes(`Chat ${chatId}`)) ?? ""
      );
    };
    await h.update(privateCommand(ADMIN_ID, "/sincronizar"));
    expect(await lineFor(CHAT_A)).toContain("9 membros · ✅ 0 com cordão · ❌ 9 sem cordão");

    // verifica pelo /start (sem join request): o bot descobre que a pessoa já está nos grupos
    h.me = clone(cadete);
    await h.update(privateCommand(USER, "/start"));
    const state = stateFromCall(h.callsOf("sendMessage").at(-1));
    await h.request(`${BASE_URL}/auth/callback?code=abc&state=${state}`);
    expect(await lineFor(CHAT_A)).toContain("9 membros · ✅ 1 com cordão · ❌ 8 sem cordão");
    expect(await lineFor(CHAT_B)).toContain("✅ 1 com cordão");
  });
});

describe("comandos de admin", () => {
  it("não funcionam para não-admins", async () => {
    const h = new Harness();
    for (const cmd of [
      "/stats",
      "/allow fulano motivo",
      "/deny fulano motivo",
      "/pendentes",
      "/sincronizar",
    ]) {
      await h.update(privateCommand(USER, cmd));
    }
    expect(h.calls).toHaveLength(0);
    expect(await h.repo.getOverride("fulano")).toBeNull();
  });

  it("funcionam para admins", async () => {
    const h = new Harness();
    await h.update(privateCommand(ADMIN_ID, "/stats"));
    expect(String(h.callsOf("sendMessage")[0]!.payload.text)).toContain("Estatísticas");
    await h.update(privateCommand(ADMIN_ID, "/allow fulano caso especial"));
    expect(await h.repo.getOverride("fulano")).toMatchObject({ type: "allow", addedBy: ADMIN_ID });
  });

  it("allowlist libera pisciner aprovado pelos admins", async () => {
    const h = new Harness();
    h.me = clone(pisciner);
    await h.update(privateCommand(ADMIN_ID, "/allow pisciner monitor da piscine"));
    const { callback } = await verifyViaJoinRequest(h, USER, CHAT_A);
    expect(callback.status).toBe(200);
    expect((await h.repo.getMember(USER))?.status).toBe("override");
  });

  it("/sincronizar confere permissões em todos os chats", async () => {
    const h = new Harness();
    await h.update(privateCommand(ADMIN_ID, "/sincronizar"));
    expect(h.callsOf("getChatMember")).toHaveLength(2);
    const text = String(h.callsOf("sendMessage").at(-1)!.payload.text);
    expect(text.match(/✅/g)).toHaveLength(2);
  });
});

describe("cron diário", () => {
  async function seedMember(h: Harness, user: IntraUser, telegramId: number, checkedAt: string) {
    await h.repo.upsertMember({
      telegramId,
      telegramUsername: null,
      intraId: user.id,
      intraLogin: user.login,
      status: "cadete_ativo",
      campusId: 20,
      verifiedAt: checkedAt,
      lastCheckedAt: checkedAt,
      consentAt: checkedAt,
      revokedReason: null,
    });
    h.intraUsers.set(user.id, user);
  }

  it("revoga quem caiu no blackhole e avisa os admins (AUTO_REMOVE=false)", async () => {
    const h = new Harness();
    await seedMember(h, clone(blackhole), USER, "2026-09-01T00:00:00.000Z");
    await seedMember(h, clone(cadete), USER + 1, "2026-09-01T00:00:00.000Z");
    await runDailyJobs(h.app.services);

    expect((await h.repo.getMember(USER))?.revokedReason).toBe("blackhole");
    expect((await h.repo.getMember(USER + 1))?.revokedReason).toBeNull();
    expect((await h.repo.getMember(USER + 1))?.lastCheckedAt).toBe(h.clock.toISOString());
    expect(h.callsOf("unbanChatMember")).toHaveLength(0);
    const alert = h.callsOf("sendMessage").find((c) => c.payload.chat_id === ADMIN_CHAT);
    expect(String(alert?.payload.text)).toContain("blackhole");

    // revogado não é aprovado direto
    await h.update(joinRequestUpdate(USER, CHAT_A));
    expect(h.callsOf("approveChatJoinRequest")).toHaveLength(0);
  });

  it("remove sem banir quando AUTO_REMOVE=true", async () => {
    const h = new Harness({ AUTO_REMOVE: "true" });
    await seedMember(h, clone(blackhole), USER, "2026-09-01T00:00:00.000Z");
    await runDailyJobs(h.app.services);
    expect(h.callsOf("unbanChatMember").map((c) => c.payload)).toEqual([
      { chat_id: CHAT_A, user_id: USER },
      { chat_id: CHAT_B, user_id: USER },
    ]);
    expect(h.callsOf("banChatMember")).toHaveLength(0);
  });

  it("respeita o orçamento de subrequests e o máximo por execução", async () => {
    const h = new Harness({ REVERIFY_MAX_PER_RUN: "100" });
    for (let i = 0; i < 100; i++) {
      await seedMember(
        h,
        { ...clone(cadete), id: 1000 + i, login: `c${i}` },
        10_000 + i,
        "2026-01-01T00:00:00.000Z",
      );
    }
    const report = await runDailyJobs(h.app.services, 45);
    expect(h.intraCalls.length).toBeLessThanOrEqual(45);
    expect(report.reverified).toBeGreaterThan(30);
    expect(report.reverified).toBeLessThan(100);
  });

  it("faz retry com backoff em 429", async () => {
    const h = new Harness();
    await seedMember(h, clone(cadete), USER, "2026-09-01T00:00:00.000Z");
    // token ok, depois 429 com Retry-After; a próxima tentativa cai no mock normal (200)
    h.intraQueue.push(
      new Response(JSON.stringify({ access_token: APP_TOKEN, expires_in: 7200 }), { status: 200 }),
      new Response("slow down", { status: 429, headers: { "retry-after": "2" } }),
    );
    const report = await runDailyJobs(h.app.services);
    expect(report.reverified).toBe(1);
    expect(h.sleeps).toContain(2000);
    expect((await h.repo.getMember(USER))?.revokedReason).toBeNull();
  });

  it("recusa pedidos pendentes expirados", async () => {
    const h = new Harness();
    await h.update(joinRequestUpdate(USER, CHAT_A));
    h.advance(25 * 3_600_000);
    await runDailyJobs(h.app.services);
    expect(h.callsOf("declineChatJoinRequest")[0]!.payload).toEqual({
      chat_id: CHAT_A,
      user_id: USER,
    });
    expect(await h.repo.countJoinRequests()).toBe(0);
  });

  it("apaga registros de negados com mais de 90 dias", async () => {
    const h = new Harness();
    await h.repo.audit(
      "denied",
      { telegramId: 1, detail: "blackhole" },
      "2026-07-01T00:00:00.000Z",
    );
    await h.repo.audit(
      "denied",
      { telegramId: 2, detail: "blackhole" },
      "2026-11-01T00:00:00.000Z",
    );
    await runDailyJobs(h.app.services);
    expect(await h.repo.countAuditSince("denied", "2000-01-01")).toBe(1);
  });
});
