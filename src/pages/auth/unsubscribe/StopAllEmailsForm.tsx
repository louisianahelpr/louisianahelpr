import { useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { report } from "@/lib/errorLogger";
import { wordInLang as wl } from "@/lib/i18n/inLang";

/**
 * V-657 (audit 12-3, review 12-7): an unsubscribe link that can't be read (no address or signature in it) still lets
 * someone stop the emails right here. They type the address, one tap sends the stop request through the same
 * support path the Contact form uses (contact-support, topic "message"). That request goes to the team, who turn the
 * emails off; nothing on the server stops them on this tap. So the result says what happens next ("We'll stop all
 * emails to that address"), never that they're already off (review 12-7). A server-side stop for a typed address
 * would need a one-tap stop link mailed to that address, so nobody can turn off someone else's email. Logging in to
 * pick which emails stays as the second, outline button.
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** What the team reads in the inbox. English on purpose: it's for the team, not shown to the member. */
export const STOP_ALL_SUBJECT = "Please stop all emails";

export function StopAllEmailsForm() {
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    const address = email.trim();
    if (!EMAIL_RE.test(address)) {
      setProblem(wl("fd.sup.err.emailBad", "That doesn’t look like a valid email address."));
      return;
    }
    setSending(true);
    setProblem(null);
    try {
      const { data, error } = await supabase.functions.invoke("contact-support", {
        body: {
          // A guest needs a name to send; a signed-in sender's name and address come from the profile on the server.
          name: "Unsubscribe page",
          email: address,
          topic: "message",
          subject: STOP_ALL_SUBJECT,
          message: `Please stop all emails to ${address}. Sent from the unsubscribe page (the link in the email didn't work).`,
        },
      });
      const said = (data as { error?: string } | null)?.error;
      if (error || said) throw error ?? new Error(said);
      setDone(true);
    } catch (err) {
      report(err, { severity: "warning", tags: { source: "Unsubscribe.stopAll" } });
      setProblem(wl("fd.sup.err.send", "We couldn’t send that. Please try again."));
    } finally {
      setSending(false);
    }
  };

  if (done) {
    return (
      <p role="status" className="font-sans text-ds-14 font-semibold" style={{ color: "hsl(var(--ink-deep))" }} data-unsub-stop-done="">
        {wl("fd.unsub.stopDone", "Got it. We’ll stop all emails to that address.")}
      </p>
    );
  }

  return (
    <form className="space-y-3 text-left" onSubmit={(e) => void send(e)} noValidate data-unsub-stop-form="">
      <div className="space-y-2">
        <Label htmlFor="unsub-stop-email" className="text-ds-13">{wl("fd.confirm.email", "Email")}</Label>
        <Input
          id="unsub-stop-email"
          type="email"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? "unsub-stop-problem" : undefined}
        />
      </div>
      {problem && (
        <p id="unsub-stop-problem" role="alert" className="font-sans text-ds-13" style={{ color: "hsl(var(--burnt-sienna))" }}>
          {problem}
        </p>
      )}
      <Button type="submit" variant="primary" size="lg" className="w-full" disabled={sending} data-unsub-stop-all="">
        {sending ? wl("fd.confirm.sending", "Sending…") : wl("fd.unsub.stopAll", "Stop all emails")}
      </Button>
      <Button asChild variant="outline" size="lg" className="w-full whitespace-normal text-center leading-tight">
        <Link to={`/login?redirect=${encodeURIComponent("/profile?tab=notifications")}`} data-unsub-log-in="">
          {wl("fd.unsub.logInChoose", "Log in to choose which emails you get")}
        </Link>
      </Button>
    </form>
  );
}
