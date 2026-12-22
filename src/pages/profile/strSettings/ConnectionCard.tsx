import {
  Home, CalendarOff, RefreshCw, Trash2, CheckCircle, AlertCircle, Clock, Loader2, Pencil,
} from "lucide-react";
import { wordInLang } from "@/lib/i18n/inLang";
import { Button } from "@/components/ui/button";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import type { StrConnection } from "./types";
import { PLATFORM_LABELS } from "./types";
import { cardStyle, formatSyncTime } from "./strSettingsHelpers";

// ---------------------------------------------------------------------------
// Connection card
// ---------------------------------------------------------------------------
interface ConnectionCardProps {
  conn: StrConnection;
  onSync: (id: string) => void;
  /** Asks the page to confirm removal — never removes directly. */
  onRequestRemove: (conn: StrConnection) => void;
  /** FTU-0635: opens this calendar's settings to change in place (focusUrl: the link field, from "Fix link"). */
  onEdit: (conn: StrConnection, focusUrl: boolean) => void;
  syncing: boolean;
  removing: boolean;
}

export function ConnectionCard({ conn, onSync, onRequestRemove, onEdit, syncing, removing }: ConnectionCardProps) {
  // THREE states, not two. A connection that has never synced carries
  // `last_synced_at: null` AND `last_sync_error: null` — which the old
  // two-way split (`hasError ? error : ok`) rendered as a SAGE GREEN CHECK
  // beside the words "Never synced". Every calendar was born looking healthy,
  // because the row is inserted with both columns null, so the reassuring
  // tick appeared before a single fetch had happened and stayed there if the
  // cron never ran. A status icon that cannot say "don't know yet" is a claim
  // nothing checks.
  const hasError = !!conn.last_sync_error;
  const neverSynced = !hasError && !conn.last_synced_at;
  const statusColor = hasError
    ? "hsl(var(--burnt-sienna))"
    : neverSynced
      ? "hsl(var(--olivewood) / 0.7)"
      : "hsl(var(--sage))";
  const StatusIcon = hasError ? AlertCircle : neverSynced ? Clock : CheckCircle;

  return (
    <div className="rounded-ds-md p-4 space-y-3" style={cardStyle}>
      {/* Header row. It WRAPS: the name keeps at least 10rem before the sync
          status drops to its own line. Unwrapped, "Sync failed — reconnect?"
          left the property name 4 letters at 375 ("Proo…", seen on prod
          2026-10-12 proving Q1119), so a host could not tell which calendar
          had failed. src/test/strConnectionNameKeepsRoom.test.ts. */}
      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
        <div className="flex items-center gap-2 min-w-0 flex-[1_1_10rem]">
          {/* Platform badge */}
          <span
            className="shrink-0 rounded-full px-2 py-0.5 font-sans font-semibold uppercase text-ds-10"
            style={{
              letterSpacing: "0.1em",
              background: "hsl(var(--bark) / 0.1)",
              color: "hsl(var(--bark))",
              border: "0.5px solid hsl(var(--bark) / 0.3)",
            }}
          >
            {conn.platform === "other" ? wordInLang("jt.str.platformOther", PLATFORM_LABELS.other) : PLATFORM_LABELS[conn.platform]}
          </span>
          <p
            className="font-display font-semibold truncate text-ds-15"
            style={{ color: "hsl(var(--ink-deep))" }}
          >
            {conn.property_name || wordInLang("jt.str.unnamedProperty", "Unnamed property")}
          </p>
        </div>
        {/* Sync status */}
        <div className="flex items-center gap-1 shrink-0">
          <StatusIcon className="w-3.5 h-3.5" style={{ color: statusColor }} />
          <span className="text-ds-12" style={{ color: statusColor }}>
            {hasError ? wordInLang("str.card.syncFailed", "Sync failed") : formatSyncTime(conn.last_synced_at)}
          </span>
          {/* FTU-0635: "reconnect?" had nothing to tap. Fix link opens Edit with the link field ready. */}
          {hasError && (
            <InlineTextButton
              data-str-fix-link=""
              onClick={() => onEdit(conn, true)}
              className="ml-1 text-ds-12 font-semibold"
            >
              {wordInLang("str.card.fixLink", "Fix link")}
            </InlineTextButton>
          )}
        </div>
      </div>

      {/* Address */}
      {conn.property_address && (
        <p className="text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {conn.property_address}
        </p>
      )}

      {/* Error message */}
      {hasError && (
        <div
          className="rounded-ds-md px-3 py-2"
          style={{
            background: "hsl(var(--burnt-sienna) / 0.08)",
            border: "0.5px solid hsl(var(--burnt-sienna) / 0.22)",
          }}
        >
          <p className="text-ds-12" style={{ color: "hsl(var(--burnt-sienna))" }}>
            {conn.last_sync_error}
          </p>
        </div>
      )}

      {/* What this connection actually does — gated on `auto_create_cleaning`.
          str-ical-sync only imports a checkout inside `if (conn.auto_create_cleaning)`,
          so a host who connected with the toggle off gets checkout syncing and
          nothing else; promising cleaning jobs there is a lie they'd only
          discover by a cleaner never showing up. Q768: it DRAFTS them (a
          notice per checkout opens Post a Job pre-filled); nothing is posted
          unpaid.

          cleaning_budget is a FLAT per-job budget — AddCalendarForm labels it
          "Cleaning budget ($)" and Post a Job pre-fills it as the job's
          budget — never an hourly rate, so no "/hr" suffix here. */}
      {conn.auto_create_cleaning ? (
        <div
          className="flex items-center gap-2 rounded-ds-md px-3 py-2"
          style={{ background: "hsl(var(--burnt-sienna) / 0.08)", border: "0.5px solid hsl(var(--burnt-sienna) / 0.2)" }}
        >
          <Home className="w-3.5 h-3.5 shrink-0" style={{ color: "hsl(var(--bark))" }} />
          <span className="text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {wordInLang("jt.str.drafts", "Drafts")} <strong style={{ color: "hsl(var(--ink-deep))" }}>{wordInLang("jt.str.cleaningJobs", "cleaning jobs")}</strong>{" "}
            {/* Null budget means the host never set one — say so instead of
                fabricating an $80 figure Post a Job won't use. */}
            {conn.cleaning_budget != null ? (
              <>{wordInLang("jt.str.at", "at")} <strong style={{ color: "hsl(var(--ink-deep))" }}>${conn.cleaning_budget}</strong></>
            ) : (
              <>{wordInLang("jt.str.budgetNotSet", "(budget not set)")}</>
            )}
          </span>
        </div>
      ) : (
        <div
          className="flex items-start gap-2 rounded-ds-md px-3 py-2"
          style={{ background: "hsl(var(--olivewood) / 0.06)", border: "0.5px solid hsl(var(--olivewood) / 0.15)" }}
        >
          <CalendarOff className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.8)" }} />
          <span className="text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {/* FTU-0635: str-ical-sync imports nothing with this off, so say that, and where to turn it on. */}
            {wordInLang("str.card.offBody", "No cleaning jobs from this calendar. Turn on “Draft a cleaning job” in Edit.")}
          </span>
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center gap-2 pt-0.5">
        <Button
          size="sm"
          variant="outline"
          className="flex-1 text-ds-13"
          disabled={syncing}
          onClick={() => onSync(conn.id)}
          style={{ height: 36 }}
        >
          {syncing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          {syncing ? wordInLang("jt.str.syncing", "Syncing…") : wordInLang("jt.str.syncNow", "Sync now")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-str-edit=""
          className="shrink-0 text-ds-13"
          style={{ height: 36 }}
          onClick={() => onEdit(conn, false)}
        >
          <Pencil className="w-3.5 h-3.5" />
          {wordInLang("str.card.edit", "Edit")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={wordInLang("jt.str.removeCalendarConnection", "Remove calendar connection")}
          disabled={removing}
          className="w-11 shrink-0 px-0 text-[hsl(var(--burnt-sienna))]"
          style={{ height: 36 }}
          onClick={() => onRequestRemove(conn)}
        >
          {removing ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Trash2 className="w-4 h-4" />
          )}
        </Button>
      </div>
    </div>
  );
}
