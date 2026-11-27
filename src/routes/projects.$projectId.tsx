import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ProjectScreen } from "@/components/project-screen";
import { getProject } from "@/lib/collab/api";

export const Route = createFileRoute("/projects/$projectId")({
  validateSearch: (search: Record<string, unknown>) => ({
    tab: search.tab === "files" || search.tab === "versions" || search.tab === "reviews" ? search.tab : "map",
    review: typeof search.review === "string" ? search.review : "",
    comment: typeof search.comment === "string" ? search.comment : "",
  }),
  loader: ({ params }) => getProject({ data: { projectId: params.projectId } }),
  component: ProjectRoute,
});

function ProjectRoute() {
  const bundle = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/projects/$projectId" });
  const tab = search.tab === "files" || search.tab === "versions" || search.tab === "reviews" ? search.tab : "map";
  return (
    <ProjectScreen
      bundle={bundle}
      tab={tab}
      reviewId={search.review}
      commentId={search.comment}
      onTab={(next, review) => {
        const nextReview = review ?? search.review;
        void navigate({
          search: {
            ...search,
            tab: next,
            review: nextReview,
            comment: review && review !== search.review ? "" : search.comment,
          },
        });
      }}
    />
  );
}
