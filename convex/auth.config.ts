import type { AuthConfig } from "convex/server";

/** The app signs its tokens to match this, with "learner" as the subject. */
export const provider = {
  type: "customJwt",
  applicationID: "socratic-tutor",
  issuer: "https://socratic-tutor.internal",
  // The public key, as a data: URI. The start-up script sets it before each deploy.
  // oxlint-disable-next-line typescript/no-non-null-assertion -- The app reads this file too, without the key.
  jwks: process.env.AUTH_JWKS!,
  algorithm: "ES256",
} as const;

export default { providers: [provider] } satisfies AuthConfig;
