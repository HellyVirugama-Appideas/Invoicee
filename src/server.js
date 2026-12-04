const cfg = require('./config/env');
const { connectDB } = require('./config/db');
const app = require('./app');

(async () => {
  await connectDB();
  const server = app.listen(cfg.port, () => console.log(`Invoicer API running on :${cfg.port} (${cfg.env})`));
  const stop = () => server.close(() => require('mongoose').connection.close().then(() => process.exit(0)));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
})().catch((e) => { console.error('Failed to start:', e); process.exit(1); });