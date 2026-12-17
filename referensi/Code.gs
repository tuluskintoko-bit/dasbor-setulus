// Dasboard Setulus Signature - server (Google Apps Script)
// Pasang di Google Sheet: Extensions > Apps Script. Jalankan setup() sekali.
const SS = SpreadsheetApp.getActive();

function setup() {
  const mk = (n, h) => {
    const s = SS.getSheetByName(n) || SS.insertSheet(n);
    if (!s.getLastRow()) s.appendRow(h);
    s.getRange('A:A').setNumberFormat('@'); // supaya "2026-11" tidak berubah jadi tanggal
  };
  mk('Status', ['Periode', 'Divisi', 'Jabatan', 'Laporan', 'Status', 'Catatan', 'Diubah oleh', 'Waktu']);
  mk('Harian', ['Periode', 'Divisi', 'Jabatan', 'Tanggal', 'Status', 'Diubah oleh', 'Waktu', 'Ceklis']);
  const hs = SS.getSheetByName('Harian'); // sheet lama: beri judul kolom H
  if (hs.getRange(1, 8).getValue() !== 'Ceklis') hs.getRange(1, 8).setValue('Ceklis');
  hs.getRange('H:H').setNumberFormat('@');
  mk('Omset Harian', ['Tanggal', 'TikTok', 'Shopee', 'BTC', 'WA', 'Diubah oleh', 'Waktu']);
  mk('Pengguna', ['Email', 'Divisi', 'Jabatan']); // Divisi: HR / Finance / Marketing / Operasional / SEMUA. Jabatan (opsional): kosong = seluruh divisi; isi = hanya jabatan itu (pisahkan dengan titik koma bila lebih dari satu)
}

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Dasboard Setulus Signature')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function me_() {
  const email = (Session.getActiveUser().getEmail() || '').toLowerCase();
  const r = SS.getSheetByName('Pengguna').getDataRange().getValues()
    .find(x => String(x[0]).toLowerCase() === email);
  const jab = r && r[2] ? String(r[2]).split(/[;,]/).map(x => x.trim()).filter(Boolean) : [];
  return { email: email, divisi: r ? String(r[1]).trim() : '', jab: jab };
}

const can_ = (m, d, j) => m.divisi === 'SEMUA' || (m.divisi === d && (!m.jab.length ||
  m.jab.some(x => x.toLowerCase() === String(j || '').trim().toLowerCase())));
const canSales_ = m => m.divisi === 'SEMUA' || m.divisi === 'Finance';

const TZ = 'Asia/Jakarta';
const ANN_FOR = ['Semua', 'HR', 'Finance', 'Marketing', 'Operasional'];

function getData(periode) {
  const rows = n => SS.getSheetByName(n).getDataRange().getValues().slice(1)
    .filter(r => String(r[0]) === periode);
  const m = me_();
  return {
    me: m,
    status: rows('Status').map(r => [r[2], r[3], r[4], r[5]]),
    daily: rows('Harian').map(r => [r[2], r[3], r[4], r[7] ? String(r[7]) : '']),
    sales: sales_(periode),
    ann: ann_(m),
    tg: targets_(m),
    kin: kin_(m, periode)
  };
}

function up_(name, keyCols, row) {
  const s = SS.getSheetByName(name), lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const v = s.getDataRange().getValues();
    for (let i = 1; i < v.length; i++) {
      if (keyCols.every(c => String(v[i][c]) === String(row[c]))) {
        s.getRange(i + 1, 1, 1, row.length).setValues([row]);
        return;
      }
    }
    s.appendRow(row);
  } finally { lock.releaseLock(); }
}

function saveStatus(o) {
  const m = me_();
  if (!can_(m, o.divisi, o.jabatan)) throw new Error('Anda tidak punya akses ke ' + o.jabatan);
  up_('Status', [0, 2, 3], [o.periode, o.divisi, o.jabatan, o.laporan, o.status, o.catatan || '', m.email, new Date()]);
}

function saveDay(o) {
  const m = me_();
  if (!can_(m, o.divisi, o.jabatan)) throw new Error('Anda tidak punya akses ke ' + o.jabatan);
  const tg = Number(o.tanggal);
  if (!(tg >= 1 && tg <= 31)) throw new Error('Tanggal tidak valid');
  if (['Belum', 'Selesai', 'Terlambat'].indexOf(o.status) < 0) throw new Error('Status tidak valid');
  const ck = (Array.isArray(o.ceklis) ? o.ceklis : []).slice(0, 30)
    .map(x => String(x).replace(/[|\r\n]/g, ' ').replace(/^[=+\-@\s]+/, '').slice(0, 120)).filter(Boolean);
  up_('Harian', [0, 2, 3], [o.periode, o.divisi, o.jabatan, tg, o.status, m.email, new Date(), ck.join('|')]);
}

