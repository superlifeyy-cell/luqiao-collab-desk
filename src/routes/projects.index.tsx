import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { clsx } from "clsx";
import { useEffect, useLayoutEffect, useRef } from "react";
import { listProjects, exportLedger } from "@/lib/collab/api";
import type { ProjectCard } from "@/lib/collab/types";
import { Button, controlClass } from "@/components/ui";
import { toast } from "sonner";

const PHASES = ["立项", "初测", "施工图审查", "修编", "交付"];
const FILTER_KEY = "lq-board-filters";

type Filters = { q: string; view: "list" | "board" | "cards"; phase: string; sel: string };

export const Route = createFileRoute("/projects/")({
  loader: () => listProjects(),
  component: ProjectsPage,
});

function readFilters(): Filters | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(FILTER_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<Filters>;
    const view = saved.view === "board" || saved.view === "cards" || saved.view === "list" ? saved.view : "list";
    return {
      q: typeof saved.q === "string" ? saved.q : "",
      view,
      phase: typeof saved.phase === "string" ? saved.phase : "",
      sel: typeof saved.sel === "string" ? saved.sel : "",
    };
  } catch {
    return null;
  }
}

function ProjectsPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const filters: Filters = {
    q: search.q,
    phase: search.phase,
    view: search.view === "board" || search.view === "cards" ? search.view : "list",
    sel: search.sel,
  };
  const navigate = useNavigate({ from: "/projects/" });
  const remembered = useRef<Filters | null | undefined>(undefined);
  if (remembered.current === undefined) remembered.current = readFilters();
  const mainRef = useRef<HTMLElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const scrollReady = useRef(false);
  const q = filters.q.trim();
  const filtered = data.projects.filter((project) => {
    const blob = `${project.name} ${project.code} ${project.ownerName} ${project.phase} ${project.progress} ${project.parentName} ${project.client} ${project.place}`;
    if (q && !blob.includes(q)) return false;
    if (filters.phase && project.phase !== filters.phase) return false;
    return true;
  });
  const selected = data.projects.find((project) => project.id === filters.sel) ?? null;
  const blankUrl = !search.q && !search.phase && filters.view === "list" && !search.sel;
  const scrollKey = `lq-scroll:${filters.view}:${filters.q}:${filters.phase}`;

  useEffect(() => {
    const saved = remembered.current;
    if (!saved || !blankUrl) return;
    const useful = saved.q || saved.phase || saved.view !== "list" || saved.sel;
    if (!useful) return;
    void navigate({ search: saved, replace: true });
  }, [blankUrl, navigate]);

  useEffect(() => {
    if (blankUrl && remembered.current && (remembered.current.q || remembered.current.phase || remembered.current.view !== "list" || remembered.current.sel)) return;
    sessionStorage.setItem(FILTER_KEY, JSON.stringify(filters));
  }, [blankUrl, filters]);

  useLayoutEffect(() => {
    scrollReady.current = false;
    const raw = sessionStorage.getItem(scrollKey);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { top?: number; left?: number };
        if (mainRef.current) mainRef.current.scrollTop = parsed.top ?? 0;
        if (boardRef.current) boardRef.current.scrollLeft = parsed.left ?? 0;
      } catch {
        // 坏掉的滚动记录直接忽略
      }
    }
    scrollReady.current = true;
  }, [scrollKey, filtered.length]);

  useEffect(() => {
    const main = mainRef.current;
    const board = boardRef.current;
    const save = () => {
      if (!scrollReady.current) return;
      sessionStorage.setItem(
        scrollKey,
        JSON.stringify({ top: main?.scrollTop ?? 0, left: board?.scrollLeft ?? 0 }),
      );
    };
    main?.addEventListener("scroll", save, { passive: true });
    board?.addEventListener("scroll", save, { passive: true });
    return () => {
      main?.removeEventListener("scroll", save);
      board?.removeEventListener("scroll", save);
    };
  }, [scrollKey, filters.view]);

  const setFilters = (next: Partial<Filters>) => {
    void navigate({ search: { ...filters, ...next } });
  };

  return (
    <main ref={mainRef} className="h-full overflow-auto">
      <div className="mx-auto flex max-w-[90rem] flex-col gap-4 px-4 py-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-serif text-3xl">项目</h1>
            <p className="text-sm text-muted">点卡片只打开右侧概要，看板留在原地。返回时筛选、滚动和选中项还在。</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              onClick={async () => {
                try {
                  const csv = await exportLedger();
                  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement("a");
                  link.href = url;
                  link.download = "路桥项目台账.csv";
                  link.click();
                  URL.revokeObjectURL(url);
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : "没有导出");
                }
              }}
            >
              导出台账
            </Button>
            <div className="flex rounded-lg border border-line bg-surface p-1">
              {(
                [
                  ["list", "列表"],
                  ["board", "看板"],
                  ["cards", "卡片"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={clsx("min-h-11 rounded-md px-3 text-sm", filters.view === id ? "bg-navy text-on-navy" : "text-ink")}
                  onClick={() => setFilters({ view: id })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </header>
        <div className="flex flex-wrap gap-2">
          <input
            className={clsx(controlClass, "max-w-sm")}
            value={filters.q}
            placeholder="名称、编号、负责人、阶段"
            onChange={(event) => setFilters({ q: event.target.value })}
          />
          <select
            className={clsx(controlClass, "max-w-48")}
            value={filters.phase}
            onChange={(event) => setFilters({ phase: event.target.value })}
          >
            <option value="">全部阶段</option>
            {PHASES.map((phase) => (
              <option key={phase} value={phase}>
                {phase}
              </option>
            ))}
          </select>
        </div>
        {!data.projects.length ? <p className="text-sm text-muted">当前身份没有可见项目。</p> : null}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
          <div className="min-w-0 flex-1">
            {filters.view === "list" ? (
              <>
                <div className="hidden overflow-hidden rounded-xl border border-line bg-surface md:block">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-line text-muted">
                      <tr>
                        {["项目编号", "项目名称", "阶段", "进度", "负责人", "下一节点", "当前审查轮次"].map((head) => (
                          <th key={head} className="px-3 py-3 font-medium">
                            {head}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((project) => (
                        <tr key={project.id} className={clsx("border-b border-line last:border-0", filters.sel === project.id && "bg-brass-soft")}>
                          <td className="px-3 py-3 tabular-nums">{project.code}</td>
                          <td className="px-3 py-3">
                            <button type="button" className="text-left font-medium text-navy" onClick={() => setFilters({ sel: project.id })}>
                              {project.name}
                            </button>
                            {project.parentName ? <div className="text-xs text-muted">主项目 {project.parentName}</div> : null}
                            {project.pinned ? <div className="text-xs text-brass">置顶</div> : null}
                          </td>
                          <td className="px-3 py-3">{project.phase}</td>
                          <td className="px-3 py-3">{project.progress || "未填"}</td>
                          <td className="px-3 py-3">{project.ownerName}</td>
                          <td className="px-3 py-3">
                            {project.nextNode}
                            {project.nextDate ? <span className="text-muted"> · {project.nextDate}</span> : null}
                          </td>
                          <td className="px-3 py-3">{project.reviewRound}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="space-y-3 md:hidden">
                  {filtered.map((project) => (
                    <ProjectCardView key={project.id} project={project} selected={filters.sel === project.id} onSelect={() => setFilters({ sel: project.id })} />
                  ))}
                </div>
              </>
            ) : null}
            {filters.view === "cards" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {filtered.map((project) => (
                  <ProjectCardView key={project.id} project={project} selected={filters.sel === project.id} onSelect={() => setFilters({ sel: project.id })} />
                ))}
              </div>
            ) : null}
            {filters.view === "board" ? (
              <div ref={boardRef} data-testid="project-board" className="flex gap-3 overflow-x-auto pb-4">
                {PHASES.map((phase) => (
                  <section key={phase} className="w-72 shrink-0 rounded-xl border border-line bg-paper p-2">
                    <h2 className="px-2 py-2 text-sm font-medium">{phase}</h2>
                    <div className="space-y-2">
                      {filtered
                        .filter((project) => project.phase === phase)
                        .map((project) => (
                          <ProjectCardView key={project.id} project={project} selected={filters.sel === project.id} onSelect={() => setFilters({ sel: project.id })} />
                        ))}
                    </div>
                  </section>
                ))}
              </div>
            ) : null}
          </div>
          {selected ? <BoardSummary project={selected} filters={filters} /> : null}
        </div>
      </div>
    </main>
  );
}

function BoardSummary({ project, filters }: { project: ProjectCard; filters: Filters }) {
  return (
    <aside data-testid="board-summary" className="w-full shrink-0 rounded-xl border border-line bg-surface p-4 lg:sticky lg:top-0 lg:w-80">
      <div className="text-xs text-muted tabular-nums">{project.code}</div>
      <h2 className="mt-1 font-serif text-2xl">{project.name}</h2>
      <dl className="mt-3 space-y-2 text-sm">
        <div>
          <dt className="text-muted">阶段</dt>
          <dd>{project.phase}</dd>
        </div>
        <div>
          <dt className="text-muted">负责人</dt>
          <dd>{project.ownerName}</dd>
        </div>
        <div>
          <dt className="text-muted">进度</dt>
          <dd>{project.progress || "未填"}</dd>
        </div>
        <div>
          <dt className="text-muted">截止日期</dt>
          <dd className="tabular-nums">{project.deadline || "未填"}</dd>
        </div>
        <div>
          <dt className="text-muted">近期审查</dt>
          <dd>{project.reviewRound}</dd>
        </div>
        <div>
          <dt className="text-muted">项目待办</dt>
          <dd>
            {project.nextNode}
            {project.nextDate ? ` · ${project.nextDate}` : ""}
          </dd>
        </div>
      </dl>
      <Link
        data-testid="open-canvas"
        to="/projects/$projectId"
        params={{ projectId: project.id }}
        search={{ ...filters, tab: "map", review: "", comment: "" }}
        className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-navy px-3 text-sm text-on-navy"
      >
        打开项目画布
      </Link>
    </aside>
  );
}

function ProjectCardView({ project, selected, onSelect }: { project: ProjectCard; selected: boolean; onSelect: () => void }) {
  const accent =
    project.color === "brass"
      ? "border-l-brass"
      : project.color === "pine"
        ? "border-l-pine"
        : project.color === "clay"
          ? "border-l-clay"
          : project.color === "navy"
            ? "border-l-navy"
            : "border-l-line";
  return (
    <button
      type="button"
      data-testid={`project-card-${project.id}`}
      onClick={onSelect}
      className={clsx("block w-full rounded-xl border border-line border-l-4 bg-surface p-4 text-left", accent, selected && "ring-2 ring-brass")}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted tabular-nums">
        <span>{project.code}</span>
        {project.pinned ? <span className="text-brass">置顶</span> : null}
      </div>
      <div className="mt-1 font-medium">{project.name}</div>
      {project.parentName ? <div className="text-xs text-muted">主项目 {project.parentName}</div> : null}
      <div className="mt-2 text-sm text-muted">
        {project.phase}
        {project.progress ? ` · ${project.progress}` : ""} · {project.ownerName}
      </div>
      <div className="text-sm text-muted">
        {project.deadline ? `截止 ${project.deadline}` : project.nextNode}
        {!project.deadline && project.nextDate ? ` · ${project.nextDate}` : ""}
      </div>
      <div className="text-sm text-muted">{project.reviewRound}</div>
    </button>
  );
}
