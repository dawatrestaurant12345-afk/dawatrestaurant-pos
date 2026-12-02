import { requireManager } from '@/server/auth';
import { db, rpc } from '@/server/db';
import { getBill, getOrder } from '@/server/data';
import { ApiError, isUuid, json, readBody, route } from '@/server/http';
import { broadcast, staffMessage } from '@/server/realtime';
import { billDiscount, computeTotals } from '@/lib/billing-math';
/* eslint-disable @typescript-eslint/no-explicit-any */

export const GET = route(async (_req, { id }) => {
  const ctx = await requireManager();
  const bill = await getBill(id, ctx.restaurantId);
  if (!bill) throw new ApiError(404, 'Bill not found');
  // The original populated orderId with the order document
  const order = await getOrder(bill.orderId, ctx.restaurantId);
  return json({ ...bill, orderId: order || bill.orderId });
});

// Bill History → "Edit & Print" (admin / manager): change the dishes of a generated bill.
//   PUT { items: [{ name, quantity, price? , menuItemId? }], expectedUpdatedAt }
// The SAME bill is updated (same Bill No, same order): no new bill. A dish already on the bill
// keeps its billed price; a dish added from the menu gets today's menu price. The bill's discount
// (% or ₹) and GST rate stay as they were and are worked out again on the new amount.
export const PUT = route(async (req, { id }) => {
  const ctx = await requireManager();
  if (!isUuid(id)) throw new ApiError(404, 'Bill not found');
  const bill = await getBill(id, ctx.restaurantId);
  if (!bill) throw new ApiError(404, 'Bill not found');
  const body = await readBody(req);

  const wanted = Array.isArray(body.items) ? body.items.slice(0, 200) : [];
  if (!wanted.length) throw new ApiError(400, 'A bill needs at least one dish');

  // Prices: what the bill already charged for that dish, else the menu price
  const billedPrice = new Map<string, number>(bill.items.map((i: any) => [String(i.name).toLowerCase(), Number(i.price)]));
  const menuIds = wanted.map((w: any) => w.menuItemId).filter((x: unknown) => isUuid(x));
  const menu = menuIds.length
    ? ((await db().from('menu_items').select('id, name, price').eq('restaurant_id', ctx.restaurantId).in('id', menuIds)).data || [])
    : [];
  const merged = new Map<string, { name: string; quantity: number; price: number }>();
  for (const w of wanted) {
    const quantity = Number(w?.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) throw new ApiError(400, 'Quantity must be 1 to 999');
    const fromMenu = isUuid(w?.menuItemId) ? menu.find((m: any) => m.id === w.menuItemId) : null;
    const name = String(fromMenu?.name ?? w?.name ?? '').trim().slice(0, 120);
    if (!name) throw new ApiError(400, 'Dish name missing');
    const price = billedPrice.get(name.toLowerCase()) ?? (fromMenu ? Number(fromMenu.price) : NaN);
    if (!Number.isFinite(price) || price < 0) throw new ApiError(400, `"${name}" is not on the menu`);
    const key = name.toLowerCase();
    const cur = merged.get(key);
    if (cur) cur.quantity += quantity;
    else merged.set(key, { name, quantity, price });
  }
  const items = [...merged.values()];

  // Same maths as generating a bill: discount on the food amount, then GST
  const subtotal = Math.round(items.reduce((n, i) => n + i.price * i.quantity, 0) * 100) / 100;
  const discount = bill.discountType === 'percent' || bill.discountType === 'amount'
    ? billDiscount(subtotal, { type: bill.discountType, value: bill.discountValue })
    : Math.min(subtotal, Number(bill.discountAmount) || 0);
  const totals = computeTotals(subtotal, Number(bill.gstRate) || 0, discount);

  try {
    await rpc('edit_bill', {
      p: {
        bill_id: bill._id,
        restaurant_id: ctx.restaurantId,
        expected_updated_at: typeof body.expectedUpdatedAt === 'string' ? body.expectedUpdatedAt : '',
        items,
        subtotal: totals.subtotal,
        discount_amount: totals.discountAmount,
        gst_amount: totals.gstAmount,
        total_amount: totals.totalAmount,
        edited_by_name: ctx.user.name || '',
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('BILL_NOT_FOUND')) throw new ApiError(404, 'Bill not found');
    if (msg.includes('BILL_CHANGED')) throw new ApiError(409, 'This bill was just changed by someone else. Close it and open it again.');
    if (msg.includes('BILL_EMPTY')) throw new ApiError(400, 'A bill needs at least one dish');
    if (/edit_bill|PGRST202|Could not find the function/i.test(msg)) throw new ApiError(400, 'Run the Edit Bill SQL in Supabase first.');
    throw err;
  }

  const updated = await getBill(bill._id, ctx.restaurantId);
  await broadcast([staffMessage(ctx.restaurantId, 'bill-updated', updated)]);
  return json(updated);
}, 400);
