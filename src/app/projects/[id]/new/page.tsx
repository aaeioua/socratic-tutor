"use client";

import { NewThread } from "@/components/new-thread";
import { useOpenProject } from "@/lib/use-open-project";

export default function NewThreadPage() {
  const project = useOpenProject();
  return project && <NewThread project={project._id} />;
}
