import { Button } from "@/components/ui/button";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * JOB-019: a distance is picked but the position could not be read, so the feed keeps every job (by design: a refused
 * location must not empty Browse). Once the sheet closed, only a screen-reader heading said the radius was off; the
 * lit chip and the list told a sighted reader the opposite. This one line says it above the first card, with a way
 * to ask for the location again.
 */
export function JobsNoLocationLine({ onRetry }: { onRetry: () => void }) {
  return (
    <p data-jobs-no-location="" className="flex flex-wrap items-center gap-x-2 px-1 pt-2 text-ds-13 text-muted-foreground">
      <span>{wordInLang("jh.f.noLocationLine", "We can't see your location, so this list shows every distance.")}</span>
      <Button type="button" variant="link" size="sm" onClick={onRetry}
        className="px-0 text-ds-13 font-medium text-foreground underline underline-offset-2">
        {wordInLang("jh.f.tryAgain", "Try again")}
      </Button>
    </p>
  );
}
