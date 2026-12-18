/* ==========================================================
   Indonesia Earthquake Analytics — app.js
   Alur: ambil data USGS -> validasi -> agregasi -> KPI, chart,
   rekaman seismik, tabel, insight -> perbarui saat filter berubah.
   Semua komponen memakai satu dataset terfilter yang sama.
   ========================================================== */
'use strict';

/* ---------- Konfigurasi ---------- */
const CONFIG = {
  endpoint: 'https://earthquake.usgs.gov/fdsnws/event/1/query',
  hari: 365,
  bbox: { minlatitude: -11.5, maxlatitude: 6.5, minlongitude: 94.5, maxlongitude: 141.5 },
  limit: 20000,
  minValid: 10,
  urlUsgs: 'https://earthquake.usgs.gov/',
};

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const WARNA = {
  tulang: '#ece6d6', redup: '#a8a498', tinta: '#0c1021', panel: '#121830',
  garis: 'rgba(236, 230, 214, 0.12)', bara: '#ff6a3d', belerang: '#f1cf6b', lumut: '#86b9a6', batu: '#6b7597',
};

// Kelas magnitudo (batas bawah termasuk, batas atas tidak). Katalog USGS di wilayah ini paling lengkap
// untuk gempa M 4 ke atas, sehingga kelasnya dimulai dari ambang tersebut. Warna naik seperti panas.
const KATEGORI = [
  { label: 'Di bawah 4,0',   min: -Infinity, max: 4,        warna: WARNA.batu },
  { label: '4,0 – 4,9',      min: 4,         max: 5,        warna: WARNA.lumut },
  { label: '5,0 – 5,9',      min: 5,         max: 6,        warna: WARNA.belerang },
  { label: '6,0 atau lebih', min: 6,         max: Infinity, warna: WARNA.bara },
];

// Lapisan kedalaman (km), mengikuti klasifikasi umum gempa dangkal/menengah/dalam
const LAPISAN = [
  { id: 'dangkal',  label: 'dangkal',  min: -Infinity, max: 70 },
  { id: 'menengah', label: 'menengah', min: 70,        max: 300 },
  { id: 'dalam',    label: 'dalam',    min: 300,       max: Infinity },
];

const kurangiGerak = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Elemen DOM ---------- */
const $ = (id) => document.getElementById(id);
const el = {
  status: $('status'), statusTeks: $('status-teks'), btnUlang: $('btn-ulang'),
  hPra: $('h-pra'), hAngka: $('h-angka'), hPasca: $('h-pasca'),
  slider: $('slider-mag'), nilaiMag: $('nilai-mag'), hist: $('hist'), histMin: $('hist-min'), histMax: $('hist-max'),
  lapis: Array.from(document.querySelectorAll('.lapis input')),
  legend: $('toggle-legend'), reset: $('btn-reset'), csv: $('btn-csv'),
  kpiTotal: $('kpi-total'), kpiMaks: $('kpi-maks'), kpiMaksKet: $('kpi-maks-ket'),
  kpiRata: $('kpi-rata'), kpiDalam: $('kpi-dalam'), kpiKuat: $('kpi-kuat'), kpiDangkal: $('kpi-dangkal'),
  insightBar: $('insight-bar'), insightLine: $('insight-line'), insightDoughnut: $('insight-doughnut'),
  insightScatter: $('insight-scatter'), insightPeta: $('insight-peta'), insightLokasi: $('insight-lokasi'),
  tbody: $('tbody-kuat'), footerMeta: $('footer-meta'),
  rekam: $('rekam'), canvasRekam: $('canvas-rekam'), tip: $('rekam-tip'),
};

/* ---------- State ---------- */
let semuaData = [];      // seluruh record valid, urut waktu naik
let jendela = null;      // { mulai, akhir } dalam ms
let daftarBulan = [];    // sumbu X bulanan, dihitung dari seluruh data
let charts = {};         // instance Chart.js (dibuat sekali, lalu diperbarui)
let batasSlider = { lo: 0, hi: 1 };
let terfilterNaik = [];  // gempa lolos filter, urut waktu (untuk tooltip rekaman)
let magMaks = 1;         // magnitudo terbesar seluruh data, skala tinggi garis rekaman
let progresRekam = 1;    // 0..1, dipakai animasi penggambaran awal

/* ---------- Utilitas ---------- */
function fmt(angka, desimal = 0) {
  return Number(angka).toLocaleString('id-ID', { minimumFractionDigits: desimal, maximumFractionDigits: desimal });
}
const adalahAngka = (v) => typeof v === 'number' && Number.isFinite(v);

function kunciBulan(ms) {
  const d = new Date(ms);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}
const labelBulan = (kunci) => `${BULAN[kunci % 12]} ${Math.floor(kunci / 12)}`;

