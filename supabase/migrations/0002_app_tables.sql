-- Application-managed tables.
create extension if not exists pgcrypto;

create or replace function public.set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  role text,
  active_status boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  source_campaign_id text unique,            -- links a historical campaign to source_campaigns
  name text not null check (length(trim(name)) > 0),
  channel text,
  description text,
  objective text,
  audience text,
  owner text,
  budget numeric(14,2) not null default 0 check (budget >= 0),
  target_registrations integer check (target_registrations is null or target_registrations >= 0),
  target_attendees integer check (target_attendees is null or target_attendees >= 0),
  start_date date,
  end_date date,
  status text not null default 'draft' check (status in ('draft','active','paused','completed','archived')),
  source_type text not null default 'user_created'
    check (source_type in ('historical_actual','planning_assumption','user_created','simulated_scenario')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create trigger campaigns_updated before update on public.campaigns
  for each row execute function public.set_updated_at();
create index if not exists campaigns_status_idx on public.campaigns(status);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  description text,
  campaign_id uuid references public.campaigns(id) on delete set null,
  owner text,
  priority text not null default 'medium' check (priority in ('low','medium','high','urgent')),
  status text not null default 'todo' check (status in ('todo','in_progress','under_review','completed','archived')),
  due_date date,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);
create trigger tasks_updated before update on public.tasks
  for each row execute function public.set_updated_at();
create index if not exists tasks_campaign_idx on public.tasks(campaign_id);
create index if not exists tasks_status_idx on public.tasks(status);

create table if not exists public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  author text,
  body text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now()
);

-- Effective-dated targets. campaign_id null = festival-wide target.
create table if not exists public.targets (
  id uuid primary key default gen_random_uuid(),
  metric text not null,   -- verified_attendees | registrations | budget | attendance_conversion | ...
  value numeric not null,
  effective_from date not null,
  campaign_id uuid references public.campaigns(id) on delete cascade,
  source_type text not null default 'user_created'
    check (source_type in ('historical_actual','planning_assumption','user_created','simulated_scenario')),
  note text,
  created_at timestamptz not null default now()
);
create index if not exists targets_metric_idx on public.targets(metric, effective_from desc);

create table if not exists public.activity_log (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null,   -- campaign | task | target | settings
  entity_id text,
  action text not null,        -- created | updated | status_changed | completed | deleted
  field text,
  old_value text,
  new_value text,
  actor text,
  created_at timestamptz not null default now()
);
create index if not exists activity_entity_idx on public.activity_log(entity_type, entity_id, created_at desc);

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text,
  created_at timestamptz not null default now()
);
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null,
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_session_idx on public.chat_messages(session_id, created_at);

-- ---------- RLS ----------
alter table public.team_members enable row level security;
alter table public.campaigns enable row level security;
alter table public.tasks enable row level security;
alter table public.task_comments enable row level security;
alter table public.targets enable row level security;
alter table public.activity_log enable row level security;
alter table public.app_settings enable row level security;
alter table public.chat_sessions enable row level security;
alter table public.chat_messages enable row level security;

-- Internal tool: any authenticated team member may read/write shared growth data.
-- (Tighten to role-based policies if you add a roles table.)
do $$
declare t text;
begin
  foreach t in array array['team_members','campaigns','tasks','task_comments','targets','app_settings'] loop
    execute format('create policy "auth select %1$s" on public.%1$I for select to authenticated using (true)', t);
    execute format('create policy "auth insert %1$s" on public.%1$I for insert to authenticated with check (true)', t);
    execute format('create policy "auth update %1$s" on public.%1$I for update to authenticated using (true) with check (true)', t);
  end loop;
end $$;
create policy "auth delete tasks" on public.tasks for delete to authenticated using (true);
create policy "auth delete targets" on public.targets for delete to authenticated using (true);

-- Activity log is append-only for users.
create policy "auth select activity" on public.activity_log for select to authenticated using (true);
create policy "auth insert activity" on public.activity_log for insert to authenticated with check (true);

-- Chat is private to the owner.
create policy "own sessions" on public.chat_sessions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own messages" on public.chat_messages for all to authenticated
  using (exists (select 1 from public.chat_sessions s where s.id = session_id and s.user_id = auth.uid()))
  with check (exists (select 1 from public.chat_sessions s where s.id = session_id and s.user_id = auth.uid()));
