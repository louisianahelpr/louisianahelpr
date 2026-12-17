import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { report } from "@/lib/errorLogger";
import { useLanguage } from "@/lib/i18n/language";
import type { ReceiptDocumentInput } from "@/lib/receiptDocument";
import "@/lib/i18n/enMoneyPages";

/**
 * FTU-1365: "Save receipt" on an opened receipt: a one-page PDF (receiptDocument.ts) handed to the share sheet in the
 * app or downloaded on the web (shareFileNative, the Work record's path). The PDF code loads on the tap only.
 */
export function SaveReceiptButton({ input }: { input: () => ReceiptDocumentInput }) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const [{ buildReceiptPdf }, { shareFileNative }] = await Promise.all([import("@/lib/receiptDocument"), import("@/lib/nativeShare")]);
      const file = await buildReceiptPdf(input());
      await shareFileNative({ ...file, title: file.fileName, dialogTitle: t("mny.rc.save"), source: "receipt" });
    } catch (err) {
      report(err, { severity: "warning", tags: { source: "receipt.buildPdf" } });
      toast.error(t("mny.rc.saveFailed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button type="button" variant="outline" size="sm" onClick={() => void save()} disabled={busy} aria-busy={busy} data-receipt-save="">
      {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Download className="w-4 h-4" aria-hidden />}
      {t("mny.rc.save")}
    </Button>
  );
}
