# ReactorBench — Frontend & Infinite Canvas Specification

Dokumen ini merinci spesifikasi antarmuka **Swiss Minimalist Infinite Canvas**, arsitektur kerja **8 Komponen + 2 Mode Kerja + 1 Smart Inspector**, mekanika *viewport pan & zoom* ($0.35\times\text{--}2.2\times$) dengan *grid snapping* $20\text{ px}$, *pipeline* performa real-time tanpa *re-render* React, 5 animasi mikro berbasis fisika, serta pengaturan **API Key (BYOK)** yang menyatu tenang.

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
* **World Transform Matrix:** Seluruh simpul blok (*nodes*), pipa penghubung (*wires*), dan partikel uap dibungkus di dalam grup `<g class="world-layer">` dengan transformasi `translate(panX, panY) scale(zoom)` yang dimutasi lewat `ref`.
* **Sinkronisasi Pola Grid:** Atribut `patternTransform` pada pola latar `#swiss-dot-grid` ($20\text{ px}$) dan `#swiss-major-grid` ($100\text{ px}$) diperbarui secara langsung mengikuti `(panX, panY, zoom)` agar titik koordinat selalu presisi di setiap tingkat pembesaran.
* **Grid Snapping ($20\text{ px}$):** Saat blok ditarik dari *Component Dock* atau digeser di kanvas, koordinat dunia dibulatkan otomatis dengan rumus $\text{snap}(v) = \text{round}(v / 20) \times 20$ sehingga tata letak pipa selalu lurus dan rapi.

### 2.2. Kontrol Navigasi & Viewport HUD
* **Zoom Berpusat Kursor (*Cursor-Centered Wheel Zoom*):** Memutar roda tetikus memperbesar atau memperkecil kanvas pada rentang $0.35\times$ hingga $2.2\times$ dengan menjaga titik dunia di bawah kursor tetap diam:
  $$\text{panX}' = m_x - \frac{m_x - \text{panX}}{z} \cdot z', \quad \text{panY}' = m_y - \frac{m_y - \text{panY}}{z} \cdot z'$$
* **Panning Bebas:** Menyeret area latar belakang kosong dengan tombol kiri menggeser kanvas ke segala arah; klik kanan pada kanvas membuka menu konteks.
* **Viewport HUD (Pojok Kanan Bawah):** Panel ringkas menampilkan tingkat pembesaran aktif (`100%`), tombol **`FIT ALL`** (menghitung *bounding box* seluruh blok aktif dan memusatkannya otomatis di layar), dan tombol **`RESET`** (kembali ke skala $100\%$).

---

## 3. Tata Letak Layar Sederhana (3 Zona Bersih)

Aplikasi dibangun dari **3 zona UI utama** tanpa laci samping berlapis-lapis:

1. **Top Command Bar (`height: 44px` — `TopBar.tsx`):**
   * **Kiri:** Identitas **REACTORBENCH** dan pemilih **2 Mode Kerja** (**`01 WORKBENCH`** | **`02 IMPACT & MAP`**).
   * **Tengah:** Pemilih cepat **`PRESET`** (`MODERN PWR`, `LEGACY RBMK`), pemilih **`GUIDED MISSION`**, serta indikator status siklus real-time (`LOOP CLOSED` atau `LOOP OPEN`).
   * **Kanan:** Tombol **`PAUSE/RUN`**, **`SCRAM`** (merah tegas), **`SHARE`** (menyalin tautan `#cfg=...`), **`API KEY`** (pengaturan BYOK yang tenang), **`MCP`** (panduan menyambungkan MCP server lokal), dan **`[|]`** (buka/tutup *Smart Inspector*).
