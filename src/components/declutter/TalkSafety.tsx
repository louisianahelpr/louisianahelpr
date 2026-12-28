/**
 * MNO-16 (messages audit 12-27): Report and Block in the three Declutter chats (order, pickup, delivery), as the job and
 * shop chats have them. "Report" sits beside the time under the other side's messages; "Block this person" is in the
 * chat's menu and is offered again after a report. Names stay out of these chats, so the words say "this person".
 */
import { lazy, Suspense, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Ban, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { BlockBuyerWaitingSales, BlockSellerWaitingNotice, useBlockWaitingSales } from "./BlockWaitingSales";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { blockTalkWriter } from "@/lib/declutter/talkSafety";
import { t as tr } from "@/lib/i18n/language";
import "@/lib/i18n/enChatParts";

// Loaded on the first tap, so the chat's own download does not grow.
const ReportDialog = lazy(() => import("@/components/ReportDialog"));

/** The two dialogs, and what opens them. `onBlocked` reads the chat again: it is closed now. */
export function useTalkSafety(onBlocked: () => void, { delivery = false, otherId = null }: { delivery?: boolean; otherId?: string | null } = {}) {
  const [reporting, setReporting] = useState<string | null>(null);
  const [blocking, setBlocking] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  // F1: a block ends each sale still waiting between the two, and a seller gets a strike for it. The pickup chat is about
  // exactly such a sale and knows the other person, so it names each one, as the app's own Block sheet does.
  const waiting = useBlockWaitingSales(!!blocking && !!otherId, otherId ?? "");
  const block = useMutation({
    mutationFn: (messageId: string) => blockTalkWriter(messageId),
    onSuccess: () => { setBlocking(null); setBlocked(true); toast(tr(delivery ? "cp.ts.blockedDelivery" : "cp.ts.blocked")); onBlocked(); },
    onError: (err) => { setBlocking(null); toast.error(declutterErrorMessage(err)); },
  });
  const dialogs = (
    <>
      {reporting && (
        <Suspense fallback={null}>
          <ReportDialog open onClose={() => setReporting(null)} reportedType="declutter_talk_message" reportedId={reporting}
            alsoBlock={{ name: tr("cp.ts.thisPerson"), onBlock: () => setBlocking(reporting) }} />
        </Suspense>
      )}
      <BrandConfirmDialog
        open={!!blocking}
        onOpenChange={(o) => { if (!o && !block.isPending) setBlocking(null); }}
        title={tr("cp.ts.blockTitle")}
        // The notice below already names the sale and the strike when it knows them.
        description={`${tr(delivery ? "cp.ts.blockBodyDelivery" : "cp.ts.blockBody")}${waiting.some((r) => r.my_side === "seller") ? "" : ` ${tr("cp.ts.blockUnpaid")}`}`}
        primaryLabel={block.isPending ? tr("cp.ts.blocking") : tr("cp.ts.blockYes")}
        primaryTone="sienna"
        primaryDisabled={block.isPending}
        onPrimary={(e) => { e.preventDefault(); if (blocking) block.mutate(blocking); }}
        secondaryLabel={tr("cp.ts.cancel")}
      >
        {waiting.length > 0 && (
          <>
            <BlockSellerWaitingNotice rows={waiting} otherName={tr("cp.ts.thisPerson")} />
            {waiting.some((r) => r.my_side !== "seller") && <ul className="mb-3 list-disc pl-5 text-ds-14 text-foreground"><BlockBuyerWaitingSales rows={waiting} /></ul>}
          </>
        )}
      </BrandConfirmDialog>
    </>
  );
  return { report: setReporting, block: setBlocking, blocked, dialogs };
}

/** F5: in place of the message box after a block. Someone carrying a paid item can still reach a person. */
export function TalkBlocked() {
  return (
    <p className="mb-[max(var(--safe-area-bottom,0px),12px)] mt-3 shrink-0 rounded-xl border border-border bg-card px-3 py-2 text-ds-13 text-foreground" data-talk-blocked="">
      {tr("cp.ts.shut")}{" "}
      <Link to="/support" className="link-standard font-semibold" data-talk-blocked-help="">{tr("cp.ot.helpLink")}</Link>
    </p>
  );
}

/** "· Report", on the small line under a message the other side wrote. */
export function ReportTalkMessage({ onReport }: { onReport: () => void }) {
  return (
    <>
      <span aria-hidden> · </span>
      <InlineTextButton data-report-talk-message="" className="text-ds-11 text-muted-foreground hover:text-foreground" aria-label={tr("cp.ts.reportAria")} onClick={onReport}>
        {tr("cp.ts.report")}
      </InlineTextButton>
    </>
  );
}

/** The chat's "⋯" menu; its one item blocks who wrote the other side's last message. Nothing to block before one. */
export function TalkMenu({ lastFromOther, onBlock }: { lastFromOther: string | undefined; onBlock: (messageId: string) => void }) {
  if (!lastFromOther) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="iconCompact" className="shrink-0 text-muted-foreground" aria-label={tr("cp.ts.options")} data-talk-menu="">
          <MoreHorizontal className="h-5 w-5" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => onBlock(lastFromOther)} data-talk-block="" className="text-[hsl(var(--destructive-ink))] focus:text-[hsl(var(--destructive-ink))]">
          <Ban className="mr-2 h-4 w-4" aria-hidden /> {tr("cp.ts.block")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
