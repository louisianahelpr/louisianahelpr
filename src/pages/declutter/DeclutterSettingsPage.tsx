import { Bell, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { hasInAppHistory } from "@/lib/inAppHistory";
import { SELL_START_PATH } from "@/lib/declutter/sellChooser";
import { ConfirmSheet } from "@/components/declutter/DeclutterConfirmSheet";
import { useQueries, useQuery } from "@tanstack/react-query";
import AppPage from "@/components/AppPage";
import { ListingDefaultsCard } from "@/components/declutter/DeclutterListingDefaults";
import { DeclutterSettingsSkeleton } from "@/components/declutter/DeclutterSkeletons";
import { myItemsQuery } from "@/components/declutter/myItemsQuery";
import { MY_SELLER_DELIVERY_KEY } from "@/components/declutter/SellerDeliverySettings";
import { SectionHeading } from "@/components/declutter/DeclutterTradeViews";
import { DeclutterGate } from "@/components/declutter/declutterUi";
import { MeetupTimesCard } from "@/components/declutter/MeetupTimesCard";
import { SellPorchPlaces } from "@/components/declutter/SellPorchPlaces";
import { SellMeetupSpots } from "@/components/declutter/SellMeetupSpots";
import { AwayCard } from "@/components/declutter/AwayMode";
import { SettingsUnsavedProvider, useUnsavedForms } from "@/components/declutter/settingsUnsaved";
import { fetchMyAway } from "@/lib/declutter/api";
import { useArrivalGate } from "@/hooks/useArrivalGate";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useFeature } from "@/hooks/useFeature";
import { usePageTitle } from "@/hooks/usePageTitle";
import { fetchMyPickupWindows } from "@/lib/declutter/api";
import { fetchBundleRule } from "@/lib/declutter/bundle";
import { fetchLastSetup } from "@/lib/declutter/lastSetup";
import { MY_MEETUP_SPOTS_KEY, fetchMeetupSuggestions, fetchMyMeetupSpots } from "@/lib/declutter/meetup";
import { MY_PORCH_PLACES_KEY, fetchMyPorchPlaces } from "@/lib/declutter/porchPlaces";
import { SELLER_DEFAULTS, fetchSellerDefaults } from "@/lib/declutter/sellerDefaults";
import { fetchMySellerDelivery } from "@/lib/declutter/sellerDelivery";
import type { MsgKey } from "@/lib/i18n/en";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enListingParts";
import "@/lib/i18n/enDeclTop5";

/**
 * FTU-0868: a seller could add meet spots buyers never see, because the Safe meeting spot tick sat at the bottom of
 * Listing defaults. While it is not ticked, say so under Meet spots and offer a jump to the tick. The same query key
 * the Listing defaults card and MeetupTimesCard read, so saving the tick hides this note.
 */
export function MeetSpotsHiddenNote({ userId }: { userId: string }) {
  const defaults = useQuery({ queryKey: ["declutter", "seller-defaults", userId], queryFn: () => fetchSellerDefaults(userId) });
  // No saved row (a first-time seller) means SELLER_DEFAULTS, which the Listing defaults card shows: porch only, so the note shows.
  if (!defaults.isSuccess) return null;
  if ((defaults.data ?? SELLER_DEFAULTS).handovers.includes("meetup")) return null;
  return (
    <p role="note" className="text-ds-13 text-muted-foreground" data-meet-hidden-note="">
      {t("dset.meetHidden")}{" "}
      <Button type="button" variant="link" size="sm" className="h-auto whitespace-normal p-0 text-left text-ds-13 font-medium text-foreground underline underline-offset-2"
        onClick={() => document.querySelector("[data-defaults-ways]")?.scrollIntoView({ behavior: "smooth", block: "center" })}>
        {t("dset.meetHiddenGo")}
      </Button>
    </p>
  );
}

