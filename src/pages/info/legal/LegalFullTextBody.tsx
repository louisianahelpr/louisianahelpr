import { useEffect, useRef, useState, type RefObject } from "react";
import { PolicyFullTextContext } from "@/components/policy/CollapsedPolicy";
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import { TermsContent } from "./TermsSection";
import { PrivacyContent } from "./PrivacySection";

/**
 * The body of /terms/full and /privacy/full: the SAME TermsContent / PrivacyContent that /legal shows, with
 * PolicyFullTextContext set, so every section and item is open, no accordion. Used by the page (LegalFullText.tsx)
 * AND by the build-time prerender (src/prerender/staticPages.tsx), so the text a crawler gets without JavaScript is
 * the text the app renders. Kept free of page chrome (no PublicLayout, auth or navbar) for that reason.
 */
export const LEGAL_FULL_TEXT_DOCS = {
  terms: { path: "/terms/full", title: "Terms of Service", back: "/terms", Content: TermsContent },
  privacy: { path: "/privacy/full", title: "Privacy Policy", back: "/privacy", Content: PrivacyContent },
} as const;

export type LegalFullTextDoc = keyof typeof LEGAL_FULL_TEXT_DOCS;

interface JumpLink { id: string; title: string }

/**
 * V-625 / V-626 / V-632: the full text is 7,000 to 16,000px with no way to jump. "On this page" lists every section
 * that has an anchor (read from the drawn sections, so it never drifts from the text): above the text on a phone, a
 * sticky column beside it on a wide screen, where the cards left half the width empty.
 */
function useSectionLinks(root: RefObject<HTMLElement>): JumpLink[] {
  const [links, setLinks] = useState<JumpLink[]>([]);
  useEffect(() => {
    const found = [...(root.current?.querySelectorAll<HTMLElement>("section[data-policy-section][id]") ?? [])]
      .map((s) => ({ id: s.id, title: s.querySelector("h2")?.textContent?.trim() ?? "" }))
      .filter((l) => l.id && l.title);
    setLinks(found);
  }, [root]);
  return links;
}

export function LegalFullTextBody({ doc }: { doc: LegalFullTextDoc }) {
  const { Content } = LEGAL_FULL_TEXT_DOCS[doc];
  useLanguage();
  const textRef = useRef<HTMLDivElement>(null);
  const links = useSectionLinks(textRef);
  return (
    <div className="page-measure mx-auto lg:grid lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-8" data-legal-full-text={doc} id="legal-full-top">
      {links.length > 1 && (
        <nav aria-label={wl("fd.legal.onThisPage", "On this page")} data-legal-jump=""
          className="mb-3 rounded-[20px] border border-border bg-card px-4 py-3 lg:order-2 lg:mb-0 lg:sticky lg:top-24 lg:self-start">
          <h2 className="m-0 text-ds-13 font-sans font-semibold text-foreground">{wl("fd.legal.onThisPage", "On this page")}</h2>
          <ul className="mt-1">
            {links.map((l) => (
              <li key={l.id}>
                <a href={`#${l.id}`} className="flex min-h-11 items-center text-ds-13 font-sans hover:underline" style={{ color: "hsl(var(--bark))" }}>{l.title}</a>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <div ref={textRef} className="min-w-0 lg:order-1">
        <PolicyFullTextContext.Provider value={true}>
          <Content />
        </PolicyFullTextContext.Provider>
        {links.length > 1 && (
          <p className="mt-3">
            <a href="#legal-full-top" data-legal-back-to-top="" className="inline-flex min-h-11 items-center text-ds-13 font-sans font-semibold hover:underline" style={{ color: "hsl(var(--bark))" }}>
              {wl("fd.legal.backToTop", "Back to top")}
            </a>
          </p>
        )}
      </div>
    </div>
  );
}
