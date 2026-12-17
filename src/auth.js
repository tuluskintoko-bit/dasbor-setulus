'use strict';
// Login dengan Google (OAuth 2.0 / OpenID Connect) + sesi di SQLite.
const crypto = require('crypto');

const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_ISS = ['accounts.google.com', 'https://accounts.google.com'];

const b64url = buf => Buffer.from(buf).toString('base64url');
const sha256 = s => crypto.createHash('sha256').update(s).digest();

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) {
      const k = p.slice(0, i).trim();
      try { out[k] = decodeURIComponent(p.slice(i + 1).trim()); } catch { /* abaikan */ }
    }
  });
  return out;
}

function cookieStr(name, value, { maxAge, secure, path = '/' }) {
  let s = `${name}=${encodeURIComponent(value)}; Path=${path}; HttpOnly; SameSite=Lax`;
  if (secure) s += '; Secure';
  if (maxAge != null) s += `; Max-Age=${Math.floor(maxAge)}`;
  return s;
}

function createAuth(cfg, db, { fetchImpl = fetch, nowMs = () => Date.now() } = {}) {
  const SESI = cfg.secureCookie ? '__Host-sesi' : 'sesi';
  const ALUR = cfg.secureCookie ? '__Host-alur' : 'alur';
  const redirectUri = cfg.baseUrl + '/auth/callback';

  // ---- Cookie bertanda tangan untuk menyimpan state/nonce/PKCE selama proses login ----
  const sign = v => crypto.createHmac('sha256', cfg.sessionSecret).update(v).digest('base64url');
  function packFlow(data) {
    const v = b64url(JSON.stringify(data));
    return v + '.' + sign(v);
  }
  function unpackFlow(s) {
    const [v, sig] = String(s || '').split('.');
    if (!v || !sig) return null;
    const a = Buffer.from(sign(v)), b = Buffer.from(sig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try { return JSON.parse(Buffer.from(v, 'base64url').toString('utf8')); } catch { return null; }
  }

  // ---- Sesi ----
  const hashId = id => sha256(id).toString('hex');
  function createSession(email) {
    const id = b64url(crypto.randomBytes(32));
    const now = nowMs();
    db.prepare('INSERT INTO sesi (id_hash, email, dibuat, kedaluwarsa) VALUES (?, ?, ?, ?)')
      .run(hashId(id), email, now, now + cfg.sessionDays * 864e5);
    return id;
  }
  function sessionEmail(req) {
    const id = parseCookies(req.headers.cookie)[SESI];
    if (!id) return null;
    const r = db.prepare('SELECT email, kedaluwarsa FROM sesi WHERE id_hash = ?').get(hashId(id));
    if (!r || r.kedaluwarsa < nowMs()) return null;
    if (!cfg.allowUnregistered && !isRegistered(r.email)) return null; // pengguna sudah dihapus
    return r.email;
  }
  function destroySession(req) {
    const id = parseCookies(req.headers.cookie)[SESI];
    if (id) db.prepare('DELETE FROM sesi WHERE id_hash = ?').run(hashId(id));
  }
  function purgeExpired() {
    db.prepare('DELETE FROM sesi WHERE kedaluwarsa < ?').run(nowMs());
  }
  const isRegistered = email => !!db.prepare('SELECT 1 FROM pengguna WHERE email = ?').get(String(email).toLowerCase());

  // ---- Rute ----
  function start(req, res) {
    const flow = {
      state: b64url(crypto.randomBytes(16)),
      nonce: b64url(crypto.randomBytes(16)),
      verifier: b64url(crypto.randomBytes(32)),
      t: nowMs()
    };
    const q = new URLSearchParams({
      client_id: cfg.googleClientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email',
      state: flow.state,
      nonce: flow.nonce,
      code_challenge: b64url(sha256(flow.verifier)),
      code_challenge_method: 'S256',
      prompt: 'select_account'
    });
    res.setHeader('Set-Cookie', cookieStr(ALUR, packFlow(flow), { maxAge: 600, secure: cfg.secureCookie }));
    res.redirect(302, GOOGLE_AUTH + '?' + q);
  }

  async function callback(req, res, audit) {
    const gagal = kode => {
      res.setHeader('Set-Cookie', cookieStr(ALUR, '', { maxAge: 0, secure: cfg.secureCookie }));
      res.redirect(302, '/login?e=' + kode);
    };
    const flow = unpackFlow(parseCookies(req.headers.cookie)[ALUR]);
    const { code, state, error } = req.query;
    if (error) return gagal('batal');
    if (!flow || typeof state !== 'string' || state !== flow.state || nowMs() - flow.t > 600e3 || typeof code !== 'string')
      return gagal('ulang');

    let tok;
    try {
      const r = await fetchImpl(GOOGLE_TOKEN, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code, client_id: cfg.googleClientId, client_secret: cfg.googleClientSecret,
          redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: flow.verifier
        })
      });
      tok = await r.json();
      if (!r.ok) throw new Error(tok.error || 'HTTP ' + r.status);
    } catch (e) {
      console.error('Gagal menukar kode Google:', e.message);
      return gagal('google');
    }

    // id_token diterima langsung dari Google lewat HTTPS, jadi cukup periksa isinya.
    let c;
    try { c = JSON.parse(Buffer.from(String(tok.id_token).split('.')[1], 'base64url').toString('utf8')); } catch { c = null; }
    const nowS = nowMs() / 1000;
    if (!c || !GOOGLE_ISS.includes(c.iss) || c.aud !== cfg.googleClientId || !(c.exp > nowS) ||
        c.nonce !== flow.nonce || !c.email || (c.email_verified !== true && c.email_verified !== 'true'))
      return gagal('google');

    const email = String(c.email).toLowerCase();
    if (!cfg.allowUnregistered && !isRegistered(email)) {
      audit(email, req.ip, 'login-ditolak', 'email tidak terdaftar');
      return gagal('tidakterdaftar');
    }
    const id = createSession(email);
    audit(email, req.ip, 'login', '');
    res.setHeader('Set-Cookie', [
      cookieStr(ALUR, '', { maxAge: 0, secure: cfg.secureCookie }),
      cookieStr(SESI, id, { maxAge: cfg.sessionDays * 86400, secure: cfg.secureCookie })
    ]);
    res.redirect(302, '/');
  }

  function logout(req, res) {
    destroySession(req);
    res.setHeader('Set-Cookie', cookieStr(SESI, '', { maxAge: 0, secure: cfg.secureCookie }));
    res.redirect(302, '/login?e=keluar');
  }

  return { start, callback, logout, sessionEmail, createSession, purgeExpired, cookieName: SESI };
}

module.exports = { createAuth, parseCookies };
