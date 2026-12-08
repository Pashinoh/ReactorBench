# ReactorBench

### Modular Nuclear Reactor Physics, Radiological Safety & Clean Energy Workbench

**Project Type:** Lightweight Computational Science / Modular Educational Simulation / Climate & Safety Tech

**Project Category:** STEM Education, Clean Energy Literacy & Emergency Preparedness

**Hackathon Target:** AI OpenBuild (Devpost — Students Only, Solo or Team of 1–5)

**Submission Deadline:** 11 Desember 2026, pukul 11:45 WIB (10 Desember 2026, 23:45 EST)

**Target Users:** Mahasiswa STEM, Pelajar SMA & Pendidik, Publik & Pegiat Energi Bersih

**Deployment Model:** 100% Client-Side Static Web App (Vercel) + BYOK / Demo Cache + Self-Host Docker & Windows Desktop (`.exe`)

**Developer Tooling:** Agent-Agnostic Local MCP Server (`stdio`) for Antigravity, OpenCode & Standard MCP Clients

**Project Status:** Simplified Architecture / Ready for Implementation

---

## Dokumentasi Lengkap Proyek

Seluruh spesifikasi teknis proyek **ReactorBench** diringkas menjadi empat dokumen Markdown yang saling terhubung:

1. **`reactorbench_blueprint.md` (Dokumen Ini):** Visi produk, arsitektur ringkas (**8 Komponen + 2 Mode Kerja + 1 Smart Inspector**), kebijakan *anti-bloat*, jadwal sprint 14 hari, dan strategi penilaian **AI OpenBuild**.
2. **`frontend_architecture.md`:** Spesifikasi tata letak Swiss Grid minimalis, *pipeline* performa real-time, 5 animasi mikro berbasis data, modal pengaturan API Key (BYOK), dan penyandian *URL Hash*.
3. **`ai_and_physics_spec.md`:** Spesifikasi matematis solver RK4, *Gaussian Plume*, arsitektur *Client-Side Neural Surrogate*, *AI Safety Adapter* (Gemini BYOK & Demo Cache), serta *failure cases*.
4. **`mcp_and_deployment.md`:** Panduan pembangunan *Agent-Agnostic Local MCP Server* (untuk Antigravity, OpenCode, dll.), konfigurasi *self-host* Docker ($\approx 20\text{ MB}$), Windows Desktop `.exe` (Tauri v2), dan *checklist* Devpost.

---

## 1. Project Overview

### 1.1. What is ReactorBench?

**ReactorBench** adalah *workbench* simulasi sains berbasis web dan desktop yang ultra-ringan—bekerja layaknya *Electronics Workbench* atau *Cisco Packet Tracer* versi fisika nuklir dan keselamatan radiasi—yang berjalan langsung secara *real-time* tanpa instalasi wajib dan tanpa sistem login.

Platform ini memadukan **kanvas rakitan modular (*drag-and-drop* 8 komponen inti)** dengan **mesin simulasi fisika deterministik *real-time*** (*Point Kinetics* RK4 & dispersi atmosfer *Gaussian Plume*) serta **lapisan diagnostik cerdas yang menyatu alami di dalam panel inspektor**. Pengguna dapat merakit siklus reaktor, menguji gangguan (*fault injection*) untuk membandingkan keamanan pasif desain modern melawan desain lama, memantau peringatan dini berbasis jaringan saraf, melihat zonasi darurat **IAEA** di peta, serta mengukur dampak dekarbonisasi energi nuklir.

### 1.2. Core Philosophy: Physics Truth + Subtle AI + Zero Bloat

