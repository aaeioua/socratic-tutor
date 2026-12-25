"use client";

import { ConvexProviderWithAuth, ConvexReactClient, useConvexAuth } from "convex/react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { fieldsOf } from "../../convex/checks";
import { Button } from "@/components/ui/button";

/** Holds the live connection, and shows its children once it is signed in. */
export function Connection({ children }: { children: ReactNode }) {
  const [client, setClient] = useState<ConvexReactClient>();

  useEffect(() => {
    // Through the app, at whatever address the Learner opened.
    const opened = new ConvexReactClient(`${location.origin}/convex`);
    // oxlint-disable-next-line react/set-state-in-effect -- It has to be opened and closed by the same effect.
    setClient(opened);
    return () => void opened.close();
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
    try {
      const response = await fetch("/auth/token");
      const { token } = response.ok ? fieldsOf(await response.json()) : {};
      if (typeof token === "string") return token;
    } catch {
      // The app is restarting. Giving up would sign the Learner out.
    }
    await new Promise((resolve) => void setTimeout(resolve, 1000));
  }
}
