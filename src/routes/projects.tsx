import { Outlet, createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/projects")({
  validateSearch: (search: Record<string, unknown>) => ({
    q: typeof search.q === "string" ? search.q : "",
    view: search.view === "board" || search.view === "cards" ? search.view : "list",
    phase: typeof search.phase === "string" ? search.phase : "",
    sel: typeof search.sel === "string" ? search.sel : "",
  }),
  component: () => <Outlet />,
});
