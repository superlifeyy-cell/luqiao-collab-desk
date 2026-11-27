import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { clsx } from "clsx";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button, Field, controlClass } from "@/components/ui";
import { createTodo, getAgenda, setTodoStatus } from "@/lib/collab/api";
import type { AgendaItem } from "@/lib/collab/types";

export const Route = createFileRoute("/todos")({
  loader: () => getAgenda(),
  component: TodosPage,
});

function todayIso() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function TodosPage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const initial = todayIso();
  const [cursor, setCursor] = useState(() => initial.slice(0, 7));
  const [selected, setSelected] = useState(initial);
  const [title, setTitle] = useState("");
  const [dueOn, setDueOn] = useState(initial);
  const [projectId, setProjectId] = useState(data.projects[0]?.id ?? "");
  const [year, month] = cursor.split("-").map((part) => Number(part));
  const cells = useMemo(() => monthCells(year ?? 2026, (month ?? 1) - 1), [year, month]);
  const byDate = new Map<string, AgendaItem[]>();
  for (const item of data.agenda) {
    const list = byDate.get(item.date) ?? [];
    list.push(item);
    byDate.set(item.date, list);
  }
  const upcoming = data.agenda.filter((item) => item.date >= selected).slice(0, 8);
  const overdue = data.agenda.filter((item) => item.date < selected && !item.done && item.kind !== "review");

  const shift = (delta: number) => {
    const date = new Date(Date.UTC(year ?? 2026, (month ?? 1) - 1 + delta, 1));
    setCursor(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`);
  };

  return (
    <main className="h-full overflow-auto">
      <div className="mx-auto grid max-w-6xl gap-4 px-4 py-6 lg:grid-cols-5">
        <section className="rounded-xl border border-line bg-surface p-4 lg:col-span-3">
          <div className="flex items-center justify-between">
            <h1 className="font-serif text-3xl">待办</h1>
            <div className="flex items-center gap-1">
              <Button variant="quiet" aria-label="上个月" onClick={() => shift(-1)}>
                <ChevronLeft className="size-4" />
              </Button>
              <span className="min-w-24 text-center text-sm tabular-nums">{cursor}</span>
              <Button variant="quiet" aria-label="下个月" onClick={() => shift(1)}>
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-7 gap-1 text-center text-xs text-muted">
            {["一", "二", "三", "四", "五", "六", "日"].map((label) => (
              <div key={label} className="py-2">
                {label}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {cells.map((cell, index) => {
              const items = cell.date ? (byDate.get(cell.date) ?? []) : [];
              return (
                <button
                  key={`${cell.date ?? "empty"}-${index}`}
                  type="button"
                  disabled={!cell.date}
                  onClick={() => cell.date && setSelected(cell.date)}
                  className={clsx(
                    "min-h-14 rounded-lg border text-sm tabular-nums",
                    !cell.date && "border-transparent",
                    cell.date && selected === cell.date ? "border-navy bg-navy text-on-navy" : "border-line bg-paper",
                  )}
                >
                  {cell.day}
                  {items.length ? (
                    <span
                      className={clsx(
                        "mx-auto mt-1 block size-1.5 rounded-full",
                        items.some((item) => item.kind === "review") ? "bg-clay" : items.some((item) => item.kind === "deadline") ? "bg-brass" : "bg-navy",
                      )}
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
          <h2 className="mt-4 text-sm font-medium">审查日期</h2>
          <ul className="mt-2 space-y-2">
            {data.agenda
              .filter((item) => item.kind === "review")
              .map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="min-h-11 text-left text-sm"
                    onClick={() => {
                      setSelected(item.date);
                      setCursor(item.date.slice(0, 7));
                    }}
                  >
                    <span className="tabular-nums">{item.date}</span> {item.title}
                    <span className="block text-xs text-muted">{item.projectName}</span>
                  </button>
                </li>
              ))}
          </ul>
        </section>
        <section className="rounded-xl border border-line bg-surface p-4 lg:col-span-2">
          <h2 className="text-sm font-medium">逾期未完成</h2>
          <ul className="mt-3 space-y-3">
            {overdue.map((item) => (
              <AgendaRow key={item.id} item={item} router={router} />
            ))}
            {!overdue.length ? <li className="text-sm text-muted">没有早于所选日期、尚未完成的事项。</li> : null}
          </ul>
          <h2 className="mt-4 text-sm font-medium">自 {selected} 起</h2>
          <ul className="mt-3 space-y-3">
            {upcoming.map((item) => (
              <AgendaRow key={item.id} item={item} router={router} />
            ))}
            {!upcoming.length ? <li className="text-sm text-muted">这一天之后没有安排。</li> : null}
          </ul>
          {data.projects.length ? (
            <form
              className="mt-4 space-y-2 border-t border-line pt-4"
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
              <Field label="新建待办">
                <input className={controlClass} value={title} onChange={(event) => setTitle(event.target.value)} />
              </Field>
              <select className={controlClass} value={projectId} onChange={(event) => setProjectId(event.target.value)}>
                {data.projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
              <input className={controlClass} type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
              <Button type="submit" variant="primary">
                保存待办
              </Button>
            </form>
          ) : (
            <p className="mt-4 text-sm text-muted">当前身份没有可以记待办的项目。</p>
          )}
        </section>
      </div>
    </main>
  );
}

function AgendaRow({ item, router }: { item: AgendaItem; router: ReturnType<typeof useRouter> }) {
  return (
    <li className="rounded-lg border border-line p-3 text-sm">
      <div className="text-xs text-muted tabular-nums">{item.date}</div>
      <div className={item.done ? "text-muted line-through" : "font-medium"}>{item.title}</div>
      <div className="text-muted">{item.projectName}</div>
      {item.kind === "todo" ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {item.reviewId ? (
            <Link
              to="/projects/$projectId"
              params={{ projectId: item.projectId }}
              search={{ q: "", view: "list", phase: "", sel: "", tab: "reviews", review: item.reviewId, comment: item.commentId }}
              className="inline-flex min-h-11 items-center text-navy"
            >
              打开这条复核
            </Link>
          ) : null}
          <Button
            variant="quiet"
            onClick={async () => {
              try {
                await setTodoStatus({ data: { todoId: item.todoId, status: item.done ? "open" : "done" } });
                await router.invalidate();
              } catch (error) {
                toast.error(error instanceof Error ? error.message : "没有保存");
              }
            }}
          >
            {item.done ? "恢复" : "完成"}
          </Button>
        </div>
      ) : (
        <Link
          to="/projects/$projectId"
          params={{ projectId: item.projectId }}
          search={{ q: "", view: "list", phase: "", sel: "", tab: item.kind === "review" ? "reviews" : "map", review: item.reviewId, comment: item.commentId }}
          className="mt-2 inline-flex min-h-11 items-center text-navy"
        >
          {item.kind === "review" ? "打开这轮审查" : "打开项目"}
        </Link>
      )}
    </li>
  );
}

function monthCells(year: number, monthIndex: number) {
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const cells: Array<{ date: string | null; day: number | null }> = [];
  for (let index = 0; index < lead; index += 1) cells.push({ date: null, day: null });
  for (let day = 1; day <= count; day += 1) {
    const date = `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    cells.push({ date, day });
  }
  return cells;
}
