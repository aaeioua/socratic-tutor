"use client";

import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { api } from "../../../../../../convex/_generated/api";
import { Page } from "@/components/page";
import { FileDrop } from "@/components/file-drop";
import { useOpenProject } from "@/lib/use-open-project";

export default function AddSourcePage() {
  const router = useRouter();
  const project = useOpenProject();
  const add = useMutation(api.sources.add);

  if (!project) return null;
  return (
    <Page title="Add a Source">
      <div className="mx-auto w-full max-w-xl px-6 py-10 max-md:px-4 max-md:py-6">
        <FileDrop
          onSent={async (sent) => {
            const source = await add({ project: project._id, ...sent });
            router.push(`/projects/${project._id}/sources/${source}`);
          }}
        />
      </div>
    </Page>
  );
}
