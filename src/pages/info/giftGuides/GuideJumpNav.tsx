import { giftGuides as G } from "@/content/giftGuides";

/**
 * Fix queue 1203 Q4-13 (V-030): a long price-sorted main guide (Her, Him, Kids) gets a row of its price sections at
 * the top, each a tap away ("Back to top" is LazyGuideBackToTop, shared with the themed guides). Never on a themed guide
 * (Bluey, Monster Jam ...): the owner had that row taken off them on 11-24 for the Filter (giftGuideThemeLayout1124). Every
 * section stays open (owner 11-22): a tap opens the one it jumps to if it was closed, then scrolls to it. The row is
 * sticky (Q4-13 review): it stays pinned under the top bar (no bar on a phone) the whole way down the list, one line
 * that scrolls sideways on a phone, so a reader in the middle of Bluey can jump to another price range without
 * scrolling back up.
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

