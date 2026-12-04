import { giftGuides as G } from "@/content/giftGuides";
import { InlineTextButton } from "@/components/ui/InlineTextButton";

/**
 * Fix queue 1203 Q4-13 (V-030): a long price-sorted guide (Bluey lists about 300 gifts) gets a row of its price
 * sections at the top, each a tap away, and a "Back to top" at the foot of the list. Every section stays open (owner
 * 11-22): a tap opens the one it jumps to if it was closed, then scrolls to it. The row is sticky (Q4-13 review): it
 * stays pinned under the top bar (no bar on a phone) the whole way down the list, one line that scrolls sideways on a
 * phone, so a reader in the middle of Bluey can jump to another price range without scrolling back up.
 */
export function PriceJumpNav({ slug, sections, onJump }: { slug: string; sections: { id: string; title: string }[]; onJump: (id: string) => void }) {
  if (sections.length < 2) return null;
  return (
    <nav aria-label={G.sectionNavLabel} className="gg-secnav gg-secnav-stick" data-gift-price-jump="">
      <span className="gg-secnav-label" aria-hidden="true">{G.sectionNavLabel}:</span>
      {sections.map((s) => (
        <a key={s.id} href={`/gift-guides/${slug}#${s.id}`} className="gg-chip" data-gift-price-jump-link={s.id}
          onClick={(e) => { e.preventDefault(); window.history.replaceState(window.history.state, "", `#${s.id}`); onJump(s.id); }}>{s.title}</a>
      ))}
    </nav>
  );
}

/** The foot of a long guide: back up to the top of the page. */
export function BackToTop() {
  return (
    <p className="gg-to-top">
      <InlineTextButton data-gift-back-to-top="" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>{G.backToTop}</InlineTextButton>
    </p>
  );
}
