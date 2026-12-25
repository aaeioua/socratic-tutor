import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: [...cloudflare.ignorePatterns, "convex/_generated"],
  options: { denyWarnings: true },
  // The preset turns this off. It adds, among others, most of the rules for tests.
  categories: { correctness: "error" },
  rules: {
    // How the code is written: a short branch stands on the line of its `if`.
    curly: ["error", "multi-line"],
    // How the code is written: string[], not Array<string>.
    "typescript/array-type": ["error", { default: "array" }],
    // `void` says that the value is dropped, as in the other arrow functions.
    "no-promise-executor-return": ["error", { allowVoid: true }],
    // An <output> can't hold the paragraphs and lists that have role="status", nor an <img> a canvas.
    "jsx-a11y/prefer-tag-over-role": "off",
    // The app tells its own errors apart by their class, always inside one bundle.
    "@nkzw/no-instanceof": "off",
    // A helper stands beside the one place that uses it.
    "unicorn/consistent-function-scoping": "off",
    // The lists are short, and one step after another reads better than one loop.
    "quality/no-array-filter-map": "off",
    // `unknown` says that a value still has to be checked, or that nobody uses it.
    "quality/no-unknown-returns": "off",
    "quality/no-unsafe-dictionary-type": "off",
    // Mostly JSON from the app's other half, the model server or its own files. TypeScript has
    // no way to know its type, and a check at run time would guard against the app itself.
    "typescript/no-unsafe-type-assertion": "off",
    // noUncheckedIndexedAccess makes every lookup possibly undefined. `!` says that the code
    // around it rules that out.
    "typescript/no-non-null-assertion": "off",
  },
  overrides: [
    // The Learner opens a Thread to write in it, and presses Edit to edit.
    { files: ["src/components/{message-box,thread}.tsx"], rules: { "jsx-a11y/no-autofocus": "off" } },
    // From shadcn, whose command writes them again.
    { files: ["src/components/ui/**"], rules: { "import/no-namespace": "off" } },
  ],
});