/** The page's index (F346): each name is the English aria-label of a section on this page; INDEX_LABEL holds its words in the reader's language. */
// FTUD-185: Listing defaults ("How buyers can get it") comes first; it decides whether meet spots and meetup times matter.
// FTUD-188: Away mode has its own row here too (it was only on the Selling tab).
const SETTINGS_INDEX = ["Listing defaults", "Pickup places", "Meet spots", "Meetup times", "Away mode", "Notifications"] as const;
/** Area 06b L6: Meet spots is headed by its own h2 (aria-labelledby), so its index chip finds it by its test id. */
const INDEX_TARGET: Partial<Record<(typeof SETTINGS_INDEX)[number], string>> = { "Meet spots": '[data-testid="sell-meetup-spots"]', "Meetup times": "[data-meetup-times-card]", "Pickup places": "[data-porch-places-card]" };
/** Audit 11-20 night Low 6: what each chip says, and the aria-label of its section, in the reader's language. */
const INDEX_LABEL: Record<(typeof SETTINGS_INDEX)[number], MsgKey> = { "Pickup places": "lp.pp.title", "Meet spots": "lp.ms.title", "Meetup times": "dsl.mt.title", "Listing defaults": "dset.defaults", "Away mode": "dt5.away.title", "Notifications": "dset.notifications" };

/**
 * ONE SETTLED PAINT (Q169; prod-audit 43691657529 on 2026-11-15 page-settle): each card read its own data and grew when it landed
 * (pickup places from a "Loading" row to 342px, then the police-spot suggestions, the meetup-times card and listing
 * defaults), so the page jumped twice: CLS 0.38 at 375 and 0.25 at 1440. The page now observes the same queries (same
 * keys and functions, so no extra request) and shows its bones until every one has answered (an error is an answer
 * too), then paints every card in one commit. Places and defaults are the main reads; the rest may hold the paint for
 * at most ARRIVAL_CAP_MS after them (useArrivalGate), so a hung read never keeps the page on its bones.
 * Guard: src/pages/declutter/declutterSettingsOnePaint.test.tsx.
 */
function useSettingsReadsSettled(userId: string): boolean {
  const bundleOn = useFeature("declutter");
  const deliveryOn = useFeature("declutter_seller_delivery");
  const [places, defaults, windows, spots, suggestions, items, bundle, away] = useQueries({
    queries: [
      { queryKey: MY_PORCH_PLACES_KEY, queryFn: fetchMyPorchPlaces },
      { queryKey: ["declutter", "seller-defaults", userId], queryFn: () => fetchSellerDefaults(userId) },
      { queryKey: ["declutter", "windows", userId], queryFn: () => fetchMyPickupWindows(userId) },
      { queryKey: MY_MEETUP_SPOTS_KEY, queryFn: fetchMyMeetupSpots },
      { queryKey: ["declutter", "meetup-suggestions"], queryFn: fetchMeetupSuggestions, staleTime: 10 * 60_000 },
      myItemsQuery(userId),
      { queryKey: ["declutter", "bundle-rule", userId], queryFn: () => fetchBundleRule(userId), enabled: bundleOn },
      // FTUD-188: Away mode's own read and key (AwayCard), so its row paints with the rest.
      { queryKey: ["declutter", "away", userId], queryFn: () => fetchMyAway(userId) },
    ],
  });
  // Reads that depend on another, enabled in the same render the cards enable them: the last listing's area while no
  // place is saved (SellPorchPlaces), and the delivery terms under a ticked "I'll deliver" (SellerDeliveryDetails).
  const noPlaces = Array.isArray(places.data) && places.data.length === 0;
  const delivers = deliveryOn && !!defaults.data?.handovers.includes("seller_delivery");
  const [last, delivery] = useQueries({
    queries: [
      { queryKey: ["declutter", "last-setup", userId], queryFn: () => fetchLastSetup(userId), enabled: noPlaces, staleTime: 60_000 },
      { queryKey: MY_SELLER_DELIVERY_KEY, queryFn: fetchMySellerDelivery, enabled: delivers },
    ],
  });
  // Settled: answered, or not asked for. Status, not isFetching: an enabled read that has not started is not settled.
  const settled = (q: { status: string }, asked = true) => !asked || q.status !== "pending";
  const primary = settled(places) && settled(defaults);
  const secondary = settled(windows) && settled(spots) && settled(suggestions) && settled(items)
    && settled(bundle, bundleOn) && settled(away) && settled(last, noPlaces) && settled(delivery, delivers);
  return useArrivalGate(primary, secondary);
}

