import { useIdentityCheckOnStore } from "@/lib/identityCheckSwitch";
import { Button } from "@/components/ui/button";
import { ShieldCheck } from "lucide-react";
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import { identityView, openIdentityCheckOrSay, type IdentityCheckReason } from "@/lib/identityCheck";

/**
 * The prompt's line, honest about where the check stands (the sheet's states). FTU-0759: in the member's language
 * (idv.card.* in enIdentity.ts / esIdentity.ts); the English here is what an English reader sees.
 */
function lineFor(view: string, beforeDay?: string | null): { title: string; body: string; cta: string | null } {
  switch (view) {
    case "continue":
      return { title: wl("idv.card.continueTitle", "Finish your ID check"), body: wl("idv.card.continueBody", "You started it with Stripe. Pick up where you left off."), cta: wl("idv.card.continueCta", "Continue") };
    case "checking":
      return { title: wl("idv.card.checkingTitle", "Stripe is checking your ID"), body: wl("idv.card.checkingBody", "This usually takes a few minutes. We'll let you know."), cta: null };
    // Not a dead end (owner report 2026-10-21): the sheet offers a fresh Stripe check.
    case "with_team":
      return {
        title: wl("idv.card.teamTitle", "Your ID check is with our team"),
        body: wl("idv.card.teamBody", "We'll let you know when it's done, usually within 24 hours. You can also start a fresh check."),
        cta: wl("idv.card.teamCta", "See options"),
      };
    case "failed":
      return { title: wl("idv.card.failedTitle", "We couldn't verify this ID"), body: wl("idv.card.failedBody", "Get in touch and we'll help you sort it out."), cta: wl("idv.card.failedCta", "See what to do") };
    default:
      return {
        // FTU-0744: on a hired job card, say WHEN: "Verify your ID before Sat, Dec 6".
        title: beforeDay ? wl("idv.card.startTitleDay", `Verify your ID before ${beforeDay}`, { day: beforeDay }) : wl("idv.card.startTitle", "Verify your ID with Stripe"),
        body: wl("idv.card.startBody", "Before your next job, Stripe checks a photo ID and a selfie. It takes about 2 minutes, once. Do it now: if Stripe can't confirm it right away, our team checks it by hand, usually within 24 hours."),
        cta: wl("idv.card.startCta", "Verify my ID"),
      };
  }
}

/**
 * The Stripe Identity line on a hired Helpr's job card (owner 2026-10-30: never
 * on Home, a checklist or a posted job). The caller decides WHEN
 * (needsIdentityCheck on an active hire); this says where the check stands and
 * opens the one ID sheet.
 */
export function IdentityPromptCard({
  idvStatus,
  reason = "general",
  compact = false,
  beforeDay = null,
}: {
  idvStatus: string | null | undefined;
  reason?: IdentityCheckReason;
  compact?: boolean;
  /** FTU-0744: the hired job's one day ("Sat, Dec 6"), for the start line's title; none for a window or no date. */
  beforeDay?: string | null;
}) {
  // ID check off (switch `identity_check`, owner 2026-10-23): no prompt at all.
  const idOn = useIdentityCheckOnStore();
  useLanguage(); // re-draws when the language (or the Spanish words) arrive
  const view = identityView(idvStatus);
  if (!idOn || view === "verified") return null;
  const line = lineFor(view, beforeDay);
  const open = () => openIdentityCheckOrSay(reason);
  if (compact) {
    // FTU-1452: the compact line has no body, so its title says why and by when (the button already says "Verify my ID").
    const title =
      // FTU-0744: a known day keeps its "Verify your ID before Sat, Dec 6".
      view === "start"
        ? beforeDay ? line.title : wl("idv.card.compactStartTitle", "Verify your ID before you head out")
        : view === "checking"
          ? wl("idv.card.compactCheckingTitle", "Stripe is checking your ID. You'll be told when you can head out.")
          : line.title;
    return (
      <div data-testid="identity-prompt-line" className="flex items-center gap-2 text-ds-13 text-foreground">
        <ShieldCheck className="w-4 h-4 shrink-0 text-primary" aria-hidden />
        <span className="flex-1 min-w-0">
          {title}
          {/* FTU-0535: the compact line sits on a hired Helpr's card, where the trigger enforce_identity_before_start
              (20261021081258) refuses "I'm on my way" until the check is done. Say so, and that a check can take a while. */}
          {view === "start" && reason === "start" && (
            <span data-testid="identity-prompt-why" className="block text-ds-12 text-muted-foreground">
              {wl("idv.card.startCompactWhy", "Do it now: you can't tap I'm on my way without it. About 2 minutes, sometimes up to a day to clear.")}
            </span>
          )}
        </span>
        {line.cta && (
          <Button type="button" variant="ghost" size="sm" onClick={open} className="-my-2 px-1 text-ds-13 tracking-normal text-primary">
            {line.cta}
          </Button>
        )}
      </div>
    );
  }
  return (
    <section data-testid="identity-prompt" aria-label={wl("idv.card.aria", "Verify your ID")} className="liquid-glass p-card flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <ShieldCheck className="w-5 h-5 shrink-0 text-primary" aria-hidden />
        <h2 className="text-ds-16 font-bold text-foreground">{line.title}</h2>
      </div>
      <p className="text-ds-14 text-muted-foreground">{line.body}</p>
      {line.cta && (
        <Button type="button" size="sm" onClick={open} className="btn-press self-start px-5 mt-2 text-ds-15 font-semibold tracking-normal shadow-none">
          {line.cta}
        </Button>
      )}
    </section>
  );
}
