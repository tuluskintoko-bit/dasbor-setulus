#!/usr/bin/env node
'use strict';
// Mengelola daftar pengguna (pengganti sheet "Pengguna").
//
//   node scripts/pengguna.js daftar
//   node scripts/pengguna.js tambah  nama@gmail.com SEMUA
//   node scripts/pengguna.js tambah  nama@gmail.com Marketing
//   node scripts/pengguna.js tambah  nama@gmail.com Operasional "Gudang Tacker; Gudang Input"
//   node scripts/pengguna.js hapus   nama@gmail.com
//
// "tambah" juga dipakai untuk mengubah divisi/jabatan pengguna yang sudah ada.
require('../src/env').loadEnv();
const config = require('../src/config');
const { open } = require('../src/db');
const { DIVISI, JABATAN } = require('../src/katalog');

const [cmd, emailArg, divisiArg, jabatanArg] = process.argv.slice(2);
const db = open(config.load().dbPath);
const email = String(emailArg || '').trim().toLowerCase();

function bantuan() {
  console.log(`Pemakaian:
  node scripts/pengguna.js daftar
  node scripts/pengguna.js tambah EMAIL DIVISI ["JABATAN; JABATAN"]
  node scripts/pengguna.js hapus EMAIL
DIVISI: ${DIVISI.join(' / ')} / SEMUA (admin)`);
}

if (cmd === 'daftar') {
  const rows = db.prepare('SELECT email, divisi, jabatan FROM pengguna ORDER BY divisi, email').all();
  if (!rows.length) console.log('(belum ada pengguna)');
  rows.forEach(r => console.log(`${r.email.padEnd(36)} ${r.divisi.padEnd(12)} ${r.jabatan || '(seluruh divisi)'}`));
} else if (cmd === 'tambah') {
  const divisi = String(divisiArg || '').trim();
  const jabatan = String(jabatanArg || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { console.error('Email tidak valid.'); process.exit(1); }
  if (![...DIVISI, 'SEMUA'].includes(divisi)) { console.error('Divisi harus salah satu dari: ' + DIVISI.join(', ') + ', SEMUA'); process.exit(1); }
  const tidakDikenal = jabatan.split(/[;,]/).map(x => x.trim()).filter(Boolean)
    .filter(j => !JABATAN.some(x => x.jabatan.toLowerCase() === j.toLowerCase() && (divisi === 'SEMUA' || x.divisi === divisi)));
  if (tidakDikenal.length) {
    console.error('Jabatan tidak dikenal untuk divisi ' + divisi + ': ' + tidakDikenal.join(', '));
    console.error('Jabatan yang ada: ' + JABATAN.filter(x => divisi === 'SEMUA' || x.divisi === divisi).map(x => x.jabatan).join(', '));
    process.exit(1);
  }
  db.prepare(`INSERT INTO pengguna (email, divisi, jabatan) VALUES (?, ?, ?)
              ON CONFLICT (email) DO UPDATE SET divisi = excluded.divisi, jabatan = excluded.jabatan`).run(email, divisi, jabatan);
  console.log(`Tersimpan: ${email} — ${divisi}${jabatan ? ' — ' + jabatan : ''}`);
} else if (cmd === 'hapus') {
  const n = db.prepare('DELETE FROM pengguna WHERE email = ?').run(email).changes;
  db.prepare('DELETE FROM sesi WHERE email = ?').run(email);
  console.log(n ? 'Dihapus: ' + email : 'Email tidak ditemukan: ' + email);
} else {
  bantuan();
}
db.close();
