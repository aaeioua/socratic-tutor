"use client";

import { useQuery } from "convex/react";
import { useCallback, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { BackupList } from "../../server/download";
import { RestoreFile, RestoreFromFolder } from "@/components/restore-backup";
import { Button } from "@/components/ui/button";
import { inWords } from "@/lib/in-words";
import { useLook } from "@/lib/use-look";

/** The Backups in the folder, whether the last one failed, and each to download as one file. */
export function Backups() {
  const [listed, setListed] = useState<BackupList>();
  const look = useCallback(async () => setListed(await askForList()), []);
  const { problem } = useLook(look, "The app couldn't look into the backups folder. Reload the page to try again.");
  const failedAt = useQuery(api.backups.failedAt);
  const key = useQuery(api.openRouterKey.get);

  return (
    <>
      <p className="text-muted-foreground">
        The app backs up everything in it once a day, and before each update. It keeps the copies of about a month.
      </p>
      {failedAt && (
        <p role="status" className="mt-4 text-destructive">
          The backup of {inWords(failedAt)} failed. The app tries again the next day. The disk may be full, or the{" "}
          <Folder /> folder can&apos;t be written to.
        </p>
      )}
      {listed?.notRestored && (
        <div role="alert" className="mt-4 text-destructive">
          <p>
            The backup of {inWords(listed.notRestored.time)} wasn&apos;t restored, and nothing has changed.{" "}
            {listed.notRestored.isBackedUp ? (
              "Something went wrong before it could replace what is there."
            ) : (
              <>
                What is in the app now couldn&apos;t be backed up first. The disk may be full, or the <Folder /> folder can&apos;t be written to.
              </>
            )}
          </p>
          <p className="mt-1 text-sm wrap-anywhere">{listed.notRestored.details}</p>
        </div>
      )}
      {key?.isMissing && (
        <p role="status" className="mt-4 text-destructive">
          A backup never holds a key, so your OpenRouter key has to be entered again, in Settings under Models.
        </p>
      )}
      {problem && (
        <p role="alert" className="mt-4 text-destructive">
          {problem}
        </p>
      )}
      {!listed && !problem && (
        <p role="status" className="mt-4 text-muted-foreground">
          Loading…
        </p>
      )}
      {listed && (
        <p className="mt-4 font-semibold">{listed.last === null ? "There is no backup yet." : `Last backup: ${inWords(listed.last)}`}</p>
      )}

      <section aria-labelledby="copy-elsewhere" className="mt-8">
        <h2 id="copy-elsewhere" className="font-semibold">
          Keep a copy somewhere else
        </h2>
        <p className="mt-2">
          Backups are on the same disk as the app, so they are lost if that disk is. Download one now and then, and keep it on
          another device.
        </p>
        <p className="mt-2">
          They aren&apos;t encrypted: whoever has one can read your books, photos and threads. Your keys and the Claude sign-in
          aren&apos;t in them.
        </p>
        <p className="mt-2">
          They are in the folder <Folder />, beside <Code>compose.yaml</Code> on the computer that runs the app.
        </p>
      </section>

      {listed && listed.copies.length > 0 && (
        <section aria-labelledby="backups" className="mt-8">
          <h2 id="backups" className="font-semibold">
            Backups in the folder
          </h2>
          <ul aria-labelledby="backups" className="mt-2 divide-y border-y">
            {listed.copies.map((copy) => (
              <Copy key={copy.name} {...copy} />
            ))}
          </ul>
        </section>
      )}
      <RestoreFile />
    </>
  );
}

function Copy({ name, time, size }: BackupList["copies"][number]) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
      <div className="min-w-0">
        <p>{inWords(time)}</p>
        <p className="text-sm text-muted-foreground tabular-nums">{size === null ? "A part of it is missing from the folder." : sizeInWords(size)}</p>
      </div>
      {size !== null && (
        <div className="flex gap-2">
          <RestoreFromFolder name={name} time={time} />
          {/* Not a link, because another site could have one too. See server/door.ts. */}
          <form method="post" action={`/backups/${name}`}>
            <Button type="submit" variant="outline" size="sm" aria-label={`Download the backup of ${inWords(time)}`}>
              Download
            </Button>
          </form>
        </div>
      )}
    </li>
  );
}

const Folder = () => <Code>backups</Code>;

const Code = ({ children }: { children: string }) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-sm">{children}</code>;

async function askForList() {
  const answer = await fetch("/backups", { method: "POST" });
  if (!answer.ok) throw new Error(`The list of backups didn't come: ${answer.status}`);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Written by server/download.ts.
  return (await answer.json()) as BackupList;
}

function sizeInWords(bytes: number) {
  const inMegabytes = bytes / 1e6;
  if (inMegabytes < 0.1) return "under 0.1 MB";
  const [amount, unit] = inMegabytes < 1000 ? [inMegabytes, "MB"] : [inMegabytes / 1000, "GB"];
  return `${amount.toLocaleString("en", { maximumFractionDigits: amount < 10 ? 1 : 0 })} ${unit}`;
}
