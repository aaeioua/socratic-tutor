/**
 * How data from older versions is made to fit this one. A change to schema.ts that
 * existing records don't fit adds one at the end, tried on a copy of real data, and
 * none is ever changed or taken away. The number of them gives the data its version.
 *
 * server/ reads this file too, so it may import only types.
 */
import type { GenericDataModel, GenericDatabaseWriter, GenericDocument } from "convex/server";
import type { GenericId } from "convex/values";

/**
 * What to do with each record, by table, one table after the other. The table check is
 * off meanwhile, and the types are loose, because schema.ts goes on changing. If one
 * breaks and is put right later, records that the first try did aren't given to it again.
 */
export type Conversion = Record<
  string,
  (db: GenericDatabaseWriter<GenericDataModel>, record: GenericDocument & { _id: GenericId<string> }) => Promise<void>
>;

/** The first one makes version 2 out of version 1. */
export const CONVERSIONS: Conversion[] = [];

/** The version of the data that this app opens. */
export const DATA_VERSION = CONVERSIONS.length + 1;
