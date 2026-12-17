/**
 * The 25 Days public lineup, as pure data (moved out of components/sponsor/Sections.tsx 2026-12-16, size ratchet;
 * Sections re-exports these for its existing readers).
 */
import { sponsorPage as C } from "@/content/sponsorPage";
import { httpsPageUrl } from "@/lib/sponsor/placeholders";
import { dedupePrizes, prizeForEntrant, withAlcoholNote } from "@/lib/sponsor/prizeText";

/**
 * How many brands the published lineup lists for December `day` (0 when none). Exported for ClaimSection (through Sections).
 * A brand giving more than one prize that day counts once (#81: Dec 22 lists Ripley's Crawfish three times).
 */
export function lineupCount(day: number): number {
  const partners = C.lineup.days.find((d) => d.day === day)?.partners ?? [];
  return new Set(partners.map((p) => p.brand)).size;
}

export type PublicPartner = { brand: string; prizes: string[]; page: string | null };

/**
 * The public lineup: every brand ONCE, A to Z, with its distinct prizes and its Facebook Page link (owner
 * 2026-11-19). Owner rule 2026-11-17 ("don't tell sponsors their day until it's final"): nothing here says which
 * day a brand is on, or how many days it has; lineup.days stays internal data.
 */
export function publicPartners(days: typeof C.lineup.days = C.lineup.days): PublicPartner[] {
  const seen = new Map<string, Set<string>>();
  for (const d of days) {
    for (const p of d.partners) {
      const prizes = seen.get(p.brand) ?? new Set<string>();
      const prize = withAlcoholNote(prizeForEntrant(p.brand, p.prize)); // V-587: prizeText.ts
      if (prize) prizes.add(prize);
      seen.set(p.brand, prizes);
    }
  }
  const links: Record<string, string> = C.lineup.links;
  return [...seen]
    .map(([brand, prizes]) => ({ brand, prizes: dedupePrizes([...prizes]), page: httpsPageUrl(links[brand]) }))
    .sort((a, b) => a.brand.localeCompare(b.brand, "en", { sensitivity: "base" }));
}
