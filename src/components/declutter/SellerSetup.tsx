/**
 * One-time setup before a seller's first post (owner 2026-10-30: "Make them set up location, pick up info and that kind
 * of stuff before listing so it's not asked every time they post. Don't even include it in posting.").
 *
 * Ease batch (owner-approved 2026-11-20: 9 members opened Declutter in 30 days and only 2 listed): the ONE item and
 * Give it away forms no longer sit behind this screen. They ask the address inline only when it is missing and start
 * the times at a shown, changeable "every day 5-8 PM" (FirstSalePickup.tsx), saving through the same saveSellerSetup (lib/declutter/sellerSetupSave.ts).
 *
 * The gate sits in front of the bunch posting forms (Sell a bunch, moving out). It asks only for what
 * is missing and says why; a returning seller with everything saved never sees it. A saved draft (?item=) has its own
 * values and is not gated. What it saves goes where Settings already keeps it, with the RPCs Settings already uses:
 *   - the address: a saved pickup place, with the exact point looked up here (useExactAddressPoint: an exact match or the
 *     seller's own position at the address, never a town or street point; declutter_save_porch_place);
 *   - the times: declutter pickup windows;
 *   - the ways, price drops, keep it up and make it free: declutter_seller_defaults. F124 (UI audit 11-09, owner): these
 *     are NOT asked. A first-timer gets SELLER_DEFAULTS saved with the address and times (porch pickup, 5% a night down
 *     to half the price, offers on, trades off, never free) and changes them in Declutter settings.
 * The address is settled first, so a lookup that can't place it writes nothing. After that each save is its own step, so
 * a failure part way never asks again for what already went through.
 */
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import AppPage from "@/components/AppPage";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { ErrorState } from "@/components/ui/ErrorState";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAgeGate } from "@/hooks/useAgeGate";
import { fetchMyPickupWindows, type PickupWindow } from "@/lib/declutter/api";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { anyNeeded, saveSellerSetup, setupNeeds, type SetupNeeds } from "@/lib/declutter/sellerSetupSave";
import { AddressNeedsExactSpot } from "./AddressNeedsExactSpot";
import { FIRST_SALE_WINDOWS, PickupTimesEditor, PickupTimesQuickChoice, daysAndHours, pickupWindowsProblem } from "./DeclutterPickupTimes";
import { DeclutterSellSkeleton } from "./DeclutterSkeletons";
import { SellerSetupWays, type SetupWay } from "./SellerSetupWays";
import { SellerDeliveryDetails, MY_SELLER_DELIVERY_KEY } from "./SellerDeliverySettings";
import { fetchMySellerDelivery } from "@/lib/declutter/sellerDelivery";
import { SellerAddressField } from "./SellerAddressField";
import { SellHowPaid } from "./SellFormParts";
import { noCityInAddress } from "./sellForm";
import { useExactAddressPoint } from "./useExactAddressPoint";
import { useSavedPickup } from "./useSavedPickup";
import { SELLER_DEFAULTS } from "@/lib/declutter/sellerDefaults";
import "@/lib/i18n/enSellForm";
import "@/lib/i18n/enListingParts";
import "@/lib/i18n/enDeclSell";
import { t as tr, useLanguage } from "@/lib/i18n/language";


