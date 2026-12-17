'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { start, USERS } = require('./bantuan');
const { can, canSales } = require('../src/rpc');

const P = '2026-12';
const st = (jabatan, divisi, extra = {}) => ({ periode: P, divisi, jabatan, laporan: 'Checklist', status: 'Selesai', catatan: '', ...extra });

test('can_ dan canSales_ sama dengan Code.gs', () => {
  const adm = { divisi: 'SEMUA', jab: [] }, mkt = { divisi: 'Marketing', jab: [] }, cs = { divisi: 'Marketing', jab: ['Customer Service'] };
  assert.equal(can(adm, 'Operasional', 'Gudang Tacker'), true);
  assert.equal(can(mkt, 'Marketing', 'Content Planner'), true);
  assert.equal(can(mkt, 'Operasional', 'Gudang Tacker'), false);
  assert.equal(can(cs, 'Marketing', 'customer service '), true, 'tanpa membedakan huruf besar/kecil');
  assert.equal(can(cs, 'Marketing', 'Content Planner'), false);
  assert.equal(can({ divisi: '', jab: [] }, '', ''), false, 'divisi kosong tidak boleh apa pun');
  assert.equal(canSales(adm), true);
  assert.equal(canSales({ divisi: 'Finance', jab: [] }), true);
  assert.equal(canSales(mkt), false);
});

