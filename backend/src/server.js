const { openDb } = require('./db');
const { createApp } = require('./app');

const secret = process.env.JWT_SECRET;
if (!secret) {
  console.error('JWT_SECRET environment variable is required');
  process.exit(1);
}
const db = openDb(process.env.DB_FILE || './data/tickets.db');
const app = createApp({ db, jwtSecret: secret });
const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`API listening on http://localhost:${port}`));
