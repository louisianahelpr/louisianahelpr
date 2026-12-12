/**
 * B110 (owner 11-01 1:00 PM): the seller's own MEET SPOTS. A seller adds public places they'd meet a buyer (a store
 * lot, a library), each with its days and times; the police safe spots are one-tap suggestions. At checkout "Meet up"
 * lists them for this seller's buyers, with the address (a public place, so it is shown before paying). Every rule is
 * the server's (declutter_save_my_meetup_spot, 20261101194608). Hidden until that is on the server (PGRST202).
 */
import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/input";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import {
  fetchMeetupSuggestions, fetchMyMeetupSpots, MAX_MY_MEETUP_SPOTS, MEETUP_SPOTS_NOT_DEPLOYED, MY_MEETUP_SPOTS_KEY,
  removeMyMeetupSpot, saveMyMeetupSpot, type MeetupSuggestion, type MeetupWindow, type MyMeetupSpot,
} from "@/lib/declutter/meetup";
import { meetupErrorMessage } from "@/lib/declutter/meetupErrors";
import { PickupTimesEditor, pickupWindowsProblem, placeHoursLine } from "./DeclutterPickupTimes";
import { SellerAddressField } from "./SellerAddressField";
import { noCityInAddress } from "./sellForm";
import { useExactAddressPoint } from "./useExactAddressPoint";
import { PLACE_CARD_EDGE } from "./SellPorchPlaces";
import { useReportUnsaved } from "./settingsUnsaved";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import "@/lib/i18n/enListingParts";
import "@/lib/i18n/enDeclSell";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { fetchMyPorchPlaces, MY_PORCH_PLACES_KEY } from "@/lib/declutter/porchPlaces";
import { SELLER_DEFAULTS, fetchSellerDefaults } from "@/lib/declutter/sellerDefaults";
import { milesBetween } from "@/lib/declutter/distance";
import { t } from "@/lib/i18n/language";

type Draft = { name: string; address: string; area: string; windows: MeetupWindow[]; point?: { lat: number; lng: number; address: string } };
const START_HOURS: MeetupWindow[] = [{ weekday: 6, starts: "09:00", ends: "12:00" }];

