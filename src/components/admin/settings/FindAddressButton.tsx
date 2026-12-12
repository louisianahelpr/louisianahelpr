/**
 * DEC-591: the admin types an address and taps "Find this address" instead of typing latitude and longitude by hand.
 * The two number fields stay as an editable fallback. geocodeAddress is best-effort (null on any failure).
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { geocodeAddress } from "@/lib/geocode";

export function FindAddressButton({ address, onFound }: { address: string; onFound: (lat: string, lng: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const find = async () => {
    setBusy(true);
    setNote(null);
    const hit = await geocodeAddress(address);
    setBusy(false);
    if (!hit) {
      setNote("We couldn't find that address. Check it, or type the numbers yourself.");
      return;
    }
    onFound(String(hit.latitude), String(hit.longitude));
    setNote("Found it. The numbers below are filled in.");
  };
  return (
    <div className="flex flex-wrap items-center gap-2 sm:col-span-2" data-find-address="">
      <Button type="button" size="sm" variant="outline" disabled={busy || address.trim().length < 5} onClick={() => void find()}>
        {busy ? "Looking…" : "Find this address"}
      </Button>
      {note ? <span className="text-xs text-muted-foreground" role="status">{note}</span> : null}
    </div>
  );
}
