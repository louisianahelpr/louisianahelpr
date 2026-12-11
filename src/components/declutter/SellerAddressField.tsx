/**
 * A seller's address box (owner 10-30: "It should also be set up like jobs: when I enter the address it should open from
 * the populated list and use that"). The Post a Job autocomplete, with what a pick means for Declutter added: the whole
 * address is kept, the city becomes the area buyers see, and the exact point is taken only when Apple placed the house.
 * Any other pick goes through the same lookup as typing, so a town or street match reaches the note under the box and is
 * never saved as the point. While the list can't be used the same box takes a typed address.
 *
 * On a phone the box scrolls up when it takes focus, and again as the keyboard opens, so the list opens in the room left
 * above the keyboard and the bottom nav wherever the box sits on its page (tester T10, 10-30: Pickup places, list top 480
 * in a 476px window; at full height the nav covered the 4th suggestion).
 *
 * `onChange(address, city)`: the city is what buyers see. Empty when the address has none.
 */
import { useEffect, useRef, useState } from "react";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { FieldError } from "@/components/ui/FieldError";
import { AddressAutocomplete } from "@/components/postjob/AddressAutocomplete";
import { areaFromAddress } from "./sellForm";
import { addressSaysOutsideLouisiana, inLouisiana } from "@/lib/declutter/louisiana";
import type { useExactAddressPoint } from "./useExactAddressPoint";
import "@/lib/i18n/enDeclSell";
import { t } from "@/lib/i18n/language";

/** "123 Main St, Baton Rouge, LA 70808". A pick that is only a town doesn't say the town twice. */
function wholeAddress(street: string, city: string, state: string, zip: string): string {
  const stateZip = [state, zip].filter(Boolean).join(" ");
  const sameAsCity = street.trim().toLowerCase() === city.trim().toLowerCase();
  return [sameAsCity ? "" : street, city, stateZip].map((s) => s.trim()).filter(Boolean).join(", ");
}

export function SellerAddressField({ id, ariaLabel, value, onChange, place, className, onBlurred, outsideOk = false }: {
  id: string;
  ariaLabel: string;
  value: string;
  onChange: (address: string, city: string) => void;
  place: Pick<ReturnType<typeof useExactAddressPoint>, "locate" | "takePicked">;
  className?: string;
  onBlurred?: () => void;
  /**
   * The US ship-only switch (declutter_us_ship_only_sellers) is on and this is a listing's own address: a place outside
   * Louisiana is kept and the note says it can only be shipped. Pickup places and setup never pass it.
   */
  outsideOk?: boolean;
}) {
  // As Post a Job: Helpr works in Louisiana only, so a pick elsewhere is refused rather than kept.
  const [outOfState, setOutOfState] = useState(false);
  // FTUD-12: a TYPED address was checked too (the server refuses one outside Louisiana: pickup_address_not_in_louisiana).
  const [typedOutside, setTypedOutside] = useState(false);
  const desktop = useIsWebDesktop();
  const boxRef = useRef<HTMLDivElement>(null);
  // FTU-0850: a typed address is looked up when the box is left, so the note about the map shows before Post or Save.
  // Only once it was changed (a saved address keeps its point), and not while a pick from the list is landing.
  const given = useRef(value);
  const latest = useRef(value);
  latest.current = value;
  const wait = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(wait.current), []);
  const lookUpTyped = () => {
    const typed = value.trim();
    clearTimeout(wait.current);
    if (typed.length < 5 || typed === given.current.trim()) return;
    if (addressSaysOutsideLouisiana(typed)) setTypedOutside(true);
    wait.current = setTimeout(() => {
      if (latest.current.trim() !== typed) return;
      place.locate(typed).then((c) => {
        if (latest.current.trim() === typed && !inLouisiana(c.lat, c.lng, typed)) setTypedOutside(true);
      }).catch((e: unknown) => console.warn("[address] lookup of a typed address:", e instanceof Error ? e.message : "unknown"));
    }, 400);
  };
  const bringUp = () => {
    if (desktop) return;
    // Optional-called: jsdom has no scrollIntoView.
    boxRef.current?.scrollIntoView?.({ block: "start" });
    const viewport = window.visualViewport;
    if (!viewport) return;
    const again = () => {
      viewport.removeEventListener("resize", again);
      boxRef.current?.scrollIntoView?.({ block: "start" });
    };
    viewport.addEventListener("resize", again);
    window.setTimeout(() => viewport.removeEventListener("resize", again), 1000);
  };
  return (
    // scroll-mt: under the page's fixed title, with the field's own label still showing.
    <div ref={boxRef} className="scroll-mt-24" onFocusCapture={bringUp}>
      <AddressAutocomplete
        id={id}
        ariaLabel={ariaLabel}
        className={className}
        value={value}
        placeholder={t("dad.placeholder")}
        plainWithoutMapKit
        keepListInView
        onBlurred={onBlurred ?? lookUpTyped}
        onChange={(typed) => { setOutOfState(false); setTypedOutside(false); onChange(typed, areaFromAddress(typed)); }}
        onPick={({ street, city, state, zipCode, point }) => {
          const st = state.trim();
          const outside = !!st && !/^(la|louisiana)$/i.test(st);
          if (outside && !outsideOk) {
            setOutOfState(true);
            onChange("", "");
            return;
          }
          setTypedOutside(outside);
          const address = wholeAddress(street, city, outside ? st.toUpperCase() : st && "LA", zipCode);
          onChange(address, city.trim() || areaFromAddress(address));
          if (point) {
            place.takePicked({ ...point, address });
            return;
          }
          // Found early, for the note under the box. A failure is said again at Save, in its own words.
          place.locate(address).catch((e: unknown) => console.warn("[address] lookup after a pick:", e instanceof Error ? e.message : "unknown"));
        }}
      />
      {outOfState && <FieldError>{t("dad.laOnly")}</FieldError>}
      {typedOutside && (outsideOk
        ? <p role="note" className="text-ds-13 font-semibold text-foreground" data-address-ship-only="">{t("dad.shipOnly")}</p>
        : <FieldError>{t("dad.laOnly")}</FieldError>)}
    </div>
  );
}
