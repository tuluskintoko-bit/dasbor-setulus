'use strict';
// Basis data SQLite. Satu berkas, mudah dicadangkan.
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

// Data awal Target Kinerja (KIN_SEED di Code.gs).
const KIN_SEED = [
  ['Operasional', 'Gudang Tacker', 'Resi diproses', 'resi', 150],
  ['Operasional', 'Gudang Input', 'Orderan difoto dan diinput', 'resi', 150],
  ['Operasional', 'Gudang Packing 1', 'Jumlah paket', 'paket', 150],
  ['Operasional', 'Gudang Packing 2', 'Jumlah paket', 'paket', 150],
  ['Operasional', 'Admin Online BTC (Upload)', 'Affiliate dan reseller baru', 'orang', 5],
  ['Marketing', 'Customer Service', 'Follow up customer', 'customer', 10]
];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS pengguna (
  email TEXT PRIMARY KEY,           -- huruf kecil
  divisi TEXT NOT NULL DEFAULT '',  -- HR / Finance / Marketing / Operasional / SEMUA
  jabatan TEXT NOT NULL DEFAULT ''  -- kosong = seluruh divisi; beberapa jabatan dipisah ; atau ,
);
CREATE TABLE IF NOT EXISTS status (
  periode TEXT NOT NULL, divisi TEXT, jabatan TEXT NOT NULL, laporan TEXT NOT NULL,
  status TEXT, catatan TEXT, diubah_oleh TEXT, waktu TEXT,
  PRIMARY KEY (periode, jabatan, laporan)
);
CREATE TABLE IF NOT EXISTS harian (
  periode TEXT NOT NULL, divisi TEXT, jabatan TEXT NOT NULL, tanggal INTEGER NOT NULL,
  status TEXT, diubah_oleh TEXT, waktu TEXT, ceklis TEXT,
  PRIMARY KEY (periode, jabatan, tanggal)
);
CREATE TABLE IF NOT EXISTS omset (
  tanggal TEXT PRIMARY KEY, tiktok REAL DEFAULT 0, shopee REAL DEFAULT 0, btc REAL DEFAULT 0, wa REAL DEFAULT 0,
  diubah_oleh TEXT, waktu TEXT
);
CREATE TABLE IF NOT EXISTS pengumuman (
  id TEXT PRIMARY KEY, tanggal TEXT, judul TEXT, isi TEXT, untuk TEXT, dibuat_oleh TEXT
);
CREATE TABLE IF NOT EXISTS target_kinerja (
  divisi TEXT NOT NULL, jabatan TEXT NOT NULL, metrik TEXT NOT NULL, satuan TEXT, target REAL,
  PRIMARY KEY (divisi, jabatan, metrik)
);
CREATE TABLE IF NOT EXISTS kinerja (
  tanggal TEXT NOT NULL, email TEXT NOT NULL, divisi TEXT, jabatan TEXT NOT NULL, metrik TEXT NOT NULL,
  nilai REAL, waktu TEXT,
  PRIMARY KEY (tanggal, email, jabatan, metrik)
);
CREATE TABLE IF NOT EXISTS sesi (
  id_hash TEXT PRIMARY KEY, email TEXT NOT NULL, dibuat INTEGER NOT NULL, kedaluwarsa INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, waktu TEXT, email TEXT, ip TEXT, aksi TEXT, detail TEXT
);
CREATE INDEX IF NOT EXISTS kinerja_email ON kinerja (email);
CREATE INDEX IF NOT EXISTS audit_waktu ON audit (waktu);
`;

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 10000');
  db.exec(SCHEMA);
  // Isi target kinerja awal bila tabel masih kosong (seperti tgSheet_ di Code.gs).
  if (!db.prepare('SELECT COUNT(*) n FROM target_kinerja').get().n) {
    const ins = db.prepare('INSERT INTO target_kinerja (divisi, jabatan, metrik, satuan, target) VALUES (?, ?, ?, ?, ?)');
    db.transaction(() => KIN_SEED.forEach(r => ins.run(...r)))();
  }
  return db;
}

module.exports = { open, KIN_SEED };
