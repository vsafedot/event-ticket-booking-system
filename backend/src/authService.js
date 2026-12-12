const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { AppError } = require('./errors');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function createAuthService({ db, jwtSecret, bcryptRounds = 10, tokenTtl = '1h' }) {
  const publicUser = (u) => ({ id: u.id, email: u.email, role: u.role });

  return {
    register({ email, password } = {}) {
      if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) {
        throw new AppError(400, 'INVALID_EMAIL', 'A valid email is required');
      }
      if (typeof password !== 'string' || password.length < 8) {
        throw new AppError(400, 'INVALID_PASSWORD', 'Password must be at least 8 characters');
      }
      const clean = email.trim().toLowerCase();
      if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(clean)) {
        throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
      }
      const hash = bcrypt.hashSync(password, bcryptRounds);
      // Public registration always creates a USER; admins are created out-of-band.
      const info = db
        .prepare("INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'USER')")
        .run(clean, hash);
      return publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid));
    },

    login({ email, password } = {}) {
      const bad = new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
      if (typeof email !== 'string' || typeof password !== 'string') throw bad;
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.trim().toLowerCase());
      if (!user || !bcrypt.compareSync(password, user.password_hash)) throw bad;
      const token = jwt.sign({ sub: user.id }, jwtSecret, { expiresIn: tokenTtl });
      return { token, user: publicUser(user) };
    },

    userFromToken(token) {
      try {
        const payload = jwt.verify(token, jwtSecret);
        const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
        return user ? publicUser(user) : null;
      } catch {
        return null;
      }
    },
  };
}

module.exports = { createAuthService };
