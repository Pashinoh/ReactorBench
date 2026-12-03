# ReactorBench — Frontend & 60 FPS Infinite Canvas Specification

Dokumen ini merinci spesifikasi antarmuka **Swiss Minimalist Infinite Canvas**, arsitektur kerja **5 Blok Komponen + 2 Mode Kerja + 1 Smart Inspector**, mekanika *viewport pan & zoom* ($0.35\times\text{--}2.2\times$) dengan *grid snapping* $20\text{ px}$, *pipeline* performa $60\text{ FPS}$ tanpa *re-render* React, 5 animasi mikro berbasis fisika, serta pengaturan **API Key (BYOK)** yang menyatu tenang.

---

## 1. Visual Design System (Swiss Technical Grid)

Antarmuka dirancang sebagai **instrumen ruang kendali presisi bergaya Swiss Minimalist**—mengutamakan kejelasan hierarki, batas garis tegas $1\text{ px}$ (*hairline borders*), tipografi angka monospasi sejajar (`tabular-nums`), dan tanpa dekorasi berlebihan maupun *banner* AI mencolok.

| Token Desain | Nilai / Kode Hex | Penggunaan di Komponen |
| :--- | :--- | :--- |
| `--bg-obsidian` | `#090C10` | Latar belakang *infinite canvas* utama dan sel telemetri internal. |
| `--bg-surface` | `#0E1319` | Permukaan bilah atas (*Top Bar*), *Floating Component Dock*, dan *Smart Inspector*. |
| `--bg-elevated` | `#141B23` | Tab aktif, kontrol hover, dan modal pengaturan API Key (BYOK). |
| `--border-hairline` | `#1E2631` | Garis pemisah struktural ($1\text{ px solid}$) tanpa efek bayangan (*drop-shadow*). |
| `--text-offwhite` | `#E6EDF3` | Nilai telemetri utama, judul komponen, dan label aktif. |
| `--text-steel` | `#7D8998` | Label kategori *uppercase* (`letter-spacing: 0.08em`), metadata blok, dan teks sekunder. |
| `--accent-tactical` | `#F16D34` | Indikator blok terpilih, *thumb* penggeser (*slider*), jarum kompas angin, dan sorotan termal. |
| `--status-nominal` | `#10B981` | Kondisi stabil ($\rho \approx 0$), *Closed Thermal Loop*, dan status kelulusan uji RK4. |
| `--status-caution` | `#F59E0B` | Peringatan kenaikan suhu, skor kepercayaan OOD menengah, dan Zona Oranye IAEA. |
| `--status-critical` | `#EF4444` | Kondisi kritis, tombol darurat **SCRAM**, dan Zona Merah Evakuasi IAEA. |
| **Tipografi** | `Inter` + `JetBrains Mono` | `Inter` untuk antarmuka bersih; `JetBrains Mono` (`tabular-nums`) untuk seluruh readout fisika. |

### Anggaran Ukuran Bundle Produksi (Target $< 250\text{ KB}$ Gzipped)
* **React 19 + ReactDOM:** $\approx 45\text{ KB}$
* **Tailwind CSS v4 (Compiled):** $\approx 11\text{ KB}$
* **Zustand + Ikon Minimalis (Tree-shaken):** $\approx 5\text{ KB}$
* **MapLibre GL JS (Lazy-loaded khusus saat Mode `02 IMPACT & MAP` dibuka):** $\approx 145\text{ KB}$
* **Infinite Graph + RK4 Solver + Gaussian Plume + Neural Surrogate + Gemini Fetch Adapter:** $\approx 22\text{ KB}$

---

## 2. Mekanika Infinite Canvas & Viewport Navigation

Ruang kerja utama (`01 WORKBENCH`) menggunakan kanvas vektor SVG tak terbatas (*infinite pan & zoom*) yang tersinkronisasi dengan pola *dot-grid* teknis:

