/**
 * SHO-502: the owner's special on /shops/mine (migration 20261221210909): a title, optional details and two dates, up to
 * 30 days. Saves on its own, like the questions above it. The server tells the shop's followers once when it starts.
 * `lockedNote` (a hidden shop, or Shops paused for the owner) disables "Save special" and says why; the server refuses
 * the save then (shop_hidden / shop_strikes_blocked).
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { DatePickerField } from "@/components/DatePickerField";
import {
  fetchShopSpecial, removeMyShopSpecial, saveMyShopSpecial, shopSpecialKey, specialProblem,
  SPECIAL_AHEAD_DAYS, SPECIAL_BODY_MAX, SPECIAL_MAX_DAYS, SPECIAL_TITLE_MAX, type ShopSpecial, type ShopSpecialDraft,
} from "@/lib/shops/specials";
import { addDays, louisianaToday, shortDate } from "@/lib/shops/preorders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopEdit";
import { useReportUnsaved } from "./unsavedSections";
import { useSavedNote } from "./useSavedNote";

/** The form for a saved special, or a blank one starting today for a week. An ended special starts the form over. */
function draftOf(s: ShopSpecial | null, today: string): ShopSpecialDraft {
  if (!s || s.ends_on < today) return { title: "", body: "", starts_on: today, ends_on: addDays(today, 7) };
  return { title: s.title, body: s.body, starts_on: s.starts_on, ends_on: s.ends_on };
}

const same = (a: ShopSpecialDraft, b: ShopSpecialDraft) =>
  a.title.trim() === b.title.trim() && a.body.trim() === b.body.trim() && a.starts_on === b.starts_on && a.ends_on === b.ends_on;

export default function ShopSpecialEditor({ shopId, lockedNote = null }: { shopId: string; lockedNote?: string | null }) {
  const qc = useQueryClient();
  const { t } = useLanguage();
  const today = louisianaToday();
  const key = shopSpecialKey(shopId);
  const current = useQuery({ queryKey: key, queryFn: () => fetchShopSpecial(shopId) });
  const [form, setForm] = useState<ShopSpecialDraft | null>(null);
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (form || current.data === undefined) return;
    setForm(draftOf(current.data, today));
  }, [current.data, form, today]);

  const running = current.data && current.data.ends_on >= today ? current.data : null;
  const [savedNote, showSaved] = useSavedNote();
  const settle = (s: ShopSpecial | null, note: string) => {
    setForm(draftOf(s, today));
    setTried(false);
    qc.setQueryData(key, s);
    showSaved(note);
    void qc.invalidateQueries({ queryKey: key });
  };
  const save = useMutation({
    mutationFn: (d: ShopSpecialDraft) => saveMyShopSpecial({ ...d, title: d.title.trim(), body: d.body.trim() }),
    onSuccess: (s) => settle(s, t("sed.sp.saved")),
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  const remove = useMutation({
    mutationFn: removeMyShopSpecial,
    onSuccess: () => settle(null, t("sed.sp.removed")),
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  const busy = save.isPending || remove.isPending;
  const problem = form ? specialProblem(form, today, running?.starts_on ?? null) : null;
  useReportUnsaved(t("sed.sp.title"), !!form && !same(form, draftOf(current.data ?? null, today)));
  const set = (patch: Partial<ShopSpecialDraft>) => setForm((f) => (f ? { ...f, ...patch } : f));

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4" aria-labelledby="shop-special-heading" data-testid="shop-special-editor">
      <div className="space-y-1">
        <h2 id="shop-special-heading" className="text-base font-semibold">{t("sed.sp.title")}</h2>
        <p className="text-ds-13 text-muted-foreground">{t("sed.sp.help")}</p>
      </div>
      {current.isError && !form ? (
        <ErrorState variant="inline" title={t("sed.sp.loadFailed")} body={shopsErrorMessage(current.error)} onRetry={() => void current.refetch()} />
      ) : !form ? (
        <div className="space-y-2" role="status" aria-label={t("sed.sp.loading")}>
          <Skeleton className="h-10 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
      ) : (
        <form
          className="space-y-3"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (busy || lockedNote) return;
            setTried(true);
            if (!problem) save.mutate(form);
          }}
        >
          {running && (
            <p className="text-ds-13 text-foreground" data-testid="shop-special-state">
              {running.live ? t("sed.sp.running", { day: shortDate(running.ends_on) }) : t("sed.sp.waiting", { day: shortDate(running.starts_on) })}
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="shop-special-title">{t("sed.sp.name")}</Label>
            <Input id="shop-special-title" value={form.title} maxLength={SPECIAL_TITLE_MAX} placeholder={t("sed.sp.placeholder")}
              aria-invalid={tried && problem === "title"} aria-describedby={tried && problem === "title" ? "shop-special-problem" : undefined}
              onChange={(e) => set({ title: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="shop-special-body">{t("sed.sp.details")}</Label>
            <Textarea id="shop-special-body" value={form.body} maxLength={SPECIAL_BODY_MAX} rows={3} onChange={(e) => set({ body: e.target.value })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="shop-special-start">{t("sed.sp.starts")}</Label>
              <DatePickerField id="shop-special-start" value={form.starts_on} min={running && running.starts_on < today ? running.starts_on : today}
                max={addDays(today, SPECIAL_AHEAD_DAYS)} aria-invalid={tried && problem === "dates"}
                // Moving the first day keeps the last day inside the 30 days, so the pair is never left impossible.
                onChange={(day) => set({ starts_on: day, ends_on: form.ends_on < day || form.ends_on > addDays(day, SPECIAL_MAX_DAYS) ? addDays(day, 7) : form.ends_on })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="shop-special-end">{t("sed.sp.ends")}</Label>
              <DatePickerField id="shop-special-end" value={form.ends_on} min={form.starts_on < today ? today : form.starts_on}
                max={addDays(form.starts_on, SPECIAL_MAX_DAYS)} aria-invalid={tried && problem === "dates"} onChange={(day) => set({ ends_on: day })} />
            </div>
          </div>
          {tried && problem && (
            <p id="shop-special-problem" role="alert" className="text-ds-13 text-destructive-ink">
              {problem === "title" ? t("she.invalid_special") : t("she.invalid_special_dates")}
            </p>
          )}
          <Button type="submit" className="w-full" variant="outline" disabled={busy || !!lockedNote}>
            {save.isPending ? t("sed.saving") : t("sed.sp.save")}
          </Button>
          {running && (
            <Button type="button" className="w-full" variant="ghost" disabled={busy} onClick={() => remove.mutate()}>
              {remove.isPending ? t("sed.sp.removing") : t("sed.sp.remove")}
            </Button>
          )}
          {lockedNote && <p className="text-ds-11 text-muted-foreground" data-testid="shop-special-locked">{lockedNote}</p>}
          {savedNote && <p role="status" className="text-ds-13 text-muted-foreground" data-testid="shop-special-saved">{savedNote}</p>}
        </form>
      )}
    </section>
  );
}
