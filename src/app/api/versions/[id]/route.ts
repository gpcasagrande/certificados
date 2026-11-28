import type { NextRequest } from "next/server";
import { db } from "@/lib/server/db";
import { fail, json, requireUser, serverError } from "@/lib/server/http";
import { deleteVersion, isId } from "@/lib/server/projects";

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/versions/[id]">) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!isId(id)) return fail(400, "Versão inválida");
  try {
    await deleteVersion(await db(), id);
    return json({ ok: true });
  } catch (e) {
    return serverError(e, "excluir versão");
  }
}
