# Pembaruan 2026-12-08 — Sprint Hari 13: Perbaikan AI Adapter, Duplikasi Komponen, Palet Swiss & Tutorial MCP

**Status:** selesai dan terverifikasi · **Branch:** `main` · **OpenSpec change:** change `day-7-8-impact-map-micro-animations` sudah diarsipkan (18/18 task selesai); delta spec-nya sudah disinkronkan ke `openspec/specs/`.

---

## 1. Ringkasan

Empat keluhan pemilik ditangani sekaligus. Semuanya menyentuh lapisan yang berbeda, jadi tidak ada yang saling menimpa.

1. **AI Analyst selalu jatuh ke `OFFLINE-FALLBACK` (HTTP 404) padahal BYOK terisi.**
   * Penyebabnya model id `gemini-2.5-flash` / `gemini-2.5-pro` sudah tidak ada di katalog Gemini (Desember 2026). Gemini 404 pada id model, bukan pada kunci.
   * ID live yang dipakai: `gemini-3.6-flash` (default), `gemini-3-flash-preview`, `gemini-3.5-flash-lite`.
   * Katalog model berubah lebih cepat daripada repo ini, jadi dua lapis defenses ditambahkan:
     * **Pemuatan model langsung** (`listGeminiModels`, `listGroqModels` di `src/services/aiAdapter.ts`): tombol **`LOAD AVAILABLE MODELS`** di modal `API KEY` memanggil endpoint daftar model provider dengan kunci pengguna, mengisi dropdown, dan memilih kandidat flash/instant terbaik.
     * **Kandidat dicoba berurutan di kedua jalur** (`api/analyze.ts` untuk proxy, `src/services/aiAdapter.ts` untuk BYOK langsung): model yang dipilih pengguna dicoba lebih dulu, lalu id lain yang dikenal. Hanya **404** (id model salah) yang lanjut ke kandidat berikutnya; 401/403 (kunci ditolak), 429 (kuota), dan error jaringan berhenti langsung karena akan gagal sama untuk semua id.
   * **404 sekarang bisa ditindaklanjuti**, bukan diam-diam: pesan fallback menyebut model yang gagal dan cara memperbaikinya, contoh `Gemini model "gemini-3.6-flash" not found (HTTP 404). Open API KEY, load the available models, and pick one that the provider lists.`
   * ID Groq di app **terverifikasi masih valid** dan dipertahankan semua: `openai/gpt-oss-20b` (default), `openai/gpt-oss-120b`, `qwen/qwen3.8-27b`, `llama-3.3-70b-versatile`, `llama-3.1-8b-instant`.
