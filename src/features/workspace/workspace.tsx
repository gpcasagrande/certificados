"use client";

import { FolderX } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";
import { EditorView } from "@/features/editor/editor-view";
import { ExportView } from "@/features/export/export-view";
import { ParticipantsView } from "@/features/participants/participants-view";
import { PreviewView } from "@/features/preview/preview-view";
import { toast } from "sonner";
import { getRepository } from "@/lib/persistence";
import { cache } from "@/lib/persistence/cache";
import { useWorkspace } from "./store";
import { ConflictDialog } from "./conflict-dialog";
import { TopBar } from "./top-bar";
import { useAutosave } from "./use-autosave";
import { useShortcuts } from "./use-shortcuts";
import { useAutoVersions } from "./use-versions";

export function Workspace() {
  const { id } = useParams<{ id: string }>();
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const loadedId = useWorkspace((s) => s.project?.id);
  const tab = useWorkspace((s) => s.tab);

  useAutosave();
  useShortcuts();
  useAutoVersions(status === "ready" ? id : undefined);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const repo = getRepository();
        const info = await repo.getProjectInfo(id);
        if (!alive) return;
        if (!info) return setStatus("missing");
        const draft = await cache.getDraft(id);
        const ws = useWorkspace.getState();
        if (draft && draft.baseVersion === info.version) {
          // Alterações que não chegaram ao servidor (queda de internet / aba fechada): recupera e reenvia.
          ws.load(draft.project);
          useWorkspace.setState({ saveState: "dirty", project: { ...draft.project, updatedAt: Date.now() } });
          toast.info("Recuperamos alterações suas que ainda não tinham sido salvas.");
        } else {
          ws.load(info.project);
          if (draft) {
            toast.warning(`Você tem alterações de ${new Date(draft.savedAt).toLocaleString("pt-BR")} que não foram salvas, e o projeto foi alterado depois disso.`, {
              duration: 20000,
              action: {
                label: "Usar as minhas",
                onClick: () => {
                  useWorkspace.getState().load(draft.project);
                  window.dispatchEvent(new CustomEvent("cert:force-save"));
                },
              },
              cancel: { label: "Descartar", onClick: () => void cache.deleteDraft(id) },
            });
          }
        }
        setStatus("ready");
      } catch (e) {
        console.error("[workspace] falha ao abrir projeto", e);
        if (alive) setStatus("error");
      }
    })();
    return () => {
      alive = false;
    };
  }, [id]);

  if (status === "missing" || status === "error") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <FolderX className="size-10 text-muted" />
        <p className="text-base font-semibold">{status === "missing" ? "Projeto não encontrado" : "Não foi possível abrir o projeto"}</p>
        <p className="max-w-sm text-sm text-muted">
          {status === "missing"
            ? "Ele pode ter ido para a Lixeira (restaure-o na tela de projetos) ou ainda estar só no navegador de quem o criou."
            : "Verifique sua conexão com a internet e tente de novo."}
        </p>
        <Button asChild variant="primary">
          <Link href="/">Voltar aos projetos</Link>
        </Button>
      </div>
    );
  }
  if (status === "loading" || loadedId !== id) {
    return (
      <div className="flex h-full items-center justify-center text-muted">
        <Spinner className="size-6" />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TopBar />
      {tab === "editor" && <EditorView />}
      {tab === "participants" && <ParticipantsView />}
      {tab === "preview" && <PreviewView />}
      {tab === "export" && <ExportView />}
      <ConflictDialog />
    </div>
  );
}