2. **Center Interactive Workspace (`flex-1`):**
   * **Kolom kiri (resizable, default 230 px — `ComponentDock.tsx` + `BlockInspector.tsx` + `FaultCard.tsx`):** palet **8 Komponen Inti** (`01 REACTOR CORE`, `02 CONTROL RODS`, `03 COOLANT PUMP`, `04 HEAT SINK`, `05 POWER GRID`, `06 TURBINE GENERATOR`, `07 CONDENSER`, `08 FEEDWATER PUMP`), ringkasan blok terpilih, dan kartu fault.
   * **Pada Mode `01 WORKBENCH` (`InfiniteCanvas.tsx`):**
     * Kanvas *infinite* dengan **grid snapping $20\text{ px}$**; setiap jenis komponen boleh diletakkan berkali-kali, dan topologi dievaluasi atas instans, bukan atas jenis.
     * Penyambungan *port-to-port* menggunakan jalur ortogonal bersih: klik port keluaran (oranye) lalu klik port masukan (biru) untuk menyambungkan pipa/sinyal, atau klik jalur pipa untuk memutusnya.
     * Bilah telemetri di bawah kanvas (`TelemetryBar.tsx`) menampilkan `ARCH`, status `SCRAM`, persentase `VOID`, 4 sel telemetri tabular, dan osiloskop 4 kanal.
   * **Pada Mode `02 IMPACT & MAP` (`ImpactMapView.tsx`):**
     * Tata letak terbagi dua secara bersih—**Kiri ($60\%$)** berisi kanvas dispersi radiasi *Gaussian Plume* (dengan kompas angin SVG, *slider* arah & kecepatan angin, pemilih stabilitas atmosfer Pasquill-Gifford `A–F`, legenda zonasi IAEA, serta *popup* **Point Dose Inspector** saat titik peta diklik), sedangkan **Kanan ($40\%$)** berisi **IPCC / OWID Decarbonization Ledger** (perhitungan $\text{MWh}$ sesi, penghematan $\text{CO}_2$, matriks kematian/lahan per $\text{TWh}$, dan ringkasan protokol darurat **IAEA GSR Part 7**).
3. **Collapsible Smart Inspector (`width: 320px` — `SmartInspector.tsx`):**
   * Panel inspektor terpadu di sisi kanan dengan 2 sub-tab (`AI SAFETY` | `VERIFY & MATH`):
     * **Kotak Kontrol Kontekstual:** Muncul otomatis saat salah satu blok di kanvas diklik (menampilkan sakelar *Modern PWR vs Legacy RBMK*, *slider* posisi *Control Rods* + tombol *Auto-Stabilize*, atau *slider* kecepatan *Coolant Pump* + tombol *Inject Pump Failure*).
     * **Predictive Safety Guard:** verdict solver (otoritatif) berdampingan dengan prediksi surrogate, *time to threshold*, skor keyakinan, dan skor OOD.
     * **Grounded Safety Analyst:** Kotak diagnostik ringkas dengan satu tombol **`Analyze`** dan kolom tanya-jawab singkat berbasis data telemetri aktif.
     * **Verify & Math:** bukti-error surrogate terhadap solver, checklist grounding, dan badge **`ALL PASSED`** yang dijalankan langsung di browser.

---

## 4. Arsitektur Performa (Decoupled Render Loop)

Untuk menjaga *frame rate* stabil saat puluhan sub-langkah fisika berjalan bersamaan dengan manipulasi kanvas *infinite*:

