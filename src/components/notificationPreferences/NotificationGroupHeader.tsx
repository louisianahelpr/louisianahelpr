import { ChevronDown } from "lucide-react";
import { ListRow } from "@/components/ui/ListRow";
import { notifPrefGroup } from "@/lib/i18n/notifPrefWords";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enNotifPrefs";
// F103 (owner UI audit 11-09): the header over each group of rows on Notification settings (Messages, Jobs, Money,
// Account), in the Declutter group's own heading style. V-358 review (fix queue Q3-16): the header is the button that
// folds the group, and says "All on" or "2 off" so a member can tell which part needs them without opening it.
// The fold button is the shared ListRow (OWN-SHARED: no hand-made <button>), flush with the group's rows.
export function NotificationGroupHeader({ group, label, off, open, onToggle, controls }: {
  /** The group (a main row group's English name, or an id such as "declutter"); data-notification-group carries it. */
  group: string;
  /** The group's name when it has its own key (Job reminders, Declutter, Shops); otherwise the `np.g.<group>` word. */
  label?: string;
  off: number;
  open: boolean;
  onToggle: () => void;
  controls: string;
}) {
  return (
    <h2 className="font-sans font-semibold text-ds-13 mb-0" style={{ color: "hsl(var(--ink-deep))" }}>
      <ListRow
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={controls}
        data-notification-group={group}
        className="justify-start gap-2 rounded-lg px-0 py-0"
      >
        <span className="flex-1 min-w-0">{label ?? notifPrefGroup(group)}</span>
        {/* A space for screen readers ("Shops, All on"); a flex row draws no gap for it. */}
        {" "}
        <span className="shrink-0 font-normal text-ds-13 text-muted-foreground" data-group-status="">
          {off === 0 ? t("np.grp.allOn") : off === 1 ? t("np.grp.oneOff") : t("np.grp.off", { n: off })}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`w-4 h-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          style={{ color: "hsl(var(--muted-foreground))" }}
        />
      </ListRow>
    </h2>
  );
}
