"use client";

import { PanelRight } from "lucide-react";
import Link from "next/link";
import { useRouter, useSelectedLayoutSegment } from "next/navigation";
import { type ReactNode, useState } from "react";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Page } from "@/components/page";
import { RightPanel } from "@/components/right-panel";
import { Button } from "@/components/ui/button";
import { OpenBookProvider, usePlace } from "@/lib/reader";
import { useOpenProject } from "@/lib/use-open-project";

/**
 * What stays on the page while the Learner goes from one Thread to another. A
 * Source's page takes the whole width beside the left column instead.
 */
export default function ProjectLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const project = useOpenProject();
  const place = usePlace();
  const segment = useSelectedLayoutSegment();
  // Narrower than Tailwind's `md`, the panel covers the Thread, so it starts closed.
  const [panelOpen, setPanelOpen] = useState(() => window.innerWidth >= 768);

  if (project === undefined) return null;
  if (project === null) {
    return (
      <Page title="Not found">
        <p className="p-6">
          There is no Project at this address.{" "}
          <Link href="/" className="text-primary underline">
            See your Projects
          </Link>
        </p>
      </Page>
    );
  }
  if (segment === "sources") {
    const openBook = (source: Id<"sources">) => {
      place.open(source);
      setPanelOpen(true);
      router.push(`/projects/${project._id}`);
    };
    return <OpenBookProvider value={openBook}>{children}</OpenBookProvider>;
  }
  const openPanel = (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Open the book and Concepts"
      onClick={() => setPanelOpen(true)}
    >
      <PanelRight />
    </Button>
  );
  return (
    <>
      <Page title={project.name} actions={!panelOpen && openPanel}>
        {children}
      </Page>
      {panelOpen && (
        <RightPanel project={project._id} place={place} onClose={() => setPanelOpen(false)} />
      )}
    </>
  );
}
