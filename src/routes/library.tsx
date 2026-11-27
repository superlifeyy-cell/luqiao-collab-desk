import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { applyTemplate, getLibrary, listProjects } from "@/lib/collab/api";
import { Button, Chip, controlClass } from "@/components/ui";

export const Route = createFileRoute("/library")({
  loader: async () => {
    const [items, board] = await Promise.all([getLibrary(), listProjects()]);
    return { items, projects: board.projects };
  },
  component: LibraryPage,
});

function LibraryPage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const [kind, setKind] = useState("全部");
  const [projectId, setProjectId] = useState(data.projects[0]?.id ?? "");
  const kinds = ["全部", ...new Set(data.items.map((item) => item.kind))];
  const visible = data.items.filter((item) => kind === "全部" || item.kind === kind);
  return (
    <main className="h-full overflow-auto">
      <div className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6">
        <header>
          <h1 className="font-serif text-3xl">资料库</h1>
          <p className="mt-2 text-sm text-pretty text-muted">规范、模板和案例按类型归档。模板可以新建成项目里的主题，〔项目名称〕会换成项目名。</p>
        </header>
        <div className="flex flex-wrap gap-2">
          {kinds.map((item) => (
            <button key={item} type="button" className={item === kind ? "min-h-11 rounded-lg bg-navy px-3 text-sm text-on-navy" : "min-h-11 rounded-lg bg-surface px-3 text-sm"} onClick={() => setKind(item)}>
              {item}
            </button>
          ))}
        </div>
        <ul className="space-y-3">
          {visible.map((item) => (
            <li key={item.id} className="rounded-xl border border-line bg-surface p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Chip tone={item.status === "废止" ? "brass" : "navy"}>{item.status}</Chip>
                <span className="text-xs text-muted">{item.kind}</span>
                {item.code ? <span className="text-xs tabular-nums text-muted">{item.code}</span> : null}
              </div>
              <h2 className="mt-2 text-lg font-medium">{item.title}</h2>
              <p className="mt-1 text-sm text-muted">{item.note}</p>
              {item.replacedBy ? <p className="mt-2 text-sm text-clay">已被 {item.replacedBy} 替代。项目若仍引用本条，应改到现行版。</p> : null}
              {item.kind === "模板" && data.projects.length ? (
                <form
                  className="mt-3 flex flex-wrap items-center gap-2"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    try {
                      const res = await applyTemplate({ data: { itemId: item.id, projectId } });
                      toast.success(res.message);
                      await router.invalidate();
                    } catch (error) {
                      toast.error(error instanceof Error ? error.message : "没有建立");
                    }
                  }}
                >
                  <select className={controlClass} value={projectId} onChange={(event) => setProjectId(event.target.value)} aria-label="新建到哪个项目">
                    {data.projects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                  </select>
                  <Button type="submit" variant="primary">
                    新建到项目
                  </Button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}