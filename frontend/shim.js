// Pengganti google.script.run untuk server sendiri (VPS).
// Pasang SEBELUM script utama di index.html:  <script src="/shim.js"></script>
// Pemakaian di halaman tidak berubah:
//   google.script.run.withSuccessHandler(ok).withFailureHandler(err).getData("2026-12")
// Setiap panggilan menjadi:  POST /api/rpc/<namaFungsi>  body {"args":[...]}  ->  {"result":...} atau {"error":"pesan"}
(function () {
  function make(ok, fail) {
    return new Proxy({}, {
      get: function (_, fn) {
        if (fn === 'withSuccessHandler') return function (f) { return make(f, fail); };
        if (fn === 'withFailureHandler') return function (f) { return make(ok, f); };
        return function () {
          var args = Array.prototype.slice.call(arguments);
          fetch('/api/rpc/' + fn, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'dasbor' },
            body: JSON.stringify({ args: args })
          }).then(function (r) {
            return r.json().catch(function () { return { error: 'Respon server tidak valid' }; })
              .then(function (j) {
                if (r.status === 401) { location.href = '/login'; return new Promise(function () {}); }
                if (!r.ok || j.error) throw new Error(j.error || ('HTTP ' + r.status));
                return j.result;
              });
          }).then(function (v) { if (ok) ok(v); })
            .catch(function (e) { if (fail) fail(e); else console.error(e); });
        };
      }
    });
  }
  window.google = { script: { run: make(null, null) } };
})();
