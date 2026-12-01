# BYON World Grand Prix 2026 — Venue Digital Twin (fan mockup)

Digital twin 3D **Indonesia Arena (GBK Senayan, Jakarta)** dalam konfigurasi malam laga
**BYON World Grand Prix 2026 — Sabtu, 12 Desember 2026, 19.00 WIB**, dibangun dengan
**ArcGIS Maps SDK for JavaScript 5.2**. Tanpa build step, tanpa API key: cukup publikasikan
folder ini dengan GitHub Pages.

> Mockup independen penggemar untuk edukasi dan promosi teknologi GIS.
> Tidak berafiliasi dengan BYON Combat, PPKGBK, maupun Kemenpora. Tidak memakai logo atau foto resmi.

## Fitur

| Fitur | Isi |
| --- | --- |
| **Venue** | Fasad mengikuti footprint Indonesia Arena di OpenStreetMap (±148 × 118 m), atap kubah, 44 section tribun bertingkat, 5 blok ringside, ring 7,3 m, truss lampu, layar tengah, lorong walkout, meja juri, platform kamera |
| **9 tampilan** | Kawasan GBK, eksterior, potongan x-ray, denah atas, tribun atas, ringside, kamera broadcast, lorong walkout, akses transit |
| **Event** | Tanggal, hitung mundur, format turnamen, fakta venue, jalan menuju Grand Prix, angka BYON, sumber |
| **Bracket** | Perempat final 61 kg & 67 kg hasil live drawing 7 Nov 2026, slot semifinal & final |
| **16 petarung** | Profil, negara, kelas, fakta terverifikasi media, lawan perempat final, tombol *Walkout 3D* |
| **Kursi** | Pilih section → *Duduk di sini*; jarak, tinggi mata, sudut pandang, skor pandang, Line of Sight ke ring; warnai tribun per zona / penonton / skor pandang |
| **Simulasi laga** | 8 laga perempat final, 6 kamera (broadcast, ringside, atas, sudut merah/biru, bebas), statistik live (kecepatan, jarak tempuh, serangan, kontrol tengah ring), jejak gerak |
| **Analisis** | Ukur jarak 3D, ukur luas, garis pandang, viewshed, slice; tabel akses transit (MRT, KRL, TransJakarta) |
| **Waktu & cuaca** | Matahari per jam, preset malam laga, cuaca live Jakarta + prakiraan 12 Des dari Open-Meteo; pencahayaan arena otomatis saat kamera di dalam |
| **Visi** | Gagasan stadion combat sports nasional dan bagaimana digital twin membantu keputusannya |

## Jalankan lokal

```bash
cd byon-wgp-digital-twin
python3 -m http.server 8080
# buka http://localhost:8080
```

Harus lewat server HTTP (bukan `file://`) karena data dimuat dengan `fetch()`.

## Publikasikan ke GitHub Pages

1. Buat repo baru, mis. `byon-world-grandprix-digital-twin`, lalu upload seluruh isi folder ini (termasuk `.nojekyll`).
2. **Settings → Pages → Build and deployment → Source: Deploy from a branch**, pilih `main` dan folder `/ (root)`.
3. Tunggu 1–2 menit. Situs tampil di `https://<username>.github.io/byon-world-grandprix-digital-twin/`.

## Struktur

```
index.html          UI: intro, rail tampilan, panel tab, timebar, dialog "Cara membuat"
css/style.css       Tema fight-night (Oswald + Inter)
js/config.js        Versi SDK, nama kredit, koordinat arena, waktu malam laga
js/main.js          Scene, layer, tampilan, kursi, analisis, cuaca, panel
js/arena.js         Model prosedural Indonesia Arena (fasad, atap, tribun, ring, rig)
js/fight.js         Petarung, simulasi laga, walkout, kamera
js/geo.js           Frame lokal arena + mesh builder
data/event.json     Info event + daftar sumber
data/fighters.json  16 petarung, negara, bracket perempat final
data/context.json   Footprint OSM, simpul transit, landmark GBK
```

Ganti nama kredit di `js/config.js` (`CREDIT.name`).

## Yang diukur vs yang dimodelkan

- **Dari data:** lokasi & footprint Indonesia Arena, posisi stasiun/halte & landmark (OpenStreetMap), elevasi (Esri World Elevation), citra (Esri World Imagery), gedung sekitar (OpenStreetMap 3D Buildings), cuaca (Open-Meteo), data event dari media.
- **Dimodelkan:** tinggi bangunan, atap, mangkuk tribun, nomor section, layout ringside, ukuran ring, rig, posisi kursi. Ini *vantage point* yang masuk akal, **bukan denah tiket resmi**.
- **Simulasi laga:** model gerak ilustratif yang di-seed dari nama petarung; **bukan data tracking dan tidak memprediksi pemenang**. Pada venue sungguhan, posisi petarung dari tracking optik/wearable dapat dialirkan lewat ArcGIS Velocity.

### Skor pandang

Untuk tiap baris kursi: `D` = jarak pandang mata ke tengah ring, `a` = sudut ke kanvas.
`skor = 100 × (0,75 × clamp(1 − (D − 8)/72) + 0,25 × sA)`, dengan `sA = 1` untuk 8°–30°, turun ke 0,6 di 0° dan ke 0,5 di 45° atau lebih.

## Catatan teknis

- ArcGIS Maps SDK for JavaScript **5.2** dimuat sebagai ES module dari `js.arcgis.com`. Esri merekomendasikan build npm untuk produksi; untuk demo/mockup statis cara CDN ini cukup. Versi dapat diganti di `js/config.js` dan `index.html` (stylesheet tema).
- Butuh browser dengan WebGL2. Tidak memerlukan API key karena semua layanan yang dipakai publik.

## Sumber data event

Lihat tab **Event → Sumber data event** di aplikasi atau `data/event.json`. Rangkuman: Liputan6, ANTARA, Bola.com, Bola.net, Beyond Kickboxing, RRI, BYONTIX, Wikipedia, OpenStreetMap.

## Lisensi

Kode: MIT (lihat `LICENSE`). Data pihak ketiga mengikuti lisensinya masing-masing (lihat `NOTICE`).
Konsep terinspirasi dari [Sports Venue Digital Twin — Empower Field at Mile High](https://b-connolly.github.io/sports-venue-digital-twin/) karya Brian Connolly; seluruh kode di repo ini ditulis terpisah dan tidak menyalin kode repo tersebut.
