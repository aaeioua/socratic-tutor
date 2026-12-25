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
    // Off until each is looked at in a commit of its own.
    "@nkzw/no-instanceof": "off",
    "import/consistent-type-specifier-style": "off",
    "import/no-namespace": "off",
    "jsx-a11y/no-autofocus": "off",
    "jsx-a11y/prefer-tag-over-role": "off",
    "preserve-caught-error": "off",
    "quality/no-array-filter-map": "off",
    "quality/no-unknown-returns": "off",
    "quality/no-unsafe-dictionary-type": "off",
    "react/set-state-in-effect": "off",
    "typescript/no-non-null-assertion": "off",
    "typescript/no-unnecessary-type-assertion": "off",
    "typescript/no-unsafe-type-assertion": "off",
    "unicorn/consistent-function-scoping": "off",
    "unicorn/prefer-number-properties": "off",
    "unicorn/prefer-set-has": "off",
    "unicorn/prefer-string-raw": "off",
    "unicorn/prefer-string-replace-all": "off",
  },
});
