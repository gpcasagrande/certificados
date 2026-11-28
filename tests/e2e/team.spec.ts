import { expect, test, type Browser, type Page } from "@playwright/test";
import { SignJWT } from "jose";
import { addNameField, fixture, waitSaved } from "./helpers";

const SECRET = "e2e-segredo-sso-do-moura-one-com-32-caracteres";

/** Abre uma sessão nova (outro "computador") entrando pelo Moura One. */
async function entrarComo(browser: Browser, name: string, role = "gestor"): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({ email: `${name.toLowerCase()}@moura.com.br`, name, role, target: "certificados", purpose: "sso", jti: `team-${name}-${Math.random()}` })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(new TextEncoder().encode(SECRET));
  await page.goto(`/api/auth/sso?token=${encodeURIComponent(token)}`);
  await expect(page.getByTestId("current-user")).toHaveText(name);
  return page;
}

const card = (page: Page, name: string) => page.getByTestId("project-card").filter({ hasText: name });

test("equipe: projeto compartilhado, conflito, Lixeira e envio de projeto local", async ({ browser }) => {
  test.setTimeout(240_000);
  const ana = await entrarComo(browser, "Ana");
  const bia = await entrarComo(browser, "Bia", "admin");

  // Ana cria o projeto com a arte e o campo de nome.
  await ana.getByRole("button", { name: "Novo projeto" }).click();
  await ana.setInputFiles("[data-testid=artwork-input]", fixture("arte-horizontal.pdf"));
  await ana.fill("#project-name", "Congresso da Equipe");
  await ana.getByRole("button", { name: "Criar projeto" }).click();
  await ana.waitForURL(/\/projects\//);
  await addNameField(ana);
  await waitSaved(ana);
  const url = ana.url();

  // Bia (outro computador) vê o projeto, com quem editou, e abre com a arte e o campo.
  await bia.reload();
  await expect(card(bia, "Congresso da Equipe")).toContainText("por Ana");
  await card(bia, "Congresso da Equipe").getByRole("link", { name: "Congresso da Equipe" }).first().click();
  await bia.waitForURL(url);
  await bia.getByRole("tab", { name: "Camadas" }).click();
  await bia.locator("li", { hasText: "Nome completo" }).first().click();
  const biaPanel = bia.getByTestId("properties-panel");
  await expect(biaPanel.getByLabel("Tamanho da fonte")).toHaveValue("34");

  // Ana muda o tamanho e salva; Bia, com a versão antiga aberta, muda outra coisa → conflito.
  await ana.getByRole("tab", { name: "Camadas" }).click();
  await ana.locator("li", { hasText: "Nome completo" }).first().click();
  const anaPanel = ana.getByTestId("properties-panel");
  await anaPanel.getByLabel("Tamanho da fonte").fill("28");
  await anaPanel.getByLabel("Tamanho da fonte").press("Enter");
  await waitSaved(ana);

  await biaPanel.getByLabel("Tamanho da fonte").fill("40");
  await biaPanel.getByLabel("Tamanho da fonte").press("Enter");
  await expect(bia.getByText("Este projeto foi alterado por outra pessoa").first()).toBeVisible();
  await expect(bia.getByRole("dialog")).toContainText("Ana salvou este projeto");
  await bia.getByTestId("conflict-theirs").click();
  await bia.getByRole("tab", { name: "Camadas" }).click();
  await bia.locator("li", { hasText: "Nome completo" }).first().click();
  await expect(biaPanel.getByLabel("Tamanho da fonte")).toHaveValue("28");

  // Bia manda para a Lixeira; Ana restaura.
  await bia.goto("/");
  await card(bia, "Congresso da Equipe").getByRole("button", { name: /Ações de/ }).click();
  await bia.getByRole("menuitem", { name: "Excluir" }).click();
  await bia.getByRole("button", { name: "Mover para a Lixeira" }).click();
  await expect(card(bia, "Congresso da Equipe")).toHaveCount(0);
  await ana.goto("/");
  await expect(card(ana, "Congresso da Equipe")).toHaveCount(0);
  await ana.getByTestId("open-trash").click();
  await expect(ana.getByTestId("trash-list")).toContainText("por Bia");
  await ana.getByTestId("restore-project").click();
  await ana.keyboard.press("Escape");
  await expect(card(ana, "Congresso da Equipe")).toHaveCount(1);

  // Projeto antigo, salvo só no navegador da Ana: "Enviar para a equipe".
  await ana.evaluate(async () => {
    const now = Date.now();
    const project = {
      schemaVersion: 1, id: "localAntigo1", name: "Projeto Antigo Local", createdAt: now, updatedAt: now, status: "draft",
      templates: [{ id: "t1", name: "Modelo principal", page: { widthPt: 841.89, heightPt: 595.28, preset: "A4-landscape" }, background: null, elements: [], marginPt: 28, guides: [] }],
      columns: [{ id: "c1", key: "nome", label: "Nome" }],
      participants: [{ id: "p1", values: { c1: "Maria" }, templateId: "t1", overrides: {} }],
      globals: [], exportSettings: { format: "pdf-zip", fileNamePattern: "Certificado_{{nome}}", zipLayout: "flat", zipGroupColumnId: null, dpi: 300, jpgQuality: 0.92 },
      thumbnailAssetId: null, lastExportAt: null, templateRules: [], customFonts: [],
    };
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open("estudio-certificados", 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const n of ["projects", "summaries"]) if (!db.objectStoreNames.contains(n)) db.createObjectStore(n, { keyPath: "id" });
        for (const n of ["assets", "versions"]) if (!db.objectStoreNames.contains(n)) db.createObjectStore(n, { keyPath: "id" }).createIndex("byProject", "projectId");
      };
      req.onsuccess = () => {
        const tx = req.result.transaction(["projects", "summaries"], "readwrite");
        tx.objectStore("projects").put(project);
        tx.objectStore("summaries").put({ id: project.id, name: project.name, createdAt: now, updatedAt: now, status: "draft", participantCount: 1, thumbnailAssetId: null });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  });
  await ana.reload();
  await expect(card(ana, "Projeto Antigo Local")).toContainText("Só neste navegador");
  await card(ana, "Projeto Antigo Local").getByTestId("upload-local").click();
  await expect(card(ana, "Projeto Antigo Local")).not.toContainText("Só neste navegador");
  await bia.reload();
  await expect(card(bia, "Projeto Antigo Local")).toContainText("por Ana");

  await ana.context().close();
  await bia.context().close();
});
