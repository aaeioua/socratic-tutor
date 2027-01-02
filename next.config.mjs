// Not in TypeScript, because Next.js would need its compiler for that on each start, and the image goes without.
/** @type {import("next").NextConfig} */
export default {
  poweredByHeader: false,
  // `npm run check` does this, with the project's own compiler.
  typescript: { ignoreBuildErrors: true },
};
