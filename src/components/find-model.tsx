"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { finder } from "@/lib/plain";

/** Finds one of OpenRouter's models by typing some of its name. A press on it picks it. */
export function FindModel(props: { label: string; models: { model: string; name?: string }[]; pick: (model: string) => void; close: () => void }) {
  const { label, models, pick, close } = props;
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const isWanted = finder(text);
  const found = models.filter(({ model, name = "" }) => isWanted(`${name} ${model}`));

  // The Learner has just asked for it.
  useEffect(() => box.current?.focus(), []);

  return (
    <div className="mt-3 rounded-md border p-3">
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          ref={box}
          id={id}
          type="text"
          autoComplete="off"
          placeholder="Search by name or maker"
          value={text}
          onChange={({ target }) => setText(target.value)}
          className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 thumb:h-11"
        />
        <Button type="button" variant="outline" onClick={close}>
          Cancel
        </Button>
      </div>
      {found.length > 0 ? (
        <ul aria-label="Models found" className="mt-2 max-h-60 overflow-y-auto text-sm">
          {found.map(({ model, name }) => (
            <li key={model}>
              <button
                type="button"
                onClick={() => pick(model)}
                className="w-full rounded-md px-2.5 py-1.5 text-left wrap-anywhere hover:bg-secondary thumb:min-h-11"
              >
                {name} <span className="text-muted-foreground">{model}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          No model that can do this job has that in its name.
        </p>
      )}
    </div>
  );
}
