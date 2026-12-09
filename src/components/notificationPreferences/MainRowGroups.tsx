import { Fragment, type ReactNode } from "react";
import type { Prefs, Row } from "./types";
import { rows } from "./constants";
import { giveawayColumnsPresent, type ColumnPresence } from "./deployLagColumns";
import { QuoteRemindersRow } from "./QuoteRemindersRow";
import { MessagePreviewRow } from "./MessagePreviewRow";
import { SavedHelprNudgeCard } from "./SavedHelprNudgeCard";
import { NotificationGroupSection } from "./NotificationGroupSection";
import { groupOffCount } from "./groupOffCount";

/** The main rows in their groups, in order (Messages, Jobs, Money, Account, News); each group's rows sit together. */
export function mainRowGroups(columns: ColumnPresence): { group: string; items: Row[] }[] {
  const out: { group: string; items: Row[] }[] = [];
  for (const item of rows) {
    // The Giveaway reminders row (20261119200128) waits for its columns, like the Declutter and Shops groups.
    if (item.key === "giveaway_reminders" && !giveawayColumnsPresent(columns)) continue;
    const group = item.group ?? "";
    const last = out[out.length - 1];
    if (last && last.group === group) last.items.push(item);
    else out.push({ group, items: [item] });
  }
  return out.filter((g) => g.items.length > 0);
}

/**
 * The main switches on Notification settings, one NotificationGroupSection per group (F103 headers, folding since the
 * V-358 review, fix queue Q3-16). Moved out of NotificationPreferences so that file stays under the size ratchet.
 * "Show message text in alerts" sits right under Messages (Messages audit M6). FTU-0507 (audit 12-3): the poster-side
 * rows sit inside the Jobs group: quote reminders right after "Job offers", the saved-Helpr nudge (a push-only
 * opt-in) right after "Helpr's progress".
 */
export function MainRowGroups({ prefs, columns, renderRow, shownOn, emailMasterEnabled, toggle, loaded, savingKey, locked, saving }: {
  prefs: Prefs;
  columns: ColumnPresence;
  renderRow: (item: Row) => ReactNode;
  shownOn: (key: keyof Prefs) => boolean;
  emailMasterEnabled: boolean;
  toggle: (key: keyof Prefs) => void | Promise<void>;
  loaded: boolean;
  savingKey: string | null;
  locked: boolean;
  saving: boolean;
}) {
  const renderItem = (item: Row) => {
    if (item.key === "new_offers") return (
      <Fragment key={item.key}>
        {renderRow(item)}
        <QuoteRemindersRow
          loaded={loaded}
          savingKey={savingKey}
          checked={prefs.email_quote_reminders && emailMasterEnabled}
          onToggle={() => toggle("email_quote_reminders")}
          disabled={locked || !emailMasterEnabled || !columns.email_quote_reminders}
          dimmed={!emailMasterEnabled}
          saving={saving}
        />
      </Fragment>
    );
    if (item.key === "work_status") return (
      <Fragment key={item.key}>
        {renderRow(item)}
        <SavedHelprNudgeCard prefs={prefs} toggle={toggle} locked={locked} saving={saving} savingKey={savingKey} loaded={loaded} />
      </Fragment>
    );
    return item.key !== "messages" ? <Fragment key={item.key}>{renderRow(item)}</Fragment> : (
      <Fragment key={item.key}>
        {renderRow(item)}
        {columns.message_preview && (
          <MessagePreviewRow
            loaded={loaded}
            savingKey={savingKey}
            checked={prefs.message_preview && prefs.messages && prefs.push_enabled}
            onToggle={() => void toggle("message_preview")}
            disabled={locked || !prefs.messages || !prefs.push_enabled}
            dimmed={!prefs.messages || !prefs.push_enabled}
            saving={saving}
          />
        )}
      </Fragment>
    );
  };
  return (
    <>
      {mainRowGroups(columns).map(({ group, items }) => {
        // The quote reminders email sits in Jobs, so the Jobs header counts it (the page summary does too).
        const extra: (keyof Prefs)[] = group === "Jobs" && columns.email_quote_reminders ? ["email_quote_reminders"] : [];
        return (
          <NotificationGroupSection key={`group-${group}`} group={group} off={groupOffCount(prefs, items, shownOn, extra)}>
            {items.map(renderItem)}
          </NotificationGroupSection>
        );
      })}
    </>
  );
}
