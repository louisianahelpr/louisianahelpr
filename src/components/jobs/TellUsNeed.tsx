import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NEED_SUPPORT_PATH } from "@/components/support/supportDraft";
import { wordInLang as w } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";

/**
 * GRO-12: 2 of the first 20 real jobs came from outside our own accounts (2026-12-27). Someone who does not know how to
 * post a job can say what they need in three boxes. Nothing is sent from here: "Next" opens the support form with those
 * words in it, and the person reads it and presses Send there. The words travel in the page's own memory (router
 * state), never in the address.
 * Guard: src/test/tellUsNeed.test.tsx.
 */
export default function TellUsNeed({ town: startTown = "", left = false }: { town?: string; /** On a page whose column is left-aligned. */ left?: boolean }) {
  useLanguage(); // the words follow a language switch
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [what, setWhat] = useState("");
  const [town, setTown] = useState(startTown);
  const [contact, setContact] = useState("");
  const ready = what.trim().length >= 3 && town.trim().length >= 2 && contact.trim().length >= 5;

  if (!open) {
    return (
      <p className={`${left ? "" : "text-center "}text-ds-14 text-muted-foreground`} data-tell-us="">
        {w("pub.tell.lead", "Not sure how to post it?")}{" "}
        <Button type="button" variant="link" size="inlineTap" className="text-ds-14 font-semibold text-foreground underline underline-offset-2" onClick={() => setOpen(true)}>
          {w("pub.tell.open", "Tell us what you need")}
        </Button>
      </p>
    );
  }
  return (
    <form className={`${left ? "" : "mx-auto "}w-full max-w-md space-y-3 rounded-2xl border border-border bg-card p-4 text-left`} noValidate data-tell-us-form=""
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) navigate(NEED_SUPPORT_PATH, { state: { need: { what: what.trim(), town: town.trim(), contact: contact.trim() } } });
      }}>
      <div>
        <h2 className="text-ds-17 font-semibold text-foreground">{w("pub.tell.open", "Tell us what you need")}</h2>
        <p className="mt-0.5 text-ds-13 text-muted-foreground">{w("pub.tell.body", "A real person reads it and helps you post the job. You set the price.")}</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="tell-what">{w("pub.tell.what", "What do you need done?")}</Label>
        <Textarea id="tell-what" rows={2} maxLength={500} value={what} onChange={(e) => setWhat(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="tell-town">{w("pub.tell.town", "Your town")}</Label>
        <Input id="tell-town" autoComplete="address-level2" maxLength={60} value={town} onChange={(e) => setTown(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="tell-contact">{w("pub.tell.contact", "Your phone or email")}</Label>
        <Input id="tell-contact" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={254} value={contact} onChange={(e) => setContact(e.target.value)} />
      </div>
      <Button type="submit" variant="primary" className="w-full" disabled={!ready}>{w("pub.tell.next", "Next")}</Button>
      <p className="text-center text-ds-13 text-muted-foreground">{w("pub.tell.notSent", "Nothing is sent yet. You check it on the next page.")}</p>
    </form>
  );
}