* **Kebenaran Fisika sebagai Fondasi (*Physics Ground Truth*):** Persamaan diferensial reaktor dan dispersi radiasi tetap dihitung oleh solver matematis deterministik (RK4 dan rumus Briggs), sehingga AI tidak pernah berhalusinasi menghitung hukum fisika.
* **AI yang Menyatu Alami (*Calm, Subtle Diagnostics*):** Fitur AI tidak mendominasi layar dengan merek atau *banner* mencolok, melainkan hadir secara tenang di dalam **Smart Inspector** sebagai **Predictive Safety Guard** ($< 80\text{ KB}$ model neural lokal) dan **Telemetry Safety Analyst** (mendukung *Zero-Key Demo Cache* serta **Gemini BYOK** dari menu pengaturan).
* **Sub-Second Load & Performa *Real-Time*:** Total *bundle* statis target di bawah $250\text{ KB}$ (*gzipped*, termasuk bobot model neural) dengan *rendering* SVG dan `<canvas>` 2D tanpa pustaka 3D berat maupun SDK AI raksasa.
* **Multi-Target Distribution:** Satu kode sumber berbasis **npm** menghasilkan aplikasi web publik (Vercel), kontainer *self-host* Docker ($\approx 20\text{ MB}$), dan installer desktop Windows (`.exe` via Tauri v2).

---

## 2. Problem Statement

1. **Kesenjangan Akses Praktikum Fisika Nuklir:** Mayoritas sekolah menengah dan universitas tidak memiliki akses ke reaktor riset maupun perangkat lunak termal-hidrolik industri yang mahal dan berat.
2. **Radiofobia & Miskonsepsi Keamanan Reaktor:** Trauma sejarah kecelakaan desain lama (Chernobyl 1986) masih menghambat transisi energi bersih karena publik belum pernah merakit dan menguji sendiri perbedaan fisika antara koefisien rongga uap positif ($\alpha_v > 0$) dan negatif ($\alpha_v < 0$).
3. **Kurangnya Konteks Dosis & Protokol Darurat:** Masyarakat kesulitan memahami pengaruh arah angin dan stabilitas cuaca terhadap zona evakuasi standar **IAEA** maupun membandingkan laju dosis ($\text{mSv/jam}$) dengan radiasi latar alami.
4. **Antarmuka Simulasi yang Terlalu Ramai & Sulit Dijalankan:** Banyak prototipe edukasi menumpuk terlalu banyak *tab*, *drawer*, serta bergantung pada kunci API terpusat yang rawan habis kuota saat diuji juri maupun publik.

---

## 3. Simplified Product Architecture (8 Components + 2 Modes + 1 Inspector)

Seluruh fungsionalitas disederhanakan menjadi struktur bersih tanpa *drawer* bertumpuk:

1. **8 Komponen Inti (*Modular Workbench*):**
   * **`Reactor Core`** (Sumber fisi U-235; mendukung sakelar *Modern PWR/SMR* vs *Legacy RBMK*).
   * **`Control Rods`** (Batang penyerap neutron untuk pengaturan reaktivitas & aksi darurat **SCRAM**).
   * **`Coolant Pump`** (Sirkulasi pendingin primer dengan simulasi laju aliran & *Pump Failure*).
   * **`Heat Sink / Tower`** (Pembuangan panas teras; jika terputus memicu *Open Thermal Loop*).
   * **`Power Grid`** (Konversi energi termal menjadi daya listrik kota $\text{MWe}$ & akumulasi $\text{MWh}$).
   * **`Turbine Generator`** (Ekspansi uap menjadi putaran; terhubung lewat port uap).
   * **`Condenser`** (Sisi dingin: mengubah uap kembali menjadi air).
   * **`Feedwater Pump`** (Mengembalikan air condenser ke circuit sekunder).
   * Setiap jenis komponen dapat diletakkan berkali-kali; topologi dievaluasi atas instans, bukan atas jenis.
2. **2 Mode Kerja Utama (*Workspace Views*):**
   * **Mode `[1] Workbench`:** Kanvas rakitan *drag-and-drop* dan penyambungan pipa/kabel antar-port berkode warna yang langsung menjalankan solver RK4 secara *real-time*.
   * **Mode `[2] Impact & Map`:** Menggabungkan peta dispersi radiasi (*Gaussian Plume* + kompas angin + klik inspeksi dosis IAEA) berdampingan dengan kartu bukti dampak iklim (**IPCC** & *Our World in Data*) dalam satu layar.
