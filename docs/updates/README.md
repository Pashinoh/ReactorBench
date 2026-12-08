# Catatan Pembaruan Proyek (Updates)

Folder ini berisi **catatan pembaruan** ReactorBench: apa yang sudah dikerjakan, keputusan teknis
yang diambil, hasil verifikasinya, dan langkah berikutnya. Tujuannya satu — supaya siapa pun yang
repo ini (manusia atau agent) bisa melanjutkan tanpa membaca ulang seluruh dokumen desain.

## Konvensi

* Satu file untuk satu pembaruan — format: `YYYY-MM-DD_<topik>.md`, contoh: `2026-11-28_hari-1-2.md`.
* File ditulis dalam **bahasa Indonesia**, mengikuti gaya dokumen lain di `docs/`.
* Setiap catatan memuat: status → apa yang berubah → keputusan → verifikasi → langkah berikutnya → risiko.
* Penulis cukup menambahkan file baru; **jangan mengedit catatan lama** — catatan adalah log, bukan
  dokumen hidup.
* Requirement normative hidup di `openspec/specs/` (lokal, tidak di-commit), bukan di sini.
  Folder ini adalah jembatan untuk manusia; rujukan requirement tetap ke OpenSpec.

## Daftar Catatan

| Tanggal | Topik | Ringkasan |
| :--- | :--- | :--- |
| 2026-11-28 | [Hari 1-2: Physics Core](2026-11-28_hari-1-2.md) | Scaffold npm, solver RK4 + lumped termal, Gaussian plume + zona IAEA, 29 test hijau, kalibrasi konstanta, AGENTS.md + CI |
| 2026-11-28 | [Pin Versi Dependensi](2026-11-28_pin-versi-dependensi.md) | Semua dependensi disematkan ke versi stabil eksak; `npm ci` reproducible |
| 2026-11-29 | [Hari 3-4: Neural Surrogate](2026-11-29_hari-3-4.md) | Surrogate MLP 867 parameter (tanpa dependensi baru), dataset dari solver, OOD detector, CI Node 24 |
| 2026-12-02 | [Hari 5-6: Workbench & MCP Lokal](2026-12-02_hari-5-6.md) | Kanvas 5 blok + osiloskop + Smart Inspector (verdict solver & advisory surrogate), MCP server lokal stdio/HTTP + generator konfigurasi 11 klien |
| 2026-12-04 | [Hari 7-8: Animasi Mikro & Peta Dosis](2026-12-04_hari-7-8.md) | 4 animasi mikro Mode 01 (gradien termal, batang kendali, gelembung void, aliran pipa) + Mode 02 IMPACT & MAP (peta survei 24 km x 24 km, grid 200 m, raster dosis, overlay SVG, panel readout) |
| 2026-12-06 | [Hari 9-10: Safety Analyst & Guided Missions](2026-12-06_hari-9-10.md) | Safety Analyst (Zero-Key Demo Cache, Gemini BYOK, Groq BYOK, Offline Fallback), modal `API KEY` (`sessionStorage` saja), dan 3 Guided Missions |
| 2026-12-06 | [Hari 11-12: IPCC Ledger, Verify Tab, URL Share & Tauri](2026-12-06_hari-11-12.md) | Kartu dekarbonisasi IPCC/OWID di Mode 02, sub-tab `Verify & Math`, `SHARE` (`#cfg=...`), serta build desktop Windows Tauri v2 (`.exe` & `.msi`) |
| 2026-12-07 | [Redesign Workbench & P&ID 8 Komponen (PR #6)](2026-12-07_redesign-workbench-8-komponen.md) | Tata letak workbench baru (sidebar kiri + inspector kanan), 8 skema P&ID SVG, `BlockInspector`, `TelemetryBar`, dan HUD viewport |
| 2026-12-08 | [Hari 13: Perbaikan AI Adapter, Duplikasi Komponen, Palet Swiss & Tutorial MCP](2026-12-08_hari-13-perbaikan-ai-mcp-workbench.md) | Fix Gemini 404 (id model live + pemuatan daftar model + kandidat berurutan di proxy), prompt Safety Analyst grounded, komponen duplikat & topologi atas instans, palet warna per jenis, hapus label `60 FPS`, tutorial MCP di website, `vercel.json` + Docker self-host, arsip OpenSpec `day-7-8` |
