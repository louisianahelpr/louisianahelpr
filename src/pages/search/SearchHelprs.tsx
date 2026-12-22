import { Link } from "react-router-dom";
import UserAvatar from "@/components/UserAvatar";
import type { DirectoryHelpr } from "@/pages/helprs/findHelprsModel";
import { skillChipLabel, skillWords, type JobCategory } from "@/lib/jobCategories";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enSearch";
import { t } from "@/lib/i18n/language";
import { useAgeGate } from "@/hooks/useAgeGate";

const LINK_CLASS = "font-semibold underline underline-offset-2";
const LINK_STYLE = { color: "hsl(var(--bark))" } as const;

/**
 * V-089 + FTU-0193 / FTU-1683 / FTU-0044 (fix queue 12-03): under the box, whenever words are typed, one quiet line
 * says where the results come from and gives someone who wants the work done the two ways to hire: post a job, or
 * find a Helpr who does it. It shows with the words (no read waits on it), so nothing below moves when results land.
 */
export function SearchHireLine({ helprsHref }: { helprsHref: string }) {
  // Q1586(c): under 18, Post a job is greyed and a tap says why instead of opening the form.
  const { underAge, explain, gatedProps } = useAgeGate();
  return (
    <p className="font-sans text-ds-13 text-muted-foreground px-1" data-search-hire-line="">
      {t("srch.where")} {t("srch.hireLead")}{" "}
      <Link to="/post-job" className={LINK_CLASS} style={LINK_STYLE} data-search-hire-post=""
        onClick={(e) => { if (underAge) { e.preventDefault(); explain("post"); } }} {...gatedProps("post")}>{t("srch.postJob")}</Link>
      {" "}{t("srch.or")}{" "}
      <Link to={helprsHref} className={LINK_CLASS} style={LINK_STYLE} data-search-hire-helprs="">{t("srch.findHelprLower")}</Link>.
    </p>
  );
}

/** A Helpr's photo in the row's 44px square (their initial when they have none). */
export function HelprThumb({ helpr, name, className }: { helpr: DirectoryHelpr; name: string; className: string }) {
  return (
    <span className={`${className} overflow-hidden`} aria-hidden>
      <UserAvatar userId={helpr.user_id} src={helpr.avatar_url} name={name} pixelSize={44} aria-hidden className="h-full w-full" />
    </span>
  );
}

/** FTU-0193: the way on to every Helpr with the skill, on Find a Helpr. */
export function SearchHelprsSeeAll({ category, href }: { category: JobCategory | null; href: string }) {
  const skill = category ? wordInLang(`jc.${category}`, skillWords(skillChipLabel(category))) : "";
  return (
    <Link to={href} data-search-helprs-all="" className="block px-4 font-sans font-semibold text-ds-13 min-h-[44px] leading-[44px]" style={LINK_STYLE}>
      {skill ? t("srch.helprsSeeAll", { skill: skill.toLowerCase() }) : t("srch.findHelpr")}
    </Link>
  );
}
