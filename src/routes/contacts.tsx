import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { getContacts } from "@/lib/collab/api";

export const Route = createFileRoute("/contacts")({
  loader: () => getContacts(),
  component: ContactsPage,
});

function ContactsPage() {
  const people = Route.useLoaderData();
  return (
    <main className="h-full overflow-auto">
      <div className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6">
        <header>
          <h1 className="font-serif text-3xl">通讯录</h1>
          <p className="mt-2 text-sm text-muted">同一个人在不同项目里可以是不同角色。下面是演示联系人。</p>
        </header>
        <ul className="grid gap-3 sm:grid-cols-2">
          {people.map((person) => (
            <li key={person.id} className="rounded-xl border border-line bg-surface p-4">
              <div className="text-lg font-medium">{person.name}</div>
              <div className="text-sm text-muted">{person.org}</div>
              <button
                type="button"
                className="mt-1 min-h-11 text-sm tabular-nums text-navy"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(person.phone);
                    toast.success("已复制电话");
                  } catch {
                    toast.message(person.phone);
                  }
                }}
              >
                {person.phone || "无电话"}
              </button>
              <ul className="mt-3 space-y-1 text-sm">
                {person.roles.map((role) => (
                  <li key={role}>{role}</li>
                ))}
                {!person.roles.length ? <li className="text-muted">还没有挂到项目</li> : null}
              </ul>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