### 2.1. Transformasi Koordinat & Grid Snapping ($20\text{ px}$)
* **World Transform Matrix:** Seluruh simpul blok (*nodes*), pipa penghubung (*wires*), dan partikel uap dibungkus di dalam grup `<g id="world-layer">` dengan transformasi `translate(panX, panY) scale(zoom)`.
* **Sinkronisasi Pola Grid:** Atribut `patternTransform` pada pola latar `#swiss-dot-grid` ($20\text{ px}$) dan `#swiss-major-grid` ($100\text{ px}$) diperbarui secara langsung mengikuti `(panX, panY, zoom)` agar titik koordinat selalu presisi di setiap tingkat pembesaran.
* **Grid Snapping ($20\text{ px}$):** Saat blok ditarik dari *Component Dock* atau digeser di kanvas, koordinat dunia dibulatkan otomatis dengan rumus $\text{snap}(v) = \text{round}(v / 20) \times 20$ sehingga tata letak pipa selalu lurus dan rapi.

### 2.2. Kontrol Navigasi & Viewport HUD
* **Zoom Berpusat Kursor (*Cursor-Centered Wheel Zoom*):** Memutar roda tetikus memperbesar atau memperkecil kanvas pada rentang $0.35\times$ hingga $2.2\times$ dengan menjaga titik dunia di bawah kursor tetap diam:
  $$\text{panX}' = m_x - \frac{m_x - \text{panX}}{z} \cdot z', \quad \text{panY}' = m_y - \frac{m_y - \text{panY}}{z} \cdot z'$$
* **Panning Bebas:** Menggeser area latar belakang kosong, menahan tombol tengah tetikus (*middle-click*), atau menahan `Space + Drag` menggeser kanvas ke segala arah.
* **Viewport HUD (Pojok Kanan Bawah):** Panel ringkas menampilkan tingkat pembesaran aktif (`100%`), koordinat pan (`X:80 Y:40`), tombol **`RESET`** (kembali ke skala $100\%$), dan tombol **`FIT ALL`** (menghitung *bounding box* seluruh blok aktif dan memusatkannya otomatis di layar).

---

## 3. Tata Letak Layar Sederhana (3 Zona Bersih)

Aplikasi dibangun dari **5 komponen UI utama** tanpa laci samping berlapis-lapis:

1. **Top Command Bar (`height: 44px` — `TopBar.tsx`):**
   * **Kiri:** Identitas **REACTORBENCH** dan pemilih **2 Mode Kerja** (**`01 WORKBENCH`** | **`02 IMPACT & MAP`**).
   * **Tengah:** Pemilih cepat **PRESET** (`MODERN PWR`, `LEGACY RBMK`, `OPEN-LOOP FAULT`, `BLANK CANVAS`) serta indikator status siklus real-time (`60 FPS · LOOP CLOSED` atau `LOOP OPEN`).
   * **Kanan:** Tombol **`PAUSE/RUN`**, **`SCRAM`** (merah tegas), **`SHARE`** (menyalin tautan `#cfg=...`), **`API KEY`** (pengaturan BYOK yang tenang), dan **`[|]`** (buka/tutup *Smart Inspector*).
2. **Center Interactive Workspace (`flex-1`):**
   * **Pada Mode `01 WORKBENCH` (`InfiniteCanvas.tsx` + `ComponentDock.tsx`):**
     * Kanvas *infinite* layar penuh dengan **Floating Component Dock** (`width: 180px`) melayang di pojok kiri atas berisi **5 Blok Komponen Inti** (`01 REACTOR CORE`, `02 CONTROL RODS`, `03 COOLANT PUMP`, `04 HEAT SINK`, `05 POWER GRID`).
     * Penyambungan *port-to-port* menggunakan jalur ortogonal bersih: klik port keluaran (oranye) lalu klik port masukan (biru) untuk menyambungkan pipa/sinyal, atau klik jalur pipa untuk memutusnya.
     * Bilah mikro telemetri di pojok kiri bawah menampilkan `ARCH`, status `SCRAM`, dan persentase `VOID`.
   * **Pada Mode `02 IMPACT & MAP` (`ImpactMapView.tsx`):**
     * Tata letak terbagi dua secara bersih—**Kiri ($60\%$)** berisi kanvas dispersi radiasi *Gaussian Plume* (dengan kompas angin SVG, *slider* arah & kecepatan angin, pemilih stabilitas atmosfer Pasquill-Gifford `A–F`, legenda zonasi IAEA, serta *popup* **Point Dose Inspector** saat titik peta diklik), sedangkan **Kanan ($40\%$)** berisi **IPCC / OWID Decarbonization Ledger** (perhitungan $\text{MWh}$ sesi, penghematan $\text{CO}_2$, matriks kematian/lahan per $\text{TWh}$, dan ringkasan protokol darurat **IAEA GSR Part 7**).
