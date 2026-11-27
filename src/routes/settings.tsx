import { Link, createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, controlClass } from "@/components/ui";
import { addStage, getSession, listStages, setNas, setSession } from "@/lib/collab/api";

export const Route = createFileRoute("/settings")({
  loader: async () => {
    const [session, stages] = await Promise.all([getSession(), listStages()]);
    return { session, stages };
  },
  component: SettingsPage,
});

function SettingsPage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const [stage, setStage] = useState("");
  return (
    <main className="h-full overflow-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6">
        <header>
          <h1 className="font-serif text-3xl">设置</h1>
          <p className="mt-2 text-sm text-pretty text-muted">
            样机用演示身份区分项目成员、审查人员和无权访问。正式环境应改接院内账号，不把这四个名字当作登录系统。
          </p>
        </header>
        <section className="grid gap-3 sm:grid-cols-2">
          {data.session.actors.map((actor) => (
            <button
              key={actor.id}
              type="button"
              onClick={async () => {
                await setSession({ data: { actorId: actor.id } });
                toast.success(`已切换为${actor.name}`);
                await router.invalidate();
              }}
              className="rounded-xl border border-line bg-surface p-4 text-left"
            >
              <div className="text-xs text-brass">{actor.title}</div>
              <div className="mt-1 text-lg font-medium">{actor.name}</div>
              <div className="text-sm text-muted">{actor.id === data.session.actor.id ? "当前身份" : "点击切换"}</div>
            </button>
          ))}
        </section>
        <section className="rounded-xl border border-line bg-surface p-4 text-sm">
          <h2 className="font-medium">审查阶段</h2>
          <p className="mt-2 text-muted">登记审查时从这里选。名称按单位习惯加，例如局审、市审。</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {data.stages.map((name) => (
              <li key={name} className="rounded-lg bg-paper px-3 py-2">
                {name}
              </li>
            ))}
          </ul>
          {data.session.actor.role === "admin" ? (
            <form
              className="mt-3 flex flex-wrap items-end gap-2"
              onSubmit={async (event) => {
                event.preventDefault();
                try {
                  await addStage({ data: { name: stage } });
                  setStage("");
                  toast.success("已增加审查阶段");
                  await router.invalidate();
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : "没有保存");
                }
              }}
            >
              <Field label="新阶段">
                <input className={controlClass} value={stage} onChange={(event) => setStage(event.target.value)} placeholder="例如 院审" />
              </Field>
              <Button type="submit" variant="primary">
                增加
              </Button>
            </form>
          ) : (
            <p className="mt-3 text-muted">增加阶段只有管理员林管可以做。</p>
          )}
        </section>
        <section className="rounded-xl border border-line bg-surface p-4 text-sm">
          <h2 className="font-medium">样例目录</h2>
          <p className="mt-2 text-muted">根目录为样例工程。干线连接线对成员和审查人员开放，支线立交只给管理员，用来核对越权。</p>
          <p className="mt-2 text-muted">预览里的修改会留下来。接入院内库时，把项目的台账编号和目录换成正式主键与挂载位置。</p>
          {data.session.actor.role === "admin" ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="brass"
                onClick={async () => {
                  try {
                    await setNas({ data: { offline: true } });
                    toast.success("已模拟目录断开");
                    await router.invalidate();
                  } catch (error) {
                    toast.error(error instanceof Error ? error.message : "没有切换");
                  }
                }}
              >
                模拟目录断开
              </Button>
              <Button
                variant="primary"
                onClick={async () => {
                  try {
                    await setNas({ data: { offline: false } });
                    toast.success("目录已恢复");
                    await router.invalidate();
                  } catch (error) {
                    toast.error(error instanceof Error ? error.message : "没有切换");
                  }
                }}
              >
                恢复目录
              </Button>
            </div>
          ) : (
            <p className="mt-3 text-muted">目录通断只有管理员林管可以切换。</p>
          )}
        </section>
        <Link to="/guide" className="text-sm text-navy">
          查看页面对照和验收说明
        </Link>
      </div>
    </main>
  );
}