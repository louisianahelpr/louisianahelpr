import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Mail, MailX, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import AuthShell from "@/components/auth/AuthShellChrome";
import { usePageMeta } from "@/hooks/usePageMeta";
import { useLanguage } from "@/lib/i18n/language";
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { NOINDEX_PAGE_META } from "@/lib/publicPageMeta.mjs";
import {
  addressFromLink,
  parseUnsubscribeLink,
  sendUnsubscribeChoice,
  type UnsubscribeLink,
  type UnsubscribeOutcome,
} from "@/lib/emailUnsubscribe";
import { spendLinkSecret } from "@/lib/linkSecrets";
import { useHeldLink } from "@/pages/auth/useHeldLink";
import { StopAllEmailsForm } from "./unsubscribe/StopAllEmailsForm";

/**
 * Q1655: where an email's "Unsubscribe" link lands. The link used to switch
 * the email off on the GET itself, so any mail scanner or link preview that
 * fetched it turned a member's email off without them. Now the edge function
 * writes nothing on a GET and sends the reader here, signed out or in; one
 * button makes the change, and the result offers the way back.
 */

const COPY = {
  job_matches: {
    ask: "Turn off new-job emails?",
    askBody: (who: string) =>
      // FTU-0576 (audit 12-3): job-match mail is capped at one a day and also carries saved-search alerts.
      `We’ll stop emailing ${who} about new jobs near you (at most one email a day), including jobs from your saved searches. New jobs still show in the app, and you’ll still get email about your own jobs, messages and payments.`,
    confirm: "Turn off new-job emails",
    done: "New-job emails are off",
    doneBody: (who: string) => `We won’t email ${who} about new jobs any more.`,
    undo: "Turn new-job emails back on",
    back: "New-job emails are back on",
    backBody: (who: string) => `${who} will get new-job emails again, at most one a day.`,
  },
  // Saved-gift price alerts (owner 2026-11-21): only those emails; nothing about an account changes.
  gift_price_alerts: {
    ask: "Stop gift price alerts?",
    askBody: (who: string) =>
      `We’ll stop emailing ${who} when a gift you saved drops in price, and we won’t send the reminder before Dec 15.`,
    confirm: "Stop price alerts",
    done: "Price alerts are off",
    doneBody: (who: string) => `We won’t email ${who} about saved gifts any more.`,
    undo: "Turn price alerts back on",
    back: "Price alerts are back on",
    backBody: (who: string) => `${who} will get an email again when a saved gift drops in price.`,
  },
  // FTU-1024: the confirm email's link. Same page, opposite question: the button turns alerts ON.
  gift_price_confirm: {
    ask: "Turn on gift price alerts?",
    askBody: (who: string) => `We’ll email ${who} when a saved gift drops in price.`,
    confirm: "Confirm price alerts",
    done: "Price alerts are off",
    doneBody: (who: string) => `We won’t email ${who} about saved gifts any more.`,
    undo: "Turn price alerts back on",
    back: "Price alerts are on",
    backBody: (who: string) => `We’ll email ${who} when a saved gift drops in price. To stop, use the Stop price alerts link in any of those emails.`,
  },
  promotions: {
    ask: "Unsubscribe from promotional email?",
    askBody: (who: string) =>
      `We’ll stop sending Louisiana Helpr news and offers to ${who}. You’ll still get email about your account: job updates, payments and payouts, and security notices.`,
    confirm: "Unsubscribe",
    done: "You’re unsubscribed",
    doneBody: (who: string) => `We won’t send promotional email to ${who} any more.`,
    undo: "Resubscribe",
    // Resubscribe undoes only what the unsubscribe turned off (owner, 2026-10-15,
    // Q2092): an address that never agreed to news and offers still does not get
    // them, so this never promises they will start again.
    // FTU-0577 (audit 12-3): plain words.
    back: "You’re resubscribed",
    backBody: (who: string) => `${who} will get the same emails it got before.`,
  },
} as const;

const FAILURE: Record<Exclude<UnsubscribeOutcome, { ok: true }>["reason"], string> = {
  invalid_link: "This link isn’t valid. It may have been changed, or it’s from an older email.",
  unavailable: "We can’t change email settings right now. Please try again in a few minutes.",
  failed: "That may not have saved. Please try again.",
  network: "We couldn’t reach Louisiana Helpr, so that may not have saved. Check your connection and try again.",
};

type Stage = "ask" | "unsubscribed" | "resubscribed" | "confirmed";

const muted = { color: "hsl(var(--olivewood) / 0.8)" };

/** SEQ-01: the signed link, taken out of the address before the page ran. A second link (in the app) starts over. */
const Unsubscribe = () => {
  const { search } = useLocation();
  const held = useHeldLink("unsub");
  return <UnsubscribeCard key={held ?? "none"} search={held ?? search} />;
};

