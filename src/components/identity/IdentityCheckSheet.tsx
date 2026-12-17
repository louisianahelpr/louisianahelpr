import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { useIdentityCheckStatus } from "@/hooks/useIdentityCheckOn";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Camera, Clock, IdCard, Loader2, ShieldCheck, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction, SheetSecondaryAction } from "@/components/ui/sheet";
import { supabase } from "@/integrations/supabase/client";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { functionErrorBody, functionErrorMessage } from "@/lib/supabaseResult";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { isNativePlatform } from "@/lib/nativeInit";
import { userFacingError } from "@/lib/userFacingError";
import { CONNECTION_TROUBLE_COPY, isNetworkFailure } from "@/lib/networkFailure";
import { report } from "@/lib/errorLogger";
import "@/lib/i18n/enIdentity";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import { idvMissLine } from "./idvMissLine";
import {
  closeIdentityCheck,
  identityReviewIsStale,
  identityView,
  openIdentityCheck,
  readIdentityReviewSince,
  useIdentityCheckSheet,
  type IdentityCheckReason,
  type IdentityView,
} from "@/lib/identityCheck";

/** Why it is asked now: the first sentence of the start view, per entry point (enIdentity "idv.lead.*"). */
const LEAD: Record<IdentityCheckReason, MsgKey> = {
  start: "idv.lead.start",
  post: "idv.lead.post",
  accept: "idv.lead.accept",
  deliver: "idv.lead.deliver",
  general: "idv.lead.general",
};

/** FTU-0745: why this member is asked, per reason (none for the general link). */
const WHY: Partial<Record<IdentityCheckReason, MsgKey>> = {
  post: "idv.why.post",
  start: "idv.why.start",
  accept: "idv.why.start",
  deliver: "idv.why.deliver",
};

type Words = { title: MsgKey; body: MsgKey };
const COPY: Record<Exclude<IdentityView, "start">, Words> = {
  continue: { title: "idv.continue.title", body: "idv.continue.body" },
  checking: { title: "idv.checking.title", body: "idv.checking.body" },
  with_team: { title: "idv.with_team.title", body: "idv.with_team.body" },
  failed: { title: "idv.failed.title", body: "idv.failed.body" },
  verified: { title: "idv.verified.title", body: "idv.verified.body" },
};

/** FTU-0747: done, after a refused offer sent them here; the offer still has to go out. */
const VERIFIED_OFFER: Words = { title: "idv.verified.title", body: "idv.verified.bodyOffer" };

/** FTU-1265: done or still checking, after taking a delivery sent them here: say the next tap, and that it stays open. */
const VERIFIED_DELIVER: Words = { title: "idv.verified.title", body: "idv.verified.bodyDeliver" };
const CHECKING_DELIVER: Words = { title: "idv.checking.title", body: "idv.checking.bodyDeliver" };

/** The reasons carried through Stripe's return_path (verify_reason), so the sheet reopens in their words. */
const RETURN_REASONS: readonly IdentityCheckReason[] = ["post", "deliver"];
const returnReason = (r: string | null | undefined): IdentityCheckReason =>
  (RETURN_REASONS as readonly string[]).includes(r ?? "") ? (r as IdentityCheckReason) : "general";

/** "With our team" for over 48 hours with no decision: lead with a fresh check. */
const STALE_REVIEW: Words = { title: "idv.stale.title", body: "idv.stale.body" };

/** The server will not start a fresh check (Stripe is still on it, or a person has to finish it). */
const REVIEW_ONLY: Words = { title: "idv.reviewOnly.title", body: "idv.reviewOnly.body" };
/** FTU-0746: how often and how long the open sheet re-reads a check Stripe is still processing (3 s, one minute). */
/** The reason stripe-idv-webhook stores when an ID matches a removed account (never shown as a member's reason). */
const ID_BAN_MATCH_REASON = "Identity matched a previously removed account.";
const IDV_POLL_MS = 3_000;
const IDV_POLL_TICKS = 20;

