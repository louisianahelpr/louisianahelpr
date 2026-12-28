/** Message the landlord or the tenant of a home (HOM-23): opens the one chat about that home, over this page. */
import { useMutation } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { homeTalkErrorMessage, openTenancyTalk } from "@/lib/rentals/talk";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";

export function HomeChatButton({ tenancyId, name }: { tenancyId: string; name: string }) {
  const [params, setParams] = useSearchParams();
  const open = useMutation({
    mutationFn: () => openTenancyTalk(tenancyId),
    onSuccess: (id) => {
      const next = new URLSearchParams(params);
      next.set("home_talk", id);
      setParams(next);
    },
  });
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button type="button" size="sm" variant="outline" disabled={open.isPending} onClick={() => open.mutate()} aria-label={t("hm.chat.with", { name })}>
        <MessageCircle aria-hidden />
        {t("hm.chat.message")}
      </Button>
      {open.isError && <span role="alert" className="text-xs text-destructive-ink">{homeTalkErrorMessage(open.error)}</span>}
    </span>
  );
}
