import { useState } from "react";
import { ListRow } from "@/components/ui/ListRow";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Search } from "lucide-react";
import { toast } from "sonner";
import { ProfileTabHeader } from "@/components/profile/ProfileTabHeader";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { ProfileTabBodyReserve } from "@/components/profile/ProfileTabFallback";
import { Sheet, SheetContent, SheetDestructiveAction, SheetFooter, SheetHero, SheetSecondaryAction } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorState } from "@/components/ui/ErrorState";
import { EmptyState } from "@/components/ui/EmptyState";
import { OfflineEmptyState } from "@/components/ui/OfflineEmptyState";
import { BarkPillButton } from "@/components/ui/BarkPillButton";
import { SAVED_SEARCHES_KEY } from "@/components/savedSearches/savedSearchesKey";
import { SavedSearchNewPill } from "@/components/savedSearches/SavedSearchNewPill";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useFeedPhase } from "@/hooks/useFeedPhase";
import { mutationErrorMessage } from "@/lib/mutationResult";
import { report } from "@/lib/errorLogger";
import "@/lib/i18n/enAccount";
import { t, useLanguage } from "@/lib/i18n/language";
import { hapticError, hapticLight } from "@/lib/haptics";
import {
  deleteSavedSearch,
  fetchNewCounts,
  fetchPaused,
  fetchSavedSearches,
  editFiltersPath,
  markSeen,
  resultsPath,
  rowSummary,
  setPaused,
  updateSavedSearch,
  SAVED_SEARCH_NAME_MAX,
  type SavedSearch,
} from "@/lib/savedSearches";

const card = { background: "hsl(var(--card))" } as const;


/** F468: the per-row "Alerts" switch; its own mutation so a failed flip puts that one row back. */
function RowAlertSwitch({ search, userId, paused }: { search: SavedSearch; userId: string; paused: boolean }) {
  useLanguage();
  const qc = useQueryClient();
  const change = useMutation({
    mutationFn: (notify_enabled: boolean) => updateSavedSearch(userId, search.id, { notify_enabled }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: SAVED_SEARCHES_KEY }),
    onError: (err) => {
      report(err, { tags: { source: "SavedSearchesTab.rowAlert" } });
      hapticError();
      toast.error(mutationErrorMessage(err, t("ss.alertFailed")));
      void qc.invalidateQueries({ queryKey: SAVED_SEARCHES_KEY });
    },
  });
  return (
    <Switch
      checked={search.notify_enabled}
      disabled={paused || change.isPending}
      onCheckedChange={(v) => change.mutate(v)}
      aria-label={t("ss.alertsForName", { name: search.name })}
      data-saved-search-alerts=""
      className="shrink-0"
    />
  );
}