/**
 * THE Identity sheet (spec v2 §3: a bottom sheet on phone, a centred 480px
 * dialog on desktop), mounted once in App. Every entry point opens it through
 * openIdentityCheck(): the job card before On the way, the day-of confirm, a
 * refused offer on Post a job, the accept dialog, a delivery, and the one notice
 * (`/home?verify_id=1`). Never Home or Settings, which only show status (FTU-0766). Stripe sends the member back with `idv=complete`, which
 * reopens it on the honest state the webhook has written.
 */
export function IdentityCheckHost() {
  // The ID check switch (OFF until an admin turns it on, owner 2026-10-30): the
  // sheet draws nothing while it is off.
  // Both switch answers are published by IdentityCheckMount, which is always
  // mounted; this host is fetched only once the sheet has something to show.
  const { on: idOn, settled: idSettled } = useIdentityCheckStatus();
  const { open, reason } = useIdentityCheckSheet();
  const { user, profile, refresh } = useCurrentUser();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  // Audit 12-1 High #2: every word through t(), subscribed so a language switch redraws the sheet.
  const { t } = useLanguage();
  const [loading, setLoading] = useState(false);
  // The server's own answer when it differs from the profile we hold (the
  // manual-review refusal arrives before the profile refetch does).
  const [override, setOverride] = useState<IdentityView | null>(null);
  // When the current manual review began (stale rule), and whether the server
  // has said a fresh check cannot start from here.
  const [reviewSince, setReviewSince] = useState<string | null>(null);
  const [restartOff, setRestartOff] = useState(false);
  /** FTU-0746 / FTU-1458: opened by Stripe's return (?idv=complete); a 'pending' profile then means the webhook is late. */
  const [backFromStripe, setBackFromStripe] = useState(false);
  useEffect(() => {
    if (!open) setBackFromStripe(false);
  }, [open]);

  // Entry by link: the notice (?verify_id=1) and Stripe's return (?idv=complete).
  useEffect(() => {
    const verify = params.get("verify_id") === "1";
    const back = params.get("idv") === "complete";
    if (!verify && !back) return;
    if (!user) return;
    // Wait for the ID check switch's answer before using the link: opened
    // before it, the sheet would refuse and the link would be spent (lh-silent-failure #2).
    if (!idSettled) return;
    const next = new URLSearchParams(params);
    // Owner 2026-11-20: the Declutter reasons (claim, get_paid) are gone; an older link still opens the sheet, in its general words.
    // FTU-0747: a poster sent to Stripe by a refused offer comes back with verify_reason=post (start() below adds it to
    // return_path), so the done view tells them to send the offer again instead of "You're all set".
    // FTU-0760: the hired-Helpr reminders carry verify_reason=start. FTU-1265: a delivery Helpr comes back with
    // verify_reason=deliver too. Anything else reads general.
    const linkReason = params.get("verify_reason");
    const entryReason: IdentityCheckReason = linkReason === "start" ? "start" : returnReason(linkReason);
    next.delete("verify_id");
    next.delete("verify_reason");
    next.delete("idv");
    setParams(next, { replace: true });
    if (back) {
      setBackFromStripe(true);
      void refresh();
    }
    // The switch is published in the effect above; open with its answer
    // directly so the order of the two effects does not matter.
    if (idOn) {
      setIdentityCheckOn(true);
      openIdentityCheck(entryReason);
    }
  }, [params, setParams, user, refresh, idSettled, idOn]);

  // Coming back to the app is when the webhook's answer lands: refetch on open.
  useEffect(() => {
    if (open) {
      setOverride(null);
      setRestartOff(false);
      void refresh();
    }
  }, [open, refresh]);

  // FTU-0746 / FTU-1458: just back from Stripe, 'pending' is a check Stripe already has, not one to finish.
  const view: IdentityView = override ?? (backFromStripe && profile?.idv_status === "pending" ? "checking" : identityView(profile?.idv_status));
  // FTU-0746: while Stripe is checking and the sheet is open, re-read every 3 s for up to a minute, so it turns to
  // done (or with our team) without the member closing and reopening it.
  useEffect(() => {
    if (!open || view !== "checking") return;
    let ticks = 0;
    const timer = setInterval(() => {
      ticks += 1;
      void refresh();
      if (ticks >= IDV_POLL_TICKS) clearInterval(timer);
    }, IDV_POLL_MS);
    return () => clearInterval(timer);
  }, [open, view, refresh]);
  // FTU-0755: our team asked for new photos (admin_idv_request_reupload sets
  // not_started plus the note; it resets idv_attempt_count, so that can't tell).
  const retakeNote = profile?.idv_status === "not_started"
    ? ((profile as { idv_failure_reason?: string | null }).idv_failure_reason ?? "").trim()
    : "";
  const retake = retakeNote.length > 0;
  // The RPC's own words when the admin left no note: not a note to show.
  const retakeShown = retakeNote === "ID document was unclear. Please re-upload." ? "" : retakeNote.replace(/[.\s]+$/, "");
  // FTU-1641: the reason our team gave when it couldn't approve the ID (idv_reject stores it), shown under the title.
  // Not the ban-match line the IDV webhook writes: that account is sent to /account-banned, and it is no reason to show.
  const failNote = profile?.idv_status === "failed"
    ? ((profile as { idv_failure_reason?: string | null }).idv_failure_reason ?? "").trim()
    : "";
  const failShown = failNote && failNote !== ID_BAN_MATCH_REASON ? failNote : "";
  const profileUpdatedAt = (profile as { updated_at?: string | null } | null)?.updated_at ?? null;
  useEffect(() => {
    if (!open || view !== "with_team" || !user?.id) return;
    let live = true;
    void readIdentityReviewSince(user.id, profileUpdatedAt).then((since) => {
      if (live) setReviewSince(since);
    });
    return () => {
      live = false;
    };
  }, [open, view, user?.id, profileUpdatedAt]);

  const canRestart = view === "with_team" && !restartOff;
  const staleReview = canRestart && identityReviewIsStale(reviewSince);
  // FTU-1443: a photo Stripe could not use is a retake, so its line shows and "Try again with Stripe" leads.
  const missKey = canRestart ? idvMissLine((profile as { idv_failure_code?: string | null } | null)?.idv_failure_code) : null;
  const retryLeads = staleReview || missKey !== null;
  const waitLine = canRestart && !staleReview;
  const copy =
    view === "start" ? null
    : view === "with_team" ? (restartOff ? REVIEW_ONLY : staleReview ? STALE_REVIEW : COPY.with_team)
    : view === "verified" && reason === "post" ? VERIFIED_OFFER
    : view === "verified" && reason === "deliver" ? VERIFIED_DELIVER
    : view === "checking" && reason === "deliver" ? CHECKING_DELIVER
    : COPY[view];

  const start = async () => {
    setLoading(true);
    try {
      // FTU-0747: carry the offer reason through Stripe so the return reopens on the offer's words.
      const back = new URLSearchParams(window.location.search);
      back.delete("verify_reason");
      if (returnReason(reason) !== "general") back.set("verify_reason", reason);
      const query = back.toString();
      const returnPath = `${window.location.pathname}${query ? `?${query}` : ""}`;
      const { data, error } = await supabase.functions.invoke("stripe-idv-start", {
        body: { native: isNativePlatform, return_path: returnPath },
      });
      if (error) {
        // Q2316: the request never reached stripe-idv-start (FunctionsFetchError:
        // the 2026-10-21 13:54Z rows came in one batch with "Load failed" on
        // every read). Connection words, and no Sentry report: it is the network, not
        // the ID check. Lead review 11-02: still COUNTED, in error_logs only
        // (localOnly: never Sentry, so no alert-ledger item).
        if (isNetworkFailure(error)) {
          toast.error(CONNECTION_TROUBLE_COPY);
          report(error, {
            severity: "warning",
            localOnly: true,
            tags: { source: "IdentityCheckSheet.startNetworkFailure" },
          });
          return;
        }
        const body = (await functionErrorBody(error)) as { inManualReview?: boolean; rejected?: boolean } | null;
        if (body?.inManualReview === true) {
          setOverride("with_team");
          setRestartOff(true);
          void refresh();
          return;
        }
        if (body?.rejected === true) {
          setOverride("failed");
          void refresh();
          return;
        }
        throw new Error(await functionErrorMessage(error, t("idv.err.startShort")));
      }
      // FTU-0746: Stripe already has this check (the webhook is late): show that, never a second session. No
      // override: the view follows the profile ('pending' reads as checking while backFromStripe), so the 3 s
      // re-read turns it to verified the moment the webhook lands.
      if (data?.processing) {
        setOverride(null);
        setBackFromStripe(true);
        void refresh();
        return;
      }
      if (data?.alreadyVerified) {
        setOverride("verified");
        void refresh();
        return;
      }
      if (!data?.url) throw new Error(t("idv.err.start"));
      // Go first, close after (AwardGateDialog's lesson): on the web the page
      // leaves; in the app Stripe opens over the sheet and we refetch on return.
      await openExternalUrl(data.url, () => {
        void refresh();
        openIdentityCheck(returnReason(reason));
      });
      if (isNativePlatform) closeIdentityCheck();
    } catch (e: unknown) {
      report(e, { severity: "warning", tags: { area: "identity", op: "stripe-idv-start" } });
      toast.error(userFacingError(e, t("idv.err.start")));
    } finally {
      setLoading(false);
    }
  };

  const primary =
    view === "start" ? { label: t("idv.btn.verify"), onClick: start }
    : view === "continue" ? { label: t("idv.btn.continue"), onClick: start }
    : view === "failed" ? { label: t("idv.btn.support"), onClick: () => { closeIdentityCheck(); navigate("/support"); } }
    : { label: view === "verified" ? t("idv.btn.done") : t("idv.btn.gotIt"), onClick: closeIdentityCheck };
  /** A state with nothing to do has ONE labelled way out (it also drops the corner x, popupDismiss.tsx); a state with a step has Not now. */
  const nothingToDo = view === "checking" || (view === "with_team" && !canRestart) || view === "verified";

  if (!idOn) return null;
  return (
    <>
    <Sheet open={open} onOpenChange={(o) => (o ? undefined : closeIdentityCheck())}>
      <SheetContent side="bottom" data-testid="identity-check-sheet" data-view={view}>
        <SheetHero title={view === "start" ? t(retake ? "idv.retakeTitle" : "idv.startTitle") : t(copy!.title)} />
        {view === "start" ? (
          <div className="space-y-4">
            <p className="text-ds-15 text-foreground">
              {retake
                ? t("idv.retakeLead", { note: retakeShown ? `: ${retakeShown}` : "" })
                : <>{t(LEAD[reason])} {t("idv.startTail")}</>}
            </p>
            {!retake && WHY[reason] && <p data-idv-why="" className="text-ds-14 text-muted-foreground">{t(WHY[reason]!)}</p>}
            <ul className="space-y-3" aria-label={t("idv.needAria")}>
              <Step icon={<IdCard className="w-4 h-4" />} text={t("idv.needId")} />
              <Step icon={<Camera className="w-4 h-4" />} text={t("idv.needSelfie")} />
            </ul>
            {/* FTU-0745: who sees the ID, outside the "What you'll need" list (it is not something you need). */}
            {/* FTU-1442: who checks it, who sees the photos, and that nothing is charged (stripe-idv-start skipFeeGate). */}
            <p data-idv-privacy="" data-testid="identity-check-privacy" className="flex items-start gap-2 text-ds-13 text-muted-foreground">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-primary" aria-hidden />
              <span>{t("idv.privacy")}</span>
            </p>
            {!isNativePlatform && <p className="text-ds-13 text-muted-foreground" data-testid="identity-check-web-handoff">{t("idv.webHandoff")}</p>}
            {!isNativePlatform && <p data-idv-desktop-phone="" className="hidden min-[1024px]:block text-ds-13 text-muted-foreground">{t("idv.desktopPhone")}</p>}
          </div>
        ) : (
          <div className="flex items-start gap-3">
            <span className="mt-0.5 shrink-0 w-9 h-9 rounded-full flex items-center justify-center bg-primary/10 text-primary" aria-hidden>
              {view === "verified" ? <ShieldCheck className="w-5 h-5" /> : view === "failed" ? <UserRound className="w-5 h-5" /> : <Clock className="w-5 h-5" />}
            </span>
            <div className="space-y-2">
              <p className="text-ds-15 text-foreground">
                {missKey ? `${t(missKey)} ` : ""}{t(copy!.body)}{waitLine ? ` ${t("idv.with_team.wait")}` : ""}
                {/* FTU-0744: a hired Helpr waiting on a hand review can ask support to look at theirs first. */}
                {view === "with_team" && reason === "start" ? <> {t("idv.with_team.soon")}{" "}<InlineTextButton data-idv-soon-support="" onClick={() => { closeIdentityCheck(); navigate("/support"); }}>{t("idv.btn.support")}</InlineTextButton></> : null}
              </p>
              {view === "failed" && failShown ? (
                <p className="text-ds-15 text-foreground" data-idv-fail-note="">{t("idv.failed.why", { note: failShown })}</p>
              ) : null}
            </div>
          </div>
        )}
        {canRestart && !retryLeads ? (
          // Under 48 h: "with our team" leads, and a fresh check is offered second.
          <SheetFooter className="pt-5">
            <SheetSecondaryAction onClick={start} disabled={loading} data-testid="identity-check-restart">
              {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden />}
              {t("idv.btn.retry")}
            </SheetSecondaryAction>
            <SheetPrimaryAction onClick={closeIdentityCheck} disabled={loading} data-testid="identity-check-primary">
              {t("idv.btn.gotIt")}
            </SheetPrimaryAction>
          </SheetFooter>
        ) : canRestart ? (
          // Stale (over 48 h, no decision), or a photo Stripe could not use (FTU-1443): the fresh check leads.
          <SheetFooter className="pt-5">
            <SheetSecondaryAction onClick={closeIdentityCheck} disabled={loading}>
              {t("idv.btn.notNow")}
            </SheetSecondaryAction>
            <SheetPrimaryAction onClick={start} disabled={loading} data-testid="identity-check-restart">
              {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden />}
              {t("idv.btn.retry")}
            </SheetPrimaryAction>
          </SheetFooter>
        ) : (
        <SheetFooter className="pt-5">
          {/* A state with nothing to do has ONE labelled way out (it also drops
              the corner x, popupDismiss.tsx); a state with a step has Not now. */}
          <SheetSecondaryAction
            onClick={closeIdentityCheck}
            disabled={!nothingToDo && loading}
            data-testid={nothingToDo ? "identity-check-primary" : undefined}
          >
            {nothingToDo ? primary.label : t("idv.btn.notNow")}
          </SheetSecondaryAction>
          {!nothingToDo && (
            <SheetPrimaryAction onClick={primary.onClick} disabled={loading} data-testid="identity-check-primary">
              {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden />}
              {primary.label}
            </SheetPrimaryAction>
          )}
        </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
    </>
  );
}

function Step({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <li className="flex items-center gap-3 text-ds-14 text-foreground">
      <span className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-primary bg-primary/10" aria-hidden>
        {icon}
      </span>
      {text}
    </li>
  );
}
