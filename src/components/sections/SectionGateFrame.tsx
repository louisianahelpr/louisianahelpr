import { Skeleton } from "@/components/ui/skeleton";
import { SectionScreen } from "./SectionScreen";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { sectionByKey, type SectionKey } from "./sectionsConfig";
import { useLanguage } from "@/lib/i18n/language";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useAuthReady } from "@/hooks/useAuthReady";
import { featureSwitchBatchKey, featureSwitchSingleKey } from "@/lib/featureSwitchQuery";
import { SECTIONS_OPEN_QUERY_KEY } from "@/components/landing/useSectionsOpen";

/**
 * FTU-0893 / FTU-0901: is this section already known to be open for the viewer, from answers the app has in hand?
 * Its own switch read as on (batched or single), or features_open_to_everyone naming it. Unknown counts as closed:
 * almost every member settles on Coming soon while Shops and Homes are unlaunched, so that is the frame to draw.
 */
export function sectionKnownOpen(qc: QueryClient, feature: string | null, uid: string | null): boolean {
  if (!feature) return true;
  const everyone = qc.getQueryData<readonly string[] | null>(SECTIONS_OPEN_QUERY_KEY);
  if (Array.isArray(everyone) && everyone.includes(feature)) return true;
  if (!uid) return false;
  const batch = qc.getQueryData<Record<string, boolean> | null>(featureSwitchBatchKey(uid));
  if (batch && batch[feature] === true) return true;
  return qc.getQueryData<boolean>(featureSwitchSingleKey(feature, uid)) === true;
}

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
/**
 * SHO-031: the settled phone bar's search is an icon (owner 11-21: "just the icon"): the 40px magnifier and the 32px
 * Filters button at the bar's right (SectionSearchRow closed). The loading bar draws those two, so the bar keeps its
 * shape when the switch's answer lands (it drew the 11-08 full-width field).
 */
function SearchIconsBone() {
  return (
    <div className="flex items-center justify-end gap-1" aria-hidden data-search-icons-bone="">
      <Skeleton className="h-10 w-10 rounded-ds-md" />
      <Skeleton className="h-8 w-8 rounded-full" />
    </div>
  );
}

export function SectionGateFrame({ section, label }: { section: SectionKey; label: string }) {
  const { label: sectionLabel, feature } = sectionByKey(section);
  // SHO-014: Shops' loading title reads "Tiendas" in Español, as its settled screen does.
  const { t } = useLanguage();
  const desktop = useIsWebDesktop();
  const qc = useQueryClient();
  const { user } = useAuthReady();
  // FTU-0893 / FTU-0901: unless the section is already known open, draw EXACTLY the closed "Coming soon" header
  // (ShopsOpensSoon / HomesOpensSoon: no search, no tabs, no "+ Add"), so the header never changes shape when it settles.
  if (!sectionKnownOpen(qc, feature, user?.id ?? null)) {
    const closedTitle = section === "shops" ? t("nav.shops") : section === "homes" ? t("nav.homes") : sectionLabel;
    return (
      <SectionScreen section={section} title={closedTitle} globalSearch={false} search={null} showAdd={false}>
        <p role="status" className="sr-only">
          {label}
        </p>
      </SectionScreen>
    );
  }
  const title = section === "shops" ? t("nav.shops") : sectionLabel;
  // Phone (owner 11-08, the Vinted header): the bar's search bone. Homes (V-482) and Shops (V-438) draw their tabs
  // row on a phone too, so their phone frames keep the tabs' place.
  const tabsBone = desktop || section === "homes" || section === "shops";
  return (
    <SectionScreen section={section} title={title} globalSearch={false} showAdd={false}
      search={desktop ? undefined : <SearchIconsBone />}
      tabs={tabsBone ? <Skeleton className="h-11 w-full rounded-ds-md" aria-hidden /> : undefined}>
      <p role="status" className="sr-only">
        {label}
      </p>
    </SectionScreen>
  );
}
