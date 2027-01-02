"use client";

import { useConvex, useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import { saveFile } from "@/lib/save-file";
import { fromApp } from "@/lib/stored-file";

/** Says what an Export of the Project has in it, and has the browser save one. */
export function ExportProject({ _id: project, name }: { _id: Id<"projects">; name: string }) {
  const convex = useConvex();
  const sources = useQuery(api.sources.list, { project });
  // How much of it is made, from 0 to 1, while it is.
  const [share, setShare] = useState<number>();

  async function make() {
    setShare(0);
    try {
      // Only now, because nothing else on the page needs what typesets and packs it.
      const { exportProject } = await import("@/lib/export-project");
      const { name: file, zip } = await exportProject(convex, { _id: project, name }, photoAt, setShare);
      saveFile(file, zip);
    } finally {
      setShare(undefined);
    }
  }

  return (
    <section className="mt-10 border-t pt-6">
      <h2 className="mb-2 font-semibold">Export</h2>
      <div className="mb-4 space-y-2 text-muted-foreground">
        <p>
          One zip with your work in this project, which you can read without the app: your threads with their photos, where you
          stand on each concept with the answers behind it, and the log and the concept map as data.
        </p>
        <p>
          It can&apos;t be loaded back in. For that, there are{" "}
          <Link href="/settings/backups" className="underline">
            backups
          </Link>
          .
        </p>
        {sources && sources.length > 0 && (
          <>
            <p>Your books and other sources are left out. You can download each on its own page:</p>
            <ul aria-label="Left out" className="list-disc pl-5">
              {sources.map(({ _id, name }) => (
                <li key={_id}>
                  <Link href={`/projects/${project}/sources/${_id}`} className="underline">
                    {name}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton act={make} otherwise="The export couldn't be made. Try again.">
          Export project
        </ActionButton>
        <p role="status" className="text-sm text-muted-foreground">
          {share !== undefined && `Making the export: ${Math.floor(share * 100)}%`}
        </p>
      </div>
    </section>
  );
}

async function photoAt(address: string) {
  const answer = await fetch(fromApp("photo", address));
  if (!answer.ok) throw new Error(`A photo was answered with ${answer.status}.`);
  return new Uint8Array(await answer.arrayBuffer());
}
