import { Link } from "react-router-dom";
import FaqRow from "@/components/marketing/FaqRow";
import { useGuestSpanish } from "./useGuestSpanish";
import { LANDING_FAQ } from "./landingFaq";

/**
 * FTU-0047 (first-time audit 12-03): the newcomer questions were only in the page's hidden FAQPage markup, so a
 * visitor never saw the answers. They are a visible block now, from the same list (landingFaq.ts), between How it
 * works and the join block. HSU-20: the same left edge as every section (max-w-6xl, the text max-w-3xl in it), and room
 * under the last link, which touched the dark band. Its own chunk (Index.tsx loads it lazily), so the landing's first paint does not grow.
 */
export default function LandingQuestions() {
  const es = useGuestSpanish();
  const w = (key: string, english: string) => es?.[key] ?? english;
  return (
    <section id="questions" aria-labelledby="landing-questions-heading" data-testid="landing-questions" className="px-5 sm:px-8 lg:px-12 pt-16 sm:pt-20 lg:pt-24 pb-12 sm:pb-14 lg:pb-16 scroll-mt-24">
      <div className="mx-auto w-full max-w-6xl">
      <div className="max-w-3xl flex flex-col gap-4">
        <h2 id="landing-questions-heading" className="font-display landing-serif text-balance landing-h2" style={{ color: "var(--lp-ink)" }}>
          {w("landing.faq.title", "Questions")}
        </h2>
        <div>
          {LANDING_FAQ.map((f) => (
            <FaqRow key={f.qKey} q={w(f.qKey, f.q)} a={w(f.aKey, f.a)} />
          ))}
        </div>
        <p className="text-ds-15" style={{ color: "var(--lp-body)" }}>
          <Link to="/help" className="underline underline-offset-2 font-semibold inline-flex min-h-11 items-center" style={{ color: "var(--lp-ink)" }} data-testid="landing-questions-help">
            {w("landing.faq.more", "More answers in the Help center")}
          </Link>
        </p>
      </div>
      </div>
    </section>
  );
}
