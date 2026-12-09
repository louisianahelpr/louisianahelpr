import { getLang } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * FTU-0679 / FTU-1370 (fix queue 12-03 Q4-27): the line that tells two "Ashley B." apart in the gift card recipient
 * search, "Lafayette · since Oct 2026". Both facts are already on the member's public profile (the town line and
 * "Member since"). Null when there is neither, so the row shows the name alone. Central time, like every date a
 * member reads.
 */
export function recipientDetail(m: { location?: string | null; member_since?: string | null }): string | null {
  const parts: string[] = [];
  const town = m.location?.trim();
  if (town) parts.push(town);
  if (m.member_since) {
    const d = new Date(m.member_since);
    if (!Number.isNaN(d.getTime())) {
      const date = d.toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", {
        month: "short",
        year: "numeric",
        timeZone: "America/Chicago",
      });
      parts.push(wordInLang("gc.rp.since", `since ${date}`, { date }));
    }
  }
  return parts.length ? parts.join(" · ") : null;
}
