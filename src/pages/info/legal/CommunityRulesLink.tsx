import { createContext, useContext, type ReactNode } from "react";
import { Link } from "react-router-dom";

/**
 * FTU-0971: the Terms name the Community rules in several clauses, and those
 * words are links. On the public pages they switch /legal to the Rules tab. Inside
 * the signed-in Legal tab (You › Settings › Legal and policies) the same link used
 * to leave Profile for the public /legal page, the bounce the owner forbade
 * ("there should not be any redirection back to public pages once they are
 * signed in", 2026-08-30). LegalTab provides `true` here, so the link opens the
 * Rules document in place (?tab=legal&doc=community).
 */
export const InAppLegalContext = createContext(false);

export const PUBLIC_COMMUNITY_RULES_HREF = "/legal?tab=community";
export const IN_APP_COMMUNITY_RULES_HREF = "/profile?tab=legal&doc=community";

export function useCommunityRulesHref(): string {
  return useContext(InAppLegalContext) ? IN_APP_COMMUNITY_RULES_HREF : PUBLIC_COMMUNITY_RULES_HREF;
}

export function CommunityRulesLink({ children }: { children: ReactNode }) {
  const to = useCommunityRulesHref();
  return (
    <Link to={to} className="font-semibold hover:underline" style={{ color: "hsl(var(--bark))" }}>
      {children}
    </Link>
  );
}
