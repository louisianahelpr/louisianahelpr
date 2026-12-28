/**
 * R5 receipts (HOM-42): one rent receipt as a PDF on the Helpr letterhead, the same document for both sides. It names
 * who paid, who was paid, the street and which rent it covers. Web: a download. Native: the share sheet (save to Files,
 * print, send), both through shareFileNative. Every failure is told and reported.
 */
import { toast } from "sonner";
import { report } from "@/lib/errorLogger";
import { shareFileNative } from "@/lib/nativeShare";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { CONTENT_W, INK, MARGIN, MUTED, createLetterheadPdf, finishPdf, type PdfFile } from "@/lib/pdfDocument";
import { normalizeSignature } from "./leaseTemplate";
import { rentReceiptFileName, rentReceiptRows, type RentLedger, type RentPayment } from "./rent";

/** Plain ASCII only: jsPDF's built-in faces have no slot for anything else (pdfDocument.ts). */
async function buildRentReceiptPdf(l: RentLedger, p: RentPayment): Promise<PdfFile> {
  const { doc, ink, rule, y: top } = await createLetterheadPdf("Rent Receipt", `Receipt no. ${p.id.slice(0, 8).toUpperCase()}`);
  let y = top + 26;
  for (const [label, value] of rentReceiptRows(l, p)) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    ink(MUTED);
    doc.text(label.toUpperCase(), MARGIN, y, { charSpace: 0.6 });
    y += 15;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    ink(INK);
    const lines = doc.splitTextToSize(normalizeSignature(value) || "-", CONTENT_W) as string[];
    doc.text(lines, MARGIN, y, { lineHeightFactor: 1.3 });
    y += lines.length * 15 + 10;
  }
  rule(y);
  doc.setFontSize(8.5);
  ink(MUTED);
  const note = "Rent is paid directly between the tenant and the landlord. Louisiana Helpr keeps the record they both see.";
  doc.text(doc.splitTextToSize(note, CONTENT_W) as string[], MARGIN, y + 18, { lineHeightFactor: 1.35 });
  return finishPdf(doc, rentReceiptFileName(p));
}

export async function saveRentReceipt(l: RentLedger, p: RentPayment): Promise<void> {
  try {
    const file = await buildRentReceiptPdf(l, p);
    const outcome = await shareFileNative({ ...file, title: t("hm.rec.title"), dialogTitle: t("hm.rec.save"), source: "rentReceipt", suppressDownloadConfirmation: true });
    // The bare callable: an action-less toast.success renders nothing (toastPolicy).
    if (outcome === "downloaded") toast(t("hm.rec.downloaded"), { description: file.fileName });
  } catch (err) {
    report(err, { severity: "error", tags: { source: "rentReceipt.pdf" } });
    toast.error(t("hm.rec.failed"));
  }
}
