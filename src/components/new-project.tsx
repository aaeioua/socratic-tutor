"use client";

import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { api } from "../../convex/_generated/api";
import { Page } from "@/components/page";
import { ActionButton } from "@/components/action-button";
import { FileDrop } from "@/components/file-drop";
import { GoalBox } from "@/components/goal-box";

export function NewProject() {
  const router = useRouter();
  const create = useMutation(api.projects.create);
  const start = useMutation(api.goals.start);
  const [goal, setGoal] = useState("");
  const heading = useId();

  return (
    <Page title="New Project">
      <div className="mx-auto w-full max-w-xl px-6 pt-[12vh] max-md:px-4 max-md:pt-6">
        <h2 id={heading} className="mb-4 text-2xl font-semibold tracking-tight">
          What do you want to learn?
        </h2>
        <GoalBox aria-labelledby={heading} value={goal} onChange={(event) => setGoal(event.target.value)} />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <ActionButton
            disabled={goal.trim() === ""}
            act={async () => {
              const { project, thread } = await start({ goal });
              router.push(`/projects/${project}/threads/${thread}`);
            }}
            otherwise="The Project couldn't be started. Try again."
          >
            Start from this
          </ActionButton>
          <p className="text-sm text-muted-foreground">Drafts a Concept Map in about a minute. You can add a book later.</p>
        </div>
        <p className="mt-8 mb-4 text-muted-foreground">
          Or start from a book, a paper, your notes or a web page. The Project is named after it.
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
