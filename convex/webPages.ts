"use node";

import { ConvexError, v } from "convex/values";
import { action } from "./_generated/server";
import { requireOwner } from "./owner";
import { sentFile } from "./sources";
import { saveArticle } from "./webArticle";
import { NotFetched } from "./webFetch";

/**
 * Fetches a web page and stores a copy of its article. It becomes a Source once it is handed in, as a file does
 * that the page has sent.
 */
export const save = action({
  args: { address: v.string() },
  returns: sentFile,
  handler: async (ctx, { address }) => {
    await requireOwner(ctx);
    const now = new Date();
    try {
      const { title, html, address: final } = await saveArticle(address.trim(), now);
      const file = await ctx.storage.store(new Blob([html], { type: "text/html" }));
      return { file, fileName: title, page: { address: final, savedAt: now.getTime() } };
    } catch (error) {
      if (!(error instanceof NotFetched)) throw error;
      throw new ConvexError({ code: "NOT_FETCHED", message: error.message });
    }
  },
});
