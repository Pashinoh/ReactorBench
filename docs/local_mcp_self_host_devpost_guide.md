# ReactorBench — Agent-Agnostic Local MCP, Self-Host, Desktop (.exe) & Devpost Guide

Dokumen ini menjelaskan cara menyiapkan **Agent-Agnostic Local MCP Server** (untuk Antigravity, OpenCode, maupun klien MCP standar lainnya), konfigurasi **Vercel & Docker Self-Hosting** menggunakan **npm**, panduan mengemas aplikasi menjadi installer desktop Windows (`.exe`) melalui **Tauri v2**, serta daftar periksa wajib pengumpulan proyek di **AI OpenBuild (Devpost)**.

---

## 1. Agent-Agnostic Local MCP Server (`mcp-server/index.ts`)

Server MCP lokal berkomunikasi melalui protokol standar `stdio` dan dijalankan **hanya di komputer lokal pengembang atau pengajar** (tidak ikut dikompilasi ke dalam *bundle* web publik maupun `.exe`). Karena menggunakan protokol terbuka **Model Context Protocol**, server ini dapat disambungkan ke **Antigravity**, **OpenCode**, **Claude Code**, **Cursor**, **Windsurf**, maupun *agent* MCP lokal lainnya.

### 1.1. Daftar MCP Resources & Tools

| Tipe | Nama | Deskripsi & Validasi |
| :--- | :--- | :--- |
| **Resource** | `reactor://presets` | Membaca isi `src/data/reactorPresets.json` (konstanta PWR/SMR dan RBMK). |
| **Resource** | `reactor://missions` | Membaca isi `src/data/missions.json` (daftar *Guided Missions* aktif). |
| **Tool** | `update_reactor_preset` | Memperbarui konstanta fisika ($\alpha_v$, $\alpha_f$, $P_0$, $T_{\text{boil}}$) pada `reactorPresets.json` dengan validasi skema **Zod**. |
| **Tool** | `run_headless_simulation` | Mengimpor `rk4Solver.ts` dan menjalankan simulasi *headless* selama $N$ detik untuk memastikan perubahan konstanta tidak menyebabkan instabilitas numerik (`NaN`). |
| **Tool** | `validate_neural_surrogate` | Menguji `neuralPredictor.ts` terhadap hasil solver RK4 baru dan melaporkan nilai galat *MAE* secara instan. |
| **Tool** | `upsert_guided_mission` | Menambah atau memodifikasi misi praktikum pada `src/data/missions.json`. |

### 1.2. Konfigurasi Universal Klien MCP Lokal

Daftarkan konfigurasi standar berikut pada pengaturan MCP *agent* pilihan Anda (seperti **Antigravity**, **OpenCode**, atau klien MCP lainnya):

```json
{
  "mcpServers": {
    "reactorbench-local": {
      "command": "npx",
      "args": ["tsx", "./mcp-server/index.ts"]
    }
  }
}
```

---

## 2. Public Deployment (Vercel) & Self-Hosting (Docker)

### 2.1. Konfigurasi Keamanan Vercel (`vercel.json`)

Letakkan `vercel.json` di akar proyek untuk mengunci *Content Security Policy* (CSP), mencegah XSS pada penyandian URL Hash (`/#cfg=...`), serta membatasi koneksi keluar hanya ke server peta dan **Google Gemini API**:

```json
{
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "X-Content-Type-Options", "value": "nosniff" },
        { "key": "X-Frame-Options", "value": "DENY" },
        { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" },
        {
          "key": "Content-Security-Policy",
          "value": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.tile.openstreetmap.org https://demotiles.maplibre.org; connect-src 'self' https://generativelanguage.googleapis.com;"
        }
      ]
    }
  ]
}
```

### 2.2. Multi-Stage Dockerfile ($\approx 20\text{ MB}$ Final Image)

Karena seluruh mesin simulasi dan inferensi neural berjalan di sisi klien, *self-hosting* mandiri hanya membutuhkan web server statis `nginx:alpine`:

```dockerfile
# Stage 1: Build Static Assets menggunakan npm
FROM node:20-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run test:run && npm run build

# Stage 2: Ultra-Lightweight Static Runtime
FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
```

### 2.3. Konfigurasi `nginx.conf` (Gzip, Cache & SPA Routing)

```nginx
server {
    listen 80;
    server_name _;
    root /usr/share/nginx/html;
    index index.html;

    gzip on;
    gzip_types text/plain text/css application/javascript application/json image/svg+xml;
    gzip_min_length 256;

    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

### 2.4. Self-Host dengan Docker Compose

Jalankan secara mandiri di VPS atau jaringan lokal kampus dengan perintah `docker compose up -d`:

```yaml
services:
  reactorbench:
    build: .
    ports:
      - "8080:80"
    restart: unless-stopped
```

---

## 3. Windows Desktop Build (`.exe`) Menggunakan Tauri v2

Untuk menghasilkan installer desktop Windows (`ReactorBench_x64-setup.exe`) berukuran ringan ($\approx 4\text{--}8\text{ MB}$) dari hasil *build* Vite (`dist/`) yang sama tanpa menulis ulang kode:

### 3.1. Prasyarat Sistem (Windows 10/11)
1. **Node.js (v20+) & npm** sudah terpasang.
2. **Microsoft Visual Studio C++ Build Tools** (centang beban kerja *Desktop development with C++*).
3. **Rust Toolchain** (instal melalui `winget install Rustlang.Rustup` atau dari `rustup.rs`).

### 3.2. Langkah Inisialisasi & Build `.exe` dengan npm

Jalankan perintah berikut di terminal akar proyek:

```bash
# 1. Pasang CLI dan API Tauri v2 ke proyek npm
npm install -D @tauri-apps/cli@latest
npm install @tauri-apps/api@latest

