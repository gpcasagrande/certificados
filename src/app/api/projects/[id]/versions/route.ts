import type { NextRequest } from "next/server";
import type { ProjectVersion } from "@/lib/model/types";
import { db } from "@/lib/server/db";
import { fail, json, requireUser, serverError } from "@/lib/server/http";
import { isId, listVersions, saveVersion } from "@/lib/server/projects";

export async function GET(req: NextRequest, ctx: RouteContext<"/api/projects/[id]/versions">) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!isId(id)) return fail(400, "Projeto inválido");
  try {
    return json(await listVersions(await db(), id));
  } catch (e) {
    return serverError(e, "listar versões");
  }
}

export async function POST(req: NextRequest, ctx: RouteContext<"/api/projects/[id]/versions">) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  const v = (await req.json().catch(() => null)) as ProjectVersion | null;
  if (!isId(id) || !v || !isId(v.id) || v.projectId !== id || typeof v.label !== "string" || !v.data || !Array.isArray(v.data.templates)) {
    return fail(400, "Versão inválida");
  }
  try {
    await saveVersion(await db(), user, { ...v, createdAt: Number(v.createdAt) || Date.now(), auto: !!v.auto });
    return json({ ok: true });
  } catch (e) {
    return serverError(e, "salvar versão");
  }
}
