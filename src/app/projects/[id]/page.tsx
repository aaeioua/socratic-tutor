"use client";

import { PanelRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Page } from "@/components/page";
import { RightPanel } from "@/components/right-panel";
import { Button } from "@/components/ui/button";
import { useOpenProject } from "@/lib/use-open-project";

export default function ProjectPage() {
  const project = useOpenProject();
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
        <div className="grid flex-1 place-items-center p-6 text-muted-foreground">
          <p>This Project has no Threads yet.</p>
        </div>
      </Page>
      {panelOpen && <RightPanel onClose={() => setPanelOpen(false)} />}
    </>
  );
}
