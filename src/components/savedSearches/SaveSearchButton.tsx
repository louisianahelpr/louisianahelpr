import { lazy, Suspense, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, Check } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { canAlertOn, extrasAsColumns, fetchSavedSearches, sameSearch, updateSavedSearchFilters, type SavedSearchSection, type SearchDraft } from "@/lib/savedSearches";
import { mutationErrorMessage } from "@/lib/mutationResult";
import { Button } from "@/components/ui/button";
import { loadModule, untilReload } from "@/lib/loadModule";
import { whenPageSettled } from "@/lib/routePrefetch";
import "@/lib/i18n/enSearch";
import { useLanguage } from "@/lib/i18n/language";

/**
 * The sheet loads on its own (Q2705, 2026-11-14): imported statically, it and the shared sheet's dialog code rode in
 * every guest /declutter's first round (Declutter Browse draws this pill), though a guest never gets the pill. A member
 * starts it once the page has settled, so the first tap finds it loaded; the sheet mounts on that first tap.
 * Guard: src/boot/declutterGuestSkipsMemberCode.test.ts.
 */
const loadSheet = () => loadModule(() => import("./SaveSearchSheet"));
const SaveSearchSheet = lazy(() => loadSheet().then((m) => (m ? { default: m.SaveSearchSheet } : untilReload())));

/**
 * FTUD-244: a guest's search gets the alert offer too, through sign-up and back to this same search. `to` is the
 * sign-up address (guestAlertHref), which comes back with the alert to set (DBR-10).
 */
export function GuestAlertLink({ to }: { to: string }) {
  const { t } = useLanguage();
  return (
    <Link to={to} data-testid="guest-search-alert"
      className="inline-flex items-center gap-1.5 rounded-full min-h-[44px] border border-border px-4 font-sans font-semibold text-ds-13"
      style={{ background: "hsl(var(--card))", color: "hsl(var(--ink-deep))" }}>
      <Bell className="w-4 h-4" aria-hidden />
      {t("srch.guestAlert")}
    </Link>
  );
}

/**
 * The "Save this search" pill (board 91) and its sheet, for /search and the
 * section Browse screens. Renders nothing without a signed-in member.
 */
/** `compact` (DEC-018): the short words ("Save" / "Saved") for a results head row on a phone. */
/** `editId` (DEC-031): Browse was opened from that saved search's Edit filters (?edit=<id>). */
export function SaveSearchButton({ draft, sections, userId, compact = false, editId = null }: { draft: SearchDraft; sections?: SavedSearchSection[]; userId: string | null | undefined; compact?: boolean; editId?: string | null }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  // BUY-54: once this search is saved (or found saved already), the pill says so and opens the list; other filters
  // make it "Save this search" again.
  const [saved, setSaved] = useState<SearchDraft | null>(null);
  const [asked, setAsked] = useState(false);
  // DEC-034: a search saved on an earlier visit shows "Saved" too. The read waits for the page to settle, like the
  // sheet's warm-up, and shares the saved-searches list's cache key, so a member who already opened the list pays nothing.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!userId) return;
    return whenPageSettled(() => {
      setSettled(true);
      void loadSheet().catch(() => {
        // A failed warm-up is not an error: the sheet's own lazy load tries again, and reports, on the tap.
      });
    });
  }, [userId]);
  const list = useQuery({ queryKey: ["saved-searches", "list", userId ?? ""], enabled: !!userId && settled, queryFn: () => fetchSavedSearches(userId ?? ""), staleTime: 30_000 });
  const alreadySaved = (list.data ?? []).some((r) => {
    // The row's section is a plain string; finding it in `sections` gives it the section type.
    const section = sections?.find((s) => s === r.section);
    if (sections && !section) return false;
    return sameSearch(r, section ? { ...draft, section } : draft);
  });
  // DEC-031: opened from a saved search's Edit filters (?edit=<id>): while the filters differ from that search, the pill
  // updates it in place (its alerts and "N new" stay) instead of saving a second one.
  const editing = editId ? (list.data ?? []).find((r) => r.id === editId && (!sections || sections.some((s) => s === r.section))) ?? null : null;
  const qc = useQueryClient();
  const update = useMutation({
    mutationFn: () => updateSavedSearchFilters(userId ?? "", editing!, { ...draft, section: (sections?.find((s) => s === editing!.section) ?? draft.section) }),
    onSuccess: () => {
      toast(t("srch.updated"));
      void qc.invalidateQueries({ queryKey: ["saved-searches"] });
    },
    onError: (err) => toast.error(mutationErrorMessage(err, t("srch.updateFailed"))),
  });
  // DBR-05: no alert that could never fire, or would fire for everything (a ZIP alone, an emoji).
  if (!userId || !(sections ?? [draft.section]).some((section) => canAlertOn({ ...draft, section }))) return null;
  if (editing && !sameSearch(editing, { ...draft, section: (sections?.find((s) => s === editing.section) ?? draft.section) })) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => update.mutate()}
        disabled={update.isPending}
        aria-busy={update.isPending}
        data-testid="update-saved-search"
        className={`inline-flex self-start rounded-full gap-1.5 font-sans font-semibold text-ds-13 ${compact ? "shrink-0 px-3" : "px-4"}`}
      >
        <Bell className="w-4 h-4" aria-hidden />
        {t("srch.update")}
      </Button>
    );
  }
  const isSaved = alreadySaved || (!!saved && sameSearch({ section: saved.section, query: saved.query, category: saved.category, min_budget: saved.minDollars,
    max_budget: saved.maxDollars, radius_miles: saved.radiusMiles, ...extrasAsColumns(saved.extras) }, sections ? { ...draft, section: saved.section } : draft));
  if (isSaved) {
    return (
      <Link
        to="/profile?tab=saved_searches"
        data-testid="search-saved"
        className={`inline-flex self-start items-center gap-1.5 rounded-full min-h-[44px] border border-border font-sans font-semibold text-ds-13 ${compact ? "shrink-0 px-3" : "px-4"}`}
        style={{ background: "hsl(var(--card))", color: "hsl(var(--ink-deep))" }}
      >
        <Check className="w-4 h-4" aria-hidden />
        {compact ? t("srch.savedShort") : t("srch.savedPill")}
      </Link>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={() => { setAsked(true); setOpen(true); }}
        data-testid="save-search"
        // SS-8: self-start, so a flex column (Declutter Browse with no results) never stretches the pill full width.
        className={`self-start inline-flex items-center gap-1.5 rounded-full min-h-[44px] border border-border font-sans font-semibold text-ds-13 ${compact ? "shrink-0 px-3" : "px-4"}`}
        style={{ background: "hsl(var(--card))", color: "hsl(var(--ink-deep))" }}
      >
        <Bell className="w-4 h-4" aria-hidden />
        {compact ? t("srch.saveShort") : t("srch.save")}
      </button>
      {asked && <Suspense fallback={null}><SaveSearchSheet open={open} onOpenChange={setOpen} userId={userId} draft={draft} sections={sections} onSaved={setSaved} /></Suspense>}
    </>
  );
}
