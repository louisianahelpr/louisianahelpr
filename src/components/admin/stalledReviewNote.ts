/**
 * FTU-1657: what each side of a stuck job reads when a person marks it
 * reviewed. It lands in their Louisiana Helpr Team thread
 * (admin_send_team_message), so they can answer there.
 */
export function stalledReviewNote(title: string | null | undefined): string {
  const name = title?.trim() || "your job";
  const quoted = title?.trim() ? `"${name}"` : name;
  return `Helpr support is looking at ${quoted}. Your money is safe while we sort it out. We'll message you here with what happens next.`;
}
