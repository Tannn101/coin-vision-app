# Coin Vision (Frontend)

React + Vite + Tailwind CSS v4. Backend: FastAPI (`app.py`) di port 8000.

## Struktur
    src/
      main.jsx          entry point
      App.jsx           halaman utama, kamera live, dan pemasangan PWA
      api.js            pemanggilan /api/status, /api/process, dan /api/detect
      index.css         tema + Tailwind
      components/       Sidebar.jsx, Metrics.jsx
      hooks/            useCamera.js

## Menjalankan
    # terminal 1 (folder backend)
    uvicorn app:app --reload --port 8000

    # terminal 2 (folder ini)
    npm install
    npm run dev          # http://localhost:5173  (/api diproxy ke :8000)

## Build produksi
    npm run build        # hasil di dist/

## PWA
- Manifest dan service worker tersedia pada build produksi (`npm run build`); buka melalui HTTPS atau localhost untuk memasang aplikasi. Service worker sengaja tidak diaktifkan pada `npm run dev`.
- Antarmuka dapat dibuka dari cache saat offline, tetapi endpoint deteksi tetap memerlukan backend.
- Saat kamera live aktif, frame dideteksi otomatis dan hasilnya dapat diunduh tanpa mengambil foto terlebih dahulu.
