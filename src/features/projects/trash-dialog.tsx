"use client";

import { RotateCcw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog, DialogBody, DialogContent } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/misc";
import type { ProjectSummary } from "@/lib/model/types";
import { getRepository } from "@/lib/persistence";
import { relativeTime } from "@/lib/utils/format";

/** Lixeira: restaurar projetos excluídos; exclusão definitiva só para administradores. */
export function TrashDialog({ open, onOpenChange, onChanged }: { open: boolean; onOpenChange: (o: boolean) => void; onChanged: () => void }) {
  return <Dialog open={open} onOpenChange={onOpenChange}>{open && <TrashContent onChanged={onChanged} />}</Dialog>;
}

function TrashContent({ onChanged }: { onChanged: () => void }) {
  const confirm = useConfirm();
  const [items, setItems] = useState<ProjectSummary[] | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await getRepository().listTrash());
    } catch (e) {
      console.error("[lixeira]", e);
      toast.error(e instanceof Error ? e.message : "Não foi possível abrir a Lixeira");
      setItems([]);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial
    load();
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((me: { role?: string } | null) => setIsAdmin(me?.role === "admin"))
      .catch(() => {});
  }, [load]);

  async function act(p: ProjectSummary, kind: "restore" | "purge") {
    if (kind === "purge") {
      const ok = await confirm({
        title: `Excluir "${p.name}" definitivamente?`,
        description: "O projeto, os participantes, as artes e o histórico de versões serão apagados para sempre. Isso não pode ser desfeito.",
        confirmLabel: "Excluir para sempre",
        danger: true,
      });
      if (!ok) return;
    }
    setBusy(p.id);
    try {
      if (kind === "restore") await getRepository().restoreProject(p.id);
      else await getRepository().purgeProject(p.id);
      toast.success(kind === "restore" ? `"${p.name}" restaurado` : `"${p.name}" excluído definitivamente`);
      await load();
      onChanged();
    } catch (e) {
      console.error("[lixeira]", e);
      toast.error(e instanceof Error ? e.message : "A ação falhou");
    } finally {
      setBusy(null);
    }
  }

  return (
    <DialogContent wide title="Lixeira" description="Projetos excluídos ficam aqui até serem restaurados. Só administradores podem excluir definitivamente.">
      <DialogBody>
        {items === null ? (
          <div className="flex justify-center py-8 text-muted">
            <Spinner className="size-5" />
          </div>
        ) : items.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">A Lixeira está vazia.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border" data-testid="trash-list">
            {items.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{p.name}</p>
                  <p className="text-xs text-muted">
                    Excluído {p.deletedAt ? relativeTime(p.deletedAt) : ""}
                    {p.deletedByName ? ` por ${p.deletedByName}` : ""} · {p.participantCount.toLocaleString("pt-BR")} participante(s)
                  </p>
                </div>
                <Button size="sm" onClick={() => act(p, "restore")} disabled={busy === p.id} data-testid="restore-project">
                  {busy === p.id ? <Spinner className="size-3" /> : <RotateCcw />} Restaurar
                </Button>
                {isAdmin && (
                  <Button size="sm" variant="danger-ghost" onClick={() => act(p, "purge")} disabled={busy === p.id}>
                    <Trash2 /> Excluir para sempre
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </DialogBody>
    </DialogContent>
  );
}
