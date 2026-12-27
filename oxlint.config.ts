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
  },
  overrides: [
    // The preset has it so for *.test.ts, with most rules about types. A wrong one fails the test.
    {
      files: ["**/*.test.ts", "tests/**", "cases/**"],
      rules: { "typescript/no-non-null-assertion": "off", "typescript/no-unsafe-type-assertion": "off" },
    },
    // The Learner opens a Thread to write in it, and presses Edit or a line to edit.
    { files: ["src/components/{message-box,own-message,checked-lines}.tsx"], rules: { "jsx-a11y/no-autofocus": "off" } },
    // From shadcn, whose command writes them again.
    { files: ["src/components/ui/**"], rules: { "import/no-namespace": "off" } },
  ],
});