function SpotForm({ initial, onDone }: { initial: Draft; onDone: () => void }) {
  const qc = useQueryClient();
  const uid = useId();
  const [d, setD] = useState(initial);
  // FTUD-187: a half-typed spot holds Declutter settings' Back.
  useReportUnsaved("meet-spot", JSON.stringify(d) !== JSON.stringify(initial));
  const place = useExactAddressPoint();
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async () => {
      const address = d.address.trim();
      // A suggestion carries its own point; a typed address needs an exact one (a pick from the list).
      const point = d.point && d.point.address.trim() === address ? d.point : await place.locate(address);
      if (!d.area.trim()) throw new Error("no_city_in_address");
      return saveMyMeetupSpot({ id: null, name: d.name.trim(), address, area: d.area.trim(), lat: point.lat, lng: point.lng, windows: d.windows });
    },
    onMutate: () => setProblem(null),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: MY_MEETUP_SPOTS_KEY }); toast(t("lp.ms.saved")); onDone(); },
    onError: (err) => {
      const code = err instanceof Error ? err.message : "";
      if (code === "address_not_exact") return;
      setProblem(code === "no_city_in_address" ? noCityInAddress() : meetupErrorMessage(err));
    },
  });
  const hoursProblem = pickupWindowsProblem(d.windows);
  const ready = d.name.trim().length >= 2 && d.address.trim().length >= 5 && !hoursProblem;
  return (
    <div className={`space-y-3 rounded-[16px] border border-border bg-card p-4 ${PLACE_CARD_EDGE}`} data-meetup-spot-form="">
      <div className="space-y-1.5">
        <label htmlFor={`${uid}-name`} className="block text-ds-14 font-semibold text-foreground">{t("lp.f.name")}</label>
        <Input id={`${uid}-name`} maxLength={80} value={d.name} onChange={(e) => setD((x) => ({ ...x, name: e.target.value }))} placeholder={t("lp.ms.namePh")} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${uid}-address`} className="block text-ds-14 font-semibold text-foreground">{t("lp.f.address")}</label>
        <SellerAddressField id={`${uid}-address`} ariaLabel={t("lp.f.address")} value={d.address} place={place}
          onChange={(address, area) => { setD((x) => ({ ...x, address, area: x.point && x.point.address.trim() === address.trim() ? x.area : area })); setProblem(null); }} />
        <p className="text-ds-13 text-muted-foreground">{t("lp.ms.addrNote")}</p>
      </div>
      <div className="space-y-1.5" role="group" aria-label={t("lp.ms.hoursHead")}>
        <p className="text-ds-14 font-semibold text-foreground">{t("lp.ms.hoursHead")}</p>
        <PickupTimesEditor windows={d.windows} setWindows={(f) => setD((x) => ({ ...x, windows: f(x.windows) }))} />
      </div>
      {problem && <p role="alert" className="text-ds-13 font-semibold text-destructive-ink">{problem}</p>}
      {/* App-wide rule (owner 11-01): in a side-by-side pair the primary sits on the right. */}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" className="rounded-full" disabled={save.isPending} onClick={onDone}>{t("lp.f.cancel")}</Button>
        <Button type="button" className="rounded-full" disabled={!ready || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? t("lp.f.saving") : t("lp.ms.save")}
        </Button>
      </div>
    </div>
  );
}

function SpotRow({ spot }: { spot: MyMeetupSpot }) {
  const qc = useQueryClient();
  // FTUD-339: one tap on the bin removed the spot with no way back. It asks first, as a pickup address does.
  const [asking, setAsking] = useState(false);
  const remove = useMutation({
    mutationFn: () => removeMyMeetupSpot(spot.id),
    onSuccess: () => { setAsking(false); void qc.invalidateQueries({ queryKey: MY_MEETUP_SPOTS_KEY }); },
    onError: (err) => toast.error(meetupErrorMessage(err)),
  });
  return (
    <li className={`flex items-start gap-3 rounded-[16px] border border-border bg-card px-4 py-3 ${PLACE_CARD_EDGE}`} data-my-meetup-spot="">
      <div className="min-w-0 flex-1">
        <p className="text-ds-15 font-semibold text-foreground">{spot.name}</p>
        <p className="text-ds-13 text-muted-foreground">{spot.address}</p>
        {spot.windows && spot.windows.length > 0 && <p className="text-ds-13 text-muted-foreground">{placeHoursLine(spot.windows, [])}</p>}
      </div>
      <Button type="button" variant="ghost" size="iconCompact" aria-label={t("lp.pp.remove", { name: spot.name })} disabled={remove.isPending} onClick={() => setAsking(true)}
        className="text-muted-foreground">
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </Button>
      <ConfirmSheet open={asking} onClose={() => setAsking(false)} title={t("lp.ms.removeQ", { name: spot.name })}
        confirmLabel={remove.isPending ? t("lp.pp.removing") : t("lp.ms.removeBtn")} cancelLabel={t("lp.pp.keep")} pending={remove.isPending}
        onConfirm={() => remove.mutate()}>
        {t("lp.ms.removeBody")}
      </ConfirmSheet>
    </li>
  );
}

/** M6: how many suggested spots show before "Show more". */
const SPOTS_SHOWN = 3;

/** `startAdding` (FTUD-185): opened from the first listing's "Choose a safe meeting spot", the add form is already open. */
export function SellMeetupSpots({ startAdding = false }: { startAdding?: boolean } = {}) {
  const q = useQuery({ queryKey: MY_MEETUP_SPOTS_KEY, queryFn: fetchMyMeetupSpots });
  const sug = useQuery({ queryKey: ["declutter", "meetup-suggestions"], queryFn: fetchMeetupSuggestions, staleTime: 10 * 60_000 });
  const [draft, setDraft] = useState<Draft | null>(startAdding ? { name: "", address: "", area: "", windows: START_HOURS } : null);
  const [moreSpots, setMoreSpots] = useState(false);
  const { user, profile } = useCurrentUser();
  // V-242: the page asked for meet spots while Safe meeting spot was not ticked. Same query key as Listing defaults and
  // the page's MeetSpotsHiddenNote, so ticking it there brings the add button back; no saved row means porch only.
  const defaults = useQuery({ queryKey: ["declutter", "seller-defaults", user?.id], queryFn: () => fetchSellerDefaults(user?.id ?? ""), enabled: !!user?.id });
  // FTU-1783: the seller's own pickup place is where she'd meet from, so it ranks the spots first (same cache as Pickup places).
  const porch = useQuery({ queryKey: MY_PORCH_PLACES_KEY, queryFn: fetchMyPorchPlaces });
  if (q.data === MEETUP_SPOTS_NOT_DEPLOYED) return null;
  const meetOff = defaults.isSuccess && !(defaults.data ?? SELLER_DEFAULTS).handovers.includes("meetup");
  const spots = Array.isArray(q.data) ? q.data : [];
  const taken = new Set(spots.map((s) => s.address.trim().toLowerCase()));
  // Area 06b M6 (design audit 11-18): six statewide spots as bold pills, with no distance. Nearest first, each with its
  // miles from the member's home (profile location), three shown and the rest behind "Show more".
  // FTU-1783: from the seller's first pickup place when she has one, else her home; a spot with no distance goes last.
  const place = Array.isArray(porch.data) ? porch.data.find((p) => p.lat != null && p.lng != null) : undefined;
  const here = place ? { lat: Number(place.lat), lng: Number(place.lng) }
    : profile?.latitude != null && profile?.longitude != null ? { lat: Number(profile.latitude), lng: Number(profile.longitude) } : null;
  const ranked = (sug.data ?? []).filter((s) => !taken.has(s.address.trim().toLowerCase()))
    .map((s) => ({ s, mi: here ? milesBetween(here, { lat: s.lat, lng: s.lng }) : null }))
    .sort((a, b) => (a.mi ?? Infinity) - (b.mi ?? Infinity)).slice(0, 6);
  const suggestions = moreSpots ? ranked : ranked.slice(0, SPOTS_SHOWN);
  const fromSuggestion = (s: MeetupSuggestion): Draft => ({ name: s.name, address: s.address, area: s.area, windows: START_HOURS, point: { lat: s.lat, lng: s.lng, address: s.address } });
  return (
    <section className="space-y-3 rounded-[20px] border border-border bg-card p-4" aria-labelledby="meet-spots-title" data-testid="sell-meetup-spots">
      <div className="space-y-1">
        <h2 id="meet-spots-title" className="text-base font-semibold text-foreground">{t("lp.ms.title")}</h2>
        <p className="text-ds-13 text-muted-foreground">
          {/* Q2570 (audit 1102a): "Meet up" was a third name for the way the tile beside it calls Safe meeting spot. */}
          {t("lp.ms.body")}
        </p>
      </div>
      {q.isError && <ErrorState variant="inline" title={t("lp.ms.loadFail")} body={declutterErrorMessage(q.error)} onRetry={() => void q.refetch()} />}
      {spots.length > 0 && <ul className="space-y-2">{spots.map((s) => <SpotRow key={s.id} spot={s} />)}</ul>}
      {draft ? (
        <SpotForm initial={draft} onDone={() => setDraft(null)} />
      ) : !meetOff && spots.length < MAX_MY_MEETUP_SPOTS && (
        <div className="space-y-3">
          <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setDraft({ name: "", address: "", area: "", windows: START_HOURS })}>
            {t("lp.ms.add")}
          </Button>
          {suggestions.length > 0 && (
            <div className="space-y-1.5" data-meetup-suggestions="">
              <p className="text-ds-13 font-semibold text-foreground">{t("lp.ms.police")}</p>
              {/* V-249: why police spots are offered, and each row ends in an "Add" chip so it reads as a tap, not a list. */}
              <p className="text-ds-13 text-muted-foreground" data-meetup-police-why="">{t("lp.ms.policeWhy")}</p>
              <ul className="divide-y divide-border rounded-[16px] border border-border" data-meetup-suggestion-list="">
                {suggestions.map(({ s, mi }) => (
                  <li key={s.id}>
                    <Button type="button" variant="ghost" size="wrapSm" onClick={() => setDraft(fromSuggestion(s))} data-meetup-suggestion={s.id} aria-label={t("lp.ms.addSpot", { name: s.name })}
                      className="w-full max-w-full justify-between gap-3 px-3 py-2 text-left text-ds-14 font-normal leading-snug text-foreground">
                      <span className="min-w-0 flex-1 break-words">{s.name}</span>
                      {mi != null && <span className="shrink-0 tabular-nums text-ds-13 text-muted-foreground">{t("dsl.ms.miles", { n: Math.round(mi) })}</span>}
                      <span className="shrink-0 rounded-full border-[1.5px] border-foreground/70 px-3 py-0.5 text-ds-13 font-semibold" data-meetup-add-chip="" aria-hidden>{t("lp.ms.addShort")}</span>
                    </Button>
                  </li>
                ))}
              </ul>
              {!moreSpots && ranked.length > SPOTS_SHOWN && (
                <Button type="button" variant="link" size="sm" className="px-0" onClick={() => setMoreSpots(true)} data-meetup-more="">
                  {t("dsl.ms.showMore", { n: ranked.length - SPOTS_SHOWN })}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
