/** What a place in a text goes by, since it has no page number: its heading, or else its Chapter, or else the text itself. */
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { chaptersOf } from "./chapters";
import { sure } from "./checks";
import { shortTitle } from "./headings";
import { hasPages } from "./kinds";

/** Names the place where a piece of a text begins. A PDF's page has its number, so it gets no name. */
export function placeNamer(ctx: QueryCtx) {
  const sources = new Map<Id<"sources">, Promise<Doc<"sources"> | null>>();
  const chapters = new Map<Id<"sources">, ReturnType<typeof chaptersOf>>();
  return async ({ source: id, n, heading }: Doc<"pages">): Promise<string | undefined> => {
    if (!sources.has(id)) sources.set(id, ctx.db.get(id));
    const source = sure(await sources.get(id));
    if (hasPages(source.kind)) return undefined;
    if (heading) return shortTitle(heading);
    if (!chapters.has(id)) chapters.set(id, chaptersOf(ctx, id));
    const around = sure(await chapters.get(id)).find(({ firstPage, lastPage }) => firstPage <= n && n <= lastPage);
    return shortTitle(around?.title ?? source.name) || "Text";
  };
}
