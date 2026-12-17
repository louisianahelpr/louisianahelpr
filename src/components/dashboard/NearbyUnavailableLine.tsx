import { wordInLang } from "@/lib/i18n/inLang";
import { InlineTextButton } from "@/components/ui/InlineTextButton";

/**
 * JOB-019 (audit 12-03): with a distance picked but no position (location declined or failed), the list keeps every
 * distance by design (nearbyUnavailable), the chip stays lit and only an sr-only heading said the radius was off. One
 * visible line above the first card now says so, with Try again to re-ask for the location.
 */
export function NearbyUnavailableLine({ unavailable, loading, onRetry }: {
  unavailable: boolean;
  /** The location is still being read: not "can't see" yet. */
  loading: boolean;
  onRetry: () => void;
}) {
  if (!unavailable || loading) return null;
  return (
    <p role="status" data-nearby-unavailable="" className="px-4 pt-2 font-sans text-ds-13 text-muted-foreground">
      {wordInLang("jh.f.noLocList", "We can't see your location, so this list shows every distance.")}{" "}
      <InlineTextButton onClick={onRetry} className="font-medium text-foreground underline underline-offset-2">
        {wordInLang("jh.f.tryAgain", "Try again")}
      </InlineTextButton>
    </p>
  );
}
