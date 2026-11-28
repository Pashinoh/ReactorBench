# Pembaruan 2026-11-28 — Pin Versi Dependensi

**Status:** selesai dan terverifikasi · **Branch:** `main` · **Ruang lingkup:** `package.json`
(+ `package-lock.json` hasil `npm install`).

---

## 1. Ringkasan

Semua dependensi pernah ditulis dengan tag `latest` (atau range `19` untuk React). Tag `latest`
bergeser sewaktu-waktu, sehingga `npm install` bisa menarik versi berbeda di lain waktu tanpa
perubahan kode — dan `npm ci` di CI bisa gagal karena lockfile tidak sinkron dengan tag itu.

Perubahan ini **menyematkan** (`pin`) setiap dependensi ke versi eksak: tag `latest` yang stabil
pada 2026-11-28. Tidak ada dependensi baru, tidak ada API yang berubah.

## 2. Versi yang Dipin

| Paket | Jenis | Versi pin | Tag asal |
| :--- | :--- | :--- | :--- |
| `react` | dependency | 19.3.1 | `latest` |
| `react-dom` | dependency | 19.3.1 | `latest` |
| `@types/react` | devDependency | 19.3.3 | `latest` |
| `@types/react-dom` | devDependency | 19.3.0 | `latest` |
| `@vitejs/plugin-react` | devDependency | 6.3.0 | `latest` |
| `typescript` | devDependency | 7.0.2 | `latest` |
| `vite` | devDependency | 8.4.0 | `latest` |
| `vitest` | devDependency | 5.1.2 | `latest` |

Tag non-stabil (`next`, `beta`, `rc`, `canary`) sengaja tidak dipakai: tag `latest` adalah rilis
stabil terakhir dari tiap paket.

## 3. Alasan

* **Reproducible:** `npm ci` selalu memasang versi yang sama persis, lokal maupun di CI.
* **Aman terhadap drift:** rilis baru tidak masuk diam-diam; upgrade jadi keputusan tersendiri.
* **Tanpa biaya:** tidak ada paket tambahan, bundle tetap di bawah anggaran 250 KB.

## 4. Verifikasi

| Perintah | Hasil |
| :--- | :--- |
| `npm install` | exit 0, 46 paket, 0 kerentanan |
| `npm run test:run` | **29/29 test hijau** |
| `npm run build` | exit 0, bundle 68,71 kB gzip (anggaran 250 KB) |

`package-lock.json` sudah diperbarui dan memuat versi yang sama persis dengan tabel di atas.

## 5. Cara Upgrade Versi

Upgrade dilakukan eksplisit, satu paket per satu langkah:

```bash
npm install <paket>@<versi> --save-exact
npm run test:run && npm run build
```

Setelah itu, catat perubahannya sebagai pembaruan baru di folder ini.
