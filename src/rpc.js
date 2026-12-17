'use strict';
// Port fungsi demi fungsi dari referensi/Code.gs.
// Setiap fungsi menerima (ctx, ...args) dengan ctx = { db, email, now }.
// Semua pemeriksaan akses dilakukan di sini, di server.
const crypto = require('crypto');
const { cariJabatan } = require('./katalog');
const waktu = require('./waktu');

class RpcError extends Error {}
const fail = msg => { throw new RpcError(msg); };

const STATUS = ['Belum', 'Selesai', 'Terlambat'];
const ANN_FOR = ['Semua', 'HR', 'Finance', 'Marketing', 'Operasional'];
const RE_PERIODE = /^\d{4}-(0[1-9]|1[0-2])$/;
const RE_TANGGAL = /^\d{4}-\d{2}-\d{2}$/;
const MAKS_CATATAN = 2000;

const obj = x => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const str = x => (x == null ? '' : String(x));

// ---- Model akses (me_, can_, canSales_ di Code.gs) ----
function me(db, email) {
  const e = str(email).trim().toLowerCase();
  const r = e ? db.prepare('SELECT divisi, jabatan FROM pengguna WHERE email = ?').get(e) : null;
  const jab = r && r.jabatan ? String(r.jabatan).split(/[;,]/).map(x => x.trim()).filter(Boolean) : [];
  return { email: e, divisi: r ? String(r.divisi || '').trim() : '', jab };
}

// Tambahan dari aslinya: divisi kosong (email tidak terdaftar) tidak pernah boleh menulis.
const can = (m, d, j) => m.divisi === 'SEMUA' || (!!m.divisi && m.divisi === d && (!m.jab.length ||
  m.jab.some(x => x.toLowerCase() === str(j).trim().toLowerCase())));
const canSales = m => m.divisi === 'SEMUA' || m.divisi === 'Finance';

// ---- Bagian baca ----
function sales(db, periode) {
  return db.prepare('SELECT tanggal, tiktok, shopee, btc, wa FROM omset WHERE substr(tanggal, 1, 7) = ? ORDER BY tanggal')
    .all(periode)
    .map(r => [r.tanggal.slice(0, 10), Number(r.tiktok) || 0, Number(r.shopee) || 0, Number(r.btc) || 0, Number(r.wa) || 0]);
}

// Terbaru dulu, maks 50. Admin melihat semua; lainnya hanya "Semua" atau divisinya.
function ann(db, m) {
  return db.prepare('SELECT id, tanggal, judul, isi, untuk, dibuat_oleh FROM pengumuman').all()
    .filter(r => r.id && (m.divisi === 'SEMUA' || r.untuk === 'Semua' || r.untuk === m.divisi))
    .map(r => [str(r.id), str(r.tanggal), str(r.judul), str(r.isi), str(r.untuk), str(r.dibuat_oleh)])
    .sort((a, b) => b[1].localeCompare(a[1]))
    .slice(0, 50);
}

// Hanya target jabatan yang boleh diakses pengguna ini.
function targets(db, m) {
  return db.prepare('SELECT divisi, jabatan, metrik, satuan, target FROM target_kinerja ORDER BY rowid').all()
    .filter(r => r.divisi && r.jabatan && r.metrik)
    .map(r => [str(r.divisi).trim(), str(r.jabatan).trim(), str(r.metrik).trim(), str(r.satuan).trim(), Number(r.target) || 0])
    .filter(r => can(m, r[0], r[1]));
}

// Karyawan hanya menerima barisnya sendiri; admin menerima semua.
function kin(db, m, periode) {
  if (!m.email) return [];
  const rows = m.divisi === 'SEMUA'
    ? db.prepare('SELECT * FROM kinerja WHERE substr(tanggal, 1, 7) = ? ORDER BY rowid').all(periode)
    : db.prepare('SELECT * FROM kinerja WHERE substr(tanggal, 1, 7) = ? AND lower(email) = ? ORDER BY rowid').all(periode, m.email);
  return rows.map(r => [str(r.tanggal).slice(0, 10), str(r.email), str(r.jabatan), str(r.metrik), Number(r.nilai) || 0]);
}

