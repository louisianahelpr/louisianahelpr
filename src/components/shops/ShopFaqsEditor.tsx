/**
 * SH12: the owner's FAQs on /shops/mine (migration 20261019072541). Saves on
 * its own, like the pickup address. Up to 10 questions; the server refuses
 * phone numbers, emails and links (members reach the shop with Message).
 * SHO-041: `lockedNote` (a hidden shop, or Shops paused for the owner) disables "Save questions" and says why; the
 * server refuses the save then (shop_hidden / shop_strikes_blocked).
 */
import { useEffect, useState } from "react";
import { useReportUnsaved } from "./unsavedSections";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { cleanFaqs, FAQ_ANSWER_MAX, FAQ_MAX, FAQ_QUESTION_MAX, fetchShopFaqs, sameFaqs, saveMyShopFaqs, type ShopFaq } from "@/lib/shops/faqs";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import "@/lib/i18n/enShopEdit";
import { useSavedNote } from "./useSavedNote";

export default function ShopFaqsEditor({ shopId, lockedNote = null }: { shopId: string; lockedNote?: string | null }) {
  const qc = useQueryClient();
  const { t } = useLanguage();
  const key = ["shops", "faqs", shopId];
  const current = useQuery({ queryKey: key, queryFn: () => fetchShopFaqs(shopId) });
  const [rows, setRows] = useState<ShopFaq[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (loaded || !current.data) return;
    setRows(current.data);
    setLoaded(true);
  }, [current.data, loaded]);

  // SHO-039: a success toast never shows (toastPolicy), so the section says "Saved." under its button for a moment.
  const [savedNote, showSaved] = useSavedNote();
  const save = useMutation({
    mutationFn: async () => {
      const sent = cleanFaqs(rows);
      return { n: await saveMyShopFaqs(sent), sent };
    },
    onSuccess: ({ n, sent }) => {
      // SHO-039: the form and the cache now hold what the server kept (trimmed, blank rows gone), so the section is
      // no longer "unsaved" while the refetch is on its way.
      setRows(sent);
      qc.setQueryData(key, sent);
      showSaved(n === 0 ? t("shb.faqs.removed") : t("shb.faqs.saved"));
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  // S2-041: unsaved questions are named before the main save leaves the page. SHO-039: compared field by field on
  // the cleaned rows (never JSON.stringify: the server sends the keys in another order).
  useReportUnsaved(t("sed.faq.title"), loaded && !sameFaqs(cleanFaqs(rows), cleanFaqs(current.data ?? [])));
  const setRow = (i: number, patch: Partial<ShopFaq>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4" aria-labelledby="shop-faqs-heading" data-testid="shop-faqs-editor">
      <div className="space-y-1">
        <h2 id="shop-faqs-heading" className="text-base font-semibold">{t("sed.faq.title")}</h2>
        <p className="text-ds-13 text-muted-foreground">{t("sed.faq.helpRules")}</p>
      </div>
      {current.isError && !current.data ? (
        <ErrorState variant="inline" title={t("sed.faq.loadFailed")} body={shopsErrorMessage(current.error)} onRetry={() => void current.refetch()} />
      ) : !loaded ? (
        <div className="space-y-2" role="status" aria-label={t("sed.faq.loading")}>
          <Skeleton className="h-10 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
      ) : (
        <form
          className="space-y-3"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          {rows.length === 0 && <p className="text-ds-13 text-muted-foreground">{t("sed.faq.none")}</p>}
          {rows.map((row, i) => (
            <fieldset key={i} className="space-y-2 rounded-xl border border-border p-3">
              <legend className="sr-only">{t("sed.faq.question", { n: i + 1 })}</legend>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={`faq-q-${i}`}>{t("sed.faq.question", { n: i + 1 })}</Label>
                  <Button type="button" variant="ghost" size="sm" aria-label={t("sed.faq.removeQuestion", { n: i + 1 })} onClick={() => setRows((r) => r.filter((_, j) => j !== i))}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
                <Input id={`faq-q-${i}`} value={row.question} maxLength={FAQ_QUESTION_MAX} placeholder={t("sed.faq.placeholder")} onChange={(e) => setRow(i, { question: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`faq-a-${i}`}>{t("sed.faq.answer")}</Label>
                <Textarea id={`faq-a-${i}`} value={row.answer} maxLength={FAQ_ANSWER_MAX} rows={3} onChange={(e) => setRow(i, { answer: e.target.value })} />
              </div>
            </fieldset>
          ))}
          {rows.length < FAQ_MAX && (
            <Button type="button" variant="outline" size="sm" onClick={() => setRows((r) => [...r, { question: "", answer: "" }])}>
              <Plus className="h-4 w-4" aria-hidden /> {t("sed.faq.add")}
            </Button>
          )}
          <Button type="submit" className="w-full" variant="outline" disabled={save.isPending || !!lockedNote}>
            {save.isPending ? t("sed.saving") : t("sed.faq.save")}
          </Button>
          {lockedNote && <p className="text-ds-11 text-muted-foreground" data-testid="shop-faqs-locked">{lockedNote}</p>}
          {savedNote && <p role="status" className="text-ds-13 text-muted-foreground" data-testid="shop-faqs-saved">{savedNote}</p>}
        </form>
      )}
    </section>
  );
}
