const { AppError } = require('./errors');

function toBooking(r) {
  return {
    id: r.id,
    userId: r.user_id,
    eventId: r.event_id,
    tickets: r.tickets,
    totalPrice: r.total_price_cents / 100,
    bookedAt: r.booked_at,
    status: r.status,
  };
}

function createBookingService({ db, clock }) {
  const book = db.transaction((userId, eventId, tickets) => {
    const ev = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
    if (!ev) throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');
    const now = clock();
    if (new Date(ev.starts_at) <= now) {
      throw new AppError(409, 'EVENT_IN_PAST', 'This event has already started or finished');
    }
    // Atomic conditional decrement: never oversells even under concurrent writers.
    const upd = db
      .prepare('UPDATE events SET seats_available = seats_available - ? WHERE id = ? AND seats_available >= ?')
      .run(tickets, eventId, tickets);
    if (upd.changes === 0) {
      throw new AppError(409, 'NOT_ENOUGH_SEATS', `Only ${ev.seats_available} seat(s) available`);
    }
    const info = db
      .prepare(
        `INSERT INTO bookings (user_id, event_id, tickets, total_price_cents, booked_at, status)
         VALUES (?, ?, ?, ?, ?, 'CONFIRMED')`
      )
      .run(userId, eventId, tickets, ev.ticket_price_cents * tickets, now.toISOString());
    return toBooking(db.prepare('SELECT * FROM bookings WHERE id = ?').get(info.lastInsertRowid));
  });

  const cancel = db.transaction((userId, bookingId) => {
    const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
    if (!b) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
    if (b.user_id !== userId) throw new AppError(403, 'FORBIDDEN', 'You can only cancel your own bookings');
    if (b.status === 'CANCELLED') throw new AppError(409, 'ALREADY_CANCELLED', 'Booking is already cancelled');
    const ev = db.prepare('SELECT * FROM events WHERE id = ?').get(b.event_id);
    if (new Date(ev.starts_at) <= clock()) {
      throw new AppError(409, 'EVENT_STARTED', 'Cannot cancel after the event has started');
    }
    db.prepare("UPDATE bookings SET status = 'CANCELLED' WHERE id = ?").run(bookingId);
    db.prepare('UPDATE events SET seats_available = seats_available + ? WHERE id = ?').run(b.tickets, b.event_id);
    return toBooking(db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId));
  });

  return {
    book(userId, eventId, tickets) {
      if (!Number.isInteger(tickets) || tickets < 1) {
        throw new AppError(400, 'INVALID_TICKET_COUNT', 'tickets must be a whole number of at least 1');
      }
      return book.immediate(userId, eventId, tickets);
    },
    cancel(userId, bookingId) {
      return cancel.immediate(userId, bookingId);
    },
    listForUser(userId) {
      return db
        .prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY id DESC')
        .all(userId)
        .map(toBooking);
    },
  };
}

module.exports = { createBookingService };
