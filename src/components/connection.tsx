"use client";

import { ConvexProviderWithAuth, ConvexReactClient, useConvexAuth } from "convex/react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { fieldsOf } from "../../convex/checks";
import { Button } from "@/components/ui/button";
import { askBeforeLeaving, loadReplaced } from "@/lib/unsaved";

/** Holds the live connection, and shows its children once it is signed in. */
export function Connection({ children }: { children: ReactNode }) {
  const [client, setClient] = useState<ConvexReactClient>();

  useEffect(() => {
    // Through the app, at whatever address the Learner opened.
    const opened = new ConvexReactClient(`${location.origin}/convex`, { unsavedChangesWarning: false });
    const stopAsking = askBeforeLeaving(opened);
    // oxlint-disable-next-line react/set-state-in-effect -- It has to be opened and closed by the same effect.
    setClient(opened);
    // A sign-in that ends takes the live connection along. This finds out at once, not with the next token.
    const unsubscribe = opened.subscribeToConnectionState(({ isWebSocketConnected, hasEverConnected }) => {
      if (hasEverConnected && !isWebSocketConnected) void askForToken();
    });
    return () => {
      unsubscribe();
      stopAsking();
      void opened.close();
    };
  }, []);

  if (!client) return <Connecting />;
  return (
    <ConvexProviderWithAuth client={client} useAuth={useAuth}>
      <SignedIn>{children}</SignedIn>
    </ConvexProviderWithAuth>
  );
}

function SignedIn({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();

  if (isLoading) return <Connecting />;
  if (!isAuthenticated) {
    return (
      <div className="grid h-dvh place-content-center justify-items-center gap-4 p-6">
        <p>The app couldn&apos;t sign you in.</p>
        <Button onClick={() => location.reload()}>Try again</Button>
      </div>
    );
  }
  return children;
}

function Connecting() {
  return (
    <p className="grid h-dvh place-content-center text-muted-foreground" role="status">
      Connecting…
    </p>
  );
}

const auth = { isLoading: false, isAuthenticated: true, fetchAccessToken };
const useAuth = () => auth;

/** Convex's client asks for a new token shortly before the old one ends. */
async function fetchAccessToken() {
  for (;;) {
    const token = await askForToken();
    if (token !== undefined) return token;
    await new Promise((resolve) => void setTimeout(resolve, 1000));
  }
}

/** What the app said of the last restore when this page first asked. */
let lastRestoreSeen: string | undefined;

/** Returns undefined while the app is restarting. Taking that for an answer would sign the Learner out. */
async function askForToken() {
  try {
    const response = await fetch("/auth/token");
    const lastRestore = response.headers.get("X-Last-Restore") ?? "";
    lastRestoreSeen ??= lastRestore;
    // A Backup is being restored, or was while this device slept.
    const isReplaced = response.status === 410 || (lastRestore !== "" && lastRestore !== lastRestoreSeen);
    if (isReplaced) loadReplaced();
    // The sign-in has ended. The app shows the password page at this address, and leads back to it.
    if (response.status === 401) location.reload();
    if (isReplaced || response.status === 401) {
      // Until this page is gone, so that nothing asks again.
      return await new Promise<never>(() => {});
    }
    const { token } = response.ok ? fieldsOf(await response.json()) : {};
    return typeof token === "string" ? token : undefined;
  } catch {
    return undefined;
  }
}
