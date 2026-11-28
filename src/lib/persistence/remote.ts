import type { AssetRecord, ID, Project, ProjectSummary, ProjectVersion } from "@/lib/model/types";
import { migrateProject } from "@/lib/model/migrate";
import { cache } from "./cache";
import type { ProjectRepository } from "./repository";

/** Outra pessoa salvou o projeto depois que ele foi aberto aqui. */
export class ConflictError extends Error {
  constructor(public readonly info: { version: number; updatedAt: number; updatedByName: string | null }) {
    super("Projeto alterado por outra pessoa");
  }
}

/** O projeto foi para a Lixeira enquanto estava aberto. */
export class TrashedError extends Error {
  constructor() {
    super("Este projeto foi para a Lixeira.");
  }
}

/** Sem conexão com o servidor (queda de internet). */
export class OfflineError extends Error {
  constructor() {
    super("Sem conexão com o servidor");
  }
}

async function call(input: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(input, { cache: "no-store", ...init });
  } catch {
    throw new OfflineError();
  }
  if (res.status === 401) {
    // Sessão expirou: volta para a tela de acesso, mantendo a página atual.
    if (typeof window !== "undefined") window.location.assign(new URL(`/login?next=${encodeURIComponent(window.location.pathname)}`, window.location.origin).toString());
    throw new Error("Sessão expirada. Entre novamente.");
  }
  return res;
}

async function errorOf(res: Response, fallback: string): Promise<Error> {
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  return new Error(data.error || fallback);
}

const isThumb = (id: string) => id.startsWith("thumb-");

/**
 * Projetos da equipe, guardados no servidor (Postgres + armazenamento de arquivos).
 * Guarda a versão de cada projeto aberto para detectar quando outra pessoa salvou antes.
 */
export class RemoteRepository implements ProjectRepository {
  private versions = new Map<ID, number>();

  baseVersion(id: ID): number | null {
    return this.versions.get(id) ?? null;
  }

  async listProjects(): Promise<ProjectSummary[]> {
    const res = await call("/api/projects");
    if (!res.ok) throw await errorOf(res, "Não foi possível carregar os projetos");
    return res.json();
  }

  async getProjectInfo(id: ID): Promise<{ project: Project; version: number; updatedAt: number; updatedByName: string | null } | undefined> {
    const res = await call(`/api/projects/${encodeURIComponent(id)}`);
    if (res.status === 404) return undefined;
    if (!res.ok) throw await errorOf(res, "Não foi possível abrir o projeto");
    const data = (await res.json()) as { project: Project; version: number; updatedAt: number; updatedByName: string | null };
    this.versions.set(id, data.version);
    return { ...data, project: migrateProject(data.project) };
  }

  async getProject(id: ID): Promise<Project | undefined> {
    return (await this.getProjectInfo(id))?.project;
  }

  async saveProject(project: Project, opts: { force?: boolean } = {}): Promise<void> {
    const res = await call(`/api/projects/${encodeURIComponent(project.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project, baseVersion: this.baseVersion(project.id), force: !!opts.force }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; version?: number; updatedAt?: number; updatedByName?: string | null; error?: string };
    if (res.ok && typeof data.version === "number") {
      this.versions.set(project.id, data.version);
      return;
    }
    if (res.status === 409) throw new ConflictError({ version: data.version ?? 0, updatedAt: data.updatedAt ?? Date.now(), updatedByName: data.updatedByName ?? null });
    if (res.status === 410) throw new TrashedError();
    throw new Error(data.error || "Não foi possível salvar o projeto");
  }

  /** Vai para a Lixeira. */
  async deleteProject(id: ID): Promise<void> {
    const res = await call(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) throw await errorOf(res, "Não foi possível excluir o projeto");
  }

  async listTrash(): Promise<ProjectSummary[]> {
    const res = await call("/api/trash");
    if (!res.ok) throw await errorOf(res, "Não foi possível abrir a Lixeira");
    return res.json();
  }

  async restoreProject(id: ID): Promise<void> {
    const res = await call(`/api/trash/${encodeURIComponent(id)}`, { method: "POST" });
    if (!res.ok) throw await errorOf(res, "Não foi possível restaurar o projeto");
  }

  async purgeProject(id: ID): Promise<void> {
    const res = await call(`/api/trash/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) throw await errorOf(res, "Não foi possível excluir definitivamente");
  }

  async listVersions(projectId: ID): Promise<ProjectVersion[]> {
    const res = await call(`/api/projects/${encodeURIComponent(projectId)}/versions`);
    if (!res.ok) throw await errorOf(res, "Não foi possível carregar o histórico");
    return res.json();
  }

  async saveVersion(version: ProjectVersion): Promise<void> {
    const res = await call(`/api/projects/${encodeURIComponent(version.projectId)}/versions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(version),
    });
    if (!res.ok) throw await errorOf(res, "Não foi possível salvar a versão");
  }

  async deleteVersion(id: ID): Promise<void> {
    const res = await call(`/api/versions/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) throw await errorOf(res, "Não foi possível excluir a versão");
  }

  async putAsset(asset: AssetRecord): Promise<void> {
    const qs = new URLSearchParams({ projectId: asset.projectId, name: asset.name });
    const res = await call(`/api/assets/${encodeURIComponent(asset.id)}?${qs}`, {
      method: "PUT",
      headers: { "Content-Type": asset.mime },
      body: asset.blob,
    });
    if (!res.ok) throw await errorOf(res, "Não foi possível enviar o arquivo");
    if (!isThumb(asset.id)) await cache.putAsset({ id: asset.id, projectId: asset.projectId, mime: asset.mime, name: asset.name, blob: asset.blob, createdAt: asset.createdAt });
  }

  async getAsset(id: ID): Promise<AssetRecord | undefined> {
    if (!isThumb(id)) {
      const hit = await cache.getAsset(id);
      if (hit) return hit;
    }
    const res = await call(`/api/assets/${encodeURIComponent(id)}`);
    if (res.status === 404) return undefined;
    if (!res.ok) throw await errorOf(res, "Não foi possível baixar o arquivo");
    const mime = res.headers.get("content-type") || "application/octet-stream";
    const blob = new Blob([await res.arrayBuffer()], { type: mime });
    const rec: AssetRecord = {
      id,
      projectId: res.headers.get("x-asset-project") || "",
      mime,
      name: decodeURIComponent(res.headers.get("x-asset-name") || "arquivo"),
      blob,
      createdAt: Date.now(),
    };
    if (!isThumb(id)) await cache.putAsset(rec);
    return rec;
  }

  async listAssets(projectId: ID): Promise<AssetRecord[]> {
    const res = await call(`/api/projects/${encodeURIComponent(projectId)}/assets`);
    if (!res.ok) throw await errorOf(res, "Não foi possível listar os arquivos");
    const metas = (await res.json()) as { id: string }[];
    const out: AssetRecord[] = [];
    for (const m of metas) {
      const a = await this.getAsset(m.id);
      if (a) out.push(a);
    }
    return out;
  }

  /** Arquivos só são apagados com o projeto, pela exclusão definitiva na Lixeira. */
  async deleteAsset(): Promise<void> {}
}
