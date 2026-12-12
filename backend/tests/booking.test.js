const { setup, signup, createEvent, request } = require('./helpers');

let ctx, admin, user, event;
const book = (tickets, who = user, id = event.id) =>
  request(ctx.app).post(`/api/events/${id}/book`).set(who.auth).send({ tickets });
const seats = async () => (await request(ctx.app).get('/api/events').set(user.auth)).body.find((e) => e.id === event.id).seatsAvailable;

beforeEach(async () => {
  ctx = setup();
  admin = await signup(ctx, 'admin@x.com', { admin: true });
  user = await signup(ctx, 'user@x.com');
  event = await createEvent(ctx, admin, { seatsAvailable: 10, ticketPrice: 49.99 });
});
afterEach(() => ctx.cleanup());

describe('booking', () => {
  test('success decrements seats and stores a full record', async () => {
    const res = await book(3);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(Number), userId: user.user.id, eventId: event.id, tickets: 3,
      totalPrice: 149.97, bookedAt: '2026-12-10T10:00:00.000Z', status: 'CONFIRMED',
    });
    expect(await seats()).toBe(7);
  });
  test.each([[0], [-1], [1.5], ['abc'], ['2'], [null], [undefined]])('invalid ticket count %p gives 400, seats unchanged', async (t) => {
    const res = await book(t);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_TICKET_COUNT');
    expect(await seats()).toBe(10);
  });
  test('more tickets than seats gives 409, seats unchanged', async () => {
    const res = await book(11);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('NOT_ENOUGH_SEATS');
    expect(await seats()).toBe(10);
  });
  test('can book exactly the remaining seats, then no more', async () => {
    expect((await book(10)).status).toBe(201);
    expect(await seats()).toBe(0);
    expect((await book(1)).status).toBe(409);
  });
  test('past event cannot be booked', async () => {
    ctx.time.now = new Date('2027-01-15T18:00:00.000Z'); // exactly at start
    const res = await book(1);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EVENT_IN_PAST');
  });
  test('unknown event gives 404', async () => expect((await book(1, user, 9999)).status).toBe(404));
  test('requires authentication', async () =>
    expect((await request(ctx.app).post(`/api/events/${event.id}/book`).send({ tickets: 1 })).status).toBe(401));
  test('later price change does not alter an existing booking', async () => {
    await book(2);
    await request(ctx.app).put(`/api/events/${event.id}`).set(admin.auth).send({ ticketPrice: 500 });
    const mine = await request(ctx.app).get('/api/bookings/me').set(user.auth);
    expect(mine.body[0].totalPrice).toBe(99.98);
    expect((await book(1)).body.totalPrice).toBe(500);
  });
  test('floating-point safe totals (0.1 x 3)', async () => {
    const e = await createEvent(ctx, admin, { eventCode: 'CHEAP', ticketPrice: 0.1 });
    expect((await book(3, user, e.id)).body.totalPrice).toBe(0.3);
  });
});

describe('GET /api/bookings/me', () => {
  test("only returns the caller's bookings", async () => {
    const other = await signup(ctx, 'other@x.com');
    await book(1);
    await book(2, other);
    const mine = await request(ctx.app).get('/api/bookings/me').set(user.auth);
    expect(mine.body).toHaveLength(1);
    expect(mine.body[0].userId).toBe(user.user.id);
  });
});

describe('add-seats', () => {
  const add = (seats, who = admin, id = event.id) => request(ctx.app).post(`/api/events/${id}/add-seats`).set(who.auth).send({ seats });
  test('admin adds seats', async () => {
    const res = await add(50);
    expect(res.status).toBe(200);
    expect(res.body.seatsAvailable).toBe(60);
  });
  test('non-admin gets 403', async () => expect((await add(5, user)).status).toBe(403));
  test.each([[0], [-3], [2.5], ['x'], [undefined]])('invalid seats %p gives 400', async (s) => {
    expect((await add(s)).status).toBe(400);
    expect(await seats()).toBe(10);
  });
  test('unknown event gives 404', async () => expect((await add(5, admin, 9999)).status).toBe(404));
});

describe('cancellation', () => {
  const cancel = (id, who = user) => request(ctx.app).post(`/api/bookings/${id}/cancel`).set(who.auth);
  test('owner cancels: status updated, tickets returned', async () => {
    const b = (await book(4)).body;
    expect(await seats()).toBe(6);
    const res = await cancel(b.id);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('CANCELLED');
    expect(await seats()).toBe(10);
  });
  test('non-owner gets 403, nothing changes', async () => {
    const b = (await book(2)).body;
    const other = await signup(ctx, 'other@x.com');
    expect((await cancel(b.id, other)).status).toBe(403);
    expect(await seats()).toBe(8);
  });
  test('admin cannot cancel someone else\'s booking either', async () => {
    const b = (await book(2)).body;
    expect((await cancel(b.id, admin)).status).toBe(403);
  });
  test('cannot cancel twice, seats returned only once', async () => {
    const b = (await book(2)).body;
    await cancel(b.id);
    const res = await cancel(b.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALREADY_CANCELLED');
    expect(await seats()).toBe(10);
  });
  test('cannot cancel once the event has started', async () => {
    const b = (await book(2)).body;
    ctx.time.now = new Date('2027-01-15T18:00:00.000Z');
    const res = await cancel(b.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EVENT_STARTED');
  });
  test('unknown booking gives 404', async () => expect((await cancel(9999)).status).toBe(404));
});

describe('concurrency', () => {
  test('simultaneous bookings for the last seats never oversell', async () => {
    const e = await createEvent(ctx, admin, { eventCode: 'LAST', seatsAvailable: 3 });
    const results = await Promise.all(Array.from({ length: 8 }, () => book(1, user, e.id)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 409)).toHaveLength(5);
    const row = ctx.db.prepare('SELECT seats_available FROM events WHERE id = ?').get(e.id);
    expect(row.seats_available).toBe(0);
  });
});