3. **Collapsible Smart Inspector (`width: 320px` — `SmartInspector.tsx`):**
   * Panel inspektor terpadu di sisi kanan dengan 2 sub-tab (`TELEMETRY & CONTROL` | `VERIFY & MATH`):
     * **Kotak Kontrol Kontekstual:** Muncul otomatis saat salah satu blok di kanvas diklik (menampilkan sakelar *Modern PWR vs Legacy RBMK*, *slider* posisi *Control Rods* + tombol *Auto-Stabilize*, atau *slider* kecepatan *Coolant Pump* + tombol *Inject Pump Failure*).
     * **4 Sel Telemetri Tabular:** `THERMAL POWER` ($\text{MW}$), `NET ELECTRIC` ($\text{MWe}$), `FUEL TEMP` ($T_f$), dan `REACTIVITY` ($\rho$).
     * **60 Hz Oscilloscope (`ScopeCanvas.tsx`):** Grafik garis bergulir 4 kanal ($T_f$, $\text{MW}_{\text{th}}$, $T_c$, $\rho$) di atas kanvas gelap.
     * **Neural Threshold Margin:** Indikator hitung mundur ambang kerusakan inti (`MARGIN > 60.0s` atau `THRESHOLD IN X.Xs`) beserta skor kepercayaan `OOD CONF`.
     * **Grounded Safety Analyst:** Kotak diagnostik ringkas dengan satu tombol **`Analyze`** dan kolom tanya-jawab singkat berbasis data telemetri aktif.

---

## 4. Arsitektur Performa 60 FPS (Decoupled Render Loop)

Untuk menjaga *frame rate* stabil pada $60\text{ FPS}$ saat puluhan sub-langkah fisika berjalan bersamaan dengan manipulasi kanvas *infinite*:

```text
[requestAnimationFrame @ 60 FPS]
       │
       ├──► 1. Physics & Neural Step (Mutable Singleton Ref)
       │       • Mengevaluasi status topologi 5-blok (Closed vs Open Thermal Loop)
       │       • Menjalankan 32 sub-step RK4 (dt = 0.5 ms) -> ~0.3 ms
       │       • Menjalankan inferensi MLP Neural Predictor -> ~0.8 ms
       │       • Menulis sampel baru ke Float32Array Ring Buffer (180 titik)
       │
       ├──► 2. Direct Canvas & SVG DOM Mutation (60 FPS Tanpa React Re-render)
       │       • Menggambar ulang <canvas> Oscilloscope di Smart Inspector
       │       • Memutasi atribut SVG langsung via ref (warna suhu teras,
       │         stroke-dashoffset aliran pipa, dan partikel gelembung uap)
       │
       └──► 3. Throttled UI Snapshot Sync (~15 Hz / setiap 4 frame)
               • Menyalin nilai readout ke Zustand store untuk angka MW, °C,
                 OOD Confidence, dan KPI dekarbonisasi IPCC
```

---

## 5. Spesifikasi 5 Animasi Mikro Berbasis Data

1. **Gradien Termal Inti Bahan Bakar:** Elemen persegi bagian dalam blok `01 REACTOR CORE` berubah warna mulus dari `#1E2631` ($300^\circ\text{C}$) $\rightarrow$ `#F16D34` ($900^\circ\text{C}$) $\rightarrow$ `#EF4444` ($1800^\circ\text{C}$).
2. **Kecepatan & Status Termal Pipa Pendingin:** Jalur pipa penghubung menggunakan `stroke-dasharray="6 4"` dengan pengurangan `stroke-dashoffset` sebanding dengan laju aliran pompa ($\dot{m}_{\text{pump}}$), serta berubah warna dari biru (`#38BDF8`) menjadi merah kritis (`#EF4444`) ketika $T_f > 1100^\circ\text{C}$.
3. **Partikel Gelembung Uap (*Void Bubbles*):** Titik partikel kecil bergerak naik di atas blok penukar panas/teras hanya ketika suhu pendingin melampaui titik didih ($f_{\text{void}} > 0.02$), dengan kepadatan proporsional terhadap fraksi rongga uap.
4. **Gerak Mekanis Batang Kendali & SCRAM:** Empat batang kendali vertikal di dalam skema `01 REACTOR CORE` bergerak naik-turun mengikuti persentase penarikan (`0%–100%`) dan langsung turun penuh saat tombol **`SCRAM`** ditekan.
5. **Vektor Aliran Angin Peta Radiasi:** Garis jejak angin tipis di dalam kontur *Gaussian Plume* pada Mode `02 IMPACT & MAP` bergerak searah sudut kompas angin dengan kecepatan piksel sebanding dengan kecepatan angin $u$ ($\text{m/s}$).

