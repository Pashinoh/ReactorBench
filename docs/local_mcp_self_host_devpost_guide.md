# ReactorBench — Agent-Agnostic Local MCP, Self-Host, Desktop (.exe) & Devpost Guide

Dokumen ini menjelaskan cara menyiapkan **Agent-Agnostic Local MCP Server** (untuk Antigravity, OpenCode, maupun klien MCP standar lainnya), konfigurasi **Vercel & Docker Self-Hosting** menggunakan **npm**, panduan mengemas aplikasi menjadi installer desktop Windows (`.exe`) melalui **Tauri v2**, serta daftar periksa wajib pengumpulan proyek di **AI OpenBuild (Devpost)**.

---

## 1. Agent-Agnostic Local MCP Server (`mcp-server/index.ts`)

Server MCP lokal berkomunikasi melalui protokol standar `stdio` dan dijalankan **hanya di komputer lokal pengembang atau pengajar** (tidak ikut dikompilasi ke dalam *bundle* web publik maupun `.exe`). Karena menggunakan protokol terbuka **Model Context Protocol**, server ini dapat disambungkan ke **Antigravity**, **OpenCode**, **Claude Code**, **Cursor**, **Windsurf**, maupun *agent* MCP lokal lainnya.

### 1.1. Daftar MCP Resources & Tools

Server terdaftar dengan nama **`reactorbench`** (tanpa garis bawah, supaya parser kebijakan Gemini CLI yang memotong nama pada garis bawah pertama tidak kehilangan targetnya). Tool memakai awalan `reactor_` agar tidak bentrok dengan server MCP lain di mesin yang sama.

| Tipe | Nama | Deskripsi & Validasi |
| :--- | :--- | :--- |
| **Resource** | `reactor://presets` | Membaca `src/data/reactorPresets.json`: konstanta `MODERN_PWR` dan `LEGACY_RBMK` beserta aturan penurunannya. |
| **Tool** | `reactor_simulate` | Menjalankan solver RK4 *headless* selama durasi yang diminta: keadaan akhir, nilai ekstrem yang teramati, status solver, dan vonis kestabilan. Nilai non-finite dilaporkan sebagai *unstable* beserta kuantitas penyebabnya. **Read-only.** |
| **Tool** | `reactor_validate_surrogate` | Membandingkan surrogate_commit dengan solver persis pada skenario berbiji tetap (sampler yang sama dengan generator dataset, termasuk penolakan skenario di luar envelope): MAE, *baseline* prediktor konstan, dan vonis terhadap anggaran akurasi (MAE < 35 °C **dan** MAE < 0,5 × baseline). **Read-only.** |
| **Tool** | `reactor_update_preset` | Pembaruan konstanta preset secara terbimbing: patch berjamak (`{ "initialFuelTempC": 652 }`), *dry run* secara bawaan, **menolak** patch yang melanggar invarian *steady-state* (nama aturan disebut, berkas tidak diubah), penulisan atomik, dan respons menyebut perintah verifikasi `npm run test:run`. **Destructive.** |

Instruksi server menyatakan bahwa solver RK4 deterministik adalah kebenaran fisika dan menentukan status keselamatan, sedangkan surrogate neural hanya memberi saran.

### 1.2. Konfigurasi Klien MCP Lokal (dihasilkan per-klien)

Klien MCP lokal **tidak** memakai satu blok JSON yang sama: mereka berbeda lokasi berkas, nama kunci, dan nama field entri. Karena itu konfigurasi dibuat per-klien oleh satu generator, bukan ditulis tangan.

```bash
npm run mcp:build                  # bangun server sekali (node mcp-server/.dist/index.js)
npm run mcp:setup                  # cetak blok semua klien (tidak menulis berkas)
npm run mcp:setup -- --print opencode
npm run mcp:setup -- --write claude-desktop
```

`--write <klien>` menggabungkan satu blok ke berkas konfigurasi klien itu **tanpa** mengubah pengaturan lain yang sudah ada di dalamnya. Bila build server belum ada, generator melaporkannya dan menyebut perintah build-nya, bukan menulis konfigurasi yang tidak bisa dijalankan.

