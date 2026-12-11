/**
 * "Suggested reply" in the seller's answer sheet (owner 2026-10-29, builder 26 feature 1). When the sheet opens on an
 * unanswered question, Claude drafts a reply from the listing (src/lib/declutter/aiReply.ts). The seller chooses:
 * Post this answer posts it as their answer, Edit puts it in the answer box to change. It is never posted on its own. A reply
 * with a blank (the listing does not say what was asked) can only be edited, so a "___" is never posted.
 *
 * FTU-1781: when the listing doesn't say, the draft is written as the owner with a blank ("It's ___ tall.") and the seller
 * fills it in with Edit. For a yes-or-no question (isYesNoQuestion) they can also tap Yes or No and the reply is written
 * from that answer (one more model call). "How tall is it?" never gets Yes or No.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { requestSuggestedReply, suggestedReplyErrorMessage } from "@/lib/declutter/aiReply";
import { isYesNoQuestion } from "@/lib/declutter/yesNoQuestion";
// enQuestions (dq.ai.*) is registered by DeclutterQuestions, the only screen this renders in (a panel dictionary has one importer).
import { t } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";

export function DeclutterSuggestedReply({
  questionId,
  question,
  sending,
  onSend,
  onEdit,
}: {
  questionId: string;
  /** The buyer's words: Yes and No are offered only when this reads as a yes-or-no question. */
  question?: string;
  sending: boolean;
  onSend: (text: string) => void;
  onEdit: (text: string) => void;
}) {
  // FTU-1781: the seller's Yes or No when the listing doesn't say; undefined until they tap one.
  const [sellerSays, setSellerSays] = useState<"yes" | "no" | undefined>(undefined);
  const s = useQuery({
    queryKey: ["declutter", "suggested-reply", questionId, sellerSays ?? "draft"],
    queryFn: () => requestSuggestedReply(questionId, sellerSays),
    // One suggestion per question while the app is open: each costs a model call.
    staleTime: Infinity,
    gcTime: 10 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  if (s.isPending) {
    return (
      <div className="rounded-xl border border-dashed p-3 text-ds-13 text-muted-foreground" data-suggested-reply="loading" role="status">
        {wordInLang("ip.ai.writing", "Writing a suggested reply from your listing…")}
      </div>
    );
  }
  // A failed suggestion says why and offers one more try (a tap, never automatic: each try is a model call).
  if (s.isError) {
    return (
      <div className="flex flex-wrap items-center gap-2" data-suggested-reply="error">
        <p className="min-w-0 flex-1 text-ds-13 text-muted-foreground">{suggestedReplyErrorMessage(s.error)}</p>
        <Button type="button" size="sm" variant="outline" disabled={s.isFetching} onClick={() => void s.refetch()}>{wordInLang("ip.tryAgain", "Try again")}</Button>
      </div>
    );
  }
  const { reply, needsSeller } = s.data;
  const askYesNo = needsSeller && !sellerSays && isYesNoQuestion(question);
  return (
    <div className="space-y-2 rounded-xl border bg-[hsl(var(--primary)/0.04)] p-3" data-suggested-reply="ready">
      <p className="flex items-center gap-1.5 text-ds-13 font-semibold">
        <Sparkles className="h-4 w-4" aria-hidden="true" />
        {wordInLang("ip.ai.title", "Suggested reply")}
      </p>
      <p className="text-ds-15 [overflow-wrap:anywhere]">{reply}</p>
      <p className="text-ds-13 text-muted-foreground">
        {needsSeller ? wordInLang("ip.ai.needsSeller", "Your listing doesn't say this. Fill in the blank before you post.") : sellerSays ? t("dq.ai.fromChoice") : wordInLang("ip.ai.fromListing", "Written from your listing. Check it before you post.")}
      </p>
      <div className="flex gap-2">
        {/* AUD31-29: the same verb as the sheet's "Post answer" (it was "Send"): both post publicly at once. */}
        {!needsSeller && (
          <Button type="button" size="sm" disabled={sending} onClick={() => onSend(reply)}>
            {wordInLang("ip.ai.post", "Post this answer")}
          </Button>
        )}
        <Button type="button" size="sm" variant="outline" onClick={() => onEdit(reply)}>
          {wordInLang("ip.ai.edit", "Edit")}
        </Button>
      </div>
      {askYesNo && (
        <div className="flex flex-wrap items-center gap-2" data-suggested-reply-yesno>
          <p className="min-w-0 basis-full text-ds-13 text-muted-foreground">{t("dq.ai.ask")}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => setSellerSays("yes")}>{t("dq.ai.yes")}</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setSellerSays("no")}>{t("dq.ai.no")}</Button>
        </div>
      )}
    </div>
  );
}
