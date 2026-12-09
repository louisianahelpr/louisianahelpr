/**
 * V-154 (first-time audit 12-03, review of Q3-17): a town/service pair with no Helprs yet showed only a heading, text
 * cards and links. The top of the page now shows one real photo: the landing's finished job (LandingProof.tsx,
 * /landing/new-iberia-yard.jpg, the owner's own picture of job 7c6deb77), with the landing's own words and alt text in
 * English and Spanish (enLanding / esLanding landing.proof.*), so it goes stale with the landing's card and the same
 * staleness watch covers both (PROOF_RECORDED_AT). Lazy, with its size set, so it never holds up the first paint.
 */
import { wordInLang as w } from "@/lib/i18n/inLang";

export function TownPhoto() {
  return (
    <figure className="flex items-center gap-3 rounded-2xl liquid-glass p-3" data-town-photo="">
      <img
        loading="lazy"
        decoding="async"
        src="/landing/new-iberia-yard.jpg"
        alt={w("landing.proof.photoAlt", "A freshly mowed yard in New Iberia")}
        width={72}
        height={72}
        className="h-[72px] w-[72px] shrink-0 rounded-xl object-cover"
      />
      <figcaption className="flex min-w-0 flex-col gap-0.5">
        <span className="text-ds-13 font-semibold text-muted-foreground">{w("landing.proof.doneOn", "Done on Helpr · Oct 2026")}</span>
        <span className="text-ds-15 font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>{w("landing.proof.yards", "Mowed 2 yards in New Iberia")}</span>
      </figcaption>
    </figure>
  );
}
