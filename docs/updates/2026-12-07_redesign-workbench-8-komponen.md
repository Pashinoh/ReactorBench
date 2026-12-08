# Pembaruan 2026-12-07 — Redesign Workbench & P&ID 8 Komponen (PR #6)

**Status:** selesai dan terverifikasi · **Branch:** `main` (PR #6, sudah *merge*) · **OpenSpec change:** tidak ada.

---

## 1. Ringkasan

PR #6 mengganti tata letak workbench dan menaikkan skema P&ID dari 5 menjadi 8 komponen. Ini yang mengubah katalog `BlockKind` di `src/engine/topologyEvaluator.ts` menjadi delapan jenis, dan membuat README serta dokumen desain yang masih menyebut "lima blok" menjadi drift.

1. **Tata letak baru.** Sidebar kiri (dock komponen + telemetry) dan inspector kanan, dengan mode yang bisa disembunyikan. `SmartInspector.tsx` dipangkas dan sebagian logikanya pindah ke `BlockInspector.tsx` baru.
2. **Delapan skema P&ID SVG** (`src/components/schematic/`): `ReactorVessel`, `Pressurizer`, `PrimaryPump`, `SteamGenerator`, `Condenser`, `FeedwaterPump`, `TurbineGenerator`, `PowerGrid`, plus `PwrPidSchematic` sebagai tampilan gabungan.
3. **`TelemetryBar.tsx` baru** di pojok kiri bawah: architecture, status SCRAM, dan fraksi rongga.
4. **HUD viewport** dengan `FIT ALL` dan `RESET`, plus kartu `Fault Injection`.

## 2. Verifikasi

| Perintah | Hasil |
| :--- | :--- |
| `npm run test:run` | hijau (23 file, 174 test) pada saat PR #6 di-*merge* |
| `npm run build` | exit 0 |

## 3. Catatan

* Katalog model AI, palet warna per jenis, duplikasi instans, dan penghapusan label `60 FPS` dikerjakan pada Hari 13 dan tercatat di [catatan Hari 13](2026-12-08_hari-13-perbaikan-ai-mcp-workbench.md).
* PR #7 kemudian memulihkan beberapa fitur yang sempat hilang saat redesign (tab `Verify & Math`, `Auto-Stabilize`, `SHARE`, kartu fault, dan HUD viewport).
