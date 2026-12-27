"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ConceptPicker } from "@/components/concept-picker";
import { EstimateText, PartLine, StatusText } from "@/components/mastery";
import { ProblemText } from "@/components/problem";
import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/message-of";
import { nothingToLose } from "@/lib/unsaved";

type Concept = FunctionReturnType<typeof api.concepts.list>[number];
type Suggested = FunctionReturnType<typeof api.mergeStep.suggest>;
type Pairs = Extract<Suggested, { pairs: unknown }>["pairs"];
type Chosen = { other: Id<"concepts">; suggested?: Suggested };

/** Which Concept the Learner has chosen to merge into this one, and what a model says of their Parts. */
export function useMergeStep({ _id: concept, concepts }: Concept & { concepts: Concept[] }) {
  const suggest = useAction(api.mergeStep.suggest);
  const [chosen, setChosen] = useState<Chosen>();

  async function ask(other: Id<"concepts">) {
    let suggested: Suggested;
    try {
      suggested = await nothingToLose(suggest({ concept, other }));
    } catch (error) {
      suggested = { problem: { message: messageOf(error, "The app couldn't ask which Parts are the same.") } };
    }
    setChosen((now) => (now?.other === other ? { other, suggested } : now));
  }

  return {
    // Another tab may have deleted it since, or have merged it.
    other: concepts.find(({ _id }) => _id === chosen?.other),
    suggested: chosen?.suggested,
    choose: (other: Id<"concepts">) => {
      setChosen({ other });
      void ask(other);
    },
    leave: () => setChosen(undefined),
  };
}

/** Where the Learner chooses the Concept to merge into this one. */
export function MergeWith({ _id, name, concepts, choose }: Concept & { concepts: Concept[]; choose: (other: Id<"concepts">) => void }) {
  return (
    <>
      <h3 className="mt-6 mb-2 font-semibold">Merge</h3>
      <p className="text-sm text-muted-foreground wrap-anywhere">
        If another Concept is the same as this one, merge it into &ldquo;{name}&rdquo;. You see the result before anything changes.
      </p>
      <ConceptPicker
        label="Merge another Concept into this one"
        concepts={concepts.filter((one) => one._id !== _id && one.parts.length > 0)}
        pick={async (other) => choose(other)}
        otherwise="It couldn't be chosen. Try again."
      />
    </>
  );
}

/** The step before a merge: which Parts are the same, and what the Concept will be. Nothing changes until it is confirmed. */
export function MergeStep(props: { concept: Concept; other: Concept; suggested?: Suggested; onDone: () => void }) {
  const { concept, other, suggested, onDone } = props;
  const merge = useMutation(api.conceptEdits.merge);
  const heading = useRef<HTMLHeadingElement>(null);
  // The Learner's own choices win over a suggestion that comes later.
  const [own, setOwn] = useState<Pairs>();
  const [merging, setMerging] = useState(false);
  const [problem, setProblem] = useState<string>();
  const isPart = ({ parts }: Concept, id: string) => parts.some((part) => part.id === id);
  // Another tab may have removed a Part since.
  const pairs = (own ?? (suggested && "pairs" in suggested ? suggested.pairs : [])).filter(
    ({ part, same }) => isPart(other, part) && isPart(concept, same),
  );
  const args = { concept: concept._id, other: other._id, pairs };
  const now = useQuery(api.mergeStep.preview, args);
  const [after, setAfter] = useState(now);
  // The last one stays until that for the new pairs is there.
  if (now && now !== after) setAfter(now);

  // This takes the place of a long screen, whose end was in view.
  useEffect(() => heading.current?.focus(), []);

  function pair(part: string, same: string) {
    const others = pairs.filter((one) => one.part !== part);
    setOwn(same === "" ? others : [...others, { part, same }]);
  }

  async function confirm() {
    setMerging(true);
    setProblem(undefined);
    try {
      await merge(args);
      onDone();
    } catch (error) {
      setProblem(messageOf(error, "The Concepts couldn't be merged. Try again."));
      setMerging(false);
    }
  }

  return (
    <>
      <h2 ref={heading} tabIndex={-1} className="scroll-mt-20 text-lg font-semibold wrap-anywhere outline-none">
        Merge &ldquo;{other.name}&rdquo; into &ldquo;{concept.name}&rdquo;?
      </h2>
      <p className="text-sm text-muted-foreground wrap-anywhere">
        &ldquo;{concept.name}&rdquo; keeps its name and gets the other&apos;s answers, pages and links. Nothing changes until you
        press Merge, and you can undo it after that.
      </p>

      <h3 className="mt-6 mb-2 font-semibold wrap-anywhere">Parts of &ldquo;{other.name}&rdquo;</h3>
      <div role="status" className="mb-3 text-sm text-muted-foreground">
        {own || suggested
          ? "Answers to two Parts that are the same count as answers to one."
          : "Looking for Parts that are the same. You can also choose them yourself."}
        {!own && suggested && "problem" in suggested && (
          <p className="mt-1 text-foreground">
            <ProblemText {...suggested.problem} /> You can choose the Parts that are the same yourself.
          </p>
        )}
        {!own && suggested && "pairs" in suggested && (
          <p className="mt-1">{pairs.length > 0 ? "These are suggestions, which you can change." : "No Parts seem to be the same."}</p>
        )}
      </div>
      <ul className="space-y-4">
        {other.parts.map(({ id, text }) => (
          <li key={id}>
            <SamePart
              text={text}
              parts={concept.parts}
              same={pairs.find(({ part }) => part === id)?.same ?? ""}
              onChange={(same) => pair(id, same)}
            />
          </li>
        ))}
      </ul>

      <h3 className="mt-6 mb-2 font-semibold">After the merge</h3>
      {after && (
        <>
          <div className="flex items-baseline gap-3">
            <p className="min-w-0 flex-1 wrap-anywhere">{concept.name}</p>
            <StatusText status={after.status} isDue={false} />
          </div>
          <p className="text-sm text-muted-foreground">
            <EstimateText estimate={after.estimate} />
          </p>
          <ul aria-label="Parts after the merge" className="mt-2 divide-y">
            {after.parts.map((part) => (
              <li key={part.id} className="py-2">
                <PartLine {...part} />
              </li>
            ))}
          </ul>
        </>
      )}

      {/* It stays in view, down to the panel's edge, with why the merge was refused. */}
      <div className="sticky -bottom-6 mt-6 border-t bg-background py-3 max-md:-bottom-4">
        {problem && (
          <p role="alert" className="mb-3 text-sm wrap-anywhere text-destructive">
            {problem}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <Button disabled={merging || !now || !(own || suggested)} onClick={() => void confirm()}>
            Merge
          </Button>
        </div>
      </div>
    </>
  );
}

/** One of the other Concept's Parts, with a choice of the Part that it is the same as. */
function SamePart(props: { text: string; parts: Concept["parts"]; same: string; onChange: (same: string) => void }) {
  const id = useId();
  return (
    <>
      <label htmlFor={id} className="block wrap-anywhere">
        {props.text}
      </label>
      <select
        id={id}
        value={props.same}
        onChange={(event) => props.onChange(event.target.value)}
        className="mt-1 h-9 thumb:h-11 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <option value="">Keep as a Part of its own</option>
        {props.parts.map(({ id, text }) => (
          <option key={id} value={id}>
            Same as: {text}
          </option>
        ))}
      </select>
    </>
  );
}
