import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogDestructiveAction, DialogPrimaryAction, DialogSecondaryAction, DialogContent, DialogDescription, DialogFooter, DialogHero } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Check, Loader2, X } from "lucide-react";
import { Link, useInRouterContext, useLocation } from "react-router-dom";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { hapticError } from "@/lib/haptics";
import { useDeleteReauth } from "@/components/profile/DeleteAccountReauth";
import { DeleteAccountRefusal } from "@/components/profile/DeleteAccountRefusal";
import { DeleteGiftMoneyNote, DeleteMoneyWarning, holdingLines } from "@/components/profile/DeleteHoldingsNotice";
import type { DeleteRefusal } from "@/lib/deleteRefusal";
import { moneyLostCents, type AccountHoldings } from "@/lib/deleteHoldings";
import { useLanguage } from "@/lib/i18n/language";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useDataExport } from "@/hooks/useDataExport";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enScreens"; // registers the screen words t() reads here

interface DeleteAccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deleteStep: 1 | 2;
  setDeleteStep: (step: 1 | 2) => void;
  deleteConfirmText: string;
  setDeleteConfirmText: (value: string) => void;
  deletingAccount: boolean;
  /** Runs `confirmIdentity` (password or emailed code, A3-I5) and deletes only when it resolves true. */
  onDelete: (confirmIdentity: () => Promise<boolean>) => void;
  /**
   * True once the server has confirmed the account is gone — the dialog swaps
   * to its final panel and refuses to show anything that reads as "not done".
   */
  accountDeleted: boolean;
  /** Sign out and leave. Fired by the final panel's only button. */
  onAcknowledgeDeleted: () => void;
  /** SHO-478: the server's refusal (409), shown inside step 2. FTU-0609: in step 1 too (the read-only check when it
   *  opens), in place of Continue. Optional: null or absent shows nothing. */
  refusal?: DeleteRefusal | null;
  /** FTUD-367: the read-only check found nothing open. Step 1 then opens with "Nothing is open, so you can delete now."
   *  instead of the full rule; absent or false (still checking, or the check failed) keeps the rule. */
  checkClear?: boolean;
  /** SET-01: what the account still holds, from the same check. Money in it must be agreed to before Continue works. */
  holdings?: AccountHoldings | null;
  lossAccepted?: boolean;
  setLossAccepted?: (accepted: boolean) => void;
  /**
   * Extra rows for the "Kept, without your name" column.
   *
   * Exists for /account-banned, the second entry point to this flow. A banned
   * user's deletion keeps one thing nobody else's does — the ban itself,
   * recorded against a hash of their email so it survives the account
   * (20260903014600_ban_survives_self_deletion.sql). The whole argument for
   * RetentionSummary below is that a delete dialog which misdescribes the
   * delete is a trust defect; a suspended user pressing "Delete my account" in the
   * belief that it clears their suspension would be exactly that defect, so
   * the caller that has the context adds the line.
   *
   * Data rather than a `variant` flag: this is copy, and copy belongs to the
   * screen that knows what is true on it.
   */
  extraKeptItems?: string[];
}

// Step 2 asks users to type a confirmation phrase. Short enough that
// thumb-typing on iPhone isn't punishment, long enough that nobody
// hits Delete forever by accident.
const CONFIRM_PHRASE = "DELETE";

/**
 * Board 120, "Before you go": what happens, in the order a person needs it.
 *
 * TRUTH (verified 2026-10-21 against supabase/functions/delete-own-account and
 * _shared/accountPurge.ts `findActiveWork`): the server REFUSES the delete
 * (409) while the member has a job that is accepted, in progress, in revision
 * or disputed, a job whose money is in escrow or payout_pending, a running
 * repeating job, a Declutter cart line waiting or paid, a Helpr task or task
 * payout in flight, or a Shops order in progress. So nothing that is held or
 * still on its way to the member can be lost by deleting. The old callout said
 * "Pending payouts will be forfeited ... Cash out from Earnings first", which
 * no code does: a pending payout blocks the delete instead, and the purge never
 * touches the member's payout account (it cancels only the membership
 * subscription). Board 120's "Coming to you $X · held $Y" banner and "Pause
 * instead" are left out: the first could only ever read $0 here (any held or
 * pending money refuses the delete), and pausing an account does not exist.
 *
 * Keep in sync with LIVE_STATUS_FILTER / findActiveWork. Guard:
 * src/test/deleteAccountCopyMatchesServer.test.ts.
 */