function sales_(periode) {
  const s = SS.getSheetByName('Omset Harian');
  if (!s) return [];
  return s.getDataRange().getValues().slice(1)
    .filter(r => String(r[0]).slice(0, 7) === periode)
    .map(r => [String(r[0]).slice(0, 10), Number(r[1]) || 0, Number(r[2]) || 0, Number(r[3]) || 0, Number(r[4]) || 0]);
}

// o = {tanggal:'2026-12-02', tiktok, shopee, btc, wa}. Kolom yang kosong tidak mengubah angka lama.
function saveSales(o) {
  const m = me_();
  if (!canSales_(m)) throw new Error('Hanya Finance dan admin yang bisa mengisi omset');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.tanggal)) throw new Error('Tanggal tidak valid');
  const keys = ['tiktok', 'shopee', 'btc', 'wa'];
  const s = SS.getSheetByName('Omset Harian'), lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const v = s.getDataRange().getValues();
    let at = -1;
    for (let i = 1; i < v.length; i++) if (String(v[i][0]).slice(0, 10) === o.tanggal) { at = i; break; }
    const cur = at > 0 ? [1, 2, 3, 4].map(j => Number(v[at][j]) || 0) : [0, 0, 0, 0];
    keys.forEach((k, i) => {
      if (o[k] !== '' && o[k] != null) {
        const n = Number(o[k]);
        if (!(n >= 0)) throw new Error('Omset ' + k + ' tidak valid');
        cur[i] = n;
      }
    });
    const row = [o.tanggal].concat(cur, [m.email, new Date()]);
    if (at > 0) s.getRange(at + 1, 1, 1, row.length).setValues([row]); else s.appendRow(row);
  } finally { lock.releaseLock(); }
}

function annSheet_() {
  let s = SS.getSheetByName('Pengumuman');
  if (!s) {
    s = SS.insertSheet('Pengumuman');
    s.appendRow(['ID', 'Tanggal', 'Judul', 'Isi', 'Untuk', 'Dibuat oleh']);
    s.getRange('A:F').setNumberFormat('@'); // teks biasa, supaya isi tidak dibaca sebagai rumus
  }
  return s;
}

// Pengumuman terbaru dulu. Admin (SEMUA) melihat semua; lainnya hanya yang untuk "Semua" atau divisinya.
function ann_(m) {
  const s = SS.getSheetByName('Pengumuman');
  if (!s) return [];
  return s.getDataRange().getValues().slice(1)
    .filter(r => r[0] && (m.divisi === 'SEMUA' || r[4] === 'Semua' || r[4] === m.divisi))
    .map(r => [String(r[0]),
      r[1] instanceof Date ? Utilities.formatDate(r[1], TZ, 'yyyy-MM-dd HH:mm') : String(r[1]),
      String(r[2]), String(r[3]), String(r[4]), String(r[5])])
    .sort((a, b) => b[1].localeCompare(a[1]))
    .slice(0, 50);
}

function saveAnnouncement(o) {
  const m = me_();
  if (m.divisi !== 'SEMUA') throw new Error('Hanya admin yang bisa menerbitkan pengumuman');
  const judul = String(o.judul || '').trim(), isi = String(o.isi || '').trim();
  if (!judul || !isi) throw new Error('Judul dan isi pengumuman wajib diisi');
  if (judul.length > 120 || isi.length > 2000) throw new Error('Pengumuman terlalu panjang');
  if (ANN_FOR.indexOf(o.untuk) < 0) throw new Error('Tujuan pengumuman tidak valid');
  const s = annSheet_(), lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    s.appendRow([Utilities.getUuid().slice(0, 8), Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'), judul, isi, o.untuk, m.email]);
  } finally { lock.releaseLock(); }
}

function deleteAnnouncement(id) {
  const m = me_();
  if (m.divisi !== 'SEMUA') throw new Error('Hanya admin yang bisa menghapus pengumuman');
  const s = SS.getSheetByName('Pengumuman');
  if (!s) return;
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const v = s.getDataRange().getValues();
    for (let i = 1; i < v.length; i++) if (String(v[i][0]) === String(id)) { s.deleteRow(i + 1); return; }
  } finally { lock.releaseLock(); }
}

