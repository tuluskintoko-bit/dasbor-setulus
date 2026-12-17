# Dasboard Setulus Signature — paket serah terima untuk Claude Code

Tujuan: memindahkan dasbor ini dari Google Apps Script + Google Sheet ke **VPS dan domain sendiri**, dengan tampilan dan aturan yang sama.
Bahasa antarmuka: Indonesia. Zona waktu: Asia/Jakarta.

## Isi paket
| Berkas | Fungsi |
|---|---|
| `frontend/index.html` | Halaman dasbor (satu berkas, HTML+CSS+JS murni, logo sudah tertanam). Sudah memuat `<script src="/shim.js">`. |
| `frontend/shim.js` | Pengganti `google.script.run`: mengubah setiap panggilan menjadi `POST /api/rpc/<fungsi>` body `{"args":[...]}` → `{"result":...}` atau `{"error":"pesan"}`. Status 401 → arahkan ke `/login`. |
| `source/Code.gs` | **Sumber kebenaran aturan server** (akses, validasi, bentuk data). Port fungsi demi fungsi. |
| `source/Index.apps-script.html` | Halaman asli untuk Apps Script (tanpa shim). |
| `source/pratinjau-dasbor.html` | Halaman dengan data contoh; bisa dibuka langsung untuk melihat tampilan yang diharapkan. |
| `source/build_dash.py` | Generator halaman (opsional; mengedit langsung `frontend/index.html` juga boleh). |

Halaman hanya bergantung pada `google.script.run` (`withSuccessHandler`, `withFailureHandler`, lalu nama fungsi). Tidak ada hal lain khusus Apps Script.

## Yang perlu dibangun (backend)
Saran tumpukan, boleh diganti bila ada alasan: **Node.js 20 + Express + SQLite (better-sqlite3)**, **Caddy** sebagai reverse proxy dengan HTTPS otomatis, dijalankan lewat **systemd** atau Docker Compose.
SQLite cukup untuk puluhan pengguna dan mudah dicadangkan. Semua tulis-ubah dibungkus transaksi (pengganti `LockService`).

### Login
Karyawan sekarang masuk dengan akun Google dan dicocokkan ke sheet `Pengguna`. Di VPS:
- **Masuk dengan Google (OAuth 2.0 / OIDC)** + tabel `pengguna` sebagai daftar izin (email harus terdaftar). Butuh OAuth client di Google Cloud Console dengan redirect `https://DOMAIN/auth/callback`.
- Alternatif bila tidak mau Google Cloud: tautan masuk lewat email (magic link) ke email yang terdaftar.
- Sesi: cookie `HttpOnly; Secure; SameSite=Lax`. Endpoint RPC menolak permintaan tanpa header `X-Requested-With: dasbor`. Beri rate limit pada `/login` dan `/api`.
- Email yang tidak terdaftar: boleh masuk tetapi hanya lihat (divisi kosong), sama seperti perilaku sekarang.
- Semua pemeriksaan akses dilakukan di server; jangan percaya data dari browser.

### Model akses (dari `Code.gs`)
- `me` = `{email, divisi, jab:[...]}`. `divisi` ∈ HR / Finance / Marketing / Operasional / **SEMUA** (admin). `jab` dari kolom Jabatan, dipisah `;` atau `,`; kosong = seluruh divisi.
- `can_(m, divisi, jabatan)`: SEMUA selalu boleh; selain itu `divisi` harus sama dan (jab kosong, atau jabatan ada di `jab`, tanpa membedakan huruf besar/kecil).
- `canSales_(m)`: divisi SEMUA atau Finance.

### Tabel (padanan sheet)
```sql
pengguna(email TEXT PRIMARY KEY, divisi TEXT, jabatan TEXT);               -- sheet Pengguna
status(periode TEXT, divisi TEXT, jabatan TEXT, laporan TEXT, status TEXT, catatan TEXT, diubah_oleh TEXT, waktu TEXT,
       PRIMARY KEY(periode, jabatan, laporan));                            -- sheet Status
harian(periode TEXT, divisi TEXT, jabatan TEXT, tanggal INTEGER, status TEXT, diubah_oleh TEXT, waktu TEXT, ceklis TEXT,
       PRIMARY KEY(periode, jabatan, tanggal));                            -- sheet Harian (ceklis = nama pekerjaan dipisah "|")
omset(tanggal TEXT PRIMARY KEY, tiktok REAL, shopee REAL, btc REAL, wa REAL, diubah_oleh TEXT, waktu TEXT); -- Omset Harian
pengumuman(id TEXT PRIMARY KEY, tanggal TEXT, judul TEXT, isi TEXT, untuk TEXT, dibuat_oleh TEXT);          -- Pengumuman
target_kinerja(divisi TEXT, jabatan TEXT, metrik TEXT, satuan TEXT, target REAL, PRIMARY KEY(divisi,jabatan,metrik)); -- Target Kinerja
kinerja(tanggal TEXT, email TEXT, divisi TEXT, jabatan TEXT, metrik TEXT, nilai REAL, waktu TEXT,
        PRIMARY KEY(tanggal, email, jabatan, metrik));                     -- Kinerja
```
`periode` berbentuk `YYYY-MM`. Waktu disimpan sebagai teks `YYYY-MM-DD HH:mm` (Asia/Jakarta).
Data awal `target_kinerja` ada di `KIN_SEED` pada `Code.gs`.

