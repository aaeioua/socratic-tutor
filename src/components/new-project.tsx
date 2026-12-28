"use client";

import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { api } from "../../convex/_generated/api";
import { Page } from "@/components/page";
import { FileDrop } from "@/components/file-drop";

export function NewProject() {
  const router = useRouter();
  const create = useMutation(api.projects.create);

  return (
    <Page title="New Project">
      <div className="mx-auto w-full max-w-xl px-6 pt-[12vh] max-md:px-4 max-md:pt-6">
        <h2 className="text-2xl font-semibold tracking-tight">What do you want to learn?</h2>
        <p className="mt-2 mb-4 text-muted-foreground">
          Start from a book, a paper, your notes or a web page. The Project is named after it.
        </p>
        <FileDrop
          onSent={async (sent) => {
            const { project, source } = await create(sent);
            router.push(`/projects/${project}/sources/${source}`);
          }}
        />
      </div>
    </Page>
  );
}
