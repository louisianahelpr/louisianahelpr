/**
 * /25days pieces kept out of Sections.tsx (it sits at the component size line).
 * - EntrantAbout, FTU-1085 (+ FTU-1467, FTU-1685; audit 12-3): the page most giveaway visitors see first never said what
 *   Louisiana Helpr is or linked into the app. One short section with three ways in and a Join button.
 * - EntrantThanks, FTU-1092 (audit 12-3): once the last day has closed (countdown phase "over") the hero stops asking
 *   people to enter and says thank you, with the winners on Facebook.
 */
import { Link } from "react-router-dom";
import { sponsorPage as C } from "@/content/sponsorPage";
import { StarRule } from "./Decor";
import { HeadlineMain } from "./Sections";

export function EntrantAbout() {
  const A = C.entrant.about;
  return (
    <section className="lh25-section" aria-labelledby="lh25-entrant-about" data-testid="entrant-about">
      <div className="lh25-section-title">
        <h2 id="lh25-entrant-about">{A.title}</h2>
        <StarRule className="lh25-title-rule" />
      </div>
      <p className="lh25-lede">{A.body}</p>
      <div className="lh25-grid3">
        {A.cards.map((c) => (
          <Link key={c.href} to={c.href} className="lh25-card lh25-card-link-wrap" data-entrant-about-card={c.href}>
            <h3>{c.title}</h3>
            <p>{c.body}</p>
            <span className="lh25-card-link">{A.cardLink}</span>
          </Link>
        ))}
      </div>
      <div className="lh25-btn-row">
        <Link to="/browse" className="lh25-btn lh25-btn-outline" data-entrant-look-around="">{A.lookAround}</Link>
        <Link to="/signup" className="lh25-btn lh25-btn-primary" data-entrant-join="">{A.join}</Link>
      </div>
    </section>
  );
}

export function EntrantThanks() {
  const O = C.entrant.over;
  return (
    <header className="lh25-hero" data-testid="entrant-thanks">
      <div className="lh25-hero-inner">
        <Link to="/" className="mx-auto block w-fit" data-lh25-logo-home="">
          <img className="lh25-logo" src="/helpr-logo-transparent-192.png" width={84} height={84} alt="Louisiana Helpr" />
        </Link>
        {/* PUB-10 (audit 12-27): the page never said which giveaway is over; the big title is the /sponsor hero's. */}
        <h1 className="lh25-h1">
          <span className="lh25-h1-lead">{O.title}</span>
          <StarRule className="lh25-h1-rule" />
          <HeadlineMain text={C.hero.headline} />
        </h1>
        <p className="lh25-subhead">{O.body}</p>
        <div className="lh25-hero-ctas">
          <a className="lh25-btn lh25-btn-primary" href={C.links.facebookPage} target="_blank" rel="noopener noreferrer" data-testid="giveaway-winners">{O.winners}</a>
        </div>
      </div>
    </header>
  );
}
