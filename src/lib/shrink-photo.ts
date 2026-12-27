/** Why a file can't be added, in words for the Learner. */
export class PhotoRefused extends Error {}

const LONGEST_SIDE = 1500;
const QUALITY = 0.85;

/**
 * Makes a smaller copy of a photo, the right way up, as a `data:` address. Drawn anew,
 * it has nothing of what the camera wrote into the file, such as the place.
 */
export async function shrinkPhoto(file: File) {
  // Without a type, the browser doesn't know this kind of file, and finds out below.
  if (file.type !== "" && !file.type.startsWith("image/")) throw new PhotoRefused(`“${file.name}” isn't a photo.`);
  const photo = await opened(file);
  try {
    const { naturalWidth: width, naturalHeight: height } = photo;
    const scale = Math.min(1, LONGEST_SIDE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw cantOpen(file);
    // Behind what is see-through, which would turn black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(photo, 0, 0, canvas.width, canvas.height);
    const picture = canvas.toDataURL("image/jpeg", QUALITY);
    // What a browser gives for a picture that is too much for it.
    if (!picture.startsWith("data:image/jpeg;")) throw cantOpen(file);
    return picture;
  } finally {
    URL.revokeObjectURL(photo.src);
  }
}

/** The photo as the browser shows it, which is the right way up. */
async function opened(file: File) {
  const photo = new Image();
  photo.src = URL.createObjectURL(file);
  try {
    await photo.decode();
    if (photo.naturalWidth === 0) throw cantOpen(file);
    return photo;
  } catch {
    URL.revokeObjectURL(photo.src);
    throw cantOpen(file);
  }
}

function cantOpen({ name }: File) {
  return new PhotoRefused(`“${name}” can't be opened. It may be damaged, or of a kind that this browser doesn't know.`);
}

/** What is in a photo that `shrinkPhoto` made. */
export function bytesOf(picture: string) {
  const bytes = atob(picture.slice(picture.indexOf(",") + 1));
  return Uint8Array.from(bytes, (one) => one.codePointAt(0) ?? 0).buffer;
}
