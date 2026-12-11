import { useQuery } from "@tanstack/react-query";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useLanguage } from "@/lib/i18n/language";
// Registers the cz.inv.* English words with t() (Spanish: es.ts carries esCreateSheets).
import "@/lib/i18n/enCreateSheets";
import { fetchSectionUsed, type NewcomerSection } from "./sectionUsed";

/**
 * FTU-0167 (fix queue 12-03): a newcomer lands on Jobs or Declutter Browse without ever opening the Create sheet, and
 * the top bar only says "Jobs" or "Declutter". Until the member has used the section, the bar's subtitle says what it
 * is in the Create sheet's own words (cz.inv.*). Hidden while the read is out and on a failed read. A guest sees the plain "who posts it, how you pay" line (FTU-1688).
 * Loaded on demand (sectionNewcomerLazy.tsx), so neither the reads nor these words are on first paint.
 */
export default function SectionNewcomerLine({ section }: { section: NewcomerSection }) {
  const { user, isLoading } = useCurrentUser();
  const { t } = useLanguage();
  const userId = user?.id;
  const { data: used } = useQuery({
    queryKey: ["section-used", section, userId],
    enabled: !!userId,
    staleTime: 5 * 60_000,
    queryFn: () => fetchSectionUsed(section, userId!),
  });
  // FTU-1688 (fix queue 12-03, Q3-38): a guest gets a line too, saying who posts it and how pay works.
  if (!userId && !isLoading) {
    return <p className="text-ds-13 text-muted-foreground" data-section-guest-line={section}>{t(`cz.guest.${section}`)}</p>;
  }
  if (!userId || used !== false) return null;
  return (
    <p className="text-ds-13 text-muted-foreground" data-section-subtitle={section}>
      {t(`cz.inv.${section}`)}
    </p>
  );
}
