import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { AccessCheck, AccessNotice } from "@/components/access";
import { Connection } from "@/components/connection";
import { LeftColumn } from "@/components/left-column";
import { TimeZone } from "@/components/time-zone";
import "./globals.css";

// The page policy needs a new nonce for each page, so none is built ahead.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Socratic Tutor" };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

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
          <AccessCheck>
            <div className="flex h-dvh flex-col">
              <AccessNotice />
              <div className="flex min-h-0 flex-1">
                <aside className="hidden w-64 shrink-0 overflow-y-auto border-r bg-muted wide:block">
                  <LeftColumn />
                </aside>
                {children}
              </div>
            </div>
          </AccessCheck>
        </Connection>
      </body>
    </html>
  );
}