function getData(ctx, periode) {
  const p = str(periode);
  if (!RE_PERIODE.test(p)) fail('Periode tidak valid');
  const { db } = ctx;
  const m = me(db, ctx.email);
  return {
    me: m,
    status: db.prepare('SELECT jabatan, laporan, status, catatan FROM status WHERE periode = ? ORDER BY rowid').all(p)
      .map(r => [r.jabatan, r.laporan, r.status, r.catatan]),
    daily: db.prepare('SELECT jabatan, tanggal, status, ceklis FROM harian WHERE periode = ? ORDER BY rowid').all(p)
      .map(r => [r.jabatan, r.tanggal, r.status, r.ceklis ? String(r.ceklis) : '']),
    sales: sales(db, p),
    ann: ann(db, m),
    tg: targets(db, m),
    kin: kin(db, m, p)
  };
}

// ---- Bagian tulis ----
function saveStatus(ctx, o) {
  o = obj(o);
  const { db } = ctx;
  const m = me(db, ctx.email);
  if (!can(m, o.divisi, o.jabatan)) fail('Anda tidak punya akses ke ' + str(o.jabatan));
  // Diperkuat dibanding versi Apps Script:
  const periode = str(o.periode);
  if (!RE_PERIODE.test(periode)) fail('Periode tidak valid');
  const jb = cariJabatan(str(o.divisi), str(o.jabatan));
  if (!jb) fail('Jabatan tidak dikenal');
  if (!jb.laporan.includes(str(o.laporan))) fail('Laporan tidak dikenal untuk jabatan ini');
  if (!STATUS.includes(o.status)) fail('Status tidak valid');
  const catatan = str(o.catatan);
  if (catatan.length > MAKS_CATATAN) fail('Catatan terlalu panjang (maks ' + MAKS_CATATAN + ' karakter)');
  db.prepare(`INSERT INTO status (periode, divisi, jabatan, laporan, status, catatan, diubah_oleh, waktu)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT (periode, jabatan, laporan) DO UPDATE SET
                divisi = excluded.divisi, status = excluded.status, catatan = excluded.catatan,
                diubah_oleh = excluded.diubah_oleh, waktu = excluded.waktu`)
    .run(periode, jb.divisi, jb.jabatan, o.laporan, o.status, catatan, m.email, waktu.stamp(ctx.now()));
}

function saveDay(ctx, o) {
  o = obj(o);
  const { db } = ctx;
  const m = me(db, ctx.email);
  if (!can(m, o.divisi, o.jabatan)) fail('Anda tidak punya akses ke ' + str(o.jabatan));
  const periode = str(o.periode);
  if (!RE_PERIODE.test(periode)) fail('Periode tidak valid');
  const jb = cariJabatan(str(o.divisi), str(o.jabatan));
  if (!jb) fail('Jabatan tidak dikenal');
  const tg = Number(o.tanggal);
  if (!(Number.isInteger(tg) && tg >= 1 && tg <= 31)) fail('Tanggal tidak valid');
  if (!STATUS.includes(o.status)) fail('Status tidak valid');
  const ck = (Array.isArray(o.ceklis) ? o.ceklis : []).slice(0, 30)
    .map(x => String(x).replace(/[|\r\n]/g, ' ').replace(/^[=+\-@\s]+/, '').slice(0, 120)).filter(Boolean);
  db.prepare(`INSERT INTO harian (periode, divisi, jabatan, tanggal, status, diubah_oleh, waktu, ceklis)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT (periode, jabatan, tanggal) DO UPDATE SET
                divisi = excluded.divisi, status = excluded.status, diubah_oleh = excluded.diubah_oleh,
                waktu = excluded.waktu, ceklis = excluded.ceklis`)
    .run(periode, jb.divisi, jb.jabatan, tg, o.status, m.email, waktu.stamp(ctx.now()), ck.join('|'));
}

