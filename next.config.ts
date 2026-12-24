import type { NextConfig } from "next";

export default {
  poweredByHeader: false,
  // `npm run check` does this, with the project's own compiler.
  typescript: { ignoreBuildErrors: true },
} satisfies NextConfig;
