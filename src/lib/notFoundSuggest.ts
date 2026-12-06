/**
 * FTU-1123 (first-time audit 12-3): the 404's "Did you mean …?". error_logs showed real visitors on near-miss
 * addresses (/gift-, /gift-guid, /sponor, /spons=, /sponser) and members typing nav words (/dashboard, /inbox, /you).
 * Each was patched as a one-off vercel.json redirect, which never helps in the app or for the next typo. This offers a
 * LINK (never a redirect) to the page the address most likely meant. Guard: src/test/fixQueue1203/q4-05.test.tsx.
 */
import { editDistance } from "@/lib/editDistance";

/** Words members typed for a page with another name. */
const ALIASES: Readonly<Record<string, string>> = {
  dashboard: "/home",
  inbox: "/messages",
  you: "/profile",
  account: "/profile",
  settings: "/profile?tab=settings",
};

/** Public pages a mistyped or cut-off address is matched against (top-level routes in App.tsx). */
const PUBLIC_PAGES = [
  "gift-guides", "sponsor", "browse", "declutter", "help", "support", "fees", "safety", "legal", "terms", "privacy",
  "rules", "helprs", "search", "holidays", "25days", "signup", "login",
] as const;

/** The page a 404's path most likely meant, or null when nothing is close. */
export function suggestFor(pathname: string): string | null {
  const first = (pathname.split("/").filter(Boolean)[0] ?? "").toLowerCase();
  // Cut-off links end in odd characters ("/gift-", "/spons="); keep only the word part.
  const word = first.replace(/[^a-z0-9-]+.*$/u, "").replace(/-+$/u, "");
  if (!word) return null;
  if (ALIASES[word]) return ALIASES[word];
  // A cut-off address: the start of one page's name (4+ letters so "/he" doesn't guess).
  if (word.length >= 4) {
    const starts = PUBLIC_PAGES.filter((p) => p.startsWith(word) && p !== word);
    if (starts.length === 1) return `/${starts[0]}`;
  }
  // A typo: one or two letters off (one for short names).
  let best: string | null = null;
  let bestDist = Infinity;
  for (const page of PUBLIC_PAGES) {
    const d = editDistance(word, page);
    const allowed = page.length >= 6 ? 2 : 1;
    if (d >= 1 && d <= allowed && d < bestDist) {
      best = page;
      bestDist = d;
    }
  }
  return best ? `/${best}` : null;
}
