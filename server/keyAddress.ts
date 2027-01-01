import http from "node:http";
import { isAuthorized } from "./isAuthorized.ts";

const NAME = "OPENROUTER_API_KEY";
// More than any key has.
const LONGEST = 1000;

/**
 * The address that Convex calls to have the Learner's OpenRouter key kept as a variable of its own, because only this
 * container has the admin key that this takes. It can set no other variable. Like the model's address, it isn't
 * open outside the containers, and it answers only to a caller who knows the secret.
 */
export function openKeyAddress(port: number, secret: string, setVariable: (name: string, value: string | undefined) => Promise<void>) {
  const server = http.createServer((req, res) => {
    const answer = async () => {
      if (!isAuthorized(req, secret)) return 401;
      if (req.method === "DELETE") return await keep(undefined);
      if (req.method !== "PUT") return 405;
      const key = Buffer.concat(await req.toArray()).toString();
      // It goes between quotes into what sets it.
      return key.length <= LONGEST && /^[\w-]+$/.test(key) ? await keep(key) : 400;
    };
    const keep = async (key: string | undefined) => {
      await setVariable(NAME, key);
      return 204;
    };
    void answer()
      .catch(() => {
        // Without the error, which could quote the key.
        console.error("[start] the OpenRouter key couldn't be saved or removed");
        return 500;
      })
      .then((status) => res.writeHead(status).end());
  });
  return server.listen(port);
}
