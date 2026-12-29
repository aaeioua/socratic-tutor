import { Typeset } from "@/components/typeset";

/** What is left of a Citation once its Source is removed: the sentence in the reply that it was for. */
export function RemovedCitation({ sentence }: { sentence: string }) {
  return (
    <>
      <blockquote className="border-l-2 pl-3">
        <Typeset text={sentence} />
      </blockquote>
      <p className="text-muted-foreground">The source that this sentence cites has been removed, so the place it points to is gone.</p>
    </>
  );
}
