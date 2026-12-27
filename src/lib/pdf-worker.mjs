// pdf.js's worker, served with the other files that pdf.js needs. The Dockerfile puts it there.
// Where no worker can start, pdf.js imports this file on the page and uses what it exports.
export * from "./pdf.worker.min.mjs";

// Closed while it loads, pdf.js throws these where nothing catches them, so they
// would show as errors on the page. Only closing makes them.
const FROM_CLOSING = new Set(["Error: Worker was terminated", "AbortException: Worker was terminated."]);

addEventListener("unhandledrejection", (event) => {
  const { name, message } = event.reason ?? {};
  if (FROM_CLOSING.has(`${name}: ${message}`)) event.preventDefault();
});
