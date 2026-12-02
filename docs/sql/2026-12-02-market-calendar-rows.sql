-- v756: ops.market_calendar = Alpaca /v2/calendar (fetched 2 Dec 2026), 2024-01-02 .. 2029-12-24: weekdays minus 58 holidays, 14 early closes.
-- Checked after insert: 1,502 rows, md5 of the date list 06d4f03f5ea37c69cf7b481468b3f196 and of the early closes ea532393ebd58c0b1444b078c87ab687,
-- the same as Alpaca's own list. To extend past 2029, fetch /v2/calendar again and add the rows.
insert into ops.market_calendar (d, open_et, close_et, session_open_et, session_close_et)
select g::date, time '09:30', case when g::date = any(e) then time '13:00' else time '16:00' end, time '04:00',
       case when g::date = any(e) then time '17:00' else time '20:00' end
from generate_series(date '2024-01-02', date '2029-12-24', interval '1 day') g,
  (select array['2024-01-15','2024-02-19','2024-03-29','2024-05-27','2024-06-19','2024-07-04','2024-09-02','2024-11-28','2024-12-25','2025-01-01','2025-01-09','2025-01-20','2025-02-17','2025-04-18','2025-05-26','2025-06-19','2025-07-04','2025-09-01','2025-11-27','2025-12-25','2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25','2026-06-19','2026-07-03','2026-09-07','2026-11-26','2026-12-25','2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31','2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24','2028-01-17','2028-02-21','2028-04-14','2028-05-29','2028-06-19','2028-07-04','2028-09-04','2028-11-23','2028-12-25','2029-01-01','2029-01-15','2029-02-19','2029-03-30','2029-05-28','2029-06-19','2029-07-04','2029-09-03','2029-11-22']::date[] h, array['2024-07-03','2024-11-29','2024-12-24','2025-07-03','2025-11-28','2025-12-24','2026-11-27','2026-12-24','2027-11-26','2028-07-03','2028-11-24','2029-07-03','2029-11-23','2029-12-24']::date[] e) x
where extract(isodow from g) < 6 and not (g::date = any(h))
on conflict (d) do update set open_et = excluded.open_et, close_et = excluded.close_et, session_open_et = excluded.session_open_et, session_close_et = excluded.session_close_et;
