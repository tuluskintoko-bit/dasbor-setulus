'use strict';
// Katalog jabatan dan laporan, disalin dari konstanta RAW di frontend/index.html.
// Server memakai katalog ini untuk memvalidasi saveStatus (laporan harus milik jabatan itu).
// Bila RAW di halaman diubah, ubah juga di sini: tes test/katalog.test.js memastikan keduanya sama.
// Format per baris: Divisi|Jabatan|tgl laporan bulanan|jam closing|Laporan@Tenggat;Laporan@Tenggat;...
const RAW = `HR|Staff HR|5|16.55|Rekrutmen@100% saat ada rekrutmen;Kontrak kerja@100% saat ada kontrak;Payroll@Sabtu, akhir bulan 30/31;Jadwal piket@Maks tgl 25;Checklist piket & buku sholat@Sabtu;Rekap KPI & evaluasi kinerja@Maks 30/31;Bonus & insentif@Maks tgl 10 bln berikutnya;Kegiatan perusahaan@100% setelah kegiatan;Exit interview@Saat ada;Struktur org & kebutuhan SDM@Sesuai rencana;Career path & training@Sesuai jadwal;Coaching@4 laporan/bulan;Arsip dokumen, job desc, peraturan@31 Des;System development@Minggu ke-2 Des
Finance|Staff Accounting|8|16.55|Perubahan stok@Harian 100%;Profit penjualan & omset@Harian;Pengeluaran perusahaan@Harian;Harga produk@H-3 launching;Breakdown target omset & budget iklan@Maks tgl 25;Sinkron persediaan kain & baju@H+1;Arsip nota@Tgl 1;Laba/rugi, neraca, arus kas@Tgl 3;Iklan marketplace@Setiap Senin;Aset@Tgl 3;Laporan pajak@Tgl 5;Invoice retur reject@Saat ada
Marketing|SPV Digital Sales & Marketing|2|16.55|Business strategy@Minggu ke-4 Nov;Kalender launching & target@Maks tgl 20;Review campaign & performance review@Tgl 2;Rata-rata KPI tim@Tgl 2;Meeting bulanan tim@Tgl 25;SOP, KPI & system dev@Minggu ke-4 Nov
Marketing|Affiliate & Partnership|2|16.55|Strategi & target@Tgl 15;Gathering affiliator@H+1 minggu setelah event;Database affiliator@Tgl 20;Performa affiliate@Tgl 2;Campaign affiliator & database KOL@Tgl 25
Marketing|Admin E-Commerce|2|16.55|Checklist upload & posting@Harian maks 12.00;Monitoring performa produk@Sabtu;Report evaluasi konten@Jumat maks 12.00;Performa campaign toko@30/31
Marketing|Customer Service|2|16.55|Dashboard rating toko MP@Respon ≤5 menit;Daily reporting@Harian;Follow up customer@Min 10/hari;Retargeting customer@Berkala
Marketing|Content Planner|2|16.55|Content plan model@Min 12/Sabtu;Content plan talent@Min 18/Sabtu;Content plan threads@Min 2/minggu;Content plan visual@Min 20/bulan;Referensi pose & properti@H-1 photoshoot;Report evaluasi konten@30/31
Marketing|Photo & Videographer|2|16.55|Plan produksi@H-1 photoshoot;Hasil foto & video@Tgl 1 (min 99 konten);Foto defect@Maks tgl 25;Monitoring & evaluasi konten@Maks tgl 2
Marketing|Graphic Designer|2|16.55|Hasil editing@Maks H+3 photoshoot;Hasil design@Sesuai target/bulan;Report konten visual@Setiap Senin;Top 10 reseller@Tgl 1
Marketing|Host Live Malam|2|22.55|Checklist live@18.30-19.00;SO & hasil live@22.00-23.00
Marketing|Host Live Siang|2|17.25|Checklist live@13.00-13.30;Update report konten plan & hasil live@16.30-17.30
Marketing|Talent & Host Live|2|14.55|Checklist@06.30-07.00;Update konten plan, SO & hasil live@10.00-15.00
Operasional|SPV Operasional|9|16.55|Kebutuhan bahan produksi@Tgl 15;Produksi & biaya operasional@30/31;Database vendor@30/31;Warehouse monitoring@Tgl 2;Pencatatan stock@Tgl 4;Monitoring & komplain MP@Tgl 3;People development@Tgl 7;Rata-rata KPI tim@Maks tgl 2 (target 85%);System development@Minggu ke-4 Nov
Operasional|Admin Produksi|2|16.55|Checklist & jobdesk produksi@Harian;Database kain & pembelian@100%;Pendataan produk@Harian;Data produk reject@Setiap Rabu
Operasional|Gudang Tacker|2|16.55|Proses orderan@150-300 resi/hari;Status orderan@19.00;Stock akhir harian@16.30-16.55;Stok opname@H+1 SO;Data defect@Tgl 15;Titip jual@Tgl 1
Operasional|Gudang Input|2|16.55|Foto & input orderan@150-300 resi/hari;Data retur@100%;Status orderan@19.00;Stok opname@H+1 SO
Operasional|Gudang Packing 1|2|16.55|Checklist area kerja@09.00-10.00;Jumlah paket@15.00;Status orderan@19.00;Stok opname@H+1 SO
Operasional|Gudang Packing 2|2|16.55|Checklist area kerja@09.00-10.00;Jumlah paket@15.00;Status paket@19.00;Stok opname@H+1 SO
Operasional|Admin Online BTC (Upload)|2|15.55|Penerimaan barang@Harian;Database affiliate & reseller@Min 5-10 baru/hari;Cashback reseller@30/31;Barang reject@Sabtu;Stok opname@H+1 SO
Operasional|Admin Online BTC (Keep)|2|15.55|Penerimaan barang & keep harian@Harian;Cashback reseller@30/31;Transaksi harian@16.00;Produk restock@15.30;Stok opname@H+1 SO`;

// Sama seperti halaman: setiap jabatan juga punya Checklist, Closing harian, Laporan bulanan.
const EXTRA = ['Checklist', 'Closing harian', 'Laporan bulanan'];

const JABATAN = RAW.split('\n').map(l => {
  const [d, n, , , r] = l.split('|');
  return { divisi: d, jabatan: n, laporan: r.split(';').map(x => x.split('@')[0]).concat(EXTRA) };
});

const DIVISI = ['HR', 'Finance', 'Marketing', 'Operasional'];

function cariJabatan(divisi, jabatan) {
  return JABATAN.find(j => j.divisi === divisi && j.jabatan === jabatan) || null;
}

module.exports = { RAW, JABATAN, DIVISI, cariJabatan };
