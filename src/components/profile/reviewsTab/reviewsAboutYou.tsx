import { lazy, Suspense, useState } from "react";
import { ToggleChip } from "@/components/ui/ToggleChip";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { useFeatureStatus } from "@/hooks/useFeature";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { ReviewStars } from "@/components/profile/reviewCard";
import { Button } from "@/components/ui/button";
import { formatTimestamp } from "@/lib/format";
import { reviewTagLabel } from "@/lib/declutter/reviewTags";
import { splitReviewTags } from "@/lib/reviewTags";
import type { ProfileReview } from "@/hooks/useProfileTabData";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { wordInLang } from "@/lib/i18n/inLang";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { fetchShopReviewsAboutMe, type ShopReviewAboutMe } from "@/lib/shops/reviews";

const ReportDialog = lazy(() => import("@/components/ReportDialog"));

/**
 * Board 179, "Reviews about you": ONE list of every review about this member,
 * jobs and Declutter, with a filter chip per side that has any (All · N, Jobs
 * you did · N, Jobs you posted · N, Things you sold · N, Things you bought · N;
 * the board's "As a Helpr" wording names a role, so it is said by what was done).
 *
 * Declutter reviews come from declutter_visible_reviews, which applies the
 * blind rule server-side (shown once both sides reviewed, or 14 days after the
 * handover) and never returns the reviewer or the order, so a Declutter row
 * says "A buyer" / "A seller", never a name. Read only while the 'declutter'
 * switch is on for this member. Job reviewers are "First L." (formatName in
 * useProfileReviews; owner rule 2026-10-21).
 * A3-75 (audit 11-01): a Declutter row has Report (ReportDialog, 'declutter_review'): a member hit with an unfair or
 * abusive Declutter review reaches admin from it (owner rule: admin acts only on a report).
 * SHO-415 (fix queue 12-03): a shop's review of the member as a buyer joins the list (shops_reviews_about_me,
 * 20261206172427: public ones only, the shop's name, never the owner's). Read only while 'shops' is on for this member.
 * It has Report too ('shop_review'; the report trigger takes a review the reporter is the reviewee of).
 */
interface DeclutterReviewAboutYou {
  id: string;
  reviewer_side: string;
  stars: number;
  comment: string | null;
  created_at: string;
  tags: string[] | null;
  /** FTUD-281: this member's one public reply, null when none yet. */
  response_text?: string | null;
}

/** The signed-in member's own Declutter reviews (You › Reviews about you). */
export function useDeclutterReviewsAboutYou() {
  const userId = useCurrentUser().user?.id;
  const declutter = useFeatureStatus("declutter");
  return useQuery({
    queryKey: ["declutter", "reviews-about-you", userId],
    enabled: !!userId && declutter.on,
    staleTime: 60_000,
    queryFn: async () =>
      (unwrap(await supabase.rpc("declutter_visible_reviews", { p_user_id: userId! })) ?? []) as DeclutterReviewAboutYou[],
  });
}

/** SHO-415: a shop's review of the member, who bought from it (shops_reviews_about_me). */
type ShopReviewAboutYou = ShopReviewAboutMe;

/** The signed-in member's reviews from shops they bought from (You › Reviews about you). */
export function useShopReviewsAboutYou() {
  const userId = useCurrentUser().user?.id;
  const shops = useFeatureStatus("shops");
  return useQuery({
    queryKey: ["shops", "reviews-about-you", userId],
    enabled: !!userId && shops.on,
    staleTime: 60_000,
    queryFn: fetchShopReviewsAboutMe,
  });
}

type AboutYouSide = "helpr" | "poster" | "seller" | "buyer";

interface AboutYouRow {
  key: string;
  side: AboutYouSide | null;
  rating: number;
  text: string | null;
  createdAt: string;
  /** Who wrote it: "Kyle M." (job), "A buyer" / "A seller" (Declutter, never named). */
  name: string;
  /** "hired you", "bought from you"...; null when the side is unknown. */
  relation: string | null;
  /** The job's title (job rows only). */
  about: string | null;
  tags: string[];
  /** The Declutter review's id, for Report (job rows: none). */
  declutterReviewId?: string;
  /** SHO-415: the shop review's id, for Report ('shop_review'). */
  shopReviewId?: string;
  /** JOB-375: the job review's id, for Report ('review') and Reply (respond_to_review). Declutter rows: none. */
  jobReviewId?: string;
  /** The member's public reply to a job review (or, FTUD-281, a Declutter review), if any. */
  responseText?: string | null;
}

