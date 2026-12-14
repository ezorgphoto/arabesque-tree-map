-- دفتر الصندوق: تاريخ محاسبي وتصنيف لكل حركة في fund_entries.
-- آمن لإعادة التشغيل (idempotent). شغّله على Supabase قبل نشر واجهة القسم المالي الجديدة.

alter table public.fund_entries
  add column if not exists entry_date date;

-- الحركات القديمة: تاريخها = يوم إنشائها بتوقيت دمشق.
update public.fund_entries
set entry_date = (created_at at time zone 'Asia/Damascus')::date
where entry_date is null;

alter table public.fund_entries
  alter column entry_date set default ((now() at time zone 'Asia/Damascus')::date),
  alter column entry_date set not null;

alter table public.fund_entries
  add column if not exists expense_type text not null default 'other';

-- منع المبالغ السالبة في الحركات الجديدة (NOT VALID حتى لا تفشل لو وُجدت بيانات قديمة سالبة).
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'fund_entries_amount_nonneg'
  ) then
    alter table public.fund_entries
      add constraint fund_entries_amount_nonneg check (amount >= 0) not valid;
  end if;
end $$;

create index if not exists fund_entries_unit_date_idx
  on public.fund_entries (org_unit, entry_date desc);
