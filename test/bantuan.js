'use strict';
// Alat bantu tes: aplikasi dengan basis data di memori dan beberapa pengguna contoh.
const { open } = require('../src/db');
const { createApp } = require('../src/app');
const config = require('../src/config');

const NOW = new Date('2026-12-17T05:00:00Z'); // 12:00 WIB

const USERS = {
  admin: ['admin@setulus.test', 'SEMUA', ''],
  finance: ['fin@setulus.test', 'Finance', ''],
  mkt: ['mkt@setulus.test', 'Marketing', ''],
  cs: ['cs@setulus.test', 'Marketing', 'Customer Service'],
  tacker: ['tacker@setulus.test', 'Operasional', 'Gudang Tacker'],
  tacker2: ['tacker2@setulus.test', 'Operasional', 'Gudang Tacker; Gudang Input']
};

async function start(env = {}, opts = {}) {
  const cfg = config.load({
    DOMAIN: 'localhost', BASE_URL: 'http://localhost', SESSION_SECRET: 'x'.repeat(40),
    GOOGLE_CLIENT_ID: 'cid.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'rahasia', ...env
  });
  cfg.dbPath = ':memory:';
  const db = open(':memory:');
  const ins = db.prepare('INSERT INTO pengguna VALUES (?, ?, ?)');
  Object.values(USERS).forEach(u => ins.run(...u));
  const app = createApp(cfg, db, { now: () => NOW, apiMax: 100000, loginMax: 100000, ...opts });
  const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const cookies = {};
  const login = email => {
    if (!cookies[email]) cookies[email] = app.locals.auth.cookieName + '=' + app.locals.auth.createSession(email);
    return cookies[email];
  };
  // Panggil RPC sebagai pengguna tertentu (kunci USERS atau email bebas).
  async function rpc(who, fn, ...args) {
    const email = USERS[who] ? USERS[who][0] : who;
    const r = await fetch(`${base}/api/rpc/${fn}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dasbor', Cookie: login(email) },
      body: JSON.stringify({ args })
    });
    return { status: r.status, body: await r.json() };
  }
  return { app, db, server, base, rpc, login, close: () => new Promise(r => server.close(r)) };
}

module.exports = { start, USERS, NOW };
