import { Link, createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/line")({
  component: LinePage,
});

function LinePage() {
  return (
    <main className="h-full overflow-auto">
      <div className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6">
        <header>
          <h1 className="font-serif text-3xl">示例线路</h1>
          <p className="mt-2 text-sm text-pretty text-muted">干线连接线工程 A 的示意桩号，用来从地图位置回到审查意见。不是测绘底图，也没有接天地图。</p>
        </header>
        <div className="overflow-hidden rounded-xl border border-line bg-surface p-4">
          <svg viewBox="0 0 720 220" className="w-full" role="img" aria-label="干线连接线示意">
            <rect width="720" height="220" className="fill-paper" />
            <path d="M40 140 C 180 140, 220 70, 360 70 S 540 150, 680 110" fill="none" className="stroke-navy" strokeWidth="8" strokeLinecap="round" />
            <circle cx="40" cy="140" r="6" className="fill-navy" />
            <text x="28" y="168" className="fill-muted" fontSize="13">K0+000</text>
            <circle cx="250" cy="92" r="8" className="fill-brass" />
            <text x="196" y="48" className="fill-ink" fontSize="14">K1+340 涵洞</text>
            <circle cx="680" cy="110" r="6" className="fill-navy" />
            <text x="620" y="96" className="fill-muted" fontSize="13">K2+400</text>
          </svg>
        </div>
        <Link
          to="/projects/$projectId"
          params={{ projectId: "gla" }}
          search={{ q: "", view: "list", phase: "", sel: "", tab: "reviews", review: "rv-1", comment: "" }}
          className="inline-flex min-h-11 items-center text-sm text-navy"
        >
          打开 K1+340 涵洞调整复核
        </Link>
      </div>
    </main>
  );
}
