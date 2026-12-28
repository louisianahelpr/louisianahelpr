import { useState } from "react";
import { MapPin, Shield } from "lucide-react";
import { CityAutocomplete } from "@/components/postjob/CityAutocomplete";
import { AddressAutocomplete } from "@/components/postjob/AddressAutocomplete";
import { AppleMapPreview } from "@/components/postjob/AppleMapPreview";
import { CurrentLocationPill } from "@/components/postjob/CurrentLocationPill";
import { useMapKitJs } from "@/hooks/useMapKitJs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/FieldError";
import "@/lib/i18n/enPostJob";
import { useLanguage } from "@/lib/i18n/language";

// Normalize a geocoder's state value (full name or abbreviation) to the canonical 2-letter code the
// form stores. "Louisiana" -> "LA"; any other 2-letter code is upper-cased and passed through; anything
// else is returned trimmed rather than coerced, so the field reflects what was geocoded.
function normalizeStateCode(rawState: string): string {
  const s = rawState.trim();
  if (/^louisiana$/i.test(s)) return "LA";
  if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase();
  return s;
}

interface AddressBlockProps {
  streetAddress: string;
  setStreetAddress: (v: string) => void;
  city: string;
  setCity: (v: string) => void;
  addrState: string;
  setAddrState: (v: string) => void;
  zipCode: string;
  setZipCode: (v: string) => void;
  /** JOB-050: the ZIP is short, or one Louisiana doesn't have (post-job/zipCheck.ts): said under the fields. */
  zipWarning?: string | null;
  /** The "Only your city is shown" line. Off where the screen draws its own
   *  privacy note (Post a job's WHERE, board 45). */
  privacyLine?: boolean;
}

/**
 * Post a Job screen 4's address (friction 4, lead GO 2026-10-21): ONE search box. Type, pick a
 * suggestion, and street, city, state and ZIP are all filled (Apple MapKit, LA-biased). The picked
 * address then reads as one line with "Change". No data-model or geocoding change: the four fields
 * are stored as before, and backfill-job-geocode still works from the address text.
 *
 * "Enter it yourself" opens the four fields (the same fields as before, labelled street / city /
 * state / ZIP). They are also what shows when MapKit is not ready, and when a pick comes back
 * without a city or ZIP, so nothing is ever unreachable. The e2e journeys type ZIP 99999 through
 * that path on purpose (no parish, so no real Helpr is notified).
 */
