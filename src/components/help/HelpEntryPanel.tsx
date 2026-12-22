import { type RefObject } from "react";
import { BookOpen, LifeBuoy, PlayCircle } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent, PopoverDismissLayer, PopoverPortal } from "@/components/ui/popover";
import { SUPPORT_REPLY_PROMISE } from "@/lib/supportTopics";
import { wordInLang } from "@/lib/i18n/inLang";

/** What the Help lifebuoy opens: loaded on the first tap, so it adds nothing to a screen's first load. See HelpEntry. */
export default function HelpEntryPanel({
  anchorRef,
  onClose,
  onGetHelp,
}: {
  anchorRef: RefObject<HTMLButtonElement>;
  onClose: () => void;
  onGetHelp: () => void;
}) {
  // FTU-1789: on a Declutter screen (selling, buying) the first answer is how Declutter works, above Contact support.
  const onDeclutter = useLocation().pathname.startsWith("/declutter");
  return (
    <Popover open onOpenChange={(next) => !next && onClose()}>
      <PopoverAnchor virtualRef={anchorRef} />
      {/* The paint-free layer takes the tap that closes the panel, so it never lands on the page beneath. */}
      <PopoverPortal>
        <PopoverDismissLayer />
      </PopoverPortal>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-64 rounded-2xl"
        aria-label={wordInLang("acct.help.title", "Help")}
        data-testid="help-entry-panel"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          anchorRef.current?.focus({ preventScroll: true });
        }}
      >
        <div className="flex flex-col items-start gap-2">
          {onDeclutter && (
            <Link
              to="/help#faq-declutter"
              data-testid="help-entry-declutter"
              onClick={onClose}
              className="inline-flex min-h-11 items-center gap-1.5 text-ds-14 font-semibold underline underline-offset-2"
              style={{ color: "hsl(var(--bark))" }}
            >
              <BookOpen className="w-4 h-4" aria-hidden="true" />
              {wordInLang("acct.help.declutter", "How Declutter works")}
            </Link>
          )}
          <Button type="button" size="sm" className="w-full gap-1.5 rounded-full" onClick={onGetHelp}>
            <LifeBuoy className="w-4 h-4" aria-hidden="true" />
            {wordInLang("acct.help.contactSupport", "Contact support")}
          </Button>
          <p className="text-ds-13 text-muted-foreground">{wordInLang("acct.help.replyPromise", SUPPORT_REPLY_PROMISE)}</p>
          {/* FTU-0177 / FTU-0928 / FTU-1541: the Help center's answers, one tap from Help, before writing in. */}
          <Link
            to="/help"
            data-testid="help-entry-answers"
            onClick={onClose}
            className="inline-flex min-h-11 items-center gap-1.5 text-ds-14 font-semibold underline underline-offset-2"
            style={{ color: "hsl(var(--bark))" }}
          >
            <BookOpen className="w-4 h-4" aria-hidden="true" />
            {wordInLang("acct.help.answers", "Find a quick answer")}
          </Link>
          {/* FTU-0168 (Q3-03): the nav walkthrough, one tap from Help. Tap-to-start only, never auto-opened. */}
          <Link
            to="/home?tour=1"
            data-testid="help-entry-tour"
            onClick={onClose}
            className="inline-flex min-h-11 items-center gap-1.5 text-ds-14 font-semibold underline underline-offset-2"
            style={{ color: "hsl(var(--bark))" }}
          >
            <PlayCircle className="w-4 h-4" aria-hidden="true" />
            {wordInLang("acct.help.tour", "Take a quick tour")}
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
