import { Suspense, useState } from "react";
import { Link } from "react-router-dom";
import { loadModule, untilReload } from "@/lib/loadModule";
import { optionalLazy } from "@/lib/optionalLazy";
import { wordInLang } from "@/lib/i18n/inLang";
import { InlineTextButton } from "@/components/ui/InlineTextButton";

// The sheet (Radix Dialog, the landing and public words) loads on the first tap, outside /browse's critical path.
const loadSheet = () => loadModule(() => import("./GuestHowItWorksSheet"));
const GuestHowItWorksSheet = optionalLazy(() => loadSheet().then((m) => (m ? { default: m.GuestHowItWorksSheet } : untilReload())), "GuestHowItWorksSheet");

const LINK = "inline-flex min-h-11 items-center rounded-sm font-sans whitespace-nowrap text-ds-15 max-[359px]:text-ds-13 font-semibold text-[hsl(var(--bark))] link-standard focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Owner 12-21 (quiet list): the one quiet row at the foot of a signed-out list. Left, the way to add ("Post a job",
 * "Sell something"), in place of the round "+" that floated over the last row (D-051); right, "How it works", which
 * opens the explanation that used to sit open under every list (D-004).
 * `pinned`: the app look, where the row is the screen's own last row above the home indicator.
 * Guard: src/test/quietJobRows1221.test.tsx.
 */
export function GuestFootRow({ at, to, label, pinned }: { at: "jobs" | "declutter"; to: string; label: string; pinned: boolean }) {
  const [asked, setAsked] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <div data-guest-foot-row="" className={`flex shrink-0 flex-wrap items-center justify-between gap-x-4 border-t border-border/60 ${pinned ? "pt-1 pb-[max(0.5rem,var(--safe-area-bottom,0px))]" : "mt-6 pt-2"}`}>
      <Link to={to} data-guest-foot-add="" className={LINK}>{label}</Link>
      <InlineTextButton data-guest-foot-how="" aria-haspopup="dialog" aria-expanded={open} className={LINK}
        onPointerEnter={() => void loadSheet().catch(() => { /* the tap retries the load */ })}
        onClick={() => { setAsked(true); setOpen(true); }}>
        {wordInLang("g.howItWorks", "How it works")}
      </InlineTextButton>
      {asked && <Suspense fallback={null}><GuestHowItWorksSheet at={at} open={open} onOpenChange={setOpen} /></Suspense>}
    </div>
  );
}
