"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { X } from "lucide-react";
import { useId, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ActionButton } from "@/components/action-button";
import { ConceptPicker } from "@/components/concept-picker";
import { DeleteConcept } from "@/components/delete-concept";
import { MergeStep, MergeWith, useMergeStep } from "@/components/merge-concept";
import { SplitInTwo, SplitStep } from "@/components/split-concept";
import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/message-of";
import { useRename } from "@/lib/use-rename";
import { cn } from "@/lib/utils";

type LastEdit = NonNullable<FunctionReturnType<typeof api.learnerModel.get>["lastEdit"]>;
type Concept = FunctionReturnType<typeof api.concepts.list>[number];

const BOX =
  "field-sizing-content w-full resize-none rounded-md border border-input bg-background px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive";

/** Where the Learner changes a Concept's name, its Parts and what it needs, merges another into it, splits it, or deletes it. Each change is saved as it is made. */
export function EditConcept(props: Concept & { concepts: Concept[]; onDeleted: () => void }) {
  const { _id: concept, name, status, parts, concepts, onDeleted } = props;
  const nameId = useId();
  const rename = useMutation(api.conceptEdits.rename);
  const reword = useMutation(api.conceptEdits.reword);
  const removePart = useMutation(api.conceptEdits.removePart);
  const { other, suggested, choose, leave } = useMergeStep(props);
  const [splitting, setSplitting] = useState(false);

  if (other) return <MergeStep key={other._id} concept={props} other={other} suggested={suggested} onDone={leave} />;
  // Another tab may have removed a Part since.
  if (splitting && parts.length > 1) return <SplitStep concept={props} onDone={() => setSplitting(false)} />;
  return (
    <>
      <h2 className="text-lg font-semibold">Edit this Concept</h2>
      <p className="text-sm text-muted-foreground">
        Changes are saved as you make them, and the tutor has them from your next message. Your answers are kept.
      </p>

      <label htmlFor={nameId} className="mt-6 mb-2 block font-semibold">
        Name
      </label>
      <SavedBox id={nameId} value={name} save={(name) => rename({ concept, name })} />

      <h3 className="mt-6 mb-2 font-semibold">Parts</h3>
      <ul className="space-y-2">
        {parts.map(({ id: part, text }, i) => (
          <li key={part} className="flex flex-wrap items-start gap-x-2 gap-y-1">
            <div className="min-w-0 flex-1">
              <SavedBox label={`Part ${i + 1}`} value={text} save={(text) => reword({ concept, part, text })} />
            </div>
            <ActionButton
              act={() => removePart({ concept, part })}
              otherwise="It couldn't be removed. Try again."
              label={`Remove Part ${i + 1}`}
              className="mt-1.5"
            >
              <X />
            </ActionButton>
          </li>
        ))}
      </ul>
      <NewPart concept={concept} />
      {status === "mastered" && (
        <p className="mt-2 text-sm text-muted-foreground">
          If you add a Part, this Concept goes back to learning until you pass it.
        </p>
      )}
      <Prerequisites {...props} />
      {parts.length > 0 && <MergeWith {...props} choose={choose} />}
      {parts.length > 1 && <SplitInTwo onBegin={() => setSplitting(true)} />}
      <DeleteConcept concept={concept} name={name} onDeleted={onDeleted} />
      <LastEdit concept={concept} concepts={concepts} />
    </>
  );
}

function Prerequisites({ _id: concept, needs, needsAhead, concepts }: Concept & { concepts: Concept[] }) {
  const add = useMutation(api.conceptEdits.addPrerequisite);
  const remove = useMutation(api.conceptEdits.removePrerequisite);
  const isShown = (id: Id<"concepts">) => concepts.some(({ _id }) => _id === id);
  const dropped = (useQuery(api.learnerModel.get, { concept })?.dropped ?? []).filter(
    // One of them may have been deleted since.
    (link) => isShown(link.concept) && isShown(link.prerequisite),
  );
  const needed = [
    ...concepts
      .filter(({ _id }) => needs.includes(_id))
      .map(({ _id, name }) => ({ key: _id, name, from: undefined, prerequisite: { concept: _id } })),
    ...needsAhead.map((ahead) => ({
      key: `${ahead.section} ${ahead.idea}`,
      name: ahead.idea,
      from: ahead.section,
      prerequisite: ahead,
    })),
  ];

  return (
    <>
      <h3 className="mt-6 mb-2 font-semibold">Needs</h3>
      {needed.length === 0 && <p className="text-muted-foreground">Nothing on your map.</p>}
      <ul className="space-y-2">
        {needed.map(({ key, name, from, prerequisite }) => (
          <li key={key} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="min-w-0 flex-1 wrap-anywhere">
              {name} {from && <span className="text-sm text-muted-foreground">from {from}</span>}
            </p>
            <ActionButton
              act={() => remove({ concept, prerequisite })}
              otherwise="It couldn't be removed. Try again."
              label={`Remove ${name}`}
            >
              <X />
            </ActionButton>
          </li>
        ))}
      </ul>
      {dropped.map((link) => (
        <p key={`${link.concept} ${link.prerequisite}`} role="status" className="mt-2 text-sm wrap-anywhere">
          That would have gone round in a circle, so the app dropped {link.addedBy === "app" ? "its own" : "your older"}{" "}
          link: “{nameIn(concepts, link.concept)}” no longer needs “{nameIn(concepts, link.prerequisite)}”.
        </p>
      ))}
      <ConceptPicker
        label="Add a Concept that it needs"
        concepts={concepts.filter(({ _id }) => _id !== concept && !needs.includes(_id))}
        pick={(prerequisite) => add({ concept, prerequisite })}
        otherwise="It couldn't be added. Try again."
      />
    </>
  );
}

