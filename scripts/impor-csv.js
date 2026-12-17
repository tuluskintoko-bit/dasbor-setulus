#!/usr/bin/env node
'use strict';
// Impor sekali jalan dari Google Sheet lama.
//
// 1. Di Google Sheet, buka tiap tab lalu File → Download → Comma-separated values (.csv).
//    Tab: Pengguna, Status, Harian, Omset Harian, Pengumuman, Target Kinerja, Kinerja (yang belum ada boleh dilewati).
// 2. Taruh semua berkas .csv dalam satu folder, misalnya ~/impor
//    Nama berkas dari Google biasanya "Nama Spreadsheet - Status.csv"; boleh juga diganti jadi "Status.csv".
// 3. Jalankan:  node scripts/impor-csv.js ~/impor
//
// Pilihan:
//   --coba        hanya membaca dan melaporkan, tidak menyimpan apa pun
//   --ganti       kosongkan tabel yang ada CSV-nya sebelum impor (bawaan: gabung/perbarui)
//   --bulan-dulu  tanggal berbentuk 11/12/2026 dibaca bulan/hari/tahun (format AS).
//                 Bawaan: hari/bulan/tahun (format Indonesia).
require('../src/env').loadEnv();
const fs = require('fs');
const path = require('path');
const config = require('../src/config');
const { open } = require('../src/db');

// ---- CSV (RFC 4180) ----
function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); rows.push(row); row = []; f = '';
    } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim() !== ''));
}

// ---- Normalisasi tanggal dan angka ----
const BULAN = { jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, agt: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12 };
const p2 = n => String(n).padStart(2, '0');

function makeDateParser(bulanDulu) {
  // Mengembalikan {y, m, d, hh, mm} atau null.
  return function parseDate(s) {
    s = String(s || '').trim();
    if (!s) return null;
    let m;
    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?(?:[ T](\d{1,2})[:.](\d{2}))?/)))
      return { y: +m[1], m: +m[2], d: m[3] ? +m[3] : 0, hh: m[4] ? +m[4] : 0, mm: m[5] ? +m[5] : 0 };
    if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[ ,]+(\d{1,2})[:.](\d{2}))?/))) {
      const a = +m[1], b = +m[2];
      const [d, mo] = bulanDulu ? [b, a] : [a, b];
      return { y: +m[3], m: mo, d, hh: m[4] ? +m[4] : 0, mm: m[5] ? +m[5] : 0 };
    }
    if ((m = s.match(/^(\d{1,2})[-/.](\d{4})$/)))
      return { y: +m[2], m: +m[1], d: 0, hh: 0, mm: 0 };
    if ((m = s.match(/^([A-Za-z]{3})[A-Za-z]*[ -](\d{4})$/)) && BULAN[m[1].toLowerCase()])
      return { y: +m[2], m: BULAN[m[1].toLowerCase()], d: 0, hh: 0, mm: 0 };
    if ((m = s.match(/^(\d{1,2})[ -]([A-Za-z]{3})[A-Za-z]*[ -](\d{4})/)) && BULAN[m[2].toLowerCase()])
      return { y: +m[3], m: BULAN[m[2].toLowerCase()], d: +m[1], hh: 0, mm: 0 };
    return null;
  };
}