3. **1 Smart Inspector Kontekstual (Panel Kanan):**
   * Saat kanvas dipilih: Menampilkan **Osiloskop Telemetri**, status **Predictive Safety Guard**, ringkasan **Safety Analyst**, serta tab kecil **Verify & Math** untuk pengujian *in-browser*.
   * Saat salah satu blok komponen diklik: Otomatis berubah menampilkan **Parameter & Kontrol Blok** tersebut (misalnya *slider* posisi batang kendali, laju pompa, atau tombol *Fault Injection*).

---

## 4. Dual-Layer AI & Anti-Bloat Policy

### 4.1. Subtle Dual-Layer AI (Tanpa Tampilan Mencolok)
* **Layer 1 (Client-Side Neural Surrogate):** Inferensi MLP murni di TypeScript ($< 2\text{ ms}$) untuk prediksi *Time-to-Threshold*, rekomendasi *Auto-Stabilize*, dan skor kepercayaan *Out-of-Distribution* (OOD).
* **Layer 2 (Telemetry-Grounded Safety Analyst):** Menggunakan `fetch` native browser ($\approx 2\text{ KB}$) ke *endpoint* Google Gemini API (`generativelanguage.googleapis.com`) atau Groq API (`api.groq.com`) dengan tiga mode tenang di menu **API Key (BYOK)**:
  1. **Zero-Key Demo Mode (*Default*):** Menggunakan *pre-cached* respons terkalibrasi untuk skenario baku serta *Vercel Edge Proxy* berbatas kuota agar juri langsung dapat menguji tanpa mengisi kunci.
  2. **Gemini / Groq BYOK (Bring Your Own Key):** Pengguna menempelkan kunci provider di menu pengaturan untuk analisis kustom bebas batas. Kunci hanya di `sessionStorage`.
  3. **Offline Deterministic Mode:** Menjalankan generator penjelasan berbasis aturan fisika lokal saat luring (*offline* di `.exe` atau Docker). Katalog model berubah cepat, sehingga dialog kunci dapat memuat daftar model yang benar-benar tersedia untuk kunci tersebut.

### 4.2. Daftar Fitur yang Dibuang (Anti-Bloat Policy)

| Kategori | Fitur Dibuang | Alasan Teknis |
| :--- | :--- | :--- |
| **Tampilan AI Mencolok** | Chat bubble raksasa, logo/banner vendor AI berlebihan | Menjaga estetika instrumen laboratorium teknis yang tenang, fokus pada fisika dan keselamatan. |
| **Multi-Provider LLM & Ollama** | Dukungan OpenAI, OpenRouter, & server Ollama | Dua provider yang dipakai (**Gemini** dan **Groq**) memakai satu adapter `fetch` yang sama, sehingga tidak menambah SDK. OpenRouter dan Ollama menambah permukaan integrasi tanpa manfaat bagi demo. |
| **Komponen Redundan** | Pemisahan *Turbine*, *Generator*, *Probe*, dan *AI Node* sebagai blok tersendiri | Dirangkum ke dalam **8 Komponen Inti** agar pemula/juri bisa merakit siklus lengkap dalam $< 20\text{ detik}$. |
| **Autentikasi & SDK Berat** | Login, Database, `@google/genai`, Three.js, Recharts | Menjaga total *bundle* $< 250\text{ KB}$ gzipped dan akses instan tanpa akun. |

---

## 5. System Architecture

```text
  [PUBLIC WEB USERS (Vercel)]          [WINDOWS DESKTOP (.exe)]      [SELF-HOST DOCKER]
              │                                   │                          │
              └───────────────────┬───────────────┴──────────────────────────┘
                                  ▼
                REACTORBENCH CLIENT APP (Vite + React + TS < 250 KB)
                • 8-Component Graph Evaluator + RK4 Physics & Gaussian Plume (real-time)
                • Pure-TS MLP Neural Surrogate (< 80 KB weights)
                • Subtle Fetch Adapter (Demo Cache / Gemini & Groq BYOK / Offline)
                                  │
                     (Hanya jika mode BYOK aktif)
                                  ▼
               GOOGLE GEMINI API / GROQ API (generativelanguage.googleapis.com / api.groq.com)

  ====================================================================================
  [LOCAL DEV WORKSPACE — Tidak ikut ter-deploy ke publik]
     ├── mcp-server/index.ts  ◄──►  Antigravity / OpenCode / Klien MCP Standar (stdio)
     └── ml-training/train_surrogate.py  ──►  src/data/modelWeights.json
```

