// What the tests about texts and web pages share. The test has to use fake timers.
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { learnerApp } from "./chapterBook";
import type { Reply } from "./chapterBook";

/** The Chapters that the model finds, by their entries in the contents. */
export const chaptersAt = (...entries: number[]): Reply => [
  JSON.stringify({ entries: entries.map((n) => ({ n, kind: "chapter" })) }),
];

/** A Learner who adds texts. */
export function textApp() {
  const app = learnerApp();
  const stored = (content: string | Uint8Array<ArrayBuffer>) => app.t.run((ctx) => ctx.storage.store(new Blob([content])));
  const { learner } = app;
  return {
    ...app,
    stored,
    async start(content: string | Uint8Array<ArrayBuffer>, fileName = "Notes.md") {
      return await learner.mutation(api.projects.create, { file: await stored(content), fileName });
    },
    async add(project: Id<"projects">, content: string | Uint8Array<ArrayBuffer>, fileName: string) {
      return await learner.mutation(api.sources.add, { project, file: await stored(content), fileName });
    },
    /** The Project's first Source, once it has been read or refused. */
    async read(project: Id<"projects">) {
      const sources = await app.until(
        () => learner.query(api.sources.list, { project }),
        (sources) => sources.every(({ status }) => status === "ready" || status === "failed"),
      );
      return sources[0]!;
    },
    async chapters(source: Id<"sources">) {
      const { chapters } = await app.until(
        () => learner.query(api.chapters.list, { source }),
        ({ state }) => state === "found",
      );
      return chapters;
    },
    /** The tutor's last reply, once it is written. */
    async replyIn(thread: Id<"threads">) {
      const read = async () => {
        const paginationOpts = { numItems: 10, cursor: null };
        return (await learner.query(api.messages.list, { thread, paginationOpts })).page[0]!;
      };
      return await app.until(read, ({ role, status, startsAgain }) => role === "tutor" && status !== "writing" && !startsAgain);
    },
    /** All that the book panel shows of a text. */
    async shown(source: Id<"sources">) {
      const pieces = await learner.query(api.textBook.pieces, { source, first: 1, last: 40 });
      return pieces.map(({ text }) => text).join("\n\n");
    },
  };
}
