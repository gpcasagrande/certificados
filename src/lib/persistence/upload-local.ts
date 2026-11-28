import type { ID } from "@/lib/model/types";
import type { IndexedDbRepository } from "./indexeddb";
import { ConflictError, type RemoteRepository } from "./remote";

/**
 * Envia para a equipe um projeto que estava só neste navegador: arquivos, projeto e
 * versões. Só apaga a cópia local depois que tudo chegou ao servidor.
 */
export async function uploadLocalProject(local: IndexedDbRepository, remote: RemoteRepository, id: ID, onStep?: (msg: string) => void): Promise<"ok" | "already"> {
  const project = await local.getProject(id);
  if (!project) throw new Error("Projeto não encontrado neste navegador");
  const assets = await local.listAssets(id);
  let i = 0;
  for (const a of assets) {
    onStep?.(`Enviando arquivos (${++i} de ${assets.length})…`);
    await remote.putAsset(a);
  }
  onStep?.("Enviando o projeto…");
  try {
    await remote.saveProject(project);
  } catch (e) {
    // Já existe na equipe com este id (enviado antes de outro computador ou de outra aba).
    if (e instanceof ConflictError) return "already";
    throw e;
  }
  const versions = await local.listVersions(id);
  for (const v of versions) await remote.saveVersion(v);
  await local.deleteProject(id);
  return "ok";
}
