/**
 * DEC-429 (fix queue 12-03 Q4-30): keep an open Wanted up 30 more days from its card. The server allows it only in the
 * post's last 3 days (declutter_reopen_wanted, 20261203233703). Split out of DeclutterWantedViews.tsx to keep that file
 * under its size line.
 */
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { reopenWanted, type WantedPost } from "@/lib/declutter/wanted";
import { getLang, t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";

/** DEC-429: the server keeps an open post up only in its last 3 days. */
const KEEP_UP_WINDOW_MS = 3 * 86_400_000;

export function useWantedKeepUp(post: WantedPost, refresh: () => void) {
  // DEC-429: an open post with 3 days or less left is kept up 30 more days from now (declutter_reopen_wanted).
  const keepUp = useMutation({
    mutationFn: () => reopenWanted(post.id),
    onSuccess: (until) => {
      const d = new Date(until);
      const date = Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/Chicago" });
      toast(t("dsl.wanted.keptUntil", { date }));
      refresh();
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const leftMs = post.expires_at ? new Date(post.expires_at).getTime() - Date.now() : Number.NaN;
  const endsSoon = post.status === "open" && leftMs > 0 && leftMs <= KEEP_UP_WINDOW_MS;
  return { keepUp, endsSoon };
}
