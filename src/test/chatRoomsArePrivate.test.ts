/**
 * SEQ-11 (security audit 12-27): a chat's "online" and "typing" room is private, and the names the app gives rooms are
 * the names the database's rule reads. The rule itself, tried as a third member, is proved in
 * src/test/pglite/audit1227Security.pglite.mjs.
 *
 * @mutate src/hooks/useChatPresence.ts |           config: { private: true, presence: { key: userId } }, |           config: { presence: { key: userId } },
 * @mutate src/pages/messages/chatRoomName.ts | [userId, convo.otherUserId].sort().join("-") | [userId, convo.otherUserId].join("-")
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chatRoomName } from "@/pages/messages/chatRoomName";
import { teamThreadKey } from "@/lib/teamThread";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { walkSource } from "./helpers/walkSource";

const JOB = "11111111-1111-4111-8111-111111111111";
const A = "0aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const sql = blankSqlComments(readFileSync("supabase/migrations/20261228062000_chat_rooms_only_for_the_two_people.sql", "utf8"));

describe("chat rooms", () => {
  it("both people open the same room, and it reads as the database's rule expects", () => {
    const room = `presence-${chatRoomName({ jobId: JOB, otherUserId: B }, A)}`;
    expect(`presence-${chatRoomName({ jobId: JOB, otherUserId: A }, B)}`).toBe(room);
    expect(sql.match(/'\^presence-chat-\[0-9a-f-\]\{36\}-\[0-9a-f-\]\{36\}-\[0-9a-f-\]\{36\}\$'/g)).toHaveLength(2);
    expect(room).toMatch(/^presence-chat-[0-9a-f-]{36}-[0-9a-f-]{36}-[0-9a-f-]{36}$/);
    // substr(topic, 52, 36) and substr(topic, 89, 36), counted from 1.
    expect([room.slice(51, 87), room.slice(88, 124)]).toEqual([A, B]);
    const team = `presence-${chatRoomName({ jobId: teamThreadKey(A), otherUserId: B, teamThread: true } as unknown as Parameters<typeof chatRoomName>[0], A)}`;
    expect(team).toMatch(/^presence-chat-team:[0-9a-f-]{36}$/);
    expect(team.slice(19, 55)).toBe(A);
  });
  it("every presence or broadcast room in the app is private", () => {
    const files = walkSource([join(process.cwd(), "src")]).filter((f) => !/\.test\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(1000);
    const rooms = files.map((f) => readFileSync(f, "utf8")).filter((t) => /\.on\(\s*["'](?:presence|broadcast)["']/.test(t)).map((t) => blankComments(t));
    expect(rooms).toHaveLength(1);
    for (const t of rooms) expect(t).toMatch(/\.channel\([^)]*\{\s*config: \{ private: true,/);
  });
});