function fmtTanggal(ms) {
  const d = new Date(ms);
  return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
function fmtWaktu(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${fmtTanggal(ms)}, ${p(d.getUTCHours())}.${p(d.getUTCMinutes())}`;
}

function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
function warnaMag(m, alpha = 1) {
  const k = KATEGORI.find((x) => m >= x.min && m < x.max) || KATEGORI[0];
  return alpha === 1 ? k.warna : rgba(k.warna, alpha);
}

// Nama lokasi: buang jarak dan arah ("52 km SSW of Bengkulu, Indonesia" -> "Bengkulu")
function namaLokasi(tempat) {
  return tempat.replace(/^\d+(\.\d+)?\s*km\s+[NSEW]{1,3}\s+of\s+/i, '').replace(/,\s*Indonesia$/i, '').trim();
}

// Kotak koordinat ikut memuat wilayah negara tetangga, jadi gempa disaring lewat label lokasi USGS.
// Label mengikuti kota terdekat, bukan batas negara. Label laut yang seluruhnya berada di perairan
// Indonesia (mis. "Banda Sea") ikut dihitung; laut yang dibagi dengan negara lain (Arafura, Timor,
// Celebes) tidak, karena dari labelnya saja tidak bisa dipastikan masuk wilayah mana.
const LAUT_INDONESIA = /^(Banda|Molucca|Flores|Java|Savu|Bali|Seram|Ceram|Halmahera) Sea$/i;
const diIndonesia = (tempat) => {
  const t = (tempat || '').trim();
  return /,\s*Indonesia$/i.test(t) || LAUT_INDONESIA.test(t);
};

function kelasLapisan(km) {
  if (km === null) return null;
  const l = LAPISAN.find((x) => km >= x.min && km < x.max);
  return l ? l.id : null;
}

function fmtLintang(v) { return v === 0 ? '0°' : `${Math.abs(v)}° ${v < 0 ? 'LS' : 'LU'}`; }

function pearson(x, y) {
  const n = x.length;
  if (n < 3) return null;
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  if (sxx === 0 || syy === 0) return null;
  return sxy / Math.sqrt(sxx * syy);
}

/* ---------- Status ---------- */
function setStatus(jenis, teks, tampilUlang = false) {
  el.status.className = `status ${jenis}`;
  el.statusTeks.textContent = teks;
  el.btnUlang.hidden = !tampilUlang;
}

/* ---------- Pengambilan dan pembersihan data ---------- */
async function ambilData() {
  const sekarang = new Date();
  const mulai = new Date(sekarang.getTime() - CONFIG.hari * 86400000);
  const params = new URLSearchParams({
    format: 'geojson',
    starttime: mulai.toISOString(),
    endtime: sekarang.toISOString(),
    orderby: 'time',
    limit: String(CONFIG.limit),
    ...CONFIG.bbox,
  });

  let res;
  try {
    res = await fetch(`${CONFIG.endpoint}?${params}`);
  } catch (e) {
    throw new Error('Tidak dapat terhubung ke USGS. Periksa koneksi internet, lalu coba lagi.');
  }
  if (!res.ok) {
    const detail = (await res.text()).replace(/\s+/g, ' ').slice(0, 160);
    throw new Error(`USGS menolak permintaan (kode ${res.status}). ${detail}`);
  }
  const json = await res.json();
  if (!json || !Array.isArray(json.features)) throw new Error('Format respons USGS tidak dikenali.');
  return { fitur: json.features, waktuAmbil: sekarang, mulai };
}

function bersihkan(fitur) {
  const sudahAda = new Set();
  const hasil = [];
  let duplikat = 0, tidakValid = 0, luarWilayah = 0;

  for (const f of fitur) {
    const p = f.properties || {};
    const c = (f.geometry && f.geometry.coordinates) || [];

    // Wajib: id unik, waktu valid, magnitudo valid, koordinat valid. Tidak ada nilai pengganti.
    if (f.id == null || !adalahAngka(p.time) || !adalahAngka(p.mag) || !adalahAngka(c[0]) || !adalahAngka(c[1])) {
      tidakValid++; continue;
    }
    if (sudahAda.has(f.id)) { duplikat++; continue; }
    sudahAda.add(f.id);
    if (!diIndonesia(p.place)) { luarWilayah++; continue; }

    hasil.push({
      id: f.id,
      waktu: p.time,
      mag: p.mag,
      lon: c[0],
      lat: c[1],
      kedalaman: adalahAngka(c[2]) ? c[2] : null, // kedalaman kosong hanya dilewati di analisis kedalaman
      tempat: p.place,
      url: typeof p.url === 'string' && p.url.startsWith(CONFIG.urlUsgs) ? p.url : null,
      ok: true,
    });
  }
  hasil.sort((a, b) => a.waktu - b.waktu);
  return { hasil, duplikat, tidakValid, luarWilayah };
}

/* ---------- Filter ---------- */
function bacaFilter() {
  const v = Number(el.slider.value);
  const semua = v <= Number(el.slider.min);
  const lapisan = new Set(el.lapis.filter((i) => i.checked).map((i) => i.value));
  return { min: semua ? -Infinity : v, nilai: v, semua, lapisan };
}

function lolosLapisan(d, f) {
  const k = kelasLapisan(d.kedalaman);
  if (k === null) return f.lapisan.size === LAPISAN.length; // kedalaman kosong hanya ikut jika semua lapisan aktif
  return f.lapisan.has(k);
}
const lolos = (d, f) => d.mag >= f.min && lolosLapisan(d, f);
const filterAktif = (f) => !f.semua || f.lapisan.size !== LAPISAN.length;

function teksFilter(f) {
  const bagian = [];
  if (!f.semua) bagian.push(`magnitudo M ≥ ${fmt(f.nilai, 1)}`);
  if (f.lapisan.size !== LAPISAN.length) {
    const nama = LAPISAN.filter((l) => f.lapisan.has(l.id)).map((l) => l.label).join(', ');
    bagian.push(nama ? `kedalaman ${nama}` : 'tanpa lapisan kedalaman');
  }
  return bagian.join(' dan ');
}

/* ---------- Agregasi ---------- */
function hitungDaftarBulan() {
  let awal = Infinity, akhir = -Infinity;
  for (const d of semuaData) {
    const k = kunciBulan(d.waktu);
    if (k < awal) awal = k;
    if (k > akhir) akhir = k;
  }
  daftarBulan = [];
  for (let k = awal; k <= akhir; k++) daftarBulan.push({ kunci: k, label: labelBulan(k) });
}

function agregasiBulanan(data) {
  const awal = daftarBulan[0].kunci;
  const n = daftarBulan.map(() => 0);
  const jumlah = daftarBulan.map(() => 0);
  for (const d of data) {
    const i = kunciBulan(d.waktu) - awal;
    n[i] += 1;
    jumlah[i] += d.mag;
  }
  return daftarBulan.map((b, i) => ({ label: b.label, n: n[i], rata: n[i] ? jumlah[i] / n[i] : null }));
}

function hitungKategori(data) {
  const jumlah = KATEGORI.map(() => 0);
  for (const d of data) {
    const i = KATEGORI.findIndex((k) => d.mag >= k.min && d.mag < k.max);
    if (i >= 0) jumlah[i] += 1;
  }
  return jumlah;
}

function hitungKPI(data) {
  if (!data.length) return null;
  let kuat = null, jml = 0, jmlDalam = 0, nDalam = 0, nDangkal = 0, kuatN = 0;
  for (const d of data) {
    if (!kuat || d.mag >= kuat.mag) kuat = d; // magnitudo sama: ambil yang terbaru, seperti urutan tabel
    jml += d.mag;
    if (d.mag >= 5) kuatN++;
    if (d.kedalaman !== null) {
      jmlDalam += d.kedalaman; nDalam++;
      if (d.kedalaman < 70) nDangkal++;
    }
  }
  return {
    total: data.length,
    kuat,
    rata: jml / data.length,
    dalam: nDalam ? jmlDalam / nDalam : null,
    jumlahKuat: kuatN,
    persenDangkal: nDalam ? (nDangkal / nDalam) * 100 : null,
  };
}

function hitungLokasi(data) {
  const peta = new Map();
  for (const d of data) {
    const n = namaLokasi(d.tempat);
    peta.set(n, (peta.get(n) || 0) + 1);
  }
  return Array.from(peta.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8);
}

/* ---------- Angka dengan animasi count-up ---------- */
function animasiAngka(elemen, nilai, desimal, satuan = '') {
  cancelAnimationFrame(elemen._raf);
  if (nilai === null) { elemen.textContent = 'N/A'; elemen._nilai = null; return; }
  const dari = adalahAngka(elemen._nilai) ? elemen._nilai : 0;
  elemen._nilai = nilai;
  if (kurangiGerak || dari === nilai) { elemen.textContent = fmt(nilai, desimal) + satuan; return; }
  const mulai = performance.now();
  const durasi = 700;
  const langkah = (t) => {
    const p = Math.min((t - mulai) / durasi, 1);
    const halus = 1 - Math.pow(1 - p, 3);
    elemen.textContent = fmt(dari + (nilai - dari) * halus, desimal) + satuan;
    if (p < 1) elemen._raf = requestAnimationFrame(langkah);
  };
  elemen._raf = requestAnimationFrame(langkah);
}

function perbaruiKPI(kpi) {
  animasiAngka(el.kpiTotal, kpi ? kpi.total : null, 0);
  animasiAngka(el.kpiMaks, kpi ? kpi.kuat.mag : null, 1);
  animasiAngka(el.kpiRata, kpi ? kpi.rata : null, 2);
  animasiAngka(el.kpiDalam, kpi ? kpi.dalam : null, 1);
  animasiAngka(el.kpiKuat, kpi ? kpi.jumlahKuat : null, 0);
  animasiAngka(el.kpiDangkal, kpi ? kpi.persenDangkal : null, 1, '%');
  el.kpiMaksKet.textContent = kpi
    ? `${namaLokasi(kpi.kuat.tempat)} · ${fmtTanggal(kpi.kuat.waktu)}`
    : 'tidak ada data pada filter ini';
}

function perbaruiHero(kpi, f) {
  const ket = teksFilter(f);
  if (!kpi) {
    cancelAnimationFrame(el.hAngka._raf);
    el.hAngka._nilai = null;
    el.hPra.textContent = 'Tidak ada gempa yang cocok dengan filter ini.';
    el.hAngka.textContent = '';
    el.hPasca.textContent = '';
    return;
  }
  el.hPra.textContent = `Dalam ${CONFIG.hari} hari terakhir, `;
  animasiAngka(el.hAngka, kpi.total, 0);
  el.hPasca.textContent = ` gempa${ket ? ' dengan ' + ket : ''} terekam di Indonesia.`;
}

/* ---------- Insight otomatis ---------- */
const KOSONG = 'Tidak ada gempa yang memenuhi filter ini.';

function insightFrekuensi(bulanan, total) {
  if (!total) return KOSONG;
  const puncak = bulanan.reduce((a, b) => (b.n > a.n ? b : a));
  return `Kejadian terbanyak tercatat pada ${puncak.label}: ${fmt(puncak.n)} gempa `
    + `(${fmt((puncak.n / total) * 100, 1)}% dari ${fmt(total)} kejadian). `
    + 'Bulan pertama dan terakhir bisa tidak penuh karena jendela 365 hari.';
}

function insightRata(bulanan) {
  const ada = bulanan.filter((b) => b.rata !== null);
  if (!ada.length) return KOSONG;
  if (ada.length < 2) return `Hanya ${ada[0].label} yang memiliki data: rata-rata M ${fmt(ada[0].rata, 2)}.`;
  const tinggi = ada.reduce((a, b) => (b.rata > a.rata ? b : a));
  const rendah = ada.reduce((a, b) => (b.rata < a.rata ? b : a));
  return `Rata-rata tertinggi pada ${tinggi.label} (M ${fmt(tinggi.rata, 2)}), `
    + `terendah pada ${rendah.label} (M ${fmt(rendah.rata, 2)}). `
    + 'Bulan dengan sedikit kejadian lebih mudah berfluktuasi.';
}

function insightKategori(jumlah, total) {
  if (!total) return KOSONG;
  const iTop = jumlah.indexOf(Math.max(...jumlah));
  const kuat = jumlah[2] + jumlah[3];
  return `Kelas ${KATEGORI[iTop].label} paling dominan: ${fmt(jumlah[iTop])} kejadian `
    + `(${fmt((jumlah[iTop] / total) * 100, 1)}%). `
    + `Gempa magnitudo 5,0 atau lebih berjumlah ${fmt(kuat)} (${fmt((kuat / total) * 100, 1)}%).`;
}

function insightScatter(titik) {
  if (titik.length < 3) return 'Data belum cukup untuk melihat pola magnitudo dan kedalaman.';
  const r = pearson(titik.map((t) => t.x), titik.map((t) => t.y));
  if (r === null) return 'Magnitudo atau kedalaman tidak bervariasi, sehingga pola tidak dapat dihitung.';
  const k = Math.abs(r);
  const kekuatan = k < 0.1 ? 'sangat lemah' : k < 0.3 ? 'lemah' : k < 0.5 ? 'sedang' : 'kuat';
  const rTampil = k < 0.005 ? 0 : r;
  const arah = k < 0.005 ? 'mendekati nol' : (r > 0 ? 'positif' : 'negatif');
  return `Korelasi magnitudo dan kedalaman ${kekuatan} (r = ${fmt(rTampil, 2)}, ${arah}) `
    + `dari ${fmt(titik.length)} gempa. Ini asosiasi visual, bukan bukti sebab-akibat.`;
}

function insightPeta(data) {
  if (!data.length) return KOSONG;
  const sel = new Map();
  for (const d of data) {
    const a = Math.floor(d.lat / 5) * 5, b = Math.floor(d.lon / 5) * 5;
    const kunci = `${a}|${b}`;
    sel.set(kunci, (sel.get(kunci) || 0) + 1);
  }
  const [kunci, n] = Array.from(sel.entries()).sort((x, y) => y[1] - x[1])[0];
  const [a, b] = kunci.split('|').map(Number);
  return `Episenter paling padat ada pada lintang ${fmtLintang(a)} sampai ${fmtLintang(a + 5)} `
    + `dan bujur ${b}° sampai ${b + 5}° BT: ${fmt(n)} gempa (${fmt((n / data.length) * 100, 1)}%). `
    + 'Peta ini menampilkan posisi mentah, bukan batas wilayah.';
}

function insightLokasi(top, total) {
  if (!total || !top.length) return KOSONG;
  const [nama, n] = top[0];
  return `${nama} adalah lokasi terdekat dengan gempa terbanyak: ${fmt(n)} kejadian `
    + `(${fmt((n / total) * 100, 1)}%). Lokasi mengikuti kota terdekat pada deskripsi USGS, bukan pusat gempa.`;
}

/* ---------- Histogram dan slider magnitudo ---------- */
function siapkanSlider() {
  let min = Infinity, max = -Infinity;
  for (const d of semuaData) { if (d.mag < min) min = d.mag; if (d.mag > max) max = d.mag; }
  let lo = Math.floor(min), hi = Math.ceil(max);
  if (hi <= lo) hi = lo + 1;
  batasSlider = { lo, hi };
  el.slider.min = String(lo);
  el.slider.max = String(hi - 0.5);
  el.slider.step = '0.5';
  el.slider.value = String(lo);
  el.histMin.textContent = `M ${fmt(lo)}`;
  el.histMax.textContent = `M ${fmt(hi)}`;
  el.hist.innerHTML = '';
  const nBin = (hi - lo) * 2;
  // Rentang slider adalah [lo, hi - 0.5], sehingga berhenti di batas kiri bin terakhir
  el.slider.style.setProperty('--rentang', `${((nBin - 1) / nBin) * 100}%`);
  for (let i = 0; i < nBin; i++) el.hist.appendChild(document.createElement('span'));
}

function gambarHist(f) {
  const { lo, hi } = batasSlider;
  const nBin = (hi - lo) * 2;
  const bin = new Array(nBin).fill(0);
  for (const d of semuaData) {
    if (!lolosLapisan(d, f)) continue;
    bin[Math.min(nBin - 1, Math.floor((d.mag - lo) * 2))] += 1;
  }
  const maks = Math.max(1, ...bin);
  Array.from(el.hist.children).forEach((s, i) => {
    const tengah = lo + i / 2 + 0.25;
    s.style.height = bin[i] ? `${Math.max(6, Math.sqrt(bin[i] / maks) * 100)}%` : '2px';
    s.style.background = warnaMag(tengah);
    s.classList.toggle('mati', !f.semua && lo + (i + 1) / 2 <= f.nilai);
  });
}

/* ---------- Rekaman seismik (canvas) ---------- */
function gambarRekam() {
  const c = el.canvasRekam;
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth, h = c.clientHeight;
  if (!w || !h || !jendela) return;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
  }
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);

  const bawah = 20;                       // ruang label bulan
  const tengah = (h - bawah) / 2;
  const maksTinggi = tengah - 6;
  const rentang = jendela.akhir - jendela.mulai;
  const xDari = (ms) => ((ms - jendela.mulai) / rentang) * w;

  // garis dasar
  g.strokeStyle = 'rgba(236, 230, 214, 0.3)';
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(0, tengah + 0.5); g.lineTo(w, tengah + 0.5); g.stroke();

  // label bulan
  g.font = '11px "Hanken Grotesk", system-ui, sans-serif';
  g.fillStyle = WARNA.redup;
  g.textBaseline = 'alphabetic';
  const lompat = w < 520 ? 2 : 1;
  let urut = 0;
  for (let k = kunciBulan(jendela.mulai); k <= kunciBulan(jendela.akhir); k++, urut++) {
    const t = Date.UTC(Math.floor(k / 12), k % 12, 1);
    if (t < jendela.mulai || urut % lompat) continue;
    const x = xDari(t);
    const teks = k % 12 === 0 ? `${BULAN[0]} ${Math.floor(k / 12)}` : BULAN[k % 12];
    g.fillRect(Math.round(x), h - bawah + 2, 1, 5);
    if (x + 4 + g.measureText(teks).width <= w) g.fillText(teks, x + 4, h - 4);
  }

  // garis gempa: redup (tersaring) -> kelas kecil -> kelas besar
  const batasX = w * progresRekam;
  const tinggi = (m) => Math.max(1.5, (Math.max(m, 0) / magMaks) * maksTinggi);
  const lewat = (kls) => {
    for (const d of semuaData) {
      const x = xDari(d.waktu);
      if (x > batasX) break;
      if (kls(d)) {
        const t = tinggi(d.mag);
        g.fillRect(Math.round(x), tengah - t, d.mag >= 5 ? 2 : 1, t * 2);
      }
    }
  };
  g.fillStyle = 'rgba(236, 230, 214, 0.10)'; lewat((d) => !d.ok);
  for (const k of KATEGORI) {
    g.fillStyle = k.warna;
    lewat((d) => d.ok && d.mag >= k.min && d.mag < k.max);
  }
}

function animasiRekam() {
  if (kurangiGerak) { progresRekam = 1; gambarRekam(); return; }
  const mulai = performance.now();
  const durasi = 1800;
  const langkah = (t) => {
    const p = Math.min((t - mulai) / durasi, 1);
    progresRekam = 1 - Math.pow(1 - p, 2.2);
    gambarRekam();
    if (p < 1) requestAnimationFrame(langkah);
  };
  progresRekam = 0;
  requestAnimationFrame(langkah);
}

function pasangTooltipRekam() {
  const c = el.canvasRekam, tip = el.tip;
  const sembunyi = () => { tip.hidden = true; };
  c.addEventListener('pointerleave', sembunyi);
  c.addEventListener('pointermove', (e) => {
    if (!jendela || !terfilterNaik.length || progresRekam < 1) return sembunyi();
    const rect = c.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const ms = jendela.mulai + (x / rect.width) * (jendela.akhir - jendela.mulai);
    // pencarian biner: gempa terdekat dalam waktu
    let a = 0, b = terfilterNaik.length - 1;
    while (a < b) { const m = (a + b) >> 1; if (terfilterNaik[m].waktu < ms) a = m + 1; else b = m; }
    let terbaik = terfilterNaik[a];
    if (a > 0 && Math.abs(terfilterNaik[a - 1].waktu - ms) < Math.abs(terbaik.waktu - ms)) terbaik = terfilterNaik[a - 1];
    const xTerbaik = ((terbaik.waktu - jendela.mulai) / (jendela.akhir - jendela.mulai)) * rect.width;
    if (Math.abs(xTerbaik - x) > 6) return sembunyi();

    tip.replaceChildren();
    const judul = document.createElement('strong');
    judul.textContent = `M ${fmt(terbaik.mag, 1)}`;
    const baris = document.createElement('div');
    baris.textContent = `${fmtWaktu(terbaik.waktu)} UTC · ${terbaik.kedalaman === null ? 'kedalaman tidak tercatat' : fmt(terbaik.kedalaman, 0) + ' km'}`;
    const lokasi = document.createElement('div');
    lokasi.textContent = terbaik.tempat;
    tip.append(judul, baris, lokasi);
    tip.hidden = false;
    const lebar = tip.offsetWidth;
    tip.style.left = `${Math.max(0, Math.min(rect.width - lebar, xTerbaik - lebar / 2))}px`;
  });
}

/* ---------- Chart ---------- */
function siapkanDefault() {
  Chart.defaults.color = WARNA.redup;
  Chart.defaults.borderColor = WARNA.garis;
  Chart.defaults.font.family = "'Hanken Grotesk', system-ui, sans-serif";
  Chart.defaults.font.size = 12;
  Chart.defaults.animation.duration = kurangiGerak ? 0 : 800;
  const t = Chart.defaults.plugins.tooltip;
  t.backgroundColor = WARNA.tinta; t.borderColor = 'rgba(236, 230, 214, 0.4)'; t.borderWidth = 1;
  t.padding = 10; t.cornerRadius = 2; t.titleColor = WARNA.tulang; t.bodyColor = WARNA.tulang;
}

const opsiLegend = (posisi = 'top') => ({ display: el.legend.checked, position: posisi, labels: { boxWidth: 12, boxHeight: 12, color: WARNA.redup } });
const judulSumbu = (teks) => ({ display: true, text: teks, color: WARNA.redup });

function buatChart() {
  const label = daftarBulan.map((b) => b.label);
  const skalaBulan = { ticks: { maxRotation: 45, autoSkip: true, maxTicksLimit: 13 }, grid: { display: false } };

  // 1) Bar: jumlah gempa per bulan
  charts.bar = new Chart($('chart-bar'), {
    type: 'bar',
    data: { labels: label, datasets: [{ label: 'Jumlah gempa', data: [], backgroundColor: [], borderRadius: 2 }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: { x: skalaBulan, y: { beginAtZero: true, title: judulSumbu('Jumlah kejadian'), ticks: { precision: 0 } } },
      plugins: { legend: opsiLegend(), tooltip: { callbacks: { label: (c) => `${fmt(c.parsed.y)} kejadian` } } },
    },
  });

  // 2) Line: rata-rata magnitudo per bulan
  charts.line = new Chart($('chart-line'), {
    type: 'line',
    data: { labels: label, datasets: [{
      label: 'Rata-rata magnitudo', data: [], borderColor: WARNA.belerang, backgroundColor: WARNA.belerang,
      borderWidth: 2, pointRadius: 4, pointHoverRadius: 6, tension: 0.25, spanGaps: false,
    }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: { x: skalaBulan, y: { title: judulSumbu('Rata-rata magnitudo') } },
      plugins: { legend: opsiLegend(), tooltip: { callbacks: { label: (c) => {
        const b = c.chart.$bulanan[c.dataIndex];
        return `Rata-rata M ${fmt(c.parsed.y, 2)} (${fmt(b.n)} kejadian)`;
      } } } },
    },
  });

  // 3) Doughnut: distribusi kelas magnitudo
  charts.doughnut = new Chart($('chart-doughnut'), {
    type: 'doughnut',
    data: { labels: KATEGORI.map((k) => k.label), datasets: [{ data: [], backgroundColor: KATEGORI.map((k) => k.warna), borderColor: WARNA.panel, borderWidth: 3 }] },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '62%',
      plugins: { legend: opsiLegend('bottom'), tooltip: { callbacks: { label: (c) => {
        const total = c.dataset.data.reduce((a, b) => a + b, 0);
        return `${fmt(c.parsed)} kejadian (${fmt(total ? (c.parsed / total) * 100 : 0, 1)}%)`;
      } } } },
    },
  });

  // 4) Scatter: magnitudo vs kedalaman (sumbu Y dibalik: makin dalam makin ke bawah)
  charts.scatter = new Chart($('chart-scatter'), {
    type: 'scatter',
    data: { datasets: [{
      label: 'Gempa', data: [], pointRadius: 2.6, pointHoverRadius: 5, hitRadius: 6,
      pointBackgroundColor: (c) => (c.raw ? warnaMag(c.raw.x, 0.7) : WARNA.tulang), pointBorderWidth: 0,
    }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'nearest', intersect: true }, // satu tooltip = satu gempa (titik banyak yang bertumpuk)
      scales: { x: { title: judulSumbu('Magnitudo') }, y: { reverse: true, min: 0, title: judulSumbu('Kedalaman (km)') } },
      plugins: { legend: opsiLegend(), tooltip: { callbacks: {
        title: (it) => `M ${fmt(it[0].parsed.x, 1)} · ${fmt(it[0].parsed.y, 0)} km`,
        label: (c) => c.raw.tempat,
      } } },
    },
  });

  // 5) Peta episenter: bujur (X) vs lintang (Y), ukuran titik = magnitudo
  const tandaSumbu = (nilaiTik) => ({ afterBuildTicks: (s) => { s.ticks = nilaiTik.map((value) => ({ value })); } });
  charts.peta = new Chart($('chart-peta'), {
    type: 'scatter',
    data: { datasets: [{
      label: 'Episenter (ukuran = magnitudo)', data: [], pointHoverRadius: 7, hitRadius: 4, pointBorderWidth: 0,
      pointRadius: (c) => (c.raw ? Math.min(9, 1.3 + Math.max(0, c.raw.m - 1) * 0.95) : 2),
      pointBackgroundColor: (c) => (c.raw ? warnaMag(c.raw.m, 0.6) : WARNA.tulang),
    }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'nearest', intersect: true }, // satu tooltip = satu gempa
      scales: {
        x: { min: CONFIG.bbox.minlongitude, max: CONFIG.bbox.maxlongitude, ...tandaSumbu([100, 110, 120, 130, 140]),
          ticks: { callback: (v) => `${v}° BT` } },
        y: { min: -12, max: 7, ...tandaSumbu([-10, -5, 0, 5]), ticks: { callback: (v) => fmtLintang(v) } },
      },
      plugins: { legend: opsiLegend(), tooltip: { callbacks: {
        title: (it) => `M ${fmt(it[0].raw.m, 1)} · ${fmtTanggal(it[0].raw.t)}`,
        label: (c) => c.raw.tempat,
      } } },
    },
  });

  // 6) Bar horizontal: lokasi terdekat tersering
  charts.lokasi = new Chart($('chart-lokasi'), {
    type: 'bar',
    data: { labels: [], datasets: [{ label: 'Jumlah gempa', data: [], backgroundColor: WARNA.lumut, borderRadius: 2 }] },
    options: {
      indexAxis: 'y', responsive: true, maintainAspectRatio: false,
      scales: { x: { beginAtZero: true, ticks: { precision: 0 } }, y: { grid: { display: false } } },
      plugins: { legend: opsiLegend(), tooltip: { callbacks: { label: (c) => `${fmt(c.parsed.x)} kejadian` } } },
    },
  });
}

/* ---------- Tabel gempa terkuat ---------- */
function renderTabel(data) {
  el.tbody.replaceChildren();
  const top = data.slice().sort((a, b) => b.mag - a.mag || b.waktu - a.waktu).slice(0, 10);
  if (!top.length) {
    const tr = el.tbody.insertRow();
    const td = tr.insertCell();
    td.colSpan = 5;
    td.textContent = KOSONG;
    return;
  }
  for (const d of top) {
    const tr = el.tbody.insertRow();
    const m = document.createElement('span');
    m.className = 'lencana';
    m.style.background = warnaMag(d.mag);
    m.textContent = fmt(d.mag, 1);
    tr.insertCell().appendChild(m);
    tr.insertCell().textContent = fmtWaktu(d.waktu);
    tr.insertCell().textContent = d.kedalaman === null ? 'N/A' : `${fmt(d.kedalaman, 0)} km`;
    tr.insertCell().textContent = d.tempat;
    const sel = tr.insertCell();
    if (d.url) {
      const a = document.createElement('a');
      a.href = d.url; a.target = '_blank'; a.rel = 'noopener';
      a.textContent = 'Lihat di USGS';
      sel.appendChild(a);
    } else {
      sel.textContent = 'N/A';
    }
  }
}

/* ---------- Render: hitung ulang semua komponen dari satu dataset ---------- */
function render() {
  const f = bacaFilter();
  for (const d of semuaData) d.ok = d.mag >= f.min && lolosLapisan(d, f);
  const data = semuaData.filter((d) => d.ok);
  terfilterNaik = data;

  el.nilaiMag.textContent = f.semua ? 'Semua magnitudo' : `M ≥ ${fmt(f.nilai, 1)}`;
  gambarHist(f);

  const bulanan = agregasiBulanan(data);
  const kategori = hitungKategori(data);
  const kpi = hitungKPI(data);
  const lokasi = hitungLokasi(data);
  const titikScatter = data.filter((d) => d.kedalaman !== null).map((d) => ({ x: d.mag, y: d.kedalaman, tempat: d.tempat }));
  const titikPeta = data.map((d) => ({ x: d.lon, y: d.lat, m: d.mag, t: d.waktu, tempat: d.tempat }));

  perbaruiHero(kpi, f);
  perbaruiKPI(kpi);

  const puncak = bulanan.reduce((a, b) => (b.n > a ? b.n : a), 0);
  charts.bar.data.datasets[0].data = bulanan.map((b) => b.n);
  charts.bar.data.datasets[0].backgroundColor = bulanan.map((b) => (puncak > 0 && b.n === puncak ? WARNA.bara : 'rgba(236, 230, 214, 0.5)'));
  charts.line.data.datasets[0].data = bulanan.map((b) => b.rata);
  charts.line.$bulanan = bulanan;
  charts.doughnut.data.datasets[0].data = kategori;
  charts.scatter.data.datasets[0].data = titikScatter;
  charts.peta.data.datasets[0].data = titikPeta;
  charts.lokasi.data.labels = lokasi.map((x) => x[0]);
  charts.lokasi.data.datasets[0].data = lokasi.map((x) => x[1]);

  // Dataset besar: matikan animasi pada chart titik agar tetap lancar saat filter digeser
  const besar = data.length > 4000;
  [charts.scatter, charts.peta].forEach((c) => { c.options.animation = besar ? false : { duration: kurangiGerak ? 0 : 600 }; });
  Object.values(charts).forEach((c) => c.update());

  renderTabel(data);
  gambarRekam();

  el.insightBar.textContent = insightFrekuensi(bulanan, data.length);
  el.insightLine.textContent = insightRata(bulanan);
  el.insightDoughnut.textContent = insightKategori(kategori, data.length);
  el.insightScatter.textContent = insightScatter(titikScatter);
  el.insightPeta.textContent = insightPeta(data);
  el.insightLokasi.textContent = insightLokasi(lokasi, data.length);
  el.canvasRekam.setAttribute('aria-label',
    `Rekaman seismik: ${fmt(data.length)} gempa${teksFilter(f) ? ' dengan ' + teksFilter(f) : ''} dalam ${CONFIG.hari} hari terakhir.`);

  simpanHash(f);
}

/* ---------- Status filter di URL (#m=4&k=dangkal,menengah) ---------- */
function simpanHash(f) {
  const bagian = [];
  if (!f.semua) bagian.push(`m=${f.nilai}`);
  if (f.lapisan.size !== LAPISAN.length) bagian.push(`k=${LAPISAN.filter((l) => f.lapisan.has(l.id)).map((l) => l.id).join(',')}`);
  try {
    history.replaceState(null, '', bagian.length ? `#${bagian.join('&')}` : location.pathname + location.search);
  } catch (e) { /* abaikan: sebagian browser membatasi replaceState pada file lokal */ }
}

