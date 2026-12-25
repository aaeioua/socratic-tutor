import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * The page policy: a page can load nothing from outside the app, and send
 * nothing out of it. Next.js reads the nonce from the request's copy of the
 * policy and puts it on its own scripts, so pages must be rendered on request.
 */
export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const policy = [
    "default-src 'none'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  // For the layout's own script.
  headers.set("x-nonce", nonce);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  // The policy doesn't stop a browser from looking up the name in a link.
  response.headers.set("X-DNS-Prefetch-Control", "off");
  return response;
}
