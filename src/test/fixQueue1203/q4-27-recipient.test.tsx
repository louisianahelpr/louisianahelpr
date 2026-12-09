/**
 * Fix queue 12-03, packet Q4-27 (gift cards), second pass (the first is q4-27.test.tsx). FTU-0679 + FTU-1370 (merged repeat): the recipient search shows each
 * member's public town and join month, so two "Ashley B." can be told apart, and the picked chip asks for one look
 * before paying. The SQL half is proved red/green in PGlite:
 *   src/test/pglite/giftRecipientSearchTownAndSince.pglite.mjs (NEW_MIGRATION=skip -> 4 FAIL)
 *
 * @mutate src/pages/profile/giftCards/recipientDetail.ts |   if (town) parts.push(town); |
 * @mutate src/pages/profile/giftCards/RecipientPicker.tsx |           {wordInLang("gc.rp.checkPerson", "Check it's the right person before you pay.")} |
 * @mutate supabase/migrations/20261208023012_gift_recipient_search_town_and_since.sql |   SELECT p.user_id, d.name, p.avatar_url, nullif(trim(p.location), ''), p.created_at |   SELECT p.user_id, d.name, p.avatar_url, NULL::text, NULL::timestamptz
 */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { RecipientPicker, type RecipientMatch } from "@/pages/profile/giftCards/RecipientPicker";
import { recipientDetail } from "@/pages/profile/giftCards/recipientDetail";

const rpcResult = { data: [] as RecipientMatch[], error: null as { message: string } | null };

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: vi.fn(() => Promise.resolve(rpcResult)) },
}));

const ASH1: RecipientMatch = { user_id: "u1", full_name: "Ashley B.", avatar_url: null, location: "Lafayette", member_since: "2026-10-05T15:00:00Z" };
const ASH2: RecipientMatch = { user_id: "u2", full_name: "Ashley B.", avatar_url: null, location: "Houma", member_since: "2026-11-12T15:00:00Z" };

function Picker(props: Partial<React.ComponentProps<typeof RecipientPicker>> = {}) {
  return (
    <RecipientPicker
      selected={null}
      onSelect={vi.fn()}
      onClearSelected={vi.fn()}
      mode="search"
      onModeChange={vi.fn()}
      emailValue=""
      onEmailChange={vi.fn()}
      emailValid={false}
      isSelfGiftEmail={false}
      {...props}
    />
  );
}

/** The newest CREATE of search_profiles_by_name in the migrations (any dollar tag), comments blanked. */
function newestSearchFn(): { file: string; stmt: string } {
  const dir = resolve(__dirname, "../../../supabase/migrations");
  let found: { file: string; stmt: string } | null = null;
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    const sql = blankSqlComments(readFileSync(resolve(dir, f), "utf8"));
    for (const m of sql.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.search_profiles_by_name\s*\(/gi)) {
      const rest = sql.slice(m.index);
      const open = /\bAS\s+(\$\w*\$)/i.exec(rest);
      if (!open) continue;
      const end = rest.indexOf(open[1], open.index + open[0].length);
      found = { file: f, stmt: rest.slice(0, end) };
    }
  }
  if (!found) throw new Error("search_profiles_by_name not found");
  return found;
}

describe("Q4-27 gift card recipient search", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpcResult.data = [];
    rpcResult.error = null;
  });

  it("FTU-0679 the newest search_profiles_by_name returns the public town and join date, never email", () => {
    const { file, stmt } = newestSearchFn();
    expect(file >= "20261208023012", file).toBe(true);
    expect(stmt).toMatch(/RETURNS\s+TABLE\s*\(\s*user_id uuid,\s*full_name text,\s*avatar_url text,\s*location text,\s*member_since timestamp with time zone\)/i);
    expect(stmt).toMatch(/nullif\(trim\(p\.location\), ''\),\s*p\.created_at/);
    expect(stmt).not.toMatch(/\bemail\b(?!_verified)/i);
  });

  it("FTU-0679 recipientDetail builds 'Town · since Mon YYYY' and drops what is missing", () => {
    expect(recipientDetail(ASH1)).toBe("Lafayette · since Oct 2026");
    expect(recipientDetail({ location: "  ", member_since: "2026-11-12T15:00:00Z" })).toBe("since Nov 2026");
    expect(recipientDetail({ location: "Houma", member_since: null })).toBe("Houma");
    expect(recipientDetail({ location: null, member_since: "not a date" })).toBeNull();
    expect(recipientDetail({})).toBeNull();
  });

  it("FTU-0679 FTU-1370 two members with one 'First L.' show different detail lines in the results", async () => {
    rpcResult.data = [ASH1, ASH2];
    render(<Picker />);
    fireEvent.change(screen.getByLabelText("Recipient — name or email"), { target: { value: "Ash" } });
    await waitFor(() => expect(screen.getAllByText("Ashley B.")).toHaveLength(2), { timeout: 1000 });
    expect(screen.getByText("Lafayette · since Oct 2026")).toBeInTheDocument();
    expect(screen.getByText("Houma · since Nov 2026")).toBeInTheDocument();
  });

  it("FTU-1370 the picked chip shows the town and asks for a look before paying", () => {
    render(<Picker selected={ASH1} />);
    expect(screen.getByText("Lafayette · since Oct 2026")).toBeInTheDocument();
    const check = screen.getByText("Check it's the right person before you pay.");
    expect(check.textContent).not.toMatch(/—|!/);
  });

  it("FTU-0679 FTU-1370 the new strings have Spanish", async () => {
    const { esAccount } = await import("@/lib/i18n/esAccount");
    const es = esAccount as Record<string, string>;
    expect(es["gc.rp.since"]).toBe("desde {date}");
    expect(es["gc.rp.checkPerson"]).toBeTruthy();
  });
});
