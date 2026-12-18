-- عزل الفروع: كل حساب يرى فرعه فقط.
-- حساب أبو البراء (الاسم يحتوي «البراء») يرى كل الفروع.
-- شغّل هذا الملف مرة واحدة في SQL Editor. آمن لإعادة التشغيل.

-- دفتر الصندوق الذي تحتاجه واجهة المحاسبة، إن لم يكن قد شُغّل سابقاً.
alter table public.fund_entries add column if not exists entry_date date;
update public.fund_entries
set entry_date = (created_at at time zone 'Asia/Damascus')::date
where entry_date is null;
alter table public.fund_entries
  alter column entry_date set default ((now() at time zone 'Asia/Damascus')::date);
alter table public.fund_entries add column if not exists expense_type text not null default 'other';

alter table public.fund_entries add column if not exists branch_id uuid references public.branches(id) on delete set null;
alter table public.messages add column if not exists branch_id uuid references public.branches(id) on delete set null;
alter table public.weekly_schedule add column if not exists branch_id uuid references public.branches(id) on delete set null;
alter table public.dept_evaluations add column if not exists branch_id uuid references public.branches(id) on delete set null;

update public.fund_entries f
set branch_id = e.branch_id
from public.employees e
where f.branch_id is null and f.created_by = e.id and e.branch_id is not null;

update public.messages m
set branch_id = e.branch_id
from public.employees e
where m.branch_id is null and m.sender_id = e.id and e.branch_id is not null;

create or replace function public.is_central_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.employees
    where user_id = auth.uid()
      and replace(replace(replace(coalesce(full_name, ''), 'أ', 'ا'), 'إ', 'ا'), 'آ', 'ا') like '%البراء%'
  );
$$;

create or replace function public.my_branch()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select branch_id from public.employees where user_id = auth.uid() limit 1;
$$;

