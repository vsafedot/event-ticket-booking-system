// Usage: node scripts/create-admin.js admin@example.com 'StrongPassword'
const bcrypt = require('bcryptjs');
const { openDb } = require('../src/db');

const [email, password] = process.argv.slice(2);
if (!email || !password || password.length < 8) {
  console.error("Usage: node scripts/create-admin.js <email> <password (min 8 chars)>");
  process.exit(1);
}
const db = openDb(process.env.DB_FILE || './data/tickets.db');
const hash = bcrypt.hashSync(password, 10);
db.prepare(
  `INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'ADMIN')
   ON CONFLICT(email) DO UPDATE SET role = 'ADMIN', password_hash = excluded.password_hash`
).run(email.trim().toLowerCase(), hash);
console.log(`Admin ready: ${email}`);
