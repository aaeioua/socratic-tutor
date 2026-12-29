/**
 * Pictures of pages with figures. When the tutor gets a Concept's pages, those of them that hold
 * a figure go along as pictures. A message keeps only which pages they are of, so that they stay
 * in the same place in the Thread. They are drawn again for each request, and never stored.
 */
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { ActionCtx, QueryCtx } from "./_generated/server";
import { booksOf } from "./bookList";
import { hasPages } from "./kinds";
import { inBase64 } from "./photos";
import type { Image } from "./model";
import type { pagePicture } from "./schema";
import { pictureLabel } from "./tutorPrompt";
import type { TaughtPage } from "./tutorPrompt";

/** A page that goes to the tutor as a picture, with its number and its Source's tag as they were in the text beside it. */
export type PagePicture = Infer<typeof pagePicture>;

// Of the pages of one Concept.
const MOST_PICTURES = 2;
// What an action returns has a limit of 16 MiB, and each may take 1 MB.
const DRAWN_AT_ONCE = 12;

// How the vision model marks a figure.
const MARKED = /\[Figure:/;
/**
 * A caption, in the text of a page that it hasn't read. LiteParse also counts figures, but takes rules and boxed
 * formulas for some: in Judson's book that is so on 221 of the 311 pages without one. "Figure 3 shows" is no caption.
 */
const CAPTION = /^[ \t*_]*(?:Fig(?:ure|ura|\.)|FIG(?:URE|URA|\.)|Abb(?:ildung|\.))[ \t]*(?:[A-Z][.-]?)?\d+(?:[.-]\d+)*(?![\d.-]*[ \t]+\p{Ll}{2})/mu;

function hasFigure({ text, vision }: Doc<"pages">) {
  return vision ? MARKED.test(vision.text) : CAPTION.test(text);
}

/**
 * Which of a Concept's pages go along as pictures, those nearest to where it is introduced first. `taught` is how the
 * tutor gets each. Only a PDF's pages can be drawn.
 */
export async function picturesOf(ctx: QueryCtx, { quotes }: Doc<"concepts">, pages: Doc<"pages">[], taught: TaughtPage[]): Promise<PagePicture[]> {
  const sources = await Promise.all([...new Set(pages.map(({ source }) => source))].map((id) => ctx.db.get(id)));
  const drawable = new Set(sources.flatMap((source) => (source && hasPages(source.kind) ? [source._id] : [])));
  const distance = ({ source, n }: Doc<"pages">) =>
    Math.min(...quotes.filter((quote) => quote.source === source).map(({ page, pages }) => Math.abs(n - (page ?? pages[0] ?? n))));
  return pages
    .map((page, i) => ({ page, tag: taught[i]?.tag }))
    .filter(({ page }) => drawable.has(page.source) && hasFigure(page))
    .toSorted((a, b) => distance(a.page) - distance(b.page))
    .slice(0, MOST_PICTURES)
    .map(({ page: { source, n, printed }, tag }) => ({ source, page: n, printed, tag }));
}

/** The same pictures once each, or undefined if there are none. */
export function onceEach(pictures: PagePicture[]) {
  const once = new Map(pictures.map((one) => [keyOf(one), one]));
  return once.size > 0 ? [...once.values()] : undefined;
}

/** The files of the books in a Project, to draw pages from. That of a removed Source is left out. */
export async function filesToDraw(ctx: QueryCtx, project: Id<"projects">) {
  return (await booksOf(ctx, project)).map(({ source }) => ({ source: source._id, file: source.file }));
}

type Files = Awaited<ReturnType<typeof filesToDraw>>;

/** Draws pages for the requests of one reply, each only once. One that can't be drawn is left out. */
export function pageDrawer(ctx: ActionCtx) {
  const drawn = new Map<string, Image | null>();
  return async (pictures: PagePicture[], files: Files) => {
    const wanted = (onceEach(pictures) ?? []).flatMap((picture) => {
      const file = files.find(({ source }) => source === picture.source)?.file;
      return file && !drawn.has(keyOf(picture)) ? [{ key: keyOf(picture), file, page: picture.page }] : [];
    });
    // One after the other, because each has the whole book in memory.
    for (let i = 0; i < wanted.length; i += DRAWN_AT_ONCE) {
      const some = wanted.slice(i, i + DRAWN_AT_ONCE);
      const images = await draw(ctx, some.map(({ file, page }) => ({ file, page })));
      for (const [j, { key }] of some.entries()) {
        const png = images[j];
        drawn.set(key, png ? { type: "image/png", base64: inBase64(png) } : null);
      }
    }
    return (picture: PagePicture): Image[] => {
      const image = drawn.get(keyOf(picture));
      return image ? [{ ...image, label: pictureLabel(picture) }] : [];
    };
  };
}

async function draw(ctx: ActionCtx, pages: { file: Id<"_storage">; page: number }[]): Promise<(ArrayBuffer | null)[]> {
  try {
    return await ctx.runAction(internal.readPages.draw, { pages });
  } catch (error) {
    console.error("Drawing pages for the tutor failed:", error);
    return [];
  }
}

function keyOf({ source, page }: Pick<PagePicture, "source" | "page">) {
  return `${source} ${page}`;
}
