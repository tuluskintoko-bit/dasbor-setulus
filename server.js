'use strict';
// Titik masuk: node server.js  (pengaturan dibaca dari variabel lingkungan / berkas .env)
require('./src/env').loadEnv();
const config = require('./src/config');
const { open } = require('./src/db');
const { createApp } = require('./src/app');

const cfg = config.load();
const masalah = config.check(cfg);
if (masalah.length) {
  console.error('Pengaturan belum lengkap:\n- ' + masalah.join('\n- '));
  process.exit(1);
}
const db = open(cfg.dbPath);
const app = createApp(cfg, db);
setInterval(() => app.locals.auth.purgeExpired(), 3600e3).unref();

const server = app.listen(cfg.port, cfg.host, () => {
  console.log(`Dasbor berjalan di http://${cfg.host}:${cfg.port} untuk ${cfg.baseUrl}`);
});
const stop = () => server.close(() => { db.close(); process.exit(0); });
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
