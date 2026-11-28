import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, readSession, type SessionUser } from "@/lib/auth/session";

export const TEAM_ROLES = ["admin", "gestor"];

/** Sessão válida de alguém da equipe; senão, a resposta de erro pronta. */
export async function requireUser(req: NextRequest): Promise<SessionUser | NextResponse> {
  const user = await readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (!TEAM_ROLES.includes(user.role)) return NextResponse.json({ error: "Sem acesso" }, { status: 403 });
  return user;
}

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

export const fail = (status: number, error: string) => json({ error }, status);

/** Erro inesperado: registra o detalhe no servidor e devolve uma mensagem simples. */
export function serverError(e: unknown, context: string) {
  console.error(`[api] ${context}`, e);
  return fail(500, "Erro no servidor. Tente novamente em instantes.");
}
