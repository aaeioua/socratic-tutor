import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AccessNotice } from "@/components/access-notice";
import { Connection } from "@/components/connection";
import { LeftColumn } from "@/components/left-column";
import "./globals.css";

// The page policy needs a new nonce for each page, so none is built ahead.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Socratic Tutor" };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Connection>
          <div className="flex h-dvh flex-col">
            <AccessNotice />
            <div className="flex min-h-0 flex-1">
              <aside className="hidden w-64 shrink-0 overflow-y-auto border-r bg-muted wide:block">
                <LeftColumn />
              </aside>
              {children}
            </div>
          </div>
        </Connection>
      </body>
    </html>
  );
}
