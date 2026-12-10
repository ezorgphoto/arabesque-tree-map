-- One-off planner dates. NULL event_date = weekly repeat on day_of_week.
alter table public.weekly_schedule
  add column if not exists event_date date;

create index if not exists weekly_schedule_event_date_idx
  on public.weekly_schedule (event_date);