// o = {tanggal:'2026-12-02', tiktok, shopee, btc, wa}. Kolom yang kosong tidak mengubah angka lama.
function saveSales(ctx, o) {
  o = obj(o);
  const { db } = ctx;
  const m = me(db, ctx.email);
  if (!canSales(m)) fail('Hanya Finance dan admin yang bisa mengisi omset');
  const tanggal = str(o.tanggal);
  if (!RE_TANGGAL.test(tanggal)) fail('Tanggal tidak valid');
  const keys = ['tiktok', 'shopee', 'btc', 'wa'];
  db.transaction(() => {
    const r = db.prepare('SELECT tiktok, shopee, btc, wa FROM omset WHERE tanggal = ?').get(tanggal);
    const cur = r ? keys.map(k => Number(r[k]) || 0) : [0, 0, 0, 0];
    keys.forEach((k, i) => {
      if (o[k] !== '' && o[k] != null) {
        const n = Number(o[k]);
        if (!(n >= 0 && Number.isFinite(n))) fail('Omset ' + k + ' tidak valid');
        cur[i] = n;
      }
    });
    db.prepare(`INSERT INTO omset (tanggal, tiktok, shopee, btc, wa, diubah_oleh, waktu) VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (tanggal) DO UPDATE SET tiktok = excluded.tiktok, shopee = excluded.shopee,
                  btc = excluded.btc, wa = excluded.wa, diubah_oleh = excluded.diubah_oleh, waktu = excluded.waktu`)
      .run(tanggal, ...cur, m.email, waktu.stamp(ctx.now()));
  })();
}

function saveAnnouncement(ctx, o) {
  o = obj(o);
  const { db } = ctx;
  const m = me(db, ctx.email);
  if (m.divisi !== 'SEMUA') fail('Hanya admin yang bisa menerbitkan pengumuman');
  const judul = str(o.judul).trim(), isi = str(o.isi).trim();
  if (!judul || !isi) fail('Judul dan isi pengumuman wajib diisi');
  if (judul.length > 120 || isi.length > 2000) fail('Pengumuman terlalu panjang');
  if (!ANN_FOR.includes(o.untuk)) fail('Tujuan pengumuman tidak valid');
  db.prepare('INSERT INTO pengumuman (id, tanggal, judul, isi, untuk, dibuat_oleh) VALUES (?, ?, ?, ?, ?, ?)')
    .run(crypto.randomUUID().slice(0, 8), waktu.stamp(ctx.now()), judul, isi, o.untuk, m.email);
}

function deleteAnnouncement(ctx, id) {
  const { db } = ctx;
  const m = me(db, ctx.email);
  if (m.divisi !== 'SEMUA') fail('Hanya admin yang bisa menghapus pengumuman');
  db.prepare('DELETE FROM pengumuman WHERE id = ?').run(str(id));
}

function saveKinerja(ctx, o) {
  o = obj(o);
  const { db } = ctx;
  const m = me(db, ctx.email);
  if (!m.email) fail('Login diperlukan');
  const dv = str(o.divisi), jb = str(o.jabatan);
  if (!can(m, dv, jb)) fail('Anda tidak punya akses ke jabatan ini');
  const tgl = str(o.tanggal);
  if (!RE_TANGGAL.test(tgl)) fail('Tanggal tidak valid');
  const now = ctx.now();
  if (tgl > waktu.tanggal(now)) fail('Tanggal belum tiba');
  if (m.divisi !== 'SEMUA' && tgl < waktu.tanggal(new Date(now.getTime() - 14 * 864e5)))
    fail('Hanya bisa mengisi 14 hari terakhir');
  const tg = targets(db, m).filter(r => r[0] === dv && r[1] === jb);
  const items = (Array.isArray(o.items) ? o.items : []).slice(0, 20);
  const stamp = waktu.stamp(now);
  const up = db.prepare(`INSERT INTO kinerja (tanggal, email, divisi, jabatan, metrik, nilai, waktu) VALUES (?, ?, ?, ?, ?, ?, ?)
                         ON CONFLICT (tanggal, email, jabatan, metrik) DO UPDATE SET
                           divisi = excluded.divisi, nilai = excluded.nilai, waktu = excluded.waktu`);
  db.transaction(() => {
    items.forEach(it => {
      it = obj(it);
      const mt = str(it.metrik);
      const n = Number(it.nilai);
      if (!tg.some(r => r[2] === mt) || !(n >= 0 && n <= 1000000)) return; // dilewati diam-diam, seperti aslinya
      up.run(tgl, m.email, dv, jb, mt, n, stamp);
    });
  })();
}

const FUNCS = { getData, saveStatus, saveDay, saveSales, saveAnnouncement, deleteAnnouncement, saveKinerja };
const WRITES = new Set(Object.keys(FUNCS).filter(k => k !== 'getData'));

module.exports = { FUNCS, WRITES, RpcError, me, can, canSales };
