import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "cert_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 12;

/** Quem está usando: vindo do Moura One (SSO) ou pela senha única de acesso. */
export interface SessionUser {
  email: string;
  name: string;
  role: string;
  via: "moura-one" | "senha";
}

function secretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET ausente ou com menos de 32 caracteres");
  }
  return new TextEncoder().encode(secret);
}

const PASSWORD_USER: SessionUser = { email: "admin", name: "Administrador", role: "admin", via: "senha" };

export async function createSessionToken(user: SessionUser = PASSWORD_USER): Promise<string> {
  return new SignJWT({ name: user.name, role: user.role, via: user.via })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.email)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(secretKey());
}

export async function readSession(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || !payload.sub) return null;
    return {
      email: payload.sub,
      name: typeof payload.name === "string" ? payload.name : payload.sub,
      role: typeof payload.role === "string" ? payload.role : "admin",
      via: payload.via === "moura-one" ? "moura-one" : "senha",
    };
  } catch {
    return null;
  }
}

export async function verifySessionToken(token: string | undefined): Promise<boolean> {
  return (await readSession(token)) !== null;
}

export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_TTL_SECONDS,
};