function SetupScreen({ userId, needs, savedWindows }: { userId: string; needs: SetupNeeds; savedWindows: PickupWindow[] }) {
  useLanguage();
  const qc = useQueryClient();
  const [address, setAddress] = useState("");
  const place = useExactAddressPoint();
  const [area, setArea] = useState("");
  // FTU-1234 (fix queue 12-03): the times start at every day 5-8 PM, the same start the one-item screen uses
  // (FirstSalePickup), SHOWN as one line with Change, never hidden (audit single-free #16), so a first-timer is not
  // made to build a weekly schedule before any photo step.
  const [windows, setWindows] = useState<PickupWindow[]>(FIRST_SALE_WINDOWS);
  const [changing, setChanging] = useState(false);
  // V-241: until the seller changes them, the starting times are a suggestion, said as "No pickup times yet".
  const [picked, setPicked] = useState(false);
  const pickTimes: typeof setWindows = (f) => { setPicked(true); setWindows(f); };
  const [problem, setProblem] = useState<string | null>(null);
  // V-236 (fix queue 12-03, Q3-38): the price drops are a switch the seller sees, on as before (SELLER_DEFAULTS).
  const [drops, setDrops] = useState(SELLER_DEFAULTS.drops);
  // V-237: how buyers get the things; the saved ways follow it. Home pickup is what it always was.
  const [way, setWay] = useState<SetupWay>("porch");
  // Buyers are only offered "I'll deliver" once "I can deliver" is on with a price, so Save waits for it (same read as the card).
  const delivery = useQuery({ queryKey: MY_SELLER_DELIVERY_KEY, queryFn: fetchMySellerDelivery, enabled: way === "seller_delivery" });

  const save = useMutation({
    mutationFn: async () => {
      if (needs.pickup && address.trim().length < 5) throw new Error("setup_address");
      const delivering = needs.defaults && way === "seller_delivery";
      if (delivering && (!delivery.data?.enabled || delivery.data.rate_cents == null || delivery.data.windows.length === 0)) throw new Error("setup_delivery");
      // V-237: while "I'll deliver" is chosen the times card is hidden; the times the seller gave under "When you can deliver" are the ones saved.
      const times = delivering && delivery.data ? delivery.data.windows : windows;
      if (needs.times && pickupWindowsProblem(times)) throw new Error("setup_times");
      await saveSellerSetup({ userId, needs, address, area, locate: place.locate, windows: times, savedWindows, qc, drops, handovers: [way] });
    },
    onError: (err) => {
      const code = err instanceof Error ? err.message : "";
      // The note under the address says what to do, with "I'm at this address".
      if (code === "address_not_exact") return;
      const said: Record<string, string> = {
        setup_address: tr(way === "porch" ? "dsu.addAddress" : "dsu.addAddressOther"),
        setup_delivery: tr("dsu.deliveryFirst"),
        setup_times: pickupWindowsProblem(windows) ?? "",
        invalid_location: tr("dsu.notFound"),
        // The lookup itself is down: the address may be fine, so this never reads as "not found".
        address_lookup_unavailable: declutterErrorMessage({ message: "address_lookup_unavailable" }),
        setup_area: noCityInAddress(),
      };
      if (said[code]) setProblem(said[code]);
      else toast.error(declutterErrorMessage(err));
    },
    onMutate: () => setProblem(null),
  });

  return (
    <AppPage title={tr("dsu.title")} backTo="/declutter?tab=selling" narrow>
      {/* Q2582 (audit 1102a): the 576px column starts under the title. Deep audit 11-22 #47: both are one centered
          column (AppPage `narrow`), so it starts under the title AND leaves no empty band on one side. */}
      <div className="space-y-6" data-seller-setup="">
        <p className="text-ds-15 text-foreground">
          {tr("dsu.intro")}
        </p>
        {/* V-226: the same free-to-list, how-and-when-paid line the sell screens carry. */}
        <SellHowPaid />
        {needs.defaults && <SellerSetupWays value={way} onChange={setWay} />}
        {needs.defaults && way === "seller_delivery" && <SellerDeliveryDetails />}
        {needs.pickup && (
          <section className="space-y-2 rounded-[20px] border border-border bg-card p-4" data-setup-pickup="">
            <label htmlFor="setup-address" className="block text-ds-15 font-semibold text-foreground">{tr(way === "porch" ? "dsu.address" : "dsu.addressYours")}</label>
            <SellerAddressField id="setup-address" ariaLabel={tr(way === "porch" ? "dsu.address" : "dsu.addressYours")} value={address} place={place} onChange={(a, city) => { setAddress(a); setArea(city); setProblem(null); }} />
            <AddressNeedsExactSpot typedAddress={address} inexact={place.inexact} locating={place.locating} shareMyLocation={place.shareMyLocation} saving />
            <p className="text-ds-13 text-muted-foreground" data-setup-address-note="">{tr(way === "porch" ? "dsu.addressPrivate" : way === "meetup" ? "dsu.addressPrivateMeetup" : "dsu.addressPrivateDeliver")}</p>
          </section>
        )}
        {needs.times && !(needs.defaults && way === "seller_delivery") && (
          <section className="space-y-2 rounded-[20px] border border-border bg-card p-4" data-setup-times="">
            <h2 className="text-ds-15 font-semibold text-foreground">{tr("dsu.when")}</h2>
            {/* V-241: with no day picked yet, it says so the same way Declutter settings and Sell do. */}
            {windows.length === 0 && <p className="text-ds-13 text-muted-foreground" data-setup-no-times="">{tr("sf.fs.setupNoTimes")}</p>}
            {/* FTUD-86: asked as a choice first, as on the one-item screen. */}
            <PickupTimesQuickChoice windows={windows} picked={picked} onPick={(ws) => pickTimes(() => ws)} />
            {/* FTU-1234: one line, as on the one-item screen; the day chips only behind Change. */}
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="min-w-0 flex-1 text-ds-14 text-foreground [overflow-wrap:anywhere]">
                <span className="font-semibold" data-setup-times-label="">{tr(picked ? "sf.fs.times" : "sf.fs.setupTimesNone")}</span>{" "}
                <span data-setup-times-line="">{daysAndHours(windows)}</span>
              </p>
              <InlineTextButton className="text-ds-14 font-semibold text-[hsl(var(--sage-ink))]" aria-expanded={changing} data-setup-times-change=""
                onClick={() => setChanging((c) => !c)}>
                {changing ? tr("sf.fs.done") : tr("sf.fs.change")}
              </InlineTextButton>
            </div>
            {changing && <PickupTimesEditor windows={windows} setWindows={pickTimes} />}
          </section>
        )}
        {/* V-238 (fix queue 12-03, Q3-38): the intro says "where and when", so a seller whose times are already saved
            sees them here too (read only, changed in Declutter settings), not only the address. */}
        {!needs.times && savedWindows.length > 0 && (
          <section className="space-y-2 rounded-[20px] border border-border bg-card p-4" data-setup-saved-times="">
            <p className="text-ds-14 text-foreground [overflow-wrap:anywhere]">
              <span className="font-semibold">{tr("sf.fs.times")}</span> <span data-setup-saved-times-line="">{daysAndHours(savedWindows)}</span>{" "}
              <Link to="/declutter/settings" className="font-semibold text-[hsl(var(--sage-ink))] underline underline-offset-2" data-setup-saved-times-change="">{tr("sf.fs.change")}</Link>
            </p>
          </section>
        )}
        {/* V-236: F124 still asks nothing here, but the drops a first-timer gets are a visible switch in normal text, not
            in the fine print below, so no one is surprised to see their price lower. */}
        {needs.defaults && (
          <section className="flex items-start gap-3 rounded-[20px] border border-border bg-card p-4" data-setup-drops={drops ? "on" : "off"}>
            <label htmlFor="setup-drops" className="min-w-0 flex-1">
              <span className="block text-ds-15 font-semibold text-foreground">{tr("lp.dropsSwitch")}</span>
              <span className="block text-ds-14 text-foreground" data-setup-drops-line="">
                {drops ? tr("sf.fs.setupDropsOn", { pct: SELLER_DEFAULTS.dropPct }) : tr("lp.ld.dropsOff")}
              </span>
            </label>
            <Switch id="setup-drops" checked={drops} onCheckedChange={(v) => setDrops(v === true)} />
          </section>
        )}
        {needs.defaults && (
          <p className="text-ds-13 text-muted-foreground" data-setup-defaults="">
            {tr(way === "porch" ? "sf.fs.setupDefaultsRest" : "sf.fs.setupDefaultsRestOther")}{" "}
            <Link to="/declutter/settings" className="font-semibold text-foreground underline underline-offset-2">{tr("dsu.changeDefaults")}</Link>
          </p>
        )}
        {problem && <p role="alert" className="text-ds-13 font-semibold text-destructive-ink" data-setup-problem="">{problem}</p>}
        <Button type="button" className="w-full rounded-full" disabled={save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? tr("dsu.saving") : tr("dsu.save")}
        </Button>
      </div>
    </AppPage>
  );
}

