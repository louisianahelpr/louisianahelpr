// Who am I talking to? — the one question the Messages inbox exists to answer.
//
// Two real defects, both observed on a signed-in device, motivate this file:
//
//  1. A thread rendered a name from one person and an avatar from another. The
//     loader built the name and the avatar into two SEPARATE `Map`s; nothing
//     structurally tied them to the same row, so they were free to disagree.
//  2. A thread whose counterparty id happened to be a `profiles.id` rather than
//     an auth `user_id` resolved to nothing and fell through to the literal
//     word "User". `messages.sender_id` / `receiver_id` carry no foreign key,
//     so both kinds of id genuinely occur — prod has such a thread today.
//
// The tests below pin the invariant that fixes both: for a conversation the
// loader could resolve, the displayed name and the avatar come out of ONE
// profile record, and neither is the unresolved-person fallback.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";

const rpcMock = vi.fn();
const fromMock = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => fromMock(table),
    rpc: (fn: string, args: unknown) => rpcMock(fn, args),
  },
}));

vi.mock("@/lib/userBlocks", () => ({
  getBlockedUserIds: async () => new Set<string>(),
}));
vi.mock("@/lib/messageAttachments", () => ({
  getMessageAttachmentSignedUrls: async () => ({}),
  isImageMime: () => false,
  getMessageAttachmentSignedUrl: async () => null,
}));
vi.mock("@/lib/threadMutes", () => ({
  getMutedThreadMap: async () => new Map(),
  threadMuteKey: (jobId: string, otherUserId: string) => `${jobId}_${otherUserId}`,
}));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

import { fetchConversations, buildDeepLinkPlaceholder, CONVERSATION_NOT_FOUND } from "./loadConversations";
import { ConversationRow } from "@/components/messages/ConversationRow";
import { avatarInitials } from "@/lib/avatarImage";

// Real prod ids, so the fixture describes the exact shape that broke.
const ME = "76b07824-9b41-4741-a4c4-4f8de362f682";
const CAMILLE_AUTH = "11111111-1111-1111-1111-111111111101";
const ELI_AUTH = "11111111-1111-1111-1111-111111111104";
// Marie's PROFILE id — a different uuid from her auth id (…-103). The seeded
// thread on job …0008 stores this in `receiver_id`, which is what used to make
// her thread resolve to "User".
const MARIE_AUTH = "11111111-1111-1111-1111-111111111103";
const MARIE_PROFILE = "9de6198d-0949-45bd-bc8e-389dd666401f";

const CAMILLE_AVATAR = "https://cdn.example.test/camille.png";
const MARIE_AVATAR = "https://cdn.example.test/marie.png";

/** Chainable, awaitable stand-in for a PostgREST query builder. */
function makeBuilder(response: unknown) {
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "or", "order", "limit", "in", "eq", "not", "maybeSingle"]) {
    builder[method] = () => builder;
  }
  builder.then = (
    onFulfilled?: (value: unknown) => unknown,
    onRejected?: (reason: unknown) => unknown,
  ) => Promise.resolve(response).then(onFulfilled, onRejected);
  return builder;
}

function message(over: Record<string, unknown>) {
  return {
    id: `m-${Math.random()}`,
    job_id: "job-1",
    sender_id: ME,
    receiver_id: CAMILLE_AUTH,
    content: "See you then",
    read: true,
    created_at: "2026-08-17T10:00:00.000Z",
    attachment_url: null,
    attachment_mime: null,
    is_system: false,
    ...over,
  };
}

/** The rows `get_safe_profiles` returns once it resolves by either id. */
const PROFILE_ROWS = [
  {
    user_id: CAMILLE_AUTH,
    profile_id: "1e4e62f3-a809-4a6d-a5f9-cf045d36fd8f",
    full_name: "Camille Robicheaux",
    avatar_url: CAMILLE_AVATAR,
  },
  {
    user_id: ELI_AUTH,
    profile_id: "6bdc1f67-ae1f-46a0-8edf-4035629a6147",
    full_name: "Eli Thibodeaux",
    // No photo — this is the row whose avatar falls back to initials, which is
    // what lets the render test below compare initials against the name.
    avatar_url: null,
  },
  {
    user_id: MARIE_AUTH,
    profile_id: MARIE_PROFILE,
    full_name: "Marie Hebert",
    avatar_url: MARIE_AVATAR,
  },
];

