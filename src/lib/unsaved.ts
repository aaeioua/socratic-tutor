import type { ConvexReactClient } from "convex/react";

/** How many calls that lose nothing haven't been answered. */
let harmlessCalls = 0;

/** For a call that leaving loses nothing of: one that only reads, or one that the app makes again on the next page. */
export async function nothingToLose<T>(call: Promise<T>) {
  harmlessCalls++;
  try {
    return await call;
  } finally {
    harmlessCalls--;
  }
}

/**
 * Has the browser ask before the Learner leaves with something of theirs not yet
 * saved. In place of Convex's own, which asks about every call.
 */
export function askBeforeLeaving(client: ConvexReactClient) {
  const ask = (event: BeforeUnloadEvent) => {
    const { inflightMutations, inflightActions } = client.connectionState();
    if (inflightMutations + inflightActions > harmlessCalls) event.preventDefault();
  };
  addEventListener("beforeunload", ask);
  return () => removeEventListener("beforeunload", ask);
}
