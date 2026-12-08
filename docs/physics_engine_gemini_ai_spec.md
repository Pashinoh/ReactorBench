# ReactorBench — Physics Engine & Gemini Dual-Layer AI Specification

Dokumen ini berisi spesifikasi matematis mesin simulasi fisika, konstanta terkalibrasi, arsitektur jaringan saraf sisi klien (*Layer 1 AI*), implementasi **Gemini BYOK AI Adapter** (*Layer 2 AI*), serta skema pengujian otomatis dan dokumentasi *failure cases* untuk **AI OpenBuild**.

---

## 1. Mesin Fisika Reaktor (`src/engine/rk4Solver.ts`)

### 1.1. Persamaan Diferensial Point Kinetics & Keseimbangan Termal

Simulasi menggunakan model *Point Kinetics* 1-grup efektif neutron tertunda yang dikopel dengan persamaan perpindahan panas bahan bakar ($T_f$) ke air pendingin ($T_c$):

$$\frac{dP}{dt} = \frac{\rho(t) - \beta}{\Lambda} P + \lambda C$$

$$\frac{dC}{dt} = \frac{\beta}{\Lambda} P - \lambda C$$

$$m_f c_f \frac{dT_f}{dt} = P(t) - U_A (T_f - T_c)$$

$$m_c c_c \frac{dT_c}{dt} = U_A (T_f - T_c) - \dot{m}_{\text{pump}} c_c (T_c - T_{\text{in}})$$

Reaktivitas total $\rho(t)$ ditentukan oleh posisi batang kendali, aksi darurat SCRAM, umpan balik suhu bahan bakar (Efek Doppler), dan fraksi rongga uap (*void fraction*):

$$\rho(t) = \rho_{\text{rod}} + \rho_{\text{scram}} + \alpha_f (T_f - T_{f0}) + \alpha_v \cdot f_{\text{void}}(T_c)$$

$$f_{\text{void}}(T_c) = \text{clamp}\left(\frac{T_c - T_{\text{boil}}}{T_{\text{dryout}} - T_{\text{boil}}},\ 0,\ 1\right)$$

Daya listrik keluaran dihitung menggunakan efisiensi termal turbin $\eta = 0.33$:

$$P_e(t) = \eta \cdot P(t)$$

### 1.2. Konstanta Kalibrasi Edukasi (`src/data/reactorPresets.json`)

| Parameter | Simbol | Modern PWR / SMR | Legacy RBMK | Satuan |
| :--- | :--- | :--- | :--- | :--- |
| Daya Termal Nominal | $P_0$ | $3000$ ($1000\text{ MW}_{\text{e}}$) | $3000$ ($1000\text{ MW}_{\text{e}}$) | $\text{MW}_{\text{th}}$ |
| Fraksi Neutron Tertunda | $\beta$ | $0.0065$ | $0.0065$ | $-$ |
| Waktu Generasi Neutron | $\Lambda$ | $1.0 \times 10^{-4}$ | $1.0 \times 10^{-4}$ | $\text{s}$ |
| Konstanta Peluruhan Efektif | $\lambda$ | $0.08$ | $0.08$ | $\text{s}^{-1}$ |
| Koefisien Suhu Doppler | $\alpha_f$ | $-2.5 \times 10^{-5}$ | $-1.2 \times 10^{-5}$ | $\Delta k/k\text{ per }^\circ\text{C}$ |
| Koefisien Rongga Uap | $\alpha_v$ | $-2.0 \times 10^{-2}$ | $+3.0 \times 10^{-2}$ | $\Delta k/k\text{ per }100\%\text{ void}$ |
| Suhu Awal Bahan Bakar | $T_{f0}$ | $650$ | $650$ | $^\circ\text{C}$ |
| Suhu Masuk Pendingin | $T_{\text{in}}$ | $290$ | $270$ | $^\circ\text{C}$ |
| Titik Didih Pendingin | $T_{\text{boil}}$ | $335$ (bertekanan tinggi) | $285$ | $^\circ\text{C}$ |
| Titik Kering (*Dryout*) | $T_{\text{dryout}}$ | $435$ | $385$ | $^\circ\text{C}$ |
| Ambang Kerusakan Inti | $T_{\text{melt}}$ | $2200$ | $2200$ | $^\circ\text{C}$ |
| Reaktivitas SCRAM | $\rho_{\text{scram}}$ | $-0.06$ | $-0.04$ | $\Delta k/k$ |

