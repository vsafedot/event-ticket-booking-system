const { AppError } = require('./errors');

const toCents = (price) => Math.round(price * 100);

function toEvent(r) {
  return {
    id: r.id,
    eventCode: r.event_code,
    name: r.name,
    venue: r.venue,
    category: r.category,
    startsAt: r.starts_at,
    ticketPrice: r.ticket_price_cents / 100,
    seatsAvailable: r.seats_available,
  };
}

const bad = (code, message) => new AppError(400, code, message);
const nonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;

function parsePrice(v, field = 'ticketPrice') {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) {
    throw bad('INVALID_PRICE', `${field} must be a non-negative number with at most 2 decimals`);
  }
  return toCents(v);
}

function parseDate(v, field) {
  const d = typeof v === 'string' ? new Date(v) : null;
  if (!d || Number.isNaN(d.getTime())) throw bad('INVALID_DATE', `${field} must be a valid ISO date-time`);
  return d.toISOString();
}

const FIELD_RULES = {
  eventCode: (v) => (nonEmpty(v) ? ['event_code', v.trim()] : fail('eventCode')),
  name: (v) => (nonEmpty(v) ? ['name', v.trim()] : fail('name')),
  venue: (v) => (nonEmpty(v) ? ['venue', v.trim()] : fail('venue')),
  category: (v) => (nonEmpty(v) ? ['category', v.trim().toLowerCase()] : fail('category')),
  startsAt: (v) => ['starts_at', parseDate(v, 'startsAt')],
  ticketPrice: (v) => ['ticket_price_cents', parsePrice(v)],
};
function fail(field) {
  throw bad('INVALID_FIELD', `${field} must be a non-empty string`);
}

function clean(body, { partial }) {
  if (!body || typeof body !== 'object') throw bad('INVALID_BODY', 'Request body must be a JSON object');
  const out = {};
  for (const [key, rule] of Object.entries(FIELD_RULES)) {
    if (body[key] === undefined) {
      if (!partial) throw bad('MISSING_FIELD', `${key} is required`);
      continue;
    }
    const [col, val] = rule(body[key]);
    out[col] = val;
  }
  if (!partial) {
    const s = body.seatsAvailable;
    if (!Number.isInteger(s) || s < 0) throw bad('INVALID_SEATS', 'seatsAvailable must be an integer >= 0');
    out.seats_available = s;
  }
  if (partial && Object.keys(out).length === 0) throw bad('NO_FIELDS', 'No updatable fields supplied');
  return out;
}

function isUniqueViolation(e) {
  return e && typeof e.code === 'string' && e.code.startsWith('SQLITE_CONSTRAINT_UNIQUE');
}
const codeTaken = () => new AppError(409, 'EVENT_CODE_TAKEN', 'An event with this event code already exists');

function createEventService({ db, clock }) {
  const getRow = (id) => db.prepare('SELECT * FROM events WHERE id = ?').get(id);
  const notFound = () => new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');

  return {
    create(body) {
      const f = clean(body, { partial: false });
      try {
        const info = db
          .prepare(
            `INSERT INTO events (event_code, name, venue, category, starts_at, ticket_price_cents, seats_available)
             VALUES (@event_code, @name, @venue, @category, @starts_at, @ticket_price_cents, @seats_available)`
          )
          .run(f);
        return toEvent(getRow(info.lastInsertRowid));
      } catch (e) {
        if (isUniqueViolation(e)) throw codeTaken();
        throw e;
      }
    },

    update(id, body) {
      if (!getRow(id)) throw notFound();
      const f = clean(body, { partial: true });
      const sets = Object.keys(f).map((c) => `${c} = @${c}`).join(', ');
      try {
        db.prepare(`UPDATE events SET ${sets} WHERE id = @id`).run({ ...f, id });
      } catch (e) {
        if (isUniqueViolation(e)) throw codeTaken();
        throw e;
      }
      return toEvent(getRow(id));
    },

    remove(id) {
      if (!getRow(id)) throw notFound();
      const confirmed = db
        .prepare("SELECT COUNT(*) AS n FROM bookings WHERE event_id = ? AND status = 'CONFIRMED'")
        .get(id).n;
      if (confirmed > 0) {
        throw new AppError(409, 'EVENT_HAS_BOOKINGS', 'Cannot delete an event with confirmed bookings');
      }
      db.prepare('DELETE FROM events WHERE id = ?').run(id);
    },

    list() {
      return db
        .prepare('SELECT * FROM events WHERE starts_at > ? ORDER BY starts_at ASC')
        .all(clock().toISOString())
        .map(toEvent);
    },

    search(q = {}) {
      const where = ['starts_at > @now'];
      const params = { now: clock().toISOString() };
      const like = (s) => `%${String(s).replace(/[\\%_]/g, '\\$&')}%`;
      const str = (k) => (typeof q[k] === 'string' && q[k].trim() ? q[k].trim() : undefined);

      if (str('name')) { where.push("name LIKE @name ESCAPE '\\'"); params.name = like(str('name')); }
      if (str('venue')) { where.push("venue LIKE @venue ESCAPE '\\'"); params.venue = like(str('venue')); }
      if (str('category')) { where.push('category = @category'); params.category = str('category').toLowerCase(); }
      if (str('from')) { where.push('starts_at >= @from'); params.from = parseDate(str('from'), 'from'); }
      if (str('to')) { where.push('starts_at <= @to'); params.to = parseDate(str('to'), 'to'); }
      const num = (k) => {
        const n = Number(str(k));
        if (!Number.isFinite(n) || n < 0) throw bad('INVALID_PRICE', `${k} must be a non-negative number`);
        return toCents(n);
      };
      if (str('minPrice')) { where.push('ticket_price_cents >= @minP'); params.minP = num('minPrice'); }
      if (str('maxPrice')) { where.push('ticket_price_cents <= @maxP'); params.maxP = num('maxPrice'); }
      if (params.from && params.to && params.from > params.to) {
        throw bad('INVALID_RANGE', 'from must not be after to');
      }
      if (params.minP !== undefined && params.maxP !== undefined && params.minP > params.maxP) {
        throw bad('INVALID_RANGE', 'minPrice must not exceed maxPrice');
      }
      return db
        .prepare(`SELECT * FROM events WHERE ${where.join(' AND ')} ORDER BY starts_at ASC`)
        .all(params)
        .map(toEvent);
    },

    addSeats(id, seats) {
      if (!Number.isInteger(seats) || seats < 1) {
        throw bad('INVALID_SEATS', 'seats must be a whole number of at least 1');
      }
      const info = db.prepare('UPDATE events SET seats_available = seats_available + ? WHERE id = ?').run(seats, id);
      if (info.changes === 0) throw notFound();
      return toEvent(getRow(id));
    },
  };
}

module.exports = { createEventService, toEvent };
