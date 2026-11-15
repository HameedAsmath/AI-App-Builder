import { Suspense } from "react";

import { ProjectView } from "./project-view";

export default function ProjectPage() {
  return (
    <Suspense fallback={<p className="p-8">Loading…</p>}>
      <ProjectView />
    </Suspense>
  );
}
