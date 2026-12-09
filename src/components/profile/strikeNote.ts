/**
 * The member's part of a stored strike note. An admin strike is stored as "[<reason slug>] <note> (bypass: previous
 * strike forgiven)"; only the note is for the member. Shared by the standing page (WarningsTab's memberNote) and the
 * locked-out screen (AccountBanned, FTU-1632), so both read the same words. No imports: it rides the ban screen's chunk.
 */
export function strikeNoteForMember(description: string | null | undefined): string | null {
  const note = (description ?? "").replace(/^\s*\[[^\]]*\]\s*/, "").replace(/\s*\(bypass:[^)]*\)\s*$/, "").trim();
  return note || null;
}
