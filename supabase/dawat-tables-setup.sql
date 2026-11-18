-- Dawat — AC / Non-AC sections and the restaurant's 47 tables (one time).
-- Run the whole file in Supabase: SQL Editor -> New query -> paste -> Run.
-- Table "1.1" is stored as 101, "11.2" as 1102 (the app shows them as 1.1, 11.2).
-- The old sample tables 1-10 are removed (only if they have no open order).

begin;

-- SRMS — AC / Non-AC table sections and "1.1"-style table numbers. Safe to run more than once.
--
-- Table numbers stay whole numbers inside the database (orders, bills, QR codes and the queue
-- all use them), and the app shows them in the restaurant's own style:
--   table_number 101  -> "1.1"     (block 1, table 1)
--   table_number 1102 -> "11.2"    (block 11, table 2)
--   table_number 7    -> "7"       (numbers below 100 show as they are)
-- See src/lib/tables.js.

alter table public.restaurant_tables add column if not exists section text not null default 'ac';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'restaurant_tables_section_check') then
    alter table public.restaurant_tables
      add constraint restaurant_tables_section_check check (section in ('ac', 'non_ac'));
  end if;
end $$;


with r as (select id from public.restaurants where active order by created_at limit 1),
t(table_number, section) as (values
  (101, 'ac'),   -- 1.1
  (102, 'ac'),   -- 1.2
  (103, 'ac'),   -- 1.3
  (201, 'ac'),   -- 2.1
  (202, 'ac'),   -- 2.2
  (203, 'ac'),   -- 2.3
  (301, 'ac'),   -- 3.1
  (302, 'ac'),   -- 3.2
  (303, 'ac'),   -- 3.3
  (304, 'ac'),   -- 3.4
  (305, 'ac'),   -- 3.5
  (401, 'ac'),   -- 4.1
  (402, 'ac'),   -- 4.2
  (403, 'ac'),   -- 4.3
  (501, 'ac'),   -- 5.1
  (502, 'ac'),   -- 5.2
  (503, 'ac'),   -- 5.3
  (701, 'non_ac'),   -- 7.1
  (702, 'non_ac'),   -- 7.2
  (703, 'non_ac'),   -- 7.3
  (801, 'non_ac'),   -- 8.1
  (802, 'non_ac'),   -- 8.2
  (803, 'non_ac'),   -- 8.3
  (901, 'non_ac'),   -- 9.1
  (902, 'non_ac'),   -- 9.2
  (903, 'non_ac'),   -- 9.3
  (1001, 'non_ac'),   -- 10.1
  (1002, 'non_ac'),   -- 10.2
  (1003, 'non_ac'),   -- 10.3
  (1101, 'non_ac'),   -- 11.1
  (1102, 'non_ac'),   -- 11.2
  (1201, 'non_ac'),   -- 12.1
  (1202, 'non_ac'),   -- 12.2
  (1203, 'non_ac'),   -- 12.3
  (1204, 'non_ac'),   -- 12.4
  (1401, 'non_ac'),   -- 14.1
  (1402, 'non_ac'),   -- 14.2
  (1403, 'non_ac'),   -- 14.3
  (1404, 'non_ac'),   -- 14.4
  (1501, 'non_ac'),   -- 15.1
  (1502, 'non_ac'),   -- 15.2
  (1503, 'non_ac'),   -- 15.3
  (1504, 'non_ac'),   -- 15.4
  (1601, 'non_ac'),   -- 16.1
  (1602, 'non_ac'),   -- 16.2
  (1603, 'non_ac'),   -- 16.3
  (1604, 'non_ac')    -- 16.4
)
insert into public.restaurant_tables (restaurant_id, table_number, capacity, section)
select r.id, t.table_number, 4, t.section from r, t
on conflict (restaurant_id, table_number) do update set section = excluded.section;

delete from public.restaurant_tables
where restaurant_id = (select id from public.restaurants where active order by created_at limit 1)
  and table_number not in (101, 102, 103, 201, 202, 203, 301, 302, 303, 304, 305, 401, 402, 403, 501, 502, 503, 701, 702, 703, 801, 802, 803, 901, 902, 903, 1001, 1002, 1003, 1101, 1102, 1201, 1202, 1203, 1204, 1401, 1402, 1403, 1404, 1501, 1502, 1503, 1504, 1601, 1602, 1603, 1604)
  and current_order_id is null;

commit;
notify pgrst, 'reload schema';

-- Check: should show ac 17 and non_ac 30
select section, count(*) from public.restaurant_tables group by section order by section;
