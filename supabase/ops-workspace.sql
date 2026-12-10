-- إشعارات موجهة، إسناد متعدد، مراسلات، وصندوق اللجنة
-- شغّله مرة واحدة في SQL Editor

alter table public.push_subscriptions
  add column if not exists user_id uuid references auth.users (id) on delete cascade;

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions (user_id);

alter table public.notifications
  add column if not exists recipient_user_id uuid references auth.users (id) on delete cascade;

create index if not exists notifications_recipient_idx
  on public.notifications (recipient_user_id, created_at desc);

drop policy if exists notif_auth on public.notifications;
drop policy if exists notifications_read on public.notifications;
drop policy if exists notifications_write on public.notifications;

create policy notifications_read on public.notifications
  for select to authenticated
  using (recipient_user_id is null or recipient_user_id = auth.uid());

create policy notifications_write on public.notifications
  for insert to authenticated
  with check (true);

create policy notifications_update on public.notifications
  for update to authenticated
  using (recipient_user_id is null or recipient_user_id = auth.uid())
  with check (recipient_user_id is null or recipient_user_id = auth.uid());

create table if not exists public.task_assignees (
  task_id uuid not null references public.tasks (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  primary key (task_id, employee_id)
);

alter table public.task_assignees enable row level security;

drop policy if exists task_assignees_select on public.task_assignees;
drop policy if exists task_assignees_write on public.task_assignees;

create policy task_assignees_select on public.task_assignees
  for select to authenticated
  using (true);

create policy task_assignees_write on public.task_assignees
  for all to authenticated
  using (
    public.is_leadership()
    or exists (
      select 1 from public.employees e
      where e.user_id = auth.uid()
        and e.app_role in ('manager', 'deputy', 'supervisor')
    )
  )
  with check (
    public.is_leadership()
    or exists (
      select 1 from public.employees e
      where e.user_id = auth.uid()
        and e.app_role in ('manager', 'deputy', 'supervisor')
    )
  );

-- رؤية المهمة إذا كنت أحد المسندين الإضافيين
drop policy if exists tasks_extra_assignee_select on public.tasks;
create policy tasks_extra_assignee_select on public.tasks
  for select to authenticated
  using (
    exists (
      select 1
      from public.task_assignees ta
      join public.employees e on e.id = ta.employee_id
      where ta.task_id = tasks.id
        and e.user_id = auth.uid()
    )
  );

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.employees (id) on delete cascade,
  recipient_id uuid references public.employees (id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists messages_created_idx on public.messages (created_at desc);

alter table public.messages enable row level security;

drop policy if exists messages_select on public.messages;
drop policy if exists messages_insert on public.messages;

create policy messages_select on public.messages
  for select to authenticated
  using (
    sender_id = (public.my_employee()).id
    or recipient_id = (public.my_employee()).id
    or recipient_id is null
  );

create policy messages_insert on public.messages
  for insert to authenticated
  with check (sender_id = (public.my_employee()).id);

create table if not exists public.fund_entries (
  id uuid primary key default gen_random_uuid(),
  org_unit text not null,
  direction text not null check (direction in ('in', 'out')),
  category text not null default 'cash' check (category in ('cash', 'logistics')),
  amount numeric not null default 0,
  title text not null,
  note text not null default '',
  created_by uuid references public.employees (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists fund_entries_unit_idx on public.fund_entries (org_unit, created_at desc);

alter table public.fund_entries enable row level security;

drop policy if exists fund_entries_select on public.fund_entries;
drop policy if exists fund_entries_write on public.fund_entries;

create policy fund_entries_select on public.fund_entries
  for select to authenticated
  using (
    public.is_leadership()
    or coalesce(trim(org_unit), '') = public.my_unit()
  );

create policy fund_entries_write on public.fund_entries
  for all to authenticated
  using (
    public.is_leadership()
    or coalesce(trim(org_unit), '') = public.my_unit()
  )
  with check (
    public.is_leadership()
    or coalesce(trim(org_unit), '') = public.my_unit()
  );

grant select, insert, update, delete on public.task_assignees to authenticated;
grant select, insert on public.messages to authenticated;
grant select, insert, update, delete on public.fund_entries to authenticated;
grant all on public.task_assignees to service_role;
grant all on public.messages to service_role;
grant all on public.fund_entries to service_role;
