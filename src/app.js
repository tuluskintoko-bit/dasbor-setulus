'use strict';
const fs = require('fs');
const path = require('path');
const express = require('express');
const { createAuth } = require('./auth');
const { FUNCS, WRITES, RpcError } = require('./rpc');
const loginPage = require('./halaman-login');
const waktu = require('./waktu');

// Batasnya longgar karena banyak karyawan bisa berbagi satu IP kantor.
// Pembatas laju sederhana di memori: maks `max` permintaan per `windowMs` per IP.
function rateLimit({ windowMs, max }) {
  const hits = new Map();
  setInterval(() => {
    const t = Date.now();
    for (const [k, v] of hits) if (v.reset < t) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    const t = Date.now(), k = req.ip;
    let v = hits.get(k);
    if (!v || v.reset < t) { v = { n: 0, reset: t + windowMs }; hits.set(k, v); }
    if (++v.n > max) {
      res.setHeader('Retry-After', Math.ceil((v.reset - t) / 1000));
      return res.status(429).json({ error: 'Terlalu banyak permintaan. Coba lagi sebentar lagi.' });
    }
    next();
  };
}

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'"
].join('; ');

function createApp(cfg, db, opts = {}) {
  const now = opts.now || (() => new Date());
  const auth = createAuth(cfg, db, opts);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', cfg.trustProxy);

  const insAudit = db.prepare('INSERT INTO audit (waktu, email, ip, aksi, detail) VALUES (?, ?, ?, ?, ?)');
  const audit = (email, ip, aksi, detail) => {
    try { insAudit.run(waktu.stamp(now()), email || '', ip || '', aksi, String(detail || '').slice(0, 1000)); }
    catch (e) { console.error('Audit gagal:', e.message); }
  };

  app.use((req, res, next) => {
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (cfg.secureCookie) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    next();
  });

  const indexFile = path.join(cfg.frontendDir, 'index.html');
  const shimFile = path.join(cfg.frontendDir, 'shim.js');

  app.get('/sehat', (req, res) => res.type('text/plain').send('ok'));

  app.get('/shim.js', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.type('application/javascript').send(fs.readFileSync(shimFile));
  });

  const loginLimit = rateLimit({ windowMs: 60e3, max: opts.loginMax || 30 });
  app.get('/login', loginLimit, (req, res) => {
    if (auth.sessionEmail(req)) return res.redirect(302, '/');
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(loginPage.render(req.query.e));
  });
  app.get('/auth/google', loginLimit, auth.start);
  app.get('/auth/callback', loginLimit, (req, res, next) => auth.callback(req, res, audit).catch(next));
  app.get('/logout', auth.logout);

  app.get(['/', '/index.html'], (req, res) => {
    if (!auth.sessionEmail(req)) return res.redirect(302, '/login');
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(fs.readFileSync(indexFile));
  });

  app.post('/api/rpc/:fn',
    rateLimit({ windowMs: 60e3, max: opts.apiMax || 600 }),
    (req, res, next) => {
      if (req.get('X-Requested-With') !== 'dasbor') return res.status(403).json({ error: 'Permintaan ditolak' });
      next();
    },
    express.json({ limit: '64kb' }),
    (req, res) => {
      const email = auth.sessionEmail(req);
      if (!email) return res.status(401).json({ error: 'Silakan login kembali' });
      const name = req.params.fn;
      if (!Object.prototype.hasOwnProperty.call(FUNCS, name)) return res.status(404).json({ error: 'Fungsi tidak dikenal' });
      const args = Array.isArray(req.body && req.body.args) ? req.body.args : [];
      try {
        const result = FUNCS[name]({ db, email, now }, ...args);
        if (WRITES.has(name)) audit(email, req.ip, name, JSON.stringify(args[0]));
        res.json({ result: result === undefined ? null : result });
      } catch (e) {
        if (e instanceof RpcError) {
          if (WRITES.has(name)) audit(email, req.ip, name + ':ditolak', e.message + ' ' + JSON.stringify(args[0]));
          return res.status(400).json({ error: e.message });
        }
        console.error('Kesalahan RPC', name, e);
        res.status(500).json({ error: 'Terjadi kesalahan di server' });
      }
    });

  app.use((req, res) => res.status(404).type('text/plain').send('Tidak ditemukan'));

  // Kesalahan umum, termasuk body JSON rusak atau terlalu besar.
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    if (req.path.startsWith('/api/')) return res.status(status).json({ error: status === 413 ? 'Data terlalu besar' : status >= 500 ? 'Terjadi kesalahan di server' : 'Permintaan tidak valid' });
    res.status(status).type('text/plain').send('Terjadi kesalahan');
  });

  app.locals.auth = auth;
  return app;
}

module.exports = { createApp };
