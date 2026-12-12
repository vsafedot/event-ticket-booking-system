const { setup, signup, request } = require('./helpers');

describe('Security Middleware', () => {
  let ctx;
  beforeEach(() => { ctx = setup(); });
  afterEach(() => ctx.cleanup());

  describe('Rate Limiting - Authentication Endpoints', () => {
    it('allows 5 login requests within rate limit', async () => {
      for (let i = 0; i < 5; i++) {
        const res = await request(ctx.app)
          .post('/api/auth/login')
          .send({ email: 'test@example.com', password: 'wrong' });
        expect(res.status).not.toBe(429);
      }
    });

    it('blocks 6th login request with 429 status', async () => {
      for (let i = 0; i < 5; i++) {
        await request(ctx.app)
          .post('/api/auth/login')
          .send({ email: 'test@example.com', password: 'wrong' });
      }
      const res = await request(ctx.app)
        .post('/api/auth/login')
        .send({ email: 'test@example.com', password: 'wrong' });
      expect(res.status).toBe(429);
      expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
      expect(res.body.error.message).toBe('Too many requests, please try again later.');
    });

    it('allows 5 register requests within rate limit', async () => {
      for (let i = 0; i < 5; i++) {
        const res = await request(ctx.app)
          .post('/api/auth/register')
          .send({ email: `user${i}@example.com`, password: 'Password123' });
        expect(res.status).not.toBe(429);
      }
    });

    it('blocks 6th register request with 429 status', async () => {
      for (let i = 0; i < 5; i++) {
        await request(ctx.app)
          .post('/api/auth/register')
          .send({ email: `user${i}@example.com`, password: 'Password123' });
      }
      const res = await request(ctx.app)
        .post('/api/auth/register')
        .send({ email: 'user6@example.com', password: 'Password123' });
      expect(res.status).toBe(429);
      expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
    });
  });

  describe('Rate Limiting - Booking Endpoints', () => {
    it('allows 10 booking requests within rate limit', async () => {
      const admin = await signup(ctx, 'admin@example.com', { admin: true });
      const event = await request(ctx.app)
        .post('/api/events')
        .set(admin.auth)
        .send({
          eventCode: 'EVT-001',
          name: 'Concert',
          venue: 'Arena',
          category: 'concert',
          startsAt: '2027-01-15T18:00:00.000Z',
          ticketPrice: 50,
          seatsAvailable: 100,
        });
      
      const user = await signup(ctx, 'user@example.com');
      
      for (let i = 0; i < 10; i++) {
        const res = await request(ctx.app)
          .post(`/api/events/${event.body.id}/book`)
          .set(user.auth)
          .send({ tickets: 1 });
        expect(res.status).not.toBe(429);
      }
    });

    it('blocks 11th booking request with 429 status', async () => {
      const admin = await signup(ctx, 'admin@example.com', { admin: true });
      const event = await request(ctx.app)
        .post('/api/events')
        .set(admin.auth)
        .send({
          eventCode: 'EVT-001',
          name: 'Concert',
          venue: 'Arena',
          category: 'concert',
          startsAt: '2027-01-15T18:00:00.000Z',
          ticketPrice: 50,
          seatsAvailable: 100,
        });
      
      const user = await signup(ctx, 'user@example.com');
      
      for (let i = 0; i < 10; i++) {
        await request(ctx.app)
          .post(`/api/events/${event.body.id}/book`)
          .set(user.auth)
          .send({ tickets: 1 });
      }

      const res = await request(ctx.app)
        .post(`/api/events/${event.body.id}/book`)
        .set(user.auth)
        .send({ tickets: 1 });
      expect(res.status).toBe(429);
      expect(res.body.error.code).toBe('TOO_MANY_REQUESTS');
    });

    it('booking rate limits are independent from auth rate limits', async () => {
      // Create admin and user first (before maxing out auth limit)
      const admin = await signup(ctx, 'admin@example.com', { admin: true });
      const user = await signup(ctx, 'user@example.com');
      
      // Create event
      const event = await request(ctx.app)
        .post('/api/events')
        .set(admin.auth)
        .send({
          eventCode: 'EVT-001',
          name: 'Concert',
          venue: 'Arena',
          category: 'concert',
          startsAt: '2027-01-15T18:00:00.000Z',
          ticketPrice: 50,
          seatsAvailable: 100,
        });
      
      // Now max out auth rate limit (3 more requests, we already did 2 above)
      for (let i = 0; i < 3; i++) {
        await request(ctx.app)
          .post('/api/auth/login')
          .send({ email: 'test@example.com', password: 'wrong' });
      }

      // Booking should still work despite auth limit being hit
      const res = await request(ctx.app)
        .post(`/api/events/${event.body.id}/book`)
        .set(user.auth)
        .send({ tickets: 1 });
      expect(res.status).toBe(201);
    });
  });

  describe('Security Headers', () => {
    it('includes X-Content-Type-Options: nosniff header', async () => {
      const user = await signup(ctx, 'user@example.com');
      const res = await request(ctx.app)
        .get('/api/events')
        .set(user.auth);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    });

    it('includes X-Frame-Options header', async () => {
      const user = await signup(ctx, 'user@example.com');
      const res = await request(ctx.app)
        .get('/api/events')
        .set(user.auth);
      expect(res.headers['x-frame-options']).toBeDefined();
    });

    it('includes Content-Security-Policy header', async () => {
      const user = await signup(ctx, 'user@example.com');
      const res = await request(ctx.app)
        .get('/api/events')
        .set(user.auth);
      expect(res.headers['content-security-policy']).toBeDefined();
    });

    it('includes X-DNS-Prefetch-Control header', async () => {
      const user = await signup(ctx, 'user@example.com');
      const res = await request(ctx.app)
        .get('/api/events')
        .set(user.auth);
      expect(res.headers['x-dns-prefetch-control']).toBeDefined();
    });

    it('includes security headers on error responses', async () => {
      const res = await request(ctx.app)
        .get('/api/events');
      expect(res.status).toBe(401);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBeDefined();
    });
  });
});