export function AddressBlock({ streetAddress, setStreetAddress, city, setCity, addrState, setAddrState, zipCode, setZipCode, zipWarning = null, privacyLine = true }: AddressBlockProps) {
  const mapKitStatus = useMapKitJs();
  const mapKitReady = mapKitStatus === "ready";
  // FTU-0314: the layout is decided once. While MapKit loads, the one box is already there (plainWithoutMapKit) and
  // gains suggestions when MapKit arrives, so it never swaps from four fields to one box under someone typing. The
  // four fields are the path only when MapKit can't be used (no token, failed load), "Enter it yourself", or a pick
  // that needs finishing.
  const mapKitUsable = mapKitStatus === "ready" || mapKitStatus === "loading" || mapKitStatus === "idle";
  // JOB-059: the address words in the member's language (enPostJob / es.ts postJob.addr.*).
  const { t } = useLanguage();
  const [manual, setManual] = useState(false);
  const [changing, setChanging] = useState(false);
  // A pick outside Louisiana is refused here rather than stored: Helpr works in Louisiana only.
  const [outOfState, setOutOfState] = useState(false);
  const complete = !!(streetAddress.trim() && city.trim() && zipCode.trim());
  const oneBox = mapKitUsable && !manual;
  // JPO-03: the unit rides after the street ("955 Lee Dr, Apt 12"), the way posters already type it.
  const [building, ...unitParts] = streetAddress.split(", ");
  const unit = unitParts.join(", ");
  const setUnit = (next: string) => {
    const clean = next.replace(/,/g, "").replace(/^\s+/, "");
    setStreetAddress(clean ? `${building}, ${clean}` : building);
  };
  // Q2709: the shared link Button, in the same ink and type as Post a job's "More dates".
  const link = "px-0 font-sans text-ds-13 font-semibold text-[hsl(var(--bark))]";

  return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          {/* FTU-0305: on Post a job (privacyLine false) its own "Where" heads this, so "Location" stays for screen readers only. */}
          <Label id="location-label" className={privacyLine ? undefined : "sr-only"}>{t("postJob.addr.location")} <span className="text-[hsl(var(--destructive-ink))]">*</span></Label>
          {/* "Use my current location" — Capacitor/web Geolocation +
              MapKit reverse-geocode in one tap. Falls back to a tasteful
              error toast if location is denied or no street can be
              resolved. */}
          <CurrentLocationPill
            onResolved={({ street, city: pickedCity, state: pickedState, zipCode: pickedZip }) => {
              if (street) setStreetAddress(street);
              if (pickedCity) setCity(pickedCity);
              // Store the state the geocoder actually resolved — never a
              // hard-coded "LA", which produced "San Francisco, LA 94108".
              // The pill already rejects clearly out-of-state geocodes, so
              // this only normalizes the LA name/code to the canonical
              // 2-letter "LA" we store (a coarse/blank geocode passes
              // through untouched for the form's own validation to gate).
              if (pickedState) setAddrState(normalizeStateCode(pickedState));
              if (pickedZip) setZipCode(pickedZip);
            }}
          />
        </div>
        {oneBox && complete && !changing ? (
          <>
          <div className="flex items-center gap-3 rounded-ds-md border border-border bg-card px-3 py-2.5" data-testid="address-summary">
            <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <p className="min-w-0 flex-1 font-sans text-ds-14 text-foreground">
              {streetAddress.trim()}, {city.trim()}, {addrState || "LA"} {zipCode.trim()}
            </p>
            <Button type="button" variant="link" size="sm" className={link} onClick={() => setChanging(true)}>{t("postJob.addr.change")}</Button>
          </div>
          {/* JPO-03: the search only finds the building, so the apartment is asked for here. */}
          <div className="space-y-1.5">
            <Label htmlFor="addressUnit" className="text-ds-11 text-muted-foreground">{t("postJob.addr.unit")}</Label>
            <Input id="addressUnit" value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={30} autoComplete="address-line2" />
          </div>
          </>
        ) : oneBox ? (
          <>
            <Label htmlFor="streetAddress" className={privacyLine ? "text-ds-11 text-muted-foreground" : undefined}>
              {t("postJob.addr.address")}{!privacyLine && <span className="text-[hsl(var(--destructive-ink))]" aria-hidden> *</span>}
            </Label>
            <AddressAutocomplete
              id="streetAddress"
              value={streetAddress}
              onChange={setStreetAddress}
              ariaLabel={t("postJob.addr.address")}
              placeholder={t("postJob.addr.searchPh")}
              plainWithoutMapKit
              onPick={({ street, city: pickedCity, state: pickedState, zipCode: pickedZip }) => {
                const st = pickedState ? normalizeStateCode(pickedState) : "";
                setOutOfState(!!st && st !== "LA");
                if (st && st !== "LA") return;
                setStreetAddress(street);
                if (pickedCity) setCity(pickedCity);
                if (pickedState) setAddrState(normalizeStateCode(pickedState));
                if (pickedZip) setZipCode(pickedZip);
                // A pick without a city or ZIP opens the fields so the poster can finish it.
                if (!pickedCity || !pickedZip) setManual(true);
                setChanging(false);
              }}
            />
            {outOfState && <FieldError>{t("postJob.addr.laOnly")}</FieldError>}
            {!outOfState && streetAddress.trim().length > 0 && !complete && (
              <FieldError>{t("postJob.addr.pickOrEnter")}</FieldError>
            )}
          </>
        ) : null}
        {oneBox ? (
          <Button type="button" variant="link" size="sm" className={link} onClick={() => setManual(true)}>{t("postJob.addr.enterYourself")}</Button>
        ) : (
          <>
          {mapKitReady && (
            <Button type="button" variant="link" size="sm" className={link} onClick={() => { setManual(false); setChanging(true); }}>{t("postJob.addr.searchInstead")}</Button>
          )}
          <Label htmlFor="streetAddress" className="text-ds-11 text-muted-foreground">{t("postJob.addr.street")}</Label>
          {mapKitReady ? (
            <AddressAutocomplete
              id="streetAddress"
              value={streetAddress}
              onChange={setStreetAddress}
              onPick={({ street, city: pickedCity, state: pickedState, zipCode: pickedZip }) => {
                // JOB-073: the same Louisiana rule as the one box. State is read-only here, so a TX pick could
                // never be fixed on the form and was refused only at Pay.
                const st = pickedState ? normalizeStateCode(pickedState) : "";
                setOutOfState(!!st && st !== "LA");
                if (st && st !== "LA") return;
                setStreetAddress(street);
                // Only overwrite the city/zip when MapKit actually gave
                // us a value — otherwise we'd blank a user-typed field.
                if (pickedCity) setCity(pickedCity);
                if (pickedState) setAddrState(normalizeStateCode(pickedState));
                if (pickedZip) setZipCode(pickedZip);
              }}
            />
          ) : (
            <Input id="streetAddress" value={streetAddress} onChange={(e) => setStreetAddress(e.target.value)} required maxLength={200} autoComplete="street-address" autoCapitalize="words" aria-label={t("postJob.addr.street")} />
          )}
          {outOfState && <FieldError>{t("postJob.addr.laOnly")}</FieldError>}
          {/* Weighted, not thirds. Three equal columns gave City the same 81px
              the two-letter State got, and "Baton Rouge" — the city most posts
              are in — rendered as "Baton R" at 375 (measured 2026-09-07). City
              takes the room; State is a fixed two letters (3rem); ZIP is five digits
              (4.5rem). Measured after the first cut: 3.5/5.25rem still left City
              at 109px against 117px of text. */}
          <div className="grid grid-cols-[minmax(0,1fr)_3rem_4.5rem] gap-2.5">
            {/* City is the only address part shown publicly on job cards.
                CityAutocomplete suggests canonical Louisiana city names so
                card display + filtering stay consistent; free-typed
                values are still accepted and title-cased. */}
            <div className="space-y-1.5 min-w-0">
              <Label htmlFor="city" className="text-ds-11 text-muted-foreground">{t("postJob.addr.city")}</Label>
              <CityAutocomplete
                id="city"
                value={city}
                onChange={setCity}
                required
                className="px-3 text-ds-14"
              />
            </div>
            {/* State is locked to LA — Helpr only operates in Louisiana,
                so this is a fixed field rather than a free input. */}
            <div className="space-y-1.5 min-w-0">
              <Label htmlFor="state" className="text-ds-11 text-muted-foreground">{t("postJob.addr.state")}</Label>
              <Input
                id="state"
                value={addrState || "LA"}
                readOnly
                tabIndex={-1}
                aria-label={t("postJob.addr.stateLa")}
                className="px-3 text-ds-14 bg-muted/50 text-muted-foreground cursor-default"
              />
            </div>
            <div className="space-y-1.5 min-w-0">
              <Label htmlFor="zipCode" className="text-ds-11 text-muted-foreground">{t("postJob.addr.zip")}</Label>
              <Input id="zipCode" value={zipCode} onChange={(e) => setZipCode(e.target.value)} required maxLength={10} inputMode="numeric" autoComplete="postal-code" aria-label={t("postJob.addr.zipCode")} aria-invalid={(streetAddress.trim().length > 0 && !zipCode.trim()) || !!zipWarning} className="px-3 text-ds-14" />
            </div>
          </div>
          {/* Address-gate hint — the submit button stays disabled until Zip is
              filled, but the Zip sits to the side of the read-only State field,
              so a poster who typed a street address could be silently blocked
              with no idea why (LH-53). State is locked to LA, so Zip is the only
              field a poster can still be missing here; name it inline using the
              same error treatment as the description placeholder guard (LH-23). */}
          {streetAddress.trim().length > 0 && !zipCode.trim() && (
            <FieldError>{t("postJob.addr.addZip")}</FieldError>
          )}
          </>
        )}
        {/* JOB-050: under the fields, or under the picked address's line (a pick can carry a ZIP we don't know). */}
        {zipWarning && <FieldError>{zipWarning}</FieldError>}
        {/* Parish is silently looked up from zip for Louisiana sales tax (admin-only). */}
        {privacyLine && (
          <p className="text-ds-11 text-muted-foreground flex items-center gap-1.5">
            <Shield className="w-3 h-3 shrink-0" />
            {t("postJob.addr.onlyCity")}
          </p>
        )}
        {/* Apple MapKit JS embedded preview — confirms visually that the
            typed address resolved to the right spot. Hides itself when
            MapKit isn't configured. */}
        <AppleMapPreview
          street={streetAddress}
          city={city}
          state={addrState || "LA"}
          zipCode={zipCode}
        />
      </div>
  );
}
