const { setup, signup, eventBody, createEvent, request } = require('./helpers');

let ctx, admin, user;
beforeEach(async () => {
  ctx = setup();
  admin = await signup(ctx, 'admin@x.com', { admin: true });
  user = await signup(ctx, 'user@x.com');
});
afterEach(() => ctx.cleanup());

describe('create', () => {
  test('admin creates an event', async () => {
    const res = await request(ctx.app).post('/api/events').set(admin.auth).send(eventBody());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: expect.any(Number), eventCode: 'EVT-001', ticketPrice: 50, seatsAvailable: 100 });
  });
  test('duplicate event code gives 409 (case-insensitive)', async () => {
    await createEvent(ctx, admin);
    const res = await request(ctx.app).post('/api/events').set(admin.auth).send(eventBody({ eventCode: 'evt-001' }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EVENT_CODE_TAKEN');
  });
  test.each([
    [{ name: '' }], [{ startsAt: 'not a date' }], [{ ticketPrice: -1 }], [{ ticketPrice: 'free' }],
    [{ ticketPrice: 10.999 }], [{ seatsAvailable: -5 }], [{ seatsAvailable: 1.5 }], [{ eventCode: undefined }],
  ])('rejects invalid body %j with 400', async (override) => {
    const res = await request(ctx.app).post('/api/events').set(admin.auth).send(eventBody(override));
    expect(res.status).toBe(400);
  });
  test('malformed JSON gives 400', async () => {
    const res = await request(ctx.app).post('/api/events').set(admin.auth).set('Content-Type', 'application/json').send('{bad');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });
});

describe('list', () => {
  test('returns only upcoming events, soonest first', async () => {
    await createEvent(ctx, admin, { eventCode: 'LATE', startsAt: '2027-03-01T10:00:00Z' });
    await createEvent(ctx, admin, { eventCode: 'PAST', startsAt: '2026-12-01T10:00:00Z' });
    await createEvent(ctx, admin, { eventCode: 'SOON', startsAt: '2027-01-01T10:00:00Z' });
    const res = await request(ctx.app).get('/api/events').set(user.auth);
    expect(res.status).toBe(200);
    expect(res.body.map((e) => e.eventCode)).toEqual(['SOON', 'LATE']);
  });
  test('an event that starts later becomes "past" as the clock advances', async () => {
    await createEvent(ctx, admin);
    ctx.time.now = new Date('2027-01-16T00:00:00Z');
    const res = await request(ctx.app).get('/api/events').set(user.auth);
    expect(res.body).toEqual([]);
  });
});

describe('update', () => {
  test('admin updates details', async () => {
    const e = await createEvent(ctx, admin);
    const res = await request(ctx.app).put(`/api/events/${e.id}`).set(admin.auth).send({ name: 'Renamed', ticketPrice: 75.5 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Renamed', ticketPrice: 75.5, eventCode: 'EVT-001' });
  });
  test('keeping its own event code is allowed', async () => {
    const e = await createEvent(ctx, admin);
    const res = await request(ctx.app).put(`/api/events/${e.id}`).set(admin.auth).send({ eventCode: 'EVT-001', name: 'Same' });
    expect(res.status).toBe(200);
  });
  test("changing to another event's code gives 409", async () => {
    await createEvent(ctx, admin, { eventCode: 'A' });
    const b = await createEvent(ctx, admin, { eventCode: 'B' });
    const res = await request(ctx.app).put(`/api/events/${b.id}`).set(admin.auth).send({ eventCode: 'A' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EVENT_CODE_TAKEN');
  });
  test('non-admin gets 403; unknown id gets 404; empty body gets 400', async () => {
    const e = await createEvent(ctx, admin);
    expect((await request(ctx.app).put(`/api/events/${e.id}`).set(user.auth).send({ name: 'x' })).status).toBe(403);
    expect((await request(ctx.app).put('/api/events/9999').set(admin.auth).send({ name: 'x' })).status).toBe(404);
    expect((await request(ctx.app).put(`/api/events/${e.id}`).set(admin.auth).send({})).status).toBe(400);
  });
  test('seats cannot be changed through update', async () => {
    const e = await createEvent(ctx, admin);
    const res = await request(ctx.app).put(`/api/events/${e.id}`).set(admin.auth).send({ name: 'x', seatsAvailable: 5 });
    expect(res.body.seatsAvailable).toBe(100);
  });
});

describe('delete', () => {
  test('admin deletes; non-admin gets 403; unknown gets 404', async () => {
    const e = await createEvent(ctx, admin);
    expect((await request(ctx.app).delete(`/api/events/${e.id}`).set(user.auth)).status).toBe(403);
    expect((await request(ctx.app).delete(`/api/events/${e.id}`).set(admin.auth)).status).toBe(204);
    expect((await request(ctx.app).delete(`/api/events/${e.id}`).set(admin.auth)).status).toBe(404);
  });
  test('refuses to delete an event with confirmed bookings', async () => {
    const e = await createEvent(ctx, admin);
    await request(ctx.app).post(`/api/events/${e.id}/book`).set(user.auth).send({ tickets: 1 });
    const res = await request(ctx.app).delete(`/api/events/${e.id}`).set(admin.auth);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EVENT_HAS_BOOKINGS');
  });
});
