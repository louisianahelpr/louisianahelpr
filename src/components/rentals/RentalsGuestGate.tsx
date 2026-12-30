import type { ReactNode } from "react";
import ProtectedRoute from "@/components/ProtectedRoute";
import { useSectionsOpen } from "@/components/landing/useSectionsOpen";
import { useAuthReady } from "@/hooks/useAuthReady";
import { usePageMeta } from "@/hooks/usePageMeta";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { NOINDEX_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { SectionGateFrame } from "@/components/sections/SectionGateFrame";
import { HomesOpensSoon } from "@/components/rentals/rentalsUi";
import HomesGuestOpen from "@/components/rentals/HomesGuestOpen";

/**
 * FTU-0903: a signed-out visitor on an old or shared /rentals link sees a public screen, not a log-in wall. Members
 * (and the wait before auth answers) go through ProtectedRoute as before. Same pattern as DeclutterGuestOrMember.
 * HOM-26: which screen follows the opening switch by itself (features_open_to_everyone, Declutter's and the landing's
 * own answer): "Coming soon" while Homes is closed or the read failed, HomesGuestOpen once it is open to everyone.
 */
export default function RentalsGuestGate({ children }: { children: ReactNode }) {
  const { user, isReady } = useAuthReady();
  if (!isReady || user) return <ProtectedRoute>{children}</ProtectedRoute>;
  return <HomesGuest />;
}

function HomesGuest() {
  usePageMeta(NOINDEX_PAGE_META["/rentals"]);
  const { open, settled } = useSectionsOpen(true);
  if (!settled) return <SectionGateFrame section="homes" label={t("hm.load.homes")} />;
  return open?.has("rentals") ? <HomesGuestOpen /> : <HomesOpensSoon />;
}
