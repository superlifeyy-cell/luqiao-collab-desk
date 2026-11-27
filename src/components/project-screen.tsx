import { Link, useRouter } from "@tanstack/react-router";
import { clsx } from "clsx";
import { Copy, PanelRight, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { MindCanvas, type MindCanvasHandle } from "@/components/mind-canvas";
import { Button, Chip, Field, controlClass } from "@/components/ui";
import {
  addComment,
  addRef,
  addTopic,
  confirmGroup,
  createChild,
  createReview,
  createTodo,
  probeFile,
  refreshDirectory,
  rebindFile,
  removeRef,
  renameDemo,
  saveComment,
  saveMeta,
  saveTopicNote,
  setConclusion,
  setMark,
  setPhase,
  setTodoStatus,
  setTopicPublic,
} from "@/lib/collab/api";
import { fileKind, formatBytes, formatStamp, signedLabel } from "@/lib/collab/format";
import type { Comment, FileRow, ProjectBundle, Version } from "@/lib/collab/types";

type Tab = "map" | "files" | "versions" | "reviews";
type Sel =
  | { kind: "file"; fileId: string }
  | { kind: "topic"; topicId: string }
  | { kind: "group"; groupId: string }
  | { kind: "version"; versionId: string; fileId: string }
  | { kind: "candidate"; key: string }
  | null;

async function mutate(router: ReturnType<typeof useRouter>, work: () => Promise<string | void>, ok: string) {
  try {
    const message = await work();
    toast.success(message || ok);
    await router.invalidate();
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "操作没有完成");
  }
}

