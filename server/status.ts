import { timeOf } from "./backup.ts";
import { ENGINE, isPrivate, START_COMMAND } from "./engine.ts";

/** Why the app can't open. The copies are names in the backups folder. */
export type Problem =
  // Anyone on the network could use it, so it stays shut.
  | { kind: "no_password" }
  | { kind: "failed"; details: string }
  // The Backup before the update couldn't be made, so nothing was done.
  | { kind: "not_backed_up"; version: number; details: string }
  // `forOlderConvex` has the one that going back offers, if there is one, and is there if the update changed Convex.
  | { kind: "update_failed"; version: number; copy: string | undefined; forOlderConvex: { copy: string | undefined } | undefined; details: string }
  // `needs` is the version that the data needs.
  | { kind: "older"; version: number; needs: number; copy: string | undefined }
  // The data is from a newer Convex than this version has, so it was set aside.
  | { kind: "older_convex"; copy: string | undefined; newer: boolean }
  // `newer` if there is a newer Backup, which this version can't open.
  | { kind: "missing"; copy: string | undefined; newer: boolean }
  // `before` is the Backup of what was there, if that was made.
  | { kind: "restore_failed"; copy: string; before: string | undefined; details: string };

export type Status = { kind: "starting" } | { kind: "restoring" } | Problem;

/** How to change to another version, such as "the newer version". A published one is its compose.yaml alone. */
const putInPlace = (version: string) =>
  isPrivate ? `put ${version} in the app's folder` : `put the <code>compose.yaml</code> of ${version} in the app's folder, in place of the one there,`;
// Unlike a restart, it reads .env again.
const READ_ENV_AGAIN = `${ENGINE} compose up -d --force-recreate`;
const TRY_AGAIN = `<p>To try again, run this in the app's folder:</p>
<pre>${ENGINE} compose restart app</pre>`;

/** The Backup that the page has a button for. */
export function restorableCopy(status: Status) {
  if (status.kind === "restore_failed") return status.before;
  return status.kind === "older" || status.kind === "older_convex" || status.kind === "missing" ? status.copy : undefined;
}

