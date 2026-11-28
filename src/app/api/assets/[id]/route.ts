import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/server/db";
import { fail, json, requireUser, serverError } from "@/lib/server/http";
import { ALLOWED_MIME, MAX_ASSET_BYTES, getAssetMeta, isId, putAsset } from "@/lib/server/projects";
import { getStorage } from "@/lib/server/storage";

/** Baixa um arquivo (arte, fonte, imagem, miniatura). */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/assets/[id]">) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (!isId(id)) return fail(400, "Arquivo inválido");
  try {
    const meta = await getAssetMeta(await db(), id);
    if (!meta) return fail(404, "Arquivo não encontrado");
    const bytes = await getStorage().get(meta.storageKey);
    if (!bytes) return fail(404, "Arquivo não encontrado no armazenamento");
    return new NextResponse(bytes.slice().buffer as ArrayBuffer, {
      headers: {
        "Content-Type": meta.mime,
        "Content-Length": String(bytes.length),
        "Cache-Control": "private, no-cache",
        "X-Asset-Name": encodeURIComponent(meta.name),
        "X-Asset-Project": meta.projectId,
      },
    });
  } catch (e) {
    return serverError(e, "baixar arquivo");
  }
}

/** Envia um arquivo. Query: projectId, name. Corpo: os bytes, com Content-Type. */
export async function PUT(req: NextRequest, ctx: RouteContext<"/api/assets/[id]">) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  const projectId = req.nextUrl.searchParams.get("projectId");
  const name = req.nextUrl.searchParams.get("name") || "arquivo";
  const mime = (req.headers.get("content-type") || "").split(";")[0].trim();
  if (!isId(id) || !isId(projectId)) return fail(400, "Arquivo inválido");
  if (!ALLOWED_MIME.has(mime)) return fail(415, "Tipo de arquivo não aceito");
  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > MAX_ASSET_BYTES) return fail(413, "Arquivo maior que 60 MB");
  try {
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.length > MAX_ASSET_BYTES) return fail(413, "Arquivo maior que 60 MB");
    if (bytes.length === 0) return fail(400, "Arquivo vazio");
    const r = await putAsset(await db(), getStorage(), user, { id, projectId, mime, name, bytes });
    return r === "ok" ? json({ ok: true }) : fail(403, "Este arquivo pertence a outro projeto");
  } catch (e) {
    return serverError(e, "enviar arquivo");
  }
}