let messagesResponse: unknown;
let profilesResponse: unknown;

beforeEach(() => {
  fromMock.mockReset();
  rpcMock.mockReset();

  messagesResponse = { data: [], error: null };
  profilesResponse = { data: PROFILE_ROWS, error: null };

  fromMock.mockImplementation((table: string) => {
    if (table === "messages") return makeBuilder(messagesResponse);
    if (table === "jobs") {
      return makeBuilder({
        data: [
          { id: "job-1", title: "Fix the fence", status: "open", customer_id: ME },
          { id: "job-2", title: "Move a couch", status: "open", customer_id: ME },
          { id: "job-3", title: "Walk the dog", status: "open", customer_id: ME },
        ],
        error: null,
      });
    }
    return makeBuilder({ data: [], error: null });
  });

  rpcMock.mockImplementation(async (fn: string) => {
    if (fn === "get_safe_profiles") return profilesResponse;
    return { data: [], error: null };
  });
});

const thumbRef = () => ({ current: false });

describe("fetchConversations — counterparty identity", () => {
  it("resolves auth-user-id threads to the real person, name and avatar from the same profile", async () => {
    messagesResponse = {
      data: [
        message({ job_id: "job-1", receiver_id: CAMILLE_AUTH }),
        message({ job_id: "job-2", sender_id: ELI_AUTH, receiver_id: ME }),
      ],
      error: null,
    };

    const convos = await fetchConversations(ME, thumbRef());
    const byId = new Map(convos.map((c) => [c.otherUserId, c]));

    // Real names, not the fallback.
    expect(byId.get(CAMILLE_AUTH)?.otherUserName).toBe("Camille R.");
    expect(byId.get(ELI_AUTH)?.otherUserName).toBe("Eli T.");

    // …and the avatar on each row belongs to THAT person. This is the
    // assertion the two-map version could not make: Camille's row must not
    // carry Eli's face, and vice versa.
    expect(byId.get(CAMILLE_AUTH)?.otherUserAvatarUrl).toBe(CAMILLE_AVATAR);
    expect(byId.get(ELI_AUTH)?.otherUserAvatarUrl).toBeNull();
    for (const c of convos) {
      expect(c.otherUserName).not.toBe("User");
      expect(c.otherUserName).not.toBe("A neighbor");
    }
  });

  it("resolves a thread whose participant id is a profiles.id, not an auth id", async () => {
    // The real prod row: `receiver_id` holds Marie's profile PK.
    messagesResponse = {
      data: [message({ job_id: "job-3", receiver_id: MARIE_PROFILE })],
      error: null,
    };

    const [convo] = await fetchConversations(ME, thumbRef());

    expect(convo.otherUserName).toBe("Marie H.");
    // Same record backs the face — resolving by the second key must not hand
    // back a name with a missing or mismatched avatar.
    expect(convo.otherUserAvatarUrl).toBe(MARIE_AVATAR);
  });

  it("surfaces a failed profile lookup instead of renaming every thread 'User'", async () => {
    messagesResponse = {
      data: [message({ job_id: "job-1", receiver_id: CAMILLE_AUTH })],
      error: null,
    };
    profilesResponse = { data: null, error: { message: "permission denied" } };

    // An inbox full of anonymous rows looks loaded but answers nothing. The
    // query must fail loudly so the page can offer a retry.
    await expect(fetchConversations(ME, thumbRef())).rejects.toThrow(
      "permission denied",
    );
  });
});