```text
[requestAnimationFrame, laju simulasi 60 Hz]
       │
       ├──► 1. Physics & Neural Step (Mutable Singleton Ref)
       │       • Mengevaluasi status topologi 8 komponen (Closed vs Open Thermal Loop)
       │       • Menjalankan 32 sub-step RK4 (dt = 0.5 ms) -> ~0.3 ms
       │       • Menjalankan inferensi MLP Neural Predictor -> ~0.8 ms
       │       • Menulis sampel baru ke Float32Array Ring Buffer (180 titik)
       │
       ├──► 2. Direct Canvas & SVG DOM Mutation (Tanpa React Re-render)
       │       • Menggambar ulang <canvas> Oscilloscope di bilah telemetri bawah kanvas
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
├── engine/                      # Murni: tanpa React, DOM, Node, jam dinding, atau random
│   ├── topologyEvaluator.ts     # Validasi sirkuit tertutup & koneksi 8 komponen
│   ├── rk4Solver.ts             # Solver Point Kinetics & keseimbangan termal
│   ├── reactorStatus.ts         # Verdict keamanan (nominal/caution/critical) dari solver
│   ├── gaussianPlume.ts         # Perhitungan dispersi Briggs & dosis IAEA
│   ├── plumeField.ts            # Field dosis Mode 02 di grid survei 24 km
│   ├── neuralPredictor.ts       # Inferensi MLP (< 80 KB weights) & skor OOD
│   ├── surrogateFeatures.ts     # Fitur masukan & operating envelope surrogate
│   ├── surrogateScenarios.ts    # Skenario bersama generator dataset & validasi MCP
│   ├── safetyAnalyst.ts         # Prompt grounding + brief deterministik offline
│   ├── missions.ts              # 3 Guided Missions (cache demo Zero-Key)
│   ├── verificationSuite.ts     # Bukti-error surrogate terhadap solver
│   └── climateLedger.ts         # Ledger dekarbonisasi IPCC/OWID
├── data/                        # Dikelola juga oleh Agent-Agnostic Local MCP
│   ├── reactorPresets.json      # Konstanta PWR/SMR, Legacy RBMK, & preset graf
│   └── modelWeights.json        # Bobot jaringan saraf terlatih
├── services/
│   └── aiAdapter.ts             # Fetch adapter (Zero-Key Demo / Gemini / Groq BYOK)
├── store/
│   ├── useAppStore.ts           # Store tulis-tangan: viewport, graph, & state solver
│   ├── simulation.ts            # Advance fixed-step per frame
│   ├── viewport.ts              # Matematika pan/zoom + ukuran footprint blok
│   └── physicsBuffer.ts         # Mutable Float32Array ring buffers
├── components/
│   ├── layout/
│   │   ├── TopBar.tsx           # Mode switcher, Preset, Loop Pill, SCRAM, Share, API Key, MCP
│   │   ├── ByokModal.tsx        # Pengaturan Zero-Key Demo / Gemini / Groq BYOK sessionStorage
│   │   └── McpGuideModal.tsx    # Tutorial menyambungkan MCP lokal
│   ├── workbench/
│   │   ├── InfiniteCanvas.tsx   # SVG pan/zoom viewport, 20px snap, & port wiring
│   │   ├── ComponentDock.tsx    # Floating 8-component palette
│   │   ├── TelemetryBar.tsx     # Bar telemetri & osiloskop 4-kanal
│   │   ├── FaultCard.tsx        # Kartu fault & tombol SCRAM
│   │   └── thermalScale.ts      # Ramp termal, ambang pipa, ambang void
│   ├── inspector/
│   │   ├── SmartInspector.tsx   # Kontrol kontekstual, Analyst, & tab Verify/Math
│   │   └── BlockInspector.tsx   # Ringkasan blok terpilih
│   ├── impact/
│   │   └── ImpactMapView.tsx    # Peta Gaussian Plume, Dose Inspector, & IPCC Ledger
│   └── schematic/               # SVG per jenis komponen (tanpa id elemen yang bisa duplikat)
└── utils/
    └── urlHashCodec.ts          # Encode/decode graf & parameter ke /#cfg=...
```

### 6.2. Pengaturan API Key (BYOK) yang Tenang & Aman
Tombol **`API KEY`** di bilah atas membuka modal teknis minimalis tanpa *branding* berlebihan:
* **`ZERO-KEY DEMO` (*Default*):** Menggunakan diagnostik telemetri deterministik terkalibrasi sehingga juri dan pengunjung langsung dapat menguji fitur analisis tanpa konfigurasi apa pun.
* **`GEMINI API (BYOK)`:** Menyediakan kolom input kunci Google Gemini (`AIzaSy...`) dan pilihan model (`gemini-3.6-flash`, `gemini-3-flash-preview`, `gemini-3.5-flash-lite`). Tombol **`LOAD AVAILABLE MODELS`** memuat daftar model yang benar-benar tersedia untuk kunci tersebut.
* **`GROQ API (BYOK)`:** Bentuk yang sama untuk Groq (`gsk_...`), memakai daftar model live dari `api.groq.com`.
* **Isolasi Keamanan Kredensial:** Kunci pengguna disimpan eksklusif di `sessionStorage` browser (otomatis terhapus saat tab ditutup), dikirim langsung ke `https://generativelanguage.googleapis.com` atau `https://api.groq.com` melalui `fetch` native, dan dilengkapi tombol **`CLEAR`** untuk menghapus kunci seketika.
* **Fallback yang jujur:** Saat provider gagal, aplikasi menampilkan *offline brief* deterministik beserta alasan yang bisa ditindaklanjuti (kunci ditolak, kuota habis, model tidak ditemukan, jaringan tidak terjangkau), bukan menyamar sebagai jawaban AI.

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
* Grid snapping 20 px, zoom berpusat kursor pada rentang $0.35\times$ hingga $2.2\times$, dan 8 komponen inti dengan aturan sambungan port per media (lihat §9 untuk perubahan dari lima blok).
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