export function ProjectScreen({
  bundle,
  tab,
  reviewId,
  commentId,
  onTab,
}: {
  bundle: ProjectBundle;
  tab: Tab;
  reviewId: string;
  commentId: string;
  onTab: (tab: Tab, review?: string) => void;
}) {
  const router = useRouter();
  const project = bundle.project;
  const canvasRef = useRef<MindCanvasHandle>(null);
  const [sel, setSel] = useState<Sel>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const previewable = (fileId: string) => {
    const file = bundle.files.find((item) => item.id === fileId);
    return !!file?.available && (file.ext === "pdf" || file.ext === "png" || file.ext === "jpg" || file.ext === "jpeg");
  };

  useEffect(() => {
    if (window.innerWidth < 1024) setSummaryOpen(false);
  }, []);

  const selectFile = (fileId: string) => setSel({ kind: "file", fileId });

  const showFile = (fileId: string) => {
    selectFile(fileId);
    if (previewable(fileId)) setPreviewId(fileId);
  };

  const openedReview = useRef("");
  useEffect(() => {
    if (tab !== "reviews" || !reviewId) return;
    const key = `${reviewId}:${commentId}`;
    if (openedReview.current === key) return;
    const review = bundle.reviews.find((item) => item.id === reviewId);
    if (!review) return;
    openedReview.current = key;
    const source = reviewSourceFile(bundle, review, commentId);
    if (source && previewable(source.id)) setPreviewId(source.id);
  }, [bundle, commentId, reviewId, tab]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if (typing) return;
      if (event.key === "Escape") {
        if (previewId) {
          event.preventDefault();
          setPreviewId(null);
          return;
        }
        if (canvasRef.current?.popFocus()) event.preventDefault();
        return;
      }
      const fileId = sel?.kind === "file" ? sel.fileId : sel?.kind === "version" ? sel.fileId : null;
      if (event.code === "Space" && fileId) {
        if (!previewable(fileId)) return;
        event.preventDefault();
        setPreviewId((current) => (current === fileId ? null : fileId));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bundle.files, previewId, sel]);

  if (!project || bundle.denied) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="max-w-md rounded-xl border border-line bg-surface p-6">
          <h1 className="font-serif text-2xl">无权查看</h1>
          <p className="mt-2 text-sm text-muted">{bundle.message || "当前身份没有这个项目。"}</p>
        </div>
      </div>
    );
  }

  const current = describeMark(bundle, "current");
  const latest = describeMark(bundle, "latest");
  const delivery = describeMark(bundle, "delivery");
  const preview = bundle.files.find((file) => file.id === previewId) ?? null;
  const showDetail = tab === "map" && inspectorOpen && !!sel && !preview;
  const inspector = (
    <Inspector
      bundle={bundle}
      sel={sel}
      onPreview={showFile}
      onAddRef={(topicId, fileId) => mutate(router, () => addRef({ data: { topicId, fileId } }).then((res) => res.message), "已建立引用")}
      onRemoveRef={(topicId, fileId) => mutate(router, () => removeRef({ data: { topicId, fileId } }).then(() => undefined), "已移除引用")}
      onRebind={(fromFileId, toFileId, topicId, scope) =>
        mutate(router, () => rebindFile({ data: { fromFileId, toFileId, topicId, scope } }).then(() => undefined), "已重新关联")
      }
      onNote={(topicId, note) => mutate(router, () => saveTopicNote({ data: { topicId, note } }).then(() => undefined), "备注已保存")}
      onPublic={(topicId, isPublic) =>
        mutate(router, () => setTopicPublic({ data: { topicId, isPublic } }).then(() => undefined), isPublic ? "已标为公共主题" : "已取消公共")
      }
      onRename={(fileId) => mutate(router, () => renameDemo({ data: { fileId } }).then((res) => res.message), "已改名")}
      onRefresh={() => mutate(router, () => refreshDirectory({ data: { projectId: project.id } }).then((res) => res.message), "目录已刷新")}
    />
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Link to="/projects" search={boardBackSearch(project.id)} className="shrink-0 text-sm text-navy">
              返回看板
            </Link>
            <h1 className="truncate text-base font-medium">{project.name}</h1>
          </div>
          <p className="hidden truncate text-xs text-muted md:block">
            {project.code} · {project.phase} · 当前送审 {current} · 最新收件 {latest} · 正式交付 {delivery}
          </p>
        </div>
        <div className="flex gap-1 overflow-x-auto">
          {(
            [
              ["map", "画布"],
              ["files", "目录"],
              ["versions", "版本"],
              ["reviews", "审查"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onTab(id)}
              className={clsx(
                "min-h-11 shrink-0 rounded-lg px-3 text-sm",
                tab === id ? "bg-navy text-on-navy" : "text-ink hover:bg-paper",
              )}
            >
              {label}
            </button>
          ))}
          <Button variant="quiet" onClick={() => setSummaryOpen((value) => !value)}>
            <PanelRight className="size-4" />
            项目
          </Button>
        </div>
      </header>
      {project.dirNote ? <p className="border-b border-line bg-brass-soft px-3 py-2 text-sm text-navy">{project.dirNote}</p> : null}
      {bundle.nasOffline ? (
        <p className="border-b border-line bg-brass-soft px-3 py-2 text-sm text-navy">样例目录已模拟断开。刷新会保留现有索引。</p>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {summaryOpen ? (
          <div className="flex w-full max-h-72 shrink-0 flex-col overflow-auto border-b border-line bg-surface lg:max-h-none lg:w-72 lg:border-r lg:border-b-0">
            <Summary
              bundle={bundle}
              onReview={(id) => onTab("reviews", id)}
              onCreateTopic={(name) => mutate(router, () => addTopic({ data: { projectId: project.id, name } }).then(() => undefined), "已建立主题")}
              onPhase={(phase) => mutate(router, () => setPhase({ data: { projectId: project.id, phase } }).then(() => undefined), "阶段已更新")}
              onSaveMeta={(input) => mutate(router, () => saveMeta({ data: { projectId: project.id, ...input } }).then(() => undefined), "项目卡片已保存")}
              onCreateChild={(name) => mutate(router, () => createChild({ data: { projectId: project.id, name } }).then(() => undefined), "子项目已建立")}
              onToggleTodo={(todoId, status) =>
                mutate(router, () => setTodoStatus({ data: { todoId, status } }).then(() => undefined), status === "done" ? "待办已完成" : "待办已恢复")
              }
            />
            {inspectorOpen && !showDetail && !preview ? inspector : null}
          </div>
        ) : null}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className={tab === "map" ? "flex min-h-[28rem] flex-1 flex-col" : "hidden"}>
            <CanvasBar
              bundle={bundle}
              sel={sel}
              onMark={(groupId, versionId, kind, baseRevision) =>
                mutate(
                  router,
                  () => setMark({ data: { groupId, versionId, kind, baseRevision } }).then(() => undefined),
                  kind === "current" ? "已指定当前送审版" : "已标定正式交付",
                )
              }
              onConfirm={(name, discipline, fileIds) =>
                mutate(router, () => confirmGroup({ data: { projectId: project.id, name, discipline, fileIds } }).then(() => undefined), "候选组已保存")
              }
              onSelectVersion={(versionId) => {
                const fileId = bundle.versionFiles.find((item) => item.versionId === versionId)?.fileId ?? "";
                setSel({ kind: "version", versionId, fileId });
              }}
              onPreview={(fileId) => showFile(fileId)}
              onOpenAttachment={(versionId, fileId) => {
                setSel({ kind: "version", versionId, fileId });
                if (previewable(fileId)) setPreviewId(fileId);
              }}
              onDetail={() => setInspectorOpen(true)}
            />
            <MindCanvas
              ref={canvasRef}
              bundle={bundle}
              selectedFileId={sel?.kind === "file" || sel?.kind === "version" ? sel.fileId : null}
              selectedTopicId={sel?.kind === "topic" ? sel.topicId : null}
              selectedVersionId={sel?.kind === "version" ? sel.versionId : null}
              selectedGroupId={sel?.kind === "group" ? sel.groupId : null}
              selectedCandidateKey={sel?.kind === "candidate" ? sel.key : null}
              onSelectFile={selectFile}
              onSelectTopic={(topicId) => {
                setSel({ kind: "topic", topicId });
                setInspectorOpen(true);
              }}
              onSelectGroup={(groupId) => setSel({ kind: "group", groupId })}
              onSelectVersion={(versionId) => {
                const fileId = bundle.versionFiles.find((item) => item.versionId === versionId)?.fileId ?? "";
                setSel({ kind: "version", versionId, fileId });
              }}
              onSelectVersionFile={(versionId, fileId) => setSel({ kind: "version", versionId, fileId })}
              onSelectCandidate={(key) => setSel({ kind: "candidate", key })}
              onDropFile={(topicId, fileId) =>
                mutate(router, () => addRef({ data: { topicId, fileId } }).then((res) => res.message), "已建立引用")
              }
              onOpenReview={(id) => onTab("reviews", id)}
              onToggleTodo={(todoId, status) =>
                mutate(router, () => setTodoStatus({ data: { todoId, status } }).then(() => undefined), status === "done" ? "待办已完成" : "待办已恢复")
              }
              onEditProject={() => setSummaryOpen(true)}
            />
          </div>
          {tab === "files" ? (
            <DirectoryPane
              bundle={bundle}
              selectedId={sel?.kind === "file" ? sel.fileId : null}
              onSelect={showFile}
              onRefresh={() => mutate(router, () => refreshDirectory({ data: { projectId: project.id } }).then((res) => res.message), "目录已刷新")}
              onProbe={() => mutate(router, () => probeFile({ data: { projectId: project.id } }).then((res) => res.message), "已写入")}
            />
          ) : null}
          {tab === "versions" ? (
            <VersionPane
              bundle={bundle}
              onOpenFile={showFile}
              onMark={(groupId, versionId, kind, baseRevision) =>
                mutate(
                  router,
                  () => setMark({ data: { groupId, versionId, kind, baseRevision } }).then(() => undefined),
                  kind === "current" ? "已指定当前送审版" : "已标定正式交付",
                )
              }
              onConfirm={(name, discipline, fileIds) =>
                mutate(
                  router,
                  () => confirmGroup({ data: { projectId: project.id, name, discipline, fileIds } }).then(() => undefined),
                  "候选组已保存",
                )
              }
            />
          ) : null}
          {tab === "reviews" ? (
            <ReviewPane
              bundle={bundle}
              reviewId={reviewId}
              commentId={commentId}
              onBack={() => onTab("map")}
              onSelect={(id) => onTab("reviews", id)}
              onOpenFile={showFile}
              onSave={(input) => mutate(router, () => saveComment({ data: input }).then(() => undefined), "审查记录已保存")}
              onConclude={(reviewId, conclusion) =>
                mutate(router, () => setConclusion({ data: { reviewId, conclusion } }).then(() => undefined), "审查结论已更新")
              }
              onCreate={(input) =>
                mutate(router, () => createReview({ data: { projectId: project.id, ...input } }).then(() => undefined), "已登记这轮审查")
              }
              onAddComment={async (input) => {
                try {
                  const created = await addComment({
                    data: {
                      reviewId: input.reviewId,
                      discipline: input.discipline,
                      stake: input.stake,
                      title: input.title,
                      opinion: input.opinion,
                      sourceFileId: input.sourceFileId,
                      revisionFileId: input.revisionFileId,
                    },
                  });
                  if (input.dueOn) {
                    await createTodo({
                      data: {
                        projectId: project.id,
                        title: input.todoTitle || `复核：${input.title}`,
                        dueOn: input.dueOn,
                        reviewId: input.reviewId,
                        commentId: created.id,
                      },
                    });
                  }
                  toast.success(input.dueOn ? "意见和复核待办已保存" : "意见已登记");
                  await router.invalidate();
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : "没有保存");
                }
              }}
            />
          ) : null}
        </div>
        {showDetail || preview ? (
          <aside
            data-testid={preview ? "preview-panel" : "detail-panel"}
            className="flex max-h-96 w-full shrink-0 flex-col overflow-hidden border-t border-line bg-surface lg:max-h-none lg:w-[28rem] lg:border-t-0 lg:border-l"
          >
            {preview ? (
              <>
                <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{preview.name}</div>
                    <div className="truncate text-xs text-muted">{preview.relPath}</div>
                  </div>
                  <Button variant="quiet" onClick={() => setPreviewId(null)}>
                    关闭
                  </Button>
                </div>
                <PreviewBody file={preview} />
              </>
            ) : (
              <div className="min-h-0 flex-1 overflow-auto">{inspector}</div>
            )}
          </aside>
        ) : null}
      </div>
    </div>
  );
}

function roundMinutes(bundle: ProjectBundle, review: ProjectBundle["reviews"][number]) {
  const named = [
    ["二修", "二修评审会议纪要.pdf"],
    ["原审", "原审意见.pdf"],
  ] as const;
  for (const [key, name] of named) {
    if (!review.kind.includes(key)) continue;
    const file = bundle.files.find((item) => item.relPath.endsWith(name));
    if (file) return file;
  }
  return bundle.files.find((file) => file.ext === "pdf" && file.name.includes(review.kind));
}

function reviewSourceFile(bundle: ProjectBundle, review: ProjectBundle["reviews"][number], commentId: string) {
  const minutes = roundMinutes(bundle, review);
  if (minutes) return minutes;
  const linked = bundle.comments.find((item) => item.id === commentId && item.reviewId === review.id);
  const fallback = bundle.comments.find((item) => item.reviewId === review.id && item.sourceFileId);
  const sourceId = linked?.sourceFileId || fallback?.sourceFileId || "";
  return sourceId ? bundle.files.find((file) => file.id === sourceId) : undefined;
}

