import { createFileRoute } from "@tanstack/react-router";
import { MeridianWorkspace } from "@/components/meridian-workspace";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "AEGIS OS | Advisory workspace" },
      { name: "description", content: "A composed workspace for education advisory teams." },
      { property: "og:title", content: "AEGIS OS | Advisory workspace" },
      { property: "og:description", content: "A composed workspace for education advisory teams." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: MeridianWorkspace,
});
