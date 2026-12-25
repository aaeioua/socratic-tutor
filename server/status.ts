export type Status = { kind: "starting" } | { kind: "failed"; details: string };

/** The page shown while the app can't be. It needs no script and loads nothing. */
export function statusPage(status: Status) {
  const starting = status.kind === "starting";
  const content = starting
    ? `<h1>Starting</h1>
<p>This usually takes a few seconds. The first start, and an update, can take a minute.</p>`
    : `<h1>The app couldn't start</h1>
<p>Restart it to try again. If that doesn't help, the details below say what went wrong.</p>
<pre>${escape(status.details)}</pre>`;
  return {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
    },
    body: `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${starting ? '<meta http-equiv="refresh" content="2">' : ""}
<title>Socratic Tutor</title>
<style>
:root { color-scheme: light dark }
body { font: 16px/1.5 system-ui, sans-serif; color: light-dark(#17212b, #e5eaef); background: light-dark(#fff, #12181f); max-width: 40rem; margin: 15vh auto 0; padding: 0 1.5rem }
h1 { font-size: 1.5rem; margin: 0 0 .5rem }
pre { white-space: pre-wrap; overflow-wrap: anywhere; background: light-dark(#f3f6f8, #1a222b); border-radius: 8px; padding: 1rem; font-size: .85rem }
</style>
${content}
</html>
`,
  };
}

function escape(text: string) {
  return text.replaceAll(/[&<>]/g, (character) => `&#${character.charCodeAt(0)};`);
}
