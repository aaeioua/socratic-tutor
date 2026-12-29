"use client";

import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { InstructionsBox } from "@/components/instructions-box";
import { Page } from "@/components/page";
import { TeachingSettings } from "@/components/teaching-settings";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useOpenProject } from "@/lib/use-open-project";

export default function InstructionsPage() {
  const project = useOpenProject();

  return <Page title="Instructions">{project && <BothTexts key={project._id} {...project} />}</Page>;
}

function BothTexts({ _id: project, name }: { _id: Id<"projects">; name: string }) {
  const written = useQuery(api.instructions.get, { project });
  const settings = useQuery(api.teachingSettings.get, { project });

  if (!written || !settings) return null;
  // Both stay on the page, so that a text that isn't saved yet outlives a look at the other.
  const tab = "data-[state=inactive]:hidden";
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <Tabs defaultValue="project" className="mx-auto w-full max-w-xl gap-6 px-6 py-10 max-md:px-4 max-md:py-6">
        <TabsList className="max-w-full">
          <TabsTrigger value="project" className="min-w-0">
            <span className="truncate">{name}</span>
          </TabsTrigger>
          <TabsTrigger value="every" className="shrink-0">
            Every project
          </TabsTrigger>
        </TabsList>
        <TabsContent value="project" forceMount className={tab}>
          <InstructionsBox project={project} written={written.project}>
            Only for this project, added to what you wrote for every project. Where the two clash, this one wins.
          </InstructionsBox>
          <TeachingSettings project={project} settings={settings} />
        </TabsContent>
        <TabsContent value="every" forceMount className={tab}>
          <InstructionsBox written={written.everyProject}>
            For every project. Where it clashes with what a project says, the project wins.
          </InstructionsBox>
          <TeachingSettings settings={settings} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
