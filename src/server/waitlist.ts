import 'server-only';
import { db } from './db';
import { env } from './env';
import { zonedDayRange, zonedToday } from './time';

// Shared by the /api/waitlist routes (the Queue Manager screen).

export const ACTIVE_WAITLIST = ['waiting', 'called'];

// Start of "today" in the restaurant's timezone: tokens restart at 1 every day.
export function todayStart() {
  const { y, m, d } = zonedToday(env.timeZone);
  return zonedDayRange(y, m, d, env.timeZone).start.toISOString();
}

export async function nextTokenNumber(restaurantId: string) {
  const { data } = await db().from('waitlist').select('token_number')
    .eq('restaurant_id', restaurantId).gte('created_at', todayStart())
    .order('token_number', { ascending: false }).limit(1).maybeSingle();
  return (data?.token_number || 0) + 1;
}

// The tables a waitlist row holds / was given (older rows only have table_number).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function entryTables(row: any): number[] {
  if (Array.isArray(row?.table_numbers) && row.table_numbers.length) return row.table_numbers.map(Number);
  return row?.table_number ? [Number(row.table_number)] : [];
}

// Table holds: when the host offers free tables to a waiting guest they are held as
// "reserved" so no one else gives them away. A hold ends when the guest is seated, cancelled
// or sent back to the queue. Each helper returns true when a table actually changed.

export async function holdTables(restaurantId: string, tableNumbers: number[]) {
  if (!tableNumbers.length) return false;
  const { data } = await db().from('restaurant_tables').update({ status: 'reserved' })
    .eq('restaurant_id', restaurantId).in('table_number', tableNumbers)
    .eq('status', 'available').is('current_order_id', null)
    .select('id');
  return Boolean(data?.length);
}

export async function releaseTables(restaurantId: string, tableNumbers: number[], exceptEntryId?: string) {
  if (!tableNumbers.length) return false;
  // Tables another called guest still holds stay held
  let q = db().from('waitlist').select('table_number, table_numbers')
    .eq('restaurant_id', restaurantId).eq('status', 'called');
  if (exceptEntryId) q = q.neq('id', exceptEntryId);
  const { data: others } = await q;
  const stillHeld = new Set((others || []).flatMap(entryTables));
  const free = tableNumbers.filter(n => !stillHeld.has(n));
  if (!free.length) return false;

  const { data } = await db().from('restaurant_tables').update({ status: 'available' })
    .eq('restaurant_id', restaurantId).in('table_number', free)
    .eq('status', 'reserved').is('current_order_id', null).is('merged_into', null)
    .select('id');
  return Boolean(data?.length);
}

// The waiter (or a guest's QR) started an order on a table held for a called queue guest:
// they have clearly sat down, so mark them seated. Their other held tables are joined to
// this one. Returns the updated row, or null when no queue guest held this table.
export async function seatGuestAtTable(restaurantId: string, tableNumber: number) {
  const { data: held } = await db().from('waitlist').select('*')
    .eq('restaurant_id', restaurantId).eq('status', 'called')
    .or(`table_numbers.cs.{${tableNumber}},table_number.eq.${tableNumber}`)
    .order('called_at', { ascending: true }).limit(1).maybeSingle();
  if (!held) return null;

  const tables = [tableNumber, ...entryTables(held).filter(n => n !== tableNumber)];
  const now = new Date().toISOString();
  const { data: row } = await db().from('waitlist')
    .update({ status: 'seated', seated_at: now, closed_at: now, table_numbers: tables, table_number: tableNumber })
    .eq('id', held.id).eq('status', 'called').select('*').maybeSingle();
  if (!row) return null;
  await joinTables(restaurantId, tableNumber, tables.slice(1));
  return row;
}

// A big party sat at several tables: the extra tables stay reserved, joined to the main one,
// until the main table's order is billed or cancelled (a database trigger frees them).
export async function joinTables(restaurantId: string, mainTable: number, extraTables: number[]) {
  if (!extraTables.length) return false;
  const { data } = await db().from('restaurant_tables').update({ status: 'reserved', merged_into: mainTable })
    .eq('restaurant_id', restaurantId).in('table_number', extraTables)
    .in('status', ['available', 'reserved']).is('current_order_id', null)
    .select('id');
  return Boolean(data?.length);
}
