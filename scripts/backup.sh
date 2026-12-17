#!/usr/bin/env bash
# Cadangan harian basis data dasbor.
# Dipasang lewat cron (lihat docs/PANDUAN-INSTALASI.md), berjalan sebagai pengguna "dasbor".
#   DB_PATH   berkas basis data (bawaan /var/lib/dasbor/dasbor.db)
#   BACKUP_DIR folder cadangan (bawaan /var/lib/dasbor/backup)
#   SIMPAN_HARI lama cadangan disimpan (bawaan 30)
set -euo pipefail
DB_PATH="${DB_PATH:-/var/lib/dasbor/dasbor.db}"
BACKUP_DIR="${BACKUP_DIR:-/var/lib/dasbor/backup}"
SIMPAN_HARI="${SIMPAN_HARI:-30}"

mkdir -p "$BACKUP_DIR"
STAMP="$(TZ=Asia/Jakarta date +%Y-%m-%d_%H%M)"
OUT="$BACKUP_DIR/dasbor-$STAMP.db"

# .backup aman dijalankan saat aplikasi hidup.
sqlite3 "$DB_PATH" ".backup '$OUT'"
# Pastikan cadangan tidak rusak.
if [ "$(sqlite3 "$OUT" 'PRAGMA integrity_check;')" != "ok" ]; then
  echo "Cadangan rusak: $OUT" >&2
  exit 1
fi
gzip -f "$OUT"
find "$BACKUP_DIR" -name 'dasbor-*.db.gz' -mtime +"$SIMPAN_HARI" -delete
echo "Cadangan dibuat: $OUT.gz"