---

## 9. Catatan Deviasi Implementasi (Milestone Hari 13, 8 Des 2026)

Bagian ini mencatat perubahan yang terjadi setelah PR #6 dan #7 (redesign workbench, 8 komponen) dan setelah perbaikan adapter AI. Deviasi terjadi pada titik berikut dan **hanya** pada titik berikut. Bagian ini juga menggantikan baris "`SHARE` (`#/cfg=...`), `API KEY` (BYOK), `Grounded Safety Analyst` (§3)" pada tabel §7 dan baris "Kolom kanan Mode 02 = *IPCC / OWID Decarbonization Ledger*" pada tabel §8.

| Poin dalam dokumen ini | Implementasi Hari 13 | Alasan |
| :--- | :--- | :--- |
| Lima blok inti (§3, §6.1) | **Delapan komponen** (`reactor-core`, `control-rods`, `coolant-pump`, `heat-sink`, `power-grid`, `turbine-generator`, `condenser`, `feedwater-pump`), dan **setiap jenis boleh diletakkan berkali-kali** | PR #6 menaikkan skema P&ID ke delapan jenis. Duplikasi instans adalah kebutuhan nyata: satu pompa kedua bukan kasus khusus, dan topologi dievaluasi atas instans, bukan atas jenis. |
| Blok sebagai entitas unik per jenis (§3) | **Instans dengan id unik**; `placeBlock` selalu membuat instans baru, id dijamin unik (counter monoton + pemeriksaan bentrok), dan drop di sel yang terisi digeser satu lebar blok (120 px) ke samping | Sebelum ini, `placeBlock` memindahkan blok yang jenisnya sama, sehingga pengguna tidak pernah bisa punya dua pompa atau dua heat sink. |
| Deteksi loop tertutup atas jenis blok (§4) | **Deteksi atas instans**: siklus dianggap tertutup hanya bila core, sink, dan pump yang **instansnya sama** saling tersambung; `coolantCycle` berisi id instans yang benar-benar membentuk siklus | Memakai `find` per jenis hanya melihat instans pertama, sehingga instans kedua selalu diabaikan dan siklus campuran instans bisa salah dilaporkan tertutup. |
| Blok datar tanpa warna per jenis (§1, §5) | **Kartu instrumental datar** (batas *hairline*, isi `--bg-elevated`, radius 4 px, tanpa bayangan atau gradien) dengan **garis aksen 2 px** di tepi atas, satu warna per jenis lewat token `--kind-*`; label tetap menyebut jenis komponen | Semua komponen sebelumnya tampak sama dan tidak terbaca sebagai bagian dari sistem. Warna tidak pernah menjadi satu-satunya pembawa makna karena label tetap ada. |
| Glow `feGaussianBlur` pada `ReactorVesselSvg` (§5) | **Dihapus**, bersama seluruh `id` elemen SVG pada komponen skema | Glow bukan bahasa visual Swiss. `id` elemen SVG jadi tidak valid begitu blok duplikat boleh ada di kanvas, karena id DOM ganda merusak referensi. Pola `<defs>` di `InfiniteCanvas.tsx` tetap memakai `id` karena hanya ada satu instance kanvas. |
| Readout `60 FPS` di bilah atas (§3, §4) | **Dihapus** dari bilah atas, dari snapshot store (`fps`), dan dari CSS (`.fps-readout`) | Angka FPS adalah klaim tentang layar, bukan data fisika. Loop simulasi tidak berubah: tetap *fixed-step* 32 sub-step RK4 per frame dengan pacing 60 Hz. |
| Adapter Gemini memakai `gemini-2.5-flash` / `gemini-2.5-pro` (§6.2) | **`gemini-3.6-flash`** (default), `gemini-3-flash-preview`, `gemini-3.5-flash-lite`, plus **pemuatan daftar model live** dari provider dan **kandidat berurutan** di proxy maupun BYOK langsung | Id `2.5` sudah tidak ada di katalog Gemini (Desember 2026), sehingga BYOK yang benar selalu berakhir pada HTTP 404 dan *offline brief*. Katalog model berubah cepat, jadi daftar live provider yang dipakai sebagai sumber kebenaran, bukan daftar statis. |
| Fallback luring diam-diam (§6.2) | **Alasan yang bisa ditindaklanjuti**: 404 menyebut model yang gagal dan cara memperbaikinya; 401/403 = kunci ditolak; 429 = kuota habis; jaringan/timeout = tidak terjangkau. Label *offline brief* tetap dipertahankan. Hanya 404 yang mencoba model berikutnya; error lain berhenti langsung | Offline fallback yang jujur lebih berguna daripada yang kelihatan berhasil. |
| Prompt Safety Analyst (§6.2) | **Prompt grounded** di `src/engine/safetyAnalyst.ts`: hanya mengutip angka dari JSON telemetri, status solver RK4 tetap otoritatif, batasan *cloud-shine* gamma eksternal dinyatakan eksplisit, state nominal tidak boleh dialih menjadi narrative darurat, tiap field maksimal 3 kalimat | Model yang tidak diberi aturan akan mengarang kondisi darurat dan membandingkan angka yang tidak ada di payload. |
| Belum ada panduan MCP di website (§3) | **Modal `MCP`** (`McpGuideModal.tsx`): tiga langkah (build, arahkan klien, mode URL loopback), daftar klien yang didukung, resource dan tool yang diekspos, tombol salin per perintah, `role="dialog"`, Esc menutup, fokus terjebak di dalam dialog | Halaman web tidak bisa menjalankan MCP server lokal, jadi tanpa panduan pengguna tidak tahu cara menyambungkannya. Menambah tutorial ini menjawab permintaan eksplisit pemilik. |
| `SHARE` (`#/cfg=...`), `API KEY` (BYOK), `Grounded Safety Analyst` (§3) | **Sudah ada**: tombol `SHARE` menyalin tautan `#cfg=...`, tombol `API KEY` membuka `ByokModal.tsx` (Zero-Key Demo / Gemini / Groq BYOK), dan `SmartInspector` menampilkan brief dari `safetyAnalyst.ts` | Milestone Hari 9-10 dan Hari 13. |
| *Floating Component Dock* melayang di pojok kiri atas (§3) | **Kolom kiri tetap** (`ComponentDock.tsx` + `BlockInspector.tsx` + `FaultCard.tsx`, lebar 180–360 px, default 230 px) | Dock yang melayang menutupi kanvas dan tidak bisa dilebarkan; redesign workbench PR #6 memindahkannya ke kolom kiri yang bisa di-resize. |
| Osiloskop 4 kanal di dalam Smart Inspector (§3) | **Bilah telemetri di bawah kanvas** (`TelemetryBar.tsx`, `scope-canvas`) | Grafik bergulir butuh lebar penuh; di kolom 320 px hanya tersisa garis kecil yang tidak terbaca. |
| Kolom kanan Mode 02 = *IPCC / OWID Decarbonization Ledger* (§3, §8) | **Sudah terisi**: panel `DECARBONIZATION LEDGER (IPCC / OWID)` di `ImpactMapView.tsx`, berdampingan dengan panel dosis, skenario rilis, dan peak dose | Milestone Hari 11-12 mengirim ledger ke kolom kanan Mode 02 seperti yang dirancang dokumen ini. |

### 9.1. Batas yang perlu diketahui pembaca

* Pemuatan daftar model live (**`LOAD AVAILABLE MODELS`**) memanggil provider langsung dari browser dengan kunci pengguna. Gemini dan Groq sama-sama mengizinkan pemanggilan browser, tetapi kebijakan CORS atau pembatasan kunci bisa berubah; bila gagal, daftar statis tetap bisa dipakai.
* Pengujian model di repo memakai *mock fetch*. Bukti bahwa sebuah id model benar-benar hidup pada kunci tertentu tetap perlu diperoleh dari daftar live provider itu sendiri.
* Palet per jenis menambah delapan token CSS tanpa menambah satu byte pun dependensi runtime. Bundle tetap di bawah anggaran 250 KB gzipped.