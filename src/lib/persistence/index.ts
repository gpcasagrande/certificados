"use client";

import { IndexedDbRepository } from "./indexeddb";
import { RemoteRepository } from "./remote";

let remote: RemoteRepository | null = null;
let local: IndexedDbRepository | null = null;

/** Projetos da equipe (servidor). */
export function getRepository(): RemoteRepository {
  remote ??= new RemoteRepository();
  return remote;
}

/** Projetos antigos que ficaram só neste navegador (antes do banco compartilhado). */
export function getLocalRepository(): IndexedDbRepository | null {
  if (typeof indexedDB === "undefined") return null;
  local ??= new IndexedDbRepository();
  return local;
}
