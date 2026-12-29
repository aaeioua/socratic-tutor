"use client";

import { useQuery } from "convex/react";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "../../../../../../convex/_generated/api";
import { closeLayers } from "@/components/back-closes";
import { Page } from "@/components/page";
import { Source } from "@/components/source";
import { useOpenProject } from "@/lib/use-open-project";

/** A Source. Once it is removed, also from another window, the Project opens in its place. */
export default function SourcePage() {
  const { source: id } = useParams<{ source: string }>();
  const router = useRouter();
  const project = useOpenProject();
  const sources = useQuery(api.sources.list, project ? { project: project._id } : "skip");

  const source = sources?.find(({ _id }) => _id === id);
  const [seen, setSeen] = useState<string>();
  if (source && seen !== id) setSeen(id);
  const wasRemoved = sources !== undefined && !source && seen === id;
  const projectId = project?._id;

  useEffect(() => {
    if (wasRemoved && projectId) void closeLayers().then(() => router.replace(`/projects/${projectId}`));
  }, [router, wasRemoved, projectId]);

  if (!sources || wasRemoved) return null;
  return (
    <Page title={source?.name ?? "Not found"}>
      {source ? (
        <Source key={id} {...source} />
      ) : (
        <p className="p-6">There is no source at this address.</p>
      )}
    </Page>
  );
}
