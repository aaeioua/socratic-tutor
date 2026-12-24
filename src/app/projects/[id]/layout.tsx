"use client";

import { PanelRight } from "lucide-react";
import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { type ReactNode, useState } from "react";
import { Page } from "@/components/page";
import { RightPanel } from "@/components/right-panel";
import { Button } from "@/components/ui/button";
import { useOpenProject } from "@/lib/use-open-project";

/**
 * What stays on the page while the Learner goes from one Thread to another. A
 * Source's page takes the whole width beside the left column instead.
 */
export default function ProjectLayout({ children }: { children: ReactNode }) {
  const project = useOpenProject();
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
  if (segment === "sources") return children;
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
      {panelOpen && <RightPanel project={project._id} onClose={() => setPanelOpen(false)} />}
    </>
  );
}
