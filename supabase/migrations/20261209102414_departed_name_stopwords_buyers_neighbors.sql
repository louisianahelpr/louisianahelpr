-- Departed-member scrub stopwords: + 'Buyers', 'Neighbors' (land #5218, 12-09).
--
-- Two new template words the guard's scan finds (src/test/departedScrubOneWordNames.test.ts rebuilds the list from
-- every template and fails on a missing word):
--   'Neighbors'  20261209083513 declutter_listing_submitted_notice (FTU-1782): a live FREE item's notice,
--                '"<name>" is live. Neighbors can see it now.'
--   'Buyers'     the same notice's priced branch: '"<name>" is live. Buyers can see it now.'
-- A departed member whose one-word name is one of these words would have it scrubbed out of the text, so they join
-- the stopword list.
--
-- public.departed_name_stopwords() restated VERBATIM from 20261208010500_departed_name_stopwords_jobs_once_ship.sql (its
-- newest definition), plus the two words, each in alphabetical place (CHANGED 20261209102414).
-- MONEY: none. AUTHZ: none new (service_role only, as before). PRIVACY: two more words a one-word name is never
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
    'Banned', 'Bonus', 'Both', 'Bring', 'Bundle', 'Business', 'Buyer', 'Buyers', 'Cancel', 'Cancellation', 'Cancelled', 'Card', 'Carrier', 'Charge', 'Chargeback',
    'Charging', 'Check', 'Checkout', 'Choose', 'Claims', 'Clawback', 'Cleaning', 'Client', 'Closing', 'Confirm', 'Contact', 'Could', 'Couldn', 'Counter',
    'Credential', 'Crew', 'Cron', 'Custom', 'Daily', 'Dead', 'Dec', 'December', 'Declutter', 'Dedupe', 'Deliver', 'Delivered', 'Delivery', 'Deposit',
    'Did', 'Dispute', 'Disputed', 'Don', 'Donation', 'Download', 'Duplicate', 'Dy', 'Each', 'Earlier', 'Either', 'Elite', 'Email', 'Enjoy',
    'Escrow', 'Every', 'Exempt', 'Expired', 'Failed', 'Feb', 'February', 'Finding', 'Finish', 'Forwarding', 'Free', 'Fri', 'Friday', 'From',
    'Full', 'Gave', 'General', 'Geocoded', 'Gift', 'Give', 'Group', 'Guests', 'Half', 'Handed', 'Handover', 'Held', 'Helper', 'Helpr', 'Helprs',
    'Home', 'Homes', 'Identity', 'Idle', 'If', 'Instant', 'Insurance', 'Is', 'Issue', 'It', 'Item', 'Its', 'Jan', 'January', 'Job', 'Jobs',
    'Jul', 'July', 'Jun', 'June', 'Lapsed', 'Late', 'Lease', 'Let', 'License', 'Listing', 'Listings', 'Live', 'Liveness', 'Lost',
    'Louisiana', 'Mar', 'March', 'Marketing', 'Materials', 'May', 'Meet', 'Meeting', 'Membership', 'Meta', 'Missed', 'Mon', 'Monday', 'Money', 'Neither',
    'Neighbors', 'New', 'Next', 'No', 'Nobody', 'Nominatim', 'Not', 'Nothing', 'Notification', 'Nov', 'November', 'Now', 'Oct', 'October', 'Offer',
    'On', 'Once', 'Only', 'Open', 'Order', 'Original', 'Others', 'Our', 'Owed', 'Ownership', 'Paid', 'Part', 'Partial', 'Pay', 'Payment',
    'Payout', 'Payouts', 'Permit', 'Persisted', 'Phone', 'Photo', 'Pick', 'Picked', 'Pickup', 'Platform', 'Please', 'Porch', 'Posted', 'Poster', 'Preorder',
    'Price', 'Problem', 'Prod', 'Profiles', 'Property', 'Public', 'Put', 'Quick', 'Quote', 'Quotes', 'Reading', 'Real', 'Recurring', 'Referral',
    'Refund', 'Refunded', 'Registered', 'Removed', 'Rent', 'Repair', 'Repeat', 'Report', 'Reported', 'Request', 'Reserved', 'Reset', 'Restriction', 'Return', 'Revision',
    'Rising', 'Road', 'Rows', 'Sale', 'Sales', 'Sat', 'Saturday', 'Save', 'Saved', 'Saving', 'Scheduled', 'See', 'Send', 'Sent', 'Sep',
    'Sept', 'September', 'Session', 'Set', 'Setup', 'Ship', 'Shipping', 'Shops', 'Signature', 'Silent', 'Sold', 'Some', 'Someone', 'Something', 'Start',
    'Stranded', 'Stripe', 'Subscription', 'Sun', 'Sunday', 'Support', 'Take', 'Tap', 'Taxable', 'Taxed', 'Tenancy', 'Tenant', 'Test', 'Thank',
    'Thanks', 'That', 'The', 'These', 'They', 'This', 'Thu', 'Thursday', 'Time', 'Tip', 'Trade', 'Transfer', 'Try', 'Tue',
    'Tuesday', 'Under', 'Unread', 'Unrecorded', 'Untagged', 'Upcoming', 'User', 'Verification', 'Verified', 'Verify', 'Visit', 'Visits', 'Wait', 'Waiting',
    'We', 'Wed', 'Wednesday', 'When', 'Where', 'Work', 'You', 'Your',
    -- Spanish edge-function titles/messages on main (lander 11-12, the guard's scan after rebasing onto #4427):
    'Enter', 'Enviamos', 'Escriba', 'Gracias', 'Recibimos', 'Se', 'Toque'
  ]::text[];
$fn$;
REVOKE ALL ON FUNCTION public.departed_name_stopwords() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.departed_name_stopwords() TO service_role;
