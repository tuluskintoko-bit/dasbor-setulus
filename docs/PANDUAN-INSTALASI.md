# Panduan Instalasi Dasboard Setulus Signature di VPS

Panduan ini ditulis untuk orang yang belum terbiasa dengan server. Ikuti urutannya dari atas ke bawah.
Setiap kotak abu-abu adalah perintah yang disalin lalu ditempel ke terminal VPS, kemudian tekan Enter.

Di seluruh panduan, ganti:
- `dasbor.contoh.com` dengan domain (atau subdomain) yang akan dipakai, misalnya `dasbor.setulus.com`
- `203.0.113.10` dengan alamat IP VPS Anda
- `admin@gmail.com` dengan email Google admin

---

## 0. Yang perlu disiapkan dulu

| Yang disiapkan | Keterangan |
|---|---|
| **VPS** | Ubuntu 24.04 atau 26.04, minimal 1 CPU, 1 GB RAM, 20 GB disk. Catat alamat IP-nya dan kata sandi/kunci SSH root dari penyedia VPS. |
| **Domain** | Domain yang sudah Anda miliki, dan akses ke panel DNS-nya (di tempat Anda membeli domain atau di Cloudflare). Boleh memakai subdomain seperti `dasbor.namadomain.com`. |
| **Akun Google** | Untuk membuat "OAuth client" gratis di Google Cloud Console supaya karyawan bisa masuk dengan Google. |
| **Akun GitHub** | Kode aplikasi disimpan di repositori GitHub `tuluskintoko-bit/dasbor-setulus`. VPS akan mengunduh kode dari sana. |
| **Data lama (opsional)** | Berkas CSV dari tiap tab Google Sheet lama (lihat langkah 9). |
| **Daftar karyawan** | Email Google tiap karyawan beserta divisi dan jabatannya. |
| **Aplikasi terminal** | Di Windows: PowerShell atau Windows Terminal (sudah ada). Di Mac: Terminal. |

Tidak perlu membeli sertifikat HTTPS: Caddy mengurusnya otomatis dan gratis.

---

## 1. Arahkan domain ke VPS (DNS)

1. Buka panel DNS domain Anda.
2. Tambahkan rekaman (record) baru:
   - **Type**: `A`
   - **Name/Host**: `dasbor` (untuk `dasbor.namadomain.com`) atau `@` (untuk domain utama)
   - **Value/Points to**: alamat IP VPS, misalnya `203.0.113.10`
   - **TTL**: Auto / 300
   - Jika memakai Cloudflare: matikan awan oranye (pilih **DNS only**) sampai instalasi selesai.
3. Tunggu 5–30 menit. Cek dari komputer Anda: `ping dasbor.contoh.com` harus menampilkan IP VPS.

---

## 2. Masuk ke VPS dan siapkan dasar

Dari komputer Anda:

```bash
ssh root@203.0.113.10
```

Lalu di VPS:

```bash
apt update && apt upgrade -y
timedatectl set-timezone Asia/Jakarta
apt install -y git sqlite3 curl ufw debian-keyring debian-archive-keyring apt-transport-https gnupg
```

Pasang firewall (hanya SSH, HTTP, HTTPS yang dibuka):

```bash
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
ufw status
```

---

## 3. Pasang Node.js dan Caddy

