import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { AccessCheck, AccessNotice } from "@/components/access";
import { ContinuedOn } from "@/components/continue-on";
import { ExtraUsageQuestion } from "@/components/extra-usage";
import { FirstRun } from "@/components/first-run";
import { BackButton } from "@/components/back-closes";
import { Connection } from "@/components/connection";
import { KeyboardRoom } from "@/components/keyboard-room";
import { LeftColumn } from "@/components/left-column";
import { TimeZone } from "@/components/time-zone";
import { ENGINE } from "../../server/engine";
import "./globals.css";

// The page policy needs a new nonce for each page, so none is built ahead.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Socratic Tutor" };
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // The page gets lower for the keyboard of a phone, so that the message box stays in view.
  interactiveWidget: "resizes-content",
};

// Puts the chosen theme on the page before it is drawn, and again when it changes
// here or in another tab. Without `data-theme`, the page follows the system.
const SET_THEME = `{
  const set = () => {
    let theme;
    try {
      theme = localStorage.getItem("theme");
    } catch {}
    const { dataset } = document.documentElement;
    if (theme === "light" || theme === "dark") dataset.theme = theme;
    else delete dataset.theme;
  };
  set();
  addEventListener("storage", set);
}`;

export default async function Layout({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    // The script changes it before React compares it with what the server sent.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: SET_THEME }} />
      </head>
      <body>
        <Connection>
          <TimeZone />
          <BackButton />
          <KeyboardRoom />
          <AccessCheck>
            <FirstRun engine={ENGINE}>
              <div className="flex h-(--app-height,100dvh) flex-col">
                <AccessNotice />
                <ExtraUsageQuestion />
                <ContinuedOn />
                <div className="flex min-h-0 flex-1">
                  <aside className="hidden w-64 shrink-0 overflow-y-auto border-r bg-muted wide:block">
                    <LeftColumn />
                  </aside>
                  {children}
                </div>
              </div>
            </FirstRun>
          </AccessCheck>
        </Connection>
      </body>
    </html>
  );
}