function PreviewBody({ file }: { file: FileRow }) {
  const [state, setState] = useState<"loading" | "ok" | "bad">("loading");
  const [text, setText] = useState("");
  useEffect(() => {
    let cancel = false;
    setState("loading");
    setText("");
    fetch(`/api/preview/${file.id}`)
      .then((response) => {
        if (!cancel) setState(response.ok ? "ok" : "bad");
      })
      .catch(() => {
        if (!cancel) setState("bad");
      });
    if (file.ext === "pdf") {
      fetch(`/api/preview/${file.id}?text=1`)
        .then((response) => (response.ok ? response.text() : ""))
        .then((value) => {
          if (!cancel) setText(value);
        })
        .catch(() => {
          if (!cancel) setText("");
        });
    }
    return () => {
      cancel = true;
    };
  }, [file.ext, file.id]);
  if (state === "loading") return <p className="p-4 text-sm text-muted">正在打开原件…</p>;
  if (state === "bad") return <p className="p-4 text-sm text-navy">这份原件现在打不开。可以改用复制路径，或等目录恢复后再预览。</p>;
  if (file.ext === "pdf") {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {text ? (
          <p data-testid="pdf-body" className="max-h-40 overflow-auto border-b border-line px-3 py-2 text-sm leading-6 text-ink">
            {text}
          </p>
        ) : (
          <p className="border-b border-line px-3 py-2 text-xs text-muted">正在读取正文…</p>
        )}
        <iframe title={file.name} src={`/api/preview/${file.id}`} className="min-h-64 w-full flex-1 bg-paper lg:min-h-0" />
      </div>
    );
  }
  if (file.ext === "png" || file.ext === "jpg" || file.ext === "jpeg") {
    return <img alt={file.name} src={`/api/preview/${file.id}`} className="min-h-64 w-full flex-1 object-contain lg:min-h-0" />;
  }
  return <p className="p-4 text-sm text-muted">这个格式不能在页面里预览。请复制路径后到原目录打开。</p>;
}

function boardBackSearch(projectId: string): { q: string; view: "list" | "board" | "cards"; phase: string; sel: string } {
  const blank = { q: "", view: "board" as const, phase: "", sel: projectId };
  if (typeof sessionStorage === "undefined") return blank;
  try {
    const raw = sessionStorage.getItem("lq-board-filters");
    if (!raw) return blank;
    const saved = JSON.parse(raw) as { q?: unknown; view?: unknown; phase?: unknown };
    const view = saved.view === "list" || saved.view === "cards" || saved.view === "board" ? saved.view : "board";
    return {
      q: typeof saved.q === "string" ? saved.q : "",
      view,
      phase: typeof saved.phase === "string" ? saved.phase : "",
      sel: projectId,
    };
  } catch {
    return blank;
  }
}

function CanvasBar({
  bundle,
  sel,
  onMark,
  onConfirm,
  onSelectVersion,
  onPreview,
  onOpenAttachment,
  onDetail,
}: {
  bundle: ProjectBundle;
  sel: Sel;
  onMark: (groupId: string, versionId: string, kind: "current" | "delivery", baseRevision: number) => void;
  onConfirm: (name: string, discipline: string, fileIds: string[]) => void;
  onSelectVersion: (versionId: string) => void;
  onPreview: (fileId: string) => void;
  onOpenAttachment: (versionId: string, fileId: string) => void;
  onDetail: () => void;
}) {
  if (sel?.kind === "group") {
    const group = bundle.groups.find((item) => item.id === sel.groupId);
    if (!group) return null;
    const versions = bundle.versions.filter((version) => version.groupId === group.id);
    return (
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2">
        <span className="text-sm font-medium">{group.name}</span>
        <span className="text-sm text-muted">{versions.length} 个版本</span>
        <MarkChips bundle={bundle} groupId={group.id} />
        {versions.map((version) => (
          <button key={version.id} type="button" data-testid={`pick-${version.id}`} className="min-h-11 rounded-lg bg-paper px-3 text-sm" onClick={() => onSelectVersion(version.id)}>
            {version.label} · 落款{signedLabel(version.signedOn)}
          </button>
        ))}
      </div>
    );
  }
  if (sel?.kind === "version") {
    const version = bundle.versions.find((item) => item.id === sel.versionId);
    const group = bundle.groups.find((item) => item.id === version?.groupId);
    if (!version || !group) return null;
    const reviews = bundle.reviews.filter((review) => review.versionId === version.id);
    return (
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2 text-sm">
        <span className="font-medium">
          {version.label} {version.title}
        </span>
        <span className="text-muted">
          收件 {version.receivedOn} · 落款{signedLabel(version.signedOn)}
        </span>
        {reviews.length ? <span className="text-muted">审查仍指向 {reviews.map((review) => review.kind).join("、")}</span> : <span className="text-muted">没有挂在这一版上的审查</span>}
        {bundle.caps.mark ? (
          <>
            <Button data-testid={`mark-current-${version.id}`} variant="primary" disabled={group.currentVersionId === version.id} onClick={() => onMark(group.id, version.id, "current", group.revision)}>
              指定为当前送审
            </Button>
            <Button data-testid={`mark-delivery-${version.id}`} variant="brass" disabled={group.deliveryVersionId === version.id} onClick={() => onMark(group.id, version.id, "delivery", group.revision)}>
              标定为正式交付
            </Button>
          </>
        ) : null}
        {bundle.versionFiles
          .filter((item) => item.versionId === version.id)
          .map((item) => {
            const file = bundle.files.find((entry) => entry.id === item.fileId);
            if (!file) return null;
            const role = file.name.includes("计算书") ? "计算书" : file.name.includes("说明") ? "说明" : file.name;
            return (
              <Button
                key={file.id}
                data-testid={`attach-${version.id}-${role}`}
                variant={sel.fileId === file.id ? "primary" : "ghost"}
                onClick={() => onOpenAttachment(version.id, file.id)}
              >
                打开{role}
              </Button>
            );
          })}
      </div>
    );
  }
  if (sel?.kind === "file") {
    const file = bundle.files.find((item) => item.id === sel.fileId);
    if (!file) return null;
    return (
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2 text-sm">
        <span className="font-medium">{file.name}</span>
        <span className="text-muted">{file.relPath}</span>
        {file.available ? (
          <Button variant="primary" onClick={() => onPreview(file.id)}>
            预览
          </Button>
        ) : (
          <span className="text-navy">这份原件不在目录里，不能预览。</span>
        )}
        <Button variant="ghost" onClick={onDetail}>
          详情与引用
        </Button>
      </div>
    );
  }
  if (sel?.kind === "candidate") {
    const candidate = bundle.candidates.find((item) => item.key === sel.key);
    if (!candidate) return null;
    return (
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-brass-soft px-3 py-2 text-sm">
        <span>候选「{candidate.name}」还没有成组。确认后才写入成果组。</span>
        {bundle.caps.editMaterials ? (
          <Button data-testid="confirm-candidate" variant="primary" onClick={() => onConfirm(candidate.name, candidate.discipline, candidate.fileIds)}>
            确认保存
          </Button>
        ) : (
          <span className="text-muted">当前身份不能保存成果组。</span>
        )}
      </div>
    );
  }
  return null;
}

function describeMark(bundle: ProjectBundle, kind: "current" | "latest" | "delivery"): string {
  const parts: string[] = [];
  for (const group of bundle.groups) {
    const id = kind === "current" ? group.currentVersionId : kind === "delivery" ? group.deliveryVersionId : group.latestVersionId;
    const version = bundle.versions.find((item) => item.id === id);
    if (!version) continue;
    const signed = kind === "current" ? `，落款${signedLabel(version.signedOn)}` : "";
    parts.push(`${version.label}${signed}`);
  }
  return parts.length ? parts.join("、") : "未标定";
}

