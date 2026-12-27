import { sure } from "../../convex/checks";
import { fromApp } from "@/lib/stored-file";

// The Dockerfile puts these files there.
const FILES = "/pdfjs/";
// What pdf.js asks for at a time, unless it needs several parts in a row.
const PART = 65_536;

type Options = {
  /** Ends the work and lets go of the file. */
  signal: AbortSignal;
  /** Called if a part can't be had later on. pdf.js itself would wait for it for ever. */
  onFail: (error: unknown) => void;
};

/**
 * Opens the file that `sources.fileUrl` points at, through the app. Only the
 * parts that a page needs are fetched, when it is drawn.
 */
export async function openPdf(fileUrl: string, { signal, onFail }: Options) {
  const url = fromApp("file", fileUrl);
  const [pdfjs, first] = await Promise.all([
    // Only when a book is opened, because it is large and needs a browser.
    // Its build for older browsers, because the other needs the newest, which many phones lack.
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    fetchPart(url, 0, PART, signal),
  ]);
  // The book may have been closed meanwhile, and its listener below would come too late.
  signal.throwIfAborted();
  pdfjs.GlobalWorkerOptions.workerSrc = `${FILES}pdf.worker.min.mjs`;

  // pdf.js can fetch by itself, but it never asks again for a part that failed.
  const parts = new pdfjs.PDFDataRangeTransport(first.fileSize, first.bytes);
  parts.requestDataRange = (begin, end) => {
    fetchPart(url, begin, end, signal).then(
      ({ bytes }) => signal.aborted || parts.onDataRange(begin, bytes),
      (error: unknown) => signal.aborted || onFail(error),
    );
  };
  const opening = pdfjs.getDocument({
    range: parts,
    rangeChunkSize: PART,
    disableAutoFetch: true,
    disableStream: true,
    cMapUrl: `${FILES}cmaps/`,
    standardFontDataUrl: `${FILES}standard_fonts/`,
    wasmUrl: `${FILES}wasm/`,
    // The page policy blocks WebAssembly, and pdf.js has scripts that do the same.
    // Only colours made for print come out slightly different.
    useWasm: false,
  });
  signal.addEventListener("abort", () => void opening.destroy());
  return await opening.promise;
}

/** Fetches the bytes from `begin` up to `end`, and tries again while the app is restarting. */
async function fetchPart(url: string, begin: number, end: number, signal: AbortSignal) {
  for (;;) {
    let status: number | undefined;
    try {
      const answer = await fetch(url, { headers: { Range: `bytes=${begin}-${end - 1}` }, signal });
      status = answer.status;
      if (status === 206) {
        const fileSize = Number(sure(answer.headers.get("Content-Range")).split("/")[1]);
        return { bytes: new Uint8Array(await answer.arrayBuffer()), fileSize };
      }
    } catch {
      signal.throwIfAborted();
    }
    if (status && status >= 400 && status < 500) {
      throw new Error(`The file was answered with ${status}.`);
    }
    await new Promise((resolve) => void setTimeout(resolve, 1000));
    signal.throwIfAborted();
  }
}