### Fungsi RPC (nama harus persis sama dengan yang dipanggil halaman)
| Fungsi | Argumen | Aturan |
|---|---|---|
| `getData(periode)` | `"2026-12"` | Mengembalikan `{me, status, daily, sales, ann, tg, kin}`. Bentuk tiap bagian persis seperti `getData` di `Code.gs` (array of array, urutan kolom penting). |
| `saveStatus(o)` | `{periode, divisi, jabatan, laporan, status, catatan}` | `can_`; upsert kunci (periode, jabatan, laporan). |
| `saveDay(o)` | `{periode, divisi, jabatan, tanggal, status, ceklis[]}` | `can_`; tanggal 1–31; status Belum/Selesai/Terlambat; ceklis maks 30 item, hapus `\|` dan baris baru, buang awalan `= + - @`, maks 120 karakter. |
| `saveSales(o)` | `{tanggal:'YYYY-MM-DD', tiktok, shopee, btc, wa}` | Hanya `canSales_`; kolom kosong tidak mengubah angka lama; angka ≥ 0. |
| `saveAnnouncement(o)` | `{judul, isi, untuk}` | Hanya SEMUA; judul ≤ 120, isi ≤ 2000; `untuk` ∈ Semua/HR/Finance/Marketing/Operasional. |
| `deleteAnnouncement(id)` | id | Hanya SEMUA. |
| `saveKinerja(o)` | `{tanggal, divisi, jabatan, items:[{metrik, nilai}]}` | `can_`; tanggal tidak boleh di masa depan; non-admin hanya 14 hari terakhir; metrik harus ada di target jabatan itu; nilai 0–1.000.000; upsert per (tanggal, email, jabatan, metrik). |

Aturan baca di `getData`: pengumuman — admin semua, lainnya hanya "Semua" atau divisinya, terbaru dulu, maks 50; `tg` — hanya target jabatan yang boleh diakses; `kin` — **karyawan hanya barisnya sendiri**, admin semua.

### Perkuat saat memindahkan (kelemahan di versi Apps Script)
- `saveStatus` belum memvalidasi `status`, `periode` (`^\d{4}-\d{2}$`), panjang `catatan`, dan `laporan` (harus salah satu laporan milik jabatan itu). Simpan katalog jabatan dan laporan di server (di halaman, lihat konstanta `RAW`), jangan hanya di browser.
- `catatan` dan teks bebas lain: simpan apa adanya, tampilkan lewat escaping (halaman sudah memakai `esc()`).
- Pasang header keamanan (CSP yang mengizinkan inline script/style dan `data:` untuk gambar), batas ukuran body, dan log audit sederhana.

### Pemasangan di VPS
1. DNS: rekaman A domain → IP VPS.
2. Pasang Node 20, Caddy. Caddyfile: `DOMAIN { reverse_proxy 127.0.0.1:3000 }` (HTTPS otomatis).
3. Layani `frontend/index.html` di `/` (setelah login) dan `frontend/shim.js` di `/shim.js`.
4. Jalankan sebagai layanan systemd dengan pengguna non-root; rahasia (OAuth client secret, session secret) lewat berkas `.env` yang tidak masuk git.
5. Cadangan: `sqlite3 data.db ".backup"` harian + salin ke penyimpanan lain; uji pemulihan.
6. Firewall: buka 80/443 dan SSH saja.

### Memindahkan data lama dari Google Sheet
Ekspor tiap tab (File → Download → CSV): Pengguna, Status, Harian, Omset Harian, Pengumuman, Target Kinerja, Kinerja (tab yang belum ada boleh dilewati). Buat skrip impor sekali jalan. Perhatikan kolom `Periode` bisa terbaca sebagai tanggal; paksa bentuk `YYYY-MM`.

### Cara memeriksa hasilnya
- Buka `source/pratinjau-dasbor.html` sebagai acuan tampilan.
- Uji tiga peran: admin (SEMUA), pengguna satu jabatan (tampilan fokus tanpa ringkasan), pengguna divisi tanpa jabatan.
- Uji aturan: pengguna Marketing tidak bisa menyimpan untuk jabatan Operasional (harus ditolak server); karyawan tidak menerima baris kinerja milik orang lain; hanya admin yang bisa menerbitkan pengumuman.

## Prompt awal yang bisa ditempel ke Claude Code
> Baca `README-HANDOFF.md` dan `source/Code.gs` di folder ini. Bangun backend Node.js + Express + SQLite untuk dasbor ini sesuai dokumen: login Google dengan daftar izin tabel `pengguna`, endpoint `POST /api/rpc/:fungsi` untuk tujuh fungsi RPC dengan aturan dan validasi yang sama persis (perkuat `saveStatus` seperti dicatat), layani `frontend/index.html` dan `shim.js`, skrip impor CSV dari Google Sheet, Caddyfile, unit systemd, dan skrip cadangan. Tulis tes untuk aturan akses. Tanyakan dulu bila ada yang ambigu, terutama domain dan cara login.
