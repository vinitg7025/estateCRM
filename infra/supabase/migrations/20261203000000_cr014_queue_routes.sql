-- CR-014 step 1: new event routes (records consumes match.*; intake/records consume tenant.settings_changed.v1 from web).
-- The bootstrap file is regenerated, but deployed databases applied it already, so the two changed queue wrappers are
-- re-created here. Same text as the regenerated bootstrap (create or replace; idempotent).

create or replace function web.queue_send(p_queue text, p_msg jsonb, p_delay integer default 0) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not (p_queue = any (array['q_insight', 'q_intake', 'q_journeys', 'q_records', 'q_web', 'q_web_dlq']::text[])) then
    raise exception 'queue % is not a queue writable by web', p_queue using errcode = '42501';
  end if;
  select * into v_id from pgmq.send(p_queue, p_msg, p_delay);
  return v_id;
end
$$;

create or replace function crm_engine.queue_send(p_queue text, p_msg jsonb, p_delay integer default 0) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not (p_queue = any (array['q_crm_engine', 'q_crm_engine_dlq', 'q_crm_engine_rescore', 'q_crm_engine_rescore_dlq', 'q_insight', 'q_journeys', 'q_listings', 'q_records', 'q_web']::text[])) then
    raise exception 'queue % is not a queue writable by crm-engine', p_queue using errcode = '42501';
  end if;
  select * into v_id from pgmq.send(p_queue, p_msg, p_delay);
  return v_id;
end
$$;
