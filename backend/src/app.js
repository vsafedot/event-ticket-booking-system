const express = require('express');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');
const { AppError } = require('./errors');
const { createAuthService } = require('./authService');
const { createEventService } = require('./eventService');
const { createBookingService } = require('./bookingService');

function parseId(raw) {
  return /^\d+$/.test(raw) ? Number(raw) : null;
}

function createApp({ db, clock = () => new Date(), jwtSecret, bcryptRounds }) {
  if (!jwtSecret) throw new Error('jwtSecret is required');
  const auth = createAuthService({ db, jwtSecret, bcryptRounds });
  const events = createEventService({ db, clock });
  const bookings = createBookingService({ db, clock });

  const app = express();
  
  // Security headers
  app.use(helmet());
  
  // Rate limiters
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          code: 'TOO_MANY_REQUESTS',
          message: 'Too many requests, please try again later.'
        }
      });
    }
  });

  const bookingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          code: 'TOO_MANY_REQUESTS',
          message: 'Too many requests, please try again later.'
        }
      });
    }
  });

  app.use(express.json());

  const authenticate = (req, _res, next) => {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    const user = m && auth.userFromToken(m[1]);
    if (!user) return next(new AppError(401, 'UNAUTHENTICATED', 'A valid bearer token is required'));
    req.user = user;
    next();
  };
  const adminOnly = (req, _res, next) =>
    req.user.role === 'ADMIN' ? next() : next(new AppError(403, 'FORBIDDEN', 'Admin access required'));
  const id = (req, code, message) => {
    const n = parseId(req.params.id);
    if (n === null) throw new AppError(404, code, message);
    return n;
  };
  const eventId = (req) => id(req, 'EVENT_NOT_FOUND', 'Event not found');
  const bookingId = (req) => id(req, 'BOOKING_NOT_FOUND', 'Booking not found');

  // Auth
  app.post('/api/auth/register', authLimiter, (req, res) => res.status(201).json({ user: auth.register(req.body) }));
  app.post('/api/auth/login', authLimiter, (req, res) => res.json(auth.login(req.body)));

  // Events
  app.post('/api/events', authenticate, adminOnly, (req, res) => res.status(201).json(events.create(req.body)));
  app.get('/api/events', authenticate, (_req, res) => res.json(events.list()));
  app.get('/api/events/search', authenticate, (req, res) => res.json(events.search(req.query)));
  app.put('/api/events/:id', authenticate, adminOnly, (req, res) => res.json(events.update(eventId(req), req.body)));
  app.delete('/api/events/:id', authenticate, adminOnly, (req, res) => {
    events.remove(eventId(req));
    res.status(204).end();
  });

  // Bookings
  app.post('/api/events/:id/book', authenticate, bookingLimiter, (req, res) =>
    res.status(201).json(bookings.book(req.user.id, eventId(req), (req.body || {}).tickets))
  );
  app.post('/api/events/:id/add-seats', authenticate, adminOnly, (req, res) =>
    res.json(events.addSeats(eventId(req), (req.body || {}).seats))
  );
  app.get('/api/bookings/me', authenticate, (req, res) => res.json(bookings.listForUser(req.user.id)));
  app.post('/api/bookings/:id/cancel', authenticate, (req, res) =>
    res.json(bookings.cancel(req.user.id, bookingId(req)))
  );

  app.use((_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Route not found')));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message } });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Malformed JSON body' } });
    }
    console.error(err);
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
  });

  return app;
}

module.exports = { createApp };
