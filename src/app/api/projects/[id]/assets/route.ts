import type { NextRequest } from "next/server";
import { db } from "@/lib/server/db";
import { fail, json, requireUser, serverError } from "@/lib/server/http";
import { isId, listAssets } from "@/lib/server/projects";

/** Lista os arquivos de um projeto (sem os bytes). */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/projects/[id]/assets">) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!isId(id)) return fail(400, "Projeto inválido");
  try {
    const list = await listAssets(await db(), id);
    return json(list.map((m) => ({ id: m.id, projectId: m.projectId, mime: m.mime, name: m.name, size: m.size, createdAt: m.createdAt })));
  } catch (e) {
    return serverError(e, "listar arquivos");
  }
}
