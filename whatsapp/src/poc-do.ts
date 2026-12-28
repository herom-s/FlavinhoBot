/**
 * Prova de conceito: uma sessão do WhatsApp (Baileys) dentro de um Durable Object no plano free.
 *
 * O socket só fica aberto enquanto há trabalho: /link (parear pelo QR) e /run (ler grupos e
 * pedidos de entrada, mandar uma DM de teste). Depois fecha, para não gastar a cota de duração
 * do plano free (um Durable Object com WebSocket de saída aberto não hiberna).
 */
import { DurableObject } from "cloudflare:workers";
import protobuf from "protobufjs/minimal";
import {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  jidNormalizedUser,
  makeWASocket,
  type ConnectionState,
  type WASocket,
} from "@whiskeysockets/baileys";
import { DurableObjectAuthState } from "./auth-state";
import { createLogger } from "./logger";

// No workerd, o writer de Buffer do protobufjs rejeita strings longas; o writer em JS puro gera
// os mesmos bytes (achado do WhatsFlare).
protobuf.Writer.create = function createWriter() {
  return new protobuf.Writer();
};

const FALLBACK_VERSION: [number, number, number] = [2, 3000, 0];
const OPEN_TIMEOUT_MS = 25_000;
/** Por quanto tempo o socket do pareamento fica aberto esperando o QR ser escaneado. */
const LINK_WINDOW_MS = 3 * 60_000;

export type SessionStatus = "idle" | "connecting" | "qr" | "connected" | "loggedOut";

export interface RunReport {
  ok: boolean;
  me?: string;
  timingsMs: Record<string, number>;
  groups: {
    id: string;
    subject: string;
    participants: number;
    botIsAdmin: boolean;
    approvalRequired: boolean;
    pending?: string[];
  }[];
  dm?: { to: string; ok: boolean; error?: string };
  error?: string;
}

export class WhatsAppPoc extends DurableObject {
  private readonly auth = new DurableObjectAuthState(this.ctx.storage);
  private sock?: WASocket;
  private status: SessionStatus = "idle";
  private qr?: string;
  private lastDisconnect?: { code?: number; message?: string };
  private closeTimer?: ReturnType<typeof setTimeout>;
  private version?: [number, number, number];

  /** Estado atual, sem abrir conexão. */
  async getStatus() {
    return {
      status: this.status,
      qr: this.qr,
      paired: await this.auth.hasCreds(),
      lastDisconnect: this.lastDisconnect,
    };
  }

  /** Abre o socket (se preciso) e espera o QR ou a conexão, mantendo a janela de pareamento. */
  async link() {
    await this.openSocket();
    await this.waitFor(() => this.status === "qr" || this.status === "connected", 20_000);
    this.scheduleClose(LINK_WINDOW_MS);
    return this.getStatus();
  }

