-- Departed-member scrub stopwords: + 'Add' (land #5157, 12-06).
--
-- 20261203231748_payout_notices_say_what_happened.sql added a payout notice whose title starts with the literal
-- 'Add your bank to get your $...' (the no_account case). A departed member whose one-word name is "Add" would have
-- that word scrubbed out of the notice, so the word joins the stopword list, as the guard asks
-- (src/test/departedScrubOneWordNames.test.ts rebuilds the list from every template and fails on a missing word).
--
-- public.departed_name_stopwords() restated VERBATIM from 20261204072421_departed_name_stopwords_photo.sql
-- (its newest definition), plus 'Add' in alphabetical order (CHANGED 20261206134500).
-- MONEY: none. AUTHZ: none new (service_role only, as before). PRIVACY: one more word a one-word name is never
-- scrubbed for (same accepted risk as the other template words).
-- REPLAY-SAFE: CREATE OR REPLACE; REVOKE/GRANT are idempotent.

CREATE OR REPLACE FUNCTION public.departed_name_stopwords()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT ARRAY[
    'About', 'Accept', 'Accepted', 'Account', 'Active', 'Add', 'Admin', 'Affected', 'Agreed', 'All', 'Amount', 'An', 'Another', 'Answer', 'Apple',
    'Application', 'Approval', 'Approved', 'Apr', 'April', 'Arrival', 'Attachment', 'Aug', 'August', 'Auth', 'Back', 'Background', 'Ban', 'Bank',
    'Banned', 'Bonus', 'Both', 'Bring', 'Bundle', 'Business', 'Buyer', 'Cancel', 'Cancellation', 'Cancelled', 'Card', 'Carrier', 'Charge', 'Chargeback',
    'Charging', 'Check', 'Checkout', 'Choose', 'Claims', 'Clawback', 'Cleaning', 'Client', 'Closing', 'Confirm', 'Contact', 'Could', 'Couldn', 'Counter',
    'Credential', 'Crew', 'Cron', 'Custom', 'Daily', 'Dead', 'Dec', 'December', 'Declutter', 'Dedupe', 'Deliver', 'Delivered', 'Delivery', 'Deposit',
    'Did', 'Dispute', 'Disputed', 'Don', 'Donation', 'Download', 'Duplicate', 'Dy', 'Each', 'Earlier', 'Either', 'Elite', 'Email', 'Enjoy',
    'Escrow', 'Every', 'Exempt', 'Expired', 'Failed', 'Feb', 'February', 'Finding', 'Finish', 'Forwarding', 'Free', 'Fri', 'Friday', 'From',
    'Full', 'Gave', 'General', 'Geocoded', 'Gift', 'Give', 'Group', 'Guests', 'Half', 'Handover', 'Held', 'Helper', 'Helpr', 'Helprs',
    'Home', 'Homes', 'Identity', 'Idle', 'If', 'Instant', 'Insurance', 'Issue', 'It', 'Item', 'Its', 'Jan', 'January', 'Job',
    'Jul', 'July', 'Jun', 'June', 'Lapsed', 'Late', 'Lease', 'Let', 'License', 'Listing', 'Listings', 'Live', 'Liveness', 'Lost',
    'Louisiana', 'Mar', 'March', 'Marketing', 'Materials', 'May', 'Meet', 'Membership', 'Meta', 'Missed', 'Mon', 'Monday', 'Money', 'Neither',
    'New', 'Next', 'No', 'Nobody', 'Nominatim', 'Not', 'Nothing', 'Notification', 'Nov', 'November', 'Now', 'Oct', 'October', 'Offer',
    'On', 'Only', 'Open', 'Order', 'Original', 'Others', 'Our', 'Owed', 'Ownership', 'Paid', 'Part', 'Partial', 'Pay', 'Payment',
    'Payout', 'Payouts', 'Permit', 'Persisted', 'Phone', 'Photo', 'Pick', 'Picked', 'Pickup', 'Platform', 'Please', 'Porch', 'Posted', 'Poster', 'Preorder',
    'Price', 'Problem', 'Prod', 'Profiles', 'Property', 'Public', 'Put', 'Quick', 'Quote', 'Quotes', 'Reading', 'Real', 'Recurring', 'Referral',
    'Refund', 'Refunded', 'Removed', 'Rent', 'Repair', 'Repeat', 'Report', 'Reported', 'Request', 'Reserved', 'Reset', 'Restriction', 'Return', 'Revision',
    'Rising', 'Road', 'Rows', 'Sale', 'Sales', 'Sat', 'Saturday', 'Save', 'Saved', 'Scheduled', 'See', 'Send', 'Sent', 'Sep',
    'Sept', 'September', 'Session', 'Set', 'Setup', 'Shipping', 'Shops', 'Signature', 'Silent', 'Sold', 'Some', 'Someone', 'Something', 'Start',
    'Stranded', 'Stripe', 'Subscription', 'Sun', 'Sunday', 'Support', 'Take', 'Tap', 'Taxable', 'Taxed', 'Tenancy', 'Tenant', 'Test', 'Thank',
    'Thanks', 'That', 'The', 'These', 'They', 'This', 'Thu', 'Thursday', 'Time', 'Tip', 'Trade', 'Transfer', 'Try', 'Tue',
    'Tuesday', 'Under', 'Unread', 'Unrecorded', 'Untagged', 'Upcoming', 'User', 'Verification', 'Verified', 'Verify', 'Visit', 'Visits', 'Wait', 'Waiting',
    'We', 'Wed', 'Wednesday', 'When', 'Where', 'Work', 'You', 'Your',
    -- Spanish edge-function titles/messages on main (lander 11-12, the guard's scan after rebasing onto #4427):
    'Enter', 'Escriba', 'Recibimos', 'Se', 'Toque'
  ]::text[];
$fn$;
REVOKE ALL ON FUNCTION public.departed_name_stopwords() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.departed_name_stopwords() TO service_role;