/** In front of a posting form: asks what is missing, once. A failed read offers a retry, since the form no longer asks. */
export function SellerSetupGate({ children }: { children: ReactNode }) {
  const { user } = useCurrentUser();
  const { underAge } = useAgeGate();
  const userId = user?.id;
  const setup = useSavedPickup(userId, () => {});
  const windows = useQuery({ queryKey: ["declutter", "windows", userId], queryFn: () => fetchMyPickupWindows(userId!), enabled: !!userId });
  // The posting forms say what they need of an under-18 or signed-out member themselves.
  if (!userId || underAge) return <>{children}</>;
  if (setup.failed || windows.isError) {
    return (
      <AppPage title={tr("dsu.sell")} backTo="/declutter?tab=selling" narrow>
        <ErrorState variant="inline" title={tr("dsu.loadFailed")} body={tr("dsu.loadFailedBody")} onRetry={() => { setup.reload(); void windows.refetch(); }} />
      </AppPage>
    );
  }
  if (!setup.settled || !windows.isFetched) return <DeclutterSellSkeleton />;
  const saved = (windows.data ?? []).map((r) => ({ weekday: r.weekday, starts: r.starts_local.slice(0, 5), ends: r.ends_local.slice(0, 5) }));
  const needs = setupNeeds({ hasPickup: !!setup.pickup, hasWindows: saved.length > 0, hasSettings: setup.hasSettings });
  if (anyNeeded(needs)) return <SetupScreen userId={userId} needs={needs} savedWindows={saved} />;
  return <>{children}</>;
}