  /** O que o bot vai precisar fazer a cada ciclo: ler grupos, pedidos de entrada e mandar DM. */
  async run(dm?: { to: string; text: string }): Promise<RunReport> {
    const timings: Record<string, number> = {};
    const t0 = Date.now();
    const mark = (step: string) => (timings[step] = Date.now() - t0);
    const report: RunReport = { ok: false, timingsMs: timings, groups: [] };

    if (!(await this.auth.hasCreds())) {
      return { ...report, error: "Sessão não pareada: abra /link e escaneie o QR primeiro." };
    }
    try {
      await this.openSocket();
      const open = await this.waitFor(() => this.status === "connected", OPEN_TIMEOUT_MS);
      mark("conectado");
      if (!open || !this.sock) {
        return { ...report, error: `Não conectou (status ${this.status})` };
      }
      const sock = this.sock;
      const me = jidNormalizedUser(sock.user?.id);
      const myLid = sock.user?.lid ? jidNormalizedUser(sock.user.lid) : undefined;
      report.me = me;

      const groups = await sock.groupFetchAllParticipating();
      mark("grupos_lidos");
      for (const g of Object.values(groups)) {
        const mine = g.participants.find((p) => {
          const id = jidNormalizedUser(p.id);
          return id === me || id === myLid || p.phoneNumber === me;
        });
        const botIsAdmin = mine?.admin === "admin" || mine?.admin === "superadmin";
        const row: RunReport["groups"][number] = {
          id: g.id,
          subject: g.subject,
          participants: g.participants.length,
          botIsAdmin,
          approvalRequired: Boolean(g.joinApprovalMode),
        };
        if (botIsAdmin) {
          const pending = await sock.groupRequestParticipantsList(g.id);
          row.pending = pending.map((r) => r.jid ?? r.phone_number ?? JSON.stringify(r));
        }
        report.groups.push(row);
      }
      mark("pedidos_lidos");

      if (dm) {
        const to = `${dm.to.replace(/\D/g, "")}@s.whatsapp.net`;
        try {
          await sock.sendMessage(to, { text: dm.text });
          report.dm = { to, ok: true };
        } catch (err) {
          report.dm = { to, ok: false, error: err instanceof Error ? err.message : String(err) };
        }
        mark("dm_enviada");
      }
      report.ok = true;
      return report;
    } catch (err) {
      return { ...report, error: err instanceof Error ? err.message : String(err) };
    } finally {
      // Fecha logo: o ciclo do bot é "conecta, faz o trabalho, desconecta".
      this.scheduleClose(2_000);
      mark("total");
    }
  }

  /** Desfaz o pareamento (apaga as credenciais). */
  async unlink() {
    if (this.sock) await this.sock.logout().catch(() => undefined);
    this.close();
    await this.auth.clear();
    this.status = "idle";
    this.qr = undefined;
    return this.getStatus();
  }

  private async openSocket(): Promise<void> {
    if (this.sock) return;
    const state = await this.auth.get();
    this.version ??= await fetchLatestBaileysVersion()
      .then((r) => r.version)
      .catch(() => FALLBACK_VERSION);
    this.status = "connecting";
    const sock = makeWASocket({
      version: this.version,
      auth: state,
      browser: Browsers.ubuntu("Chrome"),
      logger: createLogger("warn"),
      printQRInTerminal: false,
      syncFullHistory: false,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false,
      getMessage: async () => undefined,
    });
    this.sock = sock;
    sock.ev.on("creds.update", () => void this.auth.persistCreds().catch(() => undefined));
    sock.ev.on("connection.update", (u) => this.onConnectionUpdate(sock, u));
  }

  private onConnectionUpdate(sock: WASocket, update: Partial<ConnectionState>): void {
    if (sock !== this.sock) return;
    if (update.qr) {
      this.status = "qr";
      this.qr = update.qr;
    }
    if (update.connection === "open") {
      this.status = "connected";
      this.qr = undefined;
    }
    if (update.connection === "close") {
      const error = update.lastDisconnect?.error as
        { output?: { statusCode?: number }; message?: string } | undefined;
      const code = error?.output?.statusCode;
      this.lastDisconnect = { code, message: error?.message };
      this.sock = undefined;
      if (code === DisconnectReason.loggedOut) {
        this.status = "loggedOut";
        void this.auth.clear();
      } else if (code === DisconnectReason.restartRequired) {
        // Normal logo depois de escanear o QR: o WhatsApp pede para reconectar com as credenciais novas.
        void this.openSocket();
      } else {
        this.status = "idle";
      }
    }
  }

  private scheduleClose(ms: number): void {
    if (this.closeTimer) clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => this.close(), ms);
  }

  private close(): void {
    if (this.closeTimer) clearTimeout(this.closeTimer);
    this.closeTimer = undefined;
    const sock = this.sock;
    this.sock = undefined;
    if (this.status !== "loggedOut") this.status = "idle";
    try {
      sock?.end(undefined);
    } catch {
      // já fechado
    }
  }

  private async waitFor(predicate: () => boolean, timeoutMs: number): Promise<boolean> {
    const start = Date.now();
    while (!predicate()) {
      if (Date.now() - start > timeoutMs) return false;
      await new Promise((r) => setTimeout(r, 250));
    }
    return true;
  }
}
