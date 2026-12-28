/**
 * Where the app hands out a file that Convex has at this address, which the page can't
 * reach itself. The kind says as what it is handed out, whatever is in it.
 */
export function fromApp(kind: "file" | "photo", address: string) {
  return `/${kind}/${new URL(address).pathname.split("/").at(-1)}`;
}

/** The same for a book, but the browser saves it under this name in place of opening it. */
export function downloadFrom(address: string, name: string) {
  return `${fromApp("file", address)}?save=${encodeURIComponent(name)}`;
}
