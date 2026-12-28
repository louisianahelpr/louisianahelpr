import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { SMS_CONSENT_TEXT_BEFORE_LINKS } from "@/lib/smsConsent";
import { wordInLang as w } from "@/lib/i18n/inLang";
import { getLang } from "@/lib/i18n/language";
import { NARROW_COLUMN } from "@/lib/publicContainer";

/**
 * V-652 (first-time audit 12-3): a tag, so a screenshot never reads as a form to type in. PUB-18 (audit 12-27): it sits
 * above the picture; in its corner it covered the word "Text" of the box's own title.
 */
function ExampleTag() {
  return (
    <span className="mb-2 inline-block rounded-full bg-background/90 border border-border px-2.5 py-0.5 text-ds-12 font-semibold text-muted-foreground" data-sms-example-tag="">
      {w("pub.sms.exampleTag", "Example")}
    </span>
  );
}

/** F417 (audit 11-10): the one action on this page; signed-out readers log in and land on the Text alerts box. */
export const SMS_OPT_IN_ACTION_HREF = `/login?redirect=${encodeURIComponent("/profile?tab=notifications")}`;
/** V-651 / FTU-1550 (audit 12-03): a newcomer with no account gets a way in too, landing on the same box. */
export const SMS_OPT_IN_JOIN_HREF = `/signup?redirect=${encodeURIComponent("/profile?tab=notifications")}`;

export const SMS_OPT_IN_TITLE = "How to opt in to Louisiana Helpr text alerts";

/**
 * The body of /sms-opt-in (owner, 2026-10-23, for Twilio's A2P review): the real opt-in box, then the same box
 * ticked, the consent sentence quoted from the constant the box itself renders (src/lib/smsConsent.ts), and links to
 * the full Terms and Privacy Policy. Used by the page (SmsOptIn.tsx) AND by the build-time prerender
 * (src/prerender/staticPages.tsx), so a reader with no JavaScript gets the same text and both images. No page chrome
 * here for that reason. The two PNGs are real screenshots (WebKit 390, the sms_alerts switch shown on, nothing
 * saved), served from public/.
 */