/** One search's settings: its alerts, its email, and delete. */
function SearchSheet({ search, userId, onClose }: { search: SavedSearch | null; userId: string; onClose: () => void }) {
  useLanguage();
  const qc = useQueryClient();
  const change = useMutation({
    mutationFn: (patch: { notify_enabled?: boolean; notify_email?: boolean }) => updateSavedSearch(userId, search!.id, patch),
    onSuccess: () => void qc.invalidateQueries({ queryKey: SAVED_SEARCHES_KEY }),
    onError: (err) => {
      report(err, { tags: { source: "SavedSearchesTab.change" } });
      hapticError();
      toast.error(mutationErrorMessage(err, t("ss.alertFailed")));
      void qc.invalidateQueries({ queryKey: SAVED_SEARCHES_KEY });
    },
  });
  const remove = useMutation({
    mutationFn: () => deleteSavedSearch(userId, search!.id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: SAVED_SEARCHES_KEY });
      close();
    },
    onError: (err) => {
      report(err, { tags: { source: "SavedSearchesTab.remove" } });
      hapticError();
      toast.error(mutationErrorMessage(err, t("ss.deleteFailed")));
    },
  });
  // DEC-031: the name was fixed to the default ("crib" in Declutter); it can be changed here.
  const [draft, setDraft] = useState<string | null>(null);
  const newName = (draft ?? "").trim().slice(0, SAVED_SEARCH_NAME_MAX);
  const rename = useMutation({
    mutationFn: () => updateSavedSearch(userId, search!.id, { name: newName }),
    onSuccess: () => { setDraft(null); void qc.invalidateQueries({ queryKey: SAVED_SEARCHES_KEY }); },
    onError: (err) => {
      report(err, { tags: { source: "SavedSearchesTab.rename" } });
      hapticError();
      toast.error(mutationErrorMessage(err, t("ss.nameFailed")));
    },
  });
  const busy = change.isPending || remove.isPending || rename.isPending;
  // Deleting can't be undone, so it asks once, here in the sheet.
  const [asking, setAsking] = useState(false);
  const close = () => { setAsking(false); setDraft(null); onClose(); };
  const navigate = useNavigate();
  return (
    <Sheet open={!!search} onOpenChange={(o) => !o && close()}>
      <SheetContent side="bottom" floor data-testid="saved-search-sheet" onOpenAutoFocus={(e) => e.preventDefault()}>
        {search && (
          <>
            <SheetHero title={search.name} />
            <form className="mb-3 flex items-end gap-2" data-saved-search-rename=""
              onSubmit={(e) => { e.preventDefault(); if (newName && newName !== search.name) rename.mutate(); }}>
              <label className="flex-1 min-w-0">
                <span className="block font-sans text-ds-13 font-medium mb-1">{t("ss.name")}</span>
                <Input value={draft ?? search.name} maxLength={SAVED_SEARCH_NAME_MAX} disabled={busy} onChange={(e) => setDraft(e.target.value)} />
              </label>
              <Button type="submit" variant="outline" disabled={busy || !newName || newName === search.name} aria-busy={rename.isPending}>{t("ss.saveName")}</Button>
            </form>
            <div className="rounded-2xl overflow-hidden" style={card}>
              <label className="flex items-center gap-3 px-4 py-3 min-h-[56px] border-b border-border">
                <span className="flex-1 min-w-0">
                  <span className="block font-sans font-semibold text-ds-15">{t("ss.alertsThis")}</span>
                  <span className="block font-sans text-ds-13 text-muted-foreground">{t("ss.alertsThisBody")}</span>
                </span>
                <Switch checked={search.notify_enabled} disabled={busy} onCheckedChange={(v) => change.mutate({ notify_enabled: v })} aria-label={t("ss.alertsThis")} />
              </label>
              <label className="flex items-center gap-3 px-4 py-3 min-h-[56px]">
                <span className="flex-1 min-w-0">
                  <span className="block font-sans font-semibold text-ds-15">{t("ss.email")}</span>
                  <span className="block font-sans text-ds-13 text-muted-foreground">{t("ss.emailBody")}</span>
                </span>
                <Switch checked={search.notify_email} disabled={busy || !search.notify_enabled} onCheckedChange={(v) => change.mutate({ notify_email: v })} aria-label={t("ss.email")} />
              </label>
            </div>
            {/* DEC-031: the filters change in place (Browse with ?edit=<id>, "Update saved search"), keeping its alerts and
                "N new"; before, a new price or distance meant deleting it and saving again. Declutter only (its Browse). */}
            {search.section === "declutter" && (
              <div className="mt-3 space-y-1" data-saved-search-edit="">
                <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => { const to = editFiltersPath(search); close(); navigate(to); }}>
                  {t("ss.editFilters")}
                </Button>
                <p className="font-sans text-ds-13 text-muted-foreground">{t("ss.editFiltersBody")}</p>
              </div>
            )}
            <SheetFooter className="mt-4">
              {asking ? (
                <>
                  <p className="font-sans text-ds-13 text-muted-foreground">{t("ss.deleteAsk")}</p>
                  <SheetSecondaryAction disabled={busy} onClick={() => setAsking(false)}>{t("ss.keep")}</SheetSecondaryAction>
                  <SheetDestructiveAction onClick={() => remove.mutate()} disabled={busy} aria-busy={remove.isPending}>
                    {t("ss.yesDelete")}
                  </SheetDestructiveAction>
                </>
              ) : (
                <SheetDestructiveAction onClick={() => setAsking(true)} disabled={busy}>
                  {t("ss.delete")}
                </SheetDestructiveAction>
              )}
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

/**
 * You › Settings › Saved searches (board 91, right). Each saved search with
 * its real "N new" (saved_search_new_counts), its channel and filters; tapping
 * one opens that section's Browse with the filters on and restarts the count.
 * "Pause all alerts" keeps the searches and stops the alerts.
 */
export default function SavedSearchesTab({ onBack }: { onBack: () => void }) {
  useLanguage();
  const { user } = useCurrentUser();
  const userId = user?.id ?? "";
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<SavedSearch | null>(null);

  const list = useQuery({ queryKey: [...SAVED_SEARCHES_KEY, "list", userId], enabled: !!userId, queryFn: () => fetchSavedSearches(userId) });
  const counts = useQuery({ queryKey: [...SAVED_SEARCHES_KEY, "counts", userId], enabled: !!userId, queryFn: fetchNewCounts, staleTime: 30_000 });
  const paused = useQuery({ queryKey: [...SAVED_SEARCHES_KEY, "paused", userId], enabled: !!userId, queryFn: () => fetchPaused(userId) });
  const pause = useMutation({
    mutationFn: (v: boolean) => setPaused(userId, v),
    onSuccess: () => void qc.invalidateQueries({ queryKey: [...SAVED_SEARCHES_KEY, "paused"] }),
    onError: (err) => {
      report(err, { tags: { source: "SavedSearchesTab.pause" } });
      hapticError();
      toast.error(mutationErrorMessage(err, t("ss.changeFailed")));
    },
  });

  const open = async (s: SavedSearch) => {
    hapticLight();
    try {
      await markSeen(userId, s.id);
    } catch (err) {
      // The results still open; only the "new" count stays as it was.
      report(err, { tags: { source: "SavedSearchesTab.markSeen" } });
    }
    void qc.invalidateQueries({ queryKey: [...SAVED_SEARCHES_KEY, "counts"] });
    navigate(resultsPath(s));
  };

  // One gate: the rows, their "N new" and the pause switch arrive in one paint.
  const loading = list.isLoading || counts.isLoading || paused.isLoading;
  // Q571: offline with nothing loaded is "You're offline", never V-395's "nothing saved yet" card.
  const offlineEmpty = useFeedPhase({ status: list.status, fetchStatus: list.fetchStatus }) === "offline-empty";
  const rows = list.data ?? [];
  const current = editing ? rows.find((r) => r.id === editing.id) ?? null : null;

  return (
    <ProfileTabBody data-testid="saved-searches-tab">
      <ProfileTabHeader title={t("ss.title")} onBack={onBack} />
      {loading ? (
        <ProfileTabBodyReserve tab="saved_searches" />
      ) : offlineEmpty ? (
        <OfflineEmptyState title={t("gc.offlineTitle")} body={t("ss.offlineBody")} onRetry={() => void list.refetch()} />
      ) : list.isError ? (
        <ErrorState variant="inline" title={t("ss.loadFailed")} onRetry={() => void list.refetch()} />
      ) : (
        <>
          {/* V-395 (fix queue 1203): with nothing saved the page was one grey line over empty white, which read as
              broken. It gets the empty-state card Saved Helprs has, and a way to each place a search is saved. */}
          {rows.length ? (
            <p className="font-sans text-ds-13 text-muted-foreground px-1">{t("ss.introSome")}</p>
          ) : (
            <EmptyState
              variant="inline"
              icon={Search}
              title={t("ss.emptyTitle")}
              body={t("ss.emptyBody")}
              action={
                <div className="flex flex-wrap justify-center gap-2" data-testid="saved-searches-empty-actions">
                  <BarkPillButton onClick={() => navigate("/jobs?tab=browse")}>{t("ss.emptyJobs")}</BarkPillButton>
                  {/* The same pill, outlined (BarkPillButton passes variant through), so the two match in size. */}
                  <BarkPillButton variant="outline" onClick={() => navigate("/declutter")}>{t("ss.emptyDeclutter")}</BarkPillButton>
                </div>
              }
            />
          )}
          {rows.length > 0 && (
            <ul className="rounded-2xl overflow-hidden" style={card}>
              {rows.map((s) => (
                <li key={s.id} className="flex items-center border-b border-border last:border-b-0" data-saved-search={s.section}>
                  {/* Design audit area 09 M8: no chevron (the switch and the menu already crowd the row), and the name
                      wraps to two lines instead of ending in "…". */}
                  <ListRow variant="flush" onClick={() => void open(s)} className="flex-1 min-w-0 pl-4 pr-1 py-3">
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-2 min-w-0">
                        <span data-saved-search-name="" className="font-sans font-semibold text-ds-15 line-clamp-2 break-words" style={{ color: "hsl(var(--ink-deep))" }} title={s.name}>{s.name}</span>
                        <SavedSearchNewPill n={counts.data?.get(s.id) ?? 0} />
                      </span>
                      <span className="block font-sans text-ds-13 text-muted-foreground truncate" title={rowSummary(s, !!paused.data)}>{rowSummary(s, !!paused.data)}</span>
                    </span>
                  </ListRow>
                  {/* F468 (audit 11-10): a row that read "Alerts off" gave no way to turn that one search back on from
                      the list; each row carries its own Alerts switch (the sheet keeps Email and Delete). */}
                  <RowAlertSwitch search={s} userId={userId} paused={!!paused.data} />
                  {/* The shared compact ghost icon (44 tap, 40 wash), not a hand-made button; 16px glyph kept (B47 10-31). */}
                  <Button type="button" variant="ghost" size="iconCompact" onClick={() => setEditing(s)} aria-label={t("ss.settingsForName", { name: s.name })}
                    className="shrink-0 mr-1 rounded-full text-muted-foreground [&_svg]:size-4">
                    <MoreHorizontal aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {rows.length > 0 && (
            <label className="flex items-center gap-3 rounded-2xl px-4 py-3 min-h-[60px]" style={card}>
              <span className="flex-1 min-w-0">
                <span className="block font-sans font-semibold text-ds-15">{t("ss.pauseAll")}</span>
                <span className="block font-sans text-ds-13 text-muted-foreground">{t("ss.pauseAllBody")}</span>
              </span>
              <Switch checked={!!paused.data} disabled={paused.data === undefined || pause.isPending} onCheckedChange={(v) => pause.mutate(v)} aria-label={t("ss.pauseAll")} data-testid="pause-all-alerts" />
            </label>
          )}
        </>
      )}
      <SearchSheet search={current} userId={userId} onClose={() => setEditing(null)} />
    </ProfileTabBody>
  );
}
