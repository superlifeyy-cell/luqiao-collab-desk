import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, controlClass } from "@/components/ui";
import { listKnowledge, listProjects, saveKnowledge } from "@/lib/collab/api";
import { formatStamp } from "@/lib/collab/format";

export const Route = createFileRoute("/knowledge")({
  loader: async () => {
    const [notes, board] = await Promise.all([listKnowledge(), listProjects()]);
    return { notes, projects: board.projects };
  },
  component: KnowledgePage,
});

function KnowledgePage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const [id, setId] = useState("");
  const [projectId, setProjectId] = useState(data.projects[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const selected = data.notes.find((note) => note.id === id);

  return (
    <main className="h-full overflow-auto">
      <div className="mx-auto grid max-w-5xl gap-4 px-4 py-6 lg:grid-cols-5">
        <section className="lg:col-span-2">
          <h1 className="font-serif text-3xl">知识库</h1>
          <p className="mt-2 text-sm text-pretty text-muted">项目上的工作笔记。每次保存，版本号加一。不是全文版本库，也不能代替图纸。</p>
          <ul className="mt-4 space-y-2">
            {data.notes.map((note) => (
              <li key={note.id}>
                <button
                  type="button"
                  className={note.id === id ? "w-full rounded-xl border border-navy bg-surface p-3 text-left" : "w-full rounded-xl border border-line bg-surface p-3 text-left"}
                  onClick={() => {
                    setId(note.id);
                    setProjectId(note.projectId);
                    setTitle(note.title);
                    setBody(note.body);
                  }}
                >
                  <div className="font-medium">{note.title}</div>
                  <div className="mt-1 text-xs text-muted">
                    {note.projectName} · 第 {note.revision} 版 · {formatStamp(note.updatedAt)}
                  </div>
                </button>
              </li>
            ))}
            {!data.notes.length ? <li className="text-sm text-muted">还没有笔记。</li> : null}
          </ul>
        </section>
        <section className="rounded-xl border border-line bg-surface p-4 lg:col-span-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium">{selected ? `编辑 · 第 ${selected.revision} 版` : "新笔记"}</h2>
            <Button
              variant="quiet"
              onClick={() => {
                setId("");
                setTitle("");
                setBody("");
              }}
            >
              新建
            </Button>
          </div>
          {data.projects.length ? (
            <form
              className="mt-3 space-y-3"
              onSubmit={async (event) => {
                event.preventDefault();
                try {
                  await saveKnowledge({ data: { id, projectId, title, body } });
                  toast.success(id ? "笔记已保存，版本号已加一" : "笔记已建立");
                  if (!id) {
                    setTitle("");
                    setBody("");
                  }
                  await router.invalidate();
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : "没有保存");
                }
              }}
            >
              <Field label="所属项目">
                <select className={controlClass} value={projectId} onChange={(event) => setProjectId(event.target.value)} disabled={Boolean(id)}>
                  {data.projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="标题">
                <input className={controlClass} value={title} onChange={(event) => setTitle(event.target.value)} />
              </Field>
              <Field label="正文">
                <textarea className={`${controlClass} min-h-48 py-2`} value={body} onChange={(event) => setBody(event.target.value)} />
              </Field>
              <Button type="submit" variant="primary">
                保存
              </Button>
            </form>
          ) : (
            <p className="mt-3 text-sm text-muted">当前身份没有可以记笔记的项目。</p>
          )}
          {selected ? (
            <Link
              to="/projects/$projectId"
              params={{ projectId: selected.projectId }}
              search={{ q: "", view: "list", phase: "", sel: "", tab: "map", review: "", comment: "" }}
              className="mt-4 inline-flex min-h-11 items-center text-sm text-navy"
            >
              打开所属项目
            </Link>
          ) : null}
        </section>
      </div>
    </main>
  );
}
