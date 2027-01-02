import { Block, Code } from "@/components/code";

const RELEASES = "https://github.com/aaeioua/socratic-tutor/releases";

/** Which version of the app runs, and how to put another in its place. `command` starts the one in the app's folder. */
export function Version({ version, isPrivate, command }: { version: string; isPrivate: boolean; command: string }) {
  return (
    <>
      <p className="font-semibold">Version {version} of the app</p>
      <p className="mt-2 text-muted-foreground">
        {isPrivate ? "A private build, made on this computer with Claude Code inside." : "The published build."} The app doesn&apos;t look for new
        versions by itself.
      </p>

      <section aria-labelledby="update" className="mt-8">
        <h2 id="update" className="font-semibold">
          Update
        </h2>
        <ol className="mt-2 list-decimal space-y-4 pl-5">
          {isPrivate ? (
            <li>Get the new code into the app&apos;s folder.</li>
          ) : (
            <li>
              Download the new <Code>compose.yaml</Code>, and put it in the app&apos;s folder in place of the one there:{" "}
              <a href={RELEASES} target="_blank" rel="noopener noreferrer" className="wrap-anywhere underline">
                {RELEASES}
              </a>
            </li>
          )}
          <li>
            Run this in the app&apos;s folder:
            <Block>{command}</Block>
          </li>
        </ol>
        <p className="mt-4">Before the new version changes your data, the app makes a backup of it.</p>
      </section>

      <section aria-labelledby="licences" className="mt-8">
        <h2 id="licences" className="font-semibold">
          Licences
        </h2>
        <p className="mt-2">
          The app is under the MIT licence. The sample is under the licence of its book.{" "}
          <a href="/notices.txt" target="_blank" className="underline">
            All licences and notices
          </a>
        </p>
      </section>
    </>
  );
}
