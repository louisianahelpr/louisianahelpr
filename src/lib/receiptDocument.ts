/**
 * FTU-1365: an opened receipt can be saved, shared or printed as a one-page PDF (the Work record's letterhead,
 * pdfDocument.ts). The lines are the ones the opened receipt shows, already in the reader's words and figures; this
 * only lays them out. jsPDF's standard fonts are ASCII-only, so text is folded to ASCII (accents drop to their letter).
 */
import { CONTENT_W, INK, MARGIN, MUTED, VERIFICATION_EMAIL, createLetterheadPdf, finishPdf, type PdfFile } from "./pdfDocument";

export interface ReceiptDocumentInput {
  title: string;
  /** "Paid on" date, already formatted for the reader; null when the receipt has none. */
  paidOn: string | null;
  /** PRO-07: what that date is, in the reader's words ("Finished on" for a job paid before the charge day was stored). */
  dayLabel?: string;
  /** The receipt's rows in order, the total rows included, each already formatted ("$12.34"). */
  rows: { label: string; value: string; strong?: boolean }[];
  /** The receipt's own note under the lines, if any. */
  note?: string | null;
  generatedOn: string;
}

/** Fold to what jsPDF's standard fonts draw: accents to their letter, curly quotes and dashes to ASCII. */
export function asciiForPdf(s: string): string {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—−]/g, "-")
    .replace(/·/g, "-")
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "");
}

export function receiptFileName(title: string, paidOn: string | null): string {
  const slug = asciiForPdf(title).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "receipt";
  const day = asciiForPdf(paidOn ?? "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `louisiana-helpr-receipt-${slug}${day ? `-${day}` : ""}.pdf`;
}

export async function buildReceiptPdf(input: ReceiptDocumentInput): Promise<PdfFile> {
  const { doc, ink, rule, label, band, fitLines } = await createLetterheadPdf("Receipt", asciiForPdf(`Louisiana Helpr - generated ${input.generatedOn}`));
  label("For", MARGIN, 172);
  const { lines: titleLines } = fitLines(asciiForPdf(input.title), CONTENT_W, 13, 9);
  ink(INK);
  doc.text(titleLines, MARGIN, 189, { lineHeightFactor: 1.2 });
  let y = 189 + titleLines.length * 14 + 8;
  if (input.paidOn) {
    label(asciiForPdf(input.dayLabel ?? "Paid on"), MARGIN, y);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    ink(INK);
    doc.text(asciiForPdf(input.paidOn), MARGIN, y + 16);
    y += 34;
  }
  rule(y);
  y = band("Details", y) + 22;
  for (const r of input.rows) {
    doc.setFont("helvetica", r.strong ? "bold" : "normal");
    doc.setFontSize(11);
    ink(r.strong ? INK : MUTED);
    doc.text(asciiForPdf(r.label), MARGIN, y);
    ink(INK);
    doc.text(asciiForPdf(r.value), MARGIN + CONTENT_W, y, { align: "right" });
    y += 20;
  }
  rule(y - 8);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  ink(MUTED);
  const foot = [input.note ? asciiForPdf(input.note) : null, `Questions: ${VERIFICATION_EMAIL}`].filter(Boolean).join(" ");
  doc.text(doc.splitTextToSize(foot, CONTENT_W) as string[], MARGIN, y + 12, { lineHeightFactor: 1.3 });
  return finishPdf(doc, receiptFileName(input.title, input.paidOn));
}
