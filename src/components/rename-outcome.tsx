import { ActionButton } from "@/components/action-button";

/** Under a name: why a new one wasn't saved, or the one it had, with Undo. */
export function RenameOutcome(props: { problem?: string; before?: string; undo: () => Promise<void> }) {
  const { problem, before, undo } = props;
  return (
    <>
      {problem && (
        <p role="alert" className="text-destructive">
          {problem}
        </p>
      )}
      {before !== undefined && (
        <>
          <p role="status" className="min-w-0 wrap-anywhere text-muted-foreground">
            Saved. It was &ldquo;{before}&rdquo;.
          </p>
          <ActionButton act={undo} otherwise="The old name couldn't be saved. Try again.">
            Undo
          </ActionButton>
        </>
      )}
    </>
  );
}
