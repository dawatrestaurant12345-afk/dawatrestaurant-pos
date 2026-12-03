import { requireManager } from '@/server/auth';
import { db, fetchAll } from '@/server/db';
import { env } from '@/server/env';
import { json, route } from '@/server/http';
import { businessDateKey, businessDayRange, businessToday } from '@/server/time';

// Bills and revenue per BUSINESS day of a year (restaurant's local dates; a day runs from the
// day-start hour, e.g. 6 AM to 6 AM), for the monthly Excel report. Only days with a bill are returned.
export const GET = route(async (req) => {
  const ctx = await requireManager(); // admin and manager
  const tz = env.timeZone;
  const h = env.dayStartHour;
  const year = parseInt(req.nextUrl.searchParams.get('year') || '', 10) || businessToday(tz, h).y;
  const start = businessDayRange(year, 1, 1, tz, h).start;
  const end = businessDayRange(year + 1, 1, 1, tz, h).start;

  const bills = await fetchAll<{ created_at: string; total_amount: number; payment_mode: 'cash' | 'upi' | 'card' }>((from, to) => db()
    .from('bills').select('created_at, total_amount, payment_mode')
    .eq('restaurant_id', ctx.restaurantId)
    .gte('created_at', start.toISOString()).lt('created_at', end.toISOString())
    .order('created_at').range(from, to));

  const days = new Map<string, { date: string; bills: number; revenue: number; cash: number; upi: number; card: number }>();
  for (const b of bills) {
    const date = businessDateKey(b.created_at, tz, h); // YYYY-MM-DD
    const row = days.get(date) || { date, bills: 0, revenue: 0, cash: 0, upi: 0, card: 0 };
    const amount = Number(b.total_amount) || 0;
    row.bills += 1;
    row.revenue += amount;
    if (b.payment_mode in row) row[b.payment_mode] += amount;
    days.set(date, row);
  }
  return json({ year, days: [...days.values()] });
});
