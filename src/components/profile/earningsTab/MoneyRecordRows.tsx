import { useNavigate } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { ListRow } from "@/components/ui/ListRow";

/**
 * Board 177's two doors from You → Money: "Payout history" (bank payouts, each
 * opening what it carried) and "Receipts" (what left your card, fees owed, tax
 * forms). Payout history is offered only once payouts are set up: without a
 * payout account there are no bank payouts to list.
 */
export function MoneyRecordRows({ showPayouts }: { showPayouts: boolean }) {
  const navigate = useNavigate();
  const rows = [
    ...(showPayouts ? [{ key: "payout_history", title: "Payout history", sub: "Each bank payout and what it carried" }] : []),
    { key: "receipts", title: "Receipts", sub: "What you paid, amounts owed and tax forms" },
  ];
  return (
    <div className="space-y-2" data-money-record-rows="">
      {rows.map((r) => (
        <ListRow
          key={r.key}
          onClick={() => navigate(`/profile?tab=${r.key}`)}
          className="rounded-2xl liquid-glass gap-3 px-4 py-3"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-ds-13 font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>{r.title}</span>
            <span className="block text-ds-11 mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.7)" }}>{r.sub}</span>
          </span>
          {/* Polish audit 11-27 #72: a 20px chevron (the 13px "›" read as a stray mark). */}
          <ChevronRight className="h-5 w-5 shrink-0" style={{ color: "hsl(var(--olivewood) / 0.7)" }} aria-hidden="true" data-money-chevron="" />
        </ListRow>
      ))}
    </div>
  );
}
