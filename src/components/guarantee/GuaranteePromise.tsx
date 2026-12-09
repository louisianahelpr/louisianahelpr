import { ShieldCheck } from "lucide-react";
import { CardSubPanel } from "@/components/ui/CardSubPanel";
import {
  GUARANTEE_PROMISE_BODY,
  GUARANTEE_PROMISE_TITLE,
  GUARANTEE_TERMS_HREF,
  PAYMENT_HELD_LINE,
} from "@/lib/guarantee/promiseCopy";

/**
 * The Helpr Guarantee, said once, the same way everywhere it is offered
 * (first post's Review, /book/<id>). Copy lives in
 * src/lib/guarantee/promiseCopy.ts; built on the shared CardSubPanel.
 */
export function GuaranteePromise({ className, hideHeldLine = false }: {
  className?: string;
  /** FTU-0286 / JOB-114: Review says the hold once (its pay card or the line under the button), so the panel skips it there. */
  hideHeldLine?: boolean;
}) {
  return (
    <CardSubPanel icon={ShieldCheck} title={GUARANTEE_PROMISE_TITLE} tone="primary" className={className}>
      <div className="space-y-1.5 text-sm text-foreground" data-testid="guarantee-promise">
        <p>{GUARANTEE_PROMISE_BODY}</p>
        {!hideHeldLine && <p className="text-muted-foreground">{PAYMENT_HELD_LINE}</p>}
        {/* Walk 3 12-1 (JP3-4): a new tab, as the sign-up Terms links open. In the same tab the link left Post a job's
            Review, and Back came up on step 1 with "Pick up your draft". tap-44: a 44px tap height (was 19px). */}
        <a href={GUARANTEE_TERMS_HREF} target="_blank" rel="noopener noreferrer" className="link-standard tap-44 inline-block font-semibold">
          How it works
        </a>
      </div>
    </CardSubPanel>
  );
}
