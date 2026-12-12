/**
 * Fix queue 1203, packet Q5-05 (Declutter item page: share card, questions).
 * SQL behaviour (DEC-070, FTU-1081, DEC-064): src/test/pglite/q505ItemCardPickupBlockedSold.pglite.mjs
 * (red with NEW_MIGRATION=skip, green with 20261211190300 applied 3x). Link previews run the REAL api/share.ts.
 *
 * @mutate api/share.ts |     ? `From a neighbor${from}. Pick up, or get it delivered from $5. Pay safely on Louisiana Helpr.` |     ? `From a neighbor${from} on Louisiana Helpr. Pick it up nearby.`
 * @mutate api/share.ts |     title: "Not found — Helpr", |     title: "Page not found — Louisiana Helpr",
 * @mutate api/share.ts |Hire local help or buy and sell on Louisiana Helpr. |Find local shops and Helprs on Louisiana Helpr.
 * @mutate api/share.ts |      title: "Find a Helpr — Helpr", |      title: "Louisiana Helpr — Louisiana's local partner.",
 * @mutate src/components/declutter/SellerQuestionsToAnswer.tsx | new Set(["live", "paused", "reserved"]) | new Set(["live", "paused"])
 * @mutate src/components/declutter/DeclutterQuestions.tsx | questions.isLoading ? t("dq.headingPlain") : t("dq.heading", { n: list.length }) | t("dq.heading", { n: questions.isLoading ? 0 : list.length })
 * @mutate src/components/declutter/DeclutterQuestions.tsx | isSeller && !listingDown && !closed ? | isSeller && !listingDown ?
 * @mutate supabase/migrations/20261212020643_ftud_139_sold_elsewhere_card_and_category.sql |          AND ((SELECT auth.uid()) IS NULL OR NOT public.are_users_blocked(i.seller_id, (SELECT auth.uid())))\n |
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { ensureOgShellSnapshot } from "../helpers/ogShellSnapshot";
import { blankSqlComments } from "../helpers/blankNonCode";
import { newestFunction } from "../helpers/parityReaders";

const q = vi.hoisted(() => ({
  questions: [] as unknown[],
  pending: false,
  items: [] as { id: string; title: string; status: string }[],
  unanswered: [] as unknown[],
  card: null as unknown,
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: () => undefined, error: () => undefined }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "s1" }, isReady: true }) }));
vi.mock("@/lib/declutter/api", () => ({
  fetchQuestions: () => (q.pending ? new Promise(() => undefined) : Promise.resolve(q.questions)),
  fetchSellerCard: async () => ({ name: "Marie Thibodeaux", avatarUrl: null, joinedAt: null }),
  fetchMyQuestionIds: async () => new Set<string>(),
  askQuestion: async () => "q9",
  answerQuestion: async () => "2026-10-20",
  fetchUnansweredQuestions: async (ids: string[]) => (q.unanswered as { item_id: string }[]).filter((r) => ids.includes(r.item_id)),
}));
vi.mock("@/components/declutter/myItemsQuery", () => ({
  myItemsQuery: (uid: string) => ({ queryKey: ["q505-mine", uid], queryFn: async () => q.items }),
}));
vi.mock("@/lib/declutter/aiReply", () => ({
  requestSuggestedReply: async () => ({ reply: "x", needsSeller: false }),
  suggestedReplyErrorMessage: () => "",
}));
vi.mock("@/lib/declutter/managerMode", () => ({ useManagerLabels: () => ({ data: new Map() }) }));
vi.mock("@/components/ReportDialog", () => ({ default: () => null }));

import { DeclutterQuestions } from "@/components/declutter/DeclutterQuestions";
import { QuestionsToAnswer } from "@/components/declutter/SellerQuestionsToAnswer";

const read = (p: string) => readFileSync(resolve(p), "utf8");
const TODAY = new Date().toISOString();
const ASKED = [{ id: "q2", item_id: "i1", question: "Will it fit in an SUV?", answer: null, created_at: TODAY, answered_at: null }];
const wrap = (ui: JSX.Element) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{ui}</MemoryRouter>
  </QueryClientProvider>
);

describe("Q5-05 questions on the item page", () => {
  it("DEC-063: the Questions heading carries no count while the list loads, then the real count", async () => {
    q.pending = true;
    const { unmount } = render(wrap(<DeclutterQuestions itemId="i1" sellerId="s1" isSeller={false} canAsk />));
    expect(await screen.findByRole("heading", { name: "Questions" })).toBeInTheDocument();
    expect(screen.queryByText(/Questions \(0\)/)).toBeNull();
    unmount();
    q.pending = false;
    q.questions = ASKED;
    render(wrap(<DeclutterQuestions itemId="i1" sellerId="s1" isSeller={false} canAsk />));
    expect(await screen.findByRole("heading", { name: "Questions (1)" })).toBeInTheDocument();
    cleanup();
  });

  it("DEC-068: on a sold listing an unanswered question has no Answer button and no 'waiting' line, and says 'not answered'", async () => {
    q.pending = false;
    q.questions = ASKED;
    render(wrap(<DeclutterQuestions itemId="i1" sellerId="s1" isSeller canAsk={false} closed />));
    expect(await screen.findByText("Asked by a neighbor today · not answered")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Answer" })).toBeNull();
    expect(screen.queryByText(/waiting for/)).toBeNull();
    expect(screen.queryByText(/relist/)).toBeNull();
    cleanup();
    // A live listing is unchanged: the seller still gets Answer and "waiting for your answer".
    render(wrap(<DeclutterQuestions itemId="i1" sellerId="s1" isSeller canAsk={false} />));
    expect(await screen.findByText("Asked by a neighbor today · waiting for your answer")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Answer" })).toBeInTheDocument();
    cleanup();
    // The item page passes closed for every over status and never for withdrawn (that one says "relist it to answer").
    const view = read("src/components/declutter/DeclutterItemView.tsx");
    expect(view).toContain('closed={["sold", "completed", "removed", "rejected", "ended", "sold_elsewhere"].includes(it.status)}');
    expect(view).toContain('listingDown={it.status === "withdrawn"}');
  });

  it("DEC-068: a question on a reserved listing shows in To answer; a sold one does not", async () => {
    q.items = [
      { id: "r1", title: "Reserved lamp", status: "reserved" },
      { id: "s1", title: "Sold chair", status: "sold" },
    ];
    q.unanswered = [
      { id: "qa", item_id: "r1", question: "Is the shade included?", created_at: TODAY },
      { id: "qb", item_id: "s1", question: "Still have the cushion?", created_at: TODAY },
    ];
    render(wrap(<QuestionsToAnswer userId="u1" />));
    expect(await screen.findByText("Is the shade included?")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Still have the cushion?")).toBeNull());
    cleanup();
  });

  it("DEC-063 DEC-068: the new words exist in English and Spanish", () => {
    expect(read("src/lib/i18n/enQuestions.ts")).toContain('"dq.headingPlain": "Questions"');
    expect(read("src/lib/i18n/enQuestions.ts")).toContain('"dq.notAnswered": "not answered"');
    expect(read("src/lib/i18n/esQuestions.ts")).toContain('"dq.headingPlain": "Preguntas"');
    expect(read("src/lib/i18n/esQuestions.ts")).toContain('"dq.notAnswered": "sin responder"');
  });
});

describe("Q5-05 link previews (api/share.ts)", () => {
  let handler: { fetch: (req: Request) => Promise<Response> };
  const ITEM = "3f2a1b0c-1111-4222-8333-444455556666";
  beforeAll(async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "anon-key");
    vi.stubGlobal("fetch", async (url: string) => {
      if (String(url).endsWith("/rpc/declutter_public_item_card")) {
        return new Response(JSON.stringify(q.card), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response("null", { status: 200, headers: { "Content-Type": "application/json" } });
    });
    ensureOgShellSnapshot(resolve("."));
    const sharePath = ["..", "..", "..", "api", "share"].join("/");
    handler = (await import(/* @vite-ignore */ sharePath)).default;
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const desc = async (url: string) => {
    const html = await (await handler.fetch(new Request(url))).text();
    return { html, desc: html.match(/<meta property="og:description" content="([^"]*)"/)?.[1] ?? "" };
  };
  const item = (extra: Record<string, unknown>) => {
    q.card = { title: "Oak rocking chair", price_cents: 2500, area_label: "Lafayette", photo_id: null, ...extra };
    return desc(`https://www.louisianahelpr.com/api/share?_og=declutter&_id=${ITEM}`);
  };

  it("DEC-070 FTU-1081: the preview never says 'pick it up nearby'; a no-pickup item says get it delivered (no claim about who delivers)", async () => {
    expect((await item({ pickup: false })).desc).toBe("From a neighbor in Lafayette. Pay safely on Louisiana Helpr and get it delivered.");
    expect((await item({ pickup: true })).desc).toBe("From a neighbor in Lafayette. Pick up, or get it delivered from $5. Pay safely on Louisiana Helpr.");
    // An answer from before the card carried `pickup` reads as pickup.
    expect((await item({})).desc).toContain("Pick up, or get it delivered from $5.");
    expect((await item({ price_cents: 0, pickup: true })).desc).toBe("Free from a neighbor in Lafayette on Louisiana Helpr. Ask for it, then pick it up.");
    expect((await item({ price_cents: 0, pickup: false })).desc).toContain("get it delivered");
    expect(read("api/share.ts")).not.toContain("Pick it up nearby");
  });

  it("FTU-0219: a /helprs link previews as the Helpr directory, not the home page", async () => {
    const { html } = await desc("https://www.louisianahelpr.com/helprs");
    expect(html).toContain("<title>Find a Helpr — Helpr</title>");
    expect(html).toContain('<meta property="og:description" content="Find a Louisiana Helpr by skill and town, see their reviews, and offer them a job at your price."');
    expect(html).not.toContain("Louisiana&#39;s local partner.");
    const vercel = JSON.parse(read("vercel.json")) as { rewrites: { source: string; destination: string }[] };
    const first = vercel.rewrites.findIndex((r) => r.source === "/helprs");
    expect(vercel.rewrites[first].destination).toBe("/api/share?_og=helprs");
    expect(first).toBeLessThan(vercel.rewrites.findIndex((r) => r.destination === "/index.html"));
  });

  it("FTU-0895: the card for a dead shop link does not send people to find local shops", async () => {
    const { desc: d } = await desc("https://www.louisianahelpr.com/shops/00000000-0000-4000-8000-000000000000");
    expect(d).toBe("This shop may be paused or closed. Hire local help or buy and sell on Louisiana Helpr.");
  });

  it("FTU-1619: the server's 404 tab title is the one the app keeps", async () => {
    const res = await handler.fetch(new Request("https://www.louisianahelpr.com/api/share?_og=notfound"));
    expect(res.status).toBe(404);
    const html = await res.text();
    expect(html).toContain("<title>Not found — Helpr</title>");
    expect(html).toContain('<meta property="og:title" content="Not found"');
    expect(read("src/pages/info/NotFound.tsx")).toContain('title: "Not found — Helpr"');
  });
});

describe("Q5-05 migration (DEC-070, DEC-064)", () => {
  const body = (name: string) => blankSqlComments(newestFunction(name).body).replace(/\s+/g, " ");
  it("DEC-070: the item card says whether it can be picked up, from the handover ways", () => {
    expect(newestFunction("declutter_public_item_card").file).toContain("20261211190300");
    expect(body("declutter_public_item_card")).toContain("'pickup', (v_i.handovers IS NULL OR v_i.handovers && ARRAY['porch','meetup']::text[])");
  });
  it("DEC-064: the sold rule hides a sold item from a member blocked with its seller", () => {
    // FTUD-139 (20261212020643) restates the rule (adds sold_elsewhere) and keeps the block check.
    expect(newestFunction("declutter_item_sold_visible").file).toContain("20261212020643");
    const rule = body("declutter_item_sold_visible");
    expect(rule).toContain("p_item_id IS NOT NULL");
    expect(rule).toContain("AND ((SELECT auth.uid()) IS NULL OR NOT public.are_users_blocked(i.seller_id, (SELECT auth.uid())))");
  });
});
