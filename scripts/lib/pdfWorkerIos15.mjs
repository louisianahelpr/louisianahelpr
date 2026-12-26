/**
 * pdf.js ships its worker (even the legacy build) with one class static block, which Safari and iOS read only from
 * 16.4: on an older phone the whole worker is a syntax error and a PDF never draws. The worker is copied as a file
 * (`?url`), so the build target never touches it. This writes the block as a static field, which iOS 14.1 reads: same
 * expression, same moment, same `this`. Used by vite.config.ts (pdf-worker-ios15) and check-bundle-console-log.mjs.
 */
export const PDF_WORKER_ID = "pdfjs-dist/legacy/build/pdf.worker.min.mjs";
const BLOCK = /static\{("undefined"==typeof window&&[^{};]*?this\.initializeFromPort\(self\))\}/g;

/** @param {string} code */
export function pdfWorkerForIos15(code) {
  const found = code.match(BLOCK)?.length ?? 0;
  if (found !== 1) {
    throw new Error(`pdfWorkerForIos15: expected pdf.js's one start-up static block, found ${found}. pdfjs-dist changed: read its worker and update scripts/lib/pdfWorkerIos15.mjs.`);
  }
  return code.replace(BLOCK, "static _lhStart=($1);");
}
