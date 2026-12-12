# Event Ticket Booking System (TDD Kata)

Node.js + Express (plain JavaScript) API with a real SQLite database (`better-sqlite3`), JWT auth,
and a React + Vite frontend. 76 Jest/Supertest tests cover the business rules.

## Run it

```bash
# Backend (http://localhost:3000)
cd backend
npm install
export JWT_SECRET='change-me'          # required
npm run create-admin -- admin@example.com 'StrongPass123'
npm start

# Frontend (http://localhost:5173, proxies /api to :3000)
cd frontend
npm install
npm run dev
```

Tests: `cd backend && npm test` (each test gets a fresh SQLite file in the OS temp dir).

## Design notes

| Concern | Decision |
|---|---|
| Layers | `app.js` (HTTP, auth middleware) -> `*Service.js` (rules + SQL) -> SQLite |
| Overselling | `UPDATE events SET seats_available = seats_available - ? WHERE id = ? AND seats_available >= ?` inside a `BEGIN IMMEDIATE` transaction with the booking insert |
| Time | A `clock` function is injected into the app, so "past event" and "cancel after start" tests control time |
| Money | Stored as integer cents; the API speaks decimal (max 2 places) |
| Roles | Public registration always creates `USER`; admins come from `npm run create-admin` |
| Errors | `{ "error": { "code": "EVENT_CODE_TAKEN", "message": "..." } }` |
| Event codes | Unique, case-insensitive (`EVT-1` == `evt-1`) |
| "Past" | An event is bookable/cancellable only while `startsAt > now` |
| Delete | Rejected (409) while confirmed bookings exist |
| Update | Cannot change seats; use `add-seats` |
| Lists | `GET /api/events` and `/search` return upcoming events only, soonest first |

## API

| Method | Path | Access |
|---|---|---|
| POST | `/api/auth/register` `/api/auth/login` | public |
| POST | `/api/events` | admin |
| GET | `/api/events`, `/api/events/search?name&venue&category&from&to&minPrice&maxPrice` | user |
| PUT / DELETE | `/api/events/:id` | admin |
| POST | `/api/events/:id/book` `{ "tickets": 2 }` | user |
| POST | `/api/events/:id/add-seats` `{ "seats": 50 }` | admin |
| GET | `/api/bookings/me` | user |
| POST | `/api/bookings/:id/cancel` | booking owner |

## TDD and AI usage

Fill in honestly before submitting: which parts AI scaffolded (project layout, test-case ideas, the
frontend) and which tests you wrote first and watched fail. Reviewers read git history, so commit
per red/green/refactor step.

## Possible next steps

- Rate limiting and helmet; refresh tokens
- Pagination on lists
- A frontend test suite (React Testing Library)
