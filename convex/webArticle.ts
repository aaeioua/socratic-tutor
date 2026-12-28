"use node";

/** Makes the saved copy of a web page: its article, with the pictures in the file itself, so that one file is all of it. */
import { Defuddle } from "defuddle/node";
import { parseHTML } from "linkedom";
import { sure } from "./checks";
import { copyMarkdown } from "./copyMarkdown";
import { pictureAddress, sectionsOf } from "./copyBlocks";
import type { Pictures } from "./copyBlocks";
import { piecesFrom } from "./pieces";
import type { Piece } from "./pieces";
import { fetchPublic, MAX_BYTES, NotFetched } from "./webFetch";
import type { Fetched } from "./webFetch";
import { prepareMaths } from "./webMaths";

const AS_PDF = "If you can read it in your browser, print it there as a PDF, then add that.";
// Fewer letters are a message such as "Turn on JavaScript", or a line above a form.
const FEWEST_LETTERS = 200;
// About two textbooks, as for a text file.
const MOST_LETTERS = 2_000_000;
// This many take the app about ten seconds and 1 GB of memory. A long article on Wikipedia has 4000.
const MOST_ELEMENTS = 100_000;
const TOO_LONG = "This page is too long for the app. Print the part that you want to learn from as a PDF, then add that.";
// A page that asks for a password and says little else is there for that.
const FEWEST_BESIDE_LOGIN = 1500;

const PICTURE_TYPES = /^image\/(?:png|jpeg|gif|webp|avif|svg\+xml)$/;
// Of all pictures together, counted as they come.
const MAX_PICTURE_BYTES = MAX_BYTES;
const MAX_PICTURES = 300;
const PICTURES_AT_ONCE = 6;
// Those that take longer together are left out, so that the Learner can begin.
const PICTURES_TIME_MS = 60_000;

// Whoever opens the downloaded file is as safe as in the app: it runs and loads nothing.
const POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'";
const STYLE =
  "body{max-width:45rem;margin:2rem auto;padding:0 1rem;font:1.05rem/1.6 system-ui,sans-serif}" +
  "img{max-width:100%;height:auto}pre,table{overflow-x:auto}table{border-collapse:collapse}td,th{border:1px solid;padding:.25rem .5rem}";

export type SavedCopy = { title: string; address: string; html: string };

