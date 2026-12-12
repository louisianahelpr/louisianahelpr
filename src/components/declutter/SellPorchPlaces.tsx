/**
 * Porch pickup places, the seller's side (D-NEW14, owner-approved design 2026-10-29): up to 5 places, each with its
 * own weekdays. With at least one saved, SellPorchDays steps aside (the place's days apply) and the buyer picks a
 * place at checkout; with none, porch pickup works exactly as before. Saved as the seller taps Save, per SELLER, like
 * the pickup times, so it applies to all their listings. The server keeps every rule (declutter_save_porch_place).
 * Hidden until the migration is on the server (PGRST202), and on a failed read (said, not silent).
 */
import { useReportUnsaved } from "./settingsUnsaved";
import { type ReactNode, useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Lock, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/input";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import {
  deleteMyPorchPlace, fetchMyPorchPlaces, MAX_PORCH_PLACES, MY_PORCH_PLACES_KEY, PORCH_PLACES_NOT_DEPLOYED,
  saveMyPorchPlace, type MyPorchPlace,
} from "@/lib/declutter/porchPlaces";
import { AddressNeedsExactSpot } from "./AddressNeedsExactSpot";
import { ConfirmPickupSpot } from "./ConfirmPickupSpot";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { fetchMyPickupWindows, type PickupWindow } from "@/lib/declutter/api";
import { fetchLastSetup } from "@/lib/declutter/lastSetup";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { FIRST_SALE_WINDOWS, PickupTimesEditor, pickupWindowsProblem, placeHoursLine } from "./DeclutterPickupTimes";
import { SellerAddressField } from "./SellerAddressField";
import { noCityInAddress } from "./sellForm";
import { useExactAddressPoint } from "./useExactAddressPoint";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { t } from "@/lib/i18n/language";

/**
 * `saved`: a saved place's own point. Kept while its address is unchanged, so editing its hours moves nothing buyers rely on.
 * `windows`: the place's days and hours (LEAD-PLACE-TIMES, owner 2026-10-31: one Pickup places card, each place with its
 * own days and hours set with the same "Same hours every day / Different each day" control the pickup times used).
 */
type Draft = { id: string | null; label: string; address: string; area: string; windows: PickupWindow[]; saved?: { address: string; lat: number; lng: number } };

// FTU-0865: the same start as the one-item screen and Set up selling (every day 5-8 PM), not a Saturday of its own.
const FALLBACK_HOURS: PickupWindow[] = FIRST_SALE_WINDOWS;

/** A new place starts from the seller's usual pickup times (the owner's: 7 AM to 9 PM every day), else every day 5-8 PM. */
function usualHours(rows: { weekday: number; starts_local: string; ends_local: string }[] | undefined): PickupWindow[] {
  const ws = (rows ?? []).map((r) => ({ weekday: r.weekday, starts: r.starts_local.slice(0, 5), ends: r.ends_local.slice(0, 5) }));
  return ws.length ? ws : FALLBACK_HOURS;
}

/** A saved place's hours, else hours made from its days and the usual times (an older server returned days only). */
function placeHours(p: MyPorchPlace, usual: PickupWindow[]): PickupWindow[] {
  if (p.windows && p.windows.length) return p.windows.map((w) => ({ weekday: w.weekday, starts: w.starts, ends: w.ends }));
  return p.weekdays.flatMap((d) => {
    const that = usual.filter((w) => w.weekday === d);
    return (that.length ? that : [usual[0]]).map((w) => ({ weekday: d, starts: w.starts, ends: w.ends }));
  });
}

/**
 * index.css T2 makes every .bg-card border transparent with !important, and dark drops the shadow that draws the edge
 * in light, so a plain border class paints nothing in dark. These cards sit on another card in Declutter settings, the
 * same colour, where they vanished altogether.
 */
export const PLACE_CARD_EDGE = "dark:!border-border";


/** Settings words: a buyer sees the address after paying; on a free item, once the seller confirms. */
export const PLACES_BOTH_KINDS: string = enListingParts["lp.pp.bothKinds"];

/** The words over the places. `free`: nobody pays. `helprOnly`: porch is unticked, so only Helpr delivery reads them. */
function placesWords(count: number, free: boolean, helprOnly: boolean, card = false): string {
  // Declutter settings: one seller's places serve paid AND free listings, so the words name both (Q2495).
  // F260q: in the member's language (enListingParts lp.pp.*); English reads the same sentences as before.
  const all = t("lp.pp.allListings");
  const more = t("lp.pp.moreThanOne", { n: MAX_PORCH_PLACES });
  if (card) return count > 0 ? `${t("lp.pp.bothKinds")} ${all}` : `${more} ${t("lp.pp.bothKinds")}`;
  if (free) return count > 0 ? `${t("lp.pp.freeHas")} ${all}` : `${more} ${t("lp.pp.freeNone")}`;
  if (helprOnly) return count > 0 ? `${t("lp.pp.helprHas")} ${all}` : `${t("lp.pp.moreThanOneShort", { n: MAX_PORCH_PLACES })} ${t("lp.pp.helprNone")}`;
  return count > 0 ? `${t("lp.pp.paidHas")} ${all}` : `${more} ${t("lp.pp.paidNone")}`;
}

