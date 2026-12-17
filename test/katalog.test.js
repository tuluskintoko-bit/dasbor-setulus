'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { RAW } = require('../src/katalog');

test('katalog server sama dengan RAW di frontend/index.html', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'index.html'), 'utf8');
  const m = html.match(/const RAW=`([\s\S]*?)`;/);
  assert.ok(m, 'RAW ditemukan di index.html');
  assert.equal(RAW, m[1], 'Perbarui src/katalog.js bila RAW di halaman berubah');
});
