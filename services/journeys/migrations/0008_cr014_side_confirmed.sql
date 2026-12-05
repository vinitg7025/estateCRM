-- journeys CR-014 step 2 (additive): records facts sideConfirmed. An Unsure record (false) gets no ranked queue item and
-- stays off the Calls list unless added by hand.
alter table offer_view add column if not exists side_confirmed boolean not null default true;
alter table demand_view add column if not exists side_confirmed boolean not null default true;
