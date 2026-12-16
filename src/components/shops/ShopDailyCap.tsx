/**
 * The shop's daily order limit (L22; Shops slice 2, shops_set_daily_order_cap).
 * Its own file so /shops/mine's item list keeps one loading gate. An empty
 * box removes a saved limit only as its own, named action, and a failed read
 * shows the error with a retry instead of a blank box that would clear it.
 */
import { useState } from "react";
import { useReportUnsaved } from "./unsavedSections";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ShopSettingSaved } from "./shopSettingsUi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchDailyOrderCap, setDailyOrderCap } from "@/lib/shops/items";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopEdit";
import "@/lib/i18n/enShopsBrowse";

export default function ShopDailyCap({ shopId, lockedNote = null }: { shopId: string; lockedNote?: string | null }) {
  const qc = useQueryClient();
  const { t } = useLanguage();
  const cap = useQuery({ queryKey: ["shops", "daily-cap", shopId], queryFn: () => fetchDailyOrderCap(shopId) });
  const [value, setValue] = useState<string | null>(null);
  // The browser hands a half-typed number ("1e") back as "": never read that as "no limit".
  const [badInput, setBadInput] = useState(false);
  const shown = value ?? (cap.data != null ? String(cap.data) : "");
  // An empty box removes a saved limit only as its own, named action
  // (lh-silent-failure review should-fix 3).
  // S2-041: an unsaved limit is named before the main save leaves the page.
  useReportUnsaved(t("sed.cap.unsaved"), value !== null && value !== (cap.data != null ? String(cap.data) : ""));
  const clearing = shown.trim() === "" && cap.data != null;
  // SHO-096: the 1-200 range is said before a round trip, under the box.
  const typed = shown.trim();
  const outOfRange = value !== null && typed !== "" && (badInput || !/^\d+$/.test(typed) || Number(typed) < 1 || Number(typed) > 200);
  // SHO-096: the shared inline "saved" line (no toast), with what was saved.
  const [savedWords, setSavedWords] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      if (badInput || (shown.trim() !== "" && !/^\d+$/.test(shown.trim()))) throw new Error("invalid_daily_cap");
      return setDailyOrderCap(shown.trim() === "" ? null : Number(shown));
    },
    onSuccess: () => {
      setSavedWords(clearing ? t("sed.cap.removed") : t("shb.set.saved"));
      setValue(null);
      void qc.invalidateQueries({ queryKey: ["shops", "daily-cap", shopId] });
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  return (
    <div className="space-y-1.5">
      <Label htmlFor="shop-daily-cap">{t("sed.cap.label")}</Label>
      <div className="flex gap-2">
        <Input
          id="shop-daily-cap"
          aria-invalid={outOfRange || undefined}
          aria-describedby={outOfRange ? "shop-daily-cap-range" : undefined}
          type="number"
          min={1}
          max={200}
          className="min-w-0"
          value={shown}
          disabled={cap.isPending || cap.isError}
          onChange={(e) => {
            setBadInput(e.target.validity.badInput);
            setValue(e.target.value);
            setSavedWords(null);
          }}
        />
        <Button
          type="button"
          variant="outline"
          disabled={save.isPending || cap.isPending || cap.isError || value === null || outOfRange || !!lockedNote}
          onClick={() => save.mutate()}
        >
          {clearing ? t("sed.cap.removeLimit") : t("sed.cap.save")}
        </Button>
      </div>
      {outOfRange && <p id="shop-daily-cap-range" className="text-ds-11 text-destructive-ink" data-testid="shop-daily-cap-range">{t("sed.cap.range")}</p>}
      <ShopSettingSaved show={savedWords !== null} words={savedWords ?? undefined} />
      {lockedNote && <p className="text-ds-11 text-muted-foreground" data-testid="shop-daily-cap-locked">{lockedNote}</p>}
      {cap.isError && (
        <p className="text-ds-13" role="alert">
          {shopsErrorMessage(cap.error)}{" "}
          <InlineTextButton className="underline tap-44" onClick={() => void cap.refetch()}>{t("sed.tryAgain")}</InlineTextButton>
        </p>
      )}
      <p className="text-ds-11 text-muted-foreground">{t("sed.cap.hint")}</p>
    </div>
  );
}
