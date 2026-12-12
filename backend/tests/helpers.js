const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');

const NOW = new Date('2026-12-10T10:00:00.000Z');

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tickets-'));
  const db = openDb(path.join(dir, 'test.db')); // real file-backed SQLite DB, fresh per test
  const time = { now: new Date(NOW) };
  const app = createApp({ db, clock: () => time.now, jwtSecret: 'test-secret', bcryptRounds: 4 });
  return {
    app, db, time,
    cleanup() {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function signup(ctx, email, { admin = false } = {}) {
  const password = 'password123';
  await request(ctx.app).post('/api/auth/register').send({ email, password });
  if (admin) ctx.db.prepare("UPDATE users SET role = 'ADMIN' WHERE email = ?").run(email);
  const res = await request(ctx.app).post('/api/auth/login').send({ email, password });
  return { token: res.body.token, user: res.body.user, auth: { Authorization: `Bearer ${res.body.token}` } };
}

const eventBody = (o = {}) => ({
  eventCode: 'EVT-001',
  name: 'Rock Night',
  venue: 'Grand Arena',
  category: 'concert',
  startsAt: '2027-01-15T18:00:00.000Z',
  ticketPrice: 50,
  seatsAvailable: 100,
  ...o,
});

async function createEvent(ctx, admin, overrides) {
  const res = await request(ctx.app).post('/api/events').set(admin.auth).send(eventBody(overrides));
  if (res.status !== 201) throw new Error(`createEvent failed: ${JSON.stringify(res.body)}`);
  return res.body;
}

module.exports = { setup, signup, eventBody, createEvent, request, NOW };
