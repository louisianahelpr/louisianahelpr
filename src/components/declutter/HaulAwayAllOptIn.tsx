/**
 * FTUD-23: right after Sell a bunch lists its items, one offer of "If these don't sell, offer me a haul-away" with
 * "Turn on for all", so a seller with 30 items doesn't tap 30 switches in Manage listing. Off by default (owner
 * 2026-11-20): nothing is turned on until the seller taps. Hidden unless the 'declutter_haul_away' switch is on for
 * the member (as the Haul it away card is); nothing is read until the tap, so listing never waits on it.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useFeature } from "@/hooks/useFeature";
import { Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { setHaulAwayOptIn } from "@/lib/declutter/api";
import "@/lib/i18n/enListingParts";
import { t } from "@/lib/i18n/language";

export function HaulAwayAllOptIn({ itemIds }: { itemIds: string[] }) {
  const qc = useQueryClient();
  const on = useFeature("declutter_haul_away");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  if (!on || itemIds.length === 0) return null;
  async function turnOnAll() {
    if (saving) return;
    setSaving(true);
    setNote(null);
    let failed = 0;
    let why: unknown = null;
    for (const id of itemIds) {
      try {
        await setHaulAwayOptIn(id, true);
      } catch (err) {
        // Not silent: counted and said under the button, with the reason; the rest still turn on.
        failed += 1;
        why = err;
      }
    }
    setSaving(false);
    if (failed === 0) setDone(true);
    else setNote(t("lp.haulAllSome", { n: failed, why: declutterErrorMessage(why) }));
    void qc.invalidateQueries({ queryKey: ["declutter", "haul-away-opt-in"] });
    void qc.invalidateQueries({ queryKey: ["declutter", "haul-away"] });
  }
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card p-4" data-haul-all-opt-in={done ? "on" : "off"}>
      <div className="flex items-start gap-3 min-w-0">
        <span className="shrink-0 rounded-full bg-muted p-2" aria-hidden><Truck className="h-5 w-5" /></span>
        <div className="min-w-0">
          <p className="text-ds-15 font-semibold">{t("lp.haulAllTitle")}</p>
          <p className="text-ds-13 text-muted-foreground">{t("lp.haulOptExplainer")}</p>
        </div>
      </div>
      {done ? (
        <p className="text-ds-13 text-foreground" role="status" data-haul-all-done="">{t("lp.haulAllDone")}</p>
      ) : (
        <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={saving} onClick={() => void turnOnAll()} data-haul-all-button="">
          {itemIds.length === 1 ? t("lp.haulAllOne") : t("lp.haulAllN", { n: itemIds.length })}
        </Button>
      )}
      {note && <p className="text-ds-13 text-destructive-ink" role="alert" data-haul-all-note="">{note}</p>}
    </div>
  );
}
