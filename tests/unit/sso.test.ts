import { SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { readSession, createSessionToken } from "@/lib/auth/session";
import { verifyMouraOnePass } from "@/lib/auth/sso";

const SECRET = "segredo-de-teste-do-moura-one-com-32-caracteres";

beforeAll(() => {
  process.env.MOURA_ONE_SSO_SECRET = SECRET;
  process.env.AUTH_SECRET = "segredo-de-sessao-de-teste-com-mais-de-32-caracteres";
});

let seq = 0;
async function pass(claims: Record<string, unknown> = {}, opts: { secret?: string; ttl?: number; alg?: string } = {}) {
  seq++;
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ email: "ana@moura.com.br", name: "Ana Souza", role: "gestor", target: "certificados", purpose: "sso", jti: `j${seq}-${Math.random()}`, ...claims })
    .setProtectedHeader({ alg: opts.alg ?? "HS256" })
    .setIssuedAt(now)
    .setExpirationTime(now + (opts.ttl ?? 300))
    .sign(new TextEncoder().encode(opts.secret ?? SECRET));
}

describe("entrada pelo Moura One", () => {
  it("aceita passe válido e cria a sessão com nome e e-mail", async () => {
    const r = await verifyMouraOnePass(await pass({ email: "Ana@Moura.com.br" }));
    expect(r).toEqual({ ok: true, user: { email: "ana@moura.com.br", name: "Ana Souza", role: "gestor", via: "moura-one" } });
    if (!r.ok) return;
    const s = await readSession(await createSessionToken(r.user));
    expect(s).toEqual(r.user);
  });

  it("não aceita o mesmo passe duas vezes", async () => {
    const t = await pass();
    expect((await verifyMouraOnePass(t)).ok).toBe(true);
    expect(await verifyMouraOnePass(t)).toEqual({ ok: false, reason: "reutilizado" });
  });

  it("recusa segredo errado, outro destino, outra finalidade e sem jti", async () => {
    expect(await verifyMouraOnePass(await pass({}, { secret: "outro-segredo-qualquer-com-32-caracteres!!" }))).toEqual({ ok: false, reason: "invalido" });
    expect(await verifyMouraOnePass(await pass({ target: "protocolo" }))).toEqual({ ok: false, reason: "invalido" });
    expect(await verifyMouraOnePass(await pass({ purpose: undefined }))).toEqual({ ok: false, reason: "invalido" });
    expect(await verifyMouraOnePass(await pass({ jti: undefined }))).toEqual({ ok: false, reason: "invalido" });
    expect(await verifyMouraOnePass("lixo")).toEqual({ ok: false, reason: "invalido" });
    expect(await verifyMouraOnePass(null)).toEqual({ ok: false, reason: "invalido" });
  });

  it("recusa passe vencido ou com validade longa demais", async () => {
    expect(await verifyMouraOnePass(await pass({}, { ttl: -10 }))).toEqual({ ok: false, reason: "expirado" });
    expect(await verifyMouraOnePass(await pass({}, { ttl: 3600 }))).toEqual({ ok: false, reason: "invalido" });
  });

  it("só administrador e gestor entram", async () => {
    expect((await verifyMouraOnePass(await pass({ role: "admin" }))).ok).toBe(true);
    for (const role of ["operador", "cliente", "expositor", undefined]) {
      expect(await verifyMouraOnePass(await pass({ role }))).toEqual({ ok: false, reason: "papel" });
    }
  });

  it("sem segredo configurado, recusa tudo", async () => {
    const t = await pass();
    const old = process.env.MOURA_ONE_SSO_SECRET;
    process.env.MOURA_ONE_SSO_SECRET = "curto";
    expect(await verifyMouraOnePass(t)).toEqual({ ok: false, reason: "nao-configurado" });
    process.env.MOURA_ONE_SSO_SECRET = old;
  });

  it("sessões antigas da senha continuam válidas", async () => {
    expect(await readSession(await createSessionToken())).toEqual({ email: "admin", name: "Administrador", role: "admin", via: "senha" });
  });
});
