/** What the steps before a merge and a split have in common. */
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
import { EstimateText, PartLine, StatusText } from "@/components/mastery";
import { Button } from "@/components/ui/button";

type After = FunctionReturnType<typeof api.mergeStep.preview>;

/** What a Concept will be. */
export function ConceptAfter({ name, label, status, estimate, parts }: After & { name: string; label: string }) {
  return (
    <>
      <div className="flex items-baseline gap-3">
        <p className="min-w-0 flex-1 wrap-anywhere">{name}</p>
        <StatusText status={status} isDue={false} />
      </div>
      <p className="text-sm text-muted-foreground">
        <EstimateText estimate={estimate} />
      </p>
      <ul aria-label={label} className="mt-2 divide-y">
        {parts.map((part) => (
          <li key={part.id} className="py-2">
            <PartLine {...part} />
          </li>
        ))}
      </ul>
    </>
  );
}

/** Both ways out of the step. They stay in view, down to the panel's edge, with why it was refused. */
export function StepButtons(props: { act: string; disabled: boolean; problem?: string; onCancel: () => void; onConfirm: () => void }) {
  return (
    <div className="sticky -bottom-6 mt-6 border-t bg-background py-3 max-md:-bottom-4">
      {props.problem && (
        <p role="alert" className="mb-3 text-sm wrap-anywhere text-destructive">
          {props.problem}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={props.onCancel}>
          Cancel
        </Button>
        <Button disabled={props.disabled} onClick={props.onConfirm}>
          {props.act}
        </Button>
      </div>
    </div>
  );
}