function PlaceForm({ initial, onDone, free }: { initial: Draft; onDone: () => void; free: boolean }) {
  const qc = useQueryClient();
  const uid = useId();
  const [d, setD] = useState(initial);
  // FTUD-187: a half-typed place holds Declutter settings' Back.
  useReportUnsaved("pickup-place", JSON.stringify(d) !== JSON.stringify(initial));
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const place = useExactAddressPoint();
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async () => {
      const address = d.address.trim();
      // A place whose address didn't change keeps its point and area. Anything else is looked up; a town or street match
      // is saved marked as rough, and the place's row asks to confirm it (FTU-0850, ConfirmPickupSpot).
      const point = d.saved && d.saved.address.trim() === address ? d.saved : await place.locate(address, { forPickup: true });
      if (!d.area.trim()) throw new Error("no_city_in_address");
      return saveMyPorchPlace({ id: d.id, label: d.label.trim(), address, area: d.area.trim(), lat: point.lat, lng: point.lng, weekdays, windows: d.windows });
    },
    onMutate: () => setProblem(null),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: MY_PORCH_PLACES_KEY });
      onDone();
    },
    onError: (err) => {
      const code = err instanceof Error ? err.message : "";
      // The note under the address says what to do, with "I'm at this address".
      if (code === "address_not_exact") return;
      setProblem(code === "no_city_in_address" ? noCityInAddress() : declutterErrorMessage(err));
    },
  });
  const hoursProblem = pickupWindowsProblem(d.windows);
  const ready = d.label.trim().length > 0 && d.address.trim().length >= 5 && !hoursProblem;
  // F410b (audit 11-10): Save place sat grey with no reason beside it. The first thing still missing is said next to it.
  const notReady = d.label.trim().length === 0 ? t("lp.pp.needName") : d.address.trim().length < 5 ? t("lp.pp.needAddress") : hoursProblem;
  const weekdays = [...new Set(d.windows.map((w) => w.weekday))].sort((a, b) => a - b);
  return (
    <div className={`space-y-3 rounded-[16px] border border-border bg-card p-4 ${PLACE_CARD_EDGE}`} data-porch-place-form="">
      <div className="space-y-1.5">
        <label htmlFor={`${uid}-label`} className="block text-ds-14 font-semibold text-foreground">{t("lp.f.name")}</label>
        <Input id={`${uid}-label`} maxLength={40} value={d.label} onChange={(e) => set({ label: e.target.value })} placeholder={t("lp.pp.namePh")} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${uid}-address`} className="block text-ds-14 font-semibold text-foreground">{t("lp.f.address")}</label>
        <SellerAddressField id={`${uid}-address`} ariaLabel={t("lp.f.address")} value={d.address} place={place}
          onChange={(address, area) => { set({ address, area: d.saved && d.saved.address.trim() === address.trim() ? initial.area : area }); setProblem(null); }} />
        <AddressNeedsExactSpot typedAddress={d.address} inexact={place.inexact} locating={place.locating} shareMyLocation={place.shareMyLocation} saving />
        <p className="text-ds-13 text-muted-foreground">{free ? t("lp.pp.privateFree") : t("lp.pp.privatePaid")}</p>
      </div>
      <div className="space-y-1.5" role="group" aria-label={t("lp.pp.hoursHead")} data-place-hours="">
        <p className="text-ds-14 font-semibold text-foreground">{t("lp.pp.hoursHead")}</p>
        <PickupTimesEditor windows={d.windows} setWindows={(f) => setD((x) => ({ ...x, windows: f(x.windows) }))} />
      </div>
      {problem && <p role="alert" className="text-ds-13 font-semibold text-destructive-ink" data-place-problem="">{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="rounded-full" disabled={save.isPending} onClick={onDone}>{t("lp.f.cancel")}</Button>
        <Button type="button" className="rounded-full" disabled={!ready || save.isPending} onClick={() => save.mutate()}
          aria-describedby={!ready && notReady ? `${uid}-not-ready` : undefined}>
          {save.isPending ? t("lp.f.saving") : t("lp.pp.save")}
        </Button>
      </div>
      {!ready && notReady && <p id={`${uid}-not-ready`} className="text-ds-13 font-semibold text-foreground" data-place-not-ready="">{notReady}</p>}
    </div>
  );
}

// The shared quiet icon Button (ghost iconCompact: a 44px tap box) keeps the row's 18px glyphs and muted ink (Q2709).
const PLACE_ICON_BUTTON = "shrink-0 rounded-full text-muted-foreground [&_svg]:size-[18px]";

function PlaceRow({ place, onEdit }: { place: MyPorchPlace; onEdit: () => void }) {
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const remove = useMutation({
    mutationFn: () => deleteMyPorchPlace(place.id),
    onSuccess: () => {
      setAsking(false);
      void qc.invalidateQueries({ queryKey: MY_PORCH_PLACES_KEY });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  return (
    <li className={`space-y-2 rounded-[16px] border border-border bg-card p-4 ${PLACE_CARD_EDGE}`} data-porch-place="">
      {/* LEAD-PLACE-ICONS (owner 2026-10-31): Edit and Remove are icon buttons on the right, level with the name. */}
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-ds-15 font-semibold text-foreground [overflow-wrap:anywhere]">{place.label}</p>
          <p className="text-ds-13 text-muted-foreground [overflow-wrap:anywhere]">{place.address}</p>
          <p className="text-ds-13 text-muted-foreground" data-place-hours-line="">{placeHoursLine(place.windows, place.weekdays)}</p>
        </div>
        <div className="-mr-2 -mt-2.5 flex shrink-0" data-place-actions="">
          <Button type="button" variant="ghost" size="iconCompact" className={PLACE_ICON_BUTTON} onClick={onEdit} aria-label={t("lp.pp.edit", { name: place.label })}>
            <Pencil className="h-[18px] w-[18px]" aria-hidden="true" />
          </Button>
          <Button type="button" variant="ghost" size="iconCompact" className={`${PLACE_ICON_BUTTON} hover:text-destructive-ink`} onClick={() => setAsking(true)} aria-label={t("lp.pp.remove", { name: place.label })}>
            <Trash2 className="h-[18px] w-[18px]" aria-hidden="true" />
          </Button>
        </div>
      </div>
      <ConfirmPickupSpot address={place.address} quiet />
      <ConfirmSheet open={asking} onClose={() => setAsking(false)} title={t("lp.pp.removeQ", { name: place.label })}
        confirmLabel={remove.isPending ? t("lp.pp.removing") : t("lp.pp.removeBtn")} cancelLabel={t("lp.pp.keep")} pending={remove.isPending}
        onConfirm={() => remove.mutate()}>
        {t("lp.pp.removeBody")}
      </ConfirmSheet>
    </li>
  );
}

/** Whether this seller has saved places: the sell form then says which address a buyer gets. False while it reads. */
export function useHasPorchPlaces(): boolean {
  const mine = useQuery({ queryKey: MY_PORCH_PLACES_KEY, queryFn: fetchMyPorchPlaces });
  return Array.isArray(mine.data) && mine.data.length > 0;
}

/**
 * The sell form's words once the seller has saved places, placed above the listing's own area and address. The server
 * rule (declutter_start_checkout, declutter_checkout_free, declutter_item_address): porch pickup and Helpr delivery use
 * the place the buyer picks; a listing's own address applies to any other way, or once no place is saved.
 */
export function SavedPlacesComeFirst({ free }: { free: boolean }) {
  return (
    <p className="rounded-[14px] border border-border bg-card px-3 py-2.5 text-ds-13 text-foreground" data-saved-places-first="">
      {free
        ? t("lp.placesFirstFree")
        : t("lp.placesFirst")}
    </p>
  );
}

/** `card`: in Declutter settings it sits among the setting cards, so it brings its own (and none while there is nothing to show). */
export function SellPorchPlaces({ card = false, free = false, helprOnly = false }: { card?: boolean; free?: boolean; helprOnly?: boolean }) {
  const mine = useQuery({ queryKey: MY_PORCH_PLACES_KEY, queryFn: fetchMyPorchPlaces });
  const { user } = useCurrentUser();
  const usualRead = useQuery({ queryKey: ["declutter", "windows", user?.id], queryFn: () => fetchMyPickupWindows(user!.id), enabled: !!user });
  const usual = usualHours(usualRead.data);
  // Audit 11-10 F344: with no place saved, settings showed only "Add a pickup place" while every sell form said "From
  // your settings: Pickup · <area> · <times>". That area is the last listing's (useSavedPickup, the same read and key)
  // and the times are the usual ones; settings now says so.
  const noPlaces = card && Array.isArray(mine.data) && mine.data.length === 0;
  const last = useQuery({ queryKey: ["declutter", "last-setup", user?.id], queryFn: () => fetchLastSetup(user!.id), enabled: noPlaces && !!user, staleTime: 60_000 });
  const lastArea = last.data?.areaLabel?.trim() ?? "";
  // V-241 (audit 12-03): with no times saved, this line said "Sat 9:00 AM–12:00 PM" (the new place form's start) as if
  // the seller had picked it, while Sell started at every day 5-8 PM. Nothing saved is said as nothing saved. A seller who
  // has listed before (lastArea) is not told "your first listing".
  const noTimes = Array.isArray(usualRead.data) && usualRead.data.length === 0;
  // null: no form open; a draft: adding (id null) or editing that place.
  const [draft, setDraft] = useState<Draft | null>(null);
  if (mine.data === PORCH_PLACES_NOT_DEPLOYED) return null;
  const inCard = (body: ReactNode) => (card
    ? <section className="rounded-[20px] border border-border bg-card p-4" aria-label={t("lp.pp.title")} data-porch-places-card="">{body}</section>
    : body);
  // In settings a row holds the place, as its neighbours do, so Your delivery and Bundle discount are not pushed down from nothing.
  if (mine.isLoading) {
    return card ? inCard(<><span className="block text-ds-13 font-semibold">{t("lp.pp.title")}</span><span className="block text-ds-11 text-muted-foreground">{t("lp.f.loading")}</span></>) : null;
  }
  if (mine.isError) return inCard(<ErrorState variant="inline" title={t("lp.pp.loadFail")} body={declutterErrorMessage(mine.error)} onRetry={() => void mine.refetch()} />);
  const places = mine.data ?? [];
  return inCard(
    <div className="space-y-2" data-porch-places="">
      {/* Design audit 11-17 #8: in Declutter settings the card's title is the same 17px heading as Meet spots under it. */}
      {card
        ? <h2 className="text-base font-semibold text-foreground" data-porch-places-title="">{t("lp.pp.title")}</h2>
        : <p className="text-ds-14 font-semibold text-foreground">{t("lp.pp.title")}</p>}
      {/* V-247 (audit 12-03): a first-time seller's biggest worry, said first and plainly, not at the end of a sentence. */}
      {card && (
        <p className="flex items-start gap-2 text-ds-14 font-semibold text-foreground" data-address-hidden="">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{t("lp.pp.hidden")}</span>
        </p>
      )}
      {/* FTUD-343: an empty settings card was four lines before its button; it is the one line of what happens now. */}
      {!noPlaces && <p className="text-ds-13 text-muted-foreground">{placesWords(places.length, free, helprOnly, card)}</p>}
      {places.length > 0 && <p className="text-ds-13 text-muted-foreground" data-place-days-rule="">{t("lp.pp.daysRule")}</p>}
      {noPlaces && !usualRead.isLoading && !usualRead.isError && !last.isLoading && (
        // V-243: a plain grey note; the outlined box read as a text field to type in.
        <p className="rounded-[14px] bg-muted px-3 py-2.5 text-ds-13 text-foreground" data-pickup-now="">
          {noTimes ? t(lastArea ? "lp.pp.noTimesNext" : "lp.pp.noTimes") : <>
            {lastArea
              ? t("lp.pp.nowLast", { area: lastArea, hours: placeHoursLine(usual, null) })
              : t("lp.pp.nowEach", { hours: placeHoursLine(usual, null) })}
          </>}
        </p>
      )}
      {places.length > 0 && (
        <ul className="grid gap-2 lg:grid-cols-2">
          {places.map((p) => <PlaceRow key={p.id} place={p} onEdit={() => setDraft({ id: p.id, label: p.label, address: p.address, area: p.area, windows: placeHours(p, usual), saved: { address: p.address, lat: p.lat, lng: p.lng } })} />)}
        </ul>
      )}
      {draft
        ? <PlaceForm key={draft.id ?? "new"} initial={draft} free={free} onDone={() => setDraft(null)} />
        : places.length < MAX_PORCH_PLACES && (usualRead.isError
          // Review 2026-10-31: a failed read of the usual times is said, with a retry, never a silent Sat 9-12.
          ? <ErrorState variant="inline" title={t("lp.pp.usualFail")} body={declutterErrorMessage(usualRead.error)} onRetry={() => void usualRead.refetch()} />
          : (
            <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={usualRead.isLoading} aria-busy={usualRead.isLoading || undefined}
              onClick={() => setDraft({ id: null, label: "", address: "", area: "", windows: usual })}>
              {usualRead.isLoading ? t("lp.pp.loadingTimes") : t(noPlaces ? "lp.pp.addYours" : "lp.pp.add")}
            </Button>
          ))}
    </div>,
  );
}