const UnsubscribeCard = ({ search }: { search: string }) => {
  usePageMeta(NOINDEX_PAGE_META["/unsubscribe"]);
  // Read ONCE, then dropped from the address bar: the signed link is a
  // credential that can change consent, and a page URL is what analytics
  // pageviews and error reports record (lh-authz-rls review of Q1655, #1;
  // the same as ResetPassword's spent token).
  const [link] = useState<UnsubscribeLink | null>(() => parseUnsubscribeLink(search));
  useEffect(() => {
    if (window.location.search) window.history.replaceState(window.history.state, "", window.location.pathname);
  }, []);
  useLanguage(); // re-render when the language (or its dictionary) changes
  const who = (link && addressFromLink(link.e)) || wl("fd.unsub.thisAddress", "this address");
  const [stage, setStage] = useState<Stage>("ask");
  const [busy, setBusy] = useState(false);
  // A missing link is said once, by the heading and its line below; `problem`
  // is only ever a failed SEND (seen at 375: the heading and a red line
  // repeated the same sentence).
  const [problem, setProblem] = useState<string | null>(null);

  const list = link?.list ?? "promotions";
  const base = COPY[list];
  // Round 2 (12-01): Spanish where the app is in Spanish (enFrontDoor.ts / esFrontDoor.ts `fd.unsub.<list>.<field>`);
  // the English is COPY's own words.
  const say = (field: keyof typeof base, english: string) => wl(`fd.unsub.${list}.${field}`, english, { who });
  const copy = {
    ask: say("ask", base.ask),
    askBody: say("askBody", base.askBody(who)),
    confirm: say("confirm", base.confirm),
    done: say("done", base.done),
    doneBody: say("doneBody", base.doneBody(who)),
    undo: say("undo", base.undo),
    back: say("back", base.back),
    backBody: say("backBody", base.backBody(who)),
  };

  const choose = async (action: "unsubscribe" | "resubscribe" | "confirm") => {
    if (!link || busy) return;
    setBusy(true);
    setProblem(null);
    const outcome = await sendUnsubscribeChoice(import.meta.env.VITE_SUPABASE_URL ?? "", link, action);
    setBusy(false);
    if (outcome.ok) {
      setStage(outcome.status);
      spendLinkSecret("unsub"); // the page keeps its own copy for Undo; a later visit starts clean
    }
    else setProblem(wl(`fd.unsub.fail.${outcome.reason}`, FAILURE[outcome.reason]));
  };

  const heading = stage === "ask" ? copy.ask : stage === "unsubscribed" ? copy.done : copy.back;
  const body = stage === "ask" ? copy.askBody : stage === "unsubscribed" ? copy.doneBody : copy.backBody;
  // The icon says the state: a plain envelope while asking (a check mark
  // there read as "already done"), a crossed one once off, a checked one once
  // back on, a question for a link that isn't valid.
  // V-658 (audit 12-3): a plain envelope for a bad link (the tiny "?" could not be seen).
  const Icon = !link ? Mail : stage === "ask" ? Mail : stage === "unsubscribed" ? MailX : MailCheck;

  return (
    <AuthShell hideBack hideHeader centerColumn maxWidth="md">
      <div className="liquid-glass p-7 sm:p-8 space-y-6 text-center">
        <div
          className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto"
          style={{ background: "hsl(var(--sage) / 0.14)" }}
          aria-hidden="true"
        >
          <Icon className="w-8 h-8" style={{ color: "hsl(var(--sage-ink))" }} />
        </div>

        <div className="space-y-2">
          <h1 className="text-page-title leading-tight text-balance">{link ? heading : wl("fd.unsub.badTitle", "Stop emails from Louisiana Helpr")}</h1>
          <p className="font-sans text-ds-13 [overflow-wrap:anywhere]" style={muted}>
            {/* F416 (audit 11-10): say what to do, not only what went wrong. */}
            {link ? body : wl("fd.unsub.badBodyStop", "This unsubscribe link isn’t working, but you can still stop emails below.")}
          </p>
        </div>

        {problem && (
          <p role="alert" className="font-sans text-ds-13" style={{ color: "hsl(var(--burnt-sienna))" }}>
            {problem}
          </p>
        )}

        {link && (
          <div className="space-y-3">
            {/* FTU-0577: after Resubscribe the button comes back, so a mis-tap can be undone here. */}
            {(stage === "ask" || stage === "resubscribed") && (
              <Button variant="primary" type="button" size="lg" className="w-full" disabled={busy} onClick={() => choose(list === "gift_price_confirm" ? "confirm" : "unsubscribe")}>
                {busy ? wl("fd.unsub.saving", "Saving…") : copy.confirm}
              </Button>
            )}
            {stage === "unsubscribed" && (
              <Button variant="outline" type="button" size="lg" className="w-full" disabled={busy} onClick={() => choose("resubscribe")}>
                {busy ? wl("fd.unsub.saving", "Saving…") : copy.undo}
              </Button>
            )}
          </div>
        )}

        {/* F249 (audit 11-10): a bad link was a dead end for someone who just wants the emails to stop; a signed-out
            person has no profile to open. Two ways on: stop them, or log in to the email settings. */}
        {!link && (
          <div data-unsubscribe-bad-link-actions="">
            {/* V-657 (audit 12-3, review 12-7): stop them right here (an email box and one tap), or log in to pick. */}
            <StopAllEmailsForm />
          </div>
        )}

        {/* V-659 / FTU-0577 (audit 12-3): 14px, and worded for people with no account too (gift alerts, sign-up leads). */}
        <p className="font-sans text-ds-14" style={muted}>
          {wl("fd.unsub.manageLead", "Have an account? Pick which emails you get in")}{" "}
          <Link to="/profile?tab=notifications" className="tap-44 underline underline-offset-2" data-unsub-profile-link="">
            {wl("fd.unsub.manageLink", "You › Notifications")}
          </Link>
          .
        </p>
      </div>
    </AuthShell>
  );
};

export default Unsubscribe;
