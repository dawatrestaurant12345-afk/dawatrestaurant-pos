-- Dawat — discount offers with From/To dates + guest page links. Run once in Supabase: SQL Editor -> New query -> paste -> Run.

-- SRMS — Discount offers run over a date range (From – To, both days included). Safe to run more than once.
-- discount_days.day is the first day ("From"), end_day the last day ("To").

alter table public.discount_days add column if not exists end_day date;
update public.discount_days set end_day = day where end_day is null;
alter table public.discount_days alter column end_day set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'discount_days_range_check') then
    alter table public.discount_days add constraint discount_days_range_check check (end_day >= day);
  end if;
end $$;

create index if not exists discount_days_range_idx on public.discount_days (restaurant_id, day, end_day);

notify pgrst, 'reload schema';


-- SRMS — Links on the guest page the table QR opens (/welcome). Safe to run more than once.
-- Edited by the admin in Settings → Guest Page (Table QR).

alter table public.restaurants add column if not exists wifi_name         text not null default '';
alter table public.restaurants add column if not exists wifi_password     text not null default '';
alter table public.restaurants add column if not exists instagram_url     text not null default '';
alter table public.restaurants add column if not exists whatsapp_number   text not null default '';
alter table public.restaurants add column if not exists google_review_url text not null default '';

notify pgrst, 'reload schema';

-- Check: should list end_day, google_review_url, instagram_url, whatsapp_number, wifi_name, wifi_password
select column_name from information_schema.columns where table_schema = 'public' and ((table_name = 'discount_days' and column_name = 'end_day') or (table_name = 'restaurants' and column_name in ('wifi_name','wifi_password','instagram_url','whatsapp_number','google_review_url'))) order by column_name;
