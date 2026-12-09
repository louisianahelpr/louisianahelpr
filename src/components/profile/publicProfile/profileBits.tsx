/**
 * Small pieces of /u/:handle (src/pages/u/PublicProfilePage.tsx), moved out so the page stays under the component size
 * line (componentSizeRatchet) while Fix queue 1203 Q3-09 adds its lines. Unchanged behaviour.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";

/** F067: the support account's one action: the support form (a person reads every message). Profiles have no Message button. */
export function MessageSupportButton() {
  return (
    <div className="mt-4 max-lg:contents" data-testid="pp-message-support">
      <Button asChild size="phoneSm" className="btn-grad-primary w-full rounded-full max-lg:order-1 max-lg:w-auto max-lg:flex-1">
        <Link to="/support?topic=message"><MessageSquare className="mr-2 h-4 w-4" aria-hidden />Message support</Link>
      </Button>
    </div>
  );
}

/** The skills line is free text ("Yard work, Handyman"); each comma-separated part is a chip. */
export function skillChips(skills: string | null | undefined): string[] {
  return [...new Set((skills ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean))].slice(0, 20);
}

/** One tab's part of the page: hidden on a phone while another tab shows; empty (an async part with nothing) takes no gap. */
export function Pane({ hidden, children }: { hidden: string; children: ReactNode }) {
  return <div className={`empty:hidden ${hidden}`}>{children}</div>;
}

/** Fix queue 1203 V-176: the one line under a section's heading that says what the section is. */
export function SectionSub({ text }: { text: string }) {
  return <p className="-mt-2 mb-3 text-ds-14 text-muted-foreground" data-pp-section-sub="">{text}</p>;
}

/** The server's stand-in name for a member with no public name (member_display_name's fallback), or no name at all. */
export function isUnnamedProfile(name: string | null | undefined): boolean {
  const n = (name ?? "").trim();
  return n === "" || /^a neighbor$/i.test(n);
}