create or replace function public.same_branch_employee(emp_id uuid, emp_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_central_admin()
    or exists (
      select 1 from public.employees e
      where public.my_branch() is not null
        and e.branch_id = public.my_branch()
        and (
          (emp_id is not null and e.id = emp_id)
          or (emp_id is null and emp_name is not null and trim(e.full_name) = trim(emp_name))
        )
    );
$$;

revoke all on function public.is_central_admin() from public, anon;
revoke all on function public.my_branch() from public, anon;
revoke all on function public.same_branch_employee(uuid, text) from public, anon;
grant execute on function public.is_central_admin() to authenticated;
grant execute on function public.my_branch() to authenticated;
grant execute on function public.same_branch_employee(uuid, text) to authenticated;

create or replace function public.employees_for_leadership()
returns setof public.employees
language sql
stable
security definer
set search_path = public
as $$
  select * from public.employees
  where public.is_central_admin()
     or user_id = auth.uid()
     or (public.my_branch() is not null and branch_id = public.my_branch());
$$;

drop policy if exists employees_select on public.employees;
drop policy if exists employees_open on public.employees;
drop policy if exists "employees_open" on public.employees;
create policy employees_select on public.employees
  for select to authenticated
  using (
    public.is_central_admin()
    or user_id = auth.uid()
    or (public.my_branch() is not null and branch_id = public.my_branch())
  );

drop policy if exists employees_insert_lead on public.employees;
create policy employees_insert_lead on public.employees
  for insert to authenticated
  with check (
    public.is_central_admin()
    or (public.is_leadership() and public.my_branch() is not null and branch_id = public.my_branch())
  );

drop policy if exists employees_write_lead on public.employees;
create policy employees_write_lead on public.employees
  for update to authenticated
  using (
    public.is_central_admin()
    or (public.is_leadership() and public.my_branch() is not null and branch_id = public.my_branch())
  )
  with check (
    public.is_central_admin()
    or (public.is_leadership() and public.my_branch() is not null and branch_id = public.my_branch())
  );

drop policy if exists employees_delete_lead on public.employees;
create policy employees_delete_lead on public.employees
  for delete to authenticated
  using (
    public.is_central_admin()
    or (public.is_leadership() and public.my_branch() is not null and branch_id = public.my_branch())
  );

drop policy if exists tasks_select on public.tasks;
drop policy if exists tasks_insert on public.tasks;
drop policy if exists tasks_update on public.tasks;
drop policy if exists tasks_delete on public.tasks;
drop policy if exists tasks_open on public.tasks;
drop policy if exists "tasks_open" on public.tasks;

create policy tasks_select on public.tasks
  for select to authenticated
  using (
    public.is_central_admin()
    or public.same_branch_employee(assignee_id, assignee)
    or assignee_id = (select id from public.employees where user_id = auth.uid() limit 1)
    or (
      assignee_id is null
      and trim(coalesce(assignee, '')) <> ''
      and trim(assignee) = (select trim(full_name) from public.employees where user_id = auth.uid() limit 1)
    )
  );

create policy tasks_insert on public.tasks
  for insert to authenticated
  with check (
    public.is_central_admin()
    or (
      (public.is_leadership() or public.is_supervisor())
      and public.same_branch_employee(assignee_id, assignee)
    )
  );

create policy tasks_update on public.tasks
  for update to authenticated
  using (
    public.is_central_admin()
    or public.same_branch_employee(assignee_id, assignee)
    or assignee_id = (select id from public.employees where user_id = auth.uid() limit 1)
  )
  with check (
    public.is_central_admin()
    or public.same_branch_employee(assignee_id, assignee)
    or assignee_id = (select id from public.employees where user_id = auth.uid() limit 1)
  );

create policy tasks_delete on public.tasks
  for delete to authenticated
  using (
    public.is_central_admin()
    or (
      (public.is_leadership() or public.is_supervisor())
      and public.same_branch_employee(assignee_id, assignee)
    )
  );

drop policy if exists projects_select on public.projects;
drop policy if exists projects_insert on public.projects;
drop policy if exists projects_update on public.projects;
drop policy if exists projects_delete on public.projects;
drop policy if exists projects_write on public.projects;
drop policy if exists manager_all on public.projects;

create policy projects_select on public.projects
  for select to authenticated
  using (
    public.is_central_admin()
    or public.same_branch_employee(manager_id, null)
    or public.same_branch_employee(created_by, null)
    or manager_id = (select id from public.employees where user_id = auth.uid() limit 1)
    or created_by = (select id from public.employees where user_id = auth.uid() limit 1)
  );

create policy projects_insert on public.projects
  for insert to authenticated
  with check (
    public.is_central_admin()
    or created_by = (select id from public.employees where user_id = auth.uid() limit 1)
    or public.same_branch_employee(manager_id, null)
  );

create policy projects_update on public.projects
  for update to authenticated
  using (
    public.is_central_admin()
    or public.same_branch_employee(manager_id, null)
    or public.same_branch_employee(created_by, null)
  )
  with check (
    public.is_central_admin()
    or public.same_branch_employee(manager_id, null)
    or public.same_branch_employee(created_by, null)
  );

create policy projects_delete on public.projects
  for delete to authenticated
  using (
    public.is_central_admin()
    or created_by = (select id from public.employees where user_id = auth.uid() limit 1)
    or (public.is_leadership() and public.same_branch_employee(manager_id, null))
  );

drop policy if exists reports_select on public.reports;
drop policy if exists reports_insert on public.reports;
drop policy if exists reports_update on public.reports;
drop policy if exists reports_delete on public.reports;
drop policy if exists reports_open on public.reports;
drop policy if exists "reports_open" on public.reports;

create policy reports_select on public.reports
  for select to authenticated
  using (
    public.is_central_admin()
    or employee_id = (select id from public.employees where user_id = auth.uid() limit 1)
    or public.same_branch_employee(employee_id, submitter_name)
  );

create policy reports_insert on public.reports
  for insert to authenticated
  with check (
    public.is_central_admin()
    or employee_id is null
    or employee_id = (select id from public.employees where user_id = auth.uid() limit 1)
    or public.same_branch_employee(employee_id, submitter_name)
  );

create policy reports_update on public.reports
  for update to authenticated
  using (
    public.is_central_admin()
    or employee_id = (select id from public.employees where user_id = auth.uid() limit 1)
    or (public.is_leadership() and public.same_branch_employee(employee_id, submitter_name))
  )
  with check (
    public.is_central_admin()
    or employee_id = (select id from public.employees where user_id = auth.uid() limit 1)
    or (public.is_leadership() and public.same_branch_employee(employee_id, submitter_name))
  );

create policy reports_delete on public.reports
  for delete to authenticated
  using (
    public.is_central_admin()
    or (public.is_leadership() and public.same_branch_employee(employee_id, submitter_name))
  );

drop policy if exists branches_lead on public.branches;
drop policy if exists branches_select on public.branches;
drop policy if exists branches_write on public.branches;
drop policy if exists branches_open on public.branches;
drop policy if exists "branches_open" on public.branches;

create policy branches_select on public.branches
  for select to authenticated
  using (public.is_central_admin() or id = public.my_branch());

create policy branches_write on public.branches
  for all to authenticated
  using (public.is_central_admin())
  with check (public.is_central_admin());

drop policy if exists fund_entries_select on public.fund_entries;
drop policy if exists fund_entries_write on public.fund_entries;
create policy fund_entries_select on public.fund_entries
  for select to authenticated
  using (
    public.is_central_admin()
    or (public.my_branch() is not null and branch_id = public.my_branch())
  );
create policy fund_entries_write on public.fund_entries
  for all to authenticated
  using (
    public.is_central_admin()
    or (public.my_branch() is not null and branch_id = public.my_branch())
  )
  with check (
    public.is_central_admin()
    or (public.my_branch() is not null and branch_id = public.my_branch())
  );

drop policy if exists messages_select on public.messages;
drop policy if exists messages_insert on public.messages;
create policy messages_select on public.messages
  for select to authenticated
  using (
    public.is_central_admin()
    or sender_id = (select id from public.employees where user_id = auth.uid() limit 1)
    or recipient_id = (select id from public.employees where user_id = auth.uid() limit 1)
    or (
      recipient_id is null
      and public.my_branch() is not null
      and branch_id = public.my_branch()
    )
  );
create policy messages_insert on public.messages
  for insert to authenticated
  with check (sender_id = (select id from public.employees where user_id = auth.uid() limit 1));

drop policy if exists schedule_select on public.weekly_schedule;
drop policy if exists schedule_write on public.weekly_schedule;
drop policy if exists "weekly_schedule open access" on public.weekly_schedule;
create policy schedule_select on public.weekly_schedule
  for select to authenticated
  using (
    public.is_central_admin()
    or branch_id is null
    or branch_id = public.my_branch()
  );
create policy schedule_write on public.weekly_schedule
  for all to authenticated
  using (
    public.is_central_admin()
    or (
      public.is_leadership()
      and (branch_id is null or branch_id = public.my_branch())
    )
  )
  with check (
    public.is_central_admin()
    or (
      public.is_leadership()
      and (branch_id is null or branch_id = public.my_branch())
    )
  );

drop policy if exists dept_evaluations_select on public.dept_evaluations;
drop policy if exists dept_evaluations_write on public.dept_evaluations;
create policy dept_evaluations_select on public.dept_evaluations
  for select to authenticated
  using (
    public.is_central_admin()
    or (
      (public.is_leadership() or public.is_supervisor())
      and (branch_id is null or branch_id = public.my_branch())
    )
  );
create policy dept_evaluations_write on public.dept_evaluations
  for all to authenticated
  using (public.is_eval_editor() and (public.is_central_admin() or branch_id is null or branch_id = public.my_branch()))
  with check (public.is_eval_editor() and (public.is_central_admin() or branch_id is null or branch_id = public.my_branch()));

notify pgrst, 'reload schema';