# 2. Inisialisasi struktur folder src-tauri/ (arahkan distDir ke ../dist dan devUrl ke http://localhost:5173)
npx tauri init

# 3. Uji aplikasi desktop dalam mode pengembangan (opsional)
npx tauri dev

# 4. Kompilasi file installer .exe dan .msi produksi
npm run build && npx tauri build
```

### 3.3. Hasil Kompilasi Desktop
Setelah proses selesai, berkas siap distribusi tersedia di dalam `src-tauri/target/release/bundle/`:
* **Installer Windows (NSIS):** `nsis/ReactorBench_0.1.0_x64-setup.exe` ($\approx 5\text{ MB}$).
* **Windows Installer (MSI):** `msi/ReactorBench_0.1.0_x64_en-US.msi`.
* **Standalone Portable Binary:** `src-tauri/target/release/reactorbench.exe` (dapat langsung dijalankan tanpa instalasi untuk laboratorium sekolah/kampus luring dengan mode *Offline Deterministic* atau *Gemini BYOK*).

---

## 4. Optional Thin Edge Proxy untuk Demo Publik Tanpa API Key (`api/analyze.ts`)

Agar juri hackathon dapat menguji fitur analisis **Gemini** tanpa harus mengisi API Key mereka sendiri (sekaligus tetap mendukung mode **Gemini BYOK** bagi pengguna yang ingin memakai kunci Google AI Studio pribadi):

1. **Pre-Cached Gemini Responses:** Respons asli Gemini untuk skenario baku pada Misi 1–3 disimpan langsung sebagai JSON statis sehingga tampil dalam $0\text{ ms}$ tanpa memanggil API eksternal.
2. **Stateless Vercel Edge Function ($\approx 35$ baris kode di `api/analyze.ts`):**
   * Membatasi permintaan maksimal $15\text{ request/menit}$ per alamat IP dan menolak ukuran *body* $> 2\text{ KB}$.
   * Memvalidasi skema JSON telemetri agar tidak dapat disalahgunakan sebagai *proxy* obrolan bebas.
   * Menyimpan `GEMINI_API_KEY` **hanya** di *Vercel Environment Variables* (tanpa prefix `VITE_`).

---

## 5. Security & AI OpenBuild Devpost Submission Checklist

Sebelum melakukan *submit* ke **AI OpenBuild** pada **11 Desember 2026 pukul 11:45 WIB** (10 Desember pukul 23:45 EST), pastikan seluruh poin berikut terpenuhi:

### 5.1. Audit Keamanan Kredensial (Wajib)
* [ ] Jalankan pencarian global di repositori (`grep -rn "AIza" .`) dan pastikan **nol** Gemini API key tertanam di kode sumber maupun riwayat *commit* Git.
* [ ] Pastikan tidak ada variabel `.env` berawalan `VITE_` yang berisi kunci API rahasia.
* [ ] Pastikan fitur **Gemini BYOK** di UI menyimpan kunci pengguna hanya di `sessionStorage` / `localStorage` dan menyediakan tombol hapus kunci.

### 5.2. Kelengkapan Halaman Proyek Devpost
* [ ] **Live Interactive URL:** Tautan aplikasi publik (Vercel) yang langsung terbuka tanpa halaman *login*.
* [ ] **Public GitHub Repository + Offline `.exe` Release:** Berisi kode sumber lengkap (`npm`), `README.md` berbahasa Inggris, `ml-training/train_surrogate.py`, `mcp-server/index.ts`, dan lampiran `ReactorBench_x64-setup.exe` di halaman *GitHub Releases*.
* [ ] **Video Demo (Maksimal 2,5 Menit, Bahasa Inggris):**
  * `0:00–0:25`: Pengenalan masalah & arsitektur ringan $60\text{ FPS}$ tanpa login.
  * `0:25–1:15`: Eksperimen *Pump Failure* **Modern PWR/SMR vs Legacy RBMK** (menunjukkan *Client-Side Neural Meltdown Countdown* + diagnosis *Gemini Safety Analyst*).
  * `1:15–1:55`: Simulasi peta *Gaussian Plume*, rotasi arah angin, klik dosis $\text{mSv/jam}$, dan rekomendasi darurat **Gemini IAEA Advisor**.
  * `1:55–2:20`: Tampilan *Gemini BYOK Settings*, modul bukti iklim IPCC, dan tombol **"Run In-Browser Verification"** pada *Benchmark Drawer*.
  * `2:20–2:30`: Ringkasan dampak edukasi sains terbuka dan ajakan mencoba *live demo*.
* [ ] **Dokumentasi Checklist Devpost di Deskripsi Proyek:**
  * Penjelasan arsitektur **Dual-Layer AI** (*Client-Side Neural Surrogate* + *Gemini BYOK / Demo Safety Analyst*).
  * Contoh JSON *Representative Input & Output*.
  * Penjelasan *Testing Strategy* dan minimal 2 *Failure Cases* beserta mitigasinya.
  * Pernyataan transparansi komponen *pre-existing* vs kode yang dibangun selama periode hackathon.