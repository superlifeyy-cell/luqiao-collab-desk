import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import { BookMarked, CalendarDays, FolderKanban, LayoutDashboard, Map, NotebookPen, Settings, Users } from "lucide-react";
import { clsx } from "clsx";
import type { ReactNode } from "react";
import { setSession } from "@/lib/collab/api";
import type { Session } from "@/lib/collab/types";

const NAV = [
  { to: "/", label: "工作台", icon: LayoutDashboard, exact: true },
  { to: "/projects", label: "项目", icon: FolderKanban, exact: false },
  { to: "/todos", label: "待办", icon: CalendarDays, exact: false },
  { to: "/library", label: "资料库", icon: BookMarked, exact: false },
  { to: "/knowledge", label: "知识库", icon: NotebookPen, exact: false },
  { to: "/contacts", label: "通讯录", icon: Users, exact: false },
  { to: "/line", label: "线路", icon: Map, exact: false },
  { to: "/settings", label: "设置", icon: Settings, exact: false },
] as const;

export function AppShell({ session, children }: { session: Session; children: ReactNode }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const router = useRouter();

  return (
    <div className="app-shell flex h-dvh flex-col bg-paper text-ink md:flex-row">
      <aside className="flex shrink-0 flex-col border-b border-line bg-surface text-ink md:w-52 md:border-r md:border-b-0">
        <div className="flex items-center gap-3 px-3 py-2 md:px-4 md:py-4">
          <BridgeMark />
          <div className="min-w-0 flex-1">
            <div className="text-base leading-tight font-semibold">路桥工程协作台</div>
            <div className="hidden text-xs text-muted md:block">项目画布</div>
          </div>
          <label className="sr-only" htmlFor="actor-mobile">
            演示身份
          </label>
          <select
            id="actor-mobile"
            className="min-h-11 max-w-40 rounded-lg border border-line bg-surface px-2 text-sm md:hidden"
            value={session.actor.id}
            onChange={async (event) => {
              await setSession({ data: { actorId: event.target.value } });
              await router.invalidate();
            }}
          >
            {session.actors.map((actor) => (
              <option key={actor.id} value={actor.id}>
                {actor.name}
              </option>
            ))}
          </select>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:overflow-visible md:px-3">
          {NAV.map((item) => {
            const active = item.exact ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`);
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={clsx(
                  "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-3 text-sm",
                  active ? "bg-navy text-on-navy" : "text-ink hover:bg-paper",
                )}
              >
                <Icon className="size-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto hidden px-3 py-4 md:block">
          <div className="mb-2 text-xs text-muted">演示身份</div>
          <div className="mb-1 text-sm font-medium">{session.actor.name}</div>
          <div className="mb-2 text-xs text-muted">{session.actor.title}</div>
          <select
            aria-label="切换演示身份"
            className="min-h-11 w-full rounded-lg border border-line bg-paper px-2 text-sm text-ink"
            value={session.actor.id}
            onChange={async (event) => {
              await setSession({ data: { actorId: event.target.value } });
              await router.invalidate();
            }}
          >
            {session.actors.map((actor) => (
              <option key={actor.id} value={actor.id}>
                {actor.name} · {actor.title}
              </option>
            ))}
          </select>
        </div>
      </aside>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{children}</div>
    </div>
  );
}

function BridgeMark() {
  return (
    <svg viewBox="0 0 32 32" className="size-9 shrink-0" aria-hidden="true">
      <rect width="32" height="32" rx="8" className="fill-navy" />
      <path d="M5 23h22" className="stroke-brass" strokeWidth="1.4" />
      <path d="M7 23v-4c0-5 4.2-9 9-9s9 4 9 9v4" fill="none" className="stroke-on-navy" strokeWidth="1.6" />
      <path d="M16 10v13" className="stroke-brass" strokeWidth="1.2" />
    </svg>
  );
}
