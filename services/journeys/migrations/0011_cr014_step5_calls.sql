-- CR-014 step 5 (brief §8.5, S5-4): Not interested marks the source unwilling; the record never reaches Calls again.
alter table offer_view add column if not exists source_unwilling boolean not null default false;

-- New call outcomes (brief §8.5): the old four stay valid, so older code keeps working (expand step).
alter table calls drop constraint if exists calls_outcome_check;
alter table calls add constraint calls_outcome_check
  check (outcome in ('confirmed', 'no_answer', 'already_gone', 'unwilling', 'price_changed', 'wrong_number'));
