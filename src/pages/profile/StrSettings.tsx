/**
 * StrSettings — the Profile "Host Automation" tab.
 *
 * "Rental Host Automation" settings. Lets users connect Airbnb / VRBO iCal
 * feeds so Helpr drafts a cleaning job for the host to post each time a guest
 * checks out (Q768: it never posts one itself).
 *
 * Was the standalone route `/str-settings` until 2026-09-02. It was only ever
 * reached FROM Profile's own chrome, so it was a Profile tab wearing a route's
 * clothes. It renders the canonical tab body — <ProfileTabBody> under a
 * ProfileTabHeader — and NOT AppPage: AppPage is AppShell + that header, and
 * Profile.tsx already owns the AppShell, so keeping it would nest two 100dvh
 * viewport locks. No longer a route, so the DOCUMENT_SCROLL_ROUTES question
 * no longer applies to it at all.
 */

import { useState } from "react";
import { ListRow } from "@/components/ui/ListRow";
import { Button } from "@/components/ui/button";

import { CalendarDays, Plus, ChevronDown, X } from "lucide-react";
import { ProfileTabBodyReserve } from "@/components/profile/ProfileTabFallback";
import { TabIntroLine } from "@/components/profile/TabIntroLine";
import { toast } from "sonner";
import { hapticSuccess } from "@/lib/haptics";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ProfileTabHeader } from "@/components/profile/ProfileTabHeader";
import { ErrorState } from "@/components/ui/ErrorState";
import { EmptyState } from "@/components/ui/EmptyState";
import { OfflineEmptyState } from "@/components/ui/OfflineEmptyState";
import { useFeedPhase } from "@/hooks/useFeedPhase";
import { BarkPillButton } from "@/components/ui/BarkPillButton";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import type { AddFormState, StrConnection } from "./strSettings/types";
import { cardStyle, connectedToastText, connectionForm, firstSyncError } from "./strSettings/strSettingsHelpers";
import { ReadyTurnovers } from "./strSettings/ReadyTurnovers";
import { ConnectionCard } from "./strSettings/ConnectionCard";
import { AddCalendarForm, validateCleaningBudget } from "./strSettings/AddCalendarForm";
import { userFacingError } from "@/lib/userFacingError";
import { wordInLang } from "@/lib/i18n/inLang";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { TAB_TITLES } from "./types";

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------
export default function StrSettings({ onBack }: { onBack?: () => void }) {
  const [addOpen, setAddOpen] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  // Connection pending removal — gates the destructive action behind a
  // branded confirm, same as PetProfiles and FamilyDashboard do for theirs.
  const [connToRemove, setConnToRemove] = useState<StrConnection | null>(null);
  // FTU-0635: the calendar being changed in place (focusUrl: opened from "Fix link").
  const [editing, setEditing] = useState<{ conn: StrConnection; focusUrl: boolean } | null>(null);
  const { user } = useCurrentUser();
  const queryClient = useQueryClient();

  // ── Fetch connections ────────────────────────────────────────────────────
  // isError/isFetching are load-bearing, not decoration: on a failed fetch
  // `connections` falls back to [] and the page would otherwise render
  // "No calendars connected yet" — telling a host their calendars are gone
  // and inviting them to re-add a duplicate feed. Error must read as error.
  const { data: connections = [], isLoading, isError, isFetching, refetch, status, fetchStatus } = useQuery({
    queryKey: ["str-calendar-connections", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const data = unwrap(
        await supabase
          .from("str_calendar_connections")
          .select("*")
          .eq("user_id", user!.id)
          .eq("is_active", true)
          .order("created_at", { ascending: false }),
      );
      return (data ?? []) as StrConnection[];
    },
  });

  // ── Add connection ────────────────────────────────────────────────────────
  const { mutate: addConnection, isPending: adding } = useMutation({
    mutationFn: async (form: AddFormState) => {
      if (!user?.id) throw new Error("Not authenticated");

      // This budget is the flat dollar amount every drafted cleaning job is
      // pre-filled with in Post a Job, so it must be the host's OWN number. The old
      // `parseFloat(...) || 80` silently turned "", "abc" or "0" into $80 and
      // accepted "5" despite the input advertising a $10 minimum — a host
      // could end up committing to a price they never chose. Refuse the save
      // with the same message the form shows instead.
      const budgetCheck = validateCleaningBudget(form.cleaning_budget);
      if (form.auto_create_cleaning && budgetCheck.error) {
        throw new Error(budgetCheck.error);
      }

      const { data, error } = await supabase
        .from("str_calendar_connections")
        .insert({
          user_id: user.id,
          platform: form.platform,
          ical_url: form.ical_url.trim().replace(/^webcal:/, "https:"),
          property_name: form.property_name.trim() || null,
          property_address: form.property_address.trim() || null,
          auto_create_cleaning: form.auto_create_cleaning,
          // Omitted (→ column default) only when auto-create is OFF and the
          // hidden field holds nothing usable; never overwritten with a
          // made-up number when the host did type one.
          ...(budgetCheck.value !== null ? { cleaning_budget: budgetCheck.value } : {}),
          cleaning_notes: form.cleaning_notes.trim() || null,
        })
        .select("id")
        .single();

      if (error) throw error;

      // Trigger an immediate sync for the new connection. Best-effort, but its answer is READ (Q1996): a feed it
      // couldn't load is said in the toast instead of a plain "Calendar connected".
      let syncError: string | null = null;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session) {
          const fnUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/str-ical-sync`;
          const res = await fetch(fnUrl, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${session.access_token}`,
            },
            body: JSON.stringify({ connection_id: data.id }),
          });
          if (res.ok) syncError = firstSyncError(await res.json());
        }
      } catch {
        // Non-fatal: no answer means the next cron run syncs it, and the card shows how that went.
      }

      return { ...data, syncError };
    },
    onSuccess: (saved) => {
      hapticSuccess();
      toast(connectedToastText(saved.syncError));
      setAddOpen(false);
      queryClient.invalidateQueries({ queryKey: ["str-calendar-connections"] });
      // FTU-0636: the first sync just ran, so the Ready to post card on this screen re-reads its drafts.
      queryClient.invalidateQueries({ queryKey: ["str-ready-turnovers"] });
    },
    onError: (err: Error) => {
      toast.error(userFacingError(err, wordInLang("jt.str.couldntConnectYourCalendarTry", "Couldn’t connect your calendar. Try again.")));
    },
  });

  // ── Manual sync ───────────────────────────────────────────────────────────
  async function handleSync(connectionId: string) {
    setSyncingId(connectionId);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Not authenticated");

      const fnUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/str-ical-sync`;
      const res = await fetch(fnUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ connection_id: connectionId }),
      });

      if (!res.ok) throw new Error(wordInLang("jt.str.couldntSyncYourCalendarTry", `Couldn't sync your calendar (${res.status}) — try again?`, { code: res.status }));
      const body = await res.json() as { results?: Array<{ turnovers_imported?: number; error?: string }> };
      const result = body.results?.[0];

      if (result?.error) {
        toast.error(wordInLang("jt.str.couldntSync", `Couldn’t sync. ${result.error}`, { error: result.error }));
      } else {
        // `jobs_created` (now `turnovers_imported`, Q768) was computed by the edge function, returned, and
        // never read — the one counter this feature has was dead. A sync that
        // posted three cleaning jobs and a sync that found nothing new looked
        // identical: the only on-screen change was the "last synced" line,
        // and that line only moves if the function's own (unguarded)
        // `last_synced_at` write happened to land.
        // Bare `toast(...)` on purpose — `toast.success` is a no-op app-wide
        // under toastPolicy, so a confirmation written that way renders
        // nothing at all.
        // Q768: the sync drafts each checkout (a notice opens Post a Job
        // pre-filled); it never posts an unpaid job, so never say "posted". FTU-1399: the drafts are listed on this
        // same screen (ReadyTurnovers, above the calendars), so the toast points there, not to Notifications.
        const imported = result?.turnovers_imported ?? 0;
        toast(
          imported > 0
            ? imported === 1
              ? wordInLang("jt.str.syncedOne", "Synced. 1 cleaning job is ready to post at the top of this page.")
              : wordInLang("jt.str.syncedMany", `Synced. ${imported} cleaning jobs are ready to post at the top of this page.`, { n: imported })
            : wordInLang("jt.str.syncedNoNewCheckoutsTo", "Synced. No new checkouts to cover."),
        );
      }
    } catch (err) {
      toast.error(userFacingError(err, wordInLang("jt.str.couldntSyncYourCalendarTry2", "Couldn’t sync your calendar. Try again.")));
    } finally {
      setSyncingId(null);
      queryClient.invalidateQueries({ queryKey: ["str-calendar-connections"] });
      // FTU-0636: checkouts the sync imported show in Ready to post now, not after its 60 s staleTime.
      queryClient.invalidateQueries({ queryKey: ["str-ready-turnovers"] });
    }
  }

  // ── Edit connection (FTU-0635) ────────────────────────────────────────────
  // Changing a link, budget, name, notes or the cleaning switch used to mean removing the calendar ("This can't be
  // undone") and adding it again. Saves the same columns the add writes, on this row only, then syncs it again.
  const { mutate: saveConnection, isPending: savingEdit } = useMutation({
    mutationFn: async ({ id, form }: { id: string; form: AddFormState }) => {
      const budgetCheck = validateCleaningBudget(form.cleaning_budget);
      if (form.auto_create_cleaning && budgetCheck.error) throw new Error(budgetCheck.error);
      const { data, error } = await supabase
        .from("str_calendar_connections")
        .update({
          platform: form.platform,
          ical_url: form.ical_url.trim().replace(/^webcal:/, "https:"),
          property_name: form.property_name.trim() || null,
          property_address: form.property_address.trim() || null,
          auto_create_cleaning: form.auto_create_cleaning,
          ...(budgetCheck.value !== null ? { cleaning_budget: budgetCheck.value } : {}),
          cleaning_notes: form.cleaning_notes.trim() || null,
        })
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error(wordInLang("str.edit.failed", "Couldn’t save that calendar. Try again."));
      return id;
    },
    onSuccess: (id) => {
      hapticSuccess();
      toast(wordInLang("str.edit.saved", "Calendar saved"));
      setEditing(null);
      queryClient.invalidateQueries({ queryKey: ["str-calendar-connections"] });
      void handleSync(id);
    },
    onError: (err: Error) => {
      toast.error(userFacingError(err, wordInLang("str.edit.failed", "Couldn’t save that calendar. Try again.")));
    },
  });

  // ── Remove connection ─────────────────────────────────────────────────────
  const { mutate: removeConnection } = useMutation({
    mutationFn: async (connectionId: string) => {
      const { data, error } = await supabase
        .from("str_calendar_connections")
        .update({ is_active: false })
        .eq("id", connectionId)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error(wordInLang("jt.str.couldntRemoveThatConnectionTry", "Couldn't remove that connection — try again?"));
      }
    },
    onSuccess: () => {
      hapticSuccess();
      toast(wordInLang("jt.str.calendarRemoved", "Calendar removed"));
      setRemovingId(null);
      queryClient.invalidateQueries({ queryKey: ["str-calendar-connections"] });
    },
    onError: () => {
      setRemovingId(null);
      toast.error(wordInLang("jt.str.couldntRemoveThatCalendarTry", "Couldn’t remove that calendar. Try again."));
    },
  });

  // ── Render ────────────────────────────────────────────────────────────────
  // The empty state OWNS the "Add a calendar" call to action, so the separate
  // collapsible row underneath it would be the same invitation twice (and was
  // why the old empty copy had to point "below"). Show one or the other: the
  // empty card until the host asks to add, the form from then on.
  // Q571: offline with nothing loaded is not "no calendars connected".
  const offlineEmpty = useFeedPhase({ status, fetchStatus }) === "offline-empty";
  const showEmptyState = !isLoading && !isError && !offlineEmpty && connections.length === 0 && !addOpen;

  // Factual cadence copy — verbatim in both places it renders (desktop rail /
  // mobile footnote). Only one of the two is ever on screen.
  const cadenceNote = wordInLang(
    "jt.str.cadence",
    "Helpr checks your calendar every few hours and tells you about each checkout up to 7 days out, with a cleaning job filled in for you to post. Nothing is posted or charged until you post it.",
  );

  return (
    <ProfileTabBody>
      <ProfileTabHeader title={wordInLang("jset.str-settings.label", TAB_TITLES.str_settings)} onBack={onBack} />
      {/* Fix queue 1203 V-410: who this page is for, above everything on it. The loading frame draws the same line. */}
      <TabIntroLine tab="str_settings" />

        {/* ONE card, every breakpoint (owner, 2026-08-29: "merge into 1"). This
            used to stack a desktop-only "How it works" rail ABOVE the
            calendars — a leftover from an old 12-col split whose grid classes
            (`lg:col-span-4` / `lg:col-span-8`) had gone dead the moment the
            parent lost its `grid`, so the two "columns" just stacked as plain
            block siblings: rail card, then empty-state card, both saying the
            same cadence sentence one after another. That sentence already
            lives inside whichever real card is showing (the empty state's
            footnote, or the "Add a calendar" card's footnote once connections
            exist) — it was `lg:hidden` there specifically to make room for
            the rail's desktop copy. Now that the rail is gone, both footnotes
            below render unconditionally, and the cadence note has exactly one
            home at every width. */}
          <div className="space-y-4">
          {/* Main column: calendars + add + help */}
          <section className="space-y-4 min-w-0">
            {/* Connected calendars */}
            {isLoading ? (
              // The same card the tab waited in while its code loaded, so there is one placeholder, not a tall card that
              // collapsed to a spinner and grew back.
              <ProfileTabBodyReserve tab="str_settings" />
            ) : offlineEmpty ? (
              <div className="flex">
                <OfflineEmptyState
                  body={wordInLang("jt.str.yourConnectedCalendarsWillLoad", "Your connected calendars will load here as soon as you're back online.")}
                  onRetry={() => void refetch()}
                />
              </div>
            ) : isError ? (
              <div className="flex">
                <ErrorState
                  variant="inline"
                  title={wordInLang("jt.str.weCouldntLoadYourCalendars", "We couldn't load your calendars.")}
                  body={wordInLang("jt.str.yourConnectedCalendarsAreStill", "Your connected calendars are still saved — we just couldn't reach them. Tap Try again before adding one, so you don't end up with a duplicate.")}
                  onRetry={() => void refetch()}
                  retryDisabled={isFetching}
                />
              </div>
            ) : showEmptyState ? (
              /* One card for one idea and one action: what this does, and the
                 button that does it. No `surfaceStyle` override (2026-08-30
                 fix): this had been pinned to the page's premium burnt-sienna
                 card material to read as one tier with SubscriptionPage, but
                 that made the FIRST thing a host sees on this page (the empty
                 state — the common case before any calendar is connected) the
                 one screen in the whole Profile sub-page family that isn't
                 the standard near-white `.liquid-glass` surface every other
                 empty state (Messages, My Posts/Jobs, Browse, Home History)
                 uses. Falls back to EmptyState's default liquid-glass now;
                 ConnectionCard and the "Add a calendar" card below still use
                 `cardStyle`, so the premium treatment stays once a host has
                 actually connected something. */
              <EmptyState
                variant="inline"
                icon={CalendarDays}
                title={wordInLang("jt.str.neverScrambleForACleaner", "Never scramble for a cleaner again")}
                body={
                  <>
                    {wordInLang("acct.str.emptyBody", "Connect your Airbnb or VRBO calendar. When a guest checks out, Helpr fills in a cleaning job for you to post, so you can line someone up before the next guest arrives.")}
                    {/* Fix queue 1203 V-411: cost, how it connects and what it never does, at body size above the button
                        (it was one 12px line under it). A calendar link is all the add form takes (ical_url).
                        EmptyState wraps `body` in a <p>, so the list is spans with list roles (a <ul> inside a <p> is invalid HTML). */}
                    <span role="list" className="mt-3 inline-block space-y-1.5 text-left list-disc pl-5" data-str-promises="">
                      <span role="listitem" className="list-item">{wordInLang("acct.str.free", "Free to use. You only pay when you hire a cleaner.")}</span>
                      <span role="listitem" className="list-item">{wordInLang("acct.str.link", "You paste a calendar link from Airbnb or VRBO. We never ask for your Airbnb password.")}</span>
                      <span role="listitem" className="list-item">{wordInLang("acct.str.notPosted", "Nothing is posted until you post it yourself.")}</span>
                    </span>
                  </>
                }
                action={
                  <BarkPillButton onClick={() => setAddOpen(true)}>
                    <Plus className="w-4 h-4 mr-1.5" />
                    {wordInLang("jt.str.addACalendar", "Add a calendar")}
                  </BarkPillButton>
                }
                /* Fine print INSIDE the card. This sentence used to print on
                   the bare page background underneath the card, which no other
                   Profile sub-page does — /pets, /family and /home-history all
                   keep their content in the card. Renders at every width now
                   that the desktop rail duplicating it is gone. */
                footnote={
                  <p
                    className="text-ds-12 max-w-[26rem] mx-auto"
                    style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                  >
                    {cadenceNote}
                  </p>
                }
              />
            ) : (
              <>
                {connections.length > 0 && <ReadyTurnovers />}
                {connections.length > 0 && (
                  <div className="space-y-3">
                    {connections.map((conn) =>
                      editing?.conn.id === conn.id ? (
                        <div key={conn.id} className="rounded-ds-md p-4 space-y-3" style={cardStyle} data-str-editing="">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-display font-semibold text-ds-15" style={{ color: "hsl(var(--ink-deep))" }}>
                              {wordInLang("str.edit.title", "Edit calendar")}
                            </p>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setEditing(null)}
                              className="gap-1 text-ds-12 font-medium"
                              style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                            >
                              {wordInLang("str.edit.cancel", "Cancel")}
                              <X className="w-4 h-4" />
                            </Button>
                          </div>
                          <AddCalendarForm
                            initial={connectionForm(conn)}
                            focusUrl={editing.focusUrl}
                            onAdd={(form) => saveConnection({ id: conn.id, form })}
                            loading={savingEdit}
                          />
                        </div>
                      ) : (
                        <ConnectionCard
                          key={conn.id}
                          conn={conn}
                          onSync={handleSync}
                          onRequestRemove={setConnToRemove}
                          onEdit={(c, focusUrl) => setEditing({ conn: c, focusUrl })}
                          syncing={syncingId === conn.id}
                          removing={removingId === conn.id}
                        />
                      ),
                    )}
                  </div>
                )}

                {/* Add calendar collapsible. Collapsing it with no calendars
                    connected hands the screen back to the empty state, so the
                    host is never left staring at a lone closed row. */}
                <div className="rounded-ds-md overflow-hidden" style={cardStyle}>
                  {/* Collapsed: the whole row opens the form (chevron-down).
                      Expanded (2026-08-30 fix): swapped the chevron for an
                      explicit X/Cancel — a chevron that flips to point "up"
                      reads as "collapse this section," which is accurate but
                      easy to miss as a way to back out of adding a calendar;
                      an X is the unambiguous "cancel this" affordance used
                      everywhere else a form/sheet closes in this app (see
                      PetForm's header X). Click target and behavior
                      (toggle addOpen) are unchanged — only the icon/label. */}
                  <ListRow
                    variant="flush"
                    className="min-h-11 justify-between"
                    onClick={() => setAddOpen((v) => !v)}
                    aria-expanded={addOpen}
                    aria-controls={addOpen ? "add-calendar-form" : undefined}
                    aria-label={addOpen ? wordInLang("jt.str.cancelAddingACalendar", "Cancel adding a calendar") : undefined}
                  >
                    <div className="flex items-center gap-2">
                      <Plus
                        className="w-4 h-4"
                        style={{ color: "hsl(var(--bark))" }}
                      />
                      <span
                        className="font-display font-semibold text-ds-14"
                        style={{ color: "hsl(var(--ink-deep))" }}
                      >
                        {wordInLang("jt.str.addACalendar", "Add a calendar")}
                      </span>
                    </div>
                    {addOpen ? (
                      <span
                        className="inline-flex items-center gap-1 text-ds-12 font-medium"
                        style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                      >
                        {wordInLang("jt.str.cancel", "Cancel")}
                        <X className="w-4 h-4" />
                      </span>
                    ) : (
                      <ChevronDown className="w-4 h-4" style={{ color: "hsl(var(--olivewood) / 0.8)" }} />
                    )}
                  </ListRow>

                  {addOpen && (
                    <div id="add-calendar-form" className="px-4 pb-4">
                      <AddCalendarForm
                        onAdd={(form) => addConnection(form)}
                        loading={adding}
                      />
                    </div>
                  )}

                  {/* Same fine print as the empty state's, in the same place
                      relative to the content: inside the last card rather than
                      stranded on the page background beneath it. */}
                  <p
                    className="px-4 pt-0.5 pb-3.5 text-ds-12"
                    style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                  >
                    {cadenceNote}
                  </p>
                </div>
              </>
            )}
          </section>
        </div>

      {/* Removing is a soft-delete (`is_active: false`) and there is no
          archived view, so from the host's side it is permanent — the confirm
          copy says so rather than implying it can be undone. Confirming closes
          this dialog; the card's own trash button takes over the pending
          spinner while the mutation runs. */}
      <BrandConfirmDialog
        open={connToRemove !== null}
        onOpenChange={(open) => { if (!open) setConnToRemove(null); }}
        title={
          connToRemove
            ? wordInLang("jt.str.remove", `Remove ${connToRemove.property_name || "this calendar"}?`, { name: connToRemove.property_name || "this calendar" })
            : wordInLang("jt.str.removeThisCalendar", "Remove this calendar?")
        }
        description="Helpr will stop syncing it and won't draft any more cleaning jobs from it. Cleaning jobs already posted stay exactly as they are."
        callout={{
          text: wordInLang("jt.str.thisCantBeUndoneYoud", "This can't be undone — you'd have to paste the calendar URL in again to reconnect."),
        }}
        primaryLabel={wordInLang("jt.str.remove2", "Remove")}
        primaryTone="sienna"
        primaryHaptic="warning"
        onPrimary={() => {
          if (!connToRemove) return;
          setRemovingId(connToRemove.id);
          removeConnection(connToRemove.id);
          setConnToRemove(null);
        }}
        secondaryLabel={wordInLang("jt.str.cancel", "Cancel")}
      />
    </ProfileTabBody>
  );
}
