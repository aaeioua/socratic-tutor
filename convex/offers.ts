/** What the Learner answers to an offer under a reply, and taking back what a yes added. A Chapter is started by its own function. */
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { sure } from "./checks";
import { addDraft, findConceptsAnew, repeatJob } from "./jobs";
import { requireMessage } from "./messages";
import { keepAnswer, offerOf } from "./missing";
import { quotesFrom } from "./offeredConcept";
import { requireOwner } from "./owner";
import { clearLinks, clearThreads, touchedIn } from "./sourceRemoval";

const args = { reply: v.id("messages") };

/** Has what was offered added to the map. */
export const accept = mutation({
  args,
  returns: v.null(),
  handler: async (ctx, args) => {
    const { reply, offer, state } = await requireOffer(ctx, args.reply);
    // Pressed twice.
    if (["adding", "added", "on_map", "deleted"].includes(state)) return null;
    if (state !== "add") throw noOffer();
    const failed = offer.job && (await ctx.db.get(offer.job));
    if (failed) await repeatJob(ctx, failed);
    else {
      const { owner, project } = sure(await ctx.db.get(reply.thread));
      const job = await addDraft(ctx, { owner, project }, { kind: "add_concept", reply: reply._id });
      await ctx.db.patch(reply._id, { offer: { ...offer, job } });
    }
    return null;
  },
});

/** Takes the offer away. The same isn't offered again in this Thread. */
export const decline = mutation({
  args,
  returns: v.null(),
  handler: async (ctx, args) => {
    const { reply, offer, state } = await requireOffer(ctx, args.reply);
    if (state !== "add" && state !== "start") throw noOffer();
    await keepAnswer(ctx, reply.thread, offer.idea);
    await ctx.db.patch(reply._id, { offer: { ...offer, declined: true } });
    return null;
  },
});

/** Takes the Concept that a yes added off the map again, as if it had never been there, unless something has come of it since. */
export const undo = mutation({
  args,
  returns: v.null(),
  handler: async (ctx, args) => {
    const { reply, offer, state } = await requireOffer(ctx, args.reply);
    const { found } = offer;
    if (state !== "added" || !found) throw noOffer();
    const concept = sure(await ctx.db.get(found.concept));
    const { _id, project, quotes } = concept;
    // Any other pages are those of a Chapter that was matched to it.
    const cited = new Set((await quotesFrom(ctx, reply)).map(({ page, words }) => `${page} ${words}`));
    const isMatched = quotes.some(({ page, words }) => !cited.has(`${page} ${words}`));
    if (isMatched || (await (await touchedIn(ctx, project))(concept))) {
      throw new ConvexError({
        code: "IN_USE",
        message: "You have worked on this Concept, or a Chapter teaches it too, so this can't be undone. You can delete it in the Concepts tab.",
      });
    }
    await ctx.db.delete(_id);
    await clearLinks(ctx, project, new Set([_id]), new Set());
    await clearThreads(ctx, project, new Set([_id]), new Set());
    await findConceptsAnew(ctx, project);
    await ctx.db.patch(reply._id, { offer: undefined });
    return null;
  },
});

async function requireOffer(ctx: MutationCtx, id: Id<"messages">) {
  const reply = await requireMessage(ctx, await requireOwner(ctx), id);
  const { offer } = reply;
  const shown = await offerOf(ctx, reply);
  if (!offer || !shown) throw noOffer();
  return { reply, offer, state: shown.state };
}

function noOffer() {
  return new ConvexError({ code: "NO_OFFER", message: "This isn't offered any more." });
}
