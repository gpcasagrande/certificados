import type { AssetRecord, ID, Project, ProjectSummary, ProjectVersion } from "@/lib/model/types";
import { migrateProject } from "@/lib/model/migrate";
import { deriveStatus } from "@/lib/persistence/repository";
import type { SessionUser } from "@/lib/auth/session";
import type { Queryable } from "./db";
import type { ObjectStorage } from "./storage";

/** Regras de acesso aos dados dos projetos da equipe (todos da equipe veem todos). */

export const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
export const isId = (v: unknown): v is string => typeof v === "string" && ID_RE.test(v);

interface ProjectRow {
  id: string;
  name: string;
  data: Project;
  version: number;
  participant_count: number;
  status: Project["status"];
  thumbnail_asset_id: string | null;
  created_at: Date;
  created_by_name: string | null;
  updated_at: Date;
  updated_by_name: string | null;
  deleted_at: Date | null;
  deleted_by_name: string | null;
}

const SUMMARY_COLS = "id, name, version, participant_count, status, thumbnail_asset_id, created_at, created_by_name, updated_at, updated_by_name, deleted_at, deleted_by_name";

function toSummary(r: Omit<ProjectRow, "data">): ProjectSummary {
  return {
    id: r.id,
    name: r.name,
    createdAt: new Date(r.created_at).getTime(),
    updatedAt: new Date(r.updated_at).getTime(),
    status: r.status,
    participantCount: r.participant_count,
    thumbnailAssetId: r.thumbnail_asset_id,
    createdByName: r.created_by_name,
    updatedByName: r.updated_by_name,
    deletedAt: r.deleted_at ? new Date(r.deleted_at).getTime() : null,
    deletedByName: r.deleted_by_name,
  };
}

export async function listProjects(q: Queryable): Promise<ProjectSummary[]> {
  const { rows } = await q.query(`SELECT ${SUMMARY_COLS} FROM certificados.projects WHERE deleted_at IS NULL ORDER BY updated_at DESC`);
  return rows.map((r) => toSummary(r as ProjectRow));
}

export interface StoredProject {
  project: Project;
  version: number;
  updatedAt: number;
  updatedByName: string | null;
}

export async function getProject(q: Queryable, id: ID): Promise<StoredProject | null> {
  const { rows } = await q.query<ProjectRow>(
    "SELECT data, version, updated_at, updated_by_name FROM certificados.projects WHERE id = $1 AND deleted_at IS NULL",
    [id],
  );
  const r = rows[0];
  if (!r) return null;
  return { project: migrateProject(r.data), version: r.version, updatedAt: new Date(r.updated_at).getTime(), updatedByName: r.updated_by_name };
}

/** Verificação mínima de forma: o projeto é sempre um objeto com os campos principais. */
export function validateProject(p: unknown, id: ID): p is Project {
  if (!p || typeof p !== "object") return false;
  const x = p as Partial<Project>;
  return x.id === id && typeof x.name === "string" && Array.isArray(x.templates) && x.templates.length > 0 && Array.isArray(x.participants) && Array.isArray(x.columns);
}

export type SaveResult =
  | { ok: true; version: number; updatedAt: number }
  | { ok: false; reason: "conflict"; version: number; updatedAt: number; updatedByName: string | null }
  | { ok: false; reason: "deleted" };

/**
 * Grava o projeto inteiro. `baseVersion` é a versão que o navegador abriu: se outra
 * pessoa salvou depois disso, devolve conflito em vez de sobrescrever (a menos que
 * `force`). `baseVersion` nulo = projeto novo.
 */
export async function saveProject(q: Queryable, user: SessionUser, project: Project, baseVersion: number | null, force = false): Promise<SaveResult> {
  const name = project.name.slice(0, 200);
  const cols = [project.participants.length, deriveStatus(project), project.thumbnailAssetId ?? null];
  if (baseVersion === null && !force) {
    const ins = await q.query<{ version: number; updated_at: Date }>(
      `INSERT INTO certificados.projects (id, name, data, participant_count, status, thumbnail_asset_id, created_by, created_by_name, updated_by, updated_by_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $7, $8)
       ON CONFLICT (id) DO NOTHING RETURNING version, updated_at`,
      [project.id, name, JSON.stringify(project), ...cols, user.email, user.name],
    );
    if (ins.rows[0]) return { ok: true, version: ins.rows[0].version, updatedAt: new Date(ins.rows[0].updated_at).getTime() };
  } else {
    const upd = await q.query<{ version: number; updated_at: Date }>(
      `UPDATE certificados.projects
          SET name = $2, data = $3, participant_count = $4, status = $5, thumbnail_asset_id = $6,
              updated_by = $7, updated_by_name = $8, updated_at = now(), version = version + 1
        WHERE id = $1 AND deleted_at IS NULL AND ($9::boolean OR version = $10)
        RETURNING version, updated_at`,
      [project.id, name, JSON.stringify(project), ...cols, user.email, user.name, force, baseVersion ?? 0],
    );
    if (upd.rows[0]) return { ok: true, version: upd.rows[0].version, updatedAt: new Date(upd.rows[0].updated_at).getTime() };
  }
  const cur = await q.query<ProjectRow>("SELECT version, updated_at, updated_by_name, deleted_at FROM certificados.projects WHERE id = $1", [project.id]);
  const r = cur.rows[0];
  if (!r || r.deleted_at) return { ok: false, reason: "deleted" };
  return { ok: false, reason: "conflict", version: r.version, updatedAt: new Date(r.updated_at).getTime(), updatedByName: r.updated_by_name };
}

