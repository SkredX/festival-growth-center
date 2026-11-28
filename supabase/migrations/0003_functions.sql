-- Transactional mutations: change + activity log happen in ONE transaction.
-- SECURITY INVOKER (default): RLS applies to the calling user.

create or replace function public._log_diff(
  p_entity text, p_id text, p_old jsonb, p_new jsonb, p_keys text[], p_actor text
) returns void language plpgsql as $$
declare k text;
begin
  foreach k in array p_keys loop
    if (p_old->k) is distinct from (p_new->k) then
      insert into public.activity_log(entity_type, entity_id, action, field, old_value, new_value, actor)
      values (p_entity, p_id,
        case when k = 'status' then 'status_changed' else 'updated' end,
        k, p_old->>k, p_new->>k, p_actor);
    end if;
  end loop;
end $$;

create or replace function public.create_campaign(p jsonb, p_actor text)
returns public.campaigns language plpgsql as $$
declare r public.campaigns;
begin
  insert into public.campaigns(name, channel, description, objective, audience, owner, budget,
    target_registrations, target_attendees, start_date, end_date, status, source_type, notes)
  values (p->>'name', p->>'channel', p->>'description', p->>'objective', p->>'audience', p->>'owner',
    coalesce((p->>'budget')::numeric, 0), (p->>'target_registrations')::int, (p->>'target_attendees')::int,
    (p->>'start_date')::date, (p->>'end_date')::date, coalesce(p->>'status','draft'),
    coalesce(p->>'source_type','user_created'), p->>'notes')
  returning * into r;
  insert into public.activity_log(entity_type, entity_id, action, new_value, actor)
  values ('campaign', r.id::text, 'created', r.name, p_actor);
  return r;
end $$;

create or replace function public.apply_campaign_update(p_id uuid, p_patch jsonb, p_actor text)
returns public.campaigns language plpgsql as $$
declare o public.campaigns; n public.campaigns; keys text[];
begin
  select * into o from public.campaigns where id = p_id for update;
  if not found then raise exception 'Campaign % not found', p_id; end if;
  n := jsonb_populate_record(o, (p_patch - 'id' - 'created_at' - 'updated_at' - 'source_campaign_id' - 'source_type'));
  update public.campaigns set name=n.name, channel=n.channel, description=n.description,
    objective=n.objective, audience=n.audience, owner=n.owner, budget=n.budget,
    target_registrations=n.target_registrations, target_attendees=n.target_attendees,
    start_date=n.start_date, end_date=n.end_date, status=n.status, notes=n.notes
  where id = p_id returning * into n;
  select array(select jsonb_object_keys(p_patch)) into keys;
  perform public._log_diff('campaign', p_id::text, to_jsonb(o), to_jsonb(n), keys, p_actor);
  return n;
end $$;

create or replace function public.create_task(p jsonb, p_actor text)
returns public.tasks language plpgsql as $$
declare r public.tasks;
begin
  insert into public.tasks(title, description, campaign_id, owner, priority, status, due_date, created_by)
  values (p->>'title', p->>'description', (p->>'campaign_id')::uuid, p->>'owner',
    coalesce(p->>'priority','medium'), coalesce(p->>'status','todo'), (p->>'due_date')::date, p_actor)
  returning * into r;
  insert into public.activity_log(entity_type, entity_id, action, new_value, actor)
  values ('task', r.id::text, 'created', r.title, p_actor);
  return r;
end $$;

create or replace function public.apply_task_update(p_id uuid, p_patch jsonb, p_actor text)
returns public.tasks language plpgsql as $$
declare o public.tasks; n public.tasks; keys text[];
begin
  select * into o from public.tasks where id = p_id for update;
  if not found then raise exception 'Task % not found', p_id; end if;
  n := jsonb_populate_record(o, (p_patch - 'id' - 'created_at' - 'updated_at' - 'completed_at' - 'created_by'));
  update public.tasks set title=n.title, description=n.description, campaign_id=n.campaign_id,
    owner=n.owner, priority=n.priority, status=n.status, due_date=n.due_date,
    completed_at = case
      when n.status = 'completed' and o.status <> 'completed' then now()
      when n.status <> 'completed' then null
      else o.completed_at end
  where id = p_id returning * into n;
  select array(select jsonb_object_keys(p_patch)) into keys;
  perform public._log_diff('task', p_id::text, to_jsonb(o), to_jsonb(n), keys, p_actor);
  if n.status = 'completed' and o.status <> 'completed' then
    insert into public.activity_log(entity_type, entity_id, action, new_value, actor)
    values ('task', p_id::text, 'completed', n.title, p_actor);
  end if;
  return n;
end $$;

create or replace function public.add_target_version(
  p_metric text, p_value numeric, p_effective date, p_campaign uuid, p_note text, p_actor text
) returns public.targets language plpgsql as $$
declare r public.targets;
begin
  insert into public.targets(metric, value, effective_from, campaign_id, note)
  values (p_metric, p_value, p_effective, p_campaign, p_note) returning * into r;
  insert into public.activity_log(entity_type, entity_id, action, field, new_value, actor)
  values ('target', r.id::text, 'created', p_metric, p_value::text || ' effective ' || p_effective::text, p_actor);
  return r;
end $$;
