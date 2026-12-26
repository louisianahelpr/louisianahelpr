import { Link } from "react-router-dom";
import { ChevronRight, Settings } from "lucide-react";
import { UserAvatar } from "@/components/UserAvatar";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useLanguage } from "@/lib/i18n/language";
import { Sheet, SheetContent, SheetHero } from "@/components/ui/sheet";
import { formatUnreadBadge } from "@/lib/format";
import type { SectionMineMenu } from "./sectionMine";

const ROW = "flex min-h-14 items-center gap-3 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ctl-tint";

/**
 * "MY DECLUTTER" (owner 11-08, the Vinted header): opened from the profile photo on a section screen. The section's
 * own lists, each with its to-do count, then its settings. FTU-0170 (first-time user audit 12-03): the member's own
 * "You" row (photo and name) leads the sheet, so one tap on the photo still reaches You (it used to go straight there). Loaded on the first tap (AppTopBar), never on the first screen. Guard: src/test/declutterHeaderVinted.test.tsx.
 */
export default function MySectionSheet({ menu, open, onOpenChange }: { menu: SectionMineMenu; open: boolean; onOpenChange: (o: boolean) => void }) {
  const close = () => onOpenChange(false);
  const { user, profile } = useCurrentUser();
  const { t: tr } = useLanguage();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" floor className="max-h-[88dvh] overflow-y-auto" data-testid="my-section-sheet">
        <SheetHero title={menu.title} />
        <div className="mt-2 overflow-hidden rounded-[20px] border border-border bg-card">
          <Link to="/profile" onClick={close} data-mine-profile="" className={ROW}>
            {user ? <UserAvatar userId={user.id} src={profile?.avatar_url} name={profile?.full_name} pixelSize={72} alt="" className="h-9 w-9 shrink-0" /> : null}
            <span className="min-w-0 flex-1">
              <span className="block text-ds-16 font-semibold text-foreground">{tr("nav.you")}</span>
              {profile?.full_name ? <span className="block break-words text-ds-14 text-muted-foreground">{profile.full_name}</span> : null}
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        </div>
        <nav aria-label={menu.title} className={`mt-4 overflow-hidden rounded-[20px] border border-border bg-card${menu.settings ? "" : " mb-4"}`}>
          <ul className="divide-y divide-border/60">
            {menu.items.map((i) => (
              <li key={i.key}>
                {/* ERR-14 (audit 12-25): no aria-label. It named the row "Posted" while the row also shows its caption, so voice
                    control could not find what is on screen (WCAG 2.5.3); the row's own words are its name now. */}
                <Link to={i.to} onClick={close} data-mine-item={i.key} className={ROW}>
                  <span className="min-w-0 flex-1 text-ds-16 font-semibold text-foreground">{i.label}
                    {i.caption && <span className="block text-ds-13 font-normal text-muted-foreground" data-mine-caption={i.key}>{i.caption}</span>}</span>
                  {i.quiet !== undefined && i.quiet > 0 && <span aria-hidden className="tabular-nums text-ds-14 text-muted-foreground">{i.quiet}</span>}
                  {i.count !== undefined && i.count > 0 && <span className="sr-only">{`, ${formatUnreadBadge(i.count)} ${tr("nav.toDo")}`}</span>}
                  {i.count !== undefined && i.count > 0 && (
                    <span aria-hidden data-mine-count={i.key} className="min-w-[20px] h-5 rounded-full px-1.5 text-ds-11 font-bold leading-5 text-center" style={{ background: "hsl(var(--alert))", color: "#fff" }}>
                      {formatUnreadBadge(i.count)}
                    </span>
                  )}
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {menu.settings && (
          <div className="mt-4 mb-4 overflow-hidden rounded-[20px] border border-border bg-card divide-y divide-border/60">
            <Link to={menu.settings.to} onClick={close} data-mine-settings="" className={ROW}>
              <Settings className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 text-ds-16 font-semibold text-foreground">{menu.settings.label}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