/** Exclusão vai para a Lixeira (nunca apaga direto). */
export async function trashProject(q: Queryable, user: SessionUser, id: ID): Promise<boolean> {
  const r = await q.query(
    "UPDATE certificados.projects SET deleted_at = now(), deleted_by = $2, deleted_by_name = $3 WHERE id = $1 AND deleted_at IS NULL",
    [id, user.email, user.name],
  );
  return (r.rowCount ?? 0) > 0;
}

export async function listTrash(q: Queryable): Promise<ProjectSummary[]> {
  const { rows } = await q.query(`SELECT ${SUMMARY_COLS} FROM certificados.projects WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`);
  return rows.map((r) => toSummary(r as ProjectRow));
}

export async function restoreProject(q: Queryable, user: SessionUser, id: ID): Promise<boolean> {
  const r = await q.query(
    `UPDATE certificados.projects SET deleted_at = NULL, deleted_by = NULL, deleted_by_name = NULL,
            updated_at = now(), updated_by = $2, updated_by_name = $3, version = version + 1
      WHERE id = $1 AND deleted_at IS NOT NULL`,
    [id, user.email, user.name],
  );
  return (r.rowCount ?? 0) > 0;
}

/** Exclusão definitiva (só pela Lixeira): apaga projeto, versões, arquivos do banco e do armazenamento. */
export async function purgeProject(q: Queryable, storage: ObjectStorage, id: ID): Promise<boolean> {
  const p = await q.query("SELECT 1 FROM certificados.projects WHERE id = $1 AND deleted_at IS NOT NULL", [id]);
  if (!p.rows[0]) return false;
  const assets = await q.query<{ storage_key: string }>("SELECT storage_key FROM certificados.assets WHERE project_id = $1", [id]);
  for (const a of assets.rows) await storage.delete(a.storage_key);
  await q.query("DELETE FROM certificados.assets WHERE project_id = $1", [id]);
  await q.query("DELETE FROM certificados.versions WHERE project_id = $1", [id]);
  await q.query("DELETE FROM certificados.projects WHERE id = $1", [id]);
  return true;
}

// ── Versões do layout ──────────────────────────────────────────────────────

export async function listVersions(q: Queryable, projectId: ID): Promise<ProjectVersion[]> {
  const { rows } = await q.query<{ id: string; project_id: string; created_at: Date; label: string; auto: boolean; data: ProjectVersion["data"] }>(
    "SELECT id, project_id, created_at, label, auto, data FROM certificados.versions WHERE project_id = $1 ORDER BY created_at DESC",
    [projectId],
  );
  return rows.map((r) => ({ id: r.id, projectId: r.project_id, createdAt: new Date(r.created_at).getTime(), label: r.label, auto: r.auto, data: r.data }));
}

export async function saveVersion(q: Queryable, user: SessionUser, v: ProjectVersion): Promise<void> {
  await q.query(
    `INSERT INTO certificados.versions (id, project_id, created_at, label, auto, data, created_by)
     VALUES ($1, $2, to_timestamp($3 / 1000.0), $4, $5, $6, $7)
     ON CONFLICT (id) DO UPDATE SET label = EXCLUDED.label, auto = EXCLUDED.auto`,
    [v.id, v.projectId, v.createdAt, v.label.slice(0, 200), v.auto, JSON.stringify(v.data), user.email],
  );
}

export async function deleteVersion(q: Queryable, id: ID): Promise<void> {
  await q.query("DELETE FROM certificados.versions WHERE id = $1", [id]);
}

// ── Arquivos ───────────────────────────────────────────────────────────────

export const ALLOWED_MIME = new Set(["application/pdf", "image/png", "image/jpeg", "font/ttf", "font/otf", "application/zip"]);
export const MAX_ASSET_BYTES = 60 * 1024 * 1024;

export type AssetMeta = Omit<AssetRecord, "blob"> & { size: number; storageKey: string };

export async function getAssetMeta(q: Queryable, id: ID): Promise<AssetMeta | null> {
  const { rows } = await q.query<{ id: string; project_id: string; mime: string; name: string; size: string; storage_key: string; created_at: Date }>(
    "SELECT id, project_id, mime, name, size, storage_key, created_at FROM certificados.assets WHERE id = $1",
    [id],
  );
  const r = rows[0];
  return r ? { id: r.id, projectId: r.project_id, mime: r.mime, name: r.name, size: Number(r.size), storageKey: r.storage_key, createdAt: new Date(r.created_at).getTime() } : null;
}

export async function listAssets(q: Queryable, projectId: ID): Promise<AssetMeta[]> {
  const { rows } = await q.query<{ id: string }>("SELECT id FROM certificados.assets WHERE project_id = $1 ORDER BY created_at", [projectId]);
  const out: AssetMeta[] = [];
  for (const r of rows) {
    const m = await getAssetMeta(q, r.id);
    if (m) out.push(m);
  }
  return out;
}

/** Grava um arquivo: bytes no armazenamento e os dados dele no banco. */
export async function putAsset(
  q: Queryable,
  storage: ObjectStorage,
  user: SessionUser,
  a: { id: ID; projectId: ID; mime: string; name: string; bytes: Uint8Array },
): Promise<"ok" | "forbidden"> {
  const existing = await getAssetMeta(q, a.id);
  // Um id de arquivo pertence a um único projeto: não deixa sobrescrever o arquivo de outro projeto.
  if (existing && existing.projectId !== a.projectId) return "forbidden";
  const key = `projetos/${a.projectId}/${a.id}`;
  await storage.put(key, a.bytes, a.mime);
  await q.query(
    `INSERT INTO certificados.assets (id, project_id, mime, name, size, storage_key, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (id) DO UPDATE SET mime = EXCLUDED.mime, name = EXCLUDED.name, size = EXCLUDED.size`,
    [a.id, a.projectId, a.mime, a.name.slice(0, 200), a.bytes.length, key, user.email],
  );
  return "ok";
}
