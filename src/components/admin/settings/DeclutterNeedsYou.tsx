/**
 * FTUD-209 (12-11): Admin > Declutter was ten cards in one long scroll, with safety and money below Review. This short
 * "Needs you" summary sits at the top: how many problems, sales waiting on a check, waiting orders and listings to
 * review there are, in that order, each a button that scrolls to its card. It makes no request of its own: each count
 * is read from the card's own query (same key), so it shows once that card has loaded and never a stale guess.
 * Guard: src/components/admin/AdminDeclutter.test.tsx.
 */
import { skipToken, useQuery } from "@tanstack/react-query";
import { useFeature } from "@/hooks/useFeature";
import { AdminCard } from "../AdminViewShell";

const ROWS = [
  { key: "admin-problems", anchor: "dcl-problems", one: "problem to decide", many: "problems to decide" },
  { key: "admin-flagged-sales", anchor: "dcl-flagged", one: "sale waiting on a check", many: "sales waiting on a check" },
  { key: "admin-waiting-orders", anchor: "dcl-waiting", one: "waiting order", many: "waiting orders" },
  { key: "admin-pending", anchor: "dcl-review", one: "listing to review", many: "listings to review" },
] as const;

function useCount(key: string, includeTest: boolean): number | null {
  const q = useQuery<unknown>({ queryKey: ["declutter", key, includeTest ? "with-test" : "real-only"], queryFn: skipToken });
  // A card whose read is not on the server yet holds null: nothing waits there.
  if (q.status !== "success") return null;
  return Array.isArray(q.data) ? q.data.length : 0;
}

export function DeclutterNeedsYou({ includeTest = false }: { includeTest?: boolean }) {
  // The Review card reads nothing while the 'declutter' switch is off, so it has nothing waiting then.
  const reviewOn = useFeature("declutter");
  const review = useCount(ROWS[3].key, includeTest);
  const counts = [
    useCount(ROWS[0].key, includeTest),
    useCount(ROWS[1].key, includeTest),
    useCount(ROWS[2].key, includeTest),
    reviewOn ? review : 0,
  ];
  const known = counts.every((n) => n !== null);
  const total = counts.reduce<number>((a, n) => a + (n ?? 0), 0);
  const go = (anchor: string) => document.getElementById(anchor)?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  return (
    <AdminCard title="Needs you">
      {total === 0 ? (
        <p className="text-sm text-muted-foreground" role={known ? undefined : "status"}>{known ? "Nothing needs you right now." : "Loading…"}</p>
      ) : (
        <ul className="flex flex-wrap gap-2" data-needs-you-list="">
          {ROWS.map((r, i) => {
            const n = counts[i];
            if (!n) return null;
            return (
              <li key={r.key}>
                <button type="button" onClick={() => go(r.anchor)}
                  className="rounded-full border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {n} {n === 1 ? r.one : r.many}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </AdminCard>
  );
}
