import { expect, test } from "@playwright/test";
import { SignJWT } from "jose";

const SECRET = "e2e-segredo-sso-do-moura-one-com-32-caracteres";

async function pass(claims: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ email: "gestora@moura.com.br", name: "Gestora Teste", role: "gestor", target: "certificados", purpose: "sso", jti: `e2e-${Math.random()}`, ...claims })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .sign(new TextEncoder().encode(SECRET));
}

test.describe("entrada pelo Moura One", () => {
  test("passe válido abre os projetos sem senha e mostra quem entrou", async ({ page, context }) => {
    const token = await pass();
    await page.goto(`/api/auth/sso?token=${encodeURIComponent(token)}`);
    await expect(page).toHaveURL((u) => u.pathname === "/" && !u.search.includes("token"));
    await expect(page.getByRole("heading", { name: "Projetos" })).toBeVisible();
    await expect(page.getByTestId("current-user")).toHaveText("Gestora Teste");
    const cookie = (await context.cookies()).find((c) => c.name === "cert_session");
    expect(cookie?.httpOnly).toBe(true);

    // O mesmo passe não serve uma segunda vez (outro navegador).
    await context.clearCookies();
    await page.goto(`/api/auth/sso?token=${encodeURIComponent(token)}`);
    await expect(page).toHaveURL(/\/login\?erro=sso-reutilizado/);
    await expect(page.getByText("Este link de acesso já foi usado")).toBeVisible();
  });

  test("operador e passe adulterado não entram", async ({ page }) => {
    await page.goto(`/api/auth/sso?token=${encodeURIComponent(await pass({ role: "operador" }))}`);
    await expect(page).toHaveURL(/\/login\?erro=sso-papel/);
    await expect(page.getByText("Seu perfil no Moura One não tem acesso")).toBeVisible();

    await page.goto(`/api/auth/sso?token=${encodeURIComponent((await pass()).slice(0, -3) + "abc")}`);
    await expect(page).toHaveURL(/\/login\?erro=sso-invalido/);
    await page.goto("/");
    await expect(page).toHaveURL(/\/login/);
  });
});

test("entrada pelo Moura One redireciona com endereço relativo (funciona atrás do proxy)", async ({ request }) => {
  const res = await request.get("/api/auth/sso?token=invalido", { maxRedirects: 0 });
  expect(res.status()).toBe(303);
  expect(res.headers()["location"]).toBe("/login?erro=sso-invalido");
});
