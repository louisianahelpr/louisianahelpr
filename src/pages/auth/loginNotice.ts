import type { OAuthRedirectError } from "@/lib/oauthRedirectError";
import { heldLinkSecret } from "@/lib/linkSecrets";
import { SELL_ONE_PATH } from "@/lib/declutter/sellChooser";
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang } from "@/lib/i18n/language";

/**
 * Reads a one-shot sessionStorage note (another screen left it for Login) and clears it, so a refresh does not repeat
 * the line. Silent by design in the catch: sessionStorage throws in private mode, and the note only decides whether
 * an explanatory line shows; not showing it is the correct degradation, with nothing for anyone to act on.
 */
export function takeOneShotFlag(key: string, value: string): boolean {
  try {
    const hit = sessionStorage.getItem(key) === value;
    if (hit) sessionStorage.removeItem(key);
    return hit;
  } catch {
    // Silent by design: sessionStorage throws in private mode, and this note only decides whether an explanatory
    // line shows on Login. Not showing it is the correct degradation; there is nothing for anyone to act on.
    return false;
  }
}

/**
 * The one notice line above the Login form, and the Q446 account choice.
 * A sign-in that found no account asks the one-account question in a dialog
 * (SocialAuthButtons), not in this slot; "I already have an account" arrives
 * here as ?connect= (log in, then connect).
 */
export function loginNotice(o: {
  oauthError: OAuthRedirectError | null;
  connect: string | null;
  signedOutForInactivity: boolean;
  /** The device lost its session on a signed-in screen (ProtectedRoute). */
  sessionLost?: boolean;
  /** F281a: this browser has held a session before (hadSessionOnThisBrowser). A bounce from a gated route is then a
   *  lapsed member's, not a guest's: the session-lost line, leading with Log in, not Create an account. */
  hadSessionHere?: boolean;
  arrivedFromSignup: boolean;
  bouncedFromGatedRoute: boolean;
  /** Where the bounced guest was going (already checked by safeInternalRedirect). */
  redirect?: string | null;
  /** ?reason= on the Login URL: "apply" from an open job's Log in (guestLogInUrl). */
  reason?: string | null;
}) {
  const declutterPage = o.bouncedFromGatedRoute ? gatedPageNotice(o.redirect, o.reason) : null;
  const accountChoice = o.oauthError?.choice ? { ...o.oauthError.choice, provider: o.oauthError.provider } : null;
  const connectName = o.connect === "apple" ? "Apple" : o.connect === "google" ? "Google" : o.connect === "any" ? "Apple or Google" : null;
  const notice =
    o.oauthError && !accountChoice
      ? oauthNoticeInLang(o.oauthError)
      : accountChoice
      ? null // the dialog says it; "That page needs an account" (the /home bounce) would not fit
      : connectName
      ? wordInLang("fd.login.connect", "Log in to the account you already have. Next you’ll connect {name} to it, so that button opens this same account from now on.", { name: connectName === "Apple or Google" ? wordInLang("fd.login.appleOrGoogle", connectName) : connectName })
      : o.sessionLost || (o.bouncedFromGatedRoute && o.hadSessionHere)
      ? SESSION_LOST_NOTICE
      : o.signedOutForInactivity
      ? INACTIVITY_NOTICE
      : o.arrivedFromSignup
        ? "If that email already has an account, log in below. Forgot your password? Reset it and you’ll be back in."
        : o.bouncedFromGatedRoute
          ? declutterPage ?? GENERIC_PAGE_NOTICE
          : null;
  // Polish audit 11-27 #4: the notice no longer carries its own "Create an account" link (the tabs above the form
  // say it), so there is no sign-up lead to compute; every gated line is one short "Log in to …" sentence.
  // Audit 11-21 (P27): the notice wore a clock for every reason, which read as a time-out on a plain login wall. Only
  // the two signed-out lines are about time; the rest get an info mark (Login picks the icon from this).
  const timedOut = notice === SESSION_LOST_NOTICE || notice === INACTIVITY_NOTICE;
  // FTU-0005: a newcomer sent here by a members' page is pointed at Create account (unless the notice already does).
  const newHere = o.bouncedFromGatedRoute && !o.hadSessionHere && !!notice?.startsWith("Log in to ") && !notice.includes("Create account");
  return { accountChoice, notice, timedOut, newHere };
}

