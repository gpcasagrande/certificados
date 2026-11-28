/** Estrutura do banco (idempotente: pode rodar a cada inicialização). */
export const SCHEMA_SQL = `
CREATE SCHEMA IF NOT EXISTS certificados;

CREATE TABLE IF NOT EXISTS certificados.projects (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  data             JSONB NOT NULL,
  version          INTEGER NOT NULL DEFAULT 1,
  participant_count INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'draft',
  thumbnail_asset_id TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       TEXT NOT NULL,
  created_by_name  TEXT,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       TEXT NOT NULL,
  updated_by_name  TEXT,
  deleted_at       TIMESTAMPTZ,
  deleted_by       TEXT,
  deleted_by_name  TEXT
);
CREATE INDEX IF NOT EXISTS projects_active_idx ON certificados.projects (updated_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS certificados.assets (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL,
  mime        TEXT NOT NULL,
  name        TEXT NOT NULL,
  size        BIGINT NOT NULL,
  storage_key TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS assets_project_idx ON certificados.assets (project_id);

CREATE TABLE IF NOT EXISTS certificados.versions (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  label       TEXT NOT NULL,
  auto        BOOLEAN NOT NULL DEFAULT false,
  data        JSONB NOT NULL,
  created_by  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS versions_project_idx ON certificados.versions (project_id, created_at DESC);
`;
