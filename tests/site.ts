// A website for tests, on this computer. Its names and its address look public to the app, which reaches no other.
import dns from "node:dns";
import http from "node:http";
import net from "node:net";
import { vi } from "vitest";

/** The site's address, as the app sees it. */
export const PUBLIC = "93.184.215.14";

type Page = string | http.RequestListener;

/** Serves pages by their path. `names` says what each name leads to, one after the other, if not to the site. Restoring all mocks undoes it but for the server. */
export async function openSite(pages: Record<string, Page>, names: Record<string, string[]> = {}) {
  /** The requests that came, and every address that the app tried to connect to. */
  const requests: http.IncomingMessage[] = [];
  const connectedTo: string[] = [];
  const server = http.createServer((request, response) => {
    requests.push(request);
    const page = pages[request.url ?? ""];
    if (typeof page === "function") page(request, response);
    else if (page === undefined) response.writeHead(404, { "Content-Type": "text/html" }).end("Not here.");
    else response.writeHead(200, { "Content-Type": "text/html" }).end(page);
  });
  await new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as net.AddressInfo;

  const left = structuredClone(names);
  const lookUp = (name: string, _options: unknown, done: LookedUp) => {
    const answers = left[name] ?? [PUBLIC];
    const address = answers.length > 1 ? answers.shift()! : answers[0]!;
    queueMicrotask(() => done(null, [{ address, family: net.isIP(address) }]));
  };
  vi.spyOn(dns, "lookup").mockImplementation(lookUp as typeof dns.lookup);

  // Every connection of Node's goes through here, whatever made it.
  // oxlint-disable-next-line typescript/unbound-method -- It is called on each socket below.
  const connect: (this: net.Socket, to: net.TcpNetConnectOpts, done: () => void) => net.Socket = net.Socket.prototype.connect;
  vi.spyOn(net.Socket.prototype, "connect").mockImplementation(function (this: net.Socket, ...args: unknown[]) {
    const [options, onConnect] = (Array.isArray(args[0]) ? args[0] : args) as [net.TcpNetConnectOpts, () => void];
    const reach = (address: string) => {
      connectedTo.push(address);
      return address === PUBLIC ? { host: "127.0.0.1", port } : undefined;
    };
    const go = (address: string) => {
      const to = reach(address);
      if (to) connect.call(this, to, onConnect);
      else this.destroy(new Error(`A test reached ${address}.`));
    };
    if (net.isIP(options.host ?? "")) go(options.host!);
    else {
      options.lookup!(options.host!, { all: true }, (error, found) => {
        if (error) this.destroy(error);
        else go(Array.isArray(found) ? found[0]!.address : found);
      });
    }
    return this;
  });

  return {
    requests,
    connectedTo,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}

type LookedUp = (error: Error | null, found: dns.LookupAddress[]) => void;

/** Sends the browser on to another address. */
export const redirectTo =
  (address: string): http.RequestListener =>
  (_request, response) =>
    void response.writeHead(302, { Location: address }).end();

/** A web page with an article long enough to be one, between a menu and advertising. */
export const articlePage = (article: string, title = "Quotient groups") => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>
<nav><ul><li><a href="/">Home</a></li><li><a href="/shop">Shop</a></li></ul></nav>
<main><article><h1>${title}</h1>
<p>${"A quotient group is made from a larger group by putting elements together that differ by one of a subgroup. ".repeat(4)}</p>
${article}
<p>${"What is kept of the larger group is how its parts are multiplied, and nothing about single elements. ".repeat(4)}</p>
</article></main>
<aside class="advertisement">Buy our calculator today</aside>
<footer>Copyright and cookies</footer></body></html>`;
