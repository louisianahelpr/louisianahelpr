-- Departed-member scrub stopwords: + the 29 template-initial words the audit train (12-22) added.
--
-- Most are the category labels job_category_label's CASE returns ('Appliance repair', 'Yard work'...), which
-- can now open a saved-search notice; the rest ('Guarantee', 'Shop', 'Special', 'Today'...) open the train's other
-- notices. Without them a departed member whose one-word name is one of these would have that word scrubbed off the
-- start of somebody else's notice (guard: src/test/departedScrubOneWordNames.test.ts).
--
-- public.departed_name_stopwords() restated from 20261217105119_departed_name_stopwords_use_and_still.sql (its newest
-- definition): every word there is kept, 29 are added, in alphabetical place.
-- MONEY: none. AUTHZ: none new (service_role only, as before). PRIVACY: 29 more words a one-word name is never
-- scrubbed for (same accepted risk as the other template words).
-- REPLAY-SAFE: CREATE OR REPLACE; REVOKE/GRANT are idempotent.

CREATE OR REPLACE; REVOKE/GRANT are idempotent.

CREATE OR REPLACE FUNCTION public.departed_name_stopwords()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT ARRAY[
    'About', 'Accept', 'Accepted', 'Account', 'Active', 'Add', 'Admin', 'Affected', 'Agreed', 'All', 'Amount', 'An', 'Another', 'Answer', 'Apple',
    'Appliance', 'Application', 'Approval', 'Approved', 'Apr', 'April', 'Arrival', 'Assembly', 'At', 'Attachment', 'Aug', 'August', 'Auth', 'Auto', 'Back',
    'Background', 'Ban', 'Bank', 'Banned', 'Bonus', 'Book', 'Both', 'Bring', 'Bundle', 'Business', 'Buyer', 'Buyers', 'Cancel', 'Cancellation', 'Cancelled',
    'Card', 'Carpentry', 'Carrier', 'Charge', 'Chargeback', 'Charging', 'Check', 'Checkout', 'Choose', 'Claims', 'Clawback', 'Cleaning', 'Clearing', 'Client', 'Closing',
    'Concrete', 'Confirm', 'Contact', 'Could', 'Couldn', 'Counter', 'Credential', 'Crew', 'Cron', 'Custom', 'Daily', 'Dead', 'Dec', 'December', 'Declutter',
    'Dedupe', 'Deliver', 'Delivered', 'Delivery', 'Deposit', 'Did', 'Dispute', 'Disputed', 'Don', 'Donation', 'Download', 'Duplicate', 'Dy', 'Each', 'Earlier',
    'Either', 'Electrical', 'Elite', 'Email', 'Enjoy', 'Errands', 'Escrow', 'Events', 'Every', 'Exempt', 'Expired', 'Failed', 'Feb', 'February', 'Fencing',
    'Final', 'Finding', 'Finish', 'Fix', 'Flooring', 'Forwarding', 'Free', 'Fri', 'Friday', 'From', 'Full', 'Gave', 'General', 'Geocoded', 'Gift',
    'Give', 'Group', 'Guarantee', 'Guests', 'Half', 'Handed', 'Handover', 'Handyman', 'Held', 'Helper', 'Helpr', 'Helprs', 'Home', 'Homes', 'How',
    'Identity', 'Idle', 'If', 'Instant', 'Insurance', 'Is', 'Issue', 'It', 'Item', 'Its', 'Jan', 'January', 'Job', 'Jobs', 'Jul',
    'July', 'Jun', 'June', 'Lapsed', 'Late', 'Lease', 'Leave', 'Let', 'License', 'Listing', 'Listings', 'Live', 'Liveness', 'Lost', 'Louisiana',
    'Mar', 'March', 'Marketing', 'Materials', 'May', 'Meet', 'Meeting', 'Meetup', 'Membership', 'Meta', 'Missed', 'Mon', 'Monday', 'Money', 'More',
    'Moving', 'Neighbors', 'Neither', 'New', 'Next', 'No', 'Nobody', 'Nominatim', 'Not', 'Nothing', 'Notification', 'Nov', 'November', 'Now', 'Oct',
    'October', 'Offer', 'On', 'Once', 'Only', 'Open', 'Order', 'Original', 'Other', 'Others', 'Our', 'Owed', 'Ownership', 'Paid', 'Painting',
    'Part', 'Partial', 'Pay', 'Payment', 'Payout', 'Payouts', 'Permit', 'Persisted', 'Pet', 'Phone', 'Photo', 'Pick', 'Picked', 'Pickup', 'Platform',
    'Please', 'Plumbing', 'Porch', 'Posted', 'Poster', 'Preorder', 'Pressure', 'Price', 'Problem', 'Prod', 'Profiles', 'Property', 'Public', 'Put', 'Quick',
    'Quote', 'Quotes', 'Reading', 'Ready', 'Real', 'Recurring', 'Referral', 'Refund', 'Refunded', 'Registered', 'Removed', 'Rent', 'Repair', 'Repeat', 'Report',
    'Reported', 'Request', 'Reserved', 'Reset', 'Restriction', 'Return', 'Revision', 'Rising', 'Road', 'Roofing', 'Rows', 'Sale', 'Sales', 'Sat', 'Saturday',
    'Save', 'Saved', 'Saving', 'Scheduled', 'See', 'Send', 'Sent', 'Sep', 'Sept', 'September', 'Session', 'Set', 'Setup', 'Ship', 'Shipping',
    'Shop', 'Shops', 'Signature', 'Silent', 'Sold', 'Some', 'Someone', 'Something', 'Special', 'Start', 'Still', 'Storm', 'Stranded', 'Stripe', 'Subscription',
    'Sun', 'Sunday', 'Support', 'Take', 'Tap', 'Taxable', 'Taxed', 'Tenancy', 'Tenant', 'Test', 'Thank', 'Thanks', 'That', 'The', 'These',
    'They', 'This', 'Thu', 'Thursday', 'Time', 'Tip', 'Today', 'Trade', 'Transfer', 'Try', 'Tue', 'Tuesday', 'Under', 'Unread', 'Unrecorded',
    'Untagged', 'Upcoming', 'Use', 'User', 'Verification', 'Verified', 'Verify', 'Visit', 'Visits', 'Wait', 'Waiting', 'We', 'Wed', 'Wednesday', 'Welding',
    'When', 'Where', 'Work', 'Yard', 'You', 'Your',
    -- Spanish edge-function titles/messages on main (lander 11-12, the guard's scan after rebasing onto #4427):
    'El', 'Enter', 'Enviamos', 'Escriba', 'Gracias', 'Recibimos', 'Se', 'Su', 'Toque', 'Una'
  ]::text[];
$fn$;
REVOKE ALL ON FUNCTION public.departed_name_stopwords() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.departed_name_stopwords() TO service_role;