### 1.3. Strategi Integrasi Numerik Anti-Stiff
* Karena $\Lambda = 1.0 \times 10^{-4}\text{ s}$ membuat sistem persamaan menjadi kaku (*stiff*), integrator menggunakan **Runge-Kutta Orde 4 (RK4)** dengan *sub-stepping* tetap $\Delta t = 5 \times 10^{-4}\text{ s}$ ($0.5\text{ ms}$).
* Setiap *frame* tampilan ($16.6\text{ ms}$) mengeksekusi $32$ iterasi *sub-step* internal dengan batas bawah daya $P \ge 10^{-3}\text{ MW}_{\text{th}}$ (sumber neutron latar).

---

## 2. Mesin Dispersi Atmosfer (`src/engine/gaussianPlume.ts`)

### 2.1. Persamaan Gaussian Plume & Parameter Briggs
Konsentrasi partikel radioaktif di permukaan tanah $C(x, y, 0)$ ($\text{Bq/m}^3$) pada jarak searah angin $x > 0$ ($\text{m}$) dan jarak tegak lurus angin $y$ ($\text{m}$):

$$C(x, y, 0) = \frac{Q}{\pi u \sigma_y(x) \sigma_z(x)} \exp\left(-\frac{y^2}{2\sigma_y(x)^2}\right) \exp\left(-\frac{H^2}{2\sigma_z(x)^2}\right)$$

Koefisien dispersi **Briggs (Open Country)** berdasarkan kelas stabilitas **Pasquill-Gifford**:

| Kelas Stabilitas | Kondisi Cuaca | $\sigma_y(x)$ ($\text{m}$) | $\sigma_z(x)$ ($\text{m}$) |
| :--- | :--- | :--- | :--- |
| **A** | Siang terik, angin lemah | $0.22 x (1 + 0.0001 x)^{-1/2}$ | $0.20 x$ |
| **C** | Siang berawan ringan | $0.11 x (1 + 0.0001 x)^{-1/2}$ | $0.08 x (1 + 0.0002 x)^{-1/2}$ |
| **D** | Berawan / berangin sedang | $0.08 x (1 + 0.0001 x)^{-1/2}$ | $0.06 x (1 + 0.0015 x)^{-1/2}$ |
| **F** | Malam cerah, inversi suhu | $0.04 x (1 + 0.0001 x)^{-1/2}$ | $0.016 x (1 + 0.0003 x)^{-1}$ |

### 2.2. Zonasi Protokol IAEA (`ZONE_THRESHOLDS_MS_V_PER_HOUR` di `src/engine/gaussianPlume.ts`)
* **Zona Merah (Evakuasi Segera):** Laju dosis proyeksi $\ge 10\text{ mSv/jam}$ (intervensi evakuasi cepat sebelum puncak paparan).
* **Zona Oranye (*Shelter-in-Place* & Tablet KI):** Laju dosis $1.0\text{--}10\text{ mSv/jam}$ (berlindung di dalam ruangan tertutup dan pemberian blokade tiroid Kalium Iodida).
* **Zona Kuning (Pemantauan & Pembatasan Pangan):** Laju dosis $0.1\text{--}1.0\text{ mSv/jam}$ (pemantauan deposisi tanah dan pembatasan konsumsi susu/sayuran segar).

---

## 3. Layer 1 AI: Client-Side Neural Surrogate (`src/engine/neuralPredictor.ts`)

### 3.1. Arsitektur Jaringan Saraf & Pelatihan (`ml-training/train_surrogate.py`)
* **Topologi MLP:** `Input[8] -> Dense[32, ReLU] -> Dense[16, ReLU] -> Output[3]`.
* **Ukuran Bobot:** $867$ parameter *float32* yang diekspor ke `src/data/modelWeights.json` ($\approx 23\text{ KB}$).
* **Proses Pelatihan:** Skrip Python `train_surrogate.py` membangkitkan $5.000$ skenario acak dari solver RK4 (variasi posisi batang kendali, laju pompa, dan jenis reaktor PWR vs RBMK), lalu melatih model menggunakan *Adam Optimizer* selama $60$ *epoch* dengan fungsi kerugian *Huber Loss*.
* **Inferensi Browser:** Dieksekusi melalui perkalian matriks TypeScript murni tanpa pustaka ML eksternal; tidak ada permintaan jaringan per *frame*, sehingga inferensi tidak menambah latensi yang bergantung pada koneksi.

