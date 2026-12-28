"use client";

import { PanelRight } from "lucide-react";
import Link from "next/link";
import { useRouter, useSelectedLayoutSegment } from "next/navigation";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { Id } from "../../../../convex/_generated/dataModel";
import { closeLayers } from "@/components/back-closes";
import { Page } from "@/components/page";
import { RightPanel } from "@/components/right-panel";
import type { Shown } from "@/components/right-panel";
import { Button } from "@/components/ui/button";
import { isNarrow } from "@/lib/phone";
import { PanelProvider, usePlace } from "@/lib/reader";
import type { ChapterShown, Cited } from "@/lib/reader";
import { useLastThread } from "@/lib/use-last-thread";
import { useOpenProject } from "@/lib/use-open-project";

/**
 * What stays on the page while the Learner goes from one Thread to another. A
 * Source's page, the Instructions and the settings take the whole width beside the
 * left column instead.
 */
export default function ProjectLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const project = useOpenProject();
  const lastThread = useLastThread(project?._id);
  const place = usePlace();
  const segment = useSelectedLayoutSegment();
  // In a narrow window the panel covers the Thread, so it starts closed.
  const [panelOpen, setPanelOpen] = useState(() => !isNarrow());
  const [shown, setShown] = useState<Shown>({ tab: "book" });
  const [cited, setCited] = useState<Cited>();
  const [wasOpen, setWasOpen] = useState(false);
  if (project && !wasOpen) setWasOpen(true);
  const wasDeleted = project === null && wasOpen;

  useEffect(() => {
    if (wasDeleted) void closeLayers().then(() => router.replace("/"));
  }, [router, wasDeleted]);

  if (project === undefined || wasDeleted) return null;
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
  const besideThread = !["sources", "instructions", "settings"].includes(segment ?? "");
  const show = (next: Shown) => {
    setShown(next);
    setPanelOpen(true);
    if (besideThread) return;
    // Straight there: going on from the Project's own address would close the panel on a phone.
    router.push(`/projects/${project._id}${lastThread ? `/threads/${lastThread}` : ""}`);
  };
  const panel = {
    openBook: (source: Id<"sources">, page?: number) => {
      if (page === undefined) place.open(source);
      else place.turnTo(source, page);
      setCited(undefined);
      show({ ...shown, tab: "book" });
    },
    openCitation: ({ source, page, words, sentence }: Cited) => {
      place.turnTo(source, page);
      setCited({ source, page, words, sentence });
      show({ ...shown, tab: "book" });
    },
    openConcepts: (chapter?: ChapterShown) => show({ tab: "concepts", chapter }),
    openConcept: (concept: Id<"concepts">) => show({ tab: "concepts", concept }),
    openConceptFromBook: (concept: Id<"concepts">) => show({ tab: "concepts", concept, isFromBook: true }),
    closePanel: () => setPanelOpen(false),
  };
  if (!besideThread) return <PanelProvider value={panel}>{children}</PanelProvider>;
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
    <PanelProvider value={panel}>
      <Page title={project.name} actions={!panelOpen && openPanel}>
        {children}
      </Page>
      {panelOpen && (
        <RightPanel
          project={project._id}
          place={place}
          shown={shown}
          cited={cited}
          onShow={setShown}
          onClose={() => setPanelOpen(false)}
        />
      )}
    </PanelProvider>
  );
}