test('aturan akses lewat HTTP', async t => {
  const s = await start();
  t.after(s.close);

  await t.test('tanpa header X-Requested-With ditolak 403', async () => {
    const r = await fetch(s.base + '/api/rpc/getData', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: s.login(USERS.admin[0]) }, body: '{"args":["2026-12"]}'
    });
    assert.equal(r.status, 403);
  });

  await t.test('tanpa sesi 401, halaman utama diarahkan ke /login', async () => {
    const r = await fetch(s.base + '/api/rpc/getData', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dasbor' }, body: '{"args":["2026-12"]}'
    });
    assert.equal(r.status, 401);
    const h = await fetch(s.base + '/', { redirect: 'manual' });
    assert.equal(h.status, 302);
    assert.equal(h.headers.get('location'), '/login');
    const ok = await fetch(s.base + '/', { headers: { Cookie: s.login(USERS.admin[0]) } });
    assert.equal(ok.status, 200);
    assert.match(await ok.text(), /<script src="\/shim.js"><\/script>/);
    assert.match(ok.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  });

  await t.test('fungsi tidak dikenal 404', async () => {
    assert.equal((await s.rpc('admin', 'constructor')).status, 404);
    assert.equal((await s.rpc('admin', 'hapusSemua')).status, 404);
  });

  await t.test('Marketing tidak bisa menyimpan untuk jabatan Operasional', async () => {
    const r = await s.rpc('mkt', 'saveStatus', st('Gudang Tacker', 'Operasional'));
    assert.equal(r.status, 400);
    assert.match(r.body.error, /tidak punya akses/);
    const d = await s.rpc('mkt', 'saveDay', { periode: P, divisi: 'Operasional', jabatan: 'Gudang Tacker', tanggal: 3, status: 'Selesai', ceklis: [] });
    assert.equal(d.status, 400);
    // Memalsukan divisi juga tidak menolong: jabatan harus benar-benar milik divisi itu.
    const f = await s.rpc('mkt', 'saveStatus', st('Gudang Tacker', 'Marketing'));
    assert.equal(f.status, 400);
    assert.equal(s.db.prepare('SELECT COUNT(*) n FROM status').get().n, 0);
  });

  await t.test('pengguna satu jabatan hanya bisa jabatannya sendiri', async () => {
    assert.equal((await s.rpc('cs', 'saveStatus', st('Customer Service', 'Marketing'))).status, 200);
    assert.equal((await s.rpc('cs', 'saveStatus', st('Content Planner', 'Marketing'))).status, 400);
    assert.equal((await s.rpc('tacker2', 'saveStatus', st('Gudang Input', 'Operasional'))).status, 200);
    assert.equal((await s.rpc('tacker2', 'saveStatus', st('Gudang Packing 1', 'Operasional'))).status, 400);
  });

  await t.test('saveStatus diperkuat: status, periode, laporan, catatan', async () => {
    const bad = [
      st('Customer Service', 'Marketing', { status: 'Hebat' }),
      st('Customer Service', 'Marketing', { periode: '2026-13' }),
      st('Customer Service', 'Marketing', { periode: '=1+1' }),
      st('Customer Service', 'Marketing', { laporan: 'Laporan karangan' }),
      st('Customer Service', 'Marketing', { laporan: 'Payroll' }), // milik Staff HR
      st('Customer Service', 'Marketing', { catatan: 'x'.repeat(2001) })
    ];
    for (const o of bad) assert.equal((await s.rpc('admin', 'saveStatus', o)).status, 400, JSON.stringify(o).slice(0, 80));
    const ok = await s.rpc('admin', 'saveStatus', st('Customer Service', 'Marketing', { laporan: 'Follow up customer', status: 'Terlambat', catatan: '<b>catatan</b>' }));
    assert.equal(ok.status, 200);
    const g = await s.rpc('admin', 'getData', P);
    assert.deepEqual(g.body.result.status.find(r => r[1] === 'Follow up customer'), ['Customer Service', 'Follow up customer', 'Terlambat', '<b>catatan</b>']);
    const row = s.db.prepare("SELECT * FROM status WHERE laporan = 'Follow up customer'").get();
    assert.equal(row.diubah_oleh, USERS.admin[0]);
    assert.equal(row.waktu, '2026-12-17 12:00');
  });

  await t.test('saveDay: validasi dan pembersihan ceklis', async () => {
    const base = { periode: P, divisi: 'Operasional', jabatan: 'Gudang Tacker', status: 'Selesai' };
    assert.equal((await s.rpc('tacker', 'saveDay', { ...base, tanggal: 0, ceklis: [] })).status, 400);
    assert.equal((await s.rpc('tacker', 'saveDay', { ...base, tanggal: 32, ceklis: [] })).status, 400);
    assert.equal((await s.rpc('tacker', 'saveDay', { ...base, tanggal: 5, status: 'X', ceklis: [] })).status, 400);
    const ck = ['=HYPERLINK("x")', 'a|b\nc', '  +- @aman', '', 'y'.repeat(200), ...Array(40).fill('z')];
    assert.equal((await s.rpc('tacker', 'saveDay', { ...base, tanggal: 5, ceklis: ck })).status, 200);
    const r = s.db.prepare('SELECT * FROM harian WHERE tanggal = 5').get();
    const items = r.ceklis.split('|');
    assert.equal(items[0], 'HYPERLINK("x")');
    assert.equal(items[1], 'a b c');
    assert.equal(items[2], 'aman');
    assert.equal(items[3].length, 120);
    assert.equal(items.length, 29, '30 item pertama, yang kosong dibuang');
    const g = await s.rpc('mkt', 'getData', P);
    assert.deepEqual(g.body.result.daily[0].slice(0, 3), ['Gudang Tacker', 5, 'Selesai']);
  });

  await t.test('saveSales hanya Finance dan admin; kolom kosong tidak mengubah', async () => {
    assert.equal((await s.rpc('mkt', 'saveSales', { tanggal: '2026-12-02', tiktok: 1 })).status, 400);
    assert.equal((await s.rpc('finance', 'saveSales', { tanggal: '2026-12-02', tiktok: 100, shopee: 200, btc: 300, wa: 400 })).status, 200);
    assert.equal((await s.rpc('admin', 'saveSales', { tanggal: '2026-12-02', tiktok: '', shopee: null, btc: 5 })).status, 200);
    assert.equal((await s.rpc('finance', 'saveSales', { tanggal: '2026-12-02', wa: -1 })).status, 400);
    assert.equal((await s.rpc('finance', 'saveSales', { tanggal: '2026-12-02', wa: 'abc' })).status, 400);
    assert.equal((await s.rpc('finance', 'saveSales', { tanggal: '02-12-2026', wa: 1 })).status, 400);
    const g = await s.rpc('cs', 'getData', P);
    assert.deepEqual(g.body.result.sales, [['2026-12-02', 100, 200, 5, 400]]);
  });

  await t.test('pengumuman: hanya admin menerbitkan/menghapus; karyawan hanya melihat untuknya', async () => {
    assert.equal((await s.rpc('mkt', 'saveAnnouncement', { judul: 'a', isi: 'b', untuk: 'Semua' })).status, 400);
    assert.equal((await s.rpc('admin', 'saveAnnouncement', { judul: 'a', isi: 'b', untuk: 'Gudang' })).status, 400);
    assert.equal((await s.rpc('admin', 'saveAnnouncement', { judul: 'x'.repeat(121), isi: 'b', untuk: 'Semua' })).status, 400);
    assert.equal((await s.rpc('admin', 'saveAnnouncement', { judul: '', isi: 'b', untuk: 'Semua' })).status, 400);
    for (const u of ['Semua', 'Marketing', 'Operasional'])
      assert.equal((await s.rpc('admin', 'saveAnnouncement', { judul: 'Untuk ' + u, isi: 'isi', untuk: u })).status, 200);
    const mk = (await s.rpc('cs', 'getData', P)).body.result.ann.map(a => a[4]).sort();
    assert.deepEqual(mk, ['Marketing', 'Semua']);
    const adm = (await s.rpc('admin', 'getData', P)).body.result.ann;
    assert.equal(adm.length, 3);
    const id = adm.find(a => a[4] === 'Operasional')[0];
    assert.equal((await s.rpc('mkt', 'deleteAnnouncement', id)).status, 400);
    assert.equal((await s.rpc('admin', 'deleteAnnouncement', id)).status, 200);
    assert.equal((await s.rpc('admin', 'getData', P)).body.result.ann.length, 2);
  });

  await t.test('kinerja: karyawan hanya menerima barisnya sendiri', async () => {
    const it = [{ metrik: 'Resi diproses', nilai: 160 }];
    assert.equal((await s.rpc('tacker', 'saveKinerja', { tanggal: '2026-12-16', divisi: 'Operasional', jabatan: 'Gudang Tacker', items: it })).status, 200);
    assert.equal((await s.rpc('tacker2', 'saveKinerja', { tanggal: '2026-12-16', divisi: 'Operasional', jabatan: 'Gudang Tacker', items: [{ metrik: 'Resi diproses', nilai: 90 }] })).status, 200);
    const a = (await s.rpc('tacker', 'getData', P)).body.result;
    assert.deepEqual(a.kin, [['2026-12-16', USERS.tacker[0], 'Gudang Tacker', 'Resi diproses', 160]]);
    assert.deepEqual(a.tg, [['Operasional', 'Gudang Tacker', 'Resi diproses', 'resi', 150]]);
    assert.equal((await s.rpc('admin', 'getData', P)).body.result.kin.length, 2);
    assert.equal((await s.rpc('mkt', 'getData', P)).body.result.kin.length, 0);
  });

  await t.test('kinerja: tanggal, 14 hari, metrik dan nilai', async () => {
    const o = (who, tanggal, items, jabatan = 'Gudang Tacker', divisi = 'Operasional') => s.rpc(who, 'saveKinerja', { tanggal, divisi, jabatan, items });
    const it = [{ metrik: 'Resi diproses', nilai: 1 }];
    assert.match((await o('tacker', '2026-12-18', it)).body.error, /belum tiba/);
    assert.match((await o('tacker', '2026-12-02', it)).body.error, /14 hari/);
    assert.equal((await o('tacker', '2026-12-03', it)).status, 200);
    assert.equal((await o('admin', '2026-11-01', it)).status, 200, 'admin boleh lebih dari 14 hari');
    assert.equal((await o('mkt', '2026-12-10', it)).status, 400, 'Marketing tidak boleh jabatan Operasional');
    const before = s.db.prepare('SELECT COUNT(*) n FROM kinerja').get().n;
    await o('tacker', '2026-12-10', [{ metrik: 'Metrik palsu', nilai: 5 }, { metrik: 'Resi diproses', nilai: -1 }, { metrik: 'Resi diproses', nilai: 1000001 }]);
    assert.equal(s.db.prepare('SELECT COUNT(*) n FROM kinerja').get().n, before, 'metrik/nilai tidak valid dilewati');
    await o('tacker', '2026-12-03', [{ metrik: 'Resi diproses', nilai: 7 }]);
    assert.equal(s.db.prepare("SELECT nilai FROM kinerja WHERE tanggal='2026-12-03' AND email=?").get(USERS.tacker[0]).nilai, 7, 'upsert');
  });

  await t.test('getData menolak periode yang tidak valid', async () => {
    assert.equal((await s.rpc('admin', 'getData', '2026-12-01')).status, 400);
    assert.equal((await s.rpc('admin', 'getData')).status, 400);
  });

  await t.test('perubahan dicatat di audit', async () => {
    const n = s.db.prepare("SELECT COUNT(*) n FROM audit WHERE aksi = 'saveStatus:ditolak' AND email = ?").get(USERS.mkt[0]).n;
    assert.ok(n >= 2);
  });

  await t.test('body rusak atau terlalu besar ditolak dengan rapi', async () => {
    const send = body => fetch(s.base + '/api/rpc/saveStatus', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dasbor', Cookie: s.login(USERS.admin[0]) }, body
    });
    assert.equal((await send('{rusak')).status, 400);
    assert.equal((await send(JSON.stringify({ args: ['x'.repeat(100000)] }))).status, 413);
    const r = await s.rpc('admin', 'saveStatus', null);
    assert.equal(r.status, 400);
  });
});

test('email tidak terdaftar', async t => {
  await t.test('bawaan: tidak boleh masuk', async () => {
    const s = await start();
    t.after(s.close);
    assert.equal((await s.rpc('orang@lain.test', 'getData', P)).status, 401);
  });
  await t.test('IZINKAN_EMAIL_TAK_TERDAFTAR=ya: hanya lihat', async () => {
    const s = await start({ IZINKAN_EMAIL_TAK_TERDAFTAR: 'ya' });
    t.after(s.close);
    const g = await s.rpc('orang@lain.test', 'getData', P);
    assert.equal(g.status, 200);
    assert.deepEqual(g.body.result.me, { email: 'orang@lain.test', divisi: '', jab: [] });
    assert.deepEqual(g.body.result.tg, []);
    assert.equal((await s.rpc('orang@lain.test', 'saveStatus', st('Customer Service', 'Marketing'))).status, 400);
    assert.equal((await s.rpc('orang@lain.test', 'saveSales', { tanggal: '2026-12-01', tiktok: 1 })).status, 400);
  });
});