**Node.js 24 (LTS):**

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt install -y nodejs
node -v
```

Hasilnya harus `v24.x.x` (versi 22 juga bisa).

**Caddy** (sesuai petunjuk resmi di https://caddyserver.com/docs/install):

```bash
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list
chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
apt update && apt install -y caddy
caddy version
```

---

## 4. Buat pengguna sistem dan folder

Aplikasi dijalankan oleh pengguna khusus bernama `dasbor`, bukan root.

```bash
useradd --system --create-home --home-dir /var/lib/dasbor --shell /usr/sbin/nologin dasbor
mkdir -p /opt/dasbor /var/lib/dasbor/backup
chown -R dasbor:dasbor /var/lib/dasbor
chmod 750 /var/lib/dasbor
```

---

## 5. Unduh kode dari GitHub

Repositori ini privat, jadi VPS perlu "kunci baca" (deploy key).

1. Di VPS, buat kunci:
   ```bash
   ssh-keygen -t ed25519 -N "" -f /root/.ssh/dasbor_github -C "vps-dasbor"
   cat /root/.ssh/dasbor_github.pub
   ```
2. Salin seluruh baris yang muncul (dimulai `ssh-ed25519`).
3. Di GitHub, buka repositori **dasbor-setulus → Settings → Deploy keys → Add deploy key**.
   Title: `VPS`. Key: tempel baris tadi. **Jangan** centang "Allow write access". Klik **Add key**.
4. Kembali ke VPS:
   ```bash
   cat >> /root/.ssh/config <<'EOF'
   Host github-dasbor
     HostName github.com
     User git
     IdentityFile /root/.ssh/dasbor_github
   EOF
   git clone github-dasbor:tuluskintoko-bit/dasbor-setulus.git /opt/dasbor
   ```
   Bila ditanya `Are you sure you want to continue connecting`, ketik `yes`.
5. Pasang pustaka aplikasi:
   ```bash
   cd /opt/dasbor
   npm ci --omit=dev
   ```

---

## 6. Buat OAuth client Google (untuk "Masuk dengan Google")

1. Buka https://console.cloud.google.com/ dan masuk dengan akun Google Anda.
2. Di bagian atas, klik pemilih proyek → **New project** → nama `Dasbor Setulus` → **Create**. Pastikan proyek itu terpilih.
3. Buka menu **Google Auth Platform** (bisa dicari di kotak pencarian atas: "Google Auth Platform").
   Bila diminta **Get started**:
   - App name: `Dasboard Setulus Signature`
   - User support email: email Anda
   - Audience: **External**
   - Contact information: email Anda
   - Setujui kebijakan, lalu **Create**.
4. Di **Audience**, klik **Publish app** → **Confirm** sehingga statusnya **In production**.
   (Aplikasi hanya meminta email, jadi tidak perlu verifikasi Google. Kalau tetap "Testing", hanya email yang dimasukkan sebagai *test user* yang bisa masuk.)
5. Di **Clients**, klik **Create client**:
   - Application type: **Web application**
   - Name: `Dasbor VPS`
   - **Authorized JavaScript origins**: `https://dasbor.contoh.com`
   - **Authorized redirect URIs**: `https://dasbor.contoh.com/auth/callback`
   - Klik **Create**.
6. Salin **Client ID** dan **Client secret**. Simpan baik-baik; client secret seperti kata sandi.

---

## 7. Isi pengaturan (.env)

```bash
cd /opt/dasbor
cp .env.example .env
openssl rand -hex 32
```

Salin hasil `openssl` (64 huruf/angka acak). Lalu buka berkas pengaturan:

```bash
nano .env
```

Isi:

```
DOMAIN=dasbor.contoh.com
PORT=3000
SESSION_SECRET=<tempel hasil openssl tadi>
GOOGLE_CLIENT_ID=<Client ID dari langkah 6>
GOOGLE_CLIENT_SECRET=<Client secret dari langkah 6>
DB_PATH=/var/lib/dasbor/dasbor.db
SESSION_HARI=30
IZINKAN_EMAIL_TAK_TERDAFTAR=tidak
```

Simpan: tekan `Ctrl+O`, Enter, lalu `Ctrl+X`. Amankan berkasnya:

```bash
chown root:dasbor /opt/dasbor/.env
chmod 640 /opt/dasbor/.env
```

> `IZINKAN_EMAIL_TAK_TERDAFTAR=tidak` berarti hanya email yang didaftarkan admin yang bisa masuk.
> Bila diisi `ya`, siapa saja yang punya akun Google bisa masuk dan **melihat** dasbor (termasuk omset), tetapi tidak bisa mengubah apa pun. Itu perilaku versi Apps Script lama; untuk server di internet, `tidak` lebih aman.

