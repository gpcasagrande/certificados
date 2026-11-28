"use client";

import {
  ArrowLeft,
  CloudUpload,
  Copy,
  Download,
  FolderOpen,
  HardDrive,
  ImageOff,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Logo } from "@/components/logo";
import { MOURA_ONE_URL } from "@/lib/brand";
import { CurrentUser } from "@/components/current-user";
import { LogoutButton } from "@/components/logout-button";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/menu";
import { Badge, Spinner } from "@/components/ui/misc";
import type { ProjectStatus, ProjectSummary } from "@/lib/model/types";
import { getLocalRepository, getRepository } from "@/lib/persistence";
import { duplicateProject, exportBackup, importBackup } from "@/lib/persistence/project-ops";
import type { ProjectRepository } from "@/lib/persistence/repository";
import { uploadLocalProject } from "@/lib/persistence/upload-local";
import { downloadBlob } from "@/lib/runtime/download";
import { stripAccents } from "@/lib/variables";
import { sanitizeFileName } from "@/lib/variables/filename";
import { plural, relativeTime } from "@/lib/utils/format";
import { NewProjectDialog } from "./new-project-dialog";
import { TrashDialog } from "./trash-dialog";

const STATUS: Record<ProjectStatus, { label: string; tone: "neutral" | "primary" | "success" }> = {
  draft: { label: "Em edição", tone: "neutral" },
  ready: { label: "Pronto", tone: "primary" },
  exported: { label: "Exportado", tone: "success" },
};

