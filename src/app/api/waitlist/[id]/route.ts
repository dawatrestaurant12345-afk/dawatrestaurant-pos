import { requireQueueAccess } from '@/server/auth';
import { db, must } from '@/server/db';
import { ApiError, isUuid, json, readBody, route } from '@/server/http';
import { waitlistDoc } from '@/server/mappers';
import { broadcast, staffMessage } from '@/server/realtime';
import { normalizePhone, toPositiveInt } from '@/server/validate';
import { entryTables, holdTables, joinTables, releaseTables } from '@/server/waitlist';

const MAX_MERGED_TABLES = 8;

// The table(s) sent with the request: `tableNumbers` (merged tables) or a single `tableNumber`.
// Returns null when the request didn't mention tables at all.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function readTables(body: Record<string, any>, restaurantId: string): Promise<number[] | null> {
  let raw: unknown[];
  if (Array.isArray(body.tableNumbers)) raw = body.tableNumbers;
  else if (body.tableNumber !== undefined) raw = body.tableNumber === null || body.tableNumber === '' ? [] : [body.tableNumber];
  else return null;

  const nums: number[] = [];
  for (const value of raw) {
    const n = toPositiveInt(value, { min: 1, max: 9999 });
    if (!n) throw new ApiError(400, 'Choose a valid table');
    if (!nums.includes(n)) nums.push(n);
  }
  if (nums.length > MAX_MERGED_TABLES) throw new ApiError(400, `You can merge at most ${MAX_MERGED_TABLES} tables`);
  if (nums.length) {
    const { data } = await db().from('restaurant_tables').select('table_number')
      .eq('restaurant_id', restaurantId).in('table_number', nums);
    const found = new Set((data || []).map(t => t.table_number));
    const missing = nums.find(n => !found.has(n));
    if (missing) throw new ApiError(400, `Table ${missing} does not exist`);
  }
  return nums;
}

// One action on a waiting guest:
//   call     – their table is ready (optionally hold one or more free tables for them)
//   seat     – they sat down: off the queue; their tables stay taken until the bill
//              (main table held for the waiter's order, merged tables joined to it)
//   cancel / no_show – they left; any held tables are freed
//   requeue  – a called guest goes back to waiting (e.g. called by mistake)
//   edit     – fix name, phone, party size or notes
export const PATCH = route(async (req, { id }) => {
  const ctx = await requireQueueAccess();
  const body = await readBody(req);
  if (!isUuid(id)) throw new ApiError(404, 'Guest not found');

  const entry = must(await db().from('waitlist').select('*').eq('id', id).eq('restaurant_id', ctx.restaurantId).maybeSingle());
  if (!entry) throw new ApiError(404, 'Guest not found');

  const now = new Date().toISOString();
  const active = entry.status === 'waiting' || entry.status === 'called';
  const requested = await readTables(body, ctx.restaurantId);
  const update: Record<string, unknown> = {};
  const setTables = (nums: number[]) => {
    update.table_numbers = nums;
    update.table_number = nums[0] ?? null;
  };

  switch (body.action) {
    case 'call': {
      if (!active) throw new ApiError(400, 'This guest is no longer in the queue');
      update.status = 'called';
      update.called_at = now;
      setTables(requested ?? []);
      break;
    }
    case 'seat': {
      if (!active) throw new ApiError(400, 'This guest is no longer in the queue');
      update.status = 'seated';
      update.seated_at = now;
      update.closed_at = now;
      setTables(requested ?? entryTables(entry));
      break;
    }
    case 'cancel':
    case 'no_show': {
      if (!active) throw new ApiError(400, 'This guest is no longer in the queue');
      update.status = body.action === 'cancel' ? 'cancelled' : 'no_show';
      update.closed_at = now;
      break;
    }
    case 'requeue': {
      // Only undoes a "Table ready" call. A guest who left and came back is added again
      // as a new entry: new token, end of the queue — never back into their old place.
      if (entry.status !== 'called') throw new ApiError(400, 'This guest left the queue. Add them again to give them a new token.');
      update.status = 'waiting';
      setTables([]);
      update.called_at = null;
      update.seated_at = null;
      update.closed_at = null;
      break;
    }
    case 'edit': {
      if (body.name !== undefined) {
        const name = String(body.name).trim().slice(0, 60);
        if (!name) throw new ApiError(400, 'Enter the guest name');
        update.name = name;
      }
      if (body.phone !== undefined) {
        const phone = normalizePhone(body.phone);
        if (!phone) throw new ApiError(400, 'Enter a valid 10-digit mobile number');
        update.phone = phone;
      }
      if (body.partySize !== undefined) {
        const size = toPositiveInt(body.partySize, { min: 1, max: 50 });
        if (!size) throw new ApiError(400, 'Party size must be between 1 and 50');
        update.party_size = size;
      }
      if (body.notes !== undefined) update.notes = String(body.notes).trim().slice(0, 200);
      break;
    }
    default:
      throw new ApiError(400, 'Unknown action');
  }

  // Only change the row if nobody else changed its status in the meantime (two tablets)
  const { data: row } = await db().from('waitlist').update(update)
    .eq('id', entry.id).eq('status', entry.status).select('*').maybeSingle();
  if (!row) throw new ApiError(409, 'Someone else just updated this guest. The list has been refreshed.');

  // Table changes, only once the guest's own update went through
  const heldBefore = entry.status === 'called' ? entryTables(entry) : [];
  const tablesNow = entryTables(row);
  const changes: boolean[] = [];
  if (body.action === 'call') {
    changes.push(await releaseTables(ctx.restaurantId, heldBefore.filter(n => !tablesNow.includes(n)), entry.id));
    changes.push(await holdTables(ctx.restaurantId, tablesNow.filter(n => !heldBefore.includes(n))));
  } else if (body.action === 'seat') {
    const [main, ...extra] = tablesNow;
    // Only the name leaves the queue: the tables they sat at stay taken until the bill.
    // Free only tables that were held for them but not used; keep the main table held
    // (the waiter starts the order on it) and the others joined to it.
    changes.push(await releaseTables(ctx.restaurantId, heldBefore.filter(n => !tablesNow.includes(n)), entry.id));
    if (main) {
      changes.push(await holdTables(ctx.restaurantId, [main]));
      changes.push(await joinTables(ctx.restaurantId, main, extra));
    }
  } else if (['cancel', 'no_show', 'requeue'].includes(body.action)) {
    changes.push(await releaseTables(ctx.restaurantId, heldBefore, entry.id));
  }

  const doc = waitlistDoc(row);
  await broadcast([
    staffMessage(ctx.restaurantId, 'waitlist-updated', doc),
    ...(changes.some(Boolean) ? [staffMessage(ctx.restaurantId, 'table-updated')] : []),
  ]);
  return json(doc);
}, 400);