function parseAngka(s) {
  s = String(s == null ? '' : s).trim().replace(/^Rp\.?\s*/i, '').replace(/\s/g, '');
  if (!s) return 0;
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    // Pemisah yang terakhir adalah desimal.
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma >= 0) {
    s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (lastDot >= 0 && /^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, ''); // 1.500.000
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function main() {
  const argv = process.argv.slice(2);
  const opts = new Set(argv.filter(a => a.startsWith('--')));
  const dir = argv.find(a => !a.startsWith('--'));
  if (!dir || !fs.existsSync(dir)) {
    console.error('Pemakaian: node scripts/impor-csv.js FOLDER_CSV [--coba] [--ganti] [--bulan-dulu]');
    process.exit(1);
  }
  const coba = opts.has('--coba'), ganti = opts.has('--ganti');
  const pd = makeDateParser(opts.has('--bulan-dulu'));
  const periode = s => { const x = pd(s); return x && x.m >= 1 && x.m <= 12 ? `${x.y}-${p2(x.m)}` : null; };
  const tanggal = s => { const x = pd(s); return x && x.d ? `${x.y}-${p2(x.m)}-${p2(x.d)}` : null; };
  const stamp = s => { const x = pd(s); return x ? `${x.y}-${p2(x.m)}-${p2(x.d || 1)} ${p2(x.hh)}:${p2(x.mm)}` : String(s || ''); };
  const t = s => String(s == null ? '' : s).trim();

  const files = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.csv'));
  // "Nama Spreadsheet - Omset Harian.csv" → "omset harian"; "Status.csv" → "status".
  const namaTab = f => f.replace(/\.csv$/i, '').split(' - ').pop().trim().toLowerCase();
  const cari = tab => files.find(f => namaTab(f) === tab.toLowerCase());

  const db = open(config.load().dbPath);
  const laporan = [];

  // Setiap tab: nama tabel, fungsi baris CSV → objek (atau null untuk dilewati), SQL upsert.
  const TABS = [
    ['Pengguna', 'pengguna', r => t(r[0]) && { email: t(r[0]).toLowerCase(), divisi: t(r[1]), jabatan: t(r[2]) },
      'INSERT INTO pengguna VALUES (@email, @divisi, @jabatan) ON CONFLICT (email) DO UPDATE SET divisi=excluded.divisi, jabatan=excluded.jabatan'],
    ['Status', 'status', r => periode(r[0]) && t(r[2]) && t(r[3]) && {
      periode: periode(r[0]), divisi: t(r[1]), jabatan: t(r[2]), laporan: t(r[3]), status: t(r[4]) || 'Belum',
      catatan: String(r[5] || ''), diubah_oleh: t(r[6]).toLowerCase(), waktu: stamp(r[7]) },
      `INSERT INTO status VALUES (@periode, @divisi, @jabatan, @laporan, @status, @catatan, @diubah_oleh, @waktu)
       ON CONFLICT (periode, jabatan, laporan) DO UPDATE SET divisi=excluded.divisi, status=excluded.status,
       catatan=excluded.catatan, diubah_oleh=excluded.diubah_oleh, waktu=excluded.waktu`],
    ['Harian', 'harian', r => periode(r[0]) && t(r[2]) && Number(r[3]) >= 1 && {
      periode: periode(r[0]), divisi: t(r[1]), jabatan: t(r[2]), tanggal: Math.trunc(Number(r[3])), status: t(r[4]) || 'Belum',
      diubah_oleh: t(r[5]).toLowerCase(), waktu: stamp(r[6]), ceklis: String(r[7] || '') },
      `INSERT INTO harian VALUES (@periode, @divisi, @jabatan, @tanggal, @status, @diubah_oleh, @waktu, @ceklis)
       ON CONFLICT (periode, jabatan, tanggal) DO UPDATE SET divisi=excluded.divisi, status=excluded.status,
       diubah_oleh=excluded.diubah_oleh, waktu=excluded.waktu, ceklis=excluded.ceklis`],
    ['Omset Harian', 'omset', r => tanggal(r[0]) && {
      tanggal: tanggal(r[0]), tiktok: parseAngka(r[1]), shopee: parseAngka(r[2]), btc: parseAngka(r[3]), wa: parseAngka(r[4]),
      diubah_oleh: t(r[5]).toLowerCase(), waktu: stamp(r[6]) },
      `INSERT INTO omset VALUES (@tanggal, @tiktok, @shopee, @btc, @wa, @diubah_oleh, @waktu)
       ON CONFLICT (tanggal) DO UPDATE SET tiktok=excluded.tiktok, shopee=excluded.shopee, btc=excluded.btc, wa=excluded.wa,
       diubah_oleh=excluded.diubah_oleh, waktu=excluded.waktu`],
    ['Pengumuman', 'pengumuman', r => t(r[0]) && {
      id: t(r[0]), tanggal: stamp(r[1]), judul: String(r[2] || ''), isi: String(r[3] || ''), untuk: t(r[4]), dibuat_oleh: t(r[5]).toLowerCase() },
      `INSERT INTO pengumuman VALUES (@id, @tanggal, @judul, @isi, @untuk, @dibuat_oleh)
       ON CONFLICT (id) DO UPDATE SET tanggal=excluded.tanggal, judul=excluded.judul, isi=excluded.isi,
       untuk=excluded.untuk, dibuat_oleh=excluded.dibuat_oleh`],
    ['Target Kinerja', 'target_kinerja', r => t(r[0]) && t(r[1]) && t(r[2]) && {
      divisi: t(r[0]), jabatan: t(r[1]), metrik: t(r[2]), satuan: t(r[3]), target: parseAngka(r[4]) },
      `INSERT INTO target_kinerja VALUES (@divisi, @jabatan, @metrik, @satuan, @target)
       ON CONFLICT (divisi, jabatan, metrik) DO UPDATE SET satuan=excluded.satuan, target=excluded.target`],
    ['Kinerja', 'kinerja', r => tanggal(r[0]) && t(r[1]) && t(r[3]) && t(r[4]) && {
      tanggal: tanggal(r[0]), email: t(r[1]).toLowerCase(), divisi: t(r[2]), jabatan: t(r[3]), metrik: t(r[4]),
      nilai: parseAngka(r[5]), waktu: stamp(r[6]) },
      `INSERT INTO kinerja VALUES (@tanggal, @email, @divisi, @jabatan, @metrik, @nilai, @waktu)
       ON CONFLICT (tanggal, email, jabatan, metrik) DO UPDATE SET divisi=excluded.divisi, nilai=excluded.nilai, waktu=excluded.waktu`]
  ];

  const run = db.transaction(() => {
    for (const [tab, table, map, sql] of TABS) {
      const f = cari(tab);
      if (!f) { laporan.push(`- ${tab}: berkas tidak ada, dilewati`); continue; }
      const rows = parseCsv(fs.readFileSync(path.join(dir, f), 'utf8')).slice(1); // baris 1 = judul kolom
      const good = [], bad = [];
      rows.forEach((r, i) => { const o = map(r); if (o) good.push(o); else bad.push(i + 2); });
      if (!coba) {
        // Target Kinerja di sheet adalah sumber kebenaran: ganti data awal bawaan.
        if (ganti || table === 'target_kinerja') db.prepare(`DELETE FROM ${table}`).run();
        const st = db.prepare(sql);
        good.forEach(o => st.run(o));
      }
      laporan.push(`- ${tab} (${f}): ${good.length} baris${bad.length ? `, ${bad.length} dilewati (baris ${bad.slice(0, 10).join(', ')}${bad.length > 10 ? ', …' : ''})` : ''}`);
    }
  });
  run();
  db.close();
  console.log((coba ? 'COBA (tidak disimpan):\n' : 'Impor selesai:\n') + laporan.join('\n'));
}

if (require.main === module) main();
module.exports = { parseCsv, makeDateParser, parseAngka };
