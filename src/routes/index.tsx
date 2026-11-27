import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { createTodo, getWorkbench, setTodoStatus } from "@/lib/collab/api";
import { Button, Chip, Field, controlClass } from "@/components/ui";
import { toast } from "sonner";

export const Route = createFileRoute("/")({
  loader: () => getWorkbench(),
  component: Home,
});

function Home() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [dueOn, setDueOn] = useState("2026-11-30");
  const [projectId, setProjectId] = useState(data.projects[0]?.id ?? "");
  const openTodos = data.todos.filter((todo) => todo.status === "open");

  return (
    <main className="h-full overflow-auto">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6">
        <header>
          <h1 className="text-xl font-medium">今天要处理</h1>
          <p className="mt-1 text-sm text-muted">
            {data.actor.name} · {openTodos.length} 件未完成 · {data.pendingComments.length} 条待复核
          </p>
        </header>
        <section className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium">今天的待办</h2>
              <Link to="/todos" className="min-h-11 text-sm text-navy">全部待办</Link>
            </div>
            <ul className="mt-2 space-y-3">
              {openTodos.slice(0, 5).map((todo) => (
                <li key={todo.id} className="flex items-start justify-between gap-3 text-sm">
                  <div>
                    <div>{todo.title}</div>
                    <div className="text-xs text-muted tabular-nums">{todo.dueOn} · {todo.projectName}</div>
                  </div>
                  <Button
                    variant="quiet"
                    onClick={async () => {
                      try {
                        await setTodoStatus({ data: { todoId: todo.id, status: "done" } });
                        await router.invalidate();
                      } catch (error) {
                        toast.error(error instanceof Error ? error.message : "没有保存");
                      }
                    }}
                  >
                    完成
                  </Button>
                </li>
              ))}
              {!openTodos.length ? <li className="text-sm text-muted">今天没有未完成待办。</li> : null}
            </ul>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <h2 className="text-sm font-medium">近期审查</h2>
            <ul className="mt-2 space-y-3">
              {data.pendingComments.map((comment) => (
                <li key={comment.id}>
                  <Link
                    to="/projects/$projectId"
                    params={{ projectId: comment.projectId }}
                    search={{ q: "", view: "list", phase: "", sel: "", tab: "reviews", review: comment.reviewId, comment: comment.id }}
                    className="block min-h-11 text-sm"
                  >
                    <span className="font-medium">{comment.title}</span>
                    <span className="mt-1 block text-muted">{comment.projectName} · {comment.reviewKind}</span>
                  </Link>
                </li>
              ))}
              {!data.pendingComments.length ? <li className="text-sm text-muted">没有待填复核结论的意见。</li> : null}
            </ul>
          </div>
        </section>
        <section>
          <h2 className="text-sm font-medium">最近项目</h2>
          <div className="mt-3 space-y-3">
            {data.projects.map((project) => (
              <Link
                key={project.id}
                to="/projects/$projectId"
                params={{ projectId: project.id }}
                search={{ q: "", view: "list", phase: "", sel: "", tab: "map", review: "", comment: "" }}
                className="block rounded-xl border border-line bg-surface p-4 hover:border-navy"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Chip tone="navy">{project.phase}</Chip>
                  {project.pinned ? <Chip tone="brass">置顶</Chip> : null}
                  <span className="text-xs text-muted tabular-nums">{project.code}</span>
                </div>
                <h3 className="mt-2 text-lg font-medium">{project.name}</h3>
                <p className="mt-1 text-sm text-muted">
                  {project.ownerName}
                  {project.deadline ? ` · 截止 ${project.deadline}` : ""}
                  {project.reviewRound ? ` · ${project.reviewRound}` : ""}
                </p>
              </Link>
            ))}
            {!data.projects.length ? <Empty text="这个身份看不到项目。到左侧切换演示身份。" /> : null}
          </div>
        </section>
        {data.projects.length ? (
          <form
            className="rounded-xl border border-line bg-surface p-4"
            onSubmit={async (event) => {
              event.preventDefault();
              try {
                await createTodo({ data: { projectId, title, dueOn } });
                setTitle("");
                toast.success("待办已建立");
                await router.invalidate();
              } catch (error) {
                toast.error(error instanceof Error ? error.message : "没有保存");
              }
            }}
          >
            <Field label="再记一条待办">
              <input className={controlClass} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="要跟进的事项" />
            </Field>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <select className={controlClass} value={projectId} onChange={(event) => setProjectId(event.target.value)}>
                {data.projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.code}
                  </option>
                ))}
              </select>
              <input className={controlClass} type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
            </div>
            <Button className="mt-2" type="submit" variant="primary">
              保存待办
            </Button>
          </form>
        ) : null}
      </div>
    </main>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="rounded-xl border border-dashed border-line bg-surface p-4 text-sm text-muted">{text}</p>;
}
