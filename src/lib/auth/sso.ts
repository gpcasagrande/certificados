import { jwtVerify } from "jose";
import type { SessionUser } from "./session";

/**
 * Login automático vindo do Moura One (SSO).
 *
 * O Moura One assina um passe curto (HS256, 5 min) com o segredo próprio desta
 * integração (CERTIFICADOS_JWT_SECRET lá, MOURA_ONE_SSO_SECRET aqui) e manda o
 * navegador para /api/auth/sso?token=…. Aceitamos o passe só se: algoritmo
 * HS256, alvo "certificados", finalidade "sso", validade curta, papel
 * permitido e identificador (jti) ainda não usado.
 */
export const SSO_TARGET = "certificados";
export const SSO_ROLES = ["admin", "gestor"];
export const SSO_MAX_TTL_SEC = 5 * 60;

export type SsoFailure = "nao-configurado" | "invalido" | "expirado" | "papel" | "reutilizado";

/**
 * jti já usados → instante em que expiram (ms). Fica na memória de cada instância:
 * um passe dura no máximo 5 minutos, então a reutilização na mesma instância é
 * barrada; entre instâncias diferentes a janela de abuso continua limitada a 5 min.
 */
const usedJti = new Map<string, number>();

function rememberJti(jti: string, expMs: number, now: number): boolean {
  for (const [k, exp] of usedJti) if (exp < now) usedJti.delete(k);
  if (usedJti.has(jti)) return false;
  usedJti.set(jti, expMs);
  return true;
}

export function ssoSecret(): Uint8Array | null {
  const s = process.env.MOURA_ONE_SSO_SECRET;
  return s && s.length >= 32 ? new TextEncoder().encode(s) : null;
}

export async function verifyMouraOnePass(
  token: string | null | undefined,
  now = Date.now(),
): Promise<{ ok: true; user: SessionUser } | { ok: false; reason: SsoFailure }> {
  const key = ssoSecret();
  if (!key) return { ok: false, reason: "nao-configurado" };
  if (!token || token.length > 4096) return { ok: false, reason: "invalido" };
  let payload;
  try {
    ({ payload } = await jwtVerify(token, key, { algorithms: ["HS256"], currentDate: new Date(now) }));
  } catch (e) {
    const code = (e as { code?: string }).code;
    return { ok: false, reason: code === "ERR_JWT_EXPIRED" ? "expirado" : "invalido" };
  }
  const nowSec = Math.floor(now / 1000);
  if (payload.target !== SSO_TARGET || payload.purpose !== "sso") return { ok: false, reason: "invalido" };
  if (typeof payload.exp !== "number" || payload.exp - nowSec > SSO_MAX_TTL_SEC) return { ok: false, reason: "invalido" };
  if (typeof payload.email !== "string" || !payload.email.includes("@")) return { ok: false, reason: "invalido" };
  if (typeof payload.jti !== "string" || !payload.jti) return { ok: false, reason: "invalido" };
  const role = typeof payload.role === "string" ? payload.role : "";
  if (!SSO_ROLES.includes(role)) return { ok: false, reason: "papel" };
  if (!rememberJti(payload.jti, payload.exp * 1000, now)) return { ok: false, reason: "reutilizado" };
  const name = typeof payload.name === "string" && payload.name.trim() ? payload.name.trim().slice(0, 120) : payload.email;
  return { ok: true, user: { email: payload.email.toLowerCase(), name, role, via: "moura-one" } };
}
