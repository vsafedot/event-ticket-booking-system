const { setup, signup, request } = require('./helpers');

let ctx;
beforeEach(() => { ctx = setup(); });
afterEach(() => ctx.cleanup());

describe('register', () => {
  test('creates a USER and never returns the password hash', async () => {
    const res = await request(ctx.app).post('/api/auth/register').send({ email: 'a@x.com', password: 'password123' });
    expect(res.status).toBe(201);
    expect(res.body.user).toEqual({ id: expect.any(Number), email: 'a@x.com', role: 'USER' });
    expect(JSON.stringify(res.body)).not.toMatch(/hash|password/i);
  });
  test('ignores a client-supplied role', async () => {
    const res = await request(ctx.app).post('/api/auth/register').send({ email: 'a@x.com', password: 'password123', role: 'ADMIN' });
    expect(res.body.user.role).toBe('USER');
  });
  test('rejects duplicate email (case-insensitive) with 409', async () => {
    await signup(ctx, 'a@x.com');
    const res = await request(ctx.app).post('/api/auth/register').send({ email: 'A@X.com', password: 'password123' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });
  test.each([[{ email: 'nope', password: 'password123' }], [{ email: 'a@x.com', password: 'short' }], [{}]])(
    'rejects invalid input %j with 400', async (body) => {
      const res = await request(ctx.app).post('/api/auth/register').send(body);
      expect(res.status).toBe(400);
    });
});

describe('login', () => {
  test('returns a token for valid credentials', async () => {
    const { token } = await signup(ctx, 'a@x.com');
    expect(typeof token).toBe('string');
  });
  test('wrong password gives 401', async () => {
    await signup(ctx, 'a@x.com');
    const res = await request(ctx.app).post('/api/auth/login').send({ email: 'a@x.com', password: 'wrongpass1' });
    expect(res.status).toBe(401);
  });
  test('unknown user gives the same 401', async () => {
    const res = await request(ctx.app).post('/api/auth/login').send({ email: 'ghost@x.com', password: 'password123' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });
});

describe('protection', () => {
  test('protected route without token gives 401', async () => {
    expect((await request(ctx.app).get('/api/events')).status).toBe(401);
  });
  test('garbage token gives 401', async () => {
    const res = await request(ctx.app).get('/api/events').set('Authorization', 'Bearer nonsense');
    expect(res.status).toBe(401);
  });
  test('non-admin on admin route gives 403', async () => {
    const u = await signup(ctx, 'a@x.com');
    const res = await request(ctx.app).post('/api/events').set(u.auth).send({});
    expect(res.status).toBe(403);
  });
});
