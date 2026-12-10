alter table public.push_subscriptions
  add column if not exists user_id uuid references auth.users (id) on delete cascade;

alter table public.notifications
  add column if not exists recipient_user_id uuid references auth.users (id) on delete cascade;

-- صلاحيات أضيق للحقول الحساسة وأجهزة الإشعار والإشعارات وتفعيل الحساب.
-- شغّله مرة واحدة في SQL Editor. لا يحذف صفوفاً.
-- جملة التحديث الوحيدة تنسخ المسمى الوظيفي إلى القسم فقط إذا كان القسم فارغاً.

-- القسم الفعلي: حقل القسم، وإلا المسمى الوظيفي
create or replace function public.my_unit()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    nullif(trim(org_unit), ''),
    nullif(trim(department), ''),
    nullif(trim(job_title), ''),
    ''
  )
  from public.employees
  where user_id = auth.uid()
  limit 1;
$$;

create or replace function public.employee_in_my_unit(emp_id uuid, emp_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_supervisor()
    and public.my_unit() <> ''
    and exists (
      select 1 from public.employees e
      where (
        (emp_id is not null and e.id = emp_id)
        or (emp_id is null and emp_name is not null and trim(e.full_name) = trim(emp_name))
      )
      and coalesce(
        nullif(trim(e.org_unit), ''),
        nullif(trim(e.department), ''),
        nullif(trim(e.job_title), ''),
        ''
      ) = public.my_unit()
    );
$$;

-- قراءة كل البطاقات للمسؤول والنائب فقط، عبر دالة لا يمر منها المشرف إلى الراتب والملاحظات
create or replace function public.employees_for_leadership()
returns setof public.employees
language sql
stable
security definer
set search_path = public
as $$
  select * from public.employees
  where public.is_leadership();
$$;

revoke all on function public.employees_for_leadership() from public, anon;
grant execute on function public.employees_for_leadership() to authenticated;

drop policy if exists employees_select on public.employees;
create policy employees_select on public.employees
  for select to authenticated
  using (
    public.is_leadership()
    or user_id = auth.uid()
    or (
      public.is_supervisor()
      and public.my_unit() <> ''
      and coalesce(
        nullif(trim(org_unit), ''),
        nullif(trim(department), ''),
        nullif(trim(job_title), ''),
        ''
      ) = public.my_unit()
    )
  );

-- إخفاء الأعمدة الحساسة عن الاستعلام المباشر. المسؤول يقرأها من employees_for_leadership.
do $$
declare
  col text;
begin
  foreach col in array array[
    'email', 'phone', 'salary', 'personality_type', 'strengths', 'problems',
    'profile_notes', 'intellectual_level', 'religious_level', 'training_level',
    'studies', 'is_employed', 'work_title', 'sharia_program', 'level_notes'
  ]
  loop
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'employees' and column_name = col
    ) then
      execute format('revoke select (%I) on public.employees from anon, authenticated', col);
    end if;
  end loop;
end $$;

-- أجهزة الإشعار: صاحب الحساب فقط
drop policy if exists push_auth on public.push_subscriptions;
drop policy if exists push_subscriptions_open on public.push_subscriptions;
drop policy if exists "push_subscriptions_open" on public.push_subscriptions;
drop policy if exists push_own_all on public.push_subscriptions;

drop policy if exists manager_all on public.push_subscriptions;

create policy push_own_all on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- الإشعارات: لا إدراج عام.
-- المسؤول والنائب يرسلان لأي مستلم.
-- المشرف يرسل فقط لمن في قسمه.
-- أي مستخدم يرسل لنفسه.
drop policy if exists notifications_write on public.notifications;
drop policy if exists notif_auth on public.notifications;

create policy notifications_write on public.notifications
  for insert to authenticated
  with check (
    recipient_user_id = auth.uid()
    or public.is_leadership()
    or (
      public.is_supervisor()
      and exists (
        select 1
        from public.employees e
        where e.user_id = recipient_user_id
          and coalesce(
            nullif(trim(e.org_unit), ''),
            nullif(trim(e.department), ''),
            nullif(trim(e.job_title), ''),
            ''
          ) = public.my_unit()
          and public.my_unit() <> ''
      )
    )
  );

-- منع الزائر من سؤال «هل هذا البريد مسموح؟»
revoke execute on function public.can_activate_account(text) from anon, public;

-- يملأ القسم الفارغ من المسمى الوظيفي. لا يحذف شيئاً ولا يغيّر قسماً مكتوباً.
update public.employees
set
  org_unit = trim(job_title),
  department = trim(job_title)
where coalesce(trim(org_unit), '') = ''
  and coalesce(trim(department), '') = ''
  and coalesce(trim(job_title), '') <> '';

-- رفض إنشاء حساب لبريد غير مخوّل، برسالة واحدة لا تفرّق بين الأسباب
create or replace function public.guard_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.employees
    where trim(email) <> ''
      and lower(trim(email)) = lower(trim(new.email))
      and app_role in ('manager', 'deputy', 'supervisor')
  ) then
    raise exception 'signup_rejected';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_signup on auth.users;
create trigger guard_signup
  before insert on auth.users
  for each row execute function public.guard_signup();
