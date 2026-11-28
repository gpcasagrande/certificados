import type { NextRequest } from "next/server";
import { db } from "@/lib/server/db";
import { fail, json, requireUser, serverError } from "@/lib/server/http";
import { getProject, isId, saveProject, trashProject, validateProject } from "@/lib/server/projects";

const MAX_PROJECT_BYTES = 25 * 1024 * 1024;

export async function GET(req: NextRequest, ctx: RouteContext<"/api/projects/[id]">) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!isId(id)) return fail(400, "Projeto inválido");
  try {
    const p = await getProject(await db(), id);
    return p ? json(p) : fail(404, "Projeto não encontrado");
  } catch (e) {
    return serverError(e, "abrir projeto");
  }
}

/** Body: { project, baseVersion: number | null, force?: boolean } */
export async function PUT(req: NextRequest, ctx: RouteContext<"/api/projects/[id]">) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!isId(id)) return fail(400, "Projeto inválido");
  const text = await req.text();
  if (text.length > MAX_PROJECT_BYTES) return fail(413, "Projeto grande demais para salvar de uma vez.");
  let body: { project?: unknown; baseVersion?: unknown; force?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return fail(400, "Dados inválidos");
  }
  if (!validateProject(body.project, id)) return fail(400, "Dados do projeto inválidos");
  const base = typeof body.baseVersion === "number" ? body.baseVersion : null;
  try {
    const r = await saveProject(await db(), user, body.project, base, body.force === true);
    if (r.ok) return json(r);
    if (r.reason === "deleted") return fail(410, "Este projeto foi para a Lixeira.");
    return json(r, 409);
  } catch (e) {
    return serverError(e, "salvar projeto");
  }
}

/** Manda para a Lixeira (nunca apaga direto). */
export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/projects/[id]">) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!isId(id)) return fail(400, "Projeto inválido");
  try {
    return (await trashProject(await db(), user, id)) ? json({ ok: true }) : fail(404, "Projeto não encontrado");
  } catch (e) {
    return serverError(e, "excluir projeto");
  }
}
