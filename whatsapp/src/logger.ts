/** Logger mínimo no formato que o Baileys espera (compatível com pino), sem a dependência do pino. */
type Level = "trace" | "debug" | "info" | "warn" | "error" | "fatal";

const ORDER: Record<Level, number> = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  fatal: 60,
};

export interface BaileysLogger {
  level: string;
  child: (bindings: Record<string, unknown>) => BaileysLogger;
  trace: (obj: unknown, msg?: string) => void;
  debug: (obj: unknown, msg?: string) => void;
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
  fatal: (obj: unknown, msg?: string) => void;
}

export function createLogger(level: Level = "warn"): BaileysLogger {
  const log = (lvl: Level) => (obj: unknown, msg?: string) => {
    if (ORDER[lvl] < ORDER[level]) return;
    const text = typeof obj === "string" ? obj : (msg ?? "");
    const detail =
      obj instanceof Error
        ? obj.message
        : typeof obj === "object" && obj !== null
          ? obj
          : undefined;
    console.log(JSON.stringify({ level: lvl, source: "baileys", msg: text, detail }));
  };
  const logger: BaileysLogger = {
    level,
    child: () => logger,
    trace: log("trace"),
    debug: log("debug"),
    info: log("info"),
    warn: log("warn"),
    error: log("error"),
    fatal: log("fatal"),
  };
  return logger;
}
