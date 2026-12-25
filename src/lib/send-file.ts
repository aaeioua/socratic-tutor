import type { Id } from "../../convex/_generated/dataModel";

/** Sends a file through the app to where `sources.uploadUrl` says, and returns its ID. */
export async function sendFile(file: File, uploadUrl: string) {
  const { search } = new URL(uploadUrl);
  const response = await fetch(`/upload${search}`, {
    method: "POST",
    headers: { "Content-Type": file.type || "application/octet-stream" },
    body: file,
  });
  if (!response.ok) throw new Error(`The upload was answered with ${response.status}.`);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Convex checks it when it is handed in.
  return ((await response.json()) as { storageId: Id<"_storage"> }).storageId;
}
