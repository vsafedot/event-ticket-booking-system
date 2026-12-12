import React, { useCallback, useEffect, useState } from 'react';
import { api, setToken, hasToken } from './api.js';

const money = (n) => `$${Number(n).toFixed(2)}`;
const when = (iso) => new Date(iso).toLocaleString();

function useFlash() {
  const [msg, setMsg] = useState(null);
  const flash = (text, kind = 'ok') => {
    setMsg({ text, kind });
    setTimeout(() => setMsg(null), 4000);
  };
  return [msg, flash];
}

function AuthForm({ onAuthed }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      if (mode === 'register') await api('/api/auth/register', { method: 'POST', body: { email, password } });
      const { token, user } = await api('/api/auth/login', { method: 'POST', body: { email, password } });
      setToken(token);
      onAuthed(user);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <form className="card auth" onSubmit={submit}>
      <h2>{mode === 'login' ? 'Log in' : 'Create account'}</h2>
      <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
      <label>Password<input type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
      {error && <p className="msg err">{error}</p>}
      <button type="submit">{mode === 'login' ? 'Log in' : 'Register & log in'}</button>
      <button type="button" className="link" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
        {mode === 'login' ? 'Need an account? Register' : 'Have an account? Log in'}
      </button>
    </form>
  );
}

const EMPTY_FILTERS = { name: '', venue: '', category: '', from: '', to: '', minPrice: '', maxPrice: '' };

