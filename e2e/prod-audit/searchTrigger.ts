/**
 * How a folded search opens: ConversationList and friends mark their own trigger; everywhere else is SearchIconButton.tsx.
 * Kept free of Playwright and harness imports so src/test/prodAuditFirewallsPassDeclaredReads.test.ts can read it.
 */
export const SEARCH_TRIGGER = "[data-search-trigger], [data-search-icon]";
