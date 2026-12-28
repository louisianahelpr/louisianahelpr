import { Link } from "react-router-dom";

/**
 * FTU-0048: /about and /about-us sent people to the landing, which said nothing about who runs Helpr; someone
 * checking that this is a real, local company before paying found only the footer's "Helpr LLC". vercel.json now
 * sends both to /#about, this block. No personal name and no street address (owner rules); the town is the footer's.
 *
 * Its own chunk, loaded by TrustAndJoin under the hero, so the landing's first paint does not grow. Like the rest of
 * the landing it draws its own English and takes the visitor's Spanish through `w` (enLanding / esLanding).
 */
export default function AboutSection({ w }: { w: (key: string, english: string) => string }) {
  return (
    <section id="about" aria-labelledby="about-heading" data-testid="landing-about" className="px-5 sm:px-8 lg:px-12 pt-16 sm:pt-20 lg:pt-24 scroll-mt-24">
      <div className="mx-auto w-full max-w-6xl">
      <div className="max-w-3xl flex flex-col gap-4">
        <h2 id="about-heading" className="font-display landing-serif text-balance landing-h2" style={{ color: "var(--lp-ink)" }}>
          {w("landing.about.title", "Who we are")}
        </h2>
        <p className="text-ds-15 sm:text-ds-17 leading-relaxed" style={{ color: "var(--lp-body)" }}>
          {w("landing.about.body", "Louisiana Helpr is a Louisiana company, Helpr LLC, based in Delcambre. We built it so neighbors can find help and work nearby, and buy and sell used things on Declutter, all in one place.")}
        </p>
        <p className="text-ds-15 sm:text-ds-17" style={{ color: "var(--lp-body)" }}>
          {w("landing.about.questions", "Questions?")}{" "}
          <Link to="/support" className="underline underline-offset-2 font-semibold inline-flex min-h-11 items-center" style={{ color: "var(--lp-ink)" }} data-testid="landing-about-support">
            {w("landing.about.contact", "Contact support")}
          </Link>
        </p>
      </div>
      </div>
    </section>
  );
}
