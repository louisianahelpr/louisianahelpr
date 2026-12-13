/**
 * AL-6 (owner 2026-10-28, "Chats saved and filtered"): on a reported Declutter problem the admin reads the handover
 * chat the buyer and seller had while the items waited in the cart, and the questions asked on the items with their
 * answers (declutter_admin_problem_talk, admin only). Who wrote each line is a side, never a name: "Buyer",
 * "Seller", or "Another member" for a question someone else asked. A question the app hid is kept and marked.
 */
import { problemWhen } from "@/lib/declutter/adminProblemWords";
import { useQuery } from "@tanstack/react-query";
import { ErrorState } from "@/components/ui/ErrorState";
import { fetchProblemTalk, type ProblemTalkRow } from "@/lib/declutter/adminProblemCase";
import { SEEDED_FRESH_MS } from "@/lib/declutter/adminProblemSeed";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { OrderTalkMessagePhoto } from "@/components/declutter/OrderTalkPhotoParts";

const SIDE: Record<ProblemTalkRow["side"], string> = { buyer: "Buyer", seller: "Seller", another_member: "Another member" };
const when = (iso: string) => problemWhen(iso) ?? "";

export function ProblemTalk({ problemId }: { problemId: string }) {
  // DEC-604: seeded from the list read when the server carries it, so no read of its own then.
  const talk = useQuery({ queryKey: ["declutter", "admin-problem-talk", problemId], queryFn: () => fetchProblemTalk(problemId), staleTime: SEEDED_FRESH_MS });
  if (talk.isError) {
    return <ErrorState variant="inline" title="The chat couldn't load." body={declutterErrorMessage(talk.error)} onRetry={() => void talk.refetch()} />;
  }
  // Not on the server yet (PGRST202): nothing to show, as before.
  if (talk.isPending || talk.data === null) return null;
  const chat = talk.data.filter((r) => r.kind === "chat");
  const questions = talk.data.filter((r) => r.kind === "question");
  // D2-1 (20261030042545): the buyer and seller's chat AFTER paying, where a problem is usually talked through.
  const orderChat = talk.data.filter((r) => r.kind === "order_chat");
  return (
    <section className="space-y-2" aria-label="Chat and questions" data-problem-talk="">
      <h4 className="text-ds-11 font-semibold uppercase tracking-wide text-muted-foreground">Chat and questions</h4>
      {chat.length === 0 && questions.length === 0 && orderChat.length === 0 ? (
        <p className="text-ds-11 text-muted-foreground">No chat and no questions on these items.</p>
      ) : null}
      {chat.length > 0 && (
        <div className="space-y-1.5">
          <h5 className="text-ds-11 font-medium text-muted-foreground">Chat before payment</h5>
        <ol className="space-y-1.5" aria-label="Handover chat">
          {chat.map((m, i) => (
            <li key={`c${i}`} className="rounded-lg border border-border px-2.5 py-1.5 text-ds-13">
              <span className="block text-ds-11 font-medium text-muted-foreground">{SIDE[m.side]} · {when(m.said_at)}</span>
              <span className="whitespace-pre-line [overflow-wrap:anywhere]">{m.body}</span>
            </li>
          ))}
        </ol>
        </div>
      )}
      {orderChat.length > 0 && (
        <div className="space-y-1.5">
          <h5 className="text-ds-11 font-medium text-muted-foreground">Chat after payment</h5>
          <ol className="space-y-1.5" aria-label="Chat after payment">
            {orderChat.map((o, i) => (
              <li key={`o${i}`} className="rounded-lg border border-border px-2.5 py-1.5 text-ds-13">
                <span className="block text-ds-11 font-medium text-muted-foreground">{SIDE[o.side]} · {when(o.said_at)}</span>
                <span className="whitespace-pre-line [overflow-wrap:anywhere]">{o.body}</span>
                {/* DEC-168: a photo sent in the chat (often with no words), the same thumb the two sides see. */}
                {o.photo_path ? <OrderTalkMessagePhoto path={o.photo_path} /> : null}
              </li>
            ))}
          </ol>
        </div>
      )}
      {questions.length > 0 && (
        <div className="space-y-1.5">
          <h5 className="text-ds-11 font-medium text-muted-foreground">Questions on the items</h5>
        <ol className="space-y-1.5" aria-label="Questions on the items">
          {questions.map((q, i) => (
            <li key={`q${i}`} className="rounded-lg border border-border px-2.5 py-1.5 text-ds-13">
              <span className="block text-ds-11 font-medium text-muted-foreground">
                Question from {SIDE[q.side].toLowerCase()} · {when(q.said_at)}{q.removed ? " · hidden in the app" : ""}
              </span>
              <span className="block whitespace-pre-line [overflow-wrap:anywhere]">{q.body}</span>
              {q.answer ? (
                <span className="mt-1 block whitespace-pre-line text-muted-foreground [overflow-wrap:anywhere]">
                  Seller's answer{q.answered_at ? ` · ${when(q.answered_at)}` : ""}: {q.answer}
                </span>
              ) : (
                <span className="mt-1 block text-ds-11 text-muted-foreground">Not answered.</span>
              )}
            </li>
          ))}
        </ol>
        </div>
      )}
    </section>
  );
}