const WHAT_HAPPENS: readonly MsgKey[] = ["deleteAccount.whatOpenWork", "deleteAccount.whatMembership"];

/**
 * FTUD-367 (Declutter first-time-user audit 12-11): step 1 opened with a 40-word rule about jobs for everyone. Now the
 * opener is what is true for this member: a refusal already names the one reason above the list, so the rule is left
 * out; a check that found nothing open says so in one line; only while the check runs (or if it failed) the rule shows.
 */
function whatHappensLines(refused: boolean, checkClear: boolean, holdsSomething: boolean): readonly MsgKey[] {
  if (refused) return ["deleteAccount.whatMembership"];
  // SET-01: with posts, listings or money still there, "Nothing is open" was not true.
  if (checkClear) return [holdsSomething ? "deleteAccount.nothingInProgress" : "deleteAccount.nothingOpen", "deleteAccount.whatMembership"];
  return WHAT_HAPPENS;
}

// Only where Settings is reachable: /account-banned and /complete-profile
// open this dialog too, and ProtectedRoute keeps those members out of
// /profile (lh-money-escrow review, 2026-10-21).
const DOWNLOAD_LINE: MsgKey = "deleteAccount.downloadFirst";

interface WhatHappensProps { lines: readonly MsgKey[]; ending: readonly string[] }

function WhatHappens(props: WhatHappensProps) {
  const inRouter = useInRouterContext();
  return inRouter ? <WhatHappensRouted {...props} /> : <WhatHappensList {...props} />;
}

function WhatHappensRouted(props: WhatHappensProps) {
  const { pathname } = useLocation();
  if (!pathname.startsWith("/profile")) return <WhatHappensList {...props} />;
  return <WhatHappensList {...props} extra={<DownloadFirst />} />;
}

/** Design audit area 09 L12: the download hint is the download itself (the same export as Settings' row), not a pointer to Settings. */
function DownloadFirst() {
  const { t } = useLanguage();
  const { user } = useCurrentUser();
  const { exporting, startExport } = useDataExport(user?.id);
  return (
    <li className="flex items-start gap-2 text-ds-13 leading-snug text-foreground" data-delete-download="">
      <Check aria-hidden="true" className="w-4 h-4 shrink-0 mt-[2px]" style={{ color: "hsl(var(--bark))" }} />
      {/* ERR-14 (audit 12-25): a paragraph, as the break line's link below is: words in a sentence, whose 44px tap area is
          InlineTextButton's own overlay. As a bare <span> the pop-up check counted an 18px button. */}
      <p>
        {t(DOWNLOAD_LINE)}{" "}
        <InlineTextButton type="button" onClick={() => void startExport()} disabled={exporting || !user} aria-busy={exporting} className="font-semibold underline underline-offset-2">
          {exporting ? t("deleteAccount.downloading") : t("deleteAccount.downloadNow")}
        </InlineTextButton>
      </p>
    </li>
  );
}

/**
 * Audit 11-10 F461: a member who only wanted a break had no way out but deleting. From Settings, step 1 ends with
 * the Notifications tab (closing this dialog); off Settings (the same screens DOWNLOAD_LINE skips) nothing.
 */
function TakeABreak({ onGo }: { onGo: () => void }) {
  const inRouter = useInRouterContext();
  return inRouter ? <TakeABreakRouted onGo={onGo} /> : null;
}

function TakeABreakRouted({ onGo }: { onGo: () => void }) {
  const { pathname } = useLocation();
  return pathname.startsWith("/profile") ? <TakeABreakLine onGo={onGo} /> : null;
}

