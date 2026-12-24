// @mutate src/lib/receiptDocument.ts | .normalize("NFKD") |
// FTU-1365: the receipt PDF builds (real jsPDF) and its words fold to what the standard fonts draw.
import { describe, expect, it } from "vitest";
import { asciiForPdf, buildReceiptPdf, receiptFileName } from "./receiptDocument";

describe("receipt PDF", () => {
  it("folds accents, quotes and dashes to ASCII", () => {
    expect(asciiForPdf("Café “chair” – Lafayette · paid")).toBe('Cafe "chair" - Lafayette - paid');
  });
  it("names the file from the title and day", () => {
    expect(receiptFileName("Trim the hedges!", "Oct 1, 2026")).toBe("louisiana-helpr-receipt-trim-the-hedges-Oct-1-2026.pdf");
  });
  it("builds a PDF", async () => {
    const file = await buildReceiptPdf({ title: "Trim the hedges", paidOn: "Oct 1, 2026", rows: [{ label: "Total", value: "$40.00", strong: true }], generatedOn: "Dec 16, 2026" });
    expect(file.fileName.endsWith(".pdf")).toBe(true);
    expect(file.blob.size).toBeGreaterThan(1000);
    expect(atob(file.base64).startsWith("%PDF")).toBe(true);
  });
});
