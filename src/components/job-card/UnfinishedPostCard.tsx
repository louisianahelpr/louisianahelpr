import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/Notice";
import { useUnfinishedPost } from "@/hooks/useUnfinishedPost";
import { GUEST_POST_RESUME_PATH } from "@/lib/guestPostDraft";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobWorking";

/** FTU-1693: My posts with nothing on it, and a job typed but not paid for: name it and open it where it was left. */
export function UnfinishedPostCard({ className }: { className?: string }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const post = useUnfinishedPost(true);
  if (!post) return null;
  return (
    <Notice
      data-unfinished-post=""
      className={className}
      title={t("jw.unfinished.title", { job: post.price ? `${post.title} · ${post.price}` : post.title })}
      action={<Button type="button" size="sm" onClick={() => navigate(GUEST_POST_RESUME_PATH)}>{t("jw.unfinished.cta")}</Button>}
    >
      {t("jw.unfinished.body")}
    </Notice>
  );
}
