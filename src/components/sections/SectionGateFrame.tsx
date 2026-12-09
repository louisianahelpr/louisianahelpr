import { Skeleton } from "@/components/ui/skeleton";
import { SectionScreen } from "./SectionScreen";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { sectionByKey, type SectionKey } from "./sectionsConfig";
import { useLanguage } from "@/lib/i18n/language";

/**
 * A section's frame while its hidden switch's answer loads (Shops, Homes; Declutter's skeleton is the same frame
 * with bones). It draws EXACTLY the settled section header: the section's own title with no back arrow, the tabs'
 * place, no "Search all sections" field (Browse, where the section opens, draws its own search).
 *
 * Owner, 2026-10-28, desktop /shops hard reload: "it shows a back arrow to the left of Shops then goes away once
 * settled". The gates used to hold AppPage (a sub-screen frame: back arrow + title) while the switch loaded, so the
 * desktop bar read "<- Shops" for ~400ms, then "Shops". Guard: src/test/sectionLoadingHeaderIsSettled.test.tsx.
 *
 * FTU-0898 (first-time user audit 12-03): no "+ Add a property" / "+ Open a shop" while the switch loads. The gate
 * can't tell yet whether the section is open to this member, and when it's closed the button only reloaded the same
 * "Coming soon" screen. Settled Shops starts the same way (showAdd={known}). V-482: Homes draws its tabs row on the
 * phone too, so the phone gets the tabs bone for Homes. V-438: so does Shops (Browse · Orders · Shop under the bar), so
 * Shops' phone gets the bone as well and the list doesn't jump down when the switch's answer lands.
 */
export function SectionGateFrame({ section, label }: { section: SectionKey; label: string }) {
  const { label: sectionLabel } = sectionByKey(section);
  // SHO-014: Shops' loading title reads "Tiendas" in Español, as its settled screen does.
  const { t } = useLanguage();
  const title = section === "shops" ? t("nav.shops") : sectionLabel;
  const desktop = useIsWebDesktop();
  // Phone (owner 11-08, the Vinted header): the bar's search bone. Homes (V-482) and Shops (V-438) draw their tabs
  // row on a phone too, so their phone frames keep the tabs' place.
  const tabsBone = desktop || section === "homes" || section === "shops";
  return (
    <SectionScreen section={section} title={title} globalSearch={false} showAdd={false}
      search={desktop ? undefined : <Skeleton className="h-11 w-full rounded-full" aria-hidden />}
      tabs={tabsBone ? <Skeleton className="h-11 w-full rounded-ds-md" aria-hidden /> : undefined}>
      <p role="status" className="sr-only">
        {label}
      </p>
    </SectionScreen>
  );
}