// authReady: the page passes false while auth is still loading, so neither button shows yet. The prerender passes
// nothing and keeps the guest button for readers with no JavaScript.
// V-653 (audit 12-03): the body is a 680px reading column and each example shows at phone size (375px), not 576px
// with consent words bigger than the page's own headings.
export function SmsOptInBody({ signedIn = false, authReady = true }: { signedIn?: boolean; authReady?: boolean } = {}) {
  return (
    <div className={`${NARROW_COLUMN} page-measure mx-auto space-y-section font-sans text-ds-15 leading-relaxed text-foreground`} data-sms-opt-in-body="">
      {/* F417 (audit 11-10): the page opened on a wall of compliance text with nothing to do. Three short steps and
          the one button come first; every sentence Twilio's review reads is still below, unchanged. */}
      {/* F250 (audit 11-10): the one-line answer first; a first-timer could not tell from the compliance wording
          whether alerts were on, required, or where the switch lives. */}
      <p className="font-semibold" data-sms-opt-in-lead="">
        {w("pub.sms.lead", "Text alerts are optional. Turn them on in You › Notifications › Text alerts.")}
      </p>
      {/* V-649 (audit 12-03): what the texts are for and what they cost, in plain words, before any compliance text. */}
      <p data-sms-opt-in-what="">
        {w("pub.sms.what", "Get a text when a neighbor messages you, makes an offer, or something changes with your job. We don’t charge for texts. Your phone plan’s normal message and data rates may apply. Reply STOP any time to turn them off.")}
      </p>
      <section className="space-y-3" aria-labelledby="sms-opt-in-steps">
        <h2 id="sms-opt-in-steps" className="font-display text-ds-20 font-semibold">{w("pub.sms.stepsTitle", "Three steps")}</h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li>{w("pub.sms.step1", "Log in, then open You › Notifications › Text alerts.")}</li>
          <li>{w("pub.sms.step2", "Type your mobile number and check the consent box.")}</li>
          <li>{boldButtonName(w("pub.sms.step3", "Tap “Turn on text alerts” and reply YES with the 4-digit code we text you."))}</li>
        </ol>
        {/* V-651: a signed-out reader's button says it logs them in first, so it never reads as the example pictures'
            button below; a member's goes straight to the box. */}
        {!authReady ? (
          <div className="min-h-11" aria-hidden data-sms-opt-in-pending="" />
        ) : signedIn ? (
          <Button asChild size="wrap" className="rounded-full">
            <Link to="/profile?tab=notifications">{w("pub.sms.turnOn", "Turn on text alerts")}</Link>
          </Button>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button asChild size="wrap" className="rounded-full">
              <Link to={SMS_OPT_IN_ACTION_HREF}>{w("pub.sms.loginButton", "Log in to turn on text alerts")}</Link>
            </Button>
            <p className="text-ds-15" data-sms-opt-in-join="">
              {w("pub.sms.newHere", "New here?")}{" "}
              <Link to={SMS_OPT_IN_JOIN_HREF} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-2">{w("pub.sms.joinFree", "Join free")}</Link>
            </p>
          </div>
        )}
      </section>
      {/* FTU-0955: a Spanish reader is told why the compliance text below is English (Twilio reviews it as written). */}
      {getLang() === "es" ? <p className="text-ds-13 text-muted-foreground" data-sms-opt-in-rest-english="">{w("pub.sms.restInEnglish", "The rest of this page stays in English because it is the text our messaging provider reviews.")}</p> : null}
      <section className="space-y-3" aria-labelledby="sms-opt-in-how">
        <h2 id="sms-opt-in-how" className="font-display text-ds-20 font-semibold">What you’ll see</h2>
        <p>
          You type your mobile number and check the consent box. It is never checked for you, and it is not a condition
          of using Louisiana Helpr.
        </p>
        {/* V-652: labelled as an example, and not clickable, so nobody tries to type in it. */}
        <p className="text-ds-13 font-semibold text-muted-foreground" data-sms-example-caption="before">
          {w("pub.sms.exampleBefore", "Example: the box before you check it")}
        </p>
        <div className="relative w-full max-w-[375px] pointer-events-none select-none" data-sms-example="">
        <ExampleTag />
        <img
          loading="lazy"
          src="/sms-opt-in-form.png"
          alt="The Text alerts box: a mobile number field, an unchecked consent box with the message terms, and the Turn on text alerts button."
          width={700}
          height={710}
          decoding="async"
          className="w-full h-auto rounded-2xl border border-border"
        />
        </div>
        {/* V-654: the exact checkbox words once, under their own small heading (the examples show them too). */}
        <h3 className="text-ds-13 font-semibold text-muted-foreground" data-sms-consent-heading="">Exact wording of the checkbox</h3>
        <p>
          <q data-sms-consent-text="">{SMS_CONSENT_TEXT_BEFORE_LINKS} Terms and Privacy Policy.</q>
        </p>
        {/* FTU-0940 (audit 12-03): the same box is also offered once in a pop-up (SmsPhonePrompt). */}
        <p data-sms-opt-in-popup="">
          {w("pub.sms.popup", "We may also show the same box once, in a pop-up titled “Add your phone so you don’t miss updates” (or “Turn on texts so you don’t miss updates”), after you post your first job, after you’re hired for the first time, or on Home if your profile has a phone number. It’s the same unchecked box with the same words. Closing it or tapping Not now turns nothing on.")}
        </p>
      </section>
      <section className="space-y-3">
        <p>
          Once you check the box and tap “Turn on text alerts”, Louisiana Helpr sends one confirmation text. Alerts
          start only after you reply YES with the 4-digit code in that text (for example, YES 1234). Reply STOP to
          cancel or HELP for help.
        </p>
        <p className="text-ds-13 font-semibold text-muted-foreground" data-sms-example-caption="after">
          {w("pub.sms.exampleAfter", "Example: after you check the box, the “Turn on text alerts” button can be tapped")}
        </p>
        <div className="relative w-full max-w-[375px] pointer-events-none select-none" data-sms-example="">
        <ExampleTag />
        <img
          loading="lazy"
          src="/sms-opt-in-confirmed.png"
          alt="The same Text alerts box with a number typed and the consent box ticked, the Turn on text alerts button enabled."
          width={700}
          height={710}
          decoding="async"
          className="w-full h-auto rounded-2xl border border-border"
        />
        </div>
      </section>
      <p>
        {/* V-656: one plain sentence, each link opening its text-message section. */}
        Read the text-message sections of our{" "}
        <Link to="/terms/full#sms-terms" className="underline">Terms of Service</Link> and{" "}
        <Link to="/privacy/full#text-messages" className="underline">Privacy Policy</Link>.
      </p>
    </div>
  );
}

/** V-655: the button's name, quoted, in bold where the step names it (FTU-0955: the step itself is translated). */
function boldButtonName(step: string) {
  const name = "“Turn on text alerts”";
  const at = step.indexOf(name);
  return at < 0 ? step : <>{step.slice(0, at)}<strong>{name}</strong>{step.slice(at + name.length)}</>;
}