### 3.2. Vektor Input, Output & Deteksi Out-of-Distribution (OOD)
* **8 Fitur Input Ternormalisasi:**
  1. `archFlag` ($0$ untuk PWR/SMR, $1$ untuk RBMK)
  2. `rodPosition` ($[0, 1]$)
  3. `pumpFlow` ($[0, 1]$)
  4. `thermalPowerNorm` ($P / 6000$)
  5. `fuelTempNorm` ($T_f / 2200$)
  6. `coolantTempNorm` ($T_c / 500$)
  7. `reactivityNorm` ($\rho / 0.02$)
  8. `dFuelTempDtNorm` ($\frac{dT_f}{dt} / 200$)
* **3 Keluaran Prediksi:**
  1. `predictedFuelTemp10s`: Estimasi suhu bahan bakar $10\text{ detik}$ ke depan ($^\circ\text{C}$).
  2. `timeToThresholdSec`: Hitung mundur menuju batas kerusakan inti ($2200^\circ\text{C}$); bernilai `-1` jika stabil.
  3. `optimalRodPos`: Posisi batang kendali yang direkomendasikan untuk fitur **AI Target Stabilizer**.
* **OOD Confidence Score:** Menghitung Z-score absolut terbesar dari delapan fitur terhadap rata-rata dan simpangan baku dataset latih. Di dalam amplop operasi ($Z \le 3$) skor keyakinan menurun perlahan; di luar amplop ($Z > 3$) keyakinan jatuh di bawah $60\%$ dan UI menampilkan label `LOW CONFIDENCE (OOD)`.

---

## 4. Layer 2 AI: BYOK AI Adapter (`src/services/aiAdapter.ts`)

Modul ini menghubungkan ringkasan telemetri simulasi langsung ke **Google Gemini REST API** dan **Groq OpenAI-compatible API** menggunakan `fetch` native browser tanpa SDK eksternal.

### 4.1. Alur Eksekusi Mode AI

| Mode Eksekusi | Endpoint & Mekanisme | Keterangan Keamanan |
| :--- | :--- | :--- |
| **`gemini-byok`** | `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` dengan header `x-goog-api-key: {userApiKey}` dan `generationConfig: { responseMimeType: "application/json" }`. | API Key milik pengguna disimpan hanya di `sessionStorage` browser mereka dan dikirim langsung ke Google. |
| **`groq-byok`** | `POST https://api.groq.com/openai/v1/chat/completions` dengan header `Authorization: Bearer {userApiKey}` dan `response_format: { type: "json_object" }`. | Kunci Groq juga hanya di `sessionStorage` dan dikirim langsung ke `api.groq.com`. |
| **`zero-key-demo`** | Mengecek kamus *pre-cached* respons Gemini asli untuk 3 *Guided Missions*, atau memanggil `POST /api/analyze` (Vercel Edge Function) untuk skenario bebas. | Juri Devpost dapat langsung menguji analisis AI tanpa perlu mengisi API Key. |
| **`offline-fallback`** | Menjalankan fungsi lokal `generateDeterministicBrief(telemetry)` di browser. | Otomatis aktif jika koneksi internet terputus, saat memakai `.exe` luring, jika API Key ditolak (`400/401/403`), kena kuota (`429`), atau id model tidak ditemukan (`404`). Alasan yang tampil menyebut penyebab dan cara memperbaikinya. |

**Kandidat model berurutan:** bila provider membalas `404` (id model mati), adapter mencoba id model live berikutnya milik provider tersebut. `401`, `403`, `429`, dan error jaringan berhenti langsung tanpa mencoba model lain. Daftar id live dapat dimuat dari provider melalui tombol **`LOAD AVAILABLE MODELS`** di modal `API KEY`, karena katalog model berubah cepat.

### 4.2. Contoh Telemetry Grounding Payload & Structured Output Gemini

**Input Payload yang Dikirim ke Gemini (`gemini-3.6-flash`; katalog model dapat berubah, dan daftar live dari provider adalah sumber kebenaran):**

