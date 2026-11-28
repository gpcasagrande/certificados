import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, createSessionToken, sessionCookieOptions } from "@/lib/auth/session";
import { verifyMouraOnePass } from "@/lib/auth/sso";

/**
 * Redireciona com endereço relativo. Atrás do proxy do Railway, o endereço que o
 * servidor enxerga é interno (localhost:8080); um caminho relativo faz o navegador
 * continuar no endereço público.
 */
function redirectTo(path: string) {
  return new NextResponse(null, { status: 303, headers: { Location: path } });
}

/** Entrada pelo Moura One: valida o passe, cria a sessão e abre a lista de projetos. */
export async function GET(req: NextRequest) {
  const result = await verifyMouraOnePass(req.nextUrl.searchParams.get("token"));
  if (!result.ok) {
    console.warn(`[sso] passe recusado: ${result.reason}`);
    return redirectTo(`/login?erro=sso-${encodeURIComponent(result.reason)}`);
  }
  const res = redirectTo("/");
  res.cookies.set(SESSION_COOKIE, await createSessionToken(result.user), sessionCookieOptions);
  res.headers.set("Cache-Control", "no-store");
  // O passe vai na URL: não o repassa para outros sites como Referer.
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}
