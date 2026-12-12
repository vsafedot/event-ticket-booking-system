const { setup, signup, createEvent, request } = require('./helpers');

let ctx, admin, user;
const search = (qs) => request(ctx.app).get('/api/events/search').query(qs).set(user.auth);
const codes = (res) => res.body.map((e) => e.eventCode).sort();

beforeEach(async () => {
  ctx = setup();
  admin = await signup(ctx, 'admin@x.com', { admin: true });
  user = await signup(ctx, 'user@x.com');
  await createEvent(ctx, admin, { eventCode: 'ROCK', name: 'Rock Night', venue: 'Grand Arena', category: 'concert', startsAt: '2027-01-10T18:00:00Z', ticketPrice: 50 });
  await createEvent(ctx, admin, { eventCode: 'JAZZ', name: 'Jazz Evening', venue: 'Blue Hall', category: 'concert', startsAt: '2027-02-10T18:00:00Z', ticketPrice: 30 });
  await createEvent(ctx, admin, { eventCode: 'DEVCON', name: 'DevCon 2027', venue: 'Grand Arena', category: 'conference', startsAt: '2027-03-10T09:00:00Z', ticketPrice: 200 });
  await createEvent(ctx, admin, { eventCode: 'OLD', name: 'Rock Past', venue: 'Grand Arena', category: 'concert', startsAt: '2026-11-01T18:00:00Z', ticketPrice: 10 });
});
afterEach(() => ctx.cleanup());

test('by name (partial, case-insensitive)', async () => expect(codes(await search({ name: 'rock' }))).toEqual(['ROCK']));
test('by venue', async () => expect(codes(await search({ venue: 'grand' }))).toEqual(['DEVCON', 'ROCK']));
test('by category', async () => expect(codes(await search({ category: 'Concert' }))).toEqual(['JAZZ', 'ROCK']));
test('by date range (inclusive)', async () =>
  expect(codes(await search({ from: '2027-01-10T18:00:00Z', to: '2027-02-10T18:00:00Z' }))).toEqual(['JAZZ', 'ROCK']));
test('by price range', async () => expect(codes(await search({ minPrice: 40, maxPrice: 100 }))).toEqual(['ROCK']));
test('combined filters', async () =>
  expect(codes(await search({ venue: 'grand', category: 'concert', maxPrice: 60 }))).toEqual(['ROCK']));
test('no filters returns all upcoming; past events excluded', async () =>
  expect(codes(await search({}))).toEqual(['DEVCON', 'JAZZ', 'ROCK']));
test('LIKE wildcards in input are treated literally', async () => expect((await search({ name: '%' })).body).toEqual([]));
test.each([[{ from: 'garbage' }], [{ minPrice: 'abc' }], [{ minPrice: 100, maxPrice: 10 }], [{ from: '2027-03-01', to: '2027-01-01' }]])(
  'invalid params %j give 400', async (qs) => expect((await search(qs)).status).toBe(400));
test('requires authentication', async () =>
  expect((await request(ctx.app).get('/api/events/search')).status).toBe(401));
