import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { queryKeys } from "@/lib/queryKeys";
import { report } from "@/lib/errorLogger";
import { resolveCityByZip, resolveParishByZip } from "@/lib/parishLookup";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enNewMember";

/**
 * Fills a ZIP and a town that are still EMPTY: one saved on another screen or phone meanwhile is never written over.
 * The town is the ZIP's own (the profile form fills it the same way); without it a member is missing from every search
 * by town. Null when the member now has a ZIP, else what went wrong.
 */
async function saveZip(userId: string, zip: string, parish: string): Promise<string | null> {
  const { data, error } = await supabase.from("profiles").update({ zip_code: zip, parish }).eq("user_id", userId).or("zip_code.is.null,zip_code.eq.").select("user_id");
  if (error) return error.message;
  if (!data || data.length === 0) {
    // Nothing changed: either they already have a ZIP (done), or the write was refused.
    const now = await supabase.from("profiles").select("zip_code").eq("user_id", userId).maybeSingle();
    if (now.error) return now.error.message;
    return (now.data?.zip_code ?? "").trim() ? null : "zip_not_saved";
  }
  const city = await resolveCityByZip(zip);
  if (city) {
    // Zero rows is fine here: they typed a town of their own. A failure leaves the ZIP saved, so it is only reported.
    const { error: townError } = await supabase.from("profiles").update({ location: city }).eq("user_id", userId).eq("zip_code", zip).or("location.is.null,location.eq.");
    if (townError) report(new Error(townError.message), { severity: "warning", tags: { source: "GetStarted.zipTown" } });
  }
  return null;
}

/**
 * GRO-06: we did not know where 25 of the 29 newest members live (2026-12-27), so nothing could be "near" them. The step
 * was eighth of nine and opened the top of the profile page. It is asked early now, and the box is right here in Get
 * started. Saves the ZIP with its parish and town, as the profile page does; only a Louisiana ZIP is saved.
 * Guard: src/test/getStartedAsksZip.test.tsx.
 */
export function GuideZipForm({ userId, onSaved }: { userId: string; onSaved: () => void }) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const [zip, setZip] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<"unknown" | "failed" | null>(null);

  const save = async () => {
    if (busy || zip.length !== 5) return;
    setBusy(true);
    setProblem(null);
    const place = await resolveParishByZip(zip);
    if (place.status !== "resolved") {
      setProblem(place.status === "unknown-zip" ? "unknown" : "failed");
      setBusy(false);
      return;
    }
    const why = await saveZip(userId, zip, place.parish);
    setBusy(false);
    if (why) {
      report(new Error(why), { tags: { source: "GetStarted.zip" } });
      setProblem("failed");
      return;
    }
    onSaved();
    void qc.invalidateQueries({ queryKey: queryKeys.currentUser.byId(userId) });
  };

  return (
    <form className="space-y-1.5 pb-3 pl-8 pr-1" noValidate data-guide-zip="" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <Label htmlFor="guide-zip" className="text-ds-13">{t("home.gs.zipLabel")}</Label>
      <div className="flex gap-2">
        <Input id="guide-zip" inputMode="numeric" autoComplete="postal-code" maxLength={5} value={zip} autoFocus disabled={busy}
          onChange={(e) => { setZip(e.target.value.replace(/\D/g, "").slice(0, 5)); setProblem(null); }}
          aria-invalid={problem === "unknown" || undefined} aria-describedby="guide-zip-note" className="min-w-0 flex-1" />
        <Button type="submit" variant="primary" size="md" className="shrink-0" disabled={busy || zip.length !== 5}>
          {busy ? t("home.gs.zipSaving") : t("home.gs.zipSave")}
        </Button>
      </div>
      <p id="guide-zip-note" role={problem ? "alert" : undefined} className={`text-ds-13 ${problem ? "text-destructive-ink" : "text-muted-foreground"}`}>
        {t(problem === "unknown" ? "home.gs.zipUnknown" : problem === "failed" ? "home.gs.zipFailed" : "home.gs.zipNote")}
      </p>
    </form>
  );
}
