/**
 * The first name an email greets a member by ("Hey Jane,"), "there" when there is none or it reads like a role
 * ("Helpr", "Admin", "Test"). One helper for every member email (FTU-1676: admin-user-actions greeted by full name,
 * "Hey Jane Marie Smith,", while send-account-status-email used this first-name rule).
 */
const BLOCKED_NAMES = new Set(['helpr', 'admin', 'support', 'team', 'user', 'customer', 'helper', 'test'])

export function getGreetingName(fullName?: string | null): string {
  const normalized = (fullName || '').trim()
  if (!normalized) return 'there'

  const firstName = normalized.split(/\s+/)[0]?.replace(/[^a-zA-Z'-]/g, '') || ''
  if (!firstName || firstName.length < 2 || BLOCKED_NAMES.has(firstName.toLowerCase())) {
    return 'there'
  }

  return firstName
}
