import { Button } from "@/components/ui/button";
import { wordInLang } from "@/lib/i18n/inLang";

/** The customer closed every spot on a crew job: nobody can take it, so the one step left is the cancel. */
export function CrewEverySpotClosed({ onCancelJob }: { onCancelJob?: () => void }) {
  return (
    <div data-crew-every-spot-closed="" className="space-y-2">
      <p className="text-ds-13 text-muted-foreground">
        {wordInLang("jw.crewAllClosed", "Every spot is closed, so nobody can take this job now. Cancel it to get the rest of your money back.")}
      </p>
      {onCancelJob && (
        <Button variant="outline" size="lg" className="w-full rounded-full text-ds-15 text-destructive-ink" onClick={onCancelJob}>
          {wordInLang("jw.crewAllClosedCancel", "Cancel this job")}
        </Button>
      )}
    </div>
  );
}
