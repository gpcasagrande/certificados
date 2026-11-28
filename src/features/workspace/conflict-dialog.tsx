"use client";

import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/misc";
import { getRepository } from "@/lib/persistence";
import { cache } from "@/lib/persistence/cache";
import { useWorkspace } from "./store";

const hora = (ts: number) => new Date(ts).toLocaleString("pt-BR", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

/** Duas pessoas editaram o mesmo projeto: a pessoa escolhe qual versão fica. */
export function ConflictDialog() {
  const conflict = useWorkspace((s) => s.conflict);
  const [busy, setBusy] = useState(false);
  if (!conflict) return null;
  const who = conflict.updatedByName || "Outra pessoa";

  async function loadTheirs() {
    const id = useWorkspace.getState().project?.id;
    if (!id) return;
    setBusy(true);
    try {
      const p = await getRepository().getProject(id);
      if (!p) throw new Error("O projeto não foi encontrado (pode ter ido para a Lixeira).");
      await cache.deleteDraft(id);
      const ui = useWorkspace.getState();
      ui.load(p);
      useWorkspace.setState({ tab: ui.tab });
      toast.success(`Você está vendo a versão salva por ${who}.`);
    } catch (e) {
      console.error("[conflito] falha ao recarregar", e);
      toast.error(e instanceof Error ? e.message : "Não foi possível recarregar o projeto.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={() => {}}>
      <DialogContent title="Este projeto foi alterado por outra pessoa" onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()}>
        <DialogBody className="space-y-3 text-sm">
          <p className="flex gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
            <span>
              <strong>{who}</strong> salvou este projeto às {hora(conflict.updatedAt)}, depois que você o abriu. Para não apagar o trabalho de ninguém sem querer, suas últimas alterações ainda não foram gravadas.
            </span>
          </p>
          <ul className="list-disc space-y-1 pl-5 text-[13px] text-muted">
            <li>
              <strong className="text-foreground">Ver a versão de {who}</strong>: carrega o que {who} salvou e descarta suas alterações não gravadas.
            </li>
            <li>
              <strong className="text-foreground">Manter as minhas</strong>: grava a sua versão por cima da de {who}. Antes de decidir, combine com {who} se possível.
            </li>
          </ul>
        </DialogBody>
        <DialogFooter>
          <Button onClick={loadTheirs} disabled={busy} data-testid="conflict-theirs">
            {busy && <Spinner />} Ver a versão de {who}
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => window.dispatchEvent(new CustomEvent("cert:force-save"))} data-testid="conflict-mine">
            Manter as minhas
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
