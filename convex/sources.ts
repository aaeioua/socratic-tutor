import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { addJob } from "./jobs";
import { kindOf, withoutEnding } from "./kinds";
import { requireOwner, requireProject, requireSource } from "./owner";
import { pageOrigin, webUrl } from "./savedCopy";
import schema from "./schema";
import { conceptsWithout, removeSource } from "./sourceRemoval";

export const MAX_NAME_LENGTH = 200;
const MAX_LISTED = 1000;

const { name, kind, page, status, problem, pageCount, pagesRead, scan } = schema.tables.sources.validator.fields;

/** A file that the page has sent, and what it was called. Or the copy of a web page that the app has saved, whose name is the page's title. */
export const sentFile = v.object({ file: v.id("_storage"), fileName: v.string(), page: v.optional(pageOrigin) });

/**
 * An address that takes one file, for an hour. It is Convex's own, which the
 * page can't reach, so the page sends the file through the app with its token.
 */
export const uploadUrl = mutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    await requireOwner(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

/** Adds an uploaded file to a Project. It is read when its turn comes. */
export const add = mutation({
  args: { project: v.id("projects"), ...sentFile.fields },
  returns: v.id("sources"),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, args.project);
    return await addSource(ctx, { owner, ...args });
  },
});

/** Reads a Source again that couldn't be read, from another file if one is given. */
export const tryAgain = mutation({
  args: {
    source: v.id("sources"),
    replacement: v.optional(sentFile),
  },
  returns: v.null(),
  handler: async (ctx, { source: id, replacement }) => {
    const owner = await requireOwner(ctx);
    const source = await requireSource(ctx, owner, id);
    if (source.status !== "failed") {
      throw new ConvexError({ code: "NOT_FAILED", message: "This Source can already be read." });
    }
    if (replacement) {
      await requireFile(ctx, replacement.file);
      await ctx.db.patch(id, {
        ...contentOf(replacement),
        scan: undefined,
      });
      await ctx.storage.delete(source.file);
    }
    await ctx.db.patch(id, { status: "waiting", problem: undefined });
    await addJob(ctx, { owner, project: source.project, source: id }, { kind: "read_text" });
    return null;
  },
});

/** How many of the Concepts on the map that a Source teaches go if it is removed, and how many stay. */
export const goesWith = query({
  args: { source: v.id("sources") },
  returns: v.object({ going: v.number(), staying: v.number() }),
  handler: async (ctx, args) => {
    const source = await requireSource(ctx, await requireOwner(ctx), args.source);
    const { going, staying } = await conceptsWithout(ctx, source);
    const shown = (concepts: typeof going) => concepts.filter(({ deleted, merged }) => !deleted && !merged).length;
    return { going: shown(going), staying: shown(staying) };
  },
});

/** Removes a Source with its file. The Concepts that the Learner has touched stay, and so does every Thread. */
export const remove = mutation({
  args: { source: v.id("sources") },
  returns: v.null(),
  handler: async (ctx, args) => {
    await removeSource(ctx, await requireSource(ctx, await requireOwner(ctx), args.source));
    return null;
  },
});

/** A Project's Sources in the order they were added, and how far each has got. */
export const list = query({
  args: { project: v.id("projects") },
  returns: v.array(
    v.object({ _id: v.id("sources"), name, kind, page, status, problem, pageCount, pagesRead, scan }),
  ),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    await requireProject(ctx, owner, args.project);
    const sources = await ctx.db
      .query("sources")
      .withIndex("by_project", (q) => q.eq("project", args.project))
      .take(MAX_LISTED);
    return sources.map(({ _id, name, kind, page, status, problem, pageCount, pagesRead, scan }) => ({
      _id,
      name,
      kind,
      page,
      status,
      problem,
      pageCount,
      pagesRead,
      scan,
    }));
  },
});

/**
 * Where a Source's file is. Like `uploadUrl`, it is Convex's own address, so the
 * page asks the app for the file by the last part of it.
 */
export const fileUrl = query({
  args: { source: v.id("sources") },
  returns: v.string(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const { file } = await requireSource(ctx, owner, args.source);
    const url = await ctx.storage.getUrl(file);
    if (!url) throw new ConvexError({ code: "NO_FILE", message: "This Source's file is gone." });
    return url;
  },
});

type NewSource = { owner: string; project: Id<"projects"> } & Infer<typeof sentFile>;

export async function addSource(ctx: MutationCtx, { owner, project, ...sent }: NewSource) {
  await requireFile(ctx, sent.file);
  const source = await ctx.db.insert("sources", {
    owner,
    project,
    ...contentOf(sent),
    status: "waiting",
  });
  await addJob(ctx, { owner, project, source }, { kind: "read_text" });
  return source;
}

async function requireFile(ctx: MutationCtx, file: Id<"_storage">) {
  if (!(await ctx.db.system.get(file))) {
    throw new ConvexError({ code: "NO_FILE", message: "The file didn't arrive. Add it again." });
  }
}

/** What a Source has from what was sent. */
function contentOf({ file, fileName, page }: Infer<typeof sentFile>) {
  if (page && !webUrl(page.address)) {
    throw new ConvexError({ code: "NO_ADDRESS", message: "This isn't the address of a web page." });
  }
  return { file, page, name: sourceName({ fileName, page }), kind: page ? ("web" as const) : kindOf(fileName) };
}

/** What a Source is called, and a Project that starts from it. The title of a page has no ending. */
export function sourceName({ fileName, page }: Pick<Infer<typeof sentFile>, "fileName" | "page">) {
  return page ? shortName(fileName) : nameFrom(fileName);
}

/** "Abstract_Algebra.pdf" becomes "Abstract Algebra". */
function nameFrom(fileName: string) {
  return shortName(withoutEnding(fileName).replaceAll("_", " "));
}

function shortName(written: string) {
  const name = written.replaceAll(/\s+/g, " ").trim();
  return name.slice(0, MAX_NAME_LENGTH).trim() || "Untitled";
}