describe("ConversationRow — the avatar agrees with the name", () => {
  it("draws its initial from the same resolved profile as the displayed name", async () => {
    messagesResponse = {
      data: [message({ job_id: "job-2", sender_id: ELI_AUTH, receiver_id: ME })],
      error: null,
    };
    const [convo] = await fetchConversations(ME, thumbRef());

    const { container } = render(
      <ConversationRow
        convo={convo}
        currentUserId={ME}
        openConvo={vi.fn()}
      />,
    );

    // The name the row shows.
    expect(screen.getByText("Eli T.")).toBeInTheDocument();

    // The monogram in the avatar circle. It has no photo, so the fallback
    // is what renders — and it must be Eli's, not some other person's (the
    // observed bug drew "DG" beside "Eli T."). The row renders the shared
    // UserAvatar now (a dead avatar_url used to paint a broken-image glyph
    // here), so the monogram is `avatarInitials(name)` — "ET" — rather than
    // the single hand-rolled `charAt(0)` it used to be.
    const avatar = container.querySelector<HTMLElement>(".rounded-full.w-11, .w-11.rounded-full");
    expect(avatar).not.toBeNull();
    const initial = within(avatar!).getByText(/^[A-Z]{1,2}$/).textContent;
    expect(initial).toBe(avatarInitials(convo.otherUserName));
    // Both derive from one string, so they cannot disagree — assert the
    // relationship, not just the literal.
    expect(initial?.charAt(0)).toBe(convo.otherUserName.charAt(0).toUpperCase());
    // And it is a real person's initial, not the fallback's.
    expect(initial?.charAt(0)).not.toBe("U");
    expect(initial?.charAt(0)).not.toBe("A");
  });
});

