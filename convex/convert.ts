/** Makes data from an older version fit this one, by the list in conversions.ts. */
import type { GenericDataModel, GenericDatabaseWriter } from "convex/server";
import { v } from "convex/values";
import type { GenericId } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation } from "./_generated/server";
import { CONVERSIONS } from "./conversions";
import { isHalfUsed } from "./limits";
import { LEARNER } from "./owner";

const MOST_AT_ONCE = 500;

/** Converts everything that is still to be converted. */
export const run = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    while (!(await ctx.runMutation(internal.convert.step)));
    return null;
  },
});

/**
 * Converts one batch and saves how far that got, both or neither. So whatever stops it,
 * the next one carries on from there. Returns whether everything is converted.
 */
export const step = internalMutation({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => {
    const version = await ctx.db.query("version").first();
    // The first version kept no number.
    const data = version?.data ?? 1;
    const save = async (now: Pick<NonNullable<typeof version>, "data" | "conversion">) => {
      if (version) await ctx.db.replace(version._id, { owner: version.owner, ...now });
      else await ctx.db.insert("version", { owner: LEARNER, ...now });
    };
    const conversion = CONVERSIONS[data - 1];
    if (!conversion) {
      if (!version) await save({ data });
      return true;
    }

    const to = data + 1;
    const tables = Object.keys(conversion);
    const { table = tables[0], cursor = null } = version?.conversion ?? {};
    const convert = table === undefined ? undefined : conversion[table];
    if (table !== undefined && convert) {
      const db: GenericDatabaseWriter<GenericDataModel> = ctx.db;
      let count = 0;
      for await (const record of db.query(table).withIndex("by_id", (q) => (cursor === null ? q : q.gt("_id", cursor)))) {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Every record has one.
        const _id = record._id as GenericId<string>;
        await convert(db, { ...record, _id });
        count++;
        if (count === MOST_AT_ONCE || (await isHalfUsed(ctx))) {
          await save({ data, conversion: { to, table, cursor: _id } });
          return false;
        }
      }
    }
    const next = table === undefined ? undefined : tables[tables.indexOf(table) + 1];
    await save(next === undefined ? { data: to } : { data, conversion: { to, table: next, cursor: null } });
    return false;
  },
});
