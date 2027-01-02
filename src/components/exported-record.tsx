/**
 * The Learner Model as a page of its own, for an Export. It is opened from the disk, maybe years later and without a
 * connection, so it has no scripts and loads nothing. Everything in it that someone wrote goes through React or
 * `Typeset`, which keep it text.
 */
import type { FunctionReturnType } from "convex/server";
import { renderToStaticMarkup } from "react-dom/server";
import type { api } from "../../convex/_generated/api";
import { Typeset } from "@/components/typeset";
import { dateOf, SAYS, shownOutcome, STATUS, whyNothing, wordsFor } from "@/lib/record-words";
import type { Result } from "@/lib/record-words";

type ConceptDetails = FunctionReturnType<typeof api.learnerModel.get>;
type Concept = {
  _id: string;
  name: string;
  can: string;
  deleted?: true;
  /** What those were called that the Learner merged into it. */
  merged: string[];
  record: ConceptDetails;
};

// Even if something got through, the browser wouldn't run or load it.
const HEAD = `<head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Learner model</title>
<style>
:root { color-scheme: light dark; }
body { max-width: 46rem; margin: 2rem auto; padding: 0 1rem; font: 1rem/1.5 system-ui, sans-serif; overflow-wrap: break-word; }
section { margin-top: 2.5rem; border-top: 1px solid #8888; }
h3 { margin: 1.5rem 0 0.25rem; }
h3 small, h2 small, li small { font-weight: normal; opacity: 0.75; }
.answer { margin: 1rem 0 1rem 1rem; }
.answer blockquote { margin: 0.5rem 0; padding-left: 0.75rem; border-left: 2px solid #888; }
.note { margin: 0.25rem 0; font-size: 0.9rem; opacity: 0.75; }
pre, math[display="block"] { overflow-x: auto; }
</style></head>`;

/** The page from its pieces. They are made one by one, because a year of answers would stop the app's own page for long. */
export function recordPage(opening: string, sections: string[]) {
  return `<!doctype html>\n<html lang="en">${HEAD}<body>${opening}${sections.join("\n")}</body></html>\n`;
}

export function openingOf(props: { project: string; goal?: string; madeAt: number; concepts: Concept[] }) {
  return renderToStaticMarkup(<Opening {...props} />);
}

export function sectionOf(concept: Concept) {
  return renderToStaticMarkup(<ConceptSection {...concept} />);
}

function Opening({ project, goal, madeAt, concepts }: Parameters<typeof openingOf>[0]) {
  const deleted = concepts.filter((one) => one.deleted);
  return (
    <>
      <h1>{project}</h1>
      <p>Where you stood on each concept on {dateOf(madeAt)}, and the answers behind it.</p>
      {goal && <p>What you want to learn: {goal}</p>}
      <h2>Concepts</h2>
      {concepts.length === deleted.length && <p>There are none on the map.</p>}
      <Contents concepts={concepts.filter((one) => !one.deleted)} />
      {deleted.length > 0 && (
        <>
          <h2>Deleted concepts</h2>
          <Contents concepts={deleted} />
        </>
      )}
    </>
  );
}

function Contents({ concepts }: { concepts: Concept[] }) {
  return (
    <ul>
      {concepts.map(({ _id, name, record }) => (
        <li key={_id}>
          <a href={`#${_id}`}>{name}</a> <small>{STATUS[record.status].text}</small>
        </li>
      ))}
    </ul>
  );
}

function ConceptSection({ _id, name, can, deleted, merged, record }: Concept) {
  return (
    <section id={_id}>
      <h2>
        {name} <small>{STATUS[record.status].text}</small>
      </h2>
      {deleted && <p className="note">You have deleted this concept.</p>}
      <Typeset inMathML text={can} />
      {merged.length > 0 && <p className="note">Merged into this: {merged.join(", ")}.</p>}
      {record.ownWord && <p>Mastered on your own word.</p>}
      {record.corrections.length > 0 && (
        <ul>
          {record.corrections.map(({ _id, at, says }) => (
            <li key={_id}>
              You said &ldquo;{SAYS[says]}&rdquo;, {dateOf(at)}
            </li>
          ))}
        </ul>
      )}
      {record.parts.map(({ id, text, results, ...part }) => (
        <div key={id}>
          <h3>
            {text} <small>{wordsFor(part, results.length > 0)}</small>
          </h3>
          <Answers results={results} />
        </div>
      ))}
      {record.removed.map(({ id, text, results }) => (
        <div key={id}>
          <h3>
            {text} <small>Removed part</small>
          </h3>
          <Answers results={results} />
        </div>
      ))}
    </section>
  );
}

function Answers({ results }: { results: Result[] }) {
  return results.map((result) => {
    const why = whyNothing(result);
    return (
      <div key={result._id} className="answer">
        <p className="note">
          {shownOutcome(result).text}, {dateOf(result.at)}
        </p>
        <Typeset inMathML text={result.question} />
        {result.root && (
          <div className="note">
            A step towards: <Typeset inMathML text={result.root} />
          </div>
        )}
        <blockquote>
          <Typeset inMathML text={result.answer} />
        </blockquote>
        {why && <p className="note">{why}</p>}
      </div>
    );
  });
}
