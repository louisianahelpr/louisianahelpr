import type { ReactNode } from "react";
import { TermsContent } from "./TermsSection";
import { CommunityContent } from "./CommunitySection";
import { PrivacyContent } from "./PrivacySection";
import type { TabKey } from "./legalSections";

/**
 * Tab → content element, used by Legal's cross-tab search view (which renders all three at once). Outside of search,
 * the panels render these inside their respective Radix TabsContent instead. Every clause of the legal text is
 * preserved verbatim inside TermsContent / CommunityContent / PrivacyContent. (Moved out of Legal.tsx for the
 * component size ratchet, land #5149.)
 */
export const TAB_CONTENT: Record<TabKey, ReactNode> = {
  terms: <TermsContent />,
  community: <CommunityContent />,
  privacy: <PrivacyContent />,
};
