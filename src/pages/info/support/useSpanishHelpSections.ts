import { useEffect, useState } from "react";
import { loadModule } from "@/lib/loadModule";
import { report } from "@/lib/errorLogger";

/** Walk 12-1 #160: the Spanish Help answers, fetched only for a Spanish reader (as the Help center does). */
type HelpEsSections = (typeof import("../helpCenter/helpCenterContentEs"))["FAQ_SECTIONS_ES"];
export function useSpanishHelpSections(lang: string): HelpEsSections | null {
  const [sections, setSections] = useState<HelpEsSections | null>(null);
  useEffect(() => {
    if (lang !== "es" || sections) return;
    let live = true;
    // A failed chunk leaves the suggestions in English; the form itself is unaffected.
    void loadModule(() => import("../helpCenter/helpCenterContentEs")).then(
      (m) => { if (live && m) setSections(m.FAQ_SECTIONS_ES); },
      (err: unknown) => report(err, { severity: "warning", tags: { source: "Support.spanishHelp" } }),
    );
    return () => { live = false; };
  }, [lang, sections]);
  return lang === "es" ? sections : null;
}
