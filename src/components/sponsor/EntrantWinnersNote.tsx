import { sponsorPage as C } from "@/content/sponsorPage";

/**
 * FTU-1087: under the entrant hero, how real winners are told, and that we never ask a winner for money.
 * Its own file so Sections.tsx stays under the 600-line component threshold (componentSizeRatchet).
 */
export function EntrantWinnersNote() {
  const E = C.entrant;
  return (
    <section className="lh25-winners-note" data-testid="entrant-winners" aria-labelledby="entrant-winners-title">
      <h2 id="entrant-winners-title" className="lh25-winners-title">{E.winners.title}</h2>
      <p>{E.winners.announced}</p>
      <p>{E.winners.contact}</p>
      <a href={C.links.facebookPage} target="_blank" rel="noopener noreferrer" data-testid="entrant-winners-link">{E.winners.link}</a>
    </section>
  );
}
