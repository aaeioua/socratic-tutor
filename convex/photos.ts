/**
 * Photos of the Learner's handwritten work. They are read before the message is sent,
 * and nothing is kept of them until that has worked. From then on until they are sent
 * they are in `unsentPhotos`, and afterwards their files belong to the message and go to
 * the tutor with it.
 */
import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalMutation, mutation } from "./_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";
import { sure } from "./checks";
import { askForWhole, MOST_IMAGE_BYTES } from "./model";
import type { Problem, Which } from "./model";
import { requireOwner } from "./owner";
import { MAX_PHOTOS, promptFor, SYSTEM, textsIn } from "./photoReading";
import { problem } from "./schema";

// How long one that was added can still be sent.
const KEPT_MS = 24 * 60 * 60_000;

const NO_READER: Problem = { message: "None of the models that you chose can read images, so photos can't be read.", ofKey: true };

const readPhoto = v.object({ photo: v.id("unsentPhotos"), text: v.string() });

/** Has a model read a message's photos, which the page has made smaller. The tutor hears nothing of it. */
export const read = action({
  args: { project: v.id("projects"), photos: v.array(v.bytes()) },
  returns: v.union(
    v.object({ problem }),
    // In the same order, with null for one in which nothing can be read.
    v.object({ read: v.array(v.union(readPhoto, v.null())) }),
  ),
  handler: async (ctx, { project, photos }) => {
    const owner = await requireOwner(ctx);
    requireFew(photos);
    if (!photos.every(isPhoto)) {
      throw new ConvexError({ code: "NOT_A_PHOTO", message: "This isn't a photo that can be read. Add another one." });
    }
    const request = { system: SYSTEM, text: promptFor(photos.length), images: photos.map(asImage) };
    const which: Which | null = await ctx.runQuery(internal.modelSettings.forPhotos, { owner, project });
    if (!which) return { problem: NO_READER };
    const answer = await askForWhole({ ctx, owner, spentOn: { project } }, "photos", which, request, new AbortController().signal);
    if ("problem" in answer) return { problem: answer.problem };
    const texts = textsIn(answer.reply, photos.length);
    if (!texts) return { problem: { message: "The model didn't read the photos as it was asked to." } };

    const found: (Infer<typeof readPhoto> | null)[] = [];
    // One after the other, so that if this is cut short, those that are stored are also kept count of.
    for (const [i, text] of texts.entries()) {
      if (text === "") {
        found.push(null);
        continue;
      }
      const file = await ctx.storage.store(new Blob([sure(photos[i])], { type: "image/jpeg" }));
      const photo: Id<"unsentPhotos"> = await ctx.runMutation(internal.photos.keep, { owner, file });
      found.push({ photo, text });
    }
    return { read: found };
  },
});

/** Takes a photo out of a message that hasn't been sent. */
export const remove = mutation({
  args: { photo: v.id("unsentPhotos") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const owner = await requireOwner(ctx);
    const photo = await ctx.db.get(args.photo);
    if (photo && photo.owner !== owner) throw gone();
    if (photo) await drop(ctx, photo);
    return null;
  },
});

export const keep = internalMutation({
  args: { owner: v.string(), file: v.id("_storage") },
  returns: v.id("unsentPhotos"),
  handler: async (ctx, { owner, file }) => {
    const photo = await ctx.db.insert("unsentPhotos", { owner, file });
    await ctx.scheduler.runAfter(KEPT_MS, internal.photos.dropUnsent, { photo });
    return photo;
  },
});

/** Its time is over. If it was sent, it isn't here any more. */
export const dropUnsent = internalMutation({
  args: { photo: v.id("unsentPhotos") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const photo = await ctx.db.get(args.photo);
    if (photo) await drop(ctx, photo);
    return null;
  },
});

/** Makes the appointments again for the photos that wait to be sent. A second one does nothing. */
export async function carryOnDropping(ctx: MutationCtx) {
  for await (const { _id: photo, _creationTime } of ctx.db.query("unsentPhotos")) {
    await ctx.scheduler.runAt(Math.max(Date.now(), _creationTime + KEPT_MS), internal.photos.dropUnsent, { photo });
  }
}

/** Hands over the files of photos that are being sent, for their message to keep, if there are any. */
export async function takePhotos(ctx: MutationCtx, owner: string, photos: Id<"unsentPhotos">[] = []) {
  requireFew(photos);
  const files = [];
  for (const id of photos) {
    const photo = await ctx.db.get(id);
    if (photo?.owner !== owner) throw gone();
    await ctx.db.delete(id);
    files.push(photo.file);
  }
  return files.length > 0 ? files : undefined;
}

/** The pictures in these files, for the model. One that was deleted meanwhile is left out. */
export async function imagesOf(ctx: ActionCtx, files: Id<"_storage">[]) {
  const blobs = await Promise.all(files.map((file) => ctx.storage.get(file)));
  return await Promise.all(blobs.flatMap((blob) => (blob ? [blob.arrayBuffer().then(asImage)] : [])));
}

/**
 * Where a message's photos are, if it has any. Like `sources.fileUrl`, these are Convex's
 * own addresses, so the page asks the app for each photo by the last part.
 */
export async function photoUrls(ctx: QueryCtx, { photos }: Doc<"messages">) {
  if (!photos) return undefined;
  const urls = await Promise.all(photos.map((file) => ctx.storage.getUrl(file)));
  return urls.filter((url) => url !== null);
}

async function drop(ctx: MutationCtx, { _id, file }: Doc<"unsentPhotos">) {
  await ctx.db.delete(_id);
  await ctx.storage.delete(file);
}

function requireFew(photos: unknown[]) {
  if (photos.length > MAX_PHOTOS) {
    throw new ConvexError({ code: "TOO_MANY_PHOTOS", message: `A message can have ${MAX_PHOTOS} photos at most.` });
  }
}

function gone() {
  return new ConvexError({
    code: "PHOTO_GONE",
    message: "A photo isn't there any more, because it was sent already or more than a day ago. Take it out and add it again.",
  });
}

/** Whether these are a JPEG, which is what the page makes of any photo, and not too large. */
function isPhoto(bytes: ArrayBuffer) {
  const [first, second, third] = new Uint8Array(bytes.slice(0, 3));
  return bytes.byteLength <= MOST_IMAGE_BYTES && first === 0xff && second === 0xd8 && third === 0xff;
}

function asImage(photo: ArrayBuffer) {
  return { type: "image/jpeg" as const, base64: inBase64(photo) };
}

export function inBase64(bytes: ArrayBuffer) {
  const all = new Uint8Array(bytes);
  let text = "";
  // A function takes only so many arguments.
  for (let i = 0; i < all.length; i += 8192) text += String.fromCharCode(...all.subarray(i, i + 8192));
  return btoa(text);
}
