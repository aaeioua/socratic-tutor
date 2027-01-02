"use client";

import { DeleteProject } from "@/components/delete-project";
import { ExportProject } from "@/components/export-project";
import { ProjectModels } from "@/components/models";
import { Page } from "@/components/page";
import { ProjectGoal } from "@/components/project-goal";
import { ProjectName } from "@/components/project-name";
import { useOpenProject } from "@/lib/use-open-project";

export default function ProjectSettingsPage() {
  const project = useOpenProject();

  if (!project) return null;
  return (
    <Page title="Project settings">
      <div className="mx-auto w-full max-w-xl flex-1 overflow-y-auto px-6 py-10 max-md:px-4 max-md:py-6">
        <ProjectName {...project} />
        <ProjectGoal key={project._id} project={project._id} />
        <ProjectModels key={`models of ${project._id}`} project={project._id} />
        <ExportProject key={`export of ${project._id}`} {...project} />
        <DeleteProject {...project} />
      </div>
    </Page>
  );
}