const SESSION_LOST_NOTICE = "You were signed out on this browser. Log back in and we’ll take you right back to where you were.";
const INACTIVITY_NOTICE = "You were signed out after 30 minutes of inactivity. Log back in to pick up where you left off.";
/** Polish audit 11-27 #4: one short line per page, the same "Log in to …" pattern everywhere. */
const GENERIC_PAGE_NOTICE = "Log in to see that page.";
/** Log in from an open job a guest was reading (guestLogInUrl): it is public, so never "only visible to". */
export const JOB_APPLY_NOTICE = "Log in to apply for this job.";
/** Walk 12-1 #65: the gift-card email's claim link, opened signed out. The email promises a new recipient an account;
 *  "Log in to see your profile" greeted them as a returning member and never named the gift. */
export const GIFT_CLAIM_NOTICE = "Log in to claim your gift card. New to Helpr? Choose Create account and use the email address the gift was sent to. The credit is added once you’re in.";
/** HOM-17: a landlord's invite link, opened signed out, was the plain log-in. The home and the landlord are named after it. */
const HOME_INVITE_NOTICE = "Log in to see your landlord’s invite.";
export const JOB_LINK_NOTICE = "This job is only visible to the person who posted it and the person doing it. Log in and we’ll take you straight back to it.";

/**
 * F080 (owner UI audit 11-09): most gated pages said a generic "That page needs an account" over the Log in form,
 * while Declutter Sell named the page and led with Create an account. Every gated page now says what it is, the same
 * way: "Posting a job needs a free account." + Create an account / Log in. Declutter keeps its own lines (AUD31-16).
 */
const GATED_PAGE_LINES: readonly [prefix: string, line: string][] = [
  ["/post-job", "Log in to post a job."],
  ["/shops", "Log in to see Shops."],
  ["/rentals", "Log in to see Homes."], // HOM-26: a shared home link
  ["/jobs", "Log in to see your jobs."],
  ["/profile", "Log in to see your profile."],
  ["/home", "Log in to see your Home."],
  // Audit 11-21 (P27): /posts said the generic "That page needs a free account."
  ["/posts", "Log in to see your posts."],
];

/** Audit 11-30 #97: the You tabs a signed-out link most often opens, each named for itself (TAB_TITLES' words). */
const PROFILE_TAB_LINES: Readonly<Record<string, string>> = {
  earnings: "Log in to see your Money page.",
  payment: "Log in to see your Money page.",
  receipts: "Log in to see your receipts.",
  payout_history: "Log in to see your payout history.",
  settings: "Log in to see your settings.",
  notifications: "Log in to see your notification settings.",
  security: "Log in to see your account and security.",
  // audit-1201 #181 (12-02): a shared referral link names its tab too.
  referral: "Log in to see your referrals.",
};

/**
 * F252 (audit 11-10): /payment-success and /complete-profile are only reached by someone who already has an account
 * (back from Stripe; mid sign-up), so "Create an account" was the wrong lead. These say log in, and Login does not
 * lead with Create an account for them.
 */
const RETURNING_PAGE_LINES: readonly [prefix: string, line: string][] = [
  ["/payment-success", "Log in to see your payment."],
  ["/complete-profile", "Log in to finish your profile."],
  // F418 (audit 11-10): a link into /messages comes from a message email, notice or a member's own app, so the
  // person holding it already has an account. Log in leads.
  ["/messages", "Log in to see your messages."],
  // Audit 11-21 (P27): /tips/:id and /quotes/* links come from a member's own notifications (a tip prompt after a
  // job, a quote asked for or received), so the holder already has an account. They led with Create an account.
  ["/tips", "Log in to see your tip."],
  ["/quotes", "Log in to see your quote."],
];

/** FTU-0161 (audit 12-3): Log in from an open Declutter item's panel (DeclutterGuestJoin's reason=). */
const DECLUTTER_ITEM_REASON_LINES: Readonly<Record<string, string>> = {
  buy: "Log in to buy this item or make an offer.",
  buy_only: "Log in to buy this item.",
  ask: "Log in to ask for this item.",
  report: "Log in to report this listing.",
};

