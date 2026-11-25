import { Navigate, createFileRoute } from "@tanstack/react-router";

// An older copied thread link path. It opens the thread.
export const Route = createFileRoute("/threads/$environmentId/$threadId")({
  component: function ThreadLinkRedirect() {
    const params = Route.useParams();
    return <Navigate to="/$environmentId/$threadId" params={params} search replace />;
  },
});
