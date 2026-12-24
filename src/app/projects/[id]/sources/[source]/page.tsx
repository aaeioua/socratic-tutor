"use client";

import { useQuery } from "convex/react";
import { useParams } from "next/navigation";
import { api } from "../../../../../../convex/_generated/api";
import { Page } from "@/components/page";
import { Source } from "@/components/source";
import { useOpenProject } from "@/lib/use-open-project";

export default function SourcePage() {
  const { source: id } = useParams<{ source: string }>();
  const project = useOpenProject();
  const sources = useQuery(api.sources.list, project ? { project: project._id } : "skip");

  if (!sources) return null;
  const source = sources.find(({ _id }) => _id === id);
  return (
    <Page title={source?.name ?? "Not found"}>
      {source ? (
        <Source key={id} {...source} />
      ) : (
        <p className="p-6">There is no Source at this address.</p>
      )}
    </Page>
  );
}
