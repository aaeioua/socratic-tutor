import type { Components, Options } from "react-markdown";
import { CitationButton, markCitations, QuoteUnder } from "@/components/citation";
import { Typeset } from "@/components/typeset";

/** Shows a message, with its page numbers as Citations. */
export function Markdown({ text }: { text: string }) {
  return <Typeset text={text} rehype={rehype} components={components} />;
}

const rehype: NonNullable<Options["rehypePlugins"]> = [markCitations];

const components: Components = {
  // Both only from `markCitations`, because HTML in a message stays text.
  cite: CitationButton,
  figure: QuoteUnder,
};
