/**
 * "Miles from 70501 · Use my location" (DA-10, Declutter audit 10-29): the line above the Browse and Free grids that
 * says where the cards' miles are measured from, with the one way to change it beside it.
 *
 * The audit found the miles came from the profile ZIP (70501, Lafayette) while the device was in Baton Rouge, and
 * both the explanation and "Use my location" sat only inside Filters. The filter sheet keeps its own copy; this line
 * is the visible one. The button follows the sheet's rule (offerAsk): gone while asking and once the device gave a
 * fix, "Try my location again" after a read that did not.
 * Guard: src/components/declutter/declutterMilesFrom.test.tsx.
 */
import { MapPin } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { offerAsk, type OriginAsk } from "./DeclutterBrowseBar";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBrowse";
import { Input } from "@/components/ui/input";

/** Where the miles on the cards are counted from, in a few words (or why there are none). */
function milesFromWords(ask: OriginAsk, useLocText?: string): string {
  const { origin } = ask;
  if (origin.status === "ready") {
    if (origin.source === "device") return t("decl.mf.device");
    if (origin.source === "zip") return ask.zip ? t("decl.mf.zip", { zip: ask.zip }) : t("decl.mf.zipArea");
    if (origin.source === "profile") return t("decl.mf.profile");
    return t("decl.mf.parish");
  }
  if (origin.status === "none" && origin.zipOnFile) return t("decl.mf.noZip");
  return useLocText ?? t("decl.mf.useLoc");
}

/** `useLocText`: the no-position line in the caller's own noun (SHO-012: Shops says "shops", not "items"). */
export function DeclutterMilesFrom({ ask, useLocText }: { ask: OriginAsk; useLocText?: string }) {
  useLanguage(); // FTU-0732: redraws in the member's language
  if (ask.origin.status === "pending") return null;
  return (
    <div data-miles-from="" className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <p className="flex min-w-0 items-center gap-1.5 text-ds-13 text-muted-foreground">
        <MapPin className="h-4 w-4 shrink-0" aria-hidden />
        <span>{milesFromWords(ask, useLocText)}</span>
      </p>
      {ask.asking ? (
        <p className="text-ds-13 text-muted-foreground" role="status">{t("decl.mf.finding")}</p>
      ) : offerAsk(ask) ? (
        // BUY-21 (Declutter buying audit 10-30): a text button, not a big outlined one, so the line and the button share
        // one row at 375 instead of wrapping into two above the cards. Still 44 px tall to tap.
        <Button type="button" variant="link" size="sm" className="shrink-0 px-1 text-ds-13 font-semibold" onClick={ask.askDevice}>
          {ask.asked ? t("decl.mf.tryAgain") : t("decl.mf.useMine")}
        </Button>
      ) : null}
      {ask.deviceNote && <p className="w-full text-ds-13 text-muted-foreground" role="status">{ask.deviceNote}</p>}
    </div>
  );
}

/**
 * Owner 11-21 ("i clicked use my location and when i click the button just goes away"): "Use my location" lives in the
 * Filters panel's Distance block, and once the device gives a fix the button there steps aside (offerAsk). So the
 * page itself says what changed: "Near you" (or "within N mi" with a distance on) over the cards, with
 * Change (opens Filters, where the distance is). Nothing without a device fix; a failed read says why
 * (DeclutterDeviceNote). Guard: src/test/declutterHeaderIcons1121.test.tsx.
 */
export function DeclutterNearYou({ ask, maxMiles, closest, onChange }: { ask: OriginAsk; maxMiles: number | null; closest: boolean; onChange: () => void }) {
  const { t } = useLanguage();
  const { origin } = ask;
  if (origin.status !== "ready" || origin.source !== "device") return null;
  const words = maxMiles !== null ? t("decl.loc.nearWithin", { miles: maxMiles }) : closest ? t("decl.loc.near") : t("decl.loc.nearPlain");
  return (
    <div data-near-you="" role="status" className="-mb-4 flex min-h-11 items-center gap-1.5 text-ds-13 text-muted-foreground">
      <MapPin className="h-4 w-4 shrink-0 text-[hsl(var(--bark))]" aria-hidden />
      <span className="font-semibold text-foreground">{words}</span>
      <Button type="button" variant="link" size="sm" data-near-you-change="" className="shrink-0 px-1 text-ds-13 font-semibold" onClick={onChange}>
        {t("decl.loc.change")}
      </Button>
    </div>
  );
}

/**
 * DEC-003: when the cards' miles come from a ZIP code, a saved place or the parish (not the device), Browse says from
 * where ("Miles from 70501"), with Change (opens Filters at Distance), so "12 mi" is never a mystery. The device case is
 * DeclutterNearYou's; with no position at all the cards name the town instead. Guard: src/test/fixQueue1203/q3-42.test.tsx.
 */
export function DeclutterMilesOrigin({ ask, onChange }: { ask: OriginAsk; onChange: () => void }) {
  useLanguage();
  const { origin } = ask;
  if (origin.status !== "ready" || origin.source === "device" || ask.fromSavedSearch === true) return null;
  return (
    <div data-miles-origin={origin.source} className="-mb-4 flex min-h-11 items-center gap-1.5 text-ds-13 text-muted-foreground">
      <MapPin className="h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0">{milesFromWords(ask)}</span>
      <Button type="button" variant="link" size="sm" data-miles-origin-change="" className="shrink-0 px-1 text-ds-13 font-semibold" onClick={onChange}>
        {t("decl.loc.change")}
      </Button>
    </div>
  );
}