// The poster-first composer lock is meant to hold only while an application is
// PENDING. It used to key off "not the poster", so it survived acceptance and
// silenced the hired helper mid-job — while `public.can_message_in_job` (the
// WITH CHECK on the messages INSERT policy) would have accepted the write.
// These pin the flag the lock now reads, so the client can never drift back to
// being stricter than the RLS rule it mirrors.
describe("fetchConversations — viewerIsAssignedHelper mirrors can_message_in_job", () => {
  const POSTER = CAMILLE_AUTH;

  /**
   * One fixture job per case, served the way PROD now serves it: as TWO reads.
   *
   * `jobs.offered_to_helper_id` is no longer selectable by a signed-in client
   * (20260915045110, owner decision 2026-09-14) — the loader gets it from
   * `get_job_offer_targets`, which returns a row only when the caller is the
   * poster or the offeree. So the jobs read here DROPS the column exactly as
   * PostgREST would, and the RPC answers from the same fixture rows, scoped to
   * the viewer. A mock that kept handing the column back on the job row would
   * pass while the app read `undefined` in prod.
   */
  function withJobs(rows: Record<string, unknown>[]) {
    fromMock.mockImplementation((table: string) => {
      if (table === "messages") return makeBuilder(messagesResponse);
      if (table === "jobs") {
        const readable = rows.map((r) => {
          const copy = { ...r };
          delete copy.offered_to_helper_id;
          return copy;
        });
        return makeBuilder({ data: readable, error: null });
      }
      return makeBuilder({ data: [], error: null });
    });
    rpcMock.mockImplementation(async (fn: string) => {
      if (fn === "get_safe_profiles") return profilesResponse;
      if (fn === "get_job_offer_targets") {
        return {
          data: rows
            .filter((r) => r.offered_to_helper_id && (r.customer_id === ME || r.offered_to_helper_id === ME))
            .map((r) => ({ job_id: r.id, offered_to_helper_id: r.offered_to_helper_id })),
          error: null,
        };
      }
      return { data: [], error: null };
    });
  }

  beforeEach(() => {
    messagesResponse = {
      data: [message({ job_id: "job-1", sender_id: ME, receiver_id: POSTER })],
      error: null,
    };
  });

  it("is true when the viewer is the job's assigned helper", async () => {
    withJobs([
      { id: "job-1", title: "Mow a corner lot", status: "in_progress", customer_id: POSTER, helper_id: ME, offered_to_helper_id: null },
    ]);
    const [convo] = await fetchConversations(ME, thumbRef());
    expect(convo.viewerIsPoster).toBe(false);
    expect(convo.viewerIsAssignedHelper).toBe(true);
  });

  it("is true when the job is merely OFFERED to the viewer", async () => {
    withJobs([
      { id: "job-1", title: "Mow a corner lot", status: "open", customer_id: POSTER, helper_id: null, offered_to_helper_id: ME },
    ]);
    const [convo] = await fetchConversations(ME, thumbRef());
    expect(convo.viewerIsAssignedHelper).toBe(true);
  });

  it("is FALSE for a pending applicant — the poster-first lock must still apply", async () => {
    withJobs([
      { id: "job-1", title: "Mow a corner lot", status: "open", customer_id: POSTER, helper_id: null, offered_to_helper_id: null },
    ]);
    const [convo] = await fetchConversations(ME, thumbRef());
    expect(convo.viewerIsPoster).toBe(false);
    expect(convo.viewerIsAssignedHelper).toBe(false);
  });

  // Audit 11-20 night #22: since 20261120205350 an offered, not yet accepted Helpr cannot read the jobs row.
  function hiddenJob(row: Record<string, unknown>) {
    withJobs([row]);
    fromMock.mockImplementation((table: string) => {
      if (table === "messages") return makeBuilder(messagesResponse);
      if (table === "jobs") return makeBuilder({ data: table === "jobs" ? [] : null, error: null });
      return makeBuilder({ data: [], error: null });
    });
  }

  it("is true for a direct-offer Helpr who cannot read the jobs row yet", async () => {
    hiddenJob({ id: "job-1", title: "Mow a corner lot", status: "open", customer_id: POSTER, helper_id: null, offered_to_helper_id: ME });
    const [convo] = await fetchConversations(ME, thumbRef());
    expect(convo.viewerIsAssignedHelper).toBe(true);
  });

  it("is true for a Helpr hired through an application who cannot read the jobs row yet", async () => {
    hiddenJob({ id: "job-1", title: "Mow a corner lot", status: "open", customer_id: POSTER, helper_id: ME, offered_to_helper_id: null });
    const base = rpcMock.getMockImplementation()!;
    rpcMock.mockImplementation(async (fn: string, args: unknown) =>
      fn === "get_jobs_for_my_applications" ? { data: [{ id: "job-1", helper_id: ME }], error: null } : base(fn, args));
    const [convo] = await fetchConversations(ME, thumbRef());
    expect(convo.viewerIsAssignedHelper).toBe(true);
  });

  // UI-05 (audit 12-25).
  // @mutate src/pages/messages/messagesData/loadConversations.ts | hiredLater ? hiredLater.known : await hiredRead | hiredLater ? await hiredRead : await hiredRead
  it("with someone to tell later, the list does not wait for my applications, and they are told when it lands", async () => {
    hiddenJob({ id: "job-1", title: "Mow a corner lot", status: "open", customer_id: POSTER, helper_id: ME, offered_to_helper_id: null });
    const base = rpcMock.getMockImplementation()!;
    let answer: (v: unknown) => void = () => {};
    rpcMock.mockImplementation((fn: string, args: unknown) =>
      fn === "get_jobs_for_my_applications" ? new Promise((ok) => { answer = ok; }) : base(fn, args));
    const found = vi.fn();
    const [convo] = await fetchConversations(ME, thumbRef(), { known: new Set(), found });
    expect(convo.viewerIsAssignedHelper).toBe(false); // the read is still out
    expect(found).not.toHaveBeenCalled();
    answer({ data: [{ id: "job-1", helper_id: ME }], error: null });
    await vi.waitFor(() => expect(found).toHaveBeenCalledWith(new Set(["job-1"])));
    // A refetch starts from what is known, so an open chat is never locked again while it asks.
    const [again] = await fetchConversations(ME, thumbRef(), { known: new Set(["job-1"]), found });
    expect(again.viewerIsAssignedHelper).toBe(true);
  });

  it("stays FALSE for an applicant on a hidden job who was not hired", async () => {
    hiddenJob({ id: "job-1", title: "Mow a corner lot", status: "open", customer_id: POSTER, helper_id: null, offered_to_helper_id: null });
    const base = rpcMock.getMockImplementation()!;
    rpcMock.mockImplementation(async (fn: string, args: unknown) =>
      fn === "get_jobs_for_my_applications" ? { data: [{ id: "job-1", helper_id: null }], error: null } : base(fn, args));
    const [convo] = await fetchConversations(ME, thumbRef());
    expect(convo.viewerIsAssignedHelper).toBe(false);
  });

  it("deep link: a Helpr hired through an application, jobs row hidden, keeps a working composer", async () => {
    fromMock.mockImplementation(() => makeBuilder({ data: null, error: null }));
    rpcMock.mockImplementation(async (fn: string) => {
      if (fn === "get_safe_profiles") return profilesResponse;
      if (fn === "get_jobs_for_my_applications") return { data: [{ id: "job-1", helper_id: ME }], error: null };
      return { data: [], error: null };
    });
    const convo = await buildDeepLinkPlaceholder(ME, "job-1", POSTER);
    expect("problem" in convo).toBe(false);
    if ("problem" in convo) return;
    expect(convo.viewerIsAssignedHelper).toBe(true);
  });

  it("does not mistake the poster for the assigned helper", async () => {
    withJobs([
      { id: "job-1", title: "Mow a corner lot", status: "in_progress", customer_id: ME, helper_id: POSTER, offered_to_helper_id: null },
    ]);
    const [convo] = await fetchConversations(ME, thumbRef());
    expect(convo.viewerIsPoster).toBe(true);
    expect(convo.viewerIsAssignedHelper).toBe(false);
  });
});

