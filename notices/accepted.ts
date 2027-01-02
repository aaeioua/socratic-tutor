/** Ask for no more than their text and a notice, which the image has. */
const ACCEPTED = new Set([
  "0BSD",
  "Apache-2.0",
  "Apache-2.0 WITH LLVM-exception",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "BSL-1.0",
  "BlueOak-1.0.0",
  "CC0-1.0",
  "ISC",
  "MIT",
  "MIT-0",
  "Unicode-3.0",
  "Unlicense",
  "Zlib",
]);

/** Ask for more, or are rare. Each was looked at for this one package, and notices/about.txt has what follows. */
const LOOKED_AT: Record<string, string[]> = {
  "caniuse-lite": ["CC-BY-4.0"],
  geist: ["OFL-1.1"],
  "KaTeX's fonts": ["OFL-1.1"],
  "Temml's font": ["OFL-1.1"],
  // About twenty short licences, all in its texts. None asks for source code.
  PDFium: ["LicenseRef-PDFium"],
};

/** Whether the app may be passed on with a package that has this licence, such as "(MIT OR GPL-3.0) AND ISC". */
export function isAccepted(license: string, name: string): boolean {
  const words = license.replaceAll("/", " OR ").match(/[()]|[^\s()]+/g) ?? [];
  let at = 0;

  function one(): boolean {
    if (words[at] === "(") {
      at++;
      const inner = either();
      // The bracket that closes it.
      at++;
      return inner;
    }
    let id = words[at++] ?? "";
    if (words[at] === "WITH") {
      id += ` WITH ${words[at + 1] ?? ""}`;
      at += 2;
    }
    return ACCEPTED.has(id) || (LOOKED_AT[name] ?? []).includes(id);
  }
  function all(): boolean {
    let result = one();
    while (words[at] === "AND") {
      at++;
      result = one() && result;
    }
    return result;
  }
  function either(): boolean {
    let result = all();
    while (words[at] === "OR") {
      at++;
      result = all() || result;
    }
    return result;
  }

  const result = either();
  // What can't be read, such as "SEE LICENSE IN README.md", isn't accepted.
  return result && at === words.length;
}