```json
{
  "reactorArchitecture": "LEGACY_RBMK",
  "reactorLabel": "Legacy RBMK",
  "solverStatus": "critical",
  "eventTrigger": "PUMP_FAILURE_AT_85_ROD",
  "telemetry": {
    "timeS": 42.5,
    "thermalPowerMW": 4620,
    "electricPowerMW": 1524.6,
    "fuelTempC": 1840,
    "coolantTempC": 312,
    "voidFraction": 0.78,
    "voidCoefficientAlphaV": 0.03,
    "totalReactivityDeltaK": 0.0072,
    "closedCoolantLoop": false,
    "rodControlConnected": true,
    "gridConnected": true
  },
  "neuralSurrogate": {
    "predictedFuelTemp10sC": 1955,
    "timeToThresholdSec": 4.2,
    "recommendedRodInsertion": 1,
    "confidenceScore": 0.94,
    "oodScore": 0.31,
    "outOfDistribution": false
  },
  "weather": {
    "releaseRateBq": 1e17,
    "releaseHeightM": 30,
    "windSpeedMs": 3.5,
    "windDirectionDeg": 270,
    "pasquillStabilityClass": "F",
    "peakDoseRateMsVPerHour": 12.4,
    "peakZone": "red",
    "peakDownwindKm": 4.5
  }
}
```

**Structured JSON Output dari Gemini (`responseMimeType: "application/json"`):**

```json
{
  "incidentDiagnosis": "Umpan balik rongga uap positif terdeteksi. Hilangnya aliran pompa mendidihkan air pendingin (fraksi uap 78%), menambah reaktivitas +0.0072 sehingga teras RBMK melampaui batas prompt critical (beta = 0.0065).",
  "designComparisonNote": "Pada skenario kehilangan pompa yang sama, Modern PWR/SMR (alpha_v = -0.02) akan kehilangan moderasi neutron dan padam secara pasif.",
  "iaeaEmergencyBrief": {
    "priorityAction": "Aktifkan SCRAM segera dan lakukan evakuasi Zona Merah sejauh 4,5 km ke arah Timur.",
    "shelteringAndKI": "Distribusikan tablet Kalium Iodida (KI) dan berlindung di dalam ruangan hingga radius 14,2 km ke Timur karena inversi malam Kelas F menahan kepulan radiasi dekat permukaan tanah."
  }
}
```

---

## 5. Testing Matrix & Documented Failure Cases (Kriteria 20% Devpost)

### 5.1. Automated Verification Suite (`Vitest` & In-Browser Benchmark)
1. **Test 1 — RK4 Numerical Stability:** Menjalankan simulasi selama $300\text{ detik}$ pada kondisi ekstrem ($100\%$ *control rod* + $0\%$ pompa) dan memverifikasi tidak pernah muncul nilai `NaN` atau `Infinity`.
2. **Test 2 — Inherent Safety Physics Proof:** Memverifikasi bahwa saat pompa dimatikan pada daya nominal $3000\text{ MW}_{\text{th}}$, reaktor **Modern PWR/SMR** turun di bawah $500\text{ MW}_{\text{th}}$ dalam $< 15\text{ detik}$, sedangkan **Legacy RBMK** melonjak melewati $4500\text{ MW}_{\text{th}}$.
3. **Test 3 — Neural Surrogate Accuracy:** Membandingkan prediksi `predictedFuelTemp10s` terhadap solver RK4 eksak pada $100$ sampel uji acak dan memverifikasi *Mean Absolute Error* ($\text{MAE} < 35^\circ\text{C}$).
4. **Test 4 — AI Adapter Resilience:** Memverifikasi bahwa jika API Key ditolak (`400`/`401`/`403`) atau kuota habis (`429`), aplikasi langsung beralih ke *deterministic fallback* tanpa mengganggu simulasi fisika, dan bahwa `404` (id model mati) mencoba model kandidat berikutnya sebelum menyerah.

### 5.2. Documented Failure Cases & Mitigations
* **Failure Case 1 (Neural Surrogate OOD):** Jika pengguna menggerakkan *slider* batang kendali dan pompa secara acak berulang kali dalam milidetik (*step-function* ekstrem di luar trajektori latih), prediksi suhu $10\text{ detik}$ MLP dapat meleset hingga $\pm 45^\circ\text{C}$. *Mitigasi:* Detektor OOD otomatis menurunkan *Confidence Meter* dan mempertahankan solver RK4 sebagai penentu status bahaya utama.
* **Failure Case 2 (Gemini Without Telemetry Grounding):** Tanpa injeksi payload JSON terhitung, model bahasa cenderung memberikan saran evakuasi umum yang mengabaikan stabilitas atmosfer **Pasquill-Gifford**. *Mitigasi:* `systemInstruction` dan `responseSchema` Gemini mengunci keluaran agar hanya merujuk angka dari JSON telemetri dan ambang **IAEA GSR Part 7**.