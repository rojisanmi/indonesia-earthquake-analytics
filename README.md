# Indonesia Earthquake Analytics

> Dashboard interaktif aktivitas gempa bumi Indonesia selama 365 hari terakhir, dihitung langsung dari data USGS Earthquake Catalog.

🌐 Demo: **<https://indonesia-earthquake-analytics.vercel.app>**

## Isi Dashboard

- **Rekaman seismik:** satu garis per gempa (tinggi = magnitudo, posisi = waktu), digambar dari data dan ikut berubah saat filter diganti; tooltip saat hover.
- **KPI (6):** Total Earthquakes, Largest Magnitude (dengan lokasi dan tanggal), Average Magnitude, Average Depth, Strong Quakes (M ≥ 5,0), Shallow Share (persen gempa < 70 km).
- **Chart 1:** Bar chart — jumlah gempa per bulan (*Monthly Earthquake Frequency*), bulan puncak diberi warna menyala
- **Chart 2:** Line chart — rata-rata magnitudo per bulan (*Monthly Average Magnitude*)
- **Chart 3:** Doughnut chart — distribusi kelas magnitudo (*Magnitude Distribution*): di bawah 4,0 · 4,0–4,9 · 5,0–5,9 · 6,0 atau lebih
- **Chart 4:** Scatter plot — magnitudo vs kedalaman (*Magnitude vs Depth*)
- **Chart 5:** Scatter bujur-lintang — peta episenter, ukuran titik mengikuti magnitudo (*Epicenter Map*)
- **Chart 6:** Bar horizontal — kota terdekat dengan gempa terbanyak (*Most Active Locations*)
- **Tabel:** sepuluh gempa terkuat pada data terpilih, dengan tautan ke halaman detail USGS
- **Fitur interaktif:** tooltip pada semua chart dan rekaman; slider magnitudo minimum dengan histogram; filter tiga lapisan kedalaman (dangkal < 70 km, menengah 70–300 km, dalam ≥ 300 km); toggle legend; reset filter; unduh CSV data terfilter. Status filter tersimpan di URL (`#m=5&k=dangkal`) sehingga tampilan dapat dibagikan.
- **Animasi:** rekaman seismik tergambar bertahap, entrance chart (Chart.js), count-up pada KPI dan jumlah di kalimat utama, CSS fade-in (`@keyframes`). Semua animasi dimatikan otomatis jika perangkat meminta pengurangan gerak.
- **Insight otomatis:** setiap chart punya ringkasan singkat yang dihitung dari data, termasuk koefisien korelasi pada scatter plot.
- **Status data:** jumlah gempa di Indonesia, jumlah record yang diterima, jumlah gempa di luar Indonesia yang tidak dihitung, dan waktu pengambilan ditampilkan di halaman.

## Sumber Data

- Nama dataset: USGS Earthquake Catalog (FDSN Event Web Service)
- URL sumber: https://earthquake.usgs.gov/fdsnws/event/1/
- Endpoint query: https://earthquake.usgs.gov/fdsnws/event/1/query
- Parameter: format GeoJSON · 365 hari terakhir (dihitung saat halaman dibuka) · lintang −11,5 s.d. 6,5 · bujur 94,5 s.d. 141,5 · batas 20.000 event

Aturan validasi: record wajib punya ID unik, waktu valid, magnitudo berupa angka, dan koordinat valid. Duplikat dibuang. Data kosong tidak diganti angka buatan; kedalaman kosong hanya dilewati pada analisis kedalaman. Jika API gagal, dashboard menampilkan pesan error dan tombol "Coba lagi", tanpa data dummy.

Filter wilayah: kotak koordinat di atas ikut memuat sebagian negara tetangga, sehingga hanya gempa dengan label lokasi USGS berakhiran "Indonesia", ditambah label laut yang seluruhnya berada di perairan Indonesia (Banda, Maluku, Flores, Jawa, Sawu, Bali, Seram, Halmahera), yang dihitung. Label ini mengikuti kota terdekat, bukan batas negara. Akibatnya, gempa berlabel laut perbatasan (Arafura, Timor, Sulawesi/Celebes) atau berlabel kota negara tetangga (misalnya "… km S of Vanimo, Papua New Guinea") tidak ikut dihitung, meskipun sebagian mungkin terjadi di wilayah Indonesia.

Catatan: kelas magnitudo dimulai dari 4,0 karena katalog USGS paling lengkap untuk gempa M 4 ke atas. Dashboard ini menampilkan data historis dan tidak dapat dipakai untuk memprediksi gempa. Bulan dihitung berdasarkan UTC, sehingga bulan pertama dan terakhir bisa tidak penuh.

## Cara Jalankan di Lokal

```
# Jalur A (static):
Buka index.html langsung di browser (atau pakai Live Server di VS Code)
```

Perlu koneksi internet karena data diambil dari USGS dan Chart.js dimuat dari CDN.

## Struktur Proyek

```
indonesia-earthquake-analytics/
├── index.html   ← struktur halaman
├── style.css    ← tema, layout responsif, animasi CSS
├── app.js       ← ambil data, validasi, agregasi, KPI, chart, filter, insight
└── README.md
```

## Teknologi

- Chart.js 4.4.1 (visualisasi, via CDN) dan Canvas API (rekaman seismik)
- Font: Fraunces dan Hanken Grotesk (Google Fonts)
- HTML + CSS + JavaScript murni (tanpa build tool)
- Vercel (deployment)

## Anggota

- Roji Ihsan Azmi (103012330225)
- Irham Muhammad Hamzah (103012330077)
- Duta Murtadha (103012300368)
- Taura Muhammad Sanubari (103012330280)

## Deklarasi Penggunaan AI

Kami, Roji Ihsan Azmi/103012330225, Irham Muhammad Hamzah/103012330077, Duta Murtadha/103012300368, dan Taura Muhammad Sanubari/103012330280, menyatakan bahwa kami menggunakan alat AI generatif dalam pengerjaan proyek ini sesuai dengan ketentuan akademik yang berlaku. Kami memahami, menguji, dan bertanggung jawab atas seluruh hasil proyek.

| No | Nama Tools AI | Bagian yang Dibantu | Bentuk Bantuan/Prompt | Tingkat Ketergantungan |
|---|---|---|---|---|
| 1 | ChatGPT | Perencanaan dan dokumentasi | Membantu menyusun PRD, struktur proyek, dan dokumentasi | Sedang |
| 2 | Claude | Implementasi kode, README, laporan, slide, naskah presentasi | Menyusun kode `index.html`, `style.css`, `app.js`, serta draf dokumen berdasarkan PRD | Tinggi |

Screenshot prompt dan respons AI dilampirkan pada berkas `Screenshot_AI_[NIM]`.