---

## 6. Struktur Direktori Frontend & Pengaturan API Key (BYOK)

### 6.1. Struktur Direktori Modular (`src/`)
```text
src/
├── engine/
│   ├── topologyEvaluator.ts     # Validasi sirkuit tertutup & koneksi 5-blok
│   ├── rk4Solver.ts             # Solver Point Kinetics & keseimbangan termal
│   ├── gaussianPlume.ts         # Perhitungan dispersi Briggs & dosis IAEA
│   ├── neuralPredictor.ts       # Inferensi MLP (< 80 KB weights) & skor OOD
│   └── geminiAdapter.ts         # Fetch adapter (Zero-Key Demo / Gemini BYOK)
├── data/                        # Dikelola juga oleh Agent-Agnostic Local MCP
│   ├── reactorPresets.json      # Konstanta PWR/SMR, Legacy RBMK, & preset graf
│   └── modelWeights.json        # Bobot jaringan saraf terlatih
├── store/
│   ├── physicsBuffer.ts         # Mutable Float32Array ring buffers untuk 60 FPS
│   └── useAppStore.ts           # Zustand store untuk viewport, graph, & BYOK
├── components/
│   ├── layout/
│   │   ├── TopBar.tsx           # Mode switcher, Preset, Loop Pill, SCRAM, Share, API Key
│   │   └── ByokModal.tsx        # Pengaturan Zero-Key Demo / Gemini BYOK sessionStorage
│   ├── workbench/
│   │   ├── InfiniteCanvas.tsx   # SVG pan/zoom viewport, 20px snap, & port wiring
│   │   └── ComponentDock.tsx    # Floating 5-block component palette
│   ├── inspector/
│   │   ├── SmartInspector.tsx   # Kontrol kontekstual, Analyst, & tab Verify/Math
│   │   └── ScopeCanvas.tsx      # Grafik osiloskop 4-kanal 60 FPS
│   └── impact/
│       └── ImpactMapView.tsx    # Peta Gaussian Plume, Dose Inspector, & IPCC Ledger
└── utils/
    └── urlHashCodec.ts          # Encode/decode graf & parameter ke /#cfg=...
```

### 6.2. Pengaturan API Key (BYOK) yang Tenang & Aman
Tombol **`API KEY`** di bilah atas membuka modal teknis minimalis tanpa *branding* berlebihan:
* **`ZERO-KEY DEMO` (*Default*):** Menggunakan diagnostik telemetri deterministik terkalibrasi sehingga juri dan pengunjung langsung dapat menguji fitur analisis tanpa konfigurasi apa pun.
* **`GEMINI API (BYOK)`:** Menyediakan kolom input kunci Google Gemini (`AIzaSy...`) dan pilihan model (`gemini-2.5-flash` atau `gemini-2.5-pro`).
* **Isolasi Keamanan Kredensial:** Kunci pengguna disimpan eksklusif di `sessionStorage` browser (otomatis terhapus saat tab ditutup), dikirim langsung ke `https://generativelanguage.googleapis.com` melalui `fetch` native, dan dilengkapi tombol **`CLEAR`** untuk menghapus kunci seketika.

---

## 7. Catatan Deviasi Implementasi (Milestone Hari 5-6, 2 Des 2026)

Dokumen ini adalah sumber desain; kode yang berjalan boleh berbeda selama perbedaannya dicatat di sini. Implementasi milestone Hari 5-6 deviate pada titik berikut dan **hanya** pada titik berikut.