export function gatedPageNotice(redirect: string | null | undefined, reason?: string | null): string | null {
  if (redirect && reason && DECLUTTER_ITEM_REASON_LINES[reason] && new URL(redirect, "https://x.invalid").pathname.startsWith("/declutter/item/")) {
    return DECLUTTER_ITEM_REASON_LINES[reason];
  }
  const declutter = declutterGatedNotice(redirect);
  if (declutter || !redirect) return declutter;
  const path = new URL(redirect, "https://x.invalid").pathname;
  // Audit 11-21 (P1): Log in from an OPEN job (the guest page or preview, guestLogInUrl's reason=apply) said the job
  // was private. Only the not-public branch (JobDetail's sign-in bounce, no reason) gets JOB_LINK_NOTICE.
  if (reason === "apply" && /^\/jobs\/[0-9a-f-]{36}$/i.test(path)) return JOB_APPLY_NOTICE;
  // F286a (audit 11-10): a link to one job that is not public (hired, done, cancelled) comes from the
  // job's own poster or Helpr, who already has an account. Lead with Log in, not Create an account.
  if (/^\/jobs\/[0-9a-f-]{36}$/i.test(path)) return JOB_LINK_NOTICE;
  if (path.startsWith("/rentals/invite/")) return HOME_INVITE_NOTICE;
  const first = `/${path.split("/")[1] ?? ""}`;
  const returning = RETURNING_PAGE_LINES.find(([prefix]) => prefix === first)?.[1];
  if (returning) return returning;
  // Audit 11-30 #97: a You tab names itself ("Log in to see your Money."), not "your profile".
  if (first === "/profile") {
    const params = new URL(redirect, "https://x.invalid").searchParams;
    // Audit 12-1 #65: the gift-card email's claim link greeted a brand-new recipient with "Log in to see your
    // profile." and nothing about the gift, though the email says the link helps them create an account.
    if (params.get("tab") === "gift_card" && (heldLinkSecret("gift") || params.get("claim"))) return GIFT_CLAIM_NOTICE;
    const tab = params.get("tab");
    const tabLine = tab ? PROFILE_TAB_LINES[tab] : undefined;
    if (tabLine) return tabLine;
  }
  return GATED_PAGE_LINES.find(([prefix]) => prefix === first)?.[1] ?? null;
}

/**
 * AUD31-16 (audit 2026-10-31, Guests on Declutter pages): a guest opening a shared Declutter link was told only "That
 * page needs an account" over "Welcome back, neighbor.", with nothing saying what the page was. It names the page.
 */
export function declutterGatedNotice(redirect: string | null | undefined): string | null {
  if (!redirect) return null;
  const url = new URL(redirect, "https://x.invalid");
  // The first path segment, so "/declutter" and everything under it match, and "/declutterx" does not.
  if (url.pathname.split("/")[1] !== "declutter") return null;
  if (url.pathname.startsWith("/declutter/item/")) return "Log in to see this item.";
  // Every Sell address (the one-item form, a bunch, the chooser) starts with the one-item form's path.
  if (url.pathname.startsWith(SELL_ONE_PATH)) return "Log in to sell on Declutter.";
  // Audit 11-10 F359l: the settings page and the moving-sale planner say what they are.
  if (url.pathname.startsWith("/declutter/settings")) return "Log in to see your Declutter settings.";
  if (url.pathname.startsWith("/declutter/move")) return "Log in to plan a moving sale.";
  const tab = url.searchParams.get("tab");
  if (tab === "buying") return "Log in to see your Declutter orders.";
  if (tab === "selling") return "Log in to see your Declutter listings.";
  return "Log in to use Declutter.";
}

/**
 * Design audit areas 11-18 #1: the notice in the reader's language. Each English sentence above (the whole notice, or
 * a page line plus BACK_TO_IT / LOG_BACK_IN) is swapped for its Spanish (esPublic "ln.*"); a sentence with no Spanish
 * (an OAuth error, the connect line) stays as it is. English readers get the notice unchanged.
 */
