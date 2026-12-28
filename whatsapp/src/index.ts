/**
 * Worker da prova de conceito do WhatsApp. Todas as rotas exigem o POC_TOKEN
 * (`?token=` ou `Authorization: Bearer`), porque o QR dá acesso total ao número.
 *
 *   GET  /link    → página com o QR para parear (Aparelhos conectados → Conectar um aparelho)
 *   GET  /status  → estado da sessão (JSON)
 *   POST /run     → conecta, lê grupos e pedidos de entrada, opcionalmente manda uma DM, desconecta
 *                   corpo opcional: {"dmTo":"5511999999999","dmText":"teste"}
 *   POST /unlink  → desfaz o pareamento
 */
import qrcode from "qrcode-generator";
import { WhatsAppPoc } from "./poc-do";

export { WhatsAppPoc };

interface Env {
  WHATSAPP: DurableObjectNamespace<WhatsAppPoc>;
  POC_TOKEN?: string;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

function authorized(req: Request, env: Env): boolean {
  if (!env.POC_TOKEN || env.POC_TOKEN.length < 16) return false;
  const url = new URL(req.url);
  const given =
    url.searchParams.get("token") ??
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    "";
  return safeEqual(given, env.POC_TOKEN);
}

function linkPage(status: Awaited<ReturnType<WhatsAppPoc["getStatus"]>>): Response {
  let body: string;
  if (status.status === "connected" || (status.paired && status.status !== "qr")) {
    body =
      "<h1>✅ Pareado</h1><p>O número está conectado. Pode fechar esta página e rodar o /run.</p>";
  } else if (status.qr) {
    const qr = qrcode(0, "M");
    qr.addData(status.qr);
    qr.make();
    body =
      "<h1>Escaneie com o WhatsApp do número de teste</h1>" +
      "<p>WhatsApp → Configurações → Aparelhos conectados → Conectar um aparelho.</p>" +
      qr.createSvgTag({ cellSize: 6, margin: 4, scalable: true }) +
      "<p><small>O QR muda a cada ~20 s; esta página se atualiza sozinha.</small></p>";
  } else {
    body = `<h1>Conectando…</h1><p>Status: ${status.status}. A página se atualiza sozinha.</p>`;
  }
  const refresh = status.status === "connected" ? "" : '<meta http-equiv="refresh" content="5">';
  return new Response(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="robots" content="noindex">` +
      `<meta name="viewport" content="width=device-width, initial-scale=1">${refresh}` +
      `<title>FlavinhoBot · WhatsApp PoC</title>` +
      `<style>body{font-family:system-ui,sans-serif;max-width:28rem;margin:2rem auto;padding:0 1rem}svg{width:100%;height:auto;background:#fff}</style>` +
      `</head><body>${body}</body></html>`,
    {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
      },
    },
  );
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (pathname === "/health") return json({ ok: true });
    if (!authorized(req, env)) return json({ error: "unauthorized" }, 401);

    const session = env.WHATSAPP.get(env.WHATSAPP.idFromName("poc"));
    if (req.method === "GET" && pathname === "/link") return linkPage(await session.link());
    if (req.method === "GET" && pathname === "/status") return json(await session.getStatus());
    if (req.method === "POST" && pathname === "/unlink") return json(await session.unlink());
    if (req.method === "POST" && pathname === "/run") {
      const body = (await req.json().catch(() => ({}))) as { dmTo?: string; dmText?: string };
      const dm =
        body.dmTo && body.dmText ? { to: body.dmTo, text: body.dmText.slice(0, 500) } : undefined;
      return json(await session.run(dm));
    }
    return json({ error: "not found" }, 404);
  },
} satisfies ExportedHandler<Env>;