function Events({ user, flash }) {
  const [events, setEvents] = useState([]);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [qty, setQty] = useState({});
  const isAdmin = user.role === 'ADMIN';

  const load = useCallback(async (f = filters) => {
    try {
      const params = new URLSearchParams();
      Object.entries(f).forEach(([k, v]) => {
        if (v === '') return;
        params.set(k, k === 'from' || k === 'to' ? new Date(v).toISOString() : v);
      });
      setEvents(await api(`/api/events/search?${params}`));
    } catch (err) {
      flash(err.message, 'err');
    }
  }, [filters]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(EMPTY_FILTERS); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (fn, okText) => {
    try { await fn(); flash(okText); await load(); } catch (err) { flash(err.message, 'err'); }
  };
  const book = (ev) => act(
    () => api(`/api/events/${ev.id}/book`, { method: 'POST', body: { tickets: Number(qty[ev.id] ?? 1) } }),
    `Booked tickets for ${ev.name}`
  );
  const addSeats = (ev) => {
    const n = Number(prompt('Seats to add?', '10'));
    if (n) act(() => api(`/api/events/${ev.id}/add-seats`, { method: 'POST', body: { seats: n } }), 'Seats added');
  };
  const remove = (ev) => {
    if (confirm(`Delete "${ev.name}"?`)) act(() => api(`/api/events/${ev.id}`, { method: 'DELETE' }), 'Event deleted');
  };
  const setF = (k) => (e) => setFilters({ ...filters, [k]: e.target.value });

  return (
    <section>
      <form className="card filters" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <input placeholder="Name" value={filters.name} onChange={setF('name')} />
        <input placeholder="Venue" value={filters.venue} onChange={setF('venue')} />
        <input placeholder="Category" value={filters.category} onChange={setF('category')} />
        <input type="datetime-local" title="From" value={filters.from} onChange={setF('from')} />
        <input type="datetime-local" title="To" value={filters.to} onChange={setF('to')} />
        <input type="number" min="0" placeholder="Min price" value={filters.minPrice} onChange={setF('minPrice')} />
        <input type="number" min="0" placeholder="Max price" value={filters.maxPrice} onChange={setF('maxPrice')} />
        <button type="submit">Search</button>
        <button type="button" className="secondary" onClick={() => { setFilters(EMPTY_FILTERS); load(EMPTY_FILTERS); }}>Clear</button>
      </form>

      {events.length === 0 && <p className="muted">No upcoming events found.</p>}
      <div className="grid">
        {events.map((ev) => (
          <article className="card" key={ev.id}>
            <span className="tag">{ev.category}</span>
            <h3>{ev.name}</h3>
            <p className="muted">{ev.venue} · {when(ev.startsAt)}</p>
            <p><strong>{money(ev.ticketPrice)}</strong> · {ev.seatsAvailable} seats left · <code>{ev.eventCode}</code></p>
            <div className="row">
              <input type="number" min="1" className="qty" value={qty[ev.id] ?? 1}
                onChange={(e) => setQty({ ...qty, [ev.id]: e.target.value })} aria-label="Tickets" />
              <button onClick={() => book(ev)} disabled={ev.seatsAvailable === 0}>
                {ev.seatsAvailable === 0 ? 'Sold out' : 'Book'}
              </button>
              {isAdmin && <button className="secondary" onClick={() => addSeats(ev)}>+ Seats</button>}
              {isAdmin && <button className="danger" onClick={() => remove(ev)}>Delete</button>}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function MyBookings({ flash }) {
  const [rows, setRows] = useState([]);
  const load = useCallback(async () => {
    try { setRows(await api('/api/bookings/me')); } catch (err) { flash(err.message, 'err'); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  async function cancel(b) {
    try { await api(`/api/bookings/${b.id}/cancel`, { method: 'POST' }); flash('Booking cancelled'); load(); }
    catch (err) { flash(err.message, 'err'); }
  }
  return (
    <section>
      {rows.length === 0 && <p className="muted">You have no bookings yet.</p>}
      {rows.length > 0 && (
        <table className="card">
          <thead><tr><th>#</th><th>Event ID</th><th>Tickets</th><th>Total</th><th>Booked</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id}>
                <td>{b.id}</td><td>{b.eventId}</td><td>{b.tickets}</td><td>{money(b.totalPrice)}</td>
                <td>{when(b.bookedAt)}</td><td><span className={`tag ${b.status.toLowerCase()}`}>{b.status}</span></td>
                <td>{b.status === 'CONFIRMED' && <button className="danger" onClick={() => cancel(b)}>Cancel</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

const BLANK_EVENT = { eventCode: '', name: '', venue: '', category: 'concert', startsAt: '', ticketPrice: '', seatsAvailable: '' };

function AdminForm({ flash }) {
  const [f, setF] = useState(BLANK_EVENT);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    try {
      await api('/api/events', {
        method: 'POST',
        body: { ...f, startsAt: new Date(f.startsAt).toISOString(), ticketPrice: Number(f.ticketPrice), seatsAvailable: Number(f.seatsAvailable) },
      });
      flash('Event created');
      setF(BLANK_EVENT);
    } catch (err) { flash(err.message, 'err'); }
  }
  return (
    <form className="card admin" onSubmit={submit}>
      <h2>Add event</h2>
      <label>Event code<input value={f.eventCode} onChange={set('eventCode')} required /></label>
      <label>Name<input value={f.name} onChange={set('name')} required /></label>
      <label>Venue<input value={f.venue} onChange={set('venue')} required /></label>
      <label>Category
        <select value={f.category} onChange={set('category')}>
          {['concert', 'conference', 'sports', 'theatre'].map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>
      <label>Date &amp; time<input type="datetime-local" value={f.startsAt} onChange={set('startsAt')} required /></label>
      <label>Ticket price<input type="number" min="0" step="0.01" value={f.ticketPrice} onChange={set('ticketPrice')} required /></label>
      <label>Seats<input type="number" min="0" step="1" value={f.seatsAvailable} onChange={set('seatsAvailable')} required /></label>
      <button type="submit">Create event</button>
    </form>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [tab, setTab] = useState('events');
  const [msg, flash] = useFlash();

  useEffect(() => {
    if (hasToken()) {
      // Restore the session; the API validates the token.
      api('/api/bookings/me').then(() => {
        try { setUser(JSON.parse(sessionStorage.getItem('user'))); } catch { setToken(null); }
      }).catch(() => setToken(null));
    }
  }, []);

  const onAuthed = (u) => { sessionStorage.setItem('user', JSON.stringify(u)); setUser(u); };
  const logout = () => { setToken(null); sessionStorage.removeItem('user'); setUser(null); setTab('events'); };

  if (!user) return <main><h1>🎟️ Event Tickets</h1><AuthForm onAuthed={onAuthed} /></main>;

  return (
    <main>
      <header>
        <h1>🎟️ Event Tickets</h1>
        <nav>
          <button className={tab === 'events' ? 'active' : ''} onClick={() => setTab('events')}>Events</button>
          <button className={tab === 'bookings' ? 'active' : ''} onClick={() => setTab('bookings')}>My bookings</button>
          {user.role === 'ADMIN' && <button className={tab === 'admin' ? 'active' : ''} onClick={() => setTab('admin')}>Admin</button>}
          <span className="muted">{user.email} ({user.role})</span>
          <button className="secondary" onClick={logout}>Log out</button>
        </nav>
      </header>
      {msg && <p className={`msg ${msg.kind}`} role="status">{msg.text}</p>}
      {tab === 'events' && <Events user={user} flash={flash} />}
      {tab === 'bookings' && <MyBookings flash={flash} />}
      {tab === 'admin' && user.role === 'ADMIN' && <AdminForm flash={flash} />}
    </main>
  );
}
