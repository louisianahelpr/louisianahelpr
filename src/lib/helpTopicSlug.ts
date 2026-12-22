/**
 * The Help center's anchor slug for a topic (HelpCenter's topicSlug; the guard checks they agree). Its own file so
 * Browse's "How it works" link does not download Support's question matching with the first screen (Q178, 12-22).
 */
export function helpTopicSlug(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
