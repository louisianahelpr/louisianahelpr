import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { formatName } from "@/lib/utils";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";
import { formatCents } from "./earningsTabHelpers";
import type { EarnedTip } from "./types";

const FIRST = 5;

/**
 * JOB-394: which job each tip came from, and who left it. The summary card above gives one tips total, so a Helpr could
 * not tell which job earned it. Same rows and same range as that total, newest first; each line opens the tip's page.
 * A name that cannot be read leaves "Tip · $X" (same height), never an error.
 */
export function TipsByJob({ tips, jobs }: { tips: readonly EarnedTip[]; jobs: readonly { id: string; title: string }[] }) {
  const { t } = useLanguage();
  const [all, setAll] = useState(false);
  const tipperIds = [...new Set(tips.map((r) => r.tipper_id).filter((id): id is string => !!id))].sort();
  const names = useQuery({
    queryKey: ["tips-by-job-names", tipperIds],
    enabled: tipperIds.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const rows = (unwrap(await supabase.rpc("get_safe_profiles", { user_ids: tipperIds })) ?? []) as { user_id: string; full_name: string | null }[];
      return Object.fromEntries(rows.map((r) => [r.user_id, formatName(r.full_name, "")]));
    },
  });
  const titles = new Map(jobs.map((j) => [j.id, j.title]));
  const rows = tips
    .filter((r) => titles.has(r.job_id))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  if (rows.length === 0) return null;
  const line = "flex min-h-11 flex-col justify-center py-2";
  return (
    <section className="rounded-ds-md liquid-glass px-3.5 py-2" aria-labelledby="tips-by-job" data-tips-by-job="">
      <h3 id="tips-by-job" className="font-display font-bold leading-tight text-ds-17 pt-1.5" style={{ color: "hsl(var(--ink-deep))" }}>
        {t("mny.tipsByJob")}
      </h3>
      <ul className="divide-y divide-border">
        {(all ? rows : rows.slice(0, FIRST)).map((r, i) => {
          const name = r.tipper_id ? names.data?.[r.tipper_id] : "";
          const amount = formatCents(Math.round(r.amount * 100));
          const body = (
            <>
              <span className="font-sans font-semibold text-ds-14 truncate" style={{ color: "hsl(var(--ink-deep))" }}>{titles.get(r.job_id)}</span>
              <span className="font-sans text-ds-13 tabular-nums" style={{ color: "hsl(var(--olivewood) / 0.9)" }}>
                {name ? t("mny.tipFrom", { name, amount }) : t("mny.tipLine", { amount })}
              </span>
            </>
          );
          return (
            <li key={r.id ?? `${r.job_id}-${i}`}>
              {r.id
                ? <Link to={`/tips/${r.id}`} className={`${line} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}>{body}</Link>
                : <div className={line}>{body}</div>}
            </li>
          );
        })}
      </ul>
      {!all && rows.length > FIRST && (
        <button type="button" onClick={() => setAll(true)} className="min-h-11 text-ds-13 font-semibold underline underline-offset-2 text-foreground">
          {t("mny.tipsAll", { n: rows.length })}
        </button>
      )}
    </section>
  );
}