/**
 * FTUD-32 (12-11): a ZIP or town box, so a guest (no profile) or anyone who says no to location can still see what is
 * close. "70560" or "New Iberia" measures the miles from there, nearest first (Browse's goToPlace).
 */
export function DeclutterPlaceBox({ onPlace }: { onPlace: (text: string) => void }) {
  const { t } = useLanguage();
  const id = useId();
  const [text, setText] = useState("");
  return (
    <form
      data-place-box=""
      className="flex min-w-0 items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onPlace(text.trim());
      }}
    >
      <label htmlFor={`${id}-place`} className="sr-only">{t("decl.place.label")}</label>
      <Input
        id={`${id}-place`}
        type="text"
        autoComplete="postal-code"
        enterKeyHint="go"
        maxLength={40}
        placeholder={t("decl.place.placeholder")}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="h-11 w-36 min-w-0 rounded-full px-3"
      />
      <Button type="submit" variant="outline" size="sm" className="shrink-0 rounded-full" disabled={!text.trim()}>
        {t("decl.place.go")}
      </Button>
    </form>
  );
}

/**
 * DEC-003 follow-up / D-019 (design audit 12-21): with no position and no ZIP on file the cards show no miles, so one
 * small line offers the way to get them, "Add your ZIP to see what's close". It opens Filters at Distance, which holds
 * the ZIP box and Use my location; the page itself never repeats them. Not with a distance in the link
 * (DeclutterSavedNear says that case). Guard: src/test/fixQueue1203/q3-42.test.tsx.
 */
export function DeclutterAddZip({ ask, maxMiles, onOpen }: { ask: OriginAsk; maxMiles: number | null; onOpen: () => void }) {
  const { t } = useLanguage();
  const { origin } = ask;
  if (origin.status !== "none" || origin.zipOnFile || maxMiles !== null) return null;
  return (
    <div data-add-zip="" className="-mb-2 flex min-h-11 items-center gap-1.5 text-ds-13 text-muted-foreground">
      <MapPin className="h-4 w-4 shrink-0" aria-hidden />
      <Button type="button" variant="link" size="sm" data-add-zip-open="" className="min-w-0 whitespace-normal px-0 text-left text-ds-13 font-semibold leading-snug" onClick={onOpen}>
        {t("decl.mf.addZipSee")}
      </Button>
    </div>
  );
}

/**
 * DEC-010: a saved search opened from its row measures "within N mi" from where it was saved, so the page says so, with
 * Use my location beside it. With a distance in the link and no position at all, the distance is not silently dropped:
 * the line says what would turn it on. Nothing otherwise. Guard: src/test/fixQueue1203/q4-43.test.tsx.
 */
export function DeclutterSavedNear({ ask, maxMiles }: { ask: OriginAsk; maxMiles: number | null }) {
  const { t } = useLanguage();
  const { origin } = ask;
  const saved = ask.fromSavedSearch === true && origin.status === "ready";
  const lost = !saved && maxMiles !== null && origin.status === "none";
  if (!saved && !lost) return null;
  const words = saved ? t("decl.loc.savedNear") : ask.guest ? t("decl.loc.needPlaceGuest", { miles: maxMiles ?? "" }) : t("decl.loc.needPlace", { miles: maxMiles ?? "" });
  return (
    <div data-saved-near={saved ? "saved" : "none"} role="status" className="-mb-4 flex min-h-11 flex-wrap items-center gap-x-1.5 gap-y-1 text-ds-13 text-muted-foreground">
      {/* The pin stays beside its words when they take two lines (Spanish at 375 left it on a line of its own). */}
      <span className="flex min-w-0 items-center gap-1.5"><MapPin className="h-4 w-4 shrink-0" aria-hidden /><span className="min-w-0">{words}</span></span>
      {!ask.asking && offerAsk(ask) && (
        <Button type="button" variant="link" size="sm" data-saved-near-ask="" className="shrink-0 px-1 text-ds-13 font-semibold" onClick={ask.askDevice}>
          {ask.asked ? t("decl.mf.tryAgain") : t("decl.mf.useMine")}
        </Button>
      )}
    </div>
  );
}

/**
 * The device's note after "Use my location" (denied, timed out), as a quiet status line; nothing without one. DBR-22: at
 * every width (a phone saw only the button's words change), with the other way to say where you are.
 */
export function DeclutterDeviceNote({ ask, onZip }: { ask: OriginAsk; onZip?: () => void }) {
  const { t } = useLanguage();
  if (!ask.deviceNote) return null;
  return (
    <div data-device-note="" className="flex flex-wrap items-center gap-x-1.5 text-ds-13 text-muted-foreground" role="status">
      <span>{ask.deviceNote}</span>
      {onZip && (
        <Button type="button" variant="link" size="sm" data-device-note-zip="" className="px-0 text-ds-13 font-semibold" onClick={onZip}>
          {t("decl.loc.typeZip")}
        </Button>
      )}
    </div>
  );
}