function Summary({
  bundle,
  onReview,
  onCreateTopic,
  onPhase,
  onSaveMeta,
  onCreateChild,
  onToggleTodo,
}: {
  bundle: ProjectBundle;
  onReview: (id: string) => void;
  onCreateTopic: (name: string) => void;
  onPhase: (phase: string) => void;
  onSaveMeta: (input: {
    progress: string;
    negotiate: string;
    deadline: string;
    place: string;
    pinned: boolean;
    color: string;
    client: string;
    startedOn: string;
  }) => void;
  onCreateChild: (name: string) => void;
  onToggleTodo: (todoId: string, status: "open" | "done") => void;
}) {
  const project = bundle.project;
  const meta = bundle.meta;
  const [name, setName] = useState("");
  const [childName, setChildName] = useState("");
  const [progress, setProgress] = useState(meta.progress);
  const [negotiate, setNegotiate] = useState(meta.negotiate);
  const [deadline, setDeadline] = useState(meta.deadline);
  const [place, setPlace] = useState(meta.place);
  const [pinned, setPinned] = useState(meta.pinned);
  const [color, setColor] = useState(meta.color);
  const [client, setClient] = useState(meta.client);
  const [startedOn, setStartedOn] = useState(meta.startedOn);
  useEffect(() => {
    setProgress(meta.progress);
    setNegotiate(meta.negotiate);
    setDeadline(meta.deadline);
    setPlace(meta.place);
    setPinned(meta.pinned);
    setColor(meta.color);
    setClient(meta.client);
    setStartedOn(meta.startedOn);
  }, [project?.id, meta.progress, meta.negotiate, meta.deadline, meta.place, meta.pinned, meta.color, meta.client, meta.startedOn]);
  if (!project) return null;
  const openTodos = bundle.todos.filter((todo) => todo.status === "open");
  return (
    <div className="border-b border-line p-4">
      <h2 className="text-sm font-medium">项目</h2>
      {meta.parentName ? (
        <p className="mt-2 text-sm text-muted">
          主项目 {meta.parentName}
        </p>
      ) : null}
      <dl className="mt-3 space-y-2 text-sm">
        <div>
          <dt className="text-muted">阶段</dt>
          <dd>
            {bundle.caps.editMaterials ? (
              <select className={controlClass} value={project.phase} onChange={(event) => onPhase(event.target.value)}>
                {["立项", "初测", "施工图审查", "修编", "交付"].map((phase) => (
                  <option key={phase}>{phase}</option>
                ))}
              </select>
            ) : (
              project.phase
            )}
          </dd>
        </div>
        <div>
          <dt className="text-muted">负责人</dt>
          <dd>{project.ownerName}</dd>
        </div>
      </dl>
      {bundle.caps.editMaterials ? (
        <form
          className="mt-3 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            onSaveMeta({ progress, negotiate, deadline, place, pinned, color, client, startedOn });
          }}
        >
          <Field label="委托单位">
            <input className={controlClass} value={client} onChange={(event) => setClient(event.target.value)} />
          </Field>
          <Field label="地点">
            <input className={controlClass} value={place} onChange={(event) => setPlace(event.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="洽谈">
              <select className={controlClass} value={negotiate} onChange={(event) => setNegotiate(event.target.value)}>
                <option value="">未填</option>
                {["洽谈中", "已签订", "未签订"].map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </Field>
            <Field label="进度">
              <select className={controlClass} value={progress} onChange={(event) => setProgress(event.target.value)}>
                <option value="">未填</option>
                {["未开始", "进行中", "暂停", "已完成"].map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="开始">
              <input className={controlClass} type="date" value={startedOn} onChange={(event) => setStartedOn(event.target.value)} />
            </Field>
            <Field label="截止">
              <input className={controlClass} type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} />
            </Field>
          </div>
          <Field label="标色">
            <select className={controlClass} value={color} onChange={(event) => setColor(event.target.value)}>
              <option value="">默认</option>
              <option value="navy">藏青</option>
              <option value="brass">铜</option>
              <option value="pine">松绿</option>
              <option value="clay">赭</option>
            </select>
          </Field>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={pinned} onChange={(event) => setPinned(event.target.checked)} />
            置顶
          </label>
          <Button type="submit" variant="primary">
            保存项目卡片
          </Button>
        </form>
      ) : (
        <dl className="mt-3 space-y-1 text-sm">
          {meta.client ? <div>委托单位 {meta.client}</div> : null}
          {meta.place ? <div>地点 {meta.place}</div> : null}
          <div>{[meta.negotiate, meta.progress].filter(Boolean).join(" · ") || "进度未填"}</div>
          {meta.deadline ? <div className="tabular-nums">截止 {meta.deadline}</div> : null}
        </dl>
      )}
      {bundle.library.some((item) => item.cited && item.status === "废止") ? (
        <p className="mt-3 rounded-lg bg-brass-soft px-3 py-2 text-sm text-navy">引用了已废止规范，请到资料库改用现行版。</p>
      ) : null}
      {bundle.children.length ? (
        <>
          <h3 className="mt-4 text-sm font-medium">子项目</h3>
          <ul className="mt-2 space-y-1">
            {bundle.children.map((child) => (
              <li key={child.id}>
                <Link
                  to="/projects/$projectId"
                  params={{ projectId: child.id }}
                  search={{ q: "", view: "list", phase: "", sel: "", tab: "map", review: "", comment: "" }}
                  className="inline-flex min-h-11 items-center text-sm text-navy"
                >
                  {child.name}
                  <span className="text-muted"> · {child.phase}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {bundle.sharedTopics.length ? (
        <>
          <h3 className="mt-4 text-sm font-medium">主项目公共主题</h3>
          <ul className="mt-2 space-y-1 text-sm text-muted">
            {bundle.sharedTopics.map((topic) => (
              <li key={topic.name}>{topic.name}</li>
            ))}
          </ul>
        </>
      ) : null}
      {bundle.caps.editMaterials && !meta.parentId ? (
        <form
          className="mt-3 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!childName.trim()) return;
            onCreateChild(childName.trim());
            setChildName("");
          }}
        >
          <Field label="新建子项目">
            <input className={controlClass} value={childName} onChange={(event) => setChildName(event.target.value)} placeholder="例如 洪评专项" />
          </Field>
          <Button type="submit" variant="ghost">
            建立子项目
          </Button>
        </form>
      ) : null}
      <h3 className="mt-4 text-sm font-medium">项目角色</h3>
      <ul className="mt-2 space-y-1 text-sm">
        {bundle.contacts.map((person) => (
          <li key={`${person.id}-${person.role}`} className="flex items-center justify-between gap-2">
            <span>
              {person.name}
              <span className="text-muted"> · {person.role}</span>
            </span>
            {person.phone ? (
              <button
                type="button"
                className="min-h-11 shrink-0 text-navy"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(person.phone);
                    toast.success("已复制电话");
                  } catch {
                    toast.message(person.phone);
                  }
                }}
              >
                {person.phone}
              </button>
            ) : null}
          </li>
        ))}
        {!bundle.contacts.length ? <li className="text-muted">还没有项目联系人</li> : null}
      </ul>
      <h3 className="mt-4 text-sm font-medium">近期节点</h3>
      <ul className="mt-2 space-y-2 text-sm">
        {openTodos.length ? (
          openTodos.map((todo) => (
            <li key={todo.id} className="flex items-start justify-between gap-2">
              <div>
                <div>{todo.title}</div>
                <div className="text-xs text-muted tabular-nums">
                  {todo.dueOn} · {todo.ownerName}
                </div>
              </div>
              <Button variant="quiet" onClick={() => onToggleTodo(todo.id, "done")}>
                完成
              </Button>
            </li>
          ))
        ) : (
          <li className="text-muted">没有未完成待办</li>
        )}
      </ul>
      <h3 className="mt-4 text-sm font-medium">历次审查</h3>
      <ul className="mt-2 space-y-2">
        {bundle.reviews.map((review) => (
          <li key={review.id}>
            <button type="button" className="min-h-11 text-left text-sm text-navy" onClick={() => onReview(review.id)}>
              {review.heldOn} {review.kind}
              <span className="block text-xs text-muted">{review.conclusion}</span>
            </button>
          </li>
        ))}
      </ul>
      {bundle.caps.editMaterials ? (
        <form
          className="mt-4 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim()) return;
            onCreateTopic(name.trim());
            setName("");
          }}
        >
          <Field label="新建主题">
            <input className={controlClass} value={name} onChange={(event) => setName(event.target.value)} placeholder="例如 交付成果" />
          </Field>
          <Button type="submit" variant="primary">
            建立主题
          </Button>
        </form>
      ) : null}
    </div>
  );
}

