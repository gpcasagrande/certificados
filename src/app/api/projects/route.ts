import type { NextRequest } from "next/server";
import { db } from "@/lib/server/db";
import { json, requireUser, serverError } from "@/lib/server/http";
import { listProjects } from "@/lib/server/projects";

export async function GET(req: NextRequest) {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  try {
    return json(await listProjects(await db()));
  } catch (e) {
    return serverError(e, "listar projetos");
  }
}