---

## 8. Daftarkan admin dan karyawan

Semua perintah pengguna dijalankan dari folder `/opt/dasbor` sebagai pengguna `dasbor`:

```bash
cd /opt/dasbor
# Admin (melihat dan mengubah semua divisi)
sudo -u dasbor node scripts/pengguna.js tambah admin@gmail.com SEMUA

# Satu divisi penuh
sudo -u dasbor node scripts/pengguna.js tambah staf.marketing@gmail.com Marketing

# Hanya jabatan tertentu (beberapa jabatan dipisah titik koma, pakai tanda kutip)
sudo -u dasbor node scripts/pengguna.js tambah gudang@gmail.com Operasional "Gudang Tacker; Gudang Input"

# Melihat daftar
sudo -u dasbor node scripts/pengguna.js daftar

# Menghapus (langsung tidak bisa masuk lagi)
sudo -u dasbor node scripts/pengguna.js hapus mantan@gmail.com
```

Divisi: `HR`, `Finance`, `Marketing`, `Operasional`, atau `SEMUA` (admin). Finance dan admin bisa mengisi omset; hanya admin yang bisa membuat pengumuman.
Bila Anda memindahkan data lama (langkah 9), sheet **Pengguna** ikut terimpor, jadi langkah ini cukup untuk admin pertama.

---

## 9. (Opsional) Pindahkan data lama dari Google Sheet

1. Buka Google Sheet lama. Untuk **setiap tab** berikut: klik tabnya, lalu **File → Download → Comma-separated values (.csv)**:
   `Pengguna`, `Status`, `Harian`, `Omset Harian`, `Pengumuman`, `Target Kinerja`, `Kinerja` (tab yang tidak ada dilewati saja).
2. Jangan ganti nama berkasnya (contoh: `Dasboard - Status.csv`), atau ganti persis jadi nama tab (`Status.csv`).
3. Kirim ke VPS dari komputer Anda (jalankan di komputer Anda, bukan di VPS; sesuaikan folder):
   ```bash
   ssh root@203.0.113.10 "mkdir -p /tmp/impor"
   scp ~/Downloads/*.csv root@203.0.113.10:/tmp/impor/
   ```
4. Di VPS, coba dulu tanpa menyimpan:
   ```bash
   cd /opt/dasbor
   chmod -R o+rX /tmp/impor
   sudo -u dasbor node scripts/impor-csv.js /tmp/impor --coba
   ```
   Periksa jumlah baris tiap tab. Bila banyak baris "dilewati", kemungkinan format tanggalnya bulan/hari/tahun; tambahkan `--bulan-dulu`.
5. Simpan sungguhan:
   ```bash
   sudo -u dasbor node scripts/impor-csv.js /tmp/impor
   rm -rf /tmp/impor
   ```

---

## 10. Jalankan aplikasi sebagai layanan

```bash
cp /opt/dasbor/deploy/dasbor.service /etc/systemd/system/dasbor.service
systemctl daemon-reload
systemctl enable --now dasbor
systemctl status dasbor --no-pager
curl http://127.0.0.1:3000/sehat
```

Harus muncul `active (running)` dan `ok`. Bila gagal, lihat catatan: `journalctl -u dasbor -n 50 --no-pager`.

---

## 11. Pasang HTTPS dengan Caddy

```bash
cp /opt/dasbor/deploy/Caddyfile /etc/caddy/Caddyfile
sed -i 's/dasbor.contoh.com/DOMAIN_ANDA/' /etc/caddy/Caddyfile
mkdir -p /var/log/caddy && chown caddy:caddy /var/log/caddy
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy
```

(Ganti `DOMAIN_ANDA` di perintah `sed` dengan domain Anda, misalnya `dasbor.setulus.com`.)

Buka `https://dasbor.contoh.com` di browser. Sertifikat HTTPS dibuat otomatis dalam beberapa detik pertama.