function DirectoryPane({
  bundle,
  selectedId,
  onSelect,
  onRefresh,
  onProbe,
}: {
  bundle: ProjectBundle;
  selectedId: string | null;
  onSelect: (fileId: string) => void;
  onRefresh: () => void;
  onProbe: () => void;
}) {
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<"list" | "grid">("list");
  const files = bundle.files.filter((file) => !q.trim() || file.name.includes(q.trim()) || file.relPath.includes(q.trim()));
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="按文件名搜索"
          className={clsx(controlClass, "max-w-sm")}
        />
        <Button variant="ghost" onClick={onRefresh}>
          <RefreshCw className="size-4" />
          刷新目录
        </Button>
        <Button variant={mode === "list" ? "primary" : "quiet"} onClick={() => setMode("list")}>
          列表
        </Button>
        <Button variant={mode === "grid" ? "primary" : "quiet"} onClick={() => setMode("grid")}>
          缩略图
        </Button>
        {bundle.caps.editMaterials ? (
          <Button variant="brass" onClick={onProbe}>
            写入探测文件
          </Button>
        ) : null}
      </div>
      <div className={clsx("min-h-0 flex-1 overflow-auto p-3", mode === "grid" ? "grid content-start gap-3 sm:grid-cols-2 xl:grid-cols-3" : "space-y-1")}>
        {files.map((file) => (
          <button
            key={file.id}
            type="button"
            onClick={() => onSelect(file.id)}
            className={clsx(
              "w-full rounded-lg border px-3 py-3 text-left",
              selectedId === file.id ? "border-brass bg-brass-soft" : "border-line bg-surface",
              mode === "grid" && "min-h-28",
            )}
          >
            <div className="text-xs text-muted">{file.available ? fileKind(file.ext) : "已失效"}</div>
            <div className="mt-1 text-sm font-medium break-words">{file.name}</div>
            <div className="mt-1 text-xs text-muted break-all">{file.relPath}</div>
          </button>
        ))}
        {!files.length ? <p className="text-sm text-muted">没有匹配的文件。</p> : null}
      </div>
    </div>
  );
}

function VersionPane({
  bundle,
  onOpenFile,
  onMark,
  onConfirm,
}: {
  bundle: ProjectBundle;
  onOpenFile: (fileId: string) => void;
  onMark: (groupId: string, versionId: string, kind: "current" | "delivery", baseRevision: number) => void;
  onConfirm: (name: string, discipline: string, fileIds: string[]) => void;
}) {
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-auto p-4">
      {bundle.candidates.map((candidate) => (
        <CandidateCard key={candidate.key} bundle={bundle} fileIds={candidate.fileIds} name={candidate.name} discipline={candidate.discipline} onConfirm={onConfirm} />
      ))}
      {bundle.groups.map((group) => (
        <GroupCard key={group.id} bundle={bundle} groupId={group.id} onOpenFile={onOpenFile} onMark={onMark} />
      ))}
      {!bundle.groups.length && !bundle.candidates.length ? <p className="text-sm text-muted">还没有成果组。</p> : null}
    </div>
  );
}

function CandidateCard({
  bundle,
  name,
  discipline,
  fileIds,
  onConfirm,
}: {
  bundle: ProjectBundle;
  name: string;
  discipline: string;
  fileIds: string[];
  onConfirm: (name: string, discipline: string, fileIds: string[]) => void;
}) {
  const [draftName, setDraftName] = useState(name);
  const [draftDisc, setDraftDisc] = useState(discipline);
  const files = fileIds.map((id) => bundle.files.find((file) => file.id === id)).filter((file): file is FileRow => !!file);
  return (
    <section className="rounded-xl border border-brass bg-brass-soft p-4">
      <h2 className="text-sm font-medium">候选成果组，确认后才保存</h2>
      <ul className="mt-2 text-sm">
        {files.map((file) => (
          <li key={file.id}>{file.relPath}</li>
        ))}
      </ul>
      {bundle.caps.editMaterials ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <Field label="成果组名称">
            <input className={controlClass} value={draftName} onChange={(event) => setDraftName(event.target.value)} />
          </Field>
          <Field label="专业">
            <input className={controlClass} value={draftDisc} onChange={(event) => setDraftDisc(event.target.value)} />
          </Field>
          <Button variant="primary" onClick={() => onConfirm(draftName, draftDisc, fileIds)}>
            确认保存
          </Button>
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted">当前身份不能保存成果组。</p>
      )}
    </section>
  );
}

