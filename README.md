# Dasboard Setulus Signature

Dasbor laporan divisi Setulus Signature, dipindahkan dari Google Apps Script + Google Sheet ke VPS sendiri.

- **Backend**: Node.js (22 atau 24) + Express + SQLite (`better-sqlite3`)
- **HTTPS**: Caddy (sertifikat otomatis)
- **Login**: Masuk dengan Google, dengan daftar izin di tabel `pengguna`
- **Halaman**: `frontend/index.html` (tidak berubah dari versi Apps Script) + `frontend/shim.js` sebagai pengganti `google.script.run`

👉 **Cara memasang di VPS: [docs/PANDUAN-INSTALASI.md](docs/PANDUAN-INSTALASI.md)**

## Isi repositori

| Lokasi | Isi |
|---|---|
| `server.js` | Titik masuk aplikasi |
| `src/rpc.js` | Tujuh fungsi RPC (`getData`, `saveStatus`, `saveDay`, `saveSales`, `saveAnnouncement`, `deleteAnnouncement`, `saveKinerja`), port dari `referensi/Code.gs` |
| `src/auth.js` | Login Google (OAuth 2.0 + PKCE) dan sesi |
| `src/app.js` | Rute HTTP, header keamanan, batas laju, log audit |
| `src/katalog.js` | Katalog jabatan dan laporan (salinan `RAW` dari halaman) untuk validasi server |
| `src/db.js` | Skema SQLite dan data awal target kinerja |
| `scripts/pengguna.js` | Menambah/menghapus/melihat pengguna |
| `scripts/impor-csv.js` | Impor sekali jalan dari CSV Google Sheet |
| `scripts/backup.sh` | Cadangan harian SQLite |
| `deploy/` | `Caddyfile` dan unit systemd `dasbor.service` |
| `referensi/` | `Code.gs` dan dokumen serah terima asli, sebagai acuan |
| `test/` | Tes aturan akses, login, katalog, dan impor |

## Pengembangan lokal

```bash
npm install
npm test
SESSION_SECRET=$(openssl rand -hex 32) GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... DB_PATH=./data/dasbor.db npm start
```

Untuk login Google di komputer sendiri, tambahkan `http://localhost:3000/auth/callback` sebagai redirect URI di OAuth client.

## Perbedaan dari versi Apps Script

Aturan akses dan bentuk data sama. Yang diperketat:

- `saveStatus` memeriksa `periode` (`YYYY-MM`), `status` (Belum/Selesai/Terlambat), `laporan` harus milik jabatan itu, dan `catatan` maks 2000 karakter.
- `saveDay` juga memeriksa `periode` dan bahwa jabatan ada di divisi itu.
- Pengguna tanpa divisi (email tidak terdaftar) tidak pernah bisa menyimpan.
- Bawaan: email yang tidak terdaftar tidak bisa masuk sama sekali. Atur `IZINKAN_EMAIL_TAK_TERDAFTAR=ya` untuk perilaku lama (boleh melihat saja).
- Setiap perubahan dan penolakan dicatat di tabel `audit`.
