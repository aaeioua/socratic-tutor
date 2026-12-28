"use node";

/**
 * Fetches from the web without reaching the home network, whatever an address says or leads to. A name is looked up
 * once for each connection, and the connection goes to the address that was checked. The request holds only what
 * any other would: nothing about the Learner or this install.
 */
import ipaddr from "ipaddr.js";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { pipeline } from "node:stream";
import zlib from "node:zlib";
import { sure } from "./checks";
import { webUrl } from "./savedCopy";

const MAX_REDIRECTS = 5;
export const MAX_BYTES = 20_000_000;
const LONGEST_SILENCE_MS = 15_000;
// Some sites send more than Node takes unless told otherwise.
const MAX_HEADER_BYTES = 64 * 1024;
// Addresses of the internet. The rest of IPv6 is for other uses, or holds an older address in it.
const PUBLIC_IPV6 = ipaddr.IPv6.parseCIDR("2000::/3");

const PRIVATE = "This address leads into your home network or to this computer, where the app fetches nothing.";

/** Why nothing was fetched, in words for the Learner. */
export class NotFetched extends Error {}

export type Fetched = { url: URL; status: number; headers: http.IncomingHttpHeaders; body: Buffer };

type Limits = {
  /** What is asked for, as in the header. */
  accept: string;
  mostBytes?: number;
  signal?: AbortSignal;
};

/** Gets what is at an address, wherever that redirects to. */
export async function fetchPublic(address: string, limits: Limits): Promise<Fetched> {
  let url = webAddress(address);
  for (let redirects = 0; ; redirects++) {
    const answer = await get(url, limits);
    if ("body" in answer) return answer;
    if (redirects === MAX_REDIRECTS) {
      throw new NotFetched(`This address leads on to another one more than ${MAX_REDIRECTS} times, so the app gave up.`);
    }
    url = webAddress(answer.location, url);
  }
}

function webAddress(address: string, base?: URL) {
  const url = webUrl(address, base);
  if (!url) {
    throw new NotFetched("The app can only fetch addresses that begin with http:// or https://.");
  }
  // They would be sent along.
  url.username = "";
  url.password = "";
  url.hash = "";
  return url;
}

/** One request, and all of its answer, or where it leads on to. */
async function get(url: URL, { accept, mostBytes = MAX_BYTES, signal }: Limits): Promise<Fetched | { location: string }> {
  const host = url.hostname.replaceAll(/^\[|\]$/g, "");
  // Node looks nothing up for one of these. Every way of writing it is the usual one by now.
  if (net.isIP(host) && !isPublic(host)) throw new NotFetched(PRIVATE);
  const silence = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const heard = () => {
    clearTimeout(timer);
    timer = setTimeout(() => silence.abort(), LONGEST_SILENCE_MS);
  };
  heard();
  try {
    const options = {
      agent: false,
      lookup: lookUpPublic,
      maxHeaderSize: MAX_HEADER_BYTES,
      signal: AbortSignal.any([silence.signal, ...(signal ? [signal] : [])]),
      headers: { "User-Agent": "Mozilla/5.0", Accept: accept, "Accept-Encoding": "gzip, deflate, br" },
    };
    const answer = await new Promise<http.IncomingMessage>((resolve, reject) => {
      (url.protocol === "https:" ? https : http).get(url, options, resolve).on("error", reject);
    });
    heard();
    const { statusCode: status = 0, headers } = answer;
    if (status >= 300 && status < 400 && headers.location) {
      answer.destroy();
      return { location: headers.location };
    }
    const parts: Buffer[] = [];
    let length = 0;
    // Counted as unpacked, because a small answer can unpack to any size.
    for await (const part of unpacked(answer)) {
      heard();
      length += part.length;
      if (length > mostBytes) throw new NotFetched("This page is larger than 20 MB, which is more than the app takes.");
      parts.push(part);
    }
    return { url, status, headers, body: Buffer.concat(parts) };
  } catch (error) {
    if (error instanceof NotFetched) throw error;
    if (silence.signal.aborted) throw new NotFetched("The site didn't answer for 15 seconds. Try again later.");
    console.error("A page couldn't be fetched:", error);
    const isUnknown = error instanceof Error && "code" in error && error.code === "ENOTFOUND";
    throw new NotFetched(
      isUnknown
        ? "There is no site at this address. Check it for a typing mistake, and that this computer is on the internet."
        : "The site couldn't be reached. Check the address, and that this computer is on the internet.",
    );
  } finally {
    clearTimeout(timer);
  }
}

function unpacked(answer: http.IncomingMessage): AsyncIterable<Buffer> {
  const encoding = answer.headers["content-encoding"]?.trim().toLowerCase();
  const unpack =
    encoding === "br" ? zlib.createBrotliDecompress() : /^(?:x-)?gzip$|^deflate$/.test(encoding ?? "") ? zlib.createUnzip() : undefined;
  // An error in the answer ends the unpacking, which passes it on.
  return unpack ? pipeline(answer, unpack, () => undefined) : answer;
}

/** Looks a name up as Node does, but refuses it if any of its addresses isn't public. */
const lookUpPublic: net.LookupFunction = (name, options, done) => {
  dns.lookup(name, { ...options, all: true }, (error, found) => {
    if (error) return done(error, []);
    if (!found.every(({ address }) => isPublic(address))) return done(new NotFetched(PRIVATE), []);
    if (options.all) done(null, found);
    else done(null, sure(found[0]).address, sure(found[0]).family);
  });
};

function isPublic(address: string) {
  // Without the zone that a local one can end with. Takes an IPv4 address out of an IPv6 one.
  const parsed = ipaddr.process(address.replace(/%.*$/, ""));
  if (parsed.range() !== "unicast") return false;
  return parsed instanceof ipaddr.IPv4 || parsed.match(PUBLIC_IPV6);
}