/** Fetches a page with its pictures and makes the copy to save, or throws `NotFetched` with the reason why not. */
export async function saveArticle(address: string, now: Date): Promise<SavedCopy> {
  const page = await fetchPublic(address, { accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1" });
  requireWebPage(page);
  const written = textOf(page);
  if (hasMoreElements(written, MOST_ELEMENTS)) throw new NotFetched(TOO_LONG);
  const { document } = parseHTML(written);
  const base = baseOf(document, page.url);
  const asksForPassword = document.querySelector("input[type=password]") !== null;
  prepareMaths(document);
  // It would ask other sites about some pages by itself, past the checks on addresses.
  const { title, content, language } = await Defuddle(document, page.url.href, { useAsync: false, fetch: refuseToFetch });
  const article = sure(parseHTML(`<!doctype html><html><body>${content}</body></html>`).document.body);
  const sectionsWith = (pictures: Pictures) => sectionsOf(article, { base, pictures });
  const letters = lettersIn(sectionsWith(new Map()));
  if (letters > MOST_LETTERS) throw new NotFetched(TOO_LONG);
  if (asksForPassword && letters < FEWEST_BESIDE_LOGIN) throw new NotFetched(`This page needs a login. ${AS_PDF}`);
  if (letters < FEWEST_LETTERS) throw new NotFetched(`The app found no article on this page. ${AS_PDF}`);

  const sections = sectionsWith(await fetchPictures(article, base));
  const name = title.replaceAll(/\s+/g, " ").trim() || page.url.hostname;
  return { title: name, address: page.url.href, html: fileOf({ name, address: page.url.href, language, sections, now }) };
}

/** The pieces of a saved copy as Markdown, numbered as in the file. */
export function piecesOfCopy(html: string): Piece[] {
  const sections = [...parseHTML(html).document.querySelectorAll("section[data-piece]")];
  return piecesFrom(sections.map((section) => copyMarkdown(section)));
}

function requireWebPage({ status, headers, body }: Fetched) {
  if (status === 401 || status === 403 || status === 407) {
    throw new NotFetched(`This page needs a login, or its site keeps apps out. ${AS_PDF}`);
  }
  if (status === 404 || status === 410) throw new NotFetched("There is no page at this address. Check it for a typing mistake.");
  if (status < 200 || status >= 300) {
    throw new NotFetched(`The site answered with an error (${status}). Try again later. ${AS_PDF}`);
  }
  const type = typeOf(headers["content-type"]);
  const isHtml = type === "" ? /^\s*</.test(body.subarray(0, 1000).toString("latin1")) : /^(?:text\/html|application\/xhtml\+xml)$/.test(type);
  if (isHtml) return;
  if (type === "application/pdf") throw new NotFetched("This address leads to a PDF, not a web page. Download it, then add the file.");
  throw new NotFetched("This address doesn't lead to a web page. If it is something to read, save it as a PDF, then add that.");
}

function typeOf(header = "") {
  return sure(header.split(";")[0]).trim().toLowerCase();
}

/** The page's text, in the encoding that it is said to be in. */
function textOf({ headers, body }: Fetched) {
  const start = body.subarray(0, 2048).toString("latin1");
  const said = /charset\s*=\s*["']?([\w:-]+)/i;
  const marked = body[0] === 0xff && body[1] === 0xfe ? "utf-16le" : body[0] === 0xfe && body[1] === 0xff ? "utf-16be" : undefined;
  const name = marked ?? said.exec(headers["content-type"] ?? "")?.[1] ?? /<meta\b[^>]*>/gi[Symbol.match](start)?.join("").match(said)?.[1];
  return decoderFor(name).decode(body);
}

function decoderFor(name = "utf8") {
  try {
    return new TextDecoder(name);
  } catch {
    // No encoding has this name.
    return new TextDecoder();
  }
}

/** Whether a page has more elements than this, told without making them. */
function hasMoreElements(html: string, most: number) {
  let count = 0;
  for (const _ of html.matchAll(/<[a-z]/gi)) if (++count > most) return true;
  return false;
}

/** What the addresses in a page start from, which it can say itself. */
function baseOf(document: Document, url: URL) {
  const own = document.querySelector("base[href]")?.getAttribute("href");
  return own && URL.canParse(own, url) ? new URL(own, url).href : url.href;
}

function refuseToFetch(): never {
  throw new Error("The article is found without asking other sites.");
}

function lettersIn(sections: Element[]) {
  return sections.reduce((sum, { textContent }) => sum + (textContent?.match(/\p{L}/gu)?.length ?? 0), 0);
}

/** Gets the article's pictures, each by the address it has there. Those that can't be had are missing. */
async function fetchPictures(article: Element, base: string): Promise<Pictures> {
  const found: Pictures = new Map();
  const wanted = new Set([...article.querySelectorAll("img")].flatMap((image) => pictureAddress(image, base) ?? []));
  const left = [...wanted].slice(0, MAX_PICTURES);
  const signal = AbortSignal.timeout(PICTURES_TIME_MS);
  let room = MAX_PICTURE_BYTES;
  const fetchNext = async () => {
    for (let address = left.shift(); address !== undefined; address = left.shift()) {
      if (address.startsWith("data:")) {
        const isKnown = PICTURE_TYPES.test(sure(/^data:([^;,]*)/.exec(address)?.[1]).toLowerCase());
        if (isKnown) found.set(address, address);
        continue;
      }
      if (signal.aborted || room <= 0) return;
      try {
        const { status, headers, body } = await fetchPublic(address, { accept: "image/*", mostBytes: room, signal });
        const type = typeOf(headers["content-type"]);
        // Others may have come meanwhile.
        if (status !== 200 || !PICTURE_TYPES.test(type) || body.length > room) continue;
        room -= body.length;
        found.set(address, `data:${type};base64,${body.toString("base64")}`);
      } catch (error) {
        if (!(error instanceof NotFetched)) throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: PICTURES_AT_ONCE }, fetchNext));
  return found;
}

function fileOf(copy: { name: string; address: string; language: string; sections: Element[]; now: Date }) {
  const { document } = parseHTML("<!doctype html><html><head></head><body></body></html>");
  const add = (parent: Element, name: string, attributes: Record<string, string>, text = "") => {
    const made = document.createElement(name);
    for (const [key, value] of Object.entries(attributes)) made.setAttribute(key, value);
    made.textContent = text;
    parent.append(made);
    return made;
  };
  if (/^[\w-]+$/.test(copy.language)) document.documentElement.setAttribute("lang", copy.language);
  add(document.head, "meta", { charset: "utf8" });
  add(document.head, "meta", { "http-equiv": "Content-Security-Policy", content: POLICY });
  add(document.head, "meta", { name: "viewport", content: "width=device-width" });
  add(document.head, "title", {}, copy.name);
  add(document.head, "style", {}, STYLE);
  const header = add(document.body, "header", {});
  add(header, "h1", {}, copy.name);
  const origin = add(header, "p", {}, `Saved on ${copy.now.toISOString().slice(0, 10)} from `);
  add(origin, "a", { href: copy.address }, copy.address);
  document.body.append(...copy.sections);
  return `<!doctype html>\n${document.documentElement.outerHTML}`;
}
