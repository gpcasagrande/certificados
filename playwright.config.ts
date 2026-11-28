import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3199);

// Sem locale UTF-8 o Chromium troca nomes de download acentuados por "download".
process.env.LANG ||= "C.UTF-8";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ADMIN_PASSWORD: "senha-e2e",
      AUTH_SECRET: "e2e-secret-com-pelo-menos-trinta-e-dois-caracteres",
      MOURA_ONE_SSO_SECRET: "e2e-segredo-sso-do-moura-one-com-32-caracteres",
      DATABASE_URL: process.env.E2E_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/cert_e2e",
      STORAGE_DIR: path.resolve("test-results/e2e-storage"),
    },
  },
});
