'use strict';
// Halaman /login sederhana (tanpa JavaScript).
const PESAN = {
  batal: 'Login dibatalkan.',
  ulang: 'Sesi login kedaluwarsa. Silakan coba lagi.',
  google: 'Login Google gagal. Silakan coba lagi.',
  tidakterdaftar: 'Email Anda belum terdaftar. Hubungi admin untuk didaftarkan.',
  keluar: 'Anda sudah keluar.'
};

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function render(kode) {
  const pesan = PESAN[kode] ? `<p class="msg">${esc(PESAN[kode])}</p>` : '';
  return `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Masuk · Dasboard Setulus Signature</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#f6f3ee;color:#2b2622}
.card{background:#fff;padding:32px 28px;border-radius:14px;box-shadow:0 6px 24px rgba(0,0,0,.08);max-width:340px;width:calc(100% - 48px);text-align:center}
h1{font-size:20px;margin:0 0 6px}p{color:#6b625a;font-size:14px;margin:0 0 20px}
.msg{background:#fdf1e7;color:#8a4b14;padding:10px;border-radius:8px}
a.btn{display:block;padding:12px 16px;border-radius:10px;background:#2b2622;color:#fff;text-decoration:none;font-weight:600}
a.btn:focus,a.btn:hover{background:#4a4038}
</style></head>
<body><main class="card">
<h1>Dasboard Setulus Signature</h1>
<p>Masuk dengan akun Google kantor Anda.</p>
${pesan}
<a class="btn" href="/auth/google">Masuk dengan Google</a>
</main></body></html>`;
}

module.exports = { render };
