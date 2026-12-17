'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { start, NOW } = require('./bantuan');

const CID = 'cid.apps.googleusercontent.com';
const idToken = claims => 'h.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.s';

function fakeGoogle(claimsFn) {
  return async (url, init) => {
    assert.equal(url, 'https://oauth2.googleapis.com/token');
    const p = new URLSearchParams(init.body);
    assert.equal(p.get('code'), 'kode123');
    assert.ok(p.get('code_verifier'));
    return { ok: true, json: async () => ({ id_token: idToken(claimsFn()) }) };
  };
}

async function flow(s) {
  const r = await fetch(s.base + '/auth/google', { redirect: 'manual' });
  assert.equal(r.status, 302);
  const loc = new URL(r.headers.get('location'));
  assert.equal(loc.origin + loc.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(loc.searchParams.get('redirect_uri'), 'http://localhost/auth/callback');
  assert.equal(loc.searchParams.get('code_challenge_method'), 'S256');
  const cookie = r.headers.get('set-cookie').split(';')[0];
  return { cookie, state: loc.searchParams.get('state'), nonce: loc.searchParams.get('nonce') };
}

const claims = (f, extra = {}) => ({
  iss: 'https://accounts.google.com', aud: CID, exp: NOW.getTime() / 1000 + 3600,
  nonce: f.nonce, email: 'CS@setulus.test', email_verified: true, ...extra
});

test('login Google', async t => {
  let current = null;
  const s = await start({}, { fetchImpl: fakeGoogle(() => current), nowMs: () => NOW.getTime() });
  t.after(s.close);

  await t.test('berhasil untuk email terdaftar', async () => {
    const f = await flow(s);
    current = claims(f);
    const r = await fetch(`${s.base}/auth/callback?code=kode123&state=${f.state}`, { redirect: 'manual', headers: { Cookie: f.cookie } });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), '/');
    const sesi = r.headers.getSetCookie().find(c => c.startsWith('sesi='));
    assert.ok(sesi);
    assert.match(sesi, /HttpOnly/);
    assert.match(sesi, /SameSite=Lax/);
    const g = await fetch(s.base + '/api/rpc/getData', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dasbor', Cookie: sesi.split(';')[0] }, body: '{"args":["2026-12"]}'
    });
    assert.equal((await g.json()).result.me.email, 'cs@setulus.test');
    // Keluar menghapus sesi.
    await fetch(s.base + '/logout', { redirect: 'manual', headers: { Cookie: sesi.split(';')[0] } });
    const h = await fetch(s.base + '/', { redirect: 'manual', headers: { Cookie: sesi.split(';')[0] } });
    assert.equal(h.status, 302);
  });

  const cases = [
    ['state salah', f => ({ state: 'palsu' }), 'ulang'],
    ['tanpa cookie alur', f => ({ cookie: '' }), 'ulang'],
    ['nonce salah', f => ({ claims: claims(f, { nonce: 'lain' }) }), 'google'],
    ['aud salah', f => ({ claims: claims(f, { aud: 'lain' }) }), 'google'],
    ['iss salah', f => ({ claims: claims(f, { iss: 'https://jahat.test' }) }), 'google'],
    ['kedaluwarsa', f => ({ claims: claims(f, { exp: 1 }) }), 'google'],
    ['email belum diverifikasi', f => ({ claims: claims(f, { email_verified: false }) }), 'google'],
    ['email tidak terdaftar', f => ({ claims: claims(f, { email: 'asing@lain.test' }) }), 'tidakterdaftar']
  ];
  for (const [name, mod, kode] of cases) {
    await t.test('ditolak: ' + name, async () => {
      const f = await flow(s);
      const m = mod(f);
      current = m.claims || claims(f);
      const r = await fetch(`${s.base}/auth/callback?code=kode123&state=${m.state || f.state}`, {
        redirect: 'manual', headers: { Cookie: m.cookie !== undefined ? m.cookie : f.cookie }
      });
      assert.equal(r.status, 302);
      assert.equal(r.headers.get('location'), '/login?e=' + kode);
      assert.ok(!r.headers.getSetCookie().some(c => c.startsWith('sesi=') && !c.startsWith('sesi=;')));
    });
  }
});
