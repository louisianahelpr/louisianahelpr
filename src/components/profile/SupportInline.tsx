import { Link, useSearchParams } from "react-router-dom";
import { BookOpen, ChevronRight, PlayCircle } from "lucide-react";
import { wordInLang } from "@/lib/i18n/inLang";
import { profileTabTitle, REPORT_BUG_TITLE } from "@/pages/profile/types";
import { SupportForm } from "@/components/support/SupportForm";
import ProfileTabHeader from "@/components/profile/ProfileTabHeader";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";

/** The tab header ("Contact support" / "Report a bug"), in the reader's language (review 12-1). */
function supportTabTitle(search: string): string {
  const en = profileTabTitle("support", search);
  return en === REPORT_BUG_TITLE ? wordInLang("acct.help.reportTitle", en) : wordInLang("fd.sup.title", en);
}

/**
 * Contact support, on the You tab: the same form /support draws (SupportForm, FTU-0926), under this tab's header, with
 * the Help center and tour rows below it. A form, not a menu (owner 2026-08-27), its topic a dropdown (owner
 * 2026-08-31).
 */
export function SupportInline({ onBack }: { onBack: () => void }) {
  const [searchParams] = useSearchParams();
  return (
    <ProfileTabBody>
      {/* Opened from "Report a bug" (?topic=report), the screen is titled what the
          row said (owner, 2026-10-08: "header and tabs should match"). */}
      <ProfileTabHeader title={supportTabTitle(searchParams.toString())} onBack={onBack} />

      <SupportForm variant="tab" onBack={onBack} />

      {/* Self-serve KB — parity with the web footer's Help Center link so app
          users can search the FAQ before opening a ticket (LH-46).
          BELOW the card, after Send Message (owner, 2026-08-31: "Help center
          move below this card"). The form is the primary action and this is
          the fallback, so it reads as an offer AFTER the ask rather than a
          detour before it.
          It gets its own bordered row — not a bare line — because a plain
          link hanging under a card reads as a footnote/caption belonging to
          the form. Its own surface plus a gap DOUBLE the parent's rhythm are
          what separate it from the card above.
          The `!` on the margin is load-bearing: the parent's `space-y-3`
          compiles to `.space-y-3 > :not([hidden]) ~ :not([hidden])`, which
          outranks a plain `.mt-6` on specificity — without the important
          modifier this row snapped back to the same 12px gap that sits
          between the header and the card, and read as part of the form. */}
      <Link
        to="/help"
        className="!mt-6 flex items-center gap-2.5 rounded-2xl px-4 py-3 transition-transform active:scale-[0.99]"
        style={{
          background: "hsl(var(--parchment))",
          border: "0.5px solid hsl(var(--border) / 0.7)",
          boxShadow: "var(--elev-inset-gloss)",
        }}
      >
        <BookOpen className="w-4 h-4 text-primary shrink-0" aria-hidden />
        <p className="flex-1 min-w-0 font-sans text-ds-12 leading-snug" style={{ color: "hsl(var(--olivewood) / 0.9)" }}>
          {wordInLang("acct.help.quick", "Quick answer?")}{" "}
          <span className="font-semibold underline" style={{ color: "hsl(var(--bark))" }}>
            {wordInLang("acct.help.browse", "Browse the help center")}
          </span>
        </p>
        <ChevronRight aria-hidden className="w-4 h-4 text-muted-foreground shrink-0" />
      </Link>
      {/* The short coach-mark tour (owner 2026-10-20; Home's TourReplayHost reads ?tour=1). FTU-0168 (Q3-03): a new
          member has never seen it, so the row says "Take a quick tour", not "again". */}
      <Link
        to="/home?tour=1"
        data-testid="take-the-tour-again"
        className="flex items-center gap-2.5 rounded-2xl px-4 py-3 transition-transform active:scale-[0.99]"
        style={{
          background: "hsl(var(--parchment))",
          border: "0.5px solid hsl(var(--border) / 0.7)",
          boxShadow: "var(--elev-inset-gloss)",
        }}
      >
        <PlayCircle className="w-4 h-4 text-primary shrink-0" aria-hidden />
        <p className="flex-1 min-w-0 font-sans text-ds-12 leading-snug font-semibold" style={{ color: "hsl(var(--bark))" }}>
          {wordInLang("acct.help.tour", "Take a quick tour")}
        </p>
        <ChevronRight aria-hidden className="w-4 h-4 text-muted-foreground shrink-0" />
      </Link>
    </ProfileTabBody>
  );
}