2. **Prompt Safety Analyst ditulis ulang** (`src/engine/safetyAnalyst.ts`). System prompt sekarang menyebut audiens (operator yang membaca layar ruang kendali), aturan keras (hanya mengutip angka dari JSON telemetri, status solver RK4 tetap otoritatif, model dosis adalah *cloud-shine* gamma eksternal saja, state nominal tidak boleh dialih menjadi narrative darurat, tiap field maksimal 3 kalimat), dan skema JSON yang persis. User prompt memuat JSON telemetri pretty-printed plus pertanyaan operator, dengan instruksi bahwa jawaban harus valid JSON dan hanya memakai data itu.
3. **Komponen duplikat kini bisa dibuat.** `placeBlock` sebelumnya **memindahkan** blok yang jenisnya sama, sehingga tidak pernah ada dua pompa atau dua heat sink. Sekarang selalu membuat instans baru dengan id unik (counter monoton plus pemeriksaan bentrok dengan id yang berasal dari *share link*), dan drop yang jatuh di sel yang sudah terisi digeser **satu lebar blok** (120 px) ke samping supaya instans baru terlihat, bukan menimpa yang lama.
4. **Topologi dievaluasi atas instans, bukan atas jenis** (`src/engine/topologyEvaluator.ts`). Deteksi loop tertutup mencari *siklus yang konsisten*: core, sink, dan pump yang **instansnya sama** harus saling tersambung. `coolantCycle` kini berisi id instans yang benar-benar membentuk siklus. `gridConnected` dan `rodControlConnected` true bila **ada** pasangan instans yang tersambung.
5. **Redesign visual Swiss + palet per jenis.** Tiap jenis komponen punya warna aksen sendiri (`--kind-reactor-core`, `--kind-control-rods`, `--kind-coolant-pump`, `--kind-heat-sink`, `--kind-power-grid`, `--kind-turbine-generator`, `--kind-condenser`, `--kind-feedwater-pump`) yang dipakai untuk garis aksen 2 px di tepi atas kartu dan outline SVG. Filter `feGaussianBlur` (glow) dihapus dari `ReactorVesselSvg`, dan semua `id` elemen SVG dihapus karena duplikasi blok membuat id DOM ganda tidak valid.
6. **Label `60 FPS` dihapus.** Readout FPS di bilah atas, field `fps` di store snapshot, dan kelas `.fps-readout` di CSS dibuang. Loop simulasi tidak berubah: tetap *fixed-step* 32 sub-step RK4 per frame dengan pacing 60 Hz.
7. **Tutorial MCP di dalam website.** Tombol **`MCP`** di bilah atas membuka modal berisi tiga langkah (build server, arahkan klien AI, mode URL loopback), daftar 11 klien yang didukung, resource dan tool yang diekspos, tombol salin per perintah, dan catatan bahwa kunci API di halaman ini tidak pernah dikirim ke MCP server.
8. **Konsistensi dokumentasi.** README dan spesifikasi arsitektur sudah mencerminkan 8 komponen, instans duplikat, dan analisis AI yang *grounded*. Drift "lima blok" versus "8 blok" dan "60 FPS" versus "real-time" dibersihkan di README, `AGENTS.md`, `docs/frontend_60_fps_architecture_spec.md`, dan `docs/reactorbench_master_blueprint.md`. Requirement normative di `openspec/specs/` juga diselaraskan: `simulation-workbench` kini menyebut delapan komponen dan instans duplikat, dan requirement `Deterministic 60 FPS simulation loop` diganti menjadi `Deterministic fixed-step simulation loop` dengan skenario bahwa workbench tidak menampilkan angka FPS. Change `day-7-8-impact-map-micro-animations` lalu diarsipkan ke `openspec/changes/archive/2026-12-08-day-7-8-impact-map-micro-animations`.
9. **Pass konsistensi kedua: spesifikasi frontend dan spesifikasi AI ditulis ulang agar cocok dengan kode yang benar-benar berjalan.** Yang dikoreksi: pohon direktori `src/` (§6.1) sekarang mencantumkan semua modul yang ada, termasuk `plumeField.ts`, `surrogateFeatures.ts`, `surrogateScenarios.ts`, `reactorStatus.ts`, `missions.ts`, `verificationSuite.ts`, dan `climateLedger.ts`; `ScopeCanvas.tsx` yang tidak pernah ada diganti dengan `TelemetryBar.tsx` yang memang menggambar osiloskop. Tata letak juga diselaraskan: dock komponen bukan lagi melayang di pojok kanvas melainkan kolom kiri yang bisa di-resize, osiloskop pindah ke bilah telemetri bawah kanvas, tab inspector bernama `AI SAFETY` dan `VERIFY & MATH`, pilihan `PRESET` hanya `MODERN PWR` dan `LEGACY RBMK` (ditambah pemilih `GUIDED MISSION`), HUD viewport tidak lagi menampilkan koordinat pan, dan pola `<defs>` kanvas tetap memakai `id` karena hanya ada satu instance. Di `docs/physics_engine_gemini_ai_spec.md`, path adapter dikoreksi ke `src/services/aiAdapter.ts`, ambang IAEA dipindah ke konstanta bernama `ZONE_THRESHOLDS_MS_V_PER_HOUR` (file `src/data/iaeaThresholds.json` tidak pernah ada), ukuran bobot surrogate dikoreksi ke $\approx 23\text{ KB}$, payload contoh disamakan dengan skema `SafetyGroundingPayload` yang sekarang, klaim latensi $< 1.5\text{ ms}$ yang tidak pernah diukur diganti dengan klaim yang benar (tanpa jaringan per frame), danJudul dokumen bagian Groq BYOK ditambahkan karena jalur itu memang ada.
10. **Dua token CSS mati dihapus.** `--block-width: 140px` dan `--block-height: 100px` tidak pernah dipakai dan bertentangan dengan footprint blok yang sebenarnya 120 px (`BLOCK_SIZE_PX` di `src/store/viewport.ts`). Token mati yang nilainya salah bisa membuat pembacaan lama salah, jadi keduanya dibuang.

## 2. Yang Berubah

