"use client";

import { useId, useState } from "react";
import type { Id } from "../../convex/_generated/dataModel";
import { messageOf } from "@/lib/message-of";
import { finder } from "@/lib/plain";

/** Finds one of these Concepts by typing some of its name. A press on it picks it. */
export function ConceptPicker(props: {
  label: string;
  concepts: { _id: Id<"concepts">; name: string }[];
  pick: (concept: Id<"concepts">) => Promise<unknown>;
  otherwise: string;
}) {
  const { label, concepts, pick, otherwise } = props;
  const id = useId();
  const [text, setText] = useState("");
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState<string>();
  const isTyped = text.trim() !== "";
  const isWanted = finder(text);
  const found = concepts.filter(({ name }) => isWanted(name));

  async function choose(concept: Id<"concepts">) {
    setPicking(true);
    setProblem(undefined);
    try {
      await pick(concept);
      setText("");
    } catch (error) {
      setProblem(messageOf(error, otherwise));
    } finally {
      setPicking(false);
    }
  }

  return (
    <div className="mt-3">
      <label htmlFor={id} className="mb-1 block text-sm">
        {label}
      </label>
      <input
        id={id}
        type="text"
        autoComplete="off"
        placeholder="Search your concepts"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setProblem(undefined);
        }}
        className="w-full rounded-md border border-input bg-background px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
      />
      {problem && (
        <p role="alert" className="mt-1 text-sm wrap-anywhere text-destructive">
          {problem}
        </p>
      )}
      {isTyped && found.length > 0 && (
        <ul aria-label="Concepts found" className="mt-1 max-h-60 overflow-y-auto rounded-md border p-1">
          {found.map(({ _id, name }) => (
            <li key={_id}>
              <button
                type="button"
                disabled={picking}
                onClick={() => void choose(_id)}
                className="w-full rounded-md px-2.5 py-1.5 thumb:min-h-11 text-left wrap-anywhere hover:bg-secondary"
              >
                {name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {isTyped && found.length === 0 && (
        <p role="status" className="mt-1 text-sm text-muted-foreground">
          No other concept has that in its name.
        </p>
      )}
    </div>
  );
}
