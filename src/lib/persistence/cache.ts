import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { ID, Project } from "@/lib/model/types";

/**
 * Cache local do navegador para os projetos da equipe:
 * - `assets`: arquivos já baixados (artes e fontes não mudam depois de enviadas);
 * - `drafts`: cópia de segurança do que ainda não chegou ao servidor (queda de
 *   internet, aba fechada no meio do salvamento).
 */
export interface Draft {
  id: ID;
  project: Project;
  baseVersion: number | null;
  savedAt: number;
}

interface CacheDB extends DBSchema {
  assets: { key: string; value: { id: string; projectId: string; mime: string; name: string; blob: Blob; createdAt: number } };
  drafts: { key: string; value: Draft };
}

let dbp: Promise<IDBPDatabase<CacheDB>> | null = null;

function cacheDb() {
  dbp ??= openDB<CacheDB>("moura-certificados-cache", 1, {
    upgrade(db) {
      db.createObjectStore("assets", { keyPath: "id" });
      db.createObjectStore("drafts", { keyPath: "id" });
    },
  });
  return dbp;
}

/** Erros do cache nunca impedem o uso: ele é só uma camada de conveniência e segurança. */
async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    if (typeof indexedDB === "undefined") return fallback;
    return await fn();
  } catch (e) {
    console.warn("[cache] indisponível", e);
    return fallback;
  }
}

export const cache = {
  getAsset: (id: string) => safe(async () => (await cacheDb()).get("assets", id), undefined),
  putAsset: (a: CacheDB["assets"]["value"]) => safe(async () => void (await (await cacheDb()).put("assets", a)), undefined),
  getDraft: (id: string) => safe(async () => (await cacheDb()).get("drafts", id), undefined),
  putDraft: (d: Draft) => safe(async () => void (await (await cacheDb()).put("drafts", d)), undefined),
  deleteDraft: (id: string) => safe(async () => void (await (await cacheDb()).delete("drafts", id)), undefined),
};
