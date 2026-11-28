import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProject } from "@/lib/model/defaults";
import type { SessionUser } from "@/lib/auth/session";
import { migrate } from "@/lib/server/db";
import {
  getAssetMeta,
  getProject,
  listAssets,
  listProjects,
  listTrash,
  listVersions,
  purgeProject,
  putAsset,
  restoreProject,
  saveProject,
  saveVersion,
  trashProject,
  validateProject,
} from "@/lib/server/projects";
import type { ObjectStorage } from "@/lib/server/storage";

// Usa um Postgres real (TEST_DATABASE_URL). Sem ele, estes testes não rodam.
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

const ana: SessionUser = { email: "ana@moura.com.br", name: "Ana", role: "gestor", via: "moura-one" };
const bia: SessionUser = { email: "bia@moura.com.br", name: "Bia", role: "admin", via: "moura-one" };

class MemStorage implements ObjectStorage {
  files = new Map<string, Uint8Array>();
  async put(k: string, b: Uint8Array) {
    this.files.set(k, b);
  }
  async get(k: string) {
    return this.files.get(k) ?? null;
  }
  async delete(k: string) {
    this.files.delete(k);
  }
}

let pool: Pool;

d("projetos da equipe no banco", () => {
  beforeAll(async () => {
    pool = new Pool({ connectionString: url });
    await pool.query("DROP SCHEMA IF EXISTS certificados CASCADE");
    await migrate(pool);
    await migrate(pool); // idempotente
  });
  afterAll(async () => {
    await pool?.end();
  });

  it("cria, lista, abre e registra quem editou", async () => {
    const p = createProject("Congresso");
    expect(await saveProject(pool, ana, p, null)).toMatchObject({ ok: true, version: 1 });
    const list = await listProjects(pool);
    expect(list.find((x) => x.id === p.id)).toMatchObject({ name: "Congresso", createdByName: "Ana", updatedByName: "Ana", participantCount: 0 });
    const got = await getProject(pool, p.id);
    expect(got?.project.name).toBe("Congresso");
    expect(got?.version).toBe(1);
  });

  it("detecta quando outra pessoa salvou antes (sem sobrescrever)", async () => {
    const p = createProject("Seminário");
    await saveProject(pool, ana, p, null);
    // Ana e Bia abrem a versão 1. Bia salva primeiro.
    expect(await saveProject(pool, bia, { ...p, name: "Seminário (Bia)" }, 1)).toMatchObject({ ok: true, version: 2 });
    const r = await saveProject(pool, ana, { ...p, name: "Seminário (Ana)" }, 1);
    expect(r).toMatchObject({ ok: false, reason: "conflict", version: 2, updatedByName: "Bia" });
    expect((await getProject(pool, p.id))?.project.name).toBe("Seminário (Bia)");
    // Ana escolhe manter a dela.
    expect(await saveProject(pool, ana, { ...p, name: "Seminário (Ana)" }, 1, true)).toMatchObject({ ok: true, version: 3 });
    // Criar de novo com o mesmo id não sobrescreve.
    expect(await saveProject(pool, bia, p, null)).toMatchObject({ ok: false, reason: "conflict" });
  });

  it("Lixeira: excluir, restaurar e excluir definitivamente apaga os arquivos", async () => {
    const st = new MemStorage();
    const p = createProject("Para a lixeira");
    await saveProject(pool, ana, p, null);
    await putAsset(pool, st, ana, { id: "arte1", projectId: p.id, mime: "application/pdf", name: "arte.pdf", bytes: new Uint8Array([1, 2, 3]) });
    await saveVersion(pool, ana, { id: "v1", projectId: p.id, createdAt: Date.now(), label: "v1", auto: false, data: { templates: p.templates, globals: [], customFonts: [], templateRules: [] } });

    expect(await purgeProject(pool, st, p.id)).toBe(false); // só pela Lixeira
    expect(await trashProject(pool, bia, p.id)).toBe(true);
    expect((await listProjects(pool)).some((x) => x.id === p.id)).toBe(false);
    expect(await getProject(pool, p.id)).toBeNull();
    expect((await listTrash(pool)).find((x) => x.id === p.id)).toMatchObject({ deletedByName: "Bia" });
    expect(await saveProject(pool, ana, p, 1)).toEqual({ ok: false, reason: "deleted" });

    expect(await restoreProject(pool, ana, p.id)).toBe(true);
    expect((await getProject(pool, p.id))?.project.name).toBe("Para a lixeira");

    await trashProject(pool, ana, p.id);
    expect(await purgeProject(pool, st, p.id)).toBe(true);
    expect(st.files.size).toBe(0);
    expect(await getAssetMeta(pool, "arte1")).toBeNull();
    expect(await listVersions(pool, p.id)).toEqual([]);
  });

  it("arquivos: um id pertence a um único projeto", async () => {
    const st = new MemStorage();
    const a = createProject("A");
    const b = createProject("B");
    await saveProject(pool, ana, a, null);
    await saveProject(pool, ana, b, null);
    expect(await putAsset(pool, st, ana, { id: "logo", projectId: a.id, mime: "image/png", name: "logo.png", bytes: new Uint8Array([9]) })).toBe("ok");
    expect(await putAsset(pool, st, ana, { id: "logo", projectId: b.id, mime: "image/png", name: "x.png", bytes: new Uint8Array([7]) })).toBe("forbidden");
    expect((await listAssets(pool, a.id)).map((x) => x.id)).toEqual(["logo"]);
    expect(await st.get(`projetos/${a.id}/logo`)).toEqual(new Uint8Array([9]));
  });

  it("valida a forma do projeto", () => {
    const p = createProject("X");
    expect(validateProject(p, p.id)).toBe(true);
    expect(validateProject({ ...p, id: "outro" }, p.id)).toBe(false);
    expect(validateProject({ id: p.id }, p.id)).toBe(false);
    expect(validateProject(null, p.id)).toBe(false);
  });
});