---

## 6. 14-Day Sprint Roadmap (27 Nov – 10 Des 2026)

Target selesai dan unggah ke Devpost sebelum **11 Desember 2026 pukul 11:45 WIB** (10 Desember pukul 23:45 EST):

| Hari | Tanggal | Fokus Milestone | Deliverable Terukur |
| :--- | :--- | :--- | :--- |
| **Hari 1–2** | 27–28 Nov | Setup proyek **npm** (Vite + TS), solver RK4, *Gaussian Plume* & Vitest | Mesin fisika PWR vs RBMK lulus *unit test* ($0\text{ NaN}$). |
| **Hari 3–4** | 29–30 Nov | Pelatihan *Neural Surrogate* (`train_surrogate.py`) & `neuralPredictor.ts` | File `modelWeights.json` ($< 25\text{ KB}$) tervalidasi + OOD detector aktif. |
| **Hari 5–6** | 1–2 Des | *Agent-Agnostic Local MCP Server*, Kanvas 5-Blok & *Smart Inspector* | MCP lokal tersambung ke Antigravity/OpenCode; kanvas & osiloskop real-time aktif. |
| **Hari 7–8** | 3–4 Des | 5 Animasi Mikro Fisika (SVG & Map Canvas) + Peta IAEA | Warna suhu inti, aliran pipa, gelembung uap, gravitasi SCRAM, dan vektor angin aktif. |
| **Hari 9–10** | 5–6 Des | Integrasi *Safety Analyst* (Demo Cache & BYOK) + *Guided Missions* | 3 misi terpandu berjalan mulus; modal API Key & *fallback* teruji penuh. |
| **Hari 11–12** | 7–8 Des | Kartu Iklim IPCC di Mode `[2]`, Tab *Verify*, *URL Share* & *Tauri `.exe`* | Verifikasi *in-browser*, *failure cases*, tautan berbagi, dan `.exe` siap uji. |
| **Hari 13** | 9 Des | **Feature Freeze**, Audit Performa ($< 250\text{ KB}$) & Deploy Vercel + Docker | Audit keamanan `vercel.json`, *zero-leaked-key*, dan deploy *live demo*. |
| **Hari 14** | 10 Des | Produksi Video Demo (2,5 Menit), Penulisan Devpost & Final Submit | Video demo tajam, `README.md` lengkap, **submit sebelum 11 Des pukul 09:00 WIB**. |

---

## 7. Alignment with AI OpenBuild Judging Criteria

| Kriteria AI OpenBuild (Bobot) | Strategi ReactorBench untuk Skor Maksimal |
| :--- | :--- |
| **AI Integration & Execution (30%)** | Menggabungkan **Client-Side Neural Meltdown Predictor & Auto-Stabilizer** ($< 80\text{ KB}$) dengan **Telemetry-Grounded Safety Analyst** (mendukung *Zero-Key Demo Cache* dan *Gemini BYOK*), lengkap dengan *telemetry grounding* JSON. |
| **Originality & Framing (25%)** | Membawa konsep *Electronics Workbench / Packet Tracer* ke ranah fisika reaktor 8-komponen dan mitigasi radiasi berbasis bukti dengan antarmuka tenang yang tidak berisik. |
| **Usefulness & UX (25%)** | Tata letak sederhana **2 Mode + 1 Smart Inspector**, 5 animasi mikro fisika real-time, klik inspeksi dosis peta, akses web instan tanpa login, serta rilis desktop `.exe` luring. |
| **Testing & Communication (20%)** | Dilengkapi tab **Verify & Math** bawaan browser, *OOD Confidence Meter*, serta dokumentasi jujur mengenai *failure cases* dan batasan model. |

**ReactorBench — Physics-Grounded, AI-Assisted Nuclear Reactor & Radiological Safety Workbench.**