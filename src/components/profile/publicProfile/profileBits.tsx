/**
 * Small pieces of /u/:handle (src/pages/u/PublicProfilePage.tsx), moved out so the page stays under the component size
 * line (componentSizeRatchet) while Fix queue 1203 Q3-09 adds its lines. Unchanged behaviour.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { MessageSquare, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { wordInLang } from "@/lib/i18n/inLang";
import { JOB_CATEGORY_VALUES, jobCategoryLabel, skillChipLabel, skillWords } from "@/lib/jobCategories";
import type { PublicDeclutter } from "@/lib/profileLink/api";

/** F067: the support account's one action: the support form (a person reads every message). Profiles have no Message button. */
export function MessageSupportButton() {
  return (
    <div className="mt-4 max-lg:contents" data-testid="pp-message-support">
      <Button asChild size="phoneSm" className="btn-grad-primary w-full rounded-full max-lg:order-1 max-lg:w-auto max-lg:flex-1">
        <Link to="/support?topic=message"><MessageSquare className="mr-2 h-4 w-4" aria-hidden />{wordInLang("pub.pp.messageSupport", "Message support")}</Link>
      </Button>
    </div>
  );
}

/** The skills line is free text ("Yard work, Handyman"); each comma-separated part is a chip. */
export function skillChips(skills: string | null | undefined): string[] {
  return [...new Set((skills ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean))].slice(0, 20);
}

/** PRO-23: a kind of work in the reader's language (the jobs' own jc.* words). */
export const kindWord = (category: string): string => wordInLang(`jc.${category}`, jobCategoryLabel(category));

/** PRO-23: a saved skill in the reader's language when it is one of the app's own; a skill they typed stays as typed. */
export function skillWord(saved: string): string {
  const known = JOB_CATEGORY_VALUES.find((c) => skillChipLabel(c).toLowerCase() === saved.toLowerCase());
  return known ? wordInLang(`jc.${known}`, skillWords(saved)) : skillWords(saved);
}

/** "1 job done" / "212 jobs done", in the reader's language. */
export const jobsDoneWords = (n: number): string =>
  n === 1 ? wordInLang("pub.helprs.done1", "1 job done") : wordInLang("pub.helprs.doneN", `${n} jobs done`, { n });

/** One tab's part of the page: hidden on a phone while another tab shows; empty (an async part with nothing) takes no gap. */
export function Pane({ hidden, children }: { hidden: string; children: ReactNode }) {
  return <div className={`empty:hidden ${hidden}`}>{children}</div>;
}

/** Fix queue 1203 V-176: the one line under a section's heading that says what the section is. */
export function SectionSub({ text }: { text: string }) {
  return <p className="-mt-2 mb-3 text-ds-14 text-muted-foreground" data-pp-section-sub="">{text}</p>;
}

/** The server's stand-in name for a member with no public name (member_display_name's fallback), or no name at all. */
export function isUnnamedProfile(name: string | null | undefined): boolean {
  const n = (name ?? "").trim();
  return n === "" || /^a neighbor$/i.test(n);
}

/**
 * Fix queue 1203 FTU-0196: a Declutter buyer who tapped the seller (?from=declutter) sees, at the top of For sale, how
 * the member does as a seller: stars and count from buyers, and how many they sold. A seller with none says so.
 */
export function DeclutterSellerLine({ d }: { d: PublicDeclutter | undefined }) {
  // buyer_total/buyer_avg are reviews WRITTEN BY buyers (reviewer_side 'buyer'), so about this member as a seller.
  const total = d?.buyer_total ?? 0;
  const avg = d?.buyer_avg ?? null;
  const sold = d?.sold ?? 0;
  const rated = total > 0 && avg != null;
  const parts: string[] = [];
  if (rated) parts.push(Number(avg).toFixed(1), total === 1 ? wordInLang("pub.pp.sellerRev1", "1 review from buyers") : wordInLang("pub.pp.sellerRevN", `${total} reviews from buyers`, { n: total }));
  if (sold > 0) parts.push(wordInLang("pub.pp.dcSold", `${sold} sold`, { n: sold }));
  return (
    <p className="mb-3 flex flex-wrap items-center gap-x-1.5 text-ds-14 text-foreground" data-pp-seller-line="">
      <span className="font-semibold">{wordInLang("pub.pp.sellerAs", "As a seller:")}</span>
      {rated && <Star className="h-3.5 w-3.5 fill-primary text-primary" aria-hidden />}
      <span>{parts.length > 0 ? parts.join(" · ") : wordInLang("pub.pp.sellerNew", "new here, no reviews from buyers yet")}</span>
    </p>
  );
}

/** Fix queue 1203 V-181: a bio that asks people to reach out, call, text or message (English or Spanish). */
const REACH_OUT = /\b(reach out|contact|message|text me|call me|dm me|get in touch|hit me up|let me know)\b|cont[aá]ct|escr[ií]b|ll[aá]m|mensaje/i;
export function bioInvitesContact(bio: string | null | undefined): boolean {
  return REACH_OUT.test(bio ?? "");
}

/**
 * Fix queue 1203 V-181: profiles have no Message button (owner: "only the poster can message"; F067). When the bio
 * invites people to reach out, one line under it says how: send a job offer with Hire me, then message about the job
 * (a pending offeree and the poster can message both ways, can_send_message_to_in_job).
 */
export function BioReachLine({ first }: { first: string }) {
  return (
    <p className="mt-2 text-left text-ds-14 text-muted-foreground" data-pp-bio-reach="">
      {wordInLang("pub.pp.bioReach", `To reach ${first}, tap Hire me and send a job offer. Once it’s sent, you can message each other about the job.`, { first })}
    </p>
  );
}

/** Fix queue 1203 V-172: under someone else's posted jobs, what the pay figure is (the Jobs list's number) and a fees link. */
export function JobsFeeNote() {
  return (
    <p className="mt-3 text-ds-14 text-muted-foreground" data-pp-jobs-fee-note="">
      {wordInLang("pub.pp.jobsFeeNote", "Pay shown is what you’d take home, the same as on the Jobs list.")}{" "}
      <Link to="/fees" className="font-semibold text-foreground underline">{wordInLang("pub.pp.feesLink", "What are the fees?")}</Link>
    </p>
  );
}
