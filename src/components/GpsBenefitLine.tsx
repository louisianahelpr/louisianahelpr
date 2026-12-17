/**
 * The open tracker's muted line under a GPS nudge (JobTrackingView's gpsBenefitEl; moved out for the size limit).
 * JOB-266: the benefit and how to get it (a refresh re-checks); the amber line above says it also unlocks the next
 * step. Never framed as a way round the poster (owner 09-19 guard, arrivalReversal test).
 */
export function GpsBenefitLine() {
  return (
          <p className="text-ds-11 text-center text-muted-foreground">
            Turn Location on and pull down to refresh to add GPS proof you're here.
          </p>
  );
}
