/**
 * Peerfinder (/onde): em qual computador do cluster alguém está logado agora, direto da Intra.
 * Usado pelos membros no privado e pelos admins (chat de admins, privado e grupos protegidos).
 */
import type { IntraLocation } from "../auth/intraClient";
import { msg } from "../messages";
import { RateLimiter } from "../rateLimit";
import type { Services } from "../services/context";

/** Cada uso consulta a Intra; limite próprio para não gastar a cota da API da 42. */
const limiter = new RateLimiter(6, 60_000);
export const LOGIN_RE = /^[a-z0-9_-]{1,32}$/i;

export const resetPeerfinderLimit = (): void => limiter.clear();

const horaBr = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Monta a resposta do /onde para `match` (login da Intra ou @ do Telegram). */
export async function peerfinder(s: Services, askerId: number, match: unknown): Promise<string> {
  const arg = (typeof match === "string" ? match : "").trim().split(/\s+/)[0] ?? "";
  let login = arg;
  let label = arg;
  if (arg.startsWith("@")) {
    // @ do Telegram → login da Intra, só entre membros com cordão (quem verificou ligou os dois).
    const member = await s.repo.getMemberByUsername(arg.slice(1));
    if (!member || member.revokedReason) return msg.ondeArrobaDesconhecido(arg);
    login = member.intraLogin;
    label = `${arg} (${member.intraLogin})`;
  }
  if (!LOGIN_RE.test(login)) return msg.ondeUso;
  if (!limiter.allow(String(askerId))) return msg.rateLimited;

  let loc: IntraLocation;
  try {
    loc = await s.intra.getLocation(login.toLowerCase());
  } catch {
    return msg.ondeErro;
  }
  switch (loc.status) {
    case "online":
      return s.config.allowedCampusIds.length && !s.config.allowedCampusIds.includes(loc.campusId)
        ? msg.ondeOutroCampus(label, loc.host, loc.campusId)
        : msg.ondeOnline(label, loc.host, horaBr(loc.since));
    case "offline":
      return msg.ondeOffline(label, horaBr(loc.lastSeen), loc.lastHost);
    case "never":
      return msg.ondeNunca(label);
    case "not_found":
      return msg.ondeNaoEncontrado(label);
  }
}