// Who am I talking to: the profile-id fallback key is what stops a thread
// keyed by `profiles.id` falling through to the unresolved-person label.
// @mutate src/pages/messages/messagesData/loadConversations.ts | if (!p.profile_id \|\| byId.has(p.profile_id)) continue; | continue;
// The composer lock must release for a helper the job is merely OFFERED to,
// exactly as can_message_in_job does.
// @mutate src/pages/messages/messagesData/loadConversations.ts | offerTargets.get(v.jobId) === uid \|\| | false \|\|

// docs/OPEN.md Q333: a stale `?jobId=&userId=<deleted id>` link opened an empty
// thread with a LIVE composer addressed to the deleted id. With no profile but
// the job still there, the server is asked whether the person deleted their
// account; if so the placeholder is the job's deleted-account thread
// (otherUserId null, read-only notice). A missing profile alone is not
// "deleted" (banned and unverified people look the same), so the person is
// kept when the server says no.
// @mutate src/pages/messages/messagesData/loadConversations.ts | otherUserId: counterpartyDeleted ? null : deepLinkUserId, | otherUserId: deepLinkUserId,
// @mutate src/pages/messages/messagesData/loadConversations.ts | !profileFound && (await fetchCounterpartyDeleted(deepLinkJobId, deepLinkUserId)) === true; | false;
describe("buildDeepLinkPlaceholder — a link to a deleted account (Q333)", () => {
  const GONE = "22222222-2222-2222-2222-222222222299";
  function setup(deleted: boolean) {
    fromMock.mockImplementation((table: string) =>
      table === "jobs"
        ? makeBuilder({ data: { id: "job-1", title: "Fix the fence", status: "open", customer_id: ME, helper_id: null }, error: null })
        : makeBuilder({ data: [], error: null }),
    );
    rpcMock.mockImplementation(async (fn: string) => {
      if (fn === "get_safe_profiles") return { data: [], error: null };
      if (fn === "get_thread_counterparty_deleted") return { data: deleted, error: null };
      return { data: [], error: null };
    });
  }

  it("opens the job's deleted-account thread, never a sendable one, when the server says the account was deleted", async () => {
    setup(true);
    const convo = await buildDeepLinkPlaceholder(ME, "job-1", GONE);
    expect("problem" in convo).toBe(false);
    if ("problem" in convo) return;
    expect(convo.otherUserId).toBeNull();
    expect(convo.otherUserName).toBe("Former member");
    expect(rpcMock).toHaveBeenCalledWith("get_thread_counterparty_deleted", { _job_id: "job-1", _other: GONE });
  });

  it("keeps the person when the profile is hidden but the account still exists (banned, unverified)", async () => {
    setup(false);
    const convo = await buildDeepLinkPlaceholder(ME, "job-1", GONE);
    if ("problem" in convo) throw new Error(convo.problem);
    expect(convo.otherUserId).toBe(GONE);
  });

  it("never asks when the profile resolved", async () => {
    setup(true);
    rpcMock.mockImplementation(async (fn: string) =>
      fn === "get_safe_profiles"
        ? { data: [PROFILE_ROWS[0]], error: null }
        : { data: fn === "get_thread_counterparty_deleted" ? true : [], error: null },
    );
    const convo = await buildDeepLinkPlaceholder(ME, "job-1", CAMILLE_AUTH);
    if ("problem" in convo) throw new Error(convo.problem);
    expect(convo.otherUserId).toBe(CAMILLE_AUTH);
    expect(rpcMock).not.toHaveBeenCalledWith("get_thread_counterparty_deleted", expect.anything());
  });
});