function nameIn(concepts: Concept[], id: Id<"concepts">) {
  return concepts.find(({ _id }) => _id === id)?.name;
}

/** A text that is saved when the Learner leaves its box or presses Enter. Escape puts back what was there. */
function SavedBox(props: { id?: string; label?: string; value: string; save: (text: string) => Promise<unknown> }) {
  const { draft, setDraft, save, cancel, problem } = useRename(props.value, props.save);
  return (
    <>
      <textarea
        id={props.id}
        rows={1}
        autoComplete="off"
        aria-label={props.label}
        aria-invalid={problem !== undefined}
        value={draft ?? props.value}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => void save()}
        onKeyDown={(event) => {
          if (event.key === "Escape") cancel();
          onEnter(event, () => void save());
        }}
        className={BOX}
      />
      {problem && <Problem text={problem} />}
    </>
  );
}

function NewPart({ concept }: { concept: Id<"concepts"> }) {
  const addPart = useMutation(api.conceptEdits.addPart);
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function add(event: FormEvent | KeyboardEvent) {
    event.preventDefault();
    if (adding) return;
    setAdding(true);
    setProblem(undefined);
    try {
      await addPart({ concept, text });
      setText("");
    } catch (error) {
      setProblem(messageOf(error, "The Part couldn't be added. Try again."));
    } finally {
      setAdding(false);
    }
  }

  return (
    <form onSubmit={(event) => void add(event)} className="mt-2">
      <div className="flex items-start gap-2">
        <textarea
          rows={1}
          aria-label="New Part"
          aria-invalid={problem !== undefined}
          placeholder="Add a Part"
          value={text}
          readOnly={adding}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => onEnter(event, () => void add(event))}
          className={cn(BOX, "min-w-0 flex-1")}
        />
        <Button type="submit" variant="outline" size="sm" className="mt-1.5" disabled={adding}>
          Add
        </Button>
      </div>
      {problem && <Problem text={problem} />}
    </form>
  );
}

/** The names and Parts have no lines, so Enter is done with one. Not while a word is being composed, for example in Japanese. */
function onEnter(event: KeyboardEvent, act: () => void) {
  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
  event.preventDefault();
  act();
}

function Problem({ text }: { text: string }) {
  return (
    <p role="alert" className="mt-1 text-sm text-destructive">
      {text}
    </p>
  );
}

/** The edit that can be undone now. It stays in view below the boxes, which it mustn't move, down to the panel's edge. */
function LastEdit({ concept, concepts }: { concept: Id<"concepts">; concepts: Concept[] }) {
  const last = useQuery(api.learnerModel.get, { concept })?.lastEdit;
  const undo = useMutation(api.conceptEdits.undo);
  if (!last) return null;
  return (
    <div className="sticky -bottom-6 mt-6 flex flex-wrap items-center gap-2 border-t bg-background py-3 text-sm max-md:-bottom-4">
      <p role="status" className="min-w-0 flex-1 wrap-anywhere text-muted-foreground">
        {wordsFor(last.change, concepts)}
      </p>
      <ActionButton act={() => undo({ concept, edit: last._id })} otherwise="That couldn't be undone. Try again.">
        Undo
      </ActionButton>
    </div>
  );
}

function wordsFor(change: LastEdit["change"], concepts: Concept[]) {
  switch (change.does) {
    case "rename":
      return `Renamed. It was “${change.from}”.`;
    case "reword":
      return `Part reworded. It was “${change.from}”.`;
    case "add":
      return `Part added: “${change.text}”.`;
    case "remove":
      return `Part removed: “${change.text}”.`;
    case "link":
      return `Now needs ${nameOfNeeded(change.prerequisite, concepts)}.`;
    case "unlink":
      return `No longer needs ${nameOfNeeded(change.prerequisite, concepts)}.`;
    case "merge":
      return `Merged with “${change.name}”.`;
    case "split":
      return `Split. The other Parts went to “${change.name}”.`;
    case "unmatch":
      return `“${nameIn(concepts, change.other) ?? change.name}” is a Concept of its own now.`;
    // Undoing is never the last edit.
    case "unmerge":
    case "unsplit":
    case "rematch":
      return null;
    // Not undone here, but by bringing the Concept back.
    case "delete":
    case "bring_back":
      return null;
  }
}

function nameOfNeeded(one: Extract<LastEdit["change"], { does: "link" }>["prerequisite"], concepts: Concept[]) {
  const name = "idea" in one ? one.idea : nameIn(concepts, one.concept);
  return name === undefined ? "a Concept that you have deleted" : `“${name}”`;
}
