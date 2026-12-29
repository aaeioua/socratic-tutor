"use client";

import { useQuery } from "convex/react";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "../../../../../../convex/_generated/api";
import { closeLayers } from "@/components/back-closes";
import { Thread } from "@/components/thread";
import { useOpenProject } from "@/lib/use-open-project";

/** The Thread in the page's address. If it is deleted, here or in another tab, the Project opens instead. */
export default function ThreadPage() {
  const router = useRouter();
  const { thread: id } = useParams<{ thread: string }>();
  const project = useOpenProject();
  const threads = useQuery(api.threads.list, project ? { project: project._id } : "skip");
  const thread = threads?.find(({ _id }) => _id === id);
  const [opened, setOpened] = useState<string>();
  if (thread && opened !== id) setOpened(id);
  const deletedFrom = project && threads && !thread && opened === id ? project._id : undefined;

  useEffect(() => {
    if (deletedFrom) void closeLayers().then(() => router.replace(`/projects/${deletedFrom}`));
  }, [router, deletedFrom]);

  if (!project || !threads || deletedFrom) return null;
  if (!thread) return <p className="p-6">There is no thread at this address.</p>;
  return <Thread key={id} id={thread._id} project={project._id} />;
}