const RELATION: Record<AboutYouSide, string> = {
  helpr: "hired you",
  poster: "worked for you",
  seller: "bought from you",
  buyer: "sold to you",
};

/** "Kyle M. · hired you": the row's who line as text. */
export const whoLine = (r: Pick<AboutYouRow, "name" | "relation">) => (r.relation ? `${r.name} · ${r.relation}` : r.name);

/** A job review as the tab gets it: id and reply ride along when the read had them (JOB-375), never required. */
export type JobReviewAboutYou = Omit<ProfileReview, "id" | "responseText"> & Partial<Pick<ProfileReview, "id" | "responseText">>;

/** Job, Declutter and Shops reviews as one list, newest first. */
export function aboutYouRows(jobs: JobReviewAboutYou[], declutter: DeclutterReviewAboutYou[], shops: ShopReviewAboutYou[] = []): AboutYouRow[] {
  const rows: AboutYouRow[] = [
    // FTU-0448: a job review's one-tap tags show as chips, like a Declutter row's, not as quoted prose. The name starts
    // the row, so "a neighbor" is capitalized; an unknown job ("a job") shows no about line.
    ...jobs.map((r) => {
      const { prose, tags } = splitReviewTags(r.feedback);
      return {
        key: `job-${r.created_at}-${r.reviewerName}`,
        side: r.side,
        rating: r.rating,
        text: prose,
        createdAt: r.created_at,
        name: r.reviewerName === "a neighbor" ? "A neighbor" : r.reviewerName,
        relation: r.side ? RELATION[r.side] : null,
        about: r.jobTitle && r.jobTitle !== "a job" ? r.jobTitle : null,
        tags: [...new Set(tags)],
        jobReviewId: r.id,
        responseText: r.responseText,
      };
    }),
    ...declutter.map((r) => {
      // reviewer_side 'buyer' = a buyer reviewed this member, who sold.
      const side: AboutYouSide | null = r.reviewer_side === "buyer" ? "seller" : r.reviewer_side === "seller" ? "buyer" : null;
      return {
        key: `declutter-${r.id}`,
        side,
        rating: r.stars,
        text: r.comment,
        createdAt: r.created_at,
        name: side === "seller" ? "A buyer" : side === "buyer" ? "A seller" : "A neighbor",
        relation: side ? RELATION[side] : null,
        about: null,
        tags: [...new Set(r.tags ?? [])].map(reviewTagLabel).filter((t): t is string => !!t),
        declutterReviewId: r.id,
        responseText: r.response_text ?? null,
      };
    }),
    // SHO-415: the shop reviewed this member as its buyer ("Bayou Bakes · sold to you", under Things you bought).
    ...shops.map((r) => ({
      key: `shop-${r.id}`,
      side: "buyer" as const,
      rating: r.stars,
      text: r.comment,
      createdAt: r.created_at,
      name: r.shop_name,
      relation: RELATION.buyer,
      about: wordInLang("jdn.shopsOrder", "A Shops order"),
      tags: [],
      shopReviewId: r.id,
    })),
  ];
  return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

// By what the member DID, never a role held as an identity (roleNeutralCopy).
const CHIP_LABEL: Record<AboutYouSide, string> = {
  helpr: "Jobs you did",
  poster: "Jobs you posted",
  seller: "Things you sold",
  buyer: "Things you bought",
};

export type AboutYouFilter = "all" | AboutYouSide;

/** The chips: All, then each side that has at least one review (a side with none is not offered). */
export function aboutYouChips(rows: AboutYouRow[]): { value: AboutYouFilter; label: string; count: number }[] {
  const sides: AboutYouSide[] = ["helpr", "poster", "seller", "buyer"];
  return [
    { value: "all" as const, label: "All", count: rows.length },
    ...sides.map((s) => ({ value: s, label: CHIP_LABEL[s], count: rows.filter((r) => r.side === s).length })).filter((c) => c.count > 0),
  ];
}

export function AboutYouChips({
  rows,
  value,
  onChange,
}: {
  rows: AboutYouRow[];
  value: AboutYouFilter;
  onChange: (v: AboutYouFilter) => void;
}) {
  const chips = aboutYouChips(rows);
  if (chips.length < 3) return null; // All plus one side says nothing a filter could narrow.
  return (
    <div role="group" aria-label="Filter reviews" className="min-w-0 flex gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none]">
      {chips.map((c) => {
        const on = c.value === value;
        return (
          <ToggleChip
            key={c.value}
            pressed={on}
            data-review-filter={c.value}
            onClick={() => onChange(c.value)}
          >
            {c.label} · {c.count}
          </ToggleChip>
        );
      })}
    </div>
  );
}

/**
 * JOB-375 / FTU-0429 (audit 12-03): a job review about you can be answered in public (respond_to_review, the same
 * RPC and 500-character limit as the public profile's ReviewsSection) right here, where a member reads it.
 */
function JobReviewReply({ reviewId, initial }: { reviewId: string; initial: string | null }) {
  const [reply, setReply] = useState<string | null>(initial && initial.trim() ? initial : null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const text = draft.trim();
    if (!text) return;
    setSaving(true);
    try {
      const { error } = await supabase.rpc("respond_to_review", { _review_id: reviewId, _response_text: text });
      if (error) {
        toast.error(wordInLang("jdn.replyFailed", "Couldn't save your reply. Try again?"));
        return;
      }
      setReply(text);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-2">
      {reply && !editing && (
        <div className="pt-2 border-t border-[hsl(var(--bark)/0.10)]" data-review-reply="">
          <p className="font-sans font-semibold text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>{wordInLang("jdn.yourReply", "Your reply")}</p>
          <p className="font-sans text-ds-13 leading-relaxed" style={{ color: "hsl(var(--ink-deep))" }}>{reply}</p>
        </div>
      )}
      {editing ? (
        <div className="space-y-2">
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label={wordInLang("jdn.replyAria", "Write a public reply")}
            maxLength={500}
            rows={3}
            className="w-full text-ds-13 font-sans resize-none"
          />
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              {wordInLang("jdn.cancel", "Cancel")}
            </Button>
            <Button type="button" size="sm" onClick={save} disabled={saving || draft.trim().length === 0}>
              {saving ? wordInLang("jdn.saving", "Saving…") : wordInLang("jdn.save", "Save")}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="px-0 font-sans text-ds-13 font-semibold"
          style={{ color: "hsl(var(--bark))" }}
          onClick={() => { setDraft(reply ?? ""); setEditing(true); }}
          data-review-reply-button=""
        >
          {reply ? wordInLang("jdn.editReply", "Edit reply") : wordInLang("jdn.reply", "Reply")}
        </Button>
      )}
    </div>
  );
}

/**
 * FTUD-281 (Declutter first-time-user audit 12-11): a Declutter review about you can be answered once, in public
 * (declutter_reply_to_review, 1 to 500 characters; the server refuses a second reply). Once sent it shows, not editable.
 */
function DeclutterReviewReply({ reviewId, initial }: { reviewId: string; initial: string | null }) {
  const [reply, setReply] = useState<string | null>(initial && initial.trim() ? initial : null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const text = draft.trim();
    if (!text) return;
    setSaving(true);
    try {
      const { error } = await supabase.rpc("declutter_reply_to_review", { p_review_id: reviewId, p_reply: text });
      if (error) {
        const already = /already_replied/.test(error.message ?? "");
        toast.error(already ? wordInLang("dcr.replyAlready", "You already replied to this review.")
          : rpcErrorMessage("declutter_reply_to_review", error) ?? wordInLang("jdn.replyFailed", "Couldn't save your reply. Try again?"));
        return;
      }
      setReply(text);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };
  if (reply) {
    return (
      <div className="pt-2 border-t border-[hsl(var(--bark)/0.10)]" data-review-reply="declutter">
        <p className="font-sans font-semibold text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>{wordInLang("jdn.yourReply", "Your reply")}</p>
        <p className="font-sans text-ds-13 leading-relaxed [overflow-wrap:anywhere]" style={{ color: "hsl(var(--ink-deep))" }}>{reply}</p>
      </div>
    );
  }
  return editing ? (
    <div className="space-y-2">
      <p className="font-sans text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-review-reply-once="">
        {wordInLang("dcr.replyOnceNote", "You can reply once, in public. It shows under the review and can't be changed.")}
      </p>
      <Textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        aria-label={wordInLang("jdn.replyAria", "Write a public reply")}
        maxLength={500}
        rows={3}
        className="w-full text-ds-13 font-sans resize-none"
      />
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
          {wordInLang("jdn.cancel", "Cancel")}
        </Button>
        <Button type="button" size="sm" onClick={save} disabled={saving || draft.trim().length === 0}>
          {saving ? wordInLang("jdn.saving", "Saving…") : wordInLang("jdn.save", "Save")}
        </Button>
      </div>
    </div>
  ) : (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="px-0 font-sans text-ds-13 font-semibold"
      style={{ color: "hsl(var(--bark))" }}
      onClick={() => { setDraft(""); setEditing(true); }}
      data-review-reply-button="declutter"
    >
      {wordInLang("jdn.reply", "Reply")}
    </Button>
  );
}

export function AboutYouRowCard({ row }: { row: AboutYouRow }) {
  const [reporting, setReporting] = useState(false);
  return (
    <div data-review-row={row.key.startsWith("declutter-") ? "declutter" : row.shopReviewId ? "shop" : ""} className="rounded-ds-md liquid-glass p-card space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        {/* The name never breaks (whitespace-nowrap); the relation may wrap after it. */}
        <span data-review-who="" className="min-w-0 font-sans font-bold text-ds-13" style={{ color: "hsl(var(--ink-deep))" }}>
          <span className="whitespace-nowrap">{row.name}</span>
          {row.relation && <span className="font-semibold"> · {row.relation}</span>}
        </span>
        <span className="shrink-0 font-sans text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {formatTimestamp(row.createdAt)}
        </span>
      </div>
      <ReviewStars rating={row.rating} />
      {row.text && (
        <p className="font-sans leading-relaxed text-ds-15" style={{ color: "hsl(var(--ink-deep))" }}>
          &ldquo;{row.text}&rdquo;
        </p>
      )}
      {row.tags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Tags">
          {row.tags.map((t) => (
            <li key={t} data-review-tag="" className="rounded-full px-2.5 py-1 font-sans font-semibold text-ds-12" style={{ background: "hsl(var(--bark) / 0.12)", color: "hsl(var(--bark))" }}>
              {t}
            </li>
          ))}
        </ul>
      )}
      {row.about && (
        <p className="font-sans text-ds-12 [overflow-wrap:anywhere]" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {row.about}
        </p>
      )}
      {row.jobReviewId && (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <JobReviewReply reviewId={row.jobReviewId} initial={row.responseText ?? null} />
          </div>
          <Button type="button" variant="ghost" size="sm" className="pl-4 pr-0 font-sans text-ds-13 font-normal" style={{ color: "hsl(var(--olivewood) / 0.8)" }} onClick={() => setReporting(true)} data-report="review">
            {wordInLang("jdn.report", "Report")}
          </Button>
        </div>
      )}
      {reporting && row.jobReviewId && (
        <Suspense fallback={null}>
          <ReportDialog open onClose={() => setReporting(false)} reportedType="review" reportedId={row.jobReviewId} />
        </Suspense>
      )}
      {row.declutterReviewId && (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <DeclutterReviewReply reviewId={row.declutterReviewId} initial={row.responseText ?? null} />
          </div>
          <Button type="button" variant="ghost" size="sm" className="pl-4 pr-0 font-sans text-ds-13 font-normal" style={{ color: "hsl(var(--olivewood) / 0.8)" }} onClick={() => setReporting(true)} data-report="declutter_review">
            Report
          </Button>
        </div>
      )}
      {reporting && row.declutterReviewId && (
        <Suspense fallback={null}>
          <ReportDialog open onClose={() => setReporting(false)} reportedType="declutter_review" reportedId={row.declutterReviewId} />
        </Suspense>
      )}
      {row.shopReviewId && (
        <div className="flex justify-end">
          <Button type="button" variant="ghost" size="sm" className="pl-4 pr-0 font-sans text-ds-13 font-normal" style={{ color: "hsl(var(--olivewood) / 0.8)" }} onClick={() => setReporting(true)} data-report="shop_review">
            {wordInLang("jdn.report", "Report")}
          </Button>
        </div>
      )}
      {reporting && row.shopReviewId && (
        <Suspense fallback={null}>
          <ReportDialog open onClose={() => setReporting(false)} reportedType="shop_review" reportedId={row.shopReviewId} />
        </Suspense>
      )}
    </div>
  );
}
