import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, createSessionToken, sessionCookieOptions } from "@/lib/auth/session";
import { verifyMouraOnePass } from "@/lib/auth/sso";

/** Entrada pelo Moura One: valida o passe, cria a sessão e abre a lista de projetos. */
export async function GET(req: NextRequest) {
  const result = await verifyMouraOnePass(req.nextUrl.searchParams.get("token"));
  const target = req.nextUrl.clone();
  target.search = "";
  if (!result.ok) {
    console.warn(`[sso] passe recusado: ${result.reason}`);
    target.pathname = "/login";
    target.searchParams.set("erro", `sso-${result.reason}`);
    return NextResponse.redirect(target, 303);
  }
  target.pathname = "/";
  const res = NextResponse.redirect(target, 303);
  res.cookies.set(SESSION_COOKIE, await createSessionToken(result.user), sessionCookieOptions);
  res.headers.set("Cache-Control", "no-store");
  // O passe vai na URL: não o repassa para outros sites como Referer.
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}
