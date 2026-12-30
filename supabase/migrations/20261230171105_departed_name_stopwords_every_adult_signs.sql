-- HOM-10 (20261230171104): two lease notices start with a word the scrub of departed members' names didn't know, "One tenant
-- signed the lease" and "Everyone signed the lease". Someone whose whole name is "One" or "Everyone" would have cut the
-- word out of them. The list is restated from 20261228205859 with those two added. Nothing else changes.
-- MONEY: none. AUTHZ: unchanged. REPLAY-SAFE: applied 3x in src/test/pglite/homesLaw1230.pglite.mjs.
-- Guard: src/test/departedScrubOneWordNames.test.ts.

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
    'Dedupe', 'Deliver', 'Delivered', 'Delivery', 'Deposit', 'Did', 'Dispute', 'Disputed', 'Disputes', 'Don', 'Donation', 'Download', 'Duplicate', 'Dy', 'Each', 'Earlier',
    'Either', 'Electrical', 'Elite', 'Email', 'Emails', 'Emergency', 'Enjoy', 'Errands', 'Escrow', 'Events', 'Every', 'Everyone', 'Exempt', 'Expired', 'Failed', 'Feb', 'February', 'Fencing',
    'Final', 'Finding', 'Finish', 'Fix', 'Flooring', 'Forwarding', 'Free', 'Fri', 'Friday', 'From', 'Full', 'Gave', 'General', 'Geocoded', 'Get', 'Gift',
    'Give', 'Group', 'Guarantee', 'Guests', 'Half', 'Handed', 'Handover', 'Handyman', 'Held', 'Helper', 'Helpr', 'Helprs', 'Home', 'Homes', 'How',
    'Identity', 'Idle', 'If', 'Instant', 'Insurance', 'Is', 'Issue', 'It', 'Item', 'Its', 'Jan', 'January', 'Job', 'Jobs', 'Jul',
    'July', 'Jun', 'June', 'Lapsed', 'Last', 'Late', 'Lease', 'Leave', 'Let', 'License', 'Listing', 'Listings', 'Live', 'Liveness', 'Lost', 'Louisiana',
    'Mar', 'March', 'Marketing', 'Materials', 'May', 'Meet', 'Meeting', 'Meetup', 'Membership', 'Meta', 'Missed', 'Mon', 'Monday', 'Money', 'More',
    'Moving', 'Neighbors', 'Neither', 'New', 'Next', 'No', 'Nobody', 'Nominatim', 'Not', 'Nothing', 'Notification', 'Nov', 'November', 'Now', 'Oct',
    'October', 'Offer', 'On', 'Once', 'One', 'Only', 'Open', 'Order', 'Orders', 'Original', 'Other', 'Others', 'Our', 'Owed', 'Ownership', 'Paid', 'Painting',
    'Part', 'Partial', 'Pay', 'Payment', 'Payout', 'Payouts', 'Permit', 'Persisted', 'Pet', 'Phone', 'Photo', 'Pick', 'Picked', 'Pickup', 'Platform',
    'Please', 'Plumbing', 'Porch', 'Posted', 'Poster', 'Preorder', 'Pressure', 'Price', 'Problem', 'Prod', 'Profiles', 'Property', 'Public', 'Put', 'Quick',
    'Quote', 'Quotes', 'Reading', 'Ready', 'Real', 'Recurring', 'Referral', 'Refund', 'Refunded', 'Registered', 'Removed', 'Rent', 'Repair', 'Repeat', 'Report',
    'Reported', 'Request', 'Reserved', 'Reset', 'Restriction', 'Return', 'Revision', 'Rising', 'Road', 'Roofing', 'Rows', 'Sale', 'Sales', 'Sat', 'Saturday',
    'Save', 'Saved', 'Saving', 'Scheduled', 'See', 'Send', 'Sent', 'Sep', 'Sept', 'September', 'Session', 'Set', 'Setup', 'Shared', 'Ship', 'Shipping',
    'Shop', 'Shops', 'Signature', 'Silent', 'Sold', 'Some', 'Someone', 'Something', 'Special', 'Start', 'Still', 'Storm', 'Stranded', 'Stripe', 'Stuck', 'Subscription',
    'Sun', 'Sunday', 'Support', 'Take', 'Tap', 'Taxable', 'Taxed', 'Tenancy', 'Tenant', 'Test', 'Thank', 'Thanks', 'That', 'The', 'There', 'These',
    'They', 'This', 'Thu', 'Thursday', 'Time', 'Tip', 'Today', 'Trade', 'Transfer', 'Try', 'Tue', 'Tuesday', 'Under', 'Unread', 'Unrecorded',
    'Untagged', 'Upcoming', 'Use', 'User', 'Verification', 'Verified', 'Verify', 'Visit', 'Visits', 'Voice', 'Wait', 'Waiting', 'Was', 'We', 'Wed', 'Wednesday', 'Welding',
    'When', 'Where', 'Work', 'Yard', 'You', 'Your',
    -- Spanish edge-function titles/messages on main (lander 11-12, the guard's scan after rebasing onto #4427):
    'El', 'Enter', 'Enviamos', 'Escriba', 'Estamos', 'Gracias', 'Hay', 'La', 'Los', 'Recibimos', 'Se', 'Su', 'Tenga', 'Toque', 'Una', 'Ya'
  ]::text[];
$fn$;
REVOKE ALL ON FUNCTION public.departed_name_stopwords() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.departed_name_stopwords() TO service_role;
