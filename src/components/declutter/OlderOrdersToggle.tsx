/**
 * DBU-01: "Show older orders" under the Buying orders and the Selling sales: finished ones from more than 30 days ago.
 * A member who joined less than 30 days ago has none, so it is not offered to them.
 */
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { ErrorState } from "@/components/ui/ErrorState";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { fetchMyOlderOrders } from "@/lib/declutter/olderOrders";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSellTabs";

const MONTH_MS = 30 * 86_400_000;

export function OlderOrdersToggle({ side }: { side: "buyer" | "seller" }) {
  const { user } = useCurrentUser();
  const [params, setParams] = useSearchParams();
  const on = params.get("older") === "1";
  const older = useQuery({ queryKey: ["declutter", "my-older-orders"], queryFn: fetchMyOlderOrders, enabled: on });
  const joined = Date.parse(user?.created_at ?? "");
  if (!on && !(Date.now() - joined > MONTH_MS)) return null;
  const set = (value: boolean) => setParams((p) => {
    const n = new URLSearchParams(p);
    if (value) n.set("older", "1"); else n.delete("older");
    return n;
  }, { replace: true });
  if (on && older.isError) {
    return <ErrorState variant="inline" title={t("dsl.older.failed")} body={declutterErrorMessage(older.error)} onRetry={() => void older.refetch()} />;
  }
  const none = on && older.isSuccess && !older.data.some((l) => l.my_side === side);
  return (
    <div className="space-y-1" data-older-orders={on ? "on" : "off"}>
      {none && <p className="text-ds-13 text-muted-foreground" role="status">{t("dsl.older.none")}</p>}
      <InlineTextButton className="text-ds-13 font-medium underline underline-offset-2" aria-expanded={on} onClick={() => set(!on)}>
        {on && older.isLoading ? t("dsl.older.loading") : on ? t("dsl.older.hide") : t("dsl.older.show")}
      </InlineTextButton>
    </div>
  );
}