function Thumbnail({ assetId, repo }: { assetId: string | null; repo: ProjectRepository | null }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!assetId || !repo) return;
    let revoked = false;
    let u: string | null = null;
    repo
      .getAsset(assetId)
      .then((a) => {
        if (!a || revoked) return;
        u = URL.createObjectURL(a.blob);
        setUrl(u);
      })
      .catch((e) => console.warn("[miniatura]", e));
    return () => {
      revoked = true;
      if (u) URL.revokeObjectURL(u);
    };
  }, [assetId, repo]);
  if (!assetId || !url) {
    return (
      <div className="flex h-full w-full items-center justify-center text-muted/60">
        <ImageOff className="size-6" />
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- blob local
  return <img src={url} alt="" className="h-full w-full object-contain" draggable={false} />;
}

export function ProjectsHome() {
  const router = useRouter();
  const confirm = useConfirm();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null);
  const [newName, setNewName] = useState("");
  const [uploading, setUploading] = useState<{ id: string; step: string } | null>(null);
  const backupInput = useRef<HTMLInputElement>(null);
  const remote = getRepository();
  const local = getLocalRepository();

  const refresh = useCallback(async () => {
    try {
      const team = await remote.listProjects();
      // Projetos antigos que ficaram só neste navegador (antes do banco compartilhado).
      let onlyHere: ProjectSummary[] = [];
      try {
        const ids = new Set(team.map((p) => p.id));
        onlyHere = ((await local?.listProjects()) ?? []).filter((p) => !ids.has(p.id)).map((p) => ({ ...p, localOnly: true }));
      } catch (e) {
        console.warn("[projetos] armazenamento local indisponível", e);
      }
      setProjects([...onlyHere, ...team]);
      setLoadError(false);
    } catch (e) {
      console.error("[projetos] falha ao carregar", e);
      toast.error(e instanceof Error ? e.message : "Não foi possível carregar os projetos");
      setLoadError(true);
      setProjects((p) => p ?? []);
    }
  }, [remote, local]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial
    refresh();
  }, [refresh]);

  const filtered = useMemo(() => {
    const q = stripAccents(query).toLowerCase().trim();
    return (projects ?? []).filter((p) => !q || stripAccents(p.name).toLowerCase().includes(q));
  }, [projects, query]);
  const teamCount = (projects ?? []).filter((p) => !p.localOnly).length;
  const localCount = (projects ?? []).length - teamCount;

  /** Executa uma ação e mostra o erro, se houver (nunca falha em silêncio). */
  async function run(action: () => Promise<unknown>, context: string) {
    try {
      await action();
    } catch (e) {
      console.error(`[projetos] ${context}`, e);
      toast.error(e instanceof Error ? e.message : `Falha ao ${context}`);
    }
  }

  const onDuplicate = (p: ProjectSummary) =>
    run(async () => {
      const copy = await duplicateProject(remote, p.id);
      toast.success(`"${copy.name}" criado`);
      await refresh();
    }, "duplicar o projeto");

  async function onDelete(p: ProjectSummary) {
    const ok = await confirm({
      title: `Excluir "${p.name}"?`,
      description: "O projeto vai para a Lixeira, onde qualquer pessoa da equipe pode restaurá-lo.",
      confirmLabel: "Mover para a Lixeira",
      danger: true,
    });
    if (!ok) return;
    await run(async () => {
      await remote.deleteProject(p.id);
      toast.success("Projeto movido para a Lixeira", { action: { label: "Desfazer", onClick: () => void run(async () => (await remote.restoreProject(p.id), refresh()), "restaurar o projeto") } });
      await refresh();
    }, "excluir o projeto");
  }

  const onRename = () =>
    run(async () => {
      if (!renaming || !newName.trim()) return setRenaming(null);
      const project = await remote.getProject(renaming.id);
      if (project) await remote.saveProject({ ...project, name: newName.trim(), updatedAt: Date.now() });
      setRenaming(null);
      await refresh();
    }, "renomear o projeto");

  const onBackup = (p: ProjectSummary) =>
    run(async () => {
      const blob = await exportBackup(p.localOnly && local ? local : remote, p.id);
      downloadBlob(blob, `${sanitizeFileName(p.name)}.certproj`);
    }, "baixar o backup");

  const onRestore = (file: File | undefined) =>
    run(async () => {
      if (!file) return;
      const p = await importBackup(remote, file);
      toast.success(`Projeto "${p.name}" enviado para a equipe`);
      await refresh();
    }, "restaurar o backup");

  const onUpload = (p: ProjectSummary) =>
    run(async () => {
      if (!local) return;
      setUploading({ id: p.id, step: "Preparando…" });
      try {
        const r = await uploadLocalProject(local, remote, p.id, (step) => setUploading({ id: p.id, step }));
        if (r === "already") toast.info(`"${p.name}" já estava na equipe; a cópia deste navegador foi mantida.`);
        else toast.success(`"${p.name}" agora está disponível para toda a equipe`);
      } finally {
        setUploading(null);
      }
      await refresh();
    }, "enviar o projeto para a equipe");

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-20 border-b border-border bg-surface/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4 sm:px-6">
          <Logo className="size-7" />
          <span className="text-[15px] font-semibold tracking-tight">
            Moura <span className="font-normal">Certificados</span>
          </span>
          <span aria-hidden className="hidden h-4 w-px bg-border-strong sm:block" />
          <a
            href={MOURA_ONE_URL}
            className="hidden items-center gap-1 rounded-md px-1.5 py-1 text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-primary sm:inline-flex"
            data-testid="back-to-moura-one"
          >
            <ArrowLeft className="size-3.5" /> Moura One
          </a>
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => setTrashOpen(true)} data-testid="open-trash">
              <Trash2 /> <span className="hidden sm:inline">Lixeira</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={() => backupInput.current?.click()} className="hidden sm:inline-flex">
              <Upload /> Restaurar backup
            </Button>
            <input
              ref={backupInput}
              type="file"
              hidden
              accept=".certproj,application/zip"
              onChange={(e) => {
                onRestore(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <CurrentUser />
            <LogoutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Projetos</h1>
            <p className="mt-1 text-sm text-muted">
              {projects ? plural(teamCount, "projeto da equipe", "projetos da equipe") : "Carregando…"}
              {localCount > 0 && ` · ${plural(localCount, "só neste navegador", "só neste navegador")}`}
            </p>
          </div>
          <div className="flex gap-2">
            <div className="relative flex-1 sm:w-72 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <Input placeholder="Buscar projetos" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" aria-label="Buscar projetos" />
            </div>
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus /> Novo projeto
            </Button>
          </div>
        </div>

        {localCount > 0 && (
          <div className="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-warning-soft px-4 py-3 text-[13px] text-amber-900">
            <HardDrive className="size-4 shrink-0" />
            <span className="flex-1">
              {plural(localCount, "projeto está", "projetos estão")} salvos só neste navegador. Use <strong>Enviar para a equipe</strong> para que todos possam ver e editar.
            </span>
          </div>
        )}

        {projects === null ? (
          <div className="flex h-64 items-center justify-center text-muted">
            <Spinner className="size-6" />
          </div>
        ) : loadError && projects.length === 0 ? (
          <div className="mt-16 flex flex-col items-center gap-3 text-center">
            <p className="text-sm text-muted">Não foi possível carregar os projetos. Verifique sua conexão.</p>
            <Button onClick={refresh}>Tentar de novo</Button>
          </div>
        ) : projects.length === 0 ? (
          <div className="mt-10 flex flex-col items-center rounded-xl border border-dashed border-border-strong bg-surface px-6 py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary">
              <FolderOpen className="size-6" />
            </div>
            <h2 className="mt-4 text-base font-semibold">Nenhum projeto ainda</h2>
            <p className="mt-1 max-w-sm text-sm text-muted">Crie um projeto, importe a arte do certificado e a planilha de participantes. Em poucos minutos você terá todos os PDFs.</p>
            <Button variant="primary" className="mt-5" onClick={() => setCreating(true)}>
              <Plus /> Criar primeiro projeto
            </Button>
          </div>
        ) : filtered.length === 0 ? (
          <p className="mt-16 text-center text-sm text-muted">Nenhum projeto corresponde a “{query}”.</p>
        ) : (
          <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filtered.map((p) => {
              const open = p.localOnly ? undefined : `/projects/${p.id}`;
              const thumb = (
                <div className="aspect-[1.414] border-b border-border bg-canvas/60 p-3">
                  <div className="h-full w-full overflow-hidden rounded-sm">
                    <Thumbnail assetId={p.thumbnailAssetId} repo={p.localOnly ? local : remote} />
                  </div>
                </div>
              );
              return (
                <li key={p.id} className="group relative overflow-hidden rounded-xl border border-border bg-surface shadow-soft transition-shadow hover:shadow-pop" data-testid="project-card">
                  {open ? (
                    <Link href={open} className="block" aria-label={`Abrir ${p.name}`}>
                      {thumb}
                    </Link>
                  ) : (
                    thumb
                  )}
                  <div className="flex items-start gap-2 p-3.5">
                    <div className="min-w-0 flex-1">
                      {open ? (
                        <Link href={open} className="block truncate text-sm font-semibold hover:text-primary">
                          {p.name}
                        </Link>
                      ) : (
                        <p className="truncate text-sm font-semibold">{p.name}</p>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                        <span className="inline-flex items-center gap-1">
                          <Users className="size-3.5" />
                          {p.participantCount.toLocaleString("pt-BR")}
                        </span>
                        <span>
                          Editado {relativeTime(p.updatedAt)}
                          {p.updatedByName ? ` por ${p.updatedByName}` : ""}
                        </span>
                      </div>
                      {p.localOnly ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <Badge tone="warning">Só neste navegador</Badge>
                          <Button size="sm" variant="primary" className="h-7" disabled={!!uploading} onClick={() => onUpload(p)} data-testid="upload-local">
                            {uploading?.id === p.id ? <Spinner className="size-3" /> : <CloudUpload />}
                            {uploading?.id === p.id ? uploading.step : "Enviar para a equipe"}
                          </Button>
                        </div>
                      ) : (
                        <Badge tone={STATUS[p.status].tone} className="mt-2">
                          {STATUS[p.status].label}
                        </Badge>
                      )}
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Ações de ${p.name}`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {p.localOnly ? (
                          <>
                            <DropdownMenuItem onSelect={() => onUpload(p)}>
                              <CloudUpload /> Enviar para a equipe
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onBackup(p)}>
                              <Download /> Baixar backup (.certproj)
                            </DropdownMenuItem>
                          </>
                        ) : (
                          <>
                            <DropdownMenuItem onSelect={() => router.push(`/projects/${p.id}`)}>
                              <FolderOpen /> Abrir
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onSelect={() => {
                                setRenaming(p);
                                setNewName(p.name);
                              }}
                            >
                              <Pencil /> Renomear
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onDuplicate(p)}>
                              <Copy /> Duplicar
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => onBackup(p)}>
                              <Download /> Baixar backup (.certproj)
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem danger onSelect={() => onDelete(p)}>
                              <Trash2 /> Excluir
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-10 text-center text-xs text-muted">
          Os projetos ficam salvos para toda a equipe. Use “Baixar backup” se quiser guardar uma cópia fora do sistema.
        </p>
      </main>

      <NewProjectDialog open={creating} onOpenChange={setCreating} />
      <TrashDialog open={trashOpen} onOpenChange={setTrashOpen} onChanged={refresh} />

      <Dialog open={!!renaming} onOpenChange={(o) => !o && setRenaming(null)}>
        <DialogContent title="Renomear projeto">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onRename();
            }}
          >
            <DialogBody>
              <Input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} aria-label="Novo nome" />
            </DialogBody>
            <DialogFooter>
              <Button onClick={() => setRenaming(null)}>Cancelar</Button>
              <Button type="submit" variant="primary">
                Salvar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
