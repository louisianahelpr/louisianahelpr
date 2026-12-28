/**
 * MNO-22 (messages audit 12-27): one tap on "Location" sent the member's exact spot to the other person at once, with
 * no question and nothing to look at. Now the tap only finds the spot; a dialog names who gets it, says how exact it is
 * and links to that very spot on a map, and nothing is sent until "Send my location" is tapped.
 */
import { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { toast } from "sonner";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { assertWritable } from "@/hooks/useImpersonation";
import { usePermissionRationale } from "@/hooks/usePermissionRationale";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";
import { settingsToastAction } from "@/lib/iphoneSettings";
import { isNativePlatform } from "@/lib/nativeInit";
import { requireOnline } from "@/lib/requireOnline";

type Spot = { lat: string; lng: string };

const TIMEOUT_MS = 10_000;

/** 6 decimals is about 0.1 m. Refused or not found: null, and the caller says so. */
async function readSpot(): Promise<Spot | null> {
  try {
    let coords: { latitude: number; longitude: number };
    if (isNativePlatform) {
      // Native reads through @capacitor/geolocation (CLLocationManager): the WKWebView navigator.geolocation shim is
      // unreliable in the shell.
      const { Geolocation } = await import("@capacitor/geolocation");
      coords = (await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: TIMEOUT_MS })).coords;
    } else {
      coords = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition((pos) => resolve(pos.coords), reject, { timeout: TIMEOUT_MS });
      });
    }
    return { lat: coords.latitude.toFixed(6), lng: coords.longitude.toFixed(6) };
  } catch { // Turned off, refused or not found in time: the caller shows msg.locationDenied.
    return null;
  }
}

export function useShareLocation({ onSend, recipientName }: { onSend: (content: string) => void; recipientName?: string }) {
  const { request } = usePermissionRationale();
  // null: closed. "finding": open, reading the spot. A Spot: open, ready to send.
  const [state, setState] = useState<"finding" | Spot | null>(null);
  // Each ask is its own: a spot found after the dialog was closed, or after the chat was left, opens nothing.
  const ask = useRef(0);
  useEffect(() => () => { ask.current += 1; }, []);
  const close = () => { ask.current += 1; setState(null); };

  const shareLocation = async () => {
    // Read-only impersonation: admins viewing as another user cannot send.
    if (!assertWritable()) return;
    if (!isNativePlatform && !navigator.geolocation) {
      toast.error(t("msg.noLocation"));
      return;
    }
    const mine = ++ask.current;
    // The app's own explainer comes before the phone's permission question.
    await request("location", async () => {
      if (ask.current !== mine) return;
      setState("finding");
      const spot = await readSpot();
      if (ask.current !== mine) return;
      // IPH-12: on an iPhone that said no once, only its Settings can turn location on; the button goes there.
      if (!spot) toast.error(t("msg.locationDenied"), settingsToastAction());
      setState(spot);
    });
  };

  const spot = state !== null && state !== "finding" ? state : null;
  const name = recipientName?.trim().split(/\s+/)[0];
  const dialog = (
    <BrandConfirmDialog
      open={state !== null}
      onOpenChange={(open) => { if (!open) close(); }}
      title={name ? t("msg.loc.askTitle", { name }) : t("msg.loc.askTitleThem")}
      description={t("msg.loc.askBody")}
      primaryLabel={spot ? t("msg.att.location") : t("msg.loc.finding")}
      primaryDisabled={!spot}
      onPrimary={(e) => {
        if (!spot) return;
        if (!requireOnline()) { e.preventDefault(); return; } // offline: the question stays open
        // Bare "lat,lng", never an address in the stored text: MessageBubble builds the map link, and this EXACT shape
        // is what LOCATION_SHARE_PATTERN (contactLeakRules.ts) lets past the server's phone-number check.
        onSend(`📍 Location: ${spot.lat},${spot.lng}`);
        close();
      }}
      secondaryLabel={t("msg.cancel")}
    >
      {spot && (
        <a
          href={`https://maps.google.com/?q=${spot.lat},${spot.lng}`}
          target="_blank"
          rel="noopener noreferrer"
          className="link-standard inline-flex min-h-11 items-center gap-1.5 text-ds-14 font-semibold"
        >
          <MapPin className="h-4 w-4 shrink-0" aria-hidden />
          {t("msg.loc.seeSpot")}
        </a>
      )}
    </BrandConfirmDialog>
  );
  return { shareLocation, locationDialog: dialog };
}
