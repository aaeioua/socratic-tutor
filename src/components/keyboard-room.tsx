"use client";

import { useEffect } from "react";

// Lower than any keyboard, and higher than the bars of a browser that come and go.
const LEAST_KEYBOARD = 120;

/**
 * Keeps the app above the keyboard in browsers that lay it over the page, such as Safari.
 * The others make the page itself lower, as the layout's `viewport` asks.
 */
export function KeyboardRoom() {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement;
    let wasUp = false;
    const fit = () => {
      // As if not zoomed in, which also makes less of the page visible.
      const height = view.height * view.scale;
      const isUp = root.clientHeight - height > LEAST_KEYBOARD;
      if (isUp) root.style.setProperty("--app-height", `${height}px`);
      else root.style.removeProperty("--app-height");
      // The browser has moved the page up to show the box, which now has room.
      if (isUp && view.scale === 1) window.scrollTo(0, 0);
      if (isUp && !wasUp) document.activeElement?.scrollIntoView({ block: "nearest" });
      wasUp = isUp;
    };
    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    return () => {
      view.removeEventListener("resize", fit);
      view.removeEventListener("scroll", fit);
    };
  }, []);
  return null;
}
