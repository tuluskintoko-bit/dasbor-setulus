'use strict';
// Waktu selalu dalam zona Asia/Jakarta, seperti versi Apps Script.
const TZ = 'Asia/Jakarta';

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

function parts(d) {
  const o = {};
  for (const p of fmt.formatToParts(d)) o[p.type] = p.value;
  return o;
}

// 'YYYY-MM-DD HH:mm'
function stamp(d = new Date()) {
  const p = parts(d);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

// 'YYYY-MM-DD'
function tanggal(d = new Date()) {
  const p = parts(d);
  return `${p.year}-${p.month}-${p.day}`;
}

module.exports = { TZ, stamp, tanggal };
