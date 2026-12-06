import { useEffect, useMemo, useState } from "react";
import { loadModule } from "@/lib/loadModule";
import { report } from "@/lib/errorLogger";
import { useFeature } from "@/hooks/useFeature";
import { suggestHelp, type HelpSuggestion } from "@/lib/helpSuggestions";
import { FAQ_SECTIONS } from "../helpCenter/helpCenterContent";
import { withDeclutterShipping } from "../declutterShippingCopy";

/** Walk 12-1 #160: the Spanish Help answers, fetched only for a Spanish reader (as the Help center does). */
type HelpEsModule = typeof import("../helpCenter/helpCenterContentEs");
type HelpEsSections = HelpEsModule["FAQ_SECTIONS_ES"];
/** With `shippingOn`, the same list the Help center renders with declutter_shipping on (withDeclutterShippingEs), so a
 *  suggestion's faq-<topic>-q<n> counts questions the way /help does (FTU-0957). */
export function useSpanishHelpSections(lang: string, shippingOn = false): HelpEsSections | null {
  const [mod, setMod] = useState<HelpEsModule | null>(null);
  useEffect(() => {
    if (lang !== "es" || mod) return;
    let live = true;
    // A failed chunk leaves the suggestions in English; the form itself is unaffected.
    void loadModule(() => import("../helpCenter/helpCenterContentEs")).then(
      (m) => { if (live && m) setMod(m); },
      (err: unknown) => report(err, { severity: "warning", tags: { source: "Support.spanishHelp" } }),
    );
    return () => { live = false; };
  }, [lang, mod]);
  const sections = useMemo(
    () => (mod ? (shippingOn ? mod.withDeclutterShippingEs(mod.FAQ_SECTIONS_ES) : mod.FAQ_SECTIONS_ES) : null),
    [mod, shippingOn],
  );
  return lang === "es" ? sections : null;
}

/**
 * F046 / walk 12-1 #160: up to three Help questions matching a guest's subject, in the reader's language (a Spanish
 * section keeps its ENGLISH topic, so each link opens the Help center's own anchor). FTU-0957: the same list /help
 * renders. With declutter_shipping on, three shipping answers follow "How do I get the item?", so a link's
 * faq-<topic>-q<n> must count them too or it lands 3 questions off.
 */
export function useGuestHelpSuggestions(subject: string, lang: string): HelpSuggestion[] {
  const shippingOn = useFeature("declutter_shipping");
  const esSections = useSpanishHelpSections(lang, shippingOn);
  return useMemo(
    () => suggestHelp(subject, esSections ?? (shippingOn ? withDeclutterShipping(FAQ_SECTIONS) : FAQ_SECTIONS), 3),
    [subject, esSections, shippingOn],
  );
}
