import { requireStaffNotKitchen } from '@/server/auth';
import { db, rpc } from '@/server/db';
import { getOrder } from '@/server/data';
import { ApiError, json, readBody, route } from '@/server/http';
import { broadcast, orderMessages, staffMessage } from '@/server/realtime';
import { toPositiveInt } from '@/server/validate';
import { tableLabel } from '@/lib/tables';

const MERGE_ERRORS: Record<string, string> = {
  NO_TABLES: 'Choose at least one table to join.',
  TABLE_NOT_FOUND: 'One of those tables does not exist.',
  MAIN_IS_JOINED: 'That table is already joined to another table. Pick its main table instead.',
  ALREADY_JOINED: 'One of those tables is already joined to a different table.',
  NOT_JOINED: 'That table is not joined to another table.',
  HAS_ORDER: 'That table has its own order and cannot be separated.',
};

const mergeError = (err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  const key = Object.keys(MERGE_ERRORS).find(k => msg.includes(k));
  return key ? new ApiError(400, MERGE_ERRORS[key]) : err;
};

// Captain / waiter, manager or admin: join tables for one party.
//   POST { mainTable, tables: [..] }  -> one order and one bill on the main table; all the
//                                        joined tables become free when that bill is made.
//   POST { unmerge: tableNumber }     -> separate a joined table that has no order of its own.
export const POST = route(async (req) => {
  const ctx = await requireStaffNotKitchen();
  const body = await readBody(req);

  if (body.unmerge !== undefined) {
    const table = toPositiveInt(body.unmerge, { min: 1, max: 9999 });
    if (!table) throw new ApiError(400, 'Choose the table to separate.');
    try {
      await rpc('unmerge_table', { p: { restaurant_id: ctx.restaurantId, table } });
    } catch (err) {
      throw mergeError(err);
    }
    await broadcast([staffMessage(ctx.restaurantId, 'table-updated')]);
    return json({ message: `Table ${tableLabel(table)} separated` });
  }

  const mainTable = toPositiveInt(body.mainTable, { min: 1, max: 9999 });
  const tables = (Array.isArray(body.tables) ? body.tables : [])
    .map((n: unknown) => toPositiveInt(n, { min: 1, max: 9999 }))
    .filter((n: number | null): n is number => Boolean(n) && n !== mainTable);
  if (!mainTable) throw new ApiError(400, 'Choose the main table.');
  if (!tables.length) throw new ApiError(400, MERGE_ERRORS.NO_TABLES);
  if (tables.length > 10) throw new ApiError(400, 'Join at most 10 tables at once.');

  let result: { order_id: string | null; combined: number; closed: string[] };
  try {
    result = await rpc('merge_tables', { p: { restaurant_id: ctx.restaurantId, main_table: mainTable, tables } });
  } catch (err) {
    throw mergeError(err);
  }

  const order = result.order_id ? await getOrder(result.order_id, ctx.restaurantId) : null;
  // The main table shows the whole party's guest count
  if (order) {
    await db().from('restaurant_tables').update({ customer_count: order.customerCount })
      .eq('restaurant_id', ctx.restaurantId).eq('table_number', mainTable);
  }
  // Orders whose dishes moved to the main table's order are closed
  const closed = (await Promise.all((result.closed || []).map(id => getOrder(id, ctx.restaurantId))))
    .filter((o): o is NonNullable<typeof o> => Boolean(o));
  await broadcast([
    ...(order ? orderMessages('order-updated', order) : []),
    ...closed.flatMap(o => orderMessages('order-status-updated', o)),
    staffMessage(ctx.restaurantId, 'table-updated'),
  ]);
  return json({
    message: `${tables.map(n => `T${tableLabel(n)}`).join(', ')} joined to T${tableLabel(mainTable)}`
      + (result.combined ? ` · ${result.combined} order${result.combined > 1 ? 's' : ''} combined into one bill` : ''),
    order,
  });
}, 400);
