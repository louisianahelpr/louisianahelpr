import { Bell, Clock, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useProfile } from "@/hooks/useProfile";
import { useNotifyWhenWorkLands } from "@/hooks/useNotifyWhenWorkLands";
import { firstNameOf } from "@/lib/bookMe";
import { shareMyPage } from "@/lib/profileLink/api";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * UX-4 (owner approved 2026-10-29, Q2484): the empty "jobs I'm doing" list offers two more ways to get work
 * besides browsing: share your page (/u/<your handle>, the same share sheet as the profile's "Share my page"
 * button; owner 2026-11-05, share-profile audit H5) and "Notify me when one lands" (the one shared job-alert handler,
 * useNotifyWhenWorkLands). Both are the shared pill Button; Browse stays the primary.
 * FTU-0627 (fix queue 12-03 Q3-22): a new Helpr had no cue that weekly hours exist (they live under Jobs settings);
 * "Set your weekly hours" opens them from here.
 * Guard: src/test/emptyJobsListBookMeAndNotify.test.tsx.
 */
export function EmptyJobsWaysOut({ userId, onNavigate }: { userId: string; onNavigate?: (to: string) => void }) {
  const { data: profile } = useProfile(userId || null);
  const notifyWhenWorkLands = useNotifyWhenWorkLands();
  return (
    <div className="mt-3 flex flex-wrap items-center justify-center gap-2" data-testid="empty-jobs-ways-out">
      {userId && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void shareMyPage(firstNameOf(profile?.full_name))}
          className="gap-1.5"
        >
          <Share2 className="w-4 h-4" aria-hidden="true" />
          Share your page
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={notifyWhenWorkLands}
        className="gap-1.5 font-sans font-medium"
        style={{ color: "hsl(var(--olivewood) / 0.8)" }}
      >
        <Bell className="w-4 h-4" aria-hidden="true" />
        {wordInLang("jh.empty.notifyWhenLands", "Get job alerts")}
      </Button>
      {onNavigate && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onNavigate("/profile?tab=availability")}
          className="gap-1.5 font-sans font-medium"
          style={{ color: "hsl(var(--olivewood) / 0.8)" }}
        >
          <Clock className="w-4 h-4" aria-hidden="true" />
          {wordInLang("jw.weeklyHoursLink", "Set your weekly hours")}
        </Button>
      )}
    </div>
  );
}
