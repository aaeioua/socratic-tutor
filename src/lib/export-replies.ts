import type { ConvexReactClient } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";

/** Saves a file with all that is kept of a reported reply. */
export async function exportReply(convex: ConvexReactClient, reply: Id<"messages">) {
  const record = await convex.query(api.flags.exported, { reply });
  const day = new Date(record.repliedAt).toISOString().slice(0, 10);
  saveFile(`flagged-reply-${day}-${reply.slice(-6)}.json`, record);
}

/** The same for several of a Thread, as a list in one file. */
export async function exportReplies(convex: ConvexReactClient, thread: Id<"threads">, replies: Id<"messages">[]) {
  const records = await Promise.all(replies.map((reply) => convex.query(api.flags.exported, { reply })));
  saveFile(`flagged-replies-${thread.slice(-6)}.json`, records);
}

/** Has the browser save this as a file. */
function saveFile(name: string, content: object) {
  const address = URL.createObjectURL(new Blob([JSON.stringify(content, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
  // Not at once, because the browser may not have begun to read it.
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}
