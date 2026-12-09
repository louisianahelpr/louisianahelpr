import { wordInLang } from "@/lib/i18n/inLang";

/**
 * FTU-0930: the 911 line for a report about someone who made a member feel unsafe (Report someone on Help, and the
 * threat reasons in the Report dialog), as the Declutter problem sheet's SafetyHelp already shows. A phone link.
 */
export function DangerCallLine() {
  return (
    <p role="note" data-danger-911="" className="rounded-xl border border-border bg-muted/40 p-3 text-ds-14 font-semibold text-foreground">
      {wordInLang("safety.inDanger", "In danger right now?")}{" "}
      <a href="tel:911" className="underline underline-offset-2" data-danger-call-911="">
        {wordInLang("safety.call911First", "Call 911 first.")}
      </a>
    </p>
  );
}
