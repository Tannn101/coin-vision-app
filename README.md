# Coin Vision

Deteksi & penghitung koin dari foto/kamera.
Backend **FastAPI** (OpenCV Hough Circle + YOLO opsional) · Frontend **React + Vite + Tailwind v4**.

## Struktur
    COIN-VISION/
    ├─ backend/
    │  ├─ app.py             API: GET /api/status, POST /api/process (+ menyajikan frontend/dist)
    │  ├─ weights.pt         model YOLO klasifikasi nominal rupiah
    │  └─ requirements.txt
    ├─ frontend/             template React (Vite)
    │  ├─ src/ (App.jsx, api.js, components/, hooks/)
    │  └─ dist/              hasil build (sudah disertakan)
    ├─ run.bat / run.sh      jalankan aplikasi (cukup Python)
    ├─ dev.bat               mode pengembangan (hot reload)
    └─ build-frontend.bat    build ulang frontend

## Cara tercepat (Windows)
1. Install Python 3.10–3.12 (centang "Add to PATH").
2. Klik dua kali **run.bat** → pertama kali memasang dependensi, lalu browser terbuka di http://127.0.0.1:8000.

## Manual
    cd backend
    python -m venv .venv
    .venv\Scripts\activate          # Linux/macOS: source .venv/bin/activate
    pip install -r requirements.txt
    uvicorn app:app --port 8000     # buka http://127.0.0.1:8000

## Mode pengembangan (Node 20+)
    # terminal 1
    cd backend && uvicorn app:app --reload --port 8000
    # terminal 2
    cd frontend && npm install && npm run dev      # http://localhost:5173 (/api diproxy ke :8000)

## Catatan
- Tanpa `ultralytics`/`weights.pt`, aplikasi tetap jalan memakai Hough Circle saja (tanpa nominal rupiah).
- Kamera di browser hanya boleh di `localhost` / `127.0.0.1` atau HTTPS.
- Model lain bisa dipakai lewat variabel lingkungan `MODEL_PATH`.
- Setelah `cd frontend` lalu `npm run build`, frontend dapat dipasang sebagai PWA melalui tombol **Pasang aplikasi** atau menu browser. Instalasi memerlukan HTTPS atau localhost; saat browser tidak menyediakan prompt instalasi, tombol menampilkan petunjuk pemasangan manual. Mode `npm run dev` tidak mengaktifkan service worker.
- PWA menyimpan antarmuka agar dapat dibuka kembali, tetapi deteksi kamera dan pemrosesan gambar tetap memerlukan backend yang berjalan. Hasil deteksi/grafik tetap dapat diunduh dari tombol ekspor.
- Mode **Kamera Live** mendeteksi frame secara otomatis tanpa perlu mengambil foto. Jika model YOLO tidak tersedia, aplikasi memakai deteksi Hough Circle.
