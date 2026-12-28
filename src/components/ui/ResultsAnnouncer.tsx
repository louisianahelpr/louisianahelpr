import { useEffect, useRef, useState } from "react";
import { wordInLang } from "@/lib/i18n/inLang";

/** "12 results for “lamp”", "1 result for “lamp”", "0 results for “lamp”". */
export const saidResults = (q: string, n: number): string =>
  n === 1 ? wordInLang("said.oneFor", "1 result for “{q}”", { q }) : wordInLang("said.nFor", "{n} results for “{q}”", { q, n });

/** Long enough that typing or tapping through filters says only where it ended. */
const SETTLE_MS = 500;

/**
 * SPQ-11 (audit 2026-12-28): the one hidden line that tells a screen reader what a search, a filter or "Show more" did:
 * "12 Helprs in Lafayette", "No results for lamp". Pass the sentence that is true now, or null while it is loading. What
 * is already there when the page opens is not said (the page's heading is read then); every later change is, once.
 */
export function ResultsAnnouncer({ text }: { text: string | null }) {
  const [said, setSaid] = useState("");
  const known = useRef(text);
  useEffect(() => {
    if (!text || text === known.current) return;
    const timer = window.setTimeout(() => {
      known.current = text;
      setSaid(text);
    }, SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [text]);
  return <p aria-live="polite" className="sr-only" data-results-said="">{said}</p>;
}
