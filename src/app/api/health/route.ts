import { connection } from "next/server";
import { db } from "@/lib/server/db";

/** Verificação de saúde (Railway): servidor no ar e banco respondendo. Pública, sem dados. */
export async function GET() {
  // Sempre na hora da chamada (nunca pré-gerada no build).
  await connection();
  try {
    await (await db()).query("SELECT 1");
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[health] banco indisponível", e);
    return Response.json({ ok: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
