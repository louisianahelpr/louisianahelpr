import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { wordInLang as wl } from "@/lib/i18n/inLang";

/**
 * What Check your email says when this sign-up was not an ordinary first one (audit 12-27). Each of these used to be a
 * message nobody could read, or was not said at all. Guard: src/test/signupPendingSaysWhatHappened.test.tsx.
 *
 * resumed: this email already had an account that was never confirmed (complete-signup's "window expired").
 * finished: a second tap on an account that is already set up.
 */
export type PendingNoteKind = "resumed" | "finished";

const BOX = "rounded-ds-md px-3 py-3 space-y-2 text-ds-14 font-sans text-foreground";
const TINT = { background: "hsl(var(--bark) / 0.08)" };

/** HSU-06: a second sign-up keeps the first password, so the new one would be refused at Log in. */
export function PendingNote({ kind, email }: { kind: PendingNoteKind; email: string }) {
  return (
    <div role="status" className={BOX} style={TINT} data-pending-note={kind}>
      <p>
        {kind === "resumed"
          ? wl("fd.pend.resumed", "You already started an account with this email. Your password is still the one you picked the first time.")
          : wl("fd.pend.finished", "Your account is already set up. Your password is still the one you picked the first time.")}
      </p>
      <Link to="/forgot-password" state={email ? { email } : undefined} className="tap-44 inline-block font-semibold underline text-primary">
        {wl("fd.pend.forgotPassword", "Not sure of it? Reset it")}
      </Link>
    </div>
  );
}

/** HSU-11 (the card's heading says "Our email didn’t reach you"): the address does not exist, so "check your email" would have them wait forever. */
export function BouncedNote({ email, onChangeIt }: { email: string; onChangeIt: () => void }) {
  return (
    <div role="alert" className={`${BOX} [overflow-wrap:anywhere]`} style={TINT} data-pending-bounced="">
      <p>{wl("fd.pend.bouncedBody", "{email} doesn’t accept email. Check the spelling and sign up again with the right address.", { email })}</p>
      <Button asChild variant="primary" className="w-full">
        <Link to="/signup" onClick={onChangeIt}>{wl("fd.pend.bouncedChange", "Fix my email address")}</Link>
      </Button>
    </div>
  );
}

/** HSU-21: opened with no address known anywhere on this device: the page asks for it instead of offering nothing. */
export function AskForAddress({ onSend, sending }: { onSend: (email: string) => void; sending: boolean }) {
  const [typed, setTyped] = useState("");
  return (
    <form className="space-y-2 text-left" noValidate onSubmit={(e) => { e.preventDefault(); onSend(typed); }} data-pending-ask="">
      <Label htmlFor="pending-email" className="text-ds-13">{wl("fd.pend.askAddress", "Your email")}</Label>
      <Input id="pending-email" type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="email" value={typed} onChange={(e) => setTyped(e.target.value)} />
      <Button type="submit" variant="outline" className="w-full" disabled={sending || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typed.trim())}>
        {sending ? wl("fd.pend.sending", "Sending…") : wl("fd.pend.askSend", "Send a new link")}
      </Button>
    </form>
  );
}