/**
 * FTUD-196 (Declutter first-time-user audit 12-11): "Take a break" only turned off notifications, so a seller who
 * stepped away left their listings up for buyers. With at least one live listing it also offers Away mode (the
 * Selling tab's Tools card, which pauses every listing until a day they pick). A failed read just leaves the hint off.
 */
function useHasLiveListings(userId: string | undefined): boolean {
  const [has, setHas] = useState(false);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void (async () => {
      try {
        const { count, error } = await supabase.from("declutter_items").select("id", { count: "exact", head: true }).eq("seller_id", userId).eq("status", "live");
        if (alive && !error) setHas((count ?? 0) > 0);
      } catch (e) {
        // The Away mode hint is optional: without the count, the break line still offers notifications.
        console.warn("[DeleteAccountDialog] live listings count failed", e);
      }
    })();
    return () => { alive = false; };
  }, [userId]);
  return has;
}

function TakeABreakLine({ onGo }: { onGo: () => void }) {
  const { t } = useLanguage();
  const { user } = useCurrentUser();
  const selling = useHasLiveListings(user?.id);
  return (
    <>
      <p className="text-ds-13 text-foreground" data-delete-take-a-break="">
        {t("deleteAccount.breakLead")}{" "}
        <Link to="/profile?tab=notifications" onClick={onGo} className="font-semibold text-primary underline underline-offset-2">{t("deleteAccount.breakLink")}</Link>
      </p>
      {selling && (
        <p className="text-ds-13 text-foreground" data-delete-away-mode="">
          {t("deleteAccount.awayLead")}{" "}
          <Link to="/declutter?tab=selling" onClick={onGo} className="font-semibold text-primary underline underline-offset-2">{t("deleteAccount.awayLink")}</Link>
        </p>
      )}
    </>
  );
}

