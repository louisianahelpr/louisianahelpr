/**
 * The seller's donation receipts as a PDF (fix queue 12-03, DEC-523): one page, or more when the list is long.
 *
 * "Save receipt" used to call window.print(). That does nothing in the iPhone app (WKWebView has no print UI; see
 * canPrintDocument in src/lib/fileExport.ts) and on the web it printed the whole Selling tab. This builds real PDF
 * bytes with only the receipts on them (the item, the day, the charity's name and address, and the "it doesn't
 * state a value" line), and DonationReceipts hands them to shareFileNative: the share sheet in the app, a download
 * on the web. The letterhead is the shared one from pdfDocument.ts.
 */
import { CONTENT_W, INK, MARGIN, MUTED, PAGE_H, createLetterheadPdf, finishPdf, type PdfFile } from "@/lib/pdfDocument";
import type { MyDonation } from "./donate";
import { getLang, t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSellTabs";

/** One receipt row, in the words the card on screen uses. */
export interface DonationReceiptLine {
  item: string;
  /** "Your Helpr took it to <charity>, <address>, on <Nov 17, 2026>." */
  line: string;
}

function receiptDate(iso: string): string {
  return new Date(iso).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** Only rows that are receipts (the job that took them was completed). */
export function donationReceiptLines(rows: MyDonation[]): DonationReceiptLine[] {
  return rows
    .filter((d) => d.receipt && d.donated_at)
    .map((d) => ({
      item: d.item_title,
      line: t("dsl.don.tookIt", { name: d.partner_name, address: d.partner_address, date: receiptDate(d.donated_at!) }),
    }));
}

/** `donation-receipts-2026-12-03.pdf`. */
function donationReceiptsFileName(now: Date): string {
  return `donation-receipts-${now.toISOString().slice(0, 10)}.pdf`;
}

/** jsPDF's built-in faces are Latin-1: anything outside it (an emoji in a title) would print as a wrong glyph. */
function latin1(s: string): string {
  return s.replace(/[–—]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[\u0100-\u{10FFFF}]/gu, "");
}

/**
 * FTUD-349 (12-11): the PDF names the donor (the signed-in seller's name, when the profile has one) and says plainly
 * that Louisiana Helpr made the record, not the charity. No value and no tax words are ever added.
 */
export async function buildDonationReceiptsPdf(rows: MyDonation[], now: Date = new Date(), donorName?: string | null): Promise<PdfFile> {
  const lines = donationReceiptLines(rows);
  const { doc, ink, band, y: top } = await createLetterheadPdf(latin1(t("dsl.don.receipts")), latin1(receiptDate(now.toISOString())));
  let y = top + 20;
  const donor = donorName?.trim();
  if (donor) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    ink(INK);
    doc.text(latin1(t("dsl.don.pdfDonor", { name: donor })), MARGIN, y);
    y += 22;
  }
  y = band(latin1(t("dsl.don.pdfItems", { n: lines.length })), y) + 22;
  for (const r of lines) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    const itemLines = doc.splitTextToSize(latin1(r.item), CONTENT_W) as string[];
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    const bodyLines = doc.splitTextToSize(latin1(r.line), CONTENT_W) as string[];
    // DEC-523 review: a full page goes on to a new one (it used to stop, silently leaving receipts off a tax record).
    if (y + (itemLines.length + bodyLines.length) * 13 > PAGE_H - 80) {
      doc.addPage();
      y = MARGIN + 16;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    ink(INK);
    doc.text(itemLines, MARGIN, y);
    y += itemLines.length * 13;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    ink(MUTED);
    doc.text(bodyLines, MARGIN, y);
    y += bodyLines.length * 13 + 10;
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  ink(MUTED);
  const recordLines = doc.splitTextToSize(latin1(`${t("dsl.don.record")} ${t("dsl.don.pdfFrom")}`), CONTENT_W) as string[];
  if (y + 8 + recordLines.length * 13 > PAGE_H - 60) {
    doc.addPage();
    y = MARGIN + 16;
  }
  doc.text(recordLines, MARGIN, y + 8);
  return finishPdf(doc, donationReceiptsFileName(now));
}
