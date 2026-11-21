import { requireQueueAccess } from '@/server/auth';
import { db, must } from '@/server/db';
import { ApiError, json, readBody, route } from '@/server/http';
import { waitlistDoc } from '@/server/mappers';
import { broadcast, staffMessage } from '@/server/realtime';
import { normalizePhone, toPositiveInt } from '@/server/validate';
import { ACTIVE_WAITLIST, nextTokenNumber, todayStart } from '@/server/waitlist';

// Today's waiting list, plus anyone from earlier who is still waiting.
export const GET = route(async () => {
  const ctx = await requireQueueAccess();
  const rows = must(await db().from('waitlist').select('*')
    .eq('restaurant_id', ctx.restaurantId)
    .or(`status.in.(${ACTIVE_WAITLIST.join(',')}),created_at.gte.${todayStart()}`)
    .order('created_at', { ascending: true })
    .limit(500));
  return json(rows.map(waitlistDoc));
});

// Add a guest to the queue.
export const POST = route(async (req) => {
  const ctx = await requireQueueAccess();
  const body = await readBody(req);

  const name = String(body.name || '').trim().slice(0, 60);
  if (!name) throw new ApiError(400, 'Enter the guest name');
  const phone = normalizePhone(body.phone);
  if (!phone) throw new ApiError(400, 'Enter a valid 10-digit mobile number');
  const partySize = toPositiveInt(body.partySize, { min: 1, max: 50 });
  if (!partySize) throw new ApiError(400, 'Party size must be between 1 and 50');
  const notes = String(body.notes || '').trim().slice(0, 200);

  const { data: already } = await db().from('waitlist').select('token_number')
    .eq('restaurant_id', ctx.restaurantId).eq('phone', phone).in('status', ACTIVE_WAITLIST)
    .limit(1).maybeSingle();
  if (already) throw new ApiError(400, `This number is already in the queue (token #${already.token_number})`);

  const { data: row, error } = await db().from('waitlist').insert({
    restaurant_id: ctx.restaurantId,
    token_number: await nextTokenNumber(ctx.restaurantId),
    name,
    phone,
    party_size: partySize,
    notes,
    created_by: ctx.user.id,
  }).select('*').single();
  if (error) throw new ApiError(400, error.message);

  const doc = waitlistDoc(row);
  await broadcast([staffMessage(ctx.restaurantId, 'waitlist-updated', doc)]);
  return json(doc, 201);
}, 400);
