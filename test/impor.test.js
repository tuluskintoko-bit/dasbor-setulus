'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCsv, makeDateParser, parseAngka } = require('../scripts/impor-csv');

test('CSV dengan kutip, koma, dan baris baru', () => {
  const rows = parseCsv('\uFEFFa,b,c\r\n"x, y","baris\nbaru","kutip ""dalam"""\n\n1,2,3\n');
  assert.deepEqual(rows, [['a', 'b', 'c'], ['x, y', 'baris\nbaru', 'kutip "dalam"'], ['1', '2', '3']]);
});

test('Periode yang terbaca sebagai tanggal dipaksa jadi YYYY-MM', () => {
  const pd = makeDateParser(false);
  const per = s => { const x = pd(s); return `${x.y}-${String(x.m).padStart(2, '0')}`; };
  assert.equal(per('2026-11'), '2026-11');
  assert.equal(per('2026-11-01'), '2026-11');
  assert.equal(per('1/11/2026'), '2026-11');
  assert.equal(per('11/2026'), '2026-11');
  assert.equal(per('Nov 2026'), '2026-11');
  assert.equal(per('November 2026'), '2026-11');
  assert.equal(per('1 Des 2026'), '2026-12');
  const us = makeDateParser(true)('11/1/2026 9:05:00');
  assert.deepEqual(us, { y: 2026, m: 11, d: 1, hh: 9, mm: 5 });
});

test('Angka format Indonesia dan internasional', () => {
  assert.equal(parseAngka('1.500.000'), 1500000);
  assert.equal(parseAngka('Rp 1.500.000,50'), 1500000.5);
  assert.equal(parseAngka('1,500,000.50'), 1500000.5);
  assert.equal(parseAngka('2,5'), 2.5);
  assert.equal(parseAngka('150'), 150);
  assert.equal(parseAngka(''), 0);
});
