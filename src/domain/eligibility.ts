/**
 * Regras de elegibilidade (seção 2 da spec). Tudo aqui é puro: sem I/O, sem relógio implícito.
 */

export interface IntraCursusUser {
  cursus_id: number;
  begin_at: string | null;
  end_at?: string | null;
  blackholed_at?: string | null;
  grade?: string | null;
}

export interface IntraCampusUser {
  campus_id: number;
  is_primary?: boolean;
}

export interface IntraUser {
  id: number;
  login: string;
  "alumni?"?: boolean;
  "active?"?: boolean;
  "staff?"?: boolean;
  cursus_users?: IntraCursusUser[];
  campus_users?: IntraCampusUser[];
}

export interface EligibilityConfig {
  allowedCampusIds: number[];
  allowStaff: boolean;
  mainCursusId: number;
}

export type AllowReason = "staff" | "alumni" | "cadete_ativo" | "override";

export type DenyReason =
  | "campus_nao_permitido"
  | "pisciner_ou_sem_cursus"
  | "cursus_nao_iniciado"
  | "blackhole"
  | "cursus_encerrado"
  | "conta_inativa"
  | "denylist"
  | "conta_compartilhada"
  | "conta_nao_encontrada";

export type EligibilityResult =
  { status: "PERMITIR"; motivo: AllowReason } | { status: "NEGAR"; motivo: DenyReason };

const permitir = (motivo: AllowReason): EligibilityResult => ({ status: "PERMITIR", motivo });
const negar = (motivo: DenyReason): EligibilityResult => ({ status: "NEGAR", motivo });

/** `true` se a data existe e já passou (ou é exatamente agora). Datas inválidas são ignoradas. */
function jaPassou(iso: string | null | undefined, agora: Date): boolean {
  if (!iso) return false;
  const t = Date.parse(iso);
  return !Number.isNaN(t) && t <= agora.getTime();
}

/**
 * A rotina da Intra encerra quem caiu no blackhole logo após a meia-noite de São Paulo; um ban é
 * encerrado à mão, durante o dia. É só um indício, para o motivo mostrado: os dois ficam de fora.
 */
function encerradoPelaRotina(endAt: string): boolean {
  const saoPaulo = new Date(Date.parse(endAt) - 3 * 3_600_000);
  return saoPaulo.getUTCHours() === 0 && saoPaulo.getUTCMinutes() < 10;
}

export function avaliarElegibilidade(
  user: IntraUser,
  agora: Date,
  config: EligibilityConfig,
): EligibilityResult {
  // 1. campus
  if (config.allowedCampusIds.length > 0) {
    const campi = user.campus_users ?? [];
    if (!campi.some((c) => config.allowedCampusIds.includes(c.campus_id))) {
      return negar("campus_nao_permitido");
    }
  }

  // 2. staff
  if (user["staff?"] === true && config.allowStaff) return permitir("staff");

  // 3. alumni
  if (user["alumni?"] === true) return permitir("alumni");

  // 4. 42cursus
  const cursus42 = (user.cursus_users ?? []).find((c) => c.cursus_id === config.mainCursusId);
  if (!cursus42) return negar("pisciner_ou_sem_cursus");

  // 5. cursus ainda não começou (sem begin_at também conta como não iniciado)
  if (!cursus42.begin_at || !jaPassou(cursus42.begin_at, agora)) {
    return negar("cursus_nao_iniciado");
  }

  // 6. cursus encerrado. É o que separa quem saiu de quem está em freeze: no freeze a conta pode
  // ficar inativa e o blackholed_at pode vencer, mas o cursus continua aberto.
  if (cursus42.end_at && jaPassou(cursus42.end_at, agora)) {
    if (encerradoPelaRotina(cursus42.end_at)) return negar("blackhole");
    return negar(user["active?"] === false ? "conta_inativa" : "cursus_encerrado");
  }

  // 7.
  return permitir("cadete_ativo");
}

/** Cadete com o cursus aberto, mas com a conta inativa ou o blackhole vencido: provável freeze. */
export function possivelFreeze(user: IntraUser, agora: Date, config: EligibilityConfig): boolean {
  if (avaliarElegibilidade(user, agora, config).motivo !== "cadete_ativo") return false;
  const cursus42 = user.cursus_users?.find((c) => c.cursus_id === config.mainCursusId);
  return user["active?"] === false || jaPassou(cursus42?.blackholed_at, agora);
}

export type OverrideType = "allow" | "deny";

/**
 * Aplica allowlist/denylist manual por cima do algoritmo.
 * Denylist vence tudo; allowlist libera mesmo quem o algoritmo negaria.
 */
export function decidirAcesso(
  user: IntraUser,
  override: OverrideType | null,
  agora: Date,
  config: EligibilityConfig,
): EligibilityResult {
  if (override === "deny") return negar("denylist");
  if (override === "allow") return permitir("override");
  return avaliarElegibilidade(user, agora, config);
}

export interface MemberValidity {
  lastCheckedAt: string;
  revokedReason: string | null;
}

/** Membro conta como verificado se não foi revogado e a última checagem tem menos de `reverifyDays`. */
export function membroVerificado(
  member: MemberValidity | null,
  denied: boolean,
  agora: Date,
  reverifyDays: number,
): boolean {
  if (!member || denied || member.revokedReason !== null) return false;
  const checked = Date.parse(member.lastCheckedAt);
  if (Number.isNaN(checked)) return false;
  return agora.getTime() - checked < reverifyDays * 86_400_000;
}
