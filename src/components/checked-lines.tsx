"use client";

import type { Element, ElementContent, Root } from "hast";
import { useState } from "react";
import type { Components, Options } from "react-markdown";
import { GAP } from "../../convex/photoReading";
import { Typeset } from "@/components/typeset";
import { useTouch } from "@/lib/phone";

type CheckedLinesProps = {
  lines: string[];
  onChange: (lines: string[]) => void;
  disabled: boolean;
};

/** What was read in a photo, line by line. Pressing a line edits it. */
export function CheckedLines({ lines, onChange, disabled }: CheckedLinesProps) {
  const isTouch = useTouch();
  const [editing, setEditing] = useState<number>();

  // Lines keep their places, also emptied ones, or a press on another one could land on a third.
  const finish = () => setEditing(undefined);

  return (
    <ol className="space-y-0.5">
      {lines.map((line, i) => (
        // Its place is all that a line has of its own.
        <li key={i}>
          {editing === i ? (
            <textarea
              autoFocus
              rows={1}
              aria-label={`Line ${i + 1}`}
              value={line}
              onChange={(event) => onChange(lines.with(i, event.target.value))}
              onBlur={finish}
              onKeyDown={(event) => {
                // As in the message box, where it sends.
                if (isTouch || event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                finish();
              }}
              className="field-sizing-content block w-full resize-none rounded-md border border-input bg-background px-2 py-1 font-mono text-sm outline-none focus-visible:border-ring"
            />
          ) : (
            <button type="button" aria-label={`Edit line ${i + 1}: ${line}`} disabled={disabled} onClick={() => setEditing(i)} className={LINE}>
              {line.trim() === "" ? (
                <span className="text-muted-foreground">Left out. Press to write something.</span>
              ) : (
                <Typeset text={line} rehype={rehype} components={components} />
              )}
            </button>
          )}
        </li>
      ))}
    </ol>
  );
}

const LINE =
  "block w-full rounded-md border border-transparent px-2 py-1 text-left outline-none thumb:min-h-11 hover:bg-accent focus-visible:border-ring";

// A link can't stand in a button.
const components: Components = { a: ({ children }) => <>{children}</> };

const rehype: NonNullable<Options["rehypePlugins"]> = [markGaps];

// The colours of a marker in both themes. A formula takes no class.
const MARKED_GAP = String.raw`{\colorbox{#fef08a}{\textcolor{#17212b}{${GAP}}}}`;

/** Puts each gap into a `mark`, or into a coloured box if it is in a formula. */
function markGaps() {
  return (tree: Root) => {
    const visit = (parent: Root | Element, isMaths: boolean) => {
      const children = parent.children.flatMap((child): ElementContent[] => {
        if (child.type === "doctype") return [];
        if (child.type === "element") visit(child, isMaths || isFormula(child));
        if (child.type !== "text" || !child.value.includes(GAP)) return [child];
        // In \sqrt[?]{x}, the brackets aren't those of a gap.
        if (isMaths) return [{ ...child, value: child.value.replaceAll(/(?<!\\sqrt)\[\?\]/g, () => MARKED_GAP) }];
        return child.value.split(GAP).flatMap((value, i) => {
          const text = { type: "text", value } as const;
          const mark: Element = { type: "element", tagName: "mark", properties: {}, children: [{ type: "text", value: GAP }] };
          return i === 0 ? [text] : [mark, text];
        });
      });
      parent.children = children;
    };
    visit(tree, false);
  };
}

function isFormula({ properties }: Element) {
  const { className } = properties;
  return Array.isArray(className) && className.some((name) => name === "math-inline" || name === "math-display");
}
