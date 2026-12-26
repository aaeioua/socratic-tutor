"use client";

import { useMutation } from "convex/react";
import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { messageOf } from "@/lib/message-of";

// How long the Learner pauses before what they wrote is saved.
const SAVE_AFTER_MS = 800;

/** One of the two texts, for this Project or for every one. It is saved while the Learner writes. */
export function InstructionsBox(props: { project?: Id<"projects">; written: string; children: ReactNode }) {
  const { project, written, children } = props;
  const id = useId();
  const write = useMutation(api.instructions.save);
  // What the Learner is changing it to, until that is saved.
  const [draft, setDraft] = useState<string>();
  const [wasSaved, setWasSaved] = useState(false);
  const [problem, setProblem] = useState<string>();
  // It goes on when the Learner leaves the page, so nothing is lost by that.
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const save = async (text: string) => {
    timer.current = undefined;
    try {
      await write({ project, text });
      setProblem(undefined);
      setWasSaved(true);
      // Unless they have gone on writing.
      setDraft((now) => (now === text ? undefined : now));
    } catch (error) {
      setProblem(messageOf(error, "This couldn't be saved. Change it to try again."));
    }
  };
  const change = (text: string) => {
    setDraft(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(text), SAVE_AFTER_MS);
  };
  const saveNow = () => {
    if (timer.current === undefined || draft === undefined) return;
    clearTimeout(timer.current);
    void save(draft);
  };

  const holds = `It holds from your next message, in every Thread${project ? " of this Project" : ""}.`;
  return (
    <>
      <p className="mb-6 text-sm text-muted-foreground">{children}</p>
      <label htmlFor={id} className="mb-2 block font-semibold">
        How the tutor should write
      </label>
      <textarea
        id={id}
        rows={8}
        aria-describedby={`${id}-about`}
        aria-invalid={problem !== undefined}
        placeholder="Write your instructions here"
        value={draft ?? written}
        onChange={(event) => change(event.target.value)}
        onBlur={saveNow}
        className="field-sizing-content max-h-[60vh] min-h-48 w-full resize-none rounded-md border border-input bg-background px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive"
      />
      <div className="mt-2 min-h-10 text-sm">
        {problem ? (
          <p role="alert" className="text-destructive">
            {problem}
          </p>
        ) : (
          <p role="status" className="text-muted-foreground">
            {draft !== undefined ? "Saving…" : `${wasSaved ? "Saved." : "Saved as you write."} ${holds}`}
          </p>
        )}
      </div>
      <div id={`${id}-about`} className="mt-4 space-y-4 text-sm">
        <p>
          This changes how the tutor writes: its language, tone, length, level, examples, notation and emphasis. When it explains in
          full, whether it asks for reasons and who leads are set below.
        </p>
        <div>
          <p>Nothing you write here changes these:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            <li>&ldquo;Just tell me&rdquo; always gets you the answer.</li>
            <li>How your answers are judged, and when a Concept is mastered.</li>
            <li>The tutor says when something isn&apos;t from your Sources.</li>
            <li>It explains a new Concept first when you say that you don&apos;t know it.</li>
          </ul>
        </div>
        <p>A new Thread doesn&apos;t remember earlier ones, so put lasting facts about yourself here. What you ask for in a Thread holds only there, and wins over this.</p>
      </div>
    </>
  );
}
