import type { NextRequest } from "next/server";
import { db } from "@/lib/server/db";
import { fail, json, requireUser, serverError } from "@/lib/server/http";
import { isId, purgeProject, restoreProject } from "@/lib/server/projects";
import { getStorage } from "@/lib/server/storage";

/** Restaura da Lixeira. */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/trash/[id]">) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!isId(id)) return fail(400, "Projeto inválido");
  try {
    return (await restoreProject(await db(), user, id)) ? json({ ok: true }) : fail(404, "Projeto não está na Lixeira");
  } catch (e) {
    return serverError(e, "restaurar projeto");
  }
}

/** Exclusão definitiva: só pela Lixeira e só por administrador. */
export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/trash/[id]">) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  if (user.role !== "admin") return fail(403, "Só administradores excluem definitivamente.");
  const { id } = await ctx.params;
  if (!isId(id)) return fail(400, "Projeto inválido");
  try {
    return (await purgeProject(await db(), getStorage(), id)) ? json({ ok: true }) : fail(404, "Projeto não está na Lixeira");
  } catch (e) {
    return serverError(e, "excluir definitivamente");
  }
}