```
src/
├── services/aiAdapter.ts          # + listGeminiModels/listGroqModels, 404 yang bisa ditindaklanjuti
├── engine/safetyAnalyst.ts        # system & user prompt ditulis ulang (grounding, cloud-shine, solver otoritatif)
├── engine/topologyEvaluator.ts    # topologi atas instans + deteksi siklus yang konsisten
├── store/useAppStore.ts           # placeBlock selalu membuat instans baru; field fps dibuang
├── store/viewport.ts              # + BLOCK_SIZE_PX (footprint blok di kanvas)
├── components/layout/ByokModal.tsx      # + LOAD AVAILABLE MODELS per provider
├── components/layout/McpGuideModal.tsx  # baru: tutorial MCP
├── components/layout/mcp-guide.css      # baru: gaya modal MCP
├── components/schematic/*.tsx     # hex hardcode -> token, glow & id elemen dihapus
├── components/workbench/InfiniteCanvas.tsx # + kartu flat + garis aksen per jenis
└── index.css                      # + token --kind-*, .pid-node__card/.pid-node__accent; token blok mati dibuang
api/analyze.ts                     # proxy mencoba kandidat model berurutan
vercel.json                        # baru: header keamanan + CSP (kedua host AI di connect-src)
Dockerfile, nginx.conf, docker-compose.yml, .dockerignore  # baru: self-host image statis
docs/frontend_60_fps_architecture_spec.md  # pohon direktori + tata letak diselaraskan dengan kode
docs/physics_engine_gemini_ai_spec.md      # path adapter, ambang IAEA, bobot surrogate, payload contoh
```

Test baru atau diperbarui: `src/engine/topologyEvaluator.test.ts` (siklus dari instans kedua, siklus campuran instans, pasangan grid dan batang kendali), `src/store/useAppStore.test.ts` (dua instans satu jenis, nudge sel yang terisi, hapus independen), `src/services/aiAdapter.test.ts` (pemuatan model kedua provider, jalur error, 404 yang bisa ditindaklanjuti), `src/engine/safetyAnalyst.test.ts` (aturan solver-otoritatif, batasan *cloud-shine*, batas panjang), `api/analyze.test.ts` (fallback kandidat model untuk Groq dan Gemini).

## 3. Keputusan Teknis Penting

### D1 - Daftar model provider adalah sumber kebenaran, bukan daftar statis

Katalog Gemini dan Groq berubah beberapa kali dalam setahun. Daftar statis di app hanya titik awal; daftar live dari provider yang dipakai sebagai sumber kebenaran, dan pilihan pengguna tidak pernah direset diam-diam kalau model yang tersimpan masih ada di daftar provider.

### D2 - Kandidat model dicoba berurutan, dan hanya untuk 404

Satu id model yang salah tidak boleh menjatuhkan seluruh permintaan. Proxy dan jalur BYOK mencoba id dari tier flash ke bawah. Yang menentukan: **hanya 404 yang pindah ke kandidat berikutnya.** Kunci ditolak (401/403), kuota habis (429), dan jaringan mati akan gagal untuk semua id, jadi mencoba berikutnya hanya menambah permintaan sia-sia. Karena hasil pencarian dokumen provider memberikan ID Gemini yang berbeda antar halaman (3.6 vs 3.8), daftar live dari provider tetap sumber kebenaran; urutan kandidat hanyalah jaring pengaman.

### D3 - Fallback offline tetap deterministik dan tetap berlabel

`Offline Deterministic` tetap memakai `generateDeterministicBrief` yang membaca payload telemetri, bukan teks generik. UI tetap menandai hasilnya sebagai *offline brief*. Yang berubah adalah **alasan** yang ditampilkan: sekarang jujur dan bisa ditindaklanjuti.

### D4 - Topologi atas instans, bukan atas jenis

Blok pada kanvas adalah instans; `kind` hanya categorize. Evaluator mencari instans mana pun yang membentuk siklus, sehingga menambah pompa kedua bukan kasus khusus. Aturan "satu kabel per port" tetap berlaku **per instans port**, jadi dua pompa masing-masing punya port `suction` sendiri.

### D5 - Aksen warna sebagai identitas jenis, bukan dekorasi

Warna tidak pernah menjadi satu-satunya pembawa makna: label komponen tetap menyebut jenisnya. Garis aksen 2 px di tepi atas kartu cukup untuk mengenali jenis sekilas tanpa membuat kanvas ramai.