function bacaHash() {
  const p = new URLSearchParams(location.hash.replace(/^#/, ''));
  const m = Number(p.get('m'));
  if (p.has('m') && Number.isFinite(m)) {
    el.slider.value = String(Math.min(Number(el.slider.max), Math.max(Number(el.slider.min), Math.round(m * 2) / 2)));
  }
  if (p.has('k')) {
    const aktif = new Set(p.get('k').split(','));
    el.lapis.forEach((i) => { i.checked = aktif.has(i.value); });
  }
}

/* ---------- Interaksi ---------- */
function terapkanLegend() {
  Object.values(charts).forEach((c) => {
    c.options.plugins.legend.display = el.legend.checked;
    c.update('none');
  });
}

function unduhCSV() {
  const data = semuaData.filter((d) => d.ok);
  const esc = (v) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const baris = [['id', 'waktu_utc', 'magnitudo', 'kedalaman_km', 'lintang', 'bujur', 'lokasi', 'url']]
    .concat(data.map((d) => [d.id, new Date(d.waktu).toISOString(), d.mag, d.kedalaman === null ? '' : d.kedalaman, d.lat, d.lon, d.tempat, d.url || '']));
  const teks = '\ufeff' + baris.map((r) => r.map(esc).join(',')).join('\n');
  const blob = new Blob([teks], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'gempa-indonesia-terfilter.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function pasangEvent() {
  el.slider.addEventListener('input', render);
  el.lapis.forEach((i) => i.addEventListener('change', render));
  el.legend.addEventListener('change', terapkanLegend);
  el.csv.addEventListener('click', unduhCSV);
  el.reset.addEventListener('click', () => {
    el.slider.value = el.slider.min;
    el.lapis.forEach((i) => { i.checked = true; });
    el.legend.checked = true;
    terapkanLegend();
    render();
    el.slider.focus();
  });
  pasangTooltipRekam();
  if ('ResizeObserver' in window) new ResizeObserver(() => gambarRekam()).observe(el.rekam);
  else window.addEventListener('resize', gambarRekam);
}

function aktifkanKontrol(aktif) {
  [el.slider, el.legend, el.reset, el.csv, ...el.lapis].forEach((x) => { x.disabled = !aktif; });
}

/* ---------- Muat data dan mulai ---------- */
async function muat() {
  aktifkanKontrol(false);
  setStatus('memuat', 'Memuat data dari USGS…');

  try {
    if (typeof Chart === 'undefined') {
      throw new Error('Chart.js gagal dimuat dari CDN. Periksa koneksi internet, lalu muat ulang halaman.');
    }

    const { fitur, waktuAmbil } = await ambilData();
    const { hasil, duplikat, tidakValid, luarWilayah } = bersihkan(fitur);

    if (hasil.length < CONFIG.minValid) {
      throw new Error(`Hanya ${hasil.length} gempa valid di Indonesia dari ${fitur.length} record USGS; analisis butuh minimal ${CONFIG.minValid}.`);
    }

    semuaData = hasil;
    jendela = { mulai: waktuAmbil.getTime() - CONFIG.hari * 86400000, akhir: waktuAmbil.getTime() };
    magMaks = Math.max(1, ...semuaData.map((d) => d.mag));
    hitungDaftarBulan();

    const pertama = !charts.bar;
    if (pertama) { siapkanDefault(); siapkanSlider(); buatChart(); pasangEvent(); }
    bacaHash();
    render();
    aktifkanKontrol(true);
    if (pertama) animasiRekam();

    const waktu = waktuAmbil.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    setStatus('siap', `${fmt(hasil.length)} gempa di Indonesia dari ${fmt(fitur.length)} record yang diterima · diambil ${waktu}`);
    el.footerMeta.textContent =
      `Wilayah: lintang −11,5 s.d. 6,5 · bujur 94,5 s.d. 141,5 · ${CONFIG.hari} hari terakhir · `
      + `${fmt(luarWilayah)} gempa di luar Indonesia tidak dihitung (menurut label lokasi USGS: kota terdekat dan laut Indonesia) · `
      + `${fmt(duplikat + tidakValid)} record dibuang (tanpa magnitudo, waktu, atau koordinat valid, atau duplikat) · bulan dihitung berdasarkan UTC.`
      + (fitur.length >= CONFIG.limit
        ? ` Hasil mencapai batas ${fmt(CONFIG.limit)} event, sehingga data terlama mungkin terpotong.`
        : '');
  } catch (err) {
    el.hPra.textContent = 'Data gempa belum bisa dimuat.';
    el.hAngka.textContent = ''; el.hPasca.textContent = '';
    setStatus('galat', err.message, true);
  }
}

el.btnUlang.addEventListener('click', muat);
muat();
