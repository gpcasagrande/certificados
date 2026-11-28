"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Eye, EyeOff, LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Spinner } from "@/components/ui/misc";

/** Aceita apenas destinos na mesma origem (evita redirecionamento aberto, ex.: "/\\evil.com"). */
function safeNext(next: string | null): string {
  if (!next) return "/";
  try {
    const url = new URL(next, window.location.origin);
    return url.origin === window.location.origin ? url.pathname + url.search + url.hash : "/";
  } catch {
    return "/";
  }
}

const SSO_ERRORS: Record<string, string> = {
  "sso-expirado": "O acesso pelo Moura One expirou. Clique de novo em Certificados no Moura One.",
  "sso-reutilizado": "Este link de acesso já foi usado. Clique de novo em Certificados no Moura One.",
  "sso-papel": "Seu perfil no Moura One não tem acesso aos Certificados. Fale com um administrador.",
  "sso-invalido": "Não foi possível validar o acesso vindo do Moura One. Clique de novo em Certificados no Moura One.",
  "sso-nao-configurado": "A entrada pelo Moura One ainda não está configurada neste servidor.",
};

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(() => SSO_ERRORS[params.get("erro") ?? ""] ?? null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "Não foi possível entrar");
        setLoading(false);
        return;
      }
      router.replace(safeNext(params.get("next")));
      router.refresh();
    } catch {
      setError("Falha de conexão");
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="password">Senha de acesso</Label>
        <div className="relative">
          <LockKeyhole className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input
            id="password"
            name="password"
            type={show ? "text" : "password"}
            autoComplete="current-password"
            autoFocus
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-10 pl-8 pr-9"
            aria-invalid={!!error}
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-foreground"
            aria-label={show ? "Ocultar senha" : "Mostrar senha"}
          >
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        {error && (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        )}
      </div>
      <Button type="submit" variant="primary" size="lg" className="w-full" disabled={loading || !password}>
        {loading ? <Spinner /> : null}
        Entrar
      </Button>
      <p className="text-center text-xs text-muted">
        Faz parte da equipe? Entre pelo <strong className="font-medium text-foreground">Moura One</strong>, no menu <strong className="font-medium text-foreground">Certificados</strong>, sem precisar de senha.
      </p>
    </form>
  );
}