| Poin dalam dokumen ini | Implementasi Hari 5-6 | Alasan |
| :--- | :--- | :--- |
| Tailwind CSS v4 + Zustand (§1, §4, §6.1) | **CSS custom properties + store tulis-tangan** (`src/store/useAppStore.ts`, ±40 baris `useSyncExternalStore`) | Aturan proyek: tidak ada dependensi runtime baru untuk beberapa baris kode. Token visual berupa delapan warna dan dua peran font — cukup satu blok CSS. Store yang dipakai hanya satu singleton mutable dengan snapshot bertrotas, bukan state global lintas fitur. |
| Font `Inter` + `JetBrains Mono` (§1) | **Font stack platform** (`system-ui` + `ui-monospace`) | Menghindari permintaan jaringan, pengecualian CSP, dan *font swap* yang mengganggu target muat sub-detik. `font-variant-numeric: tabular-nums` tetap dipakai untuk kolom angka. |
| Paket ikon eksternal (§6.1) | **SVG inline** di dalam komponen | Satu dependensi runtime tidak boleh ditambahkan untuk beberapa baris. |
| Mikro-animasi berbasis data (§5) | **Belum diimplementasikan** | Milestone ini menghasilkan instrumen yang terbaca, bukan instrumen berdekorasi. Gradien termal, aliran pipa, dan partikel uap menyusul bila anggaran sprint tersisa. |
| Mode `02 IMPACT & MAP` + `ImpactMapView.tsx` + ledger IPCC (§3, §6.1) | **Belum ada** | Mode tersebut adalah milestone Hari 7-8. Bilah atas hanya menampilkan `01 WORKBENCH`; tab `02 IMPACT & MAP` yang nonaktif sengaja tidak ditampilkan agar tidak menjanjikan layar yang belum ada. |
| `SHARE` (`#/cfg=...`), `API KEY` (BYOK), `Grounded Safety Analyst` (§3) | **Belum ada** | Butuh `urlHashCodec.ts`, `geminiAdapter.ts`, dan `ByokModal.tsx`; milestone ini fokus pada kanvas, osiloskop, dan inspector. |
| Gaya Zustand pada §4 ("Menyalin nilai readout ke Zustand store") | **Snapshot store yang sama** (`appStore.publish()` setiap 4 frame) | Mekanisme dan laju throttle identik; hanya implementasinya yang diganti. |

Yang **tetap** sesuai dokumen ini dan sudah terimplementasi:

* Simulasi fixed-step: 32 sub-step RK4 sebesar 0,5 ms per frame, waktu simulasi dari penghitung langkah, tanpa jam dinding.
* Snapshot React bertrotas ±15 Hz (setiap 4 frame); kanvas osiloskop dimutasi langsung lewat `ref`, bukan lewat state React.
* `Float32Array` ring buffer 180 titik per kanal.
* Grid snapping 20 px, zoom berpusat kursor pada rentang $0.35\times$ hingga $2.2\times$, dan 5 blok inti dengan aturan sambungan port per media.
* Verdict warna hanya berasal dari status solver; prediksi surrogate selalu ditampilkan bersama skor keyakinan dan OOD.

---

## 8. Catatan Deviasi Implementasi (Milestone Hari 7-8, 4 Des 2026)

Bagian ini menggantikan baris "Mikro-animasi berbasis data (§5)" dan "Mode `02 IMPACT & MAP` + `ImpactMapView.tsx` + ledger IPCC (§3, §6.1)" pada tabel §7. Milestone Hari 7-8 deviate pada titik berikut dan **hanya** pada titik berikut.