// ---- Kinerja: angka harian dengan target ----
// Target per jabatan ada di sheet "Target Kinerja" (dibuat otomatis). Admin boleh mengubah atau menambah baris.
const KIN_SEED = [
  ['Operasional', 'Gudang Tacker', 'Resi diproses', 'resi', 150],
  ['Operasional', 'Gudang Input', 'Orderan difoto dan diinput', 'resi', 150],
  ['Operasional', 'Gudang Packing 1', 'Jumlah paket', 'paket', 150],
  ['Operasional', 'Gudang Packing 2', 'Jumlah paket', 'paket', 150],
  ['Operasional', 'Admin Online BTC (Upload)', 'Affiliate dan reseller baru', 'orang', 5],
  ['Marketing', 'Customer Service', 'Follow up customer', 'customer', 10]
];

function tgSheet_() {
  let s = SS.getSheetByName('Target Kinerja');
  if (!s) {
    s = SS.insertSheet('Target Kinerja');
    s.getRange('A:D').setNumberFormat('@');
    s.appendRow(['Divisi', 'Jabatan', 'Metrik', 'Satuan', 'Target Harian']);
    KIN_SEED.forEach(r => s.appendRow(r));
  }
  return s;
}

function kinSheet_() {
  let s = SS.getSheetByName('Kinerja');
  if (!s) {
    s = SS.insertSheet('Kinerja');
    s.getRange('A:E').setNumberFormat('@');
    s.getRange('G:G').setNumberFormat('@');
    s.appendRow(['Tanggal', 'Email', 'Divisi', 'Jabatan', 'Metrik', 'Nilai', 'Waktu']);
  }
  return s;
}

// Hanya target jabatan yang boleh diakses pengguna ini.
function targets_(m) {
  return tgSheet_().getDataRange().getValues().slice(1)
    .filter(r => r[0] && r[1] && r[2])
    .map(r => [String(r[0]).trim(), String(r[1]).trim(), String(r[2]).trim(), String(r[3] || '').trim(), Number(r[4]) || 0])
    .filter(r => can_(m, r[0], r[1]));
}

// Karyawan hanya menerima barisnya sendiri; admin (SEMUA) menerima semua.
function kin_(m, periode) {
  const s = SS.getSheetByName('Kinerja');
  if (!s || !m.email) return [];
  const adm = m.divisi === 'SEMUA', em = String(m.email).toLowerCase();
  return s.getDataRange().getValues().slice(1)
    .filter(r => String(r[0]).slice(0, 7) === periode && (adm || String(r[1]).toLowerCase() === em))
    .map(r => [String(r[0]).slice(0, 10), String(r[1]), String(r[3]), String(r[4]), Number(r[5]) || 0]);
}

function saveKinerja(o) {
  const m = me_();
  if (!m.email) throw new Error('Login diperlukan');
  const dv = String(o.divisi || ''), jb = String(o.jabatan || '');
  if (!can_(m, dv, jb)) throw new Error('Anda tidak punya akses ke jabatan ini');
  const tgl = String(o.tanggal || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tgl)) throw new Error('Tanggal tidak valid');
  if (tgl > Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd')) throw new Error('Tanggal belum tiba');
  if (m.divisi !== 'SEMUA' && tgl < Utilities.formatDate(new Date(Date.now() - 14 * 864e5), TZ, 'yyyy-MM-dd'))
    throw new Error('Hanya bisa mengisi 14 hari terakhir');
  const tg = targets_(m).filter(r => r[0] === dv && r[1] === jb);
  const items = (Array.isArray(o.items) ? o.items : []).slice(0, 20);
  const em = String(m.email).toLowerCase();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const s = kinSheet_(), v = s.getDataRange().getValues();
    const now = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm');
    items.forEach(it => {
      const mt = String(it.metrik || '');
      const n = Number(it.nilai);
      if (!tg.some(r => r[2] === mt) || !(n >= 0 && n <= 1000000)) return;
      const row = [tgl, m.email, dv, jb, mt, n, now];
      let at = -1;
      for (let i = 1; i < v.length; i++)
        if (String(v[i][0]).slice(0, 10) === tgl && String(v[i][1]).toLowerCase() === em && String(v[i][3]) === jb && String(v[i][4]) === mt) { at = i; break; }
      if (at >= 0) s.getRange(at + 1, 1, 1, 7).setValues([row]);
      else { s.appendRow(row); v.push(row); }
    });
  } finally { lock.releaseLock(); }
}
