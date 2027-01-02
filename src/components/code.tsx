import type { ReactNode } from "react";

/** The name of a file, a command or a setting inside a sentence. */
export const Code = ({ children }: { children: ReactNode }) => (
  <code className="rounded bg-muted px-1 py-0.5 font-mono text-sm wrap-anywhere">{children}</code>
);

/** Something to copy whole. A long line breaks, so that nothing scrolls sideways. */
export const Block = ({ children }: { children: string }) => (
  <pre className="my-2 rounded-md border bg-muted p-3 font-mono text-sm wrap-anywhere whitespace-pre-wrap select-all">
    {children}
  </pre>
);
