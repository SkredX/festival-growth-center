-- Historical source tables. Each row of the original workbook is preserved verbatim as JSONB.
-- Column interpretation happens in src/lib/analytics/normalize.ts (single mapping point),
-- so changing a column alias never requires a data migration.
-- Writes: service role only (import script). Authenticated users: read-only.

do $$
declare t text;
begin
  foreach t in array array[
    'source_event','source_targets','source_campaigns','source_daily_marketing','source_people',
    'source_engagements','source_registrations','source_registration_history','source_checkins'
  ] loop
    execute format($f$
      create table if not exists public.%I (
        id bigint generated always as identity primary key,
        row_number integer not null unique,
        row_data jsonb not null,
        source_label text not null default 'historical_actual'
          check (source_label in ('historical_actual','planning_assumption','simulated_scenario')),
        imported_at timestamptz not null default now()
      )$f$, t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "read %s" on public.%I', t, t);
    execute format('create policy "read %s" on public.%I for select to authenticated using (true)', t, t);
  end loop;
end $$;

create table if not exists public.import_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  file_name text,
  table_counts jsonb,
  notes text
);
alter table public.import_runs enable row level security;
drop policy if exists "read import_runs" on public.import_runs;
create policy "read import_runs" on public.import_runs for select to authenticated using (true);
