"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { getRepository } from "@/lib/persistence";
import { cache } from "@/lib/persistence/cache";
import { ConflictError, OfflineError, TrashedError } from "@/lib/persistence/remote";
import { updateThumbnail } from "@/lib/runtime/thumbnail";
import { useWorkspace } from "./store";

const SAVE_DELAY = 1000;
const THUMB_DELAY = 4000;
const RETRY_DELAYS = [3000, 8000, 20000, 45000];

/**
 * Salvamento automático no servidor (projetos da equipe). Antes de enviar, guarda
 * uma cópia de segurança no navegador; se a internet cair, tenta de novo sozinho.
 * Se outra pessoa salvou antes, para e pergunta o que fazer (nunca sobrescreve calado).
 */
export function useAutosave() {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const thumbTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let inFlight: Promise<void> | null = null;
    let again = false;
    let retry = 0;
    let force = false;

    const save = async (): Promise<void> => {
      if (inFlight) {
        again = true;
        return inFlight;
      }
      const { project, saveState } = useWorkspace.getState();
      if (!project || saveState === "conflict") return;
      const repo = getRepository();
      inFlight = (async () => {
        useWorkspace.setState({ saveState: "saving" });
        await cache.putDraft({ id: project.id, project, baseVersion: repo.baseVersion(project.id), savedAt: Date.now() });
        try {
          await repo.saveProject(project, { force });
          force = false;
          retry = 0;
          if (useWorkspace.getState().project === project) {
            await cache.deleteDraft(project.id);
            useWorkspace.setState({ saveState: "saved" });
          }
        } catch (e) {
          if (e instanceof ConflictError) {
            useWorkspace.setState({ saveState: "conflict", conflict: { updatedByName: e.info.updatedByName, updatedAt: e.info.updatedAt } });
          } else if (e instanceof OfflineError) {
            useWorkspace.setState({ saveState: "offline" });
            const delay = RETRY_DELAYS[Math.min(retry++, RETRY_DELAYS.length - 1)];
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => void save(), delay);
          } else if (e instanceof TrashedError) {
            useWorkspace.setState({ saveState: "error" });
            toast.error("Este projeto foi para a Lixeira. Restaure-o na tela de projetos para continuar editando.");
          } else {
            console.error("[autosave]", e);
            useWorkspace.setState({ saveState: "error" });
            toast.error(e instanceof Error ? e.message : "Falha ao salvar. Suas alterações estão guardadas neste navegador.");
          }
        }
      })();
      try {
        await inFlight;
      } finally {
        inFlight = null;
      }
      if (again) {
        again = false;
        if (useWorkspace.getState().saveState !== "conflict") return save();
      }
    };

    // Resolver conflito "manter as minhas alterações": salva por cima.
    const onForce = () => {
      force = true;
      useWorkspace.setState({ conflict: null, saveState: "dirty" });
      void save();
    };
    window.addEventListener("cert:force-save", onForce);
    const onOnline = () => {
      if (useWorkspace.getState().saveState === "offline") void save();
    };
    window.addEventListener("online", onOnline);

    const scheduleThumb = () => {
      if (thumbTimer.current) clearTimeout(thumbTimer.current);
      thumbTimer.current = setTimeout(async () => {
        const { project } = useWorkspace.getState();
        if (!project) return;
        try {
          const id = await updateThumbnail(project);
          if (id && useWorkspace.getState().project?.thumbnailAssetId !== id) {
            // Fora do histórico de desfazer: a miniatura não é uma edição do usuário.
            const temporal = useWorkspace.temporal.getState();
            temporal.pause();
            useWorkspace.setState((s) => (s.project ? { project: { ...s.project, thumbnailAssetId: id }, saveState: "dirty" } : s));
            temporal.resume();
          }
        } catch (e) {
          console.warn("Miniatura não gerada", e);
        }
      }, THUMB_DELAY);
    };

    const unsub = useWorkspace.subscribe((state, prev) => {
      if (!state.project || state.project === prev.project || !prev.project || state.project.id !== prev.project.id) return;
      if (state.saveState === "conflict") return;
      if (state.saveState !== "dirty" && state.saveState !== "saving") useWorkspace.setState({ saveState: "dirty" });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), SAVE_DELAY);
      if (state.project.thumbnailAssetId === prev.project.thumbnailAssetId) scheduleThumb();
    });

    const flush = () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
        void save();
      }
    };
    const beforeUnload = (e: BeforeUnloadEvent) => {
      const s = useWorkspace.getState().saveState;
      if (s === "dirty" || s === "saving" || s === "offline" || s === "conflict") {
        flush();
        e.preventDefault();
      }
    };
    const onHide = () => document.visibilityState === "hidden" && flush();
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      unsub();
      flush();
      if (thumbTimer.current) clearTimeout(thumbTimer.current);
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener("cert:force-save", onForce);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, []);
}
