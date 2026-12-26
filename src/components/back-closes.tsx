"use client";

import { usePathname } from "next/navigation";
import { useEffect, useEffectEvent, useState } from "react";
import type { MouseEvent } from "react";
import { fieldsOf } from "../../convex/checks";
import { isNarrow, useNarrow } from "@/lib/phone";

// On a phone, each thing that opens over the page adds an entry with its own number
// to the browser's history. The Back button takes that entry off, which closes it.

type Layer = { id: number; close: () => void };

/** What is open over the page, the last one on top. */
const layers: Layer[] = [];

/** The number of the layer that the browser's history is at, if it is at one. */
function layerInHistory() {
  const state: unknown = history.state;
  return state ? fieldsOf(state).layer : undefined;
}

/** Stands inside what opens over the page. On a phone, Back and going to another page close it. */
export function BackCloses({ onClose }: { onClose: () => void }) {
  const path = usePathname();
  const [openedAt] = useState(path);
  const narrow = useNarrow();
  const close = useEffectEvent(onClose);

  useEffect(() => {
    if (!narrow) return;
    // Unlike a count, it can't be that of a layer from before the page was loaded again.
    const layer = { id: Math.random(), close: () => close() };
    layers.push(layer);
    history.pushState({ layer: layer.id }, "");
    return () => {
      const place = layers.indexOf(layer);
      if (place !== -1) layers.splice(place, 1);
      if (layerInHistory() === layer.id) history.back();
    };
  }, [narrow]);

  useEffect(() => {
    if (path !== openedAt && narrow) close();
  }, [path, openedAt, narrow]);

  return null;
}

/** On a phone, has a link to the page underneath only uncover it. For the `onClickCapture` of what is open over it. */
export function uncoverPage(event: MouseEvent, close: () => void) {
  if (!isNarrow() || !(event.target instanceof Element)) return;
  if (event.target.closest("a")?.pathname !== location.pathname) return;
  event.preventDefault();
  close();
}

/** Closes what the Back button has gone back from. It stands on every page. */
export function BackButton() {
  useEffect(() => {
    const arrive = () => {
      const id = layerInHistory();
      const place = layers.findIndex((layer) => layer.id === id);
      // The entry of a layer that has closed, because a link in it was followed or the page was loaded again.
      if (id !== undefined && place === -1) return history.back();
      for (const { close } of layers.splice(place + 1)) close();
    };
    arrive();
    addEventListener("popstate", arrive);
    return () => removeEventListener("popstate", arrive);
  }, []);
  return null;
}

/** Closes all that is open over the page, so that another page can take this one's place in the history. */
export async function closeLayers() {
  for (const { close } of layers) close();
  while (layerInHistory() !== undefined) {
    await new Promise((resolve) => {
      addEventListener("popstate", resolve, { once: true });
    });
  }
}
