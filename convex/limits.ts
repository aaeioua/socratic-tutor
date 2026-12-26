import type { MutationCtx } from "./_generated/server";

/** Whether half of what one function may read or write is used up. A record is a sixteenth of it at most. */
export async function isHalfUsed(ctx: MutationCtx) {
  const { bytesRead, bytesWritten } = await ctx.meta.getTransactionMetrics();
  return [bytesRead, bytesWritten].some(({ used, remaining }) => used > remaining);
}