| Poin dalam dokumen ini | Implementasi Hari 7-8 | Alasan |
| :--- | :--- | :--- |
| MapLibre GL JS *lazy-loaded* + peta geografis (§1, §3) | **Grid survei skematis tanpa basemap** (`src/engine/plumeField.ts` + `<canvas>` + overlay SVG) | Tabel anggaran §1/Details reserving sekitar 145 KB untuk MapLibre hanya menyisakan sekitar 20 KB untuk seluruh Mode 02. Peta tile juga butuh jaringan saat runtime, sedangkan Docker dan `.exe` harus bisa jalan offline, dan tile OSM menarik kewajiban atribusi ke proyek yang hanya butuh footprint Gauss dan arah angin. |
| Pemilih 2 Mode Kerja sebagai label statis (§3, §7) | **Tombol mode aktif** (`01 Workbench` / `02 Impact & Map`) di `TopBar.tsx`, `aria-pressed` | Tab mati yang tidak bisa diklik akan menjanjikan layar yang belum ada. Sekarang keduanya tombol nyata dan view yang tidak aktif disembunyikan dengan CSS. |
| Kolom kanan Mode 02 = *IPCC / OWID Decarbonization Ledger* (§3) | **Panel readout dosis** (kontrol skenario, dosis puncak, inspector titik, legenda zona IAEA, tindakan darurat, batasan model) | Ledger dekarbonisasi adalah milestone Hari 11-12 dan akan mengambil kolom kanan ini. Sampai itu tiba, Mode 02 memakai kolom kanvas penuh agar grid survei dan legenda tetap terbaca. |
| Smart Inspector sebagai kolom kanan permanen (§3) | **Inspector disembunyikan di Mode 02**, panel readout 380 px milik Mode 02 yang menggantikannya | Menitipkan kolom ketiga di dalam inspector akan membuat peta terlalu sempit untuk grid 120 × 120 dan legenda zonationya. Kolom inspector 320 px tetap dipakai Mode 01. |
| Lima animasi mikro (§5.1-§5.5) | **Terimplementasi** (§5.1-§5.5), bukan "belum diimplementasikan" seperti catatan §7 | Milestone ini menambah gradien termal inti, empat batang kendali, partikel gelembung void, dash animasi jalur coolant, dan vektor jejak angin pada peta Mode 02. Seluruhnya membaca state solver atau skenario; tidak ada loop render kedua. |
| Gradasi `#1E2631` → `#F16D34` → `#EF4444` pada 300/900/1800 °C (§5.1) | **Sama**, diterapkan sebagai strip termal di dalam blok inti, bukan pada seluruh blok | Blok inti masih perlu menampilkan label, deskripsi, dan port; mewarnai seluruh kotak compete dengan informasi tekstualnya. |
| Pipa coolant memakai `stroke-dasharray="6 4"` dan berubah warna di 1100 °C (§5.2) | **Sama ambangnya**; durasi dash mengikuti laju pompa (`0,6 s` pada aliran 100%), dan animasi dihentikan saat pompa tidak mengalirkan | Aliran nol harus terlihat sebagai aliran nol, bukan sebagai garis yang masih bergerak. |
| Titik partikel gelembung bergerak naik di atas blok (§5.3) | **Sama**, maksimal 10 gelembung per blok, hanya saat fraksi rongga > 0,02 | Kepadatan dibatasi agar blok penukar panas tidak berubah menjadi bola gelembung saat fraksi rongga mendekati 1. |
| Garis jejak angin bergerak searah kompas (§5.5) | **Sama**, 9 garis SVG dengan keyframe CSS; durasi = `2,5 s / u` dan arah dari bearing angin | Jejak harus bergerak tanpa menambah JavaScript ke jalur frame; peta hanya digambar ulang saat parameter berubah. |

### 8.1. Geometri dan besaran Mode 02 yang perlu diketahui pembaca

* Area survei **24 km × 24 km**, grid **200 m** (**120 × 120 = 14.400 sel**), titik rilis **di tengah**, utara di atas.
* Titik rilis berada di tengah, bukan di tepi, karena arah angin adalah input pengguna: sumber yang dipatok di tepi akan mendorong separuh plume keluar dari area survei setiap kali angin berputar.
* **Dosis puncak adalah maksimum di atas grid itu**, dan headline mencantumkan resolusinya (`PEAK OVER A 200 m GRID`), jadi angkanya tidak pernah lebih presisi daripada kebenarannya.
* **Laju rilis adalah input pengguna** (default 1.0e17 Bq pada 30 m, angin 5 m/s dari barat, kelas D), bukan turunan dari state reaktor. Proyek tidak punya inventaris inti atau fraksi rilis terkalibrasi, jadi menurunkan rilis dari Mode 01 berarti mengarang fisika lalu mempresentasikannya sebagai hasil model.
* **Konversi dosis tetap model cloud-shine gamma eksternal**: inhalasi dan deposisi tidak dimodelkan, dan peta adalah diagram survei skematis, bukan peta geografis.
* **Modul baru:** `src/engine/plumeField.ts` (field dosis, puncak, dosis titik, murni tanpa DOM) dan `src/components/workbench/thermalScale.ts` (ramp termal, ambang pipa, ambang void). `src/engine/gaussianPlume.ts`, solver, dan surrogate tidak berubah.