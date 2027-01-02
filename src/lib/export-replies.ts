import type { ConvexReactClient } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { saveFile } from "@/lib/save-file";

/** Saves a file with all that is kept of a reported reply. */
export async function exportReply(convex: ConvexReactClient, reply: Id<"messages">) {
  const record = await convex.query(api.flags.exported, { reply });
  const day = new Date(record.repliedAt).toISOString().slice(0, 10);
  saveJson(`flagged-reply-${day}-${reply.slice(-6)}.json`, record);
}

/** The same for several of a Thread, as a list in one file. */
export async function exportReplies(convex: ConvexReactClient, thread: Id<"threads">, replies: Id<"messages">[]) {
  const records = await Promise.all(replies.map((reply) => convex.query(api.flags.exported, { reply })));
  saveJson(`flagged-replies-${thread.slice(-6)}.json`, records);
}

function saveJson(name: string, content: object) {
  saveFile(name, new Blob([JSON.stringify(content, null, 2)], { type: "application/json" }));
}
