-- Intentionally contains NO attendee data and no invented historical figures.
-- Historical rows come only from the supplied workbook via `npm run data:import`.
-- Optional: baseline thresholds (all others fall back to code defaults).
insert into public.app_settings(key, value) values
  ('general', '{"event_name":"CampusFest","reporting_from":null,"reporting_to":null,"ai_provider":null}'::jsonb)
on conflict (key) do nothing;