function WhatHappensList({ lines, ending, extra }: WhatHappensProps & { extra?: ReactNode }) {
  const { t } = useLanguage();
  return (
    <ul
      className="my-1 space-y-2 rounded-2xl px-4 py-3"
      // Inline, not `bg-card`: the T2 card rule makes every .bg-card border
      // transparent (!important).
      style={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
    >
      {lines.map((line) => (
        <li key={line} className="flex items-start gap-2 text-ds-13 leading-snug text-foreground">
          <Check aria-hidden="true" className="w-4 h-4 shrink-0 mt-[2px]" style={{ color: "hsl(var(--bark))" }} />
          <span>{t(line)}</span>
        </li>
      ))}
      {ending.map((line) => (
        <li key={line} data-delete-ending="" className="flex items-start gap-2 text-ds-13 leading-snug text-foreground">
          <X aria-hidden="true" className="w-4 h-4 shrink-0 mt-[2px]" style={{ color: "hsl(var(--alert-ink))" }} />
          <span>{line}</span>
        </li>
      ))}
      {extra}
    </ul>
  );
}

/**
 * What the deletion actually does — erased on the left, kept on the right.
 *
 * This exists because the dialog used to claim the opposite of the truth. Its
 * one line of consequence copy read "Permanent. Job history, earnings records,
 * and verified credentials will be gone for good", and every clause of that
 * was wrong in a way that mattered:
 *
 *  * Earnings records are NOT gone. `payout_transfers` rows are retained —
 *    they carry statutory financial-reporting weight and a payout ledger with
 *    a hole in it cannot be reconciled. What goes is the NAME on them.
 *  * Job history is only partly gone: jobs that never took a payment are
 *    deleted, jobs that did are kept as financial records with the address and
 *    free text stripped.
 *  * It said nothing at all about the two things a departing user would most
 *    want to know — that their ID document and photo really are destroyed, and
 *    that reviews they WROTE stay on other Helprs' profiles. That second one
 *    is not a detail: a review is part of the reviewee's public record, and
 *    for a Helpr here their rating is their livelihood. Deleting an account
 *    used to silently erase every review its owner had ever written, moving
 *    other people's ratings. It no longer does — and the person clicking
 *    Delete deserves to know that before they click it, not after.
 *
 * Keep this in sync with `purge_user_data()` in
 * 20260901033011_account_deletion_retention_policy.sql and with
 * `_shared/accountPurge.ts`. If the policy changes, this copy changes with it;
 * a delete dialog that misdescribes the delete is a trust defect, not a typo.
 */
function RetentionSummary({ extraKeptItems }: { extraKeptItems?: string[] }) {
  // Kept deliberately terse. The first draft of this copy was accurate but ran
  // 103px past the fold on a 375×812 phone, which put the primary action below
  // the scroll on first paint — measured, not guessed. The dialog does scroll,
  // so nothing was unreachable, but a destructive confirm whose buttons you
  // have to go looking for is a hierarchy defect. Same facts, fewer words.
  const { t } = useLanguage();
  const erased = [
    t("deleteAccount.erasedContact"),
    t("deleteAccount.erasedId"),
    t("deleteAccount.erasedMessages"),
    t("deleteAccount.erasedReviewsAbout"),
    t("deleteAccount.erasedUnusedJobs"),
    // FTU-1427: a seller could not tell what happens to their listings. Declutter items, Wanted posts and the shop
    // all cascade off auth.users (declutter_foundation, declutter_wanted_price_hint, shops_profiles).
    t("deleteAccount.erasedListings"),
    // Referral credit is real spendable value and it does not survive the
    // account, so the person deciding deserves to know before they decide.
    t("deleteAccount.erasedCredit"),
    // purge_user_data closes every gift card the member claimed; what is left on them goes back to the buyers (12-30).
    t("deleteAccount.erasedGiftCards"),
  ];
  const kept = [
    t("deleteAccount.keptPayments"),
    t("deleteAccount.keptReviewsWritten"),
    t("deleteAccount.keptPaidJobs"),
    // FTUD-57: strikes stay tied to an ID fingerprint (20261102032514) and finished sales read "Former member".
    t("deleteAccount.keptStrikes"),
    t("deleteAccount.keptSales"),
    // Caller-supplied, and it leads nothing — the shared three are the same
    // for everybody, and the extra row is the one that only applies here.
    ...(extraKeptItems ?? []),
  ];

  return (
    // Design audit r3 #37: one column at every width, 14 px items and 12 px headings, the same size as the
    // "Open work finishes first" card above (were 11 px lists squeezed into two 210 px columns on desktop).
    <div className="my-1 grid gap-3" data-delete-lists="">
      <div>
        <p
          className="text-ds-12 font-semibold uppercase tracking-wide mb-1.5"
          style={{ color: "hsl(var(--alert-ink))" }}
        >
          {t("deleteAccount.erasedHeading")}
        </p>
        <ul className="space-y-1">
          {erased.map((item) => (
            <li key={item} className="flex items-start gap-2 text-ds-14 leading-snug">
              <X
                aria-hidden="true"
                className="w-3.5 h-3.5 shrink-0 mt-[3px]"
                style={{ color: "hsl(var(--alert-ink))" }}
              />
              <span style={{ color: "hsl(var(--olivewood) / 0.9)" }}>{item}</span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p
          className="text-ds-12 font-semibold uppercase tracking-wide mb-1.5"
          style={{ color: "hsl(var(--olivewood))" }}
        >
          {t("deleteAccount.keptHeading")}
        </p>
        <ul className="space-y-1">
          {kept.map((item) => (
            <li key={item} className="flex items-start gap-2 text-ds-14 leading-snug">
              <Check
                aria-hidden="true"
                className="w-3.5 h-3.5 shrink-0 mt-[3px]"
                style={{ color: "hsl(var(--olivewood))" }}
              />
              <span style={{ color: "hsl(var(--olivewood) / 0.9)" }}>{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function DeleteAccountDialog({
  open,
  onOpenChange,
  deleteStep,
  setDeleteStep,
  deleteConfirmText,
  setDeleteConfirmText,
  deletingAccount,
  onDelete,
  accountDeleted,
  onAcknowledgeDeleted,
  extraKeptItems,
  refusal = null,
  checkClear = false,
  holdings = null,
  lossAccepted = false,
  setLossAccepted,
}: DeleteAccountDialogProps) {
  // Delegate, and nothing else. This used to also run
  // `setDeleteConfirmText(""); setDeleteStep(1)` on every close — harmless
  // while "close" only ever meant "cancelled", but "Delete my account" is wrapped
  // in `DialogPrimitive.Close` by dialog.tsx (every action inside a
  // `role="alertdialog"` is), so a successful delete ALSO fires this. It would
  // rewind the dialog to step 1 while the request was in flight, flashing
  // "Delete Your Helpr Account?" at someone whose account was already gone.
  // `useDeleteAccount.requestDelete()` already resets both on the way in,
  // which is the only moment either needs resetting.
  const handleOpenChange = (o: boolean) => { onOpenChange(o); };
  const { t } = useLanguage();

  /**
   * The confirmation. Deletion is the most irreversible action in the app and
   * it used to end in silence: the handler signed out and dropped the user on
   * the marketing landing page with no message, which is indistinguishable
   * from a session expiring. Measured 2026-09-06 on the real screen — after
   * "Delete Forever" the app navigated to `/` and rendered "Log In / Get
   * Started" with zero toasts fired. Someone who sees nothing happen clicks
   * again, or concludes their data is still there.
   *
   * A toast could not carry this even if one were fired: `applyToastPolicy()`
   * (src/lib/toastPolicy.ts) suppresses every `toast.success` without an
   * action, app-wide. So the confirmation is a panel the user has to dismiss,
   * and dismissing it IS the acknowledgement — the sign-out and the redirect
   * hang off it.
   */
  if (accountDeleted) {
    return (
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent role="alertdialog">
          {/* The shared Hero, not a hand-rolled <h2>. Every popup in the app
              wears one header treatment; this one was drawing its own, which
              popupShellInventory catches precisely so a new dialog cannot
              quietly become the app's 150th slightly-different header. */}
          <DialogHero
            // The check on the title's own line (A3-L9: it sat alone above it).
            title={<span className="inline-flex items-center gap-2"><Check className="w-5 h-5 shrink-0" aria-hidden /> {t("deleteAccount.deletedTitle")}</span>}
          />
          {/* Left-aligned like the title above it (A3-L9: a centred body under a left title). */}
          <div className="space-y-4 py-2" role="status" aria-live="polite">
            <p className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.9)" }}>
              {t("deleteAccount.deletedBody")}
            </p>
            <p className="text-ds-11 font-sans" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {t("deleteAccount.signedOut")}
            </p>
          </div>
          <DialogFooter>
            {/* The panel's only way forward is its commit, so it wears the primary fill, not the grey (A3-L9). */}
            <DialogPrimaryAction onClick={onAcknowledgeDeleted}>{t("deleteAccount.done")}</DialogPrimaryAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  if (deleteStep === 1) {
    const ending = refusal === null ? holdingLines(holdings, t) : [];
    // SET-01: money is only asked about when the delete can go ahead.
    const money = refusal === null && holdings !== null && moneyLostCents(holdings) > 0 ? holdings : null;
    const gifts = refusal === null && holdings !== null && holdings.giftCents > 0 ? holdings : null;
    return (
      <BrandConfirmDialog
        open={open}
        onOpenChange={handleOpenChange}
        title={t("deleteAccount.beforeYouGo")}
        description={t("deleteAccount.whatHappens")}
        // Olive, not alert: Continue deletes nothing. The ONE alert button in
        // the flow (and in the app, spec v2 §9.26) is step 2's delete.
        primaryLabel={t("deleteAccount.continue")}
        // FTU-0609: the read-only check already said no, so there is nothing to continue to.
        primaryHidden={refusal !== null}
        primaryDisabled={money !== null && !lossAccepted}
        primaryTone="bark"
        primaryHaptic="warning"
        onPrimary={(e) => { e.preventDefault(); setDeleteStep(2); }}
        secondaryLabel={t("deleteAccount.cancel")}
      >
        {refusal !== null && <DeleteAccountRefusal refusal={refusal} onLeave={() => handleOpenChange(false)} />}
        {money && <DeleteMoneyWarning holdings={money} accepted={lossAccepted} onAccept={(v) => setLossAccepted?.(v)} onLeave={() => handleOpenChange(false)} />}
        {gifts && <DeleteGiftMoneyNote holdings={gifts} onLeave={() => handleOpenChange(false)} />}
        <WhatHappens lines={whatHappensLines(refusal !== null, checkClear, money !== null || gifts !== null || ending.length > 0)} ending={ending} />
        <RetentionSummary extraKeptItems={extraKeptItems} />
        <TakeABreak onGo={() => handleOpenChange(false)} />
      </BrandConfirmDialog>
    );
  }

  // Step 2 keeps its own shell because it needs inline inputs, which sit
  // outside the BrandConfirmDialog contract. Its own component so the
  // identity check's hooks are not behind the early returns above.
  return (
    <DeleteStepTwo
      open={open}
      onOpenChange={handleOpenChange}
      setDeleteStep={setDeleteStep}
      deleteConfirmText={deleteConfirmText}
      setDeleteConfirmText={setDeleteConfirmText}
      deletingAccount={deletingAccount}
      onDelete={onDelete}
      refusal={refusal}
    />
  );
}

function DeleteStepTwo({
  open,
  onOpenChange,
  setDeleteStep,
  deleteConfirmText,
  setDeleteConfirmText,
  deletingAccount,
  onDelete,
  refusal,
}: Pick<DeleteAccountDialogProps, "open" | "onOpenChange" | "setDeleteStep" | "deleteConfirmText" | "setDeleteConfirmText" | "deletingAccount" | "onDelete" | "refusal">) {
  // Password, or an emailed code for members without one (A3-I5, owner
  // 2026-10-29). The server refuses without it too (recentSignIn.ts).
  const reauth = useDeleteReauth(deletingAccount);
  const { t } = useLanguage();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent role="alertdialog">
        <DialogHero
          title={t("deleteAccount.title")}
        />
        {/* The field used to carry the only instruction — a placeholder that
            vanishes the moment you start typing, with nothing above it saying
            why. `aria-label` covered screen readers; sighted users got a bare
            box under a title. This is the visible instruction that stays put. */}
        <DialogDescription>
          {t("deleteAccount.typeLead")} <span className="font-mono font-semibold">{CONFIRM_PHRASE}</span> {t("deleteAccount.typeTail")}
        </DialogDescription>
        <Input
          autoFocus
          aria-label={t("deleteAccount.typeAria", { phrase: CONFIRM_PHRASE })}
          value={deleteConfirmText}
          onChange={(e) => setDeleteConfirmText(e.target.value)}
          placeholder={CONFIRM_PHRASE}
          className="my-2 h-11 text-center font-mono tracking-wide rounded-ds-md"
          disabled={deletingAccount}
        />
        {reauth.fields}
        {refusal && <DeleteAccountRefusal refusal={refusal} onLeave={() => onOpenChange(false)} />}
        {/* Plain DialogFooter. `sm:flex-col-reverse sm:space-x-0` pinned
            step 2 of this dialog to a full-width stack on desktop while step 1
            — the BrandConfirmDialog directly before it — went to an inline
            right-aligned row, so the buttons jumped layout mid-flow. */}
        <DialogFooter>
          <DialogSecondaryAction
            disabled={deletingAccount}
            onClick={(e) => { e.preventDefault(); setDeleteStep(1); setDeleteConfirmText(""); }}
          >
            {t("deleteAccount.back")}
          </DialogSecondaryAction>
          {/* The shared destructive treatment (the --alert fill), not a
              hand-copied style block: the one alert button in the flow
              (spec v2 §9.26, board 120). preventDefault keeps the dialog
              open (dialog.tsx wraps alertdialog actions in Close), so a
              wrong password or code is said here, under the field. */}
          <DialogDestructiveAction
            disabled={deleteConfirmText !== CONFIRM_PHRASE || !reauth.ready || deletingAccount}
            onClick={(e) => { e.preventDefault(); void hapticError(); onDelete(reauth.confirm); }}
          >
            {deletingAccount ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
            {deletingAccount ? t("deleteAccount.deleting") : t("deleteAccount.deleteMine")}
          </DialogDestructiveAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default DeleteAccountDialog;
