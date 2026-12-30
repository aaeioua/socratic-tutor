"use client";

import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { MessageBox } from "@/components/message-box";
import { ReviewOffer } from "@/components/review";

export function NewThread({ project }: { project: Id<"projects"> }) {
  const router = useRouter();
  const start = useMutation(api.threads.start);

  return (
    <>
      <ReviewOffer project={project} />
      <div className="grid flex-1 place-items-center p-6 text-muted-foreground">
        <p>Write a message to start a thread.</p>
      </div>
      <MessageBox
        project={project}
        onSend={async (text, photos) => {
          router.push(`/projects/${project}/threads/${await start({ project, text, photos })}`);
        }}
      />
    </>
  );
}