## 4. Verifikasi

| Perintah | Hasil |
| :--- | :--- |
| `npx vitest run` | **23 file, 202 test hijau**, exit 0 |
| `npx tsc --noEmit -p tsconfig.json` | exit 0 |
| `npm run build` | exit 0 (type-check + build Vite) |
| `node scripts/check-bundle-size.mjs` | total **111,06 KB gzipped**, anggaran `250 KB` |
| `openspec validate --specs` | 6 spec hijau, exit 0 |

Verifikasi di browser (dev server Vite): dropping tiga condenser berturut-turut di sel yang sama
 menghasilkan tiga instans `.pid-node--condenser` pada posisi berbeda (680,360 / 800,360 / 800,480),
 tanpa `id` DOM ganda, dan tanpa teks "FPS" di halaman. Modal `API KEY` menampilkan tiga id Gemini
live (`gemini-3.6-flash`, `gemini-3-flash-preview`, `gemini-3.5-flash-lite`) dan tombol
`LOAD AVAILABLE MODELS` aktif setelah kunci diisi.

**Smoke test bundle produksi (pengganti sementara image Docker):** `dist/` hasil `npm run build`
dilayani lewat server statis lokal dengan header CSP yang **sama persis** dengan `vercel.json`.
Halaman terbuka tanpa error konsol (0 error, 0 warning), seluruh UI ter-render (dock 8 komponen,
telemetri + osiloskop, HUD viewport, tombol `MCP` dan `API KEY`). Dua fetch BYOK dari dalam halaman
menerima respons nyata dari provider — Gemini `400 INVALID_ARGUMENT ("API key not valid")` dan
Groq `401 invalid_api_key` — yang berarti request **melewati CSP** dan sampai ke provider; tidak
ada pesan "Refused to connect". Jadi `connect-src` di `vercel.json` terbukti cukup untuk kedua
jalur BYOK, dan bundle produksi yang akan dilayani nginx terbukti jalan.

## 5. Yang Belum Dicek

* Katalog model Gemini dan Groq diverifikasi terhadap hasil pencarian dokumen provider, bukan terhadap panggilan API berkunci. Memasukkan satu kunci yang benar lalu menekan **`LOAD AVAILABLE MODELS`** adalah cara paling cepat memastikan id yang dipakai provider untuk kunci itu.
* Mode **Groq BYOK** belum diuji ujung ke ujung dengan kunci Groq asli pada sesi ini; jalur kodenya sama dengan Gemini BYOK dan test memakai *mock fetch*.
* **Image Docker belum diuji**: Docker tidak terpasang di mesin ini. Isi `Dockerfile` mengikuti CI (`npm ci` → `npm run test:run` → `npm run build`) dan `nginx.conf` hanya melayani `dist/` statis, tetapi `docker compose up -d` belum pernah dijalankan di sini. Yang sudah terbukti: isi `dist/` yang sama dilayani server statis lokal dengan CSP yang sama persis, dan halamannya jalan tanpa error konsol. Yang belum terbukti: container nginx-nya sendiri (header gzip, cache immutable, dan aturan `try_files`).

## 6. Langkah Berikutnya

1. Feature freeze (Hari 13): **CSP Vercel sudah ditambahkan** sebagai `vercel.json` di akar repo, dengan `connect-src` yang memuat `https://generativelanguage.googleapis.com` dan `https://api.groq.com` — keduanya wajib, karena jalur BYOK memanggil kedua host langsung dari browser dan CSP akan memblokir permintaan sebelum sampai ke server. CSP itu sudah diuji terhadap bundle produksi dan terbukti mengizinkan kedua host. `Dockerfile`, `nginx.conf`, `docker-compose.yml`, dan `.dockerignore` juga sudah ada di repo; image Docker **belum bisa diuji di mesin ini** karena Docker tidak terpasang.
2. Deploy demo Vercel: butuh CLI/token Vercel yang tidak ada di mesin ini. Set env var server `GROQ_API_KEY` dan `GEMINI_API_KEY` (tanpa prefix `VITE_`) di dashboard Vercel, lalu `vercel --prod`. Setelah deploy, cek header CSP dan jalankan satu analisis Zero-Key Demo.
3. Rekaman video dan submit Devpost sebelum **11 Desember 2026 pukul 11:45 WIB**.