function GroupCard({
  bundle,
  groupId,
  onOpenFile,
  onMark,
}: {
  bundle: ProjectBundle;
  groupId: string;
  onOpenFile: (fileId: string) => void;
  onMark: (groupId: string, versionId: string, kind: "current" | "delivery", baseRevision: number) => void;
}) {
  const group = bundle.groups.find((item) => item.id === groupId);
  const [open, setOpen] = useState(true);
  if (!group) return null;
  const versions = bundle.versions.filter((version) => version.groupId === group.id);
  return (
    <section className="rounded-xl border border-line bg-surface">
      <button type="button" className="flex min-h-16 w-full flex-col items-start gap-2 px-4 py-3 text-left xl:flex-row xl:items-center xl:justify-between" onClick={() => setOpen((value) => !value)}>
        <div>
          <div className="text-xs text-muted">{group.discipline}</div>
          <div className="text-base font-medium">{group.name}</div>
        </div>
        <div className="flex flex-wrap justify-end gap-1">
          <MarkChips bundle={bundle} groupId={group.id} />
        </div>
      </button>
      {open ? (
        <ul className="divide-y divide-line border-t border-line">
          {versions.map((version) => (
            <VersionRow key={version.id} bundle={bundle} version={version} onOpenFile={onOpenFile} onMark={onMark} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function MarkChips({ bundle, groupId }: { bundle: ProjectBundle; groupId: string }) {
  const group = bundle.groups.find((item) => item.id === groupId);
  if (!group) return null;
  const label = (id: string | null) => bundle.versions.find((version) => version.id === id)?.label ?? "";
  return (
    <>
      {group.latestVersionId ? <Chip tone="brass">最新收件 {label(group.latestVersionId)}</Chip> : null}
      {group.currentVersionId ? <Chip tone="navy">当前送审 {label(group.currentVersionId)}</Chip> : <Chip>当前送审 未标定</Chip>}
      {group.deliveryVersionId ? <Chip tone="ink">正式交付 {label(group.deliveryVersionId)}</Chip> : <Chip>正式交付 未标定</Chip>}
    </>
  );
}

function VersionRow({
  bundle,
  version,
  onOpenFile,
  onMark,
}: {
  bundle: ProjectBundle;
  version: Version;
  onOpenFile: (fileId: string) => void;
  onMark: (groupId: string, versionId: string, kind: "current" | "delivery", baseRevision: number) => void;
}) {
  const group = bundle.groups.find((item) => item.id === version.groupId);
  const fileId = bundle.versionFiles.find((item) => item.versionId === version.id)?.fileId ?? "";
  const file = bundle.files.find((item) => item.id === fileId);
  const reviews = bundle.reviews.filter((review) => review.versionId === version.id);
  if (!group) return null;
  return (
    <li className="flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-start lg:justify-between">
      <div className="min-w-0">
        <div className="text-sm font-medium">
          {version.label} {version.title}
        </div>
        <div className="mt-1 text-xs text-muted tabular-nums">
          收件 {version.receivedOn} · 落款 {signedLabel(version.signedOn)}
          {reviews.length ? ` · 审查 ${reviews.map((review) => review.kind).join("、")}` : ""}
        </div>
        <div className="text-xs text-muted">{version.note}</div>
        <div className="text-xs break-all text-muted">{file?.relPath ?? "未关联文件"}</div>
      </div>
      <div className="flex shrink-0 flex-col gap-2">
        {file ? (
          <Button variant="ghost" onClick={() => onOpenFile(file.id)} disabled={!file.available}>
            打开文件
          </Button>
        ) : null}
        {bundle.caps.mark ? (
          <>
            <Button variant="primary" onClick={() => onMark(group.id, version.id, "current", group.revision)} disabled={group.currentVersionId === version.id}>
              指定为当前送审
            </Button>
            <Button variant="brass" onClick={() => onMark(group.id, version.id, "delivery", group.revision)} disabled={group.deliveryVersionId === version.id}>
              标定为正式交付
            </Button>
          </>
        ) : null}
      </div>
    </li>
  );
}

function ReviewPane({
  bundle,
  reviewId,
  commentId,
  onBack,
  onSelect,
  onOpenFile,
  onSave,
  onConclude,
  onCreate,
  onAddComment,
}: {
  bundle: ProjectBundle;
  reviewId: string;
  commentId: string;
  onBack: () => void;
  onSelect: (reviewId: string) => void;
  onOpenFile: (fileId: string) => void;
  onSave: (input: {
    commentId: string;
    reply: string;
    revisionFileId: string;
    opinion: string;
    checkResult: string;
    checkOn: string;
    baseRevision: number;
  }) => void;
  onConclude: (reviewId: string, conclusion: string) => void;
  onCreate: (input: { kind: string; heldOn: string; place: string; people: string }) => void;
  onAddComment: (input: {
    reviewId: string;
    discipline: string;
    stake: string;
    title: string;
    opinion: string;
    sourceFileId: string;
    revisionFileId: string;
    todoTitle: string;
    dueOn: string;
  }) => void;
}) {
  const [kind, setKind] = useState(bundle.stages[0] ?? "");
  const [heldOn, setHeldOn] = useState("2026-11-25");
  const [place, setPlace] = useState(bundle.meta.place);
  const [people, setPeople] = useState(bundle.actor.name);
  const canWrite = bundle.caps.review || bundle.caps.editMaterials;
  const reviews = [...bundle.reviews].sort((a, b) => Number(b.id === reviewId) - Number(a.id === reviewId));
  useEffect(() => {
    const target = commentId ? `comment-${commentId}` : reviewId ? `review-${reviewId}` : "";
    if (!target) return;
    const frame = requestAnimationFrame(() => document.getElementById(target)?.scrollIntoView({ block: "center" }));
    return () => cancelAnimationFrame(frame);
  }, [bundle.comments.length, bundle.reviews.length, commentId, reviewId]);
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-auto p-4">
      <button type="button" className="min-h-11 text-sm text-navy" onClick={onBack}>
        返回画布
      </button>
      {reviews.map((review) => {
        const version = bundle.versions.find((item) => item.id === review.versionId);
        const group = bundle.groups.find((item) => item.id === version?.groupId);
        const latest = bundle.versions.find((item) => item.id === group?.latestVersionId);
        const comments = bundle.comments.filter((comment) => comment.reviewId === review.id);
        const source = reviewSourceFile(bundle, review, commentId);
        const sent = bundle.files.find((file) => file.id === bundle.versionFiles.find((item) => item.versionId === review.versionId)?.fileId);
        return (
          <article key={review.id} id={`review-${review.id}`} className={clsx("rounded-xl border bg-surface", reviewId === review.id ? "border-brass" : "border-line")}>
            <header className="border-b border-line px-4 py-3">
              <button type="button" className="block w-full text-left" onClick={() => onSelect(review.id)}>
                <div className="text-xs text-muted tabular-nums">{review.heldOn}</div>
                <h2 className="text-lg font-medium">
                  {review.kind}
                  <span className="text-muted"> · {review.conclusion}</span>
                </h2>
                <p className="text-sm">
                  本轮送审版 {version ? `${version.label} ${version.title}` : "未记录"}
                  {version ? `，落款${signedLabel(version.signedOn)}` : ""}
                </p>
                {latest && latest.id !== version?.id ? (
                  <p className="text-sm text-muted">最新收件 {latest.label} {latest.title}，与本轮采用的版本不同。</p>
                ) : null}
                <p className="text-sm text-muted">
                  {review.place ? `${review.place} · ` : ""}
                  参会 {review.people}
                </p>
              </button>
              <div className="mt-1 flex flex-wrap gap-2">
                {source ? (
                  <button type="button" className="min-h-11 text-sm text-navy" onClick={() => onOpenFile(source.id)}>
                    本轮纪要 {source.name}
                  </button>
                ) : null}
                {sent && sent.id !== source?.id ? (
                  <button type="button" className="min-h-11 text-sm text-navy" onClick={() => onOpenFile(sent.id)}>
                    送审原件 {sent.name}
                  </button>
                ) : null}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {["待审", "通过", "修改后通过", "未通过"].map((conclusion) => (
                  <button
                    key={conclusion}
                    type="button"
                    disabled={!canWrite}
                    onClick={() => onConclude(review.id, conclusion)}
                    className={clsx(
                      "min-h-11 rounded-lg px-3 text-sm",
                      review.conclusion === conclusion ? "bg-navy text-on-navy" : "bg-paper text-ink",
                    )}
                  >
                    {conclusion}
                  </button>
                ))}
              </div>
            </header>
            <div className="space-y-4 p-4">
              {comments.map((comment) => (
                <CommentCard key={comment.id} bundle={bundle} comment={comment} active={comment.id === commentId} onOpenFile={onOpenFile} onSave={onSave} />
              ))}
              {!comments.length ? <p className="text-sm text-muted">这一轮还没有逐条意见。</p> : null}
              {canWrite ? <CommentForm reviewId={review.id} bundle={bundle} preferredSourceId={source?.id ?? ""} onAdd={onAddComment} /> : null}
            </div>
          </article>
        );
      })}
      {!bundle.reviews.length ? <p className="text-sm text-muted">还没有审查记录。</p> : null}
      {canWrite ? (
        <form
          className="rounded-xl border border-line bg-surface p-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!kind) return;
            onCreate({ kind, heldOn, place, people });
          }}
        >
          <h2 className="text-sm font-medium">登记一轮审查</h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <Field label="审查阶段">
              <select className={controlClass} value={kind} onChange={(event) => setKind(event.target.value)}>
                {bundle.stages.map((stage) => (
                  <option key={stage}>{stage}</option>
                ))}
              </select>
            </Field>
            <Field label="日期">
              <input className={controlClass} type="date" value={heldOn} onChange={(event) => setHeldOn(event.target.value)} />
            </Field>
            <Field label="地点">
              <input className={controlClass} value={place} onChange={(event) => setPlace(event.target.value)} />
            </Field>
            <Field label="参会人">
              <input className={controlClass} value={people} onChange={(event) => setPeople(event.target.value)} placeholder="姓名，用顿号分开" />
            </Field>
          </div>
          <Button className="mt-3" type="submit" variant="primary" disabled={!bundle.stages.length}>
            登记
          </Button>
        </form>
      ) : null}
    </div>
  );
}

function CommentForm({
  reviewId,
  bundle,
  preferredSourceId,
  onAdd,
}: {
  reviewId: string;
  bundle: ProjectBundle;
  preferredSourceId: string;
  onAdd: (input: {
    reviewId: string;
    discipline: string;
    stake: string;
    title: string;
    opinion: string;
    sourceFileId: string;
    revisionFileId: string;
    todoTitle: string;
    dueOn: string;
  }) => void;
}) {
  const [discipline, setDiscipline] = useState("桥涵");
  const [stake, setStake] = useState("");
  const [title, setTitle] = useState("");
  const [opinion, setOpinion] = useState("");
  const [sourceFileId, setSourceFileId] = useState(preferredSourceId);
  const [revisionFileId, setRevisionFileId] = useState("");
  const [todoTitle, setTodoTitle] = useState("");
  const [dueOn, setDueOn] = useState("");
  useEffect(() => {
    if (preferredSourceId) setSourceFileId(preferredSourceId);
  }, [preferredSourceId]);
  return (
    <form
      data-testid={`comment-form-${reviewId}`}
      className="space-y-2 rounded-lg border border-dashed border-line p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!title.trim()) return;
        onAdd({
          reviewId,
          discipline,
          stake,
          title: title.trim(),
          opinion,
          sourceFileId,
          revisionFileId,
          todoTitle: todoTitle.trim(),
          dueOn,
        });
        setTitle("");
        setOpinion("");
        setStake("");
        setTodoTitle("");
        setDueOn("");
      }}
    >
      <div className="text-sm font-medium">增加一条意见</div>
      <div className="grid gap-2 sm:grid-cols-2">
        <select className={controlClass} value={discipline} onChange={(event) => setDiscipline(event.target.value)}>
          {["道路", "桥涵", "测量", "综合"].map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <input className={controlClass} value={stake} onChange={(event) => setStake(event.target.value)} placeholder="桩号，例如 K1+340" />
      </div>
      <input data-testid="opinion-title" className={controlClass} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="意见标题" />
      <textarea data-testid="opinion-body" className={clsx(controlClass, "min-h-16 py-2")} value={opinion} onChange={(event) => setOpinion(event.target.value)} placeholder="意见原文" />
      <Field label="出处原件">
        <select data-testid="opinion-source" className={controlClass} value={sourceFileId} onChange={(event) => setSourceFileId(event.target.value)}>
          <option value="">不关联</option>
          {bundle.files.filter((file) => file.available).map((file) => (
            <option key={file.id} value={file.id}>
              {file.relPath}
            </option>
          ))}
        </select>
      </Field>
      <Field label="后续修编附件">
        <select data-testid="opinion-revision" className={controlClass} value={revisionFileId} onChange={(event) => setRevisionFileId(event.target.value)}>
          <option value="">稍后再关联</option>
          {bundle.files.filter((file) => file.available).map((file) => (
            <option key={file.id} value={file.id}>
              {file.relPath}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="复核待办">
          <input data-testid="todo-title" className={controlClass} value={todoTitle} onChange={(event) => setTodoTitle(event.target.value)} placeholder="不填则用意见标题" />
        </Field>
        <Field label="截止日期">
          <input data-testid="todo-due" className={controlClass} type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
        </Field>
      </div>
      <Button data-testid="save-opinion" type="submit" variant="ghost">
        登记意见
      </Button>
    </form>
  );
}

function CommentCard({
  bundle,
  comment,
  active,
  onOpenFile,
  onSave,
}: {
  bundle: ProjectBundle;
  comment: Comment;
  active: boolean;
  onOpenFile: (fileId: string) => void;
  onSave: (input: {
    commentId: string;
    reply: string;
    revisionFileId: string;
    opinion: string;
    checkResult: string;
    checkOn: string;
    baseRevision: number;
  }) => void;
}) {
  const [opinion, setOpinion] = useState(comment.opinion);
  const [reply, setReply] = useState(comment.reply);
  const [checkResult, setCheckResult] = useState(comment.checkResult);
  const [checkOn, setCheckOn] = useState(comment.checkOn ?? "");
  const [revisionFileId, setRevisionFileId] = useState(comment.revisionFileId ?? "");
  useEffect(() => {
    setOpinion(comment.opinion);
    setReply(comment.reply);
    setCheckResult(comment.checkResult);
    setCheckOn(comment.checkOn ?? "");
    setRevisionFileId(comment.revisionFileId ?? "");
  }, [comment.id, comment.revision, comment.opinion, comment.reply, comment.checkResult, comment.checkOn, comment.revisionFileId]);

  const source = bundle.files.find((file) => file.id === comment.sourceFileId);
  const revision = bundle.files.find((file) => file.id === (revisionFileId || comment.revisionFileId));
  const version = bundle.versions.find((item) => item.id === comment.revisionVersionId);
  const linked = bundle.todos.filter((todo) => todo.commentId === comment.id);
  return (
    <div id={`comment-${comment.id}`} className={clsx("rounded-lg border p-3", active ? "border-brass bg-brass-soft" : "border-line")}>
      <div className="text-xs text-muted">
        {comment.discipline} · {comment.stake}
      </div>
      <h3 className="text-base font-medium">{comment.title}</h3>
      <Field label="原意见">
        <textarea className={clsx(controlClass, "min-h-20 py-2")} value={opinion} onChange={(event) => setOpinion(event.target.value)} readOnly={!bundle.caps.review} />
      </Field>
      <div className="mt-2 text-sm">
        出处：{comment.sourceNote || "未关联"}
        {source ? <span className="break-all text-muted"> · {source.relPath}</span> : null}{" "}
        {source ? (
          <button type="button" className="text-navy underline" onClick={() => onOpenFile(source.id)}>
            打开原件
          </button>
        ) : null}
      </div>
      <div className="mt-3">
        <Field label="设计回复">
          <textarea className={clsx(controlClass, "min-h-20 py-2")} value={reply} onChange={(event) => setReply(event.target.value)} readOnly={!bundle.caps.editMaterials} />
        </Field>
      </div>
      <div className="mt-3">
        <Field label="修编文件">
          <select className={controlClass} value={revisionFileId} onChange={(event) => setRevisionFileId(event.target.value)} disabled={!bundle.caps.editMaterials}>
            <option value="">未关联</option>
            {bundle.files.filter((file) => file.available).map((file) => (
              <option key={file.id} value={file.id}>
                {file.relPath}
              </option>
            ))}
          </select>
        </Field>
        {revision ? (
          <p className="mt-2 break-all text-sm">
            后续修编附件 {revision.relPath}
            {version ? `（${version.label}）` : ""}{" "}
            <button type="button" className="text-navy underline" onClick={() => onOpenFile(revision.id)}>
              打开
            </button>
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted">还没有可打开的修编文件。</p>
        )}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <Field label="复核结论">
          <textarea data-testid={`check-${comment.id}`} className={clsx(controlClass, "min-h-20 py-2")} value={checkResult} onChange={(event) => setCheckResult(event.target.value)} readOnly={!bundle.caps.review} placeholder="审查人员填写" />
        </Field>
        <Field label="复核日期">
          <input className={controlClass} type="date" value={checkOn} onChange={(event) => setCheckOn(event.target.value)} disabled={!bundle.caps.review} />
        </Field>
      </div>
      {linked.length ? (
        <ul className="mt-2 space-y-1 text-sm">
          {linked.map((todo) => (
            <li key={todo.id}>
              复核待办 {todo.title} · 负责人 {todo.ownerName} · 截止 {todo.dueOn} · {todo.status === "done" ? "已完成" : "未完成"}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-2 text-xs text-muted">
        {comment.checker ? `复核人 ${comment.checker}` : "尚未填写复核人"}
        {comment.updatedBy ? ` · ${comment.updatedBy} 于 ${formatStamp(comment.updatedAt)} 保存` : ""}
      </p>
      {bundle.caps.review || bundle.caps.editMaterials ? (
        <Button
          data-testid={`save-comment-${comment.id}`}
          className="mt-3"
          variant="primary"
          onClick={() =>
            onSave({
              commentId: comment.id,
              reply,
              revisionFileId,
              opinion,
              checkResult,
              checkOn,
              baseRevision: comment.revision,
            })
          }
        >
          保存这条意见
        </Button>
      ) : null}
    </div>
  );
}

function Inspector({
  bundle,
  sel,
  onPreview,
  onAddRef,
  onRemoveRef,
  onRebind,
  onNote,
  onPublic,
  onRename,
  onRefresh,
}: {
  bundle: ProjectBundle;
  sel: Sel;
  onPreview: (fileId: string) => void;
  onAddRef: (topicId: string, fileId: string) => void;
  onRemoveRef: (topicId: string, fileId: string) => void;
  onRebind: (fromFileId: string, toFileId: string, topicId: string, scope: "one" | "all") => void;
  onNote: (topicId: string, note: string) => void;
  onPublic: (topicId: string, isPublic: boolean) => void;
  onRename: (fileId: string) => void;
  onRefresh: () => void;
}) {
  const project = bundle.project;
  return (
    <section className="border-t border-line p-4">
      <h2 className="text-sm font-medium">选中项</h2>
      {!sel || !project ? <p className="mt-3 text-sm text-muted">点一个文件，右边出预览。点主题，可以把文件挂上去。</p> : null}
      {sel?.kind === "file" ? (
        <FileDetail
          bundle={bundle}
          fileId={sel.fileId}
          onPreview={onPreview}
          onAddRef={onAddRef}
          onRebind={onRebind}
          onRename={onRename}
          onRefresh={onRefresh}
        />
      ) : null}
      {sel?.kind === "topic" ? (
        <TopicDetail bundle={bundle} topicId={sel.topicId} onPreview={onPreview} onAddRef={onAddRef} onRemoveRef={onRemoveRef} onNote={onNote} onPublic={onPublic} />
      ) : null}
      {sel?.kind === "version" ? <p className="mt-3 text-sm text-muted">这一版还没打开预览。按空格，或点上方按钮指定送审和交付。</p> : null}
      {sel?.kind === "candidate" ? <p className="mt-3 text-sm text-muted">这是按文件名聚出来的候选，确认后才会成组。</p> : null}
      {sel?.kind === "group" ? <p className="mt-3 text-sm text-muted">展开按钮只显隐各版。双击只用于目录。</p> : null}
    </section>
  );
}

function FileDetail({
  bundle,
  fileId,
  onPreview,
  onAddRef,
  onRebind,
  onRename,
  onRefresh,
}: {
  bundle: ProjectBundle;
  fileId: string;
  onPreview: (fileId: string) => void;
  onAddRef: (topicId: string, fileId: string) => void;
  onRebind: (fromFileId: string, toFileId: string, topicId: string, scope: "one" | "all") => void;
  onRename: (fileId: string) => void;
  onRefresh: () => void;
}) {
  const file = bundle.files.find((item) => item.id === fileId);
  const project = bundle.project;
  const [topicId, setTopicId] = useState(bundle.topics[0]?.id ?? "");
  const [toFileId, setToFileId] = useState("");
  if (!file || !project) return <p className="mt-3 text-sm text-muted">文件不在索引中。</p>;
  const full = `demo-projects/${project.rootKey}/${file.relPath}`;
  const previewable = file.available && (file.ext === "pdf" || file.ext === "png" || file.ext === "jpg" || file.ext === "jpeg");
  return (
    <div className="mt-3 space-y-3 text-sm">
      {!file.available ? <p className="rounded-lg bg-brass-soft px-3 py-2 text-navy">引用已失效。可重新关联到现存文件，磁盘上的其他副本不受影响。</p> : null}
      <div className="font-medium break-words">{file.name}</div>
      <dl className="space-y-1 text-muted">
        <div className="break-all text-ink">{full}</div>
        <div>类型 {fileKind(file.ext)}</div>
        <div className="tabular-nums">修改 {formatStamp(file.mtime)}</div>
        <div className="tabular-nums">{formatBytes(file.sizeBytes)}</div>
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={!previewable} onClick={() => onPreview(file.id)}>
          预览
        </Button>
        <Button
          variant="ghost"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(full);
              toast.success("已复制路径");
            } catch {
              toast.message(full);
            }
          }}
        >
          <Copy className="size-4" />
          复制路径
        </Button>
      </div>
      {previewable ? null : <p className="text-muted">此类型请复制路径。样机没有 Windows 资源管理器定位。</p>}
      {bundle.caps.editMaterials && file.available ? (
        <div className="space-y-2">
          <Field label="添加到主题">
            <select className={controlClass} value={topicId} onChange={(event) => setTopicId(event.target.value)}>
              {bundle.topics.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.name}
                </option>
              ))}
            </select>
          </Field>
          <Button variant="brass" disabled={!topicId} onClick={() => onAddRef(topicId, file.id)}>
            添加引用
          </Button>
          <Button variant="ghost" onClick={() => onRename(file.id)}>
            模拟改名
          </Button>
        </div>
      ) : null}
      {bundle.caps.editMaterials && !file.available ? (
        <div className="space-y-2">
          <Field label="重新关联到">
            <select className={controlClass} value={toFileId} onChange={(event) => setToFileId(event.target.value)}>
              <option value="">选择现存文件</option>
              {bundle.files
                .filter((item) => item.available)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.relPath}
                  </option>
                ))}
            </select>
          </Field>
          <Button variant="primary" disabled={!toFileId} onClick={() => onRebind(file.id, toFileId, "", "all")}>
            重新关联全部
          </Button>
          <Button variant="ghost" onClick={onRefresh}>
            <RefreshCw className="size-4" />
            刷新目录
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function TopicDetail({
  bundle,
  topicId,
  onPreview,
  onAddRef,
  onRemoveRef,
  onNote,
  onPublic,
}: {
  bundle: ProjectBundle;
  topicId: string;
  onPreview: (fileId: string) => void;
  onAddRef: (topicId: string, fileId: string) => void;
  onRemoveRef: (topicId: string, fileId: string) => void;
  onNote: (topicId: string, note: string) => void;
  onPublic: (topicId: string, isPublic: boolean) => void;
}) {
  const topic = bundle.topics.find((item) => item.id === topicId);
  const [fileId, setFileId] = useState("");
  const [note, setNote] = useState(topic?.note ?? "");
  useEffect(() => setNote(topic?.note ?? ""), [topic?.id, topic?.note]);
  const links = useMemo(() => bundle.links.filter((link) => link.topicId === topicId), [bundle.links, topicId]);
  if (!topic) return <p className="mt-3 text-sm text-muted">主题不存在。</p>;
  return (
    <div className="mt-3 space-y-3 text-sm">
      <div className="font-medium">{topic.name}</div>
      {bundle.caps.editMaterials ? (
        <Button variant="ghost" onClick={() => onPublic(topic.id, !topic.isPublic)}>
          {topic.isPublic ? "取消公共资料" : "标为公共资料"}
        </Button>
      ) : topic.isPublic ? (
        <p className="text-muted">公共资料。子项目导图上只读显示。</p>
      ) : null}
      <ul className="space-y-2">
        {links.map((link) => {
          const file = bundle.files.find((item) => item.id === link.fileId);
          return (
            <li key={link.fileId} className="rounded-lg border border-line p-2">
              <div className="break-words">{file?.name ?? link.fileId}</div>
              <div className="text-xs text-muted">{file?.available ? file.relPath : "引用已失效"}</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {file?.available && file.ext === "pdf" ? (
                  <Button variant="ghost" onClick={() => onPreview(file.id)}>
                    预览
                  </Button>
                ) : null}
                {bundle.caps.editMaterials ? (
                  <Button variant="quiet" onClick={() => onRemoveRef(topic.id, link.fileId)}>
                    移除引用
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
        {!links.length ? <li className="text-muted">这个主题还没有引用。</li> : null}
      </ul>
      {bundle.caps.editMaterials ? (
        <>
          <Field label="添加引用">
            <select className={controlClass} value={fileId} onChange={(event) => setFileId(event.target.value)}>
              <option value="">选择文件</option>
              {bundle.files
                .filter((file) => file.available)
                .map((file) => (
                  <option key={file.id} value={file.id}>
                    {file.name}
                  </option>
                ))}
            </select>
          </Field>
          <Button variant="primary" disabled={!fileId} onClick={() => onAddRef(topic.id, fileId)}>
            添加引用
          </Button>
          <Field label="备注">
            <textarea className={clsx(controlClass, "min-h-20 py-2")} value={note} onChange={(event) => setNote(event.target.value)} />
          </Field>
          <Button variant="ghost" onClick={() => onNote(topic.id, note)}>
            保存备注
          </Button>
        </>
      ) : null}
    </div>
  );
}