/** What a page says below its heading, in HTML. The form, if there is one, takes the place of what needs a sign-in. */
function pageOf(status: Status, form: string | undefined): { heading: string; content: string; passes?: true } {
  const detailsOf = form === undefined ? showDetails : () => `<p>To see the details, sign in.</p>\n${form}`;
  const buttonFor = form === undefined ? showButton : () => `<p>To restore it, sign in.</p>\n${form}`;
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
    case "no_password":
      return {
        heading: "The app is open to your network without a password",
        content: `<p>Anyone on your network could read and change what is in it, so it doesn't open. Nothing is lost.</p>
<p>To set a password, put a line like this in the file <code>.env</code> beside <code>compose.yaml</code>, with a password of your own between the quotes:</p>
<pre>PASSWORD='correct horse battery staple'</pre>
<p>Then run this in the app's folder, and load this page again:</p>
<pre>${READ_ENV_AGAIN}</pre>
<p>To use the app on this computer only, take the line with <code>LISTEN</code> out of <code>.env</code> instead, and run the same.</p>`,
      };
    case "failed":
      return {
        heading: "The app couldn't start",
        content: `${TRY_AGAIN}
<p>If that doesn't help, the details say what went wrong.</p>
${detailsOf(status)}`,
      };
    case "not_backed_up":
      return {
        heading: `The update to data version ${status.version} didn't begin`,
        content: `<p>Nothing is lost: your data is as it was. The app makes a backup before it updates, and that failed. The disk may be full, or the <code>backups</code> folder can't be written to.</p>
${TRY_AGAIN}
${detailsOf(status)}`,
      };
    case "update_failed":
      return {
        heading: "The update didn't finish",
        content: `<p>The update to data version ${status.version} didn't finish. ${status.copy ? "Nothing is lost: a backup was made just before it." : "It carries on from where it was when you try again."}</p>
${TRY_AGAIN}
<p>To go back, ${putInPlace("the version you had before")} and run:</p>
<pre>${START_COMMAND}</pre>
${goingBackTo(status)}
${detailsOf(status)}`,
      };
    case "older":
      return {
        heading: "This version is older than your data",
        content: `<p>Nothing is lost. This version of the app can open data version ${status.version}, and yours is data version ${status.needs}. To keep everything, ${putInPlace("the newer version")} and run:</p>
<pre>${START_COMMAND}</pre>
${
  status.copy
    ? `<p>To stay with this version, restore the last backup that it can open, from ${timeIn(status.copy)}. Anything since then is lost to this version. A backup of what you have now is made first, for the newer one.</p>
${buttonFor(status.copy)}`
    : "<p>There is no backup in the <code>backups</code> folder that this version can open.</p>"
}`,
      };
    case "older_convex":
      return {
        heading: "This version has an older Convex than your data",
        content: `<p>Nothing is lost. Convex is the app's database, and an older one can't use what a newer one has opened. So your data was set aside. To keep everything, ${putInPlace("the newer version")} and run:</p>
<pre>${START_COMMAND}</pre>
${
  status.copy
    ? `<p>To stay with this version, restore the last backup that it can open, from ${timeIn(status.copy)}. Anything since then is lost to this version, and to the newer one if you go back to it later.${status.newer ? " There is a newer backup, which only the newer version can open." : ""}</p>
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
    : `<p>${status.newer ? "The backups in the <code>backups</code> folder need a newer version of the app." : "There is no backup in the <code>backups</code> folder. If you have one somewhere else, copy all of it there. Unpack one that you downloaded, and copy what is in it."}</p>
${TRY_AGAIN}`
}
<p>To start with an empty app instead, run this in the app's folder. It deletes all of the app's data${isPrivate ? ", the Claude sign-in" : ""} and the models of an Ollama beside the app:</p>
<pre>${ENGINE} compose down -v</pre>
<p>Then move the <code>backups</code> folder somewhere else, and run:</p>
<pre>${ENGINE} compose up -d</pre>`,
      };
    case "restore_failed":
      return {
        heading: "Restoring didn't finish",
        content: `<p>Nothing is lost: the backup is still in the <code>backups</code> folder, and what you had before ${status.before ? "is there too" : "stays until a backup of it is made"}.</p>
${TRY_AGAIN}
${
  status.before
    ? `<p>To go back to what you had before, restore the backup of that, from ${timeIn(status.before)}.</p>
${buttonFor(status.before)}`
    : `<p>If it fails each time, that backup may be damaged. Move the folder <code>${status.copy}</code> out of <code>backups</code>, and the app offers the one before it.</p>`
}
${detailsOf(status)}`,
      };
  }
}

/** What the version from before a failed update offers. */
function goingBackTo({ copy, forOlderConvex }: { copy: string | undefined; forOlderConvex: { copy: string | undefined } | undefined }) {
  if (forOlderConvex) {
    return `<p>That version has an older Convex, the app's database, which can't open a backup made with this one. ${
      forOlderConvex.copy
        ? `It then offers to restore the last one that it can open, from ${timeIn(forOlderConvex.copy)}. Anything since then is lost to it.`
        : "There is no older one in the <code>backups</code> folder, so that version would have nothing to open."
    }</p>`;
  }
  return copy ? `<p>It then offers to restore that backup, from ${timeIn(copy)}.</p>` : "";
}

/** The page shown while the app can't be. To a device that isn't signed in, it shows the form in place of the details and the button. */
export function statusPage(status: Status, form?: string) {
  const { heading, content, passes } = pageOf(status, form);
  return wholePage(heading, content, passes);
}

/** The page shown in place of the app to a device that isn't signed in. */
export const passwordPage = (form: string) => wholePage("Socratic Tutor", form);

/** The page shown in place of a download, if that Backup isn't there or isn't whole. */
export const missingBackupPage = () =>
  wholePage(
    "That backup can't be downloaded",
    `<p>It has been removed since, or a part of it is missing from the <code>backups</code> folder.</p>
<p><a href="/settings/backups">Back to the backups</a></p>`,
  );

/** Asks for the password, then leads to an address in the app. `wait` is in milliseconds. */
export function signInForm({ to, wasWrong, wait }: { to: string; wasWrong: boolean; wait: number }) {
  const said = [
    wasWrong ? "That isn't the password. It's in the <code>.env</code> file beside <code>compose.yaml</code>." : "",
    wait > 0 ? `Wait ${lengthOf(wait)}, then try again.` : "",
  ].filter(Boolean);
  return `<form method="post" action="/sign-in?to=${encodeURIComponent(to)}">
<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
<button>Open</button>
${said.length > 0 ? `<p role="alert">${said.join(" ")}</p>` : ""}
</form>`;
}

function lengthOf(wait: number) {
  const seconds = Math.ceil(wait / 1000);
  if (seconds > 60) return `${Math.ceil(seconds / 60)} minutes`;
  return seconds === 1 ? "1 second" : `${seconds} seconds`;
}

/** It needs no script and loads nothing. */
function wholePage(heading: string, content: string, passes = false) {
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
label { display: block }
input { font: inherit; color: inherit; background: transparent; border: 1px solid light-dark(#8494a3, #64748b); border-radius: 8px; padding: .5rem .75rem; width: 16rem; max-width: 100%; box-sizing: border-box }
</style>
<h1>${heading}</h1>
${content}
</html>
`,
  };
}

const showButton = (copy: string) =>
  `<form method="post" action="/restore/${copy}"><button>Restore that backup</button></form>`;

const showDetails = ({ details }: { details: string }) => `<h2 style="font-size:1rem">Details</h2>
<pre>${escape(details)}</pre>`;

/** In UTC, because the page can't ask the browser for its time zone. */
function timeIn(copy: string) {
  const time = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "UTC" });
  return `${time.format(timeOf(copy)).replace(" at ", ", ")} UTC`;
}

function escape(text: string) {
  return text.replaceAll(/[&<>]/g, (character) => `&#${character.charCodeAt(0)};`);
}
