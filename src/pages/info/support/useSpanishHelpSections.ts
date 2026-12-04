import { useEffect, useMemo, useState } from "react";
import { loadModule } from "@/lib/loadModule";
import { report } from "@/lib/errorLogger";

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
