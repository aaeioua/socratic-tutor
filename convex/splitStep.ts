/** The step before a Concept is split: what each half would be. Splitting is in conceptEdits.ts. */
import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireSplit, toSplit } from "./conceptEdits";
import { logOn, partShown, partsShown, standingOn } from "./learnerModel";
import { withEntry } from "./mastery";
import type { Parting } from "./mastery";
import schema from "./schema";

const { status, estimate } = schema.tables.concepts.validator.fields;
const half = v.object({ status, estimate, parts: v.array(partShown) });

/** The Parts, status and estimate that each half would have after a split. Nothing is changed. */
export const preview = query({
  args: toSplit,
  returns: v.object({ kept: half, moved: half }),
  handler: async (ctx, args) => {
    const { concept, kept, moving } = await requireSplit(ctx, args);
    const whole = standingOn(concept, await logOn(ctx, concept));
    const after = (half: Parting["half"], parts: typeof kept) => {
      const standing = withEntry(whole, { splits: args.moved, half });
      return { status: standing.status, estimate: standing.estimate, parts: partsShown({ parts }, standing) };
    };
    return { kept: after("kept", kept), moved: after("moved", moving) };
  },
});