// NOID-20 "a job" label (lead 2026-10-31): a job row security hides from a former participant is named from
// get_message_thread_job_titles (participants only, migration 20261101014031), never "a job" when the server knows.
// @mutate src/pages/messages/messagesData/loadConversations.ts |     jobTitle: jobMap.get(v.jobId)?.title \|\| threadTitles.get(v.jobId) \|\| "Untitled job", |     jobTitle: jobMap.get(v.jobId)?.title \|\| "Untitled job",
// @mutate src/lib/messageThreadJobTitles.ts |   for (const r of (data ?? []) as Array<{ job_id: string; title: string \| null }>) if (r.title) out.set(r.job_id, r.title); |
describe("fetchConversations — a thread's job title when row security hides the job (NOID-20)", () => {
  it("names the thread from the participant-only title read, and keeps 'Untitled job' (FTU-0484) when the server has none", async () => {
    messagesResponse = {
      data: [
        message({ job_id: "job-hidden", sender_id: ME, receiver_id: CAMILLE_AUTH, created_at: "2026-08-17T11:00:00.000Z" }),
        message({ job_id: "job-gone", sender_id: ME, receiver_id: ELI_AUTH, created_at: "2026-08-17T10:00:00.000Z" }),
      ],
      error: null,
    };
    rpcMock.mockImplementation(async (fn: string, args: unknown) => {
      if (fn === "get_safe_profiles") return profilesResponse;
      if (fn === "get_message_thread_job_titles") {
        expect((args as { p_job_ids: string[] }).p_job_ids.sort()).toEqual(["job-gone", "job-hidden"]);
        return { data: [{ job_id: "job-hidden", title: "Haul the old shed" }], error: null };
      }
      return { data: [], error: null };
    });
    const convos = await fetchConversations(ME, thumbRef());
    expect(convos.find((c) => c.jobId === "job-hidden")?.jobTitle).toBe("Haul the old shed");
    expect(convos.find((c) => c.jobId === "job-gone")?.jobTitle).toBe("Untitled job");
  });

  it("degrades quietly to 'Untitled job' while the function is not deployed (PGRST202)", async () => {
    messagesResponse = { data: [message({ job_id: "job-hidden" })], error: null };
    rpcMock.mockImplementation(async (fn: string) =>
      fn === "get_safe_profiles" ? profilesResponse : fn === "get_message_thread_job_titles" ? { data: null, error: { code: "PGRST202", message: "not found" } } : { data: [], error: null },
    );
    const [c] = await fetchConversations(ME, thumbRef());
    expect(c.jobTitle).toBe("Untitled job");
  });
});

// Audit 11-10 F448: a chat link whose `with=` is my OWN id opened an empty "Say hello" thread for the job with me as
// the other person, a live message box and the wrong price. My own id names no conversation: the builder says so
// (the caller toasts the problem and leaves the inbox alone) and never asks the server for a profile or job.
// @mutate src/pages/messages/messagesData/loadConversations.ts |   if (deepLinkUserId === uid) return { problem: CONVERSATION_NOT_FOUND }; |
describe("buildDeepLinkPlaceholder — with= is my own id (F448)", () => {
  it("says the conversation cannot be found and reads nothing", async () => {
    fromMock.mockImplementation(() =>
      makeBuilder({ data: { id: "job-1", title: "Fix the fence", status: "open", customer_id: ME, helper_id: null }, error: null }),
    );
    rpcMock.mockImplementation(async () => ({ data: [], error: null }));
    const convo = await buildDeepLinkPlaceholder(ME, "job-1", ME);
    expect(convo).toEqual({ problem: CONVERSATION_NOT_FOUND });
    expect(CONVERSATION_NOT_FOUND).toBe("We can't find this conversation.");
    expect(rpcMock).not.toHaveBeenCalled();
    expect(fromMock).not.toHaveBeenCalled();
  });
});