---

## 12. Uji hasilnya

1. Buka `https://dasbor.contoh.com` → muncul halaman **Masuk dengan Google** → masuk dengan email admin → dasbor tampil.
2. Ubah satu status laporan, muat ulang halaman, pastikan tersimpan.
3. Masuk dengan email karyawan satu jabatan: hanya jabatannya yang bisa diubah.
4. Masuk dengan email yang belum terdaftar: muncul pesan "Email Anda belum terdaftar".
5. Keluar: buka `https://dasbor.contoh.com/logout`.

---

## 13. Cadangan otomatis harian

```bash
crontab -u dasbor -e
```

Pilih editor `nano` bila ditanya, lalu tambahkan baris ini di paling bawah (cadangan tiap pukul 02.30 WIB):

```
30 2 * * * /opt/dasbor/scripts/backup.sh >> /var/lib/dasbor/backup/backup.log 2>&1
```

Uji sekali sekarang:

```bash
sudo -u dasbor /opt/dasbor/scripts/backup.sh
ls -lh /var/lib/dasbor/backup/
```

Cadangan disimpan 30 hari di VPS. **Simpan juga salinan di luar VPS**, misalnya seminggu sekali dari komputer Anda:

```bash
scp "root@203.0.113.10:/var/lib/dasbor/backup/dasbor-*.db.gz" ~/Cadangan-Dasbor/
```

**Uji pemulihan** (sebaiknya sebulan sekali, tidak mengganggu aplikasi):

```bash
cp "$(ls -t /var/lib/dasbor/backup/dasbor-*.db.gz | head -1)" /tmp/uji.db.gz
gunzip -f /tmp/uji.db.gz
sqlite3 /tmp/uji.db "SELECT COUNT(*) FROM status; SELECT COUNT(*) FROM pengguna;"
rm /tmp/uji.db
```

**Memulihkan sungguhan** (bila data rusak/terhapus):

```bash
systemctl stop dasbor
cp /var/lib/dasbor/dasbor.db /var/lib/dasbor/dasbor.db.sebelum-pulih
gunzip -c /var/lib/dasbor/backup/dasbor-2026-12-17_0230.db.gz > /var/lib/dasbor/dasbor.db
rm -f /var/lib/dasbor/dasbor.db-wal /var/lib/dasbor/dasbor.db-shm
chown dasbor:dasbor /var/lib/dasbor/dasbor.db
systemctl start dasbor
```

---

## 14. Memperbarui aplikasi

Setiap ada perubahan kode di GitHub:

```bash
cd /opt/dasbor
git pull
npm ci --omit=dev
systemctl restart dasbor
```

---

## 15. Bila ada masalah

| Gejala | Yang dicek |
|---|---|
| Browser: "situs tidak dapat dijangkau" | DNS (langkah 1) sudah mengarah ke IP VPS? `ufw status` membuka 80/443? `systemctl status caddy`. |
| Google: **Error 400: redirect_uri_mismatch** | Redirect URI di langkah 6 harus persis `https://DOMAIN/auth/callback` dan `DOMAIN` di `.env` sama persis. |
| Google: "Access blocked / app is in testing" | Langkah 6 nomor 4: klik **Publish app**. |
| "Email Anda belum terdaftar" | Daftarkan dengan `scripts/pengguna.js tambah` (langkah 8). |
| Halaman 502 Bad Gateway | Aplikasi mati: `journalctl -u dasbor -n 50 --no-pager`. Biasanya isi `.env` belum lengkap. |
| "Login Google gagal" | Client ID/secret di `.env` salah ketik. Setelah mengubah `.env`, jalankan `systemctl restart dasbor`. |

Catatan aktivitas (siapa mengubah apa) tersimpan di tabel `audit`:

```bash
sqlite3 /var/lib/dasbor/dasbor.db "SELECT waktu, email, aksi FROM audit ORDER BY id DESC LIMIT 20;"
```
