/**
 * Where the app hands out a file that Convex has at this address, which the page can't
 * reach itself. The kind says as what it is handed out, whatever is in it.
 */
export function fromApp(kind: "file" | "photo", address: string) {
  return `/${kind}/${new URL(address).pathname.split("/").at(-1)}`;
}
