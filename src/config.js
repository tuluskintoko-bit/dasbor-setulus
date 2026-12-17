'use strict';
// Semua pengaturan dibaca dari variabel lingkungan (berkas .env di VPS).
// Lihat .env.example untuk penjelasan setiap isian.
const path = require('path');

const ya = v => /^(1|ya|yes|true|on)$/i.test(String(v || '').trim());

function load(env = process.env) {
  const domain = String(env.DOMAIN || 'localhost').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const baseUrl = String(env.BASE_URL || (domain === 'localhost' ? 'http://localhost:' + (env.PORT || 3000) : 'https://' + domain)).replace(/\/+$/, '');
  const cfg = {
    domain,
    baseUrl,
    port: Number(env.PORT || 3000),
    host: env.HOST || '127.0.0.1',
    dbPath: env.DB_PATH || path.join(__dirname, '..', 'data', 'dasbor.db'),
    sessionSecret: env.SESSION_SECRET || '',
    sessionDays: Number(env.SESSION_HARI || 30),
    secureCookie: !baseUrl.startsWith('http://'),
    googleClientId: env.GOOGLE_CLIENT_ID || '',
    googleClientSecret: env.GOOGLE_CLIENT_SECRET || '',
    // false (bawaan): hanya email di tabel pengguna yang boleh masuk.
    // true: email lain boleh masuk tetapi hanya melihat (seperti versi Apps Script).
    allowUnregistered: ya(env.IZINKAN_EMAIL_TAK_TERDAFTAR),
    trustProxy: env.TRUST_PROXY === undefined ? 'loopback' : env.TRUST_PROXY,
    frontendDir: path.join(__dirname, '..', 'frontend')
  };
  return cfg;
}

function check(cfg) {
  const err = [];
  if (!cfg.sessionSecret || cfg.sessionSecret.length < 32) err.push('SESSION_SECRET wajib diisi (minimal 32 karakter acak).');
  if (!cfg.googleClientId || !cfg.googleClientSecret) err.push('GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET wajib diisi.');
  return err;
}

module.exports = { load, check };
