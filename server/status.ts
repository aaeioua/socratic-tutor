import { timeOf } from "./backup.ts";
import { ENGINE } from "./engine.ts";

/** Why the app can't open. The copies are names in the backups folder. */
export type Problem =
  | { kind: "failed"; details: string }
  // The Backup before the update couldn't be made, so nothing was done.
  | { kind: "not_backed_up"; version: number; details: string }
  | { kind: "update_failed"; version: number; copy: string | undefined; details: string }
  // `needs` is the version that the data needs.
  | { kind: "older"; version: number; needs: number; copy: string | undefined }
  // `newer` if there is a newer Backup, which this version can't open.
  | { kind: "missing"; copy: string | undefined; newer: boolean }
  | { kind: "restore_failed"; copy: string; details: string };

export type Status = { kind: "starting" } | { kind: "restoring" } | Problem;

const START = `${ENGINE} compose up -d --build --force-recreate`;
const TRY_AGAIN = `<p>To try again, run this in the app's folder:</p>
<pre>${ENGINE} compose restart app</pre>`;

/** The Backup that the page has a button for. */
export function restorableCopy(status: Status) {
  return status.kind === "older" || status.kind === "missing" ? status.copy : undefined;
}

/** What a page says below its heading, in HTML. */
function pageOf(status: Status): { heading: string; content: string; passes?: true } {
  switch (status.kind) {
    case "starting":
      return {
        heading: "Starting",
        content: "<p>This usually takes a few seconds. The first start, and an update, can take a minute.</p>",
        passes: true,
      };
    case "restoring":
      return {
        heading: "Restoring",
        content: "<p>This can take a few minutes. The app opens by itself when it is done.</p>",
        passes: true,
      };
    case "failed":
      return {
        heading: "The app couldn't start",
        content: `${TRY_AGAIN}
<p>If that doesn't help, the details below say what went wrong.</p>
${detailsOf(status)}`,
      };
    case "not_backed_up":
      return {
        heading: `The update to version ${status.version} didn't begin`,
        content: `<p>Nothing is lost: your data is as it was. The app makes a backup before it updates, and that failed. The disk may be full, or the <code>backups</code> folder can't be written to.</p>
${TRY_AGAIN}
${detailsOf(status)}`,
      };
    case "update_failed":
      return {
        heading: "The update didn't finish",
        content: `<p>The update to version ${status.version} didn't finish. ${status.copy ? "Nothing is lost: a backup was made just before it." : "It carries on from where it was when you try again."}</p>
${TRY_AGAIN}
<p>To go back, put the version you had before in the app's folder and run:</p>
<pre>${START}</pre>
${status.copy ? `<p>It then offers to restore that backup, from ${timeIn(status.copy)}.</p>` : ""}
${detailsOf(status)}`,
      };
    case "older":
      return {
        heading: "This version is older than your data",
        content: `<p>Nothing is lost. This is version ${status.version}, and your data needs version ${status.needs}. To keep everything, put the newer version back in the app's folder and run:</p>
<pre>${START}</pre>
${
  status.copy
    ? `<p>To stay with this version, restore the last backup that it can open, from ${timeIn(status.copy)}. Anything since then is lost to this version. A backup of what you have now is made first, for the newer one.</p>
${buttonFor(status.copy)}`
    : "<p>There is no backup in the <code>backups</code> folder that this version can open.</p>"
}`,
      };
    case "missing":
      return {
        heading: "Your data is missing",
        content: `<p>This app has had data, and now there is none.</p>
${
  status.copy
    ? `<p>The newest backup ${status.newer ? "that this version can open " : ""}is from ${timeIn(status.copy)}. Anything since then is lost.</p>
${status.newer ? "<p>There is a newer one, which needs a newer version of the app.</p>" : ""}
${buttonFor(status.copy)}`
    : `<p>${status.newer ? "The backups in the <code>backups</code> folder need a newer version of the app." : "There is no backup in the <code>backups</code> folder. If you have one somewhere else, copy all of it there."}</p>
${TRY_AGAIN}`
}
<p>To start with an empty app instead, see "Starting over" in the README.</p>`,
      };
    case "restore_failed":
      return {
        heading: "Restoring didn't finish",
        content: `<p>Nothing is lost: the backup is still in the <code>backups</code> folder, and what you had before stays until a backup of it is made.</p>
${TRY_AGAIN}
<p>If it fails each time, that backup may be damaged. Move the folder <code>${status.copy}</code> out of <code>backups</code>, and the app offers the one before it.</p>
${detailsOf(status)}`,
      };
  }
}

/** The page shown while the app can't be. It needs no script and loads nothing. */
export function statusPage(status: Status) {
  const { heading, content, passes } = pageOf(status);
  return {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
    },
    body: `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${passes ? '<meta http-equiv="refresh" content="2">' : ""}
<title>Socratic Tutor</title>
<style>
:root { color-scheme: light dark }
body { font: 16px/1.5 system-ui, sans-serif; color: light-dark(#17212b, #e5eaef); background: light-dark(#fff, #12181f); max-width: 40rem; margin: 15vh auto 2rem; padding: 0 1.5rem }
h1 { font-size: 1.5rem; margin: 0 0 .5rem }
pre { white-space: pre-wrap; overflow-wrap: anywhere; background: light-dark(#f3f6f8, #1a222b); border-radius: 8px; padding: 1rem; font-size: .85rem }
button { font: inherit; font-weight: 500; color: light-dark(#fff, #12181f); background: light-dark(#17212b, #e5eaef); border: 0; border-radius: 8px; padding: .5rem 1rem; cursor: pointer }
</style>
<h1>${heading}</h1>
${content}
</html>
`,
  };
}

const buttonFor = (copy: string) =>
  `<form method="post" action="/restore/${copy}"><button>Restore that backup</button></form>`;

const detailsOf = ({ details }: { details: string }) => `<h2 style="font-size:1rem">Details</h2>
<pre>${escape(details)}</pre>`;

/** In UTC, because the page can't ask the browser for its time zone. */
function timeIn(copy: string) {
  const time = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "UTC" });
  return `${time.format(timeOf(copy)).replace(" at ", ", ")} UTC`;
}

function escape(text: string) {
  return text.replaceAll(/[&<>]/g, (character) => `&#${character.charCodeAt(0)};`);
}