| Klien | Berkas konfigurasi | Kunci | Field entri proses lokal |
| :--- | :--- | :--- | :--- |
| Claude Desktop | `%APPDATA%\Claude\claude_desktop_config.json` | `mcpServers` | `command`, `args`, `env` |
| Claude Code | `.mcp.json` (proyek), `~/.claude.json` (pengguna) | `mcpServers` | `command`, `args`, `env` |
| Cursor | `.cursor/mcp.json`, `~/.cursor/mcp.json` | `mcpServers` | `command`, `args`, `env`, `envFile` |
| VS Code (Copilot) | `.vscode/mcp.json`, profil pengguna | `servers` (bentuk portabel `mcpServers` juga dibaca) | `type: "stdio"`, `command`, `args`, `cwd`, `env`, `envFile` |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` | `mcpServers` | `command`, `args`, `env` |
| Gemini CLI | `~/.gemini/settings.json`, `.gemini/settings.json` | `mcpServers` | `command`, `args`, `env`, `cwd`, `timeout` |
| Antigravity | `~/.gemini/config/mcp_config.json`, `<workspace>/.agents/mcp_config.json` | `mcpServers` | `command`, `args`, `env` |
| OpenCode | `~/.config/opencode/opencode.json`, `opencode.json` | `mcp.servers` | `type: "local"`, `command[]`, `cwd`, `environment`, `protocol: "legacy"` |
| Codex CLI | `~/.codex/config.toml` | `mcp_servers.reactorbench` | `command`, `args`, `env`, `startup_timeout_sec` |
| Zed | `~/.config/zed/settings.json` | `context_servers` | `command`, `args`, `env` |
| Cline | `cline mcp add reactorbench -- <command>` | — | diisikan lewat CLI, bukan berkas |

Semua entri lokal memanggil `node` dengan **path absolut** ke `mcp-server/.dist/index.js`: tidak ada `npx`, tidak ada `tsx`, dan tidak ada pemasangan jaringan saat klien disambungkan. Konfigurasi OpenCode memakai `protocol: "legacy"` supaya klien tidak menunggu *probe* revisi protokol terbaru sebelum jatuh ke *handshake* klasik.

Mode opsional **Streamable HTTP** menyajikan antarmuka yang sama di `127.0.0.1` (default port 3000) untuk klien yang dikonfigurasi dengan URL; transport SSE yang sudah usang tidak ditawarkan.

---

## 2. Public Deployment (Vercel) & Self-Hosting (Docker)

### 2.1. Konfigurasi Keamanan Vercel (`vercel.json`)

`vercel.json` sudah ada di akar proyek dan mengunci *Content Security Policy* (CSP), mencegah XSS pada penyandian URL Hash (`/#cfg=...`), serta membatasi koneksi keluar hanya ke dua endpoint AI yang memang dipakai aplikasi:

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
          "value": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://generativelanguage.googleapis.com https://api.groq.com;"
        }
      ]
    }
  ]
}
```

Kedua host AI **wajib** ada di `connect-src`: jalur BYOK Gemini memanggil `generativelanguage.googleapis.com` langsung dari browser, dan jalur BYOK Groq memanggil `api.groq.com`. Tanpa salah satunya, permintaan BYOK diblokir browser sebelum sampai ke server. Tidak ada host tile peta di CSP karena Mode 02 memakai grid survei skematis tanpa basemap.

### 2.2. Multi-Stage Dockerfile ($\approx 20\text{ MB}$ Final Image)

Karena seluruh mesin simulasi dan inferensi neural berjalan di sisi klien, *self-hosting* mandiri hanya membutuhkan web server statis `nginx:alpine`. File `Dockerfile` di akar repo sudah memakai Node 24 (Vite 8 dan Vitest 5 tidak mendukung Node 20), menjalankan `npm run test:run && npm run build` seperti CI, lalu menyalin `dist/` ke image `nginx:alpine`:

```dockerfile
FROM node:24-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run test:run && npm run build

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
```

File `.dockerignore` supaya `node_modules/`, `dist/`, `.git/`, `openspec/`, dan `src-tauri/target/` tidak ikut ter-copy ke context build.

### 2.3. Konfigurasi `nginx.conf` (Gzip, Cache & SPA Routing)

File `nginx.conf` di akar repo:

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

File `docker-compose.yml` di akar repo. Jalankan secara mandiri di VPS atau jaringan lokal kampus dengan perintah `docker compose up -d`:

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
2. **Stateless Vercel Edge Function (`api/analyze.ts`):**
   * Membatasi permintaan maksimal $15\text{ request/menit}$ per alamat IP dan menolak ukuran *body* $> 4\text{ KB}$.
   * Memvalidasi skema JSON telemetri agar tidak dapat disalahgunakan sebagai *proxy* obrolan bebas.
   * Menyimpan `GEMINI_API_KEY` dan `GROQ_API_KEY` **hanya** di *Vercel Environment Variables* (tanpa prefix `VITE_`).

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
  * `0:00–0:25`: Pengenalan masalah & arsitektur ringan *real-time* tanpa login.
  * `0:25–1:15`: Eksperimen *Pump Failure* **Modern PWR/SMR vs Legacy RBMK** (menunjukkan *Client-Side Neural Meltdown Countdown* + diagnosis *Gemini Safety Analyst*).
  * `1:15–1:55`: Simulasi peta *Gaussian Plume*, rotasi arah angin, klik dosis $\text{mSv/jam}$, dan rekomendasi darurat **Gemini IAEA Advisor**.
  * `1:55–2:20`: Tampilan *Gemini BYOK Settings*, modul bukti iklim IPCC, dan tombol **"Run In-Browser Verification"** pada *Benchmark Drawer*.
  * `2:20–2:30`: Ringkasan dampak edukasi sains terbuka dan ajakan mencoba *live demo*.
* [ ] **Dokumentasi Checklist Devpost di Deskripsi Proyek:**
  * Penjelasan arsitektur **Dual-Layer AI** (*Client-Side Neural Surrogate* + *Gemini BYOK / Demo Safety Analyst*).
  * Contoh JSON *Representative Input & Output*.
  * Penjelasan *Testing Strategy* dan minimal 2 *Failure Cases* beserta mitigasinya.
  * Pernyataan transparansi komponen *pre-existing* vs kode yang dibangun selama periode hackathon.