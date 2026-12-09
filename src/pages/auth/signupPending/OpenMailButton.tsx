import { Button } from "@/components/ui/button";
import { wordInLang as wl } from "@/lib/i18n/inLang";

/**
 * FTU-0010 (audit 12-3): "Check your email" offers one button that opens the inbox the address belongs to, picked from
 * its domain. Web addresses only (they work in every browser and in the app, which opens them outside); an address
 * whose mail provider we don't know gets no button, never a guess.
 */
const MAILBOXES: ReadonlyArray<{ domains: readonly string[]; key: string; label: string; href: string }> = [
  { domains: ["gmail.com", "googlemail.com"], key: "fd.pend.openGmail", label: "Open Gmail", href: "https://mail.google.com/" },
  { domains: ["outlook.com", "hotmail.com", "live.com", "msn.com"], key: "fd.pend.openOutlook", label: "Open Outlook", href: "https://outlook.live.com/mail/" },
  { domains: ["yahoo.com", "ymail.com"], key: "fd.pend.openYahoo", label: "Open Yahoo Mail", href: "https://mail.yahoo.com/" },
  { domains: ["icloud.com", "me.com", "mac.com"], key: "fd.pend.openICloud", label: "Open iCloud Mail", href: "https://www.icloud.com/mail/" },
];

/** The inbox for this address, or null when its domain isn't one we know. */
export function mailboxFor(email: string): { label: string; href: string } | null {
  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  if (!domain) return null;
  const box = MAILBOXES.find((m) => m.domains.includes(domain));
  return box ? { label: wl(box.key, box.label), href: box.href } : null;
}

export function OpenMailButton({ email }: { email: string }) {
  const box = mailboxFor(email);
  if (!box) return null;
  return (
    <Button asChild variant="outline" size="sm" className="mt-2">
      <a href={box.href} target="_blank" rel="noopener noreferrer" data-pending-open-mail="">
        {box.label}
      </a>
    </Button>
  );
}