/**
 * /declutter/settings (owner 2026-10-30: "a settings gear like Jobs"): pickup places (each with its own days and hours;
 * the separate Pickup times card is gone, LEAD-PLACE-TIMES owner 2026-10-31), listing defaults (with the bundle
 * discount and the delivery terms), notifications. Each setting keeps its own save. Places come first: under the other
 * settings they sat at y 1507 at 375 and sellers couldn't find how to add a second address. The 404 unless 'declutter' is on (DeclutterGate).
 */
function DeclutterSettings() {
  useLanguage();
  usePageTitle(t("dset.pageTitle"));
  const { user } = useCurrentUser();
  if (!user) return null;
  return <DeclutterSettingsBody user={user} />;
}

function DeclutterSettingsBody({ user }: { user: { id: string } }) {
  useLanguage();
  const ready = useSettingsReadsSettled(user.id);
  // Walk 3 DS3-16 (12-1): Back with an unsaved Listing defaults change asks first (it left and the change was lost,
  // with only a toast after the fact). Shops' "Edit my shop" asks the same way.
  const [unsaved, setUnsaved] = useState(false);
  // FTUD-187: and so does a half-typed pickup place, meet spot, delivery or meetup times form.
  const [formsUnsaved, reportUnsaved] = useUnsavedForms();
  const anyUnsaved = unsaved || formsUnsaved;
  const [confirmLeave, setConfirmLeave] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  // FTU-1229: opened from the Sell form's Change (?from=sell), Back goes back to the listing (kept on the device).
  const params = new URLSearchParams(location.search);
  // DEC-313: from a saved draft (&item=), back to that draft, which then takes what was changed here.
  const fromDraft = params.get("item");
  const backTo = params.get("from") !== "sell" ? "/declutter?tab=selling"
    : fromDraft && /^[0-9a-f-]{36}$/i.test(fromDraft) ? `/declutter/sell?item=${fromDraft}&from=settings` : SELL_START_PATH;
  // FTUD-185: "Choose a safe meeting spot" (FirstSalePickup) opens with Safe meeting spot ticked and the spot form open.
  const addMeetSpot = params.get("focus") === "meetup";
  // DEC-377: the Meetup times card shows only when a meetup is offered, so its index chip does too.
  const settingsDefaults = useQuery({ queryKey: ["declutter", "seller-defaults", user.id], queryFn: () => fetchSellerDefaults(user.id) });
  const meetupOffered = (settingsDefaults.data ?? SELLER_DEFAULTS).handovers.includes("meetup");
  // FTUD-185: Meet spots show only when Safe meeting spot is ticked (or spots are already saved, with the note saying why
  // buyers don't see them), not as a hunt for a tick further down.
  const mySpots = useQuery({ queryKey: MY_MEETUP_SPOTS_KEY, queryFn: fetchMyMeetupSpots });
  const showSpots = meetupOffered || addMeetSpot || (Array.isArray(mySpots.data) && mySpots.data.length > 0);
  if (!ready) return <DeclutterSettingsSkeleton />;
  return (
    <AppPage title={t("dset.title")} backTo={backTo} onBack={anyUnsaved ? () => setConfirmLeave(true) : undefined}>
      <SettingsUnsavedProvider value={reportUnsaved}>
      <div className="space-y-section pb-6" data-testid="declutter-settings">
        {/* Q2574 (audit 1102a): Browse's gear opens this page, and a buyer met only seller setup (places, meet spots,
            listing defaults) with Notifications, the one part for them, below a long scroll. The seller block says it
            is for selling; places still come first in it (sellers couldn't find how to add a second address). */}
        <section className="space-y-2" aria-label={t("dset.selling")} data-settings-selling="">
          <SectionHeading title={t("dset.selling")} />
          {/* Audit 11-10 F346: "Notifications ... are at the end." was an odd first line; a short index says what is on
              the page and still takes a buyer straight to Notifications (Q2574). */}
          {/* Area 06b L6 (design audit 11-18): 44px chips, Meet spots included (were 19px text links that skipped it). */}
          {/* V-251: outlined pills here looked like the 5% / 10% choices below; they are text links in one sideways row,
              after "Jump to:". */}
          {/* FTUD-340: the row ran off a phone's edge with no hint that more was there; it wraps, so every name shows. */}
          <nav aria-label={t("dset.onThisPage")} className="flex flex-wrap items-center gap-x-4" data-settings-index="">
            <span className="shrink-0 text-ds-14 text-muted-foreground" aria-hidden>{t("dset.jumpTo")}</span>
            {SETTINGS_INDEX.filter((name) => (name !== "Meetup times" || meetupOffered) && (name !== "Meet spots" || showSpots)).map((name) => (
              <Button key={name} variant="link" size="inlineTap" data-settings-index-chip=""
                className="shrink-0 text-ds-14 font-semibold tracking-normal"
                onClick={() => document.querySelector(INDEX_TARGET[name] ?? `section[aria-label="${t(INDEX_LABEL[name])}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" })}>{t(INDEX_LABEL[name])}</Button>
            ))}
          </nav>
          <div className="space-y-section">
            <section className="space-y-2" aria-label={t("dset.defaults")}>
              <SectionHeading title={t("dset.defaults")} />
              <ListingDefaultsCard userId={user.id} onUnsaved={setUnsaved} tickMeetup={addMeetSpot} />
            </section>
            <SellPorchPlaces card />
            {/* B110 (owner 11-01): the seller's own public meet spots, for buyers choosing Meet up. */}
            {showSpots && <SellMeetupSpots startAdding={addMeetSpot} />}
            {showSpots && <MeetSpotsHiddenNote userId={user.id} />}
            {/* Lead's call 2026-10-31: the usual times are only for meetups, so they show only when a meetup is offered. */}
            <MeetupTimesCard userId={user.id} />
            {/* FTUD-188: Away mode, findable from settings as well as the Selling tab. */}
            <AwayCard userId={user.id} />
          </div>
        </section>
        {/* LEAD-BUNDLE-DROPDOWN / LEAD-DELIVER-TWICE (owner 2026-10-31): the bundle discount is a row in Listing defaults
            under the free-after row, and delivery's price and times open under its "I'll deliver" tick, so the old
            "Delivery and bundles" section is gone. */}
        <section className="space-y-2" aria-label={t("dset.notifications")}>
          <SectionHeading title={t("dset.notifications")} />
          <Link
            to="/profile?tab=notifications&show=declutter"
            className="flex min-h-11 items-center gap-3 rounded-[20px] border border-border bg-card px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Bell className="h-5 w-5 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">
              {/* V-253: the same sizes as the setting rows above (it was 14 / 12px, the smallest words on the page). */}
              <span className="block text-ds-15 font-semibold">{t("dset.notifRow")}</span>
              <span className="block text-ds-13 text-muted-foreground">{t("dset.notifHint")}</span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        </section>
      </div>
      </SettingsUnsavedProvider>
      <ConfirmSheet open={confirmLeave} onClose={() => setConfirmLeave(false)} title={t("dset.leaveQ")} confirmLabel={t("dset.leave")} cancelLabel={t("dset.keepEditing")} testId="leave-settings" plain
        onConfirm={() => { setConfirmLeave(false); if (hasInAppHistory(location.key)) navigate(-1); else navigate(backTo); }}>
        {t(unsaved && !formsUnsaved ? "dset.leaveBody" : "dset.leaveBodyAny")}
      </ConfirmSheet>
    </AppPage>
  );
}

export default function DeclutterSettingsPage() {
  return (
    <DeclutterGate skeleton={<DeclutterSettingsSkeleton />}>
      <DeclutterSettings />
    </DeclutterGate>
  );
}