const NOTICE_KEYS: readonly [english: string, key: string][] = [
  ["This job is only visible to the person who posted it and the person doing it. Log in and we’ll take you straight back to it.", "ln.jobLink"],
  ["Log in to apply for this job.", "ln.jobApply"],
  ["Log in to post a job.", "ln.g.postJob"],
  ["Log in to see Shops.", "ln.g.shops"],
  ["Log in to see Homes.", "ln.g.homes"],
  ["Log in to see your jobs.", "ln.g.jobs"],
  ["Log in to see your profile.", "ln.g.profile"],
  ["Log in to see your Money page.", "ln.p.money"],
  ["Log in to see your receipts.", "ln.p.receipts"],
  ["Log in to see your payout history.", "ln.p.payouts"],
  ["Log in to see your settings.", "ln.p.settings"],
  ["Log in to see your notification settings.", "ln.p.notifications"],
  ["Log in to see your account and security.", "ln.p.security"],
  ["Log in to see your referrals.", "ln.p.referrals"],
  [GIFT_CLAIM_NOTICE, "ln.p.giftClaim"],
  ["Log in to see your Home.", "ln.g.home"],
  ["Log in to see your posts.", "ln.g.posts"],
  [HOME_INVITE_NOTICE, "ln.g.homeInvite"],
  ["Log in to see your payment.", "ln.r.payment"],
  ["Log in to finish your profile.", "ln.r.profile"],
  ["Log in to see your messages.", "ln.r.messages"],
  ["Log in to see your tip.", "ln.r.tips"],
  ["Log in to see your quote.", "ln.r.quotes"],
  ["Log in to see this item.", "ln.d.item"],
  ["Log in to buy this item or make an offer.", "ln.d.buy"],
  ["Log in to buy this item.", "ln.d.buyOnly"],
  ["Log in to ask for this item.", "ln.d.ask"],
  ["Log in to report this listing.", "ln.d.report"],
  ["Log in to sell on Declutter.", "ln.d.sell"],
  ["Log in to see your Declutter settings.", "ln.d.settings"],
  ["Log in to plan a moving sale.", "ln.d.move"],
  ["Log in to see your Declutter orders.", "ln.d.buying"],
  ["Log in to see your Declutter listings.", "ln.d.selling"],
  ["Log in to use Declutter.", "ln.d.any"],
  ["Log in to see that page.", "ln.pageNeeds"],
  ["You were signed out on this browser. Log back in and we’ll take you right back to where you were.", "ln.sessionLost"],
  ["You were signed out after 30 minutes of inactivity. Log back in to pick up where you left off.", "ln.inactivity"],
  ["If that email already has an account, log in below. Forgot your password? Reset it and you’ll be back in.", "ln.fromSignup"],
];

export function loginNoticeInLang(notice: string): string {
  let out = notice;
  for (const [english, key] of NOTICE_KEYS) if (out.includes(english)) out = out.replace(english, wordInLang(key, english));
  return out;
}

/**
 * Walk 12-1 #74: an Apple/Google refusal on /login in the reader's language. oauthRedirectError.ts builds the English
 * at boot (main.tsx imports it, so it stays out of the dictionary); this lazy Login side rebuilds the line from the
 * refusal's code and provider when the reader is Spanish. English readers, and a code not listed here, keep the
 * boot copy word for word.
 */
export function oauthNoticeInLang(e: Pick<OAuthRedirectError, "provider" | "code" | "message">): string {
  if (getLang() !== "es") return e.message;
  const p = e.provider === "apple" ? "Apple" : e.provider === "google" ? "Google" : null;
  const v = {
    says: p ?? wordInLang("fd.oauth.w.says", "Your sign-in provider"),
    withP: p ?? wordInLang("fd.oauth.w.withP", "your sign-in provider"),
    signIn: p ? wordInLang("fd.oauth.w.signInP", `${p} sign-in`, { p }) : wordInLang("fd.oauth.w.signIn", "That sign-in"),
    account: p ? wordInLang("fd.oauth.w.accountP", `That ${p} account`, { p }) : wordInLang("fd.oauth.w.account", "That sign-in account"),
    continueWith: p ? wordInLang("fd.oauth.w.continueP", `continue with ${p}`, { p }) : wordInLang("fd.oauth.w.continue", "sign in with it again"),
  };
  // GoTrue's MultipleAccounts refusal has no code of its own; the boot copy is how it is told apart.
  const code = e.message.startsWith("More than one Helpr account") ? "multiple_accounts" : e.code;
  const key = OAUTH_KEYS[code];
  if (key) return wordInLang(key, e.message, v);
  // An unlisted code with a known provider is the boot copy's own fallback line ("<P> sign-in didn't work…").
  if (p && e.message) return wordInLang("fd.oauth.failed", e.message, { p });
  return e.message;
}

const OAUTH_KEYS: Readonly<Record<string, string>> = {
  provider_email_needs_verification: "fd.oauth.unverified",
  user_banned: "fd.oauth.banned",
  signup_disabled: "fd.oauth.signupOff",
  provider_disabled: "fd.oauth.providerOff",
  oauth_provider_not_supported: "fd.oauth.providerOff",
  bad_oauth_state: "fd.oauth.interrupted",
  bad_oauth_callback: "fd.oauth.interrupted",
  flow_state_expired: "fd.oauth.interrupted",
  flow_state_not_found: "fd.oauth.interrupted",
  flow_state_already_used: "fd.oauth.interrupted",
  identity_already_exists: "fd.oauth.identityTaken",
  manual_linking_disabled: "fd.oauth.linkingOff",
  multiple_accounts: "fd.oauth.multiple",
};
