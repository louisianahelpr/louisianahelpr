import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { RentalsGate } from "@/components/rentals/rentalsUi";
import { SectionGateFrame } from "@/components/sections/SectionGateFrame";
import RentalsHomeView from "@/components/rentals/RentalsHomeView";
import { usePageMeta } from "@/hooks/usePageMeta";
import { NOINDEX_PAGE_META } from "@/lib/publicPageMeta.mjs";

/** Rentals S1: "Opens soon" unless the hidden 'rentals' switch is on (RentalsGate sectionRoot);
 * while the switch loads, the settled section header (SectionGateFrame: no back arrow, owner 2026-10-28). */
export default function RentalsPage() {
  // FTU-0903: the same noindex head the server answers /rentals with before JavaScript (publicPageMeta.mjs).
  usePageMeta(NOINDEX_PAGE_META["/rentals"]);
  return (
    <RentalsGate sectionRoot skeleton={<SectionGateFrame section="homes" label={t("hm.load.homes")} />}>
      <RentalsHomeView />
    </RentalsGate>
  );
}
