"use client";

import { useQuery } from "convex/react";
import { useParams } from "next/navigation";
import { api } from "../../../../../../convex/_generated/api";
import { Thread } from "@/components/thread";
import { useOpenProject } from "@/lib/use-open-project";

export default function ThreadPage() {
  const { thread: id } = useParams<{ thread: string }>();
  const project = useOpenProject();
  const threads = useQuery(api.threads.list, project ? { project: project._id } : "skip");

  if (!threads) return null;
  const thread = threads.find(({ _id }) => _id === id);
  if (!thread) return <p className="p-6">There is no Thread at this address.</p>;
  return <Thread key={id} id={thread._id} />;
}
