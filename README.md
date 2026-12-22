---
title: Coin Vision
sdk: docker
app_port: 7860
---

# Coin Vision

Deteksi & penghitung koin langsung dari kamera.
Backend **FastAPI** (OpenCV Hough Circle + YOLO opsional) · Frontend **React + Vite + Tailwind v4**.

## Struktur
    COIN-VISION/
    ├─ Dockerfile              image backend untuk Hugging Face Spaces
    ├─ .dockerignore
    ├─ backend/
    │  ├─ app.py               API dan pemrosesan deteksi
    │  ├─ best.pt              model YOLO enam kelas koin
    │  ├─ cek_model.py         utilitas untuk memeriksa kelas model
    │  └─ requirements.txt
    ├─ frontend/               aplikasi React (Vite)
    │  ├─ src/ (App.jsx, api.js, components/, hooks/)
    │  └─ public/              aset dan konfigurasi PWA
    └─ run.sh                  jalankan backend di Linux/macOS

## Menjalankan backend lokal (Windows)
    cd backend
    python -m venv .venv
    .venv\Scripts\Activate.ps1
    pip install -r requirements.txt
    python -m uvicorn app:app --port 8000

## Mode pengembangan (Node 20+)
    # terminal 1
    cd backend && uvicorn app:app --reload --port 8000
    # terminal 2
    cd frontend && npm install && npm run dev      # http://localhost:5173 (/api diproxy ke :8000)

## Deploy ke Hugging Face Spaces
1. Buat Space baru dengan SDK **Docker**.
2. Push repository ini ke Space. `Dockerfile` di root hanya memasang dan menjalankan backend; frontend tidak dibangun di Hugging Face.
3. Space melayani API di port `7860`. Model `backend/best.pt` ikut dimasukkan ke image.
4. Di pengaturan Environment Variables Vercel, atur `VITE_API_URL` ke URL Space, misalnya `https://<username>-<space-name>.hf.space`, lalu deploy ulang frontend.

## Catatan
- Tanpa `ultralytics`/`best.pt`, aplikasi tetap jalan memakai Hough Circle saja (tanpa nominal rupiah).
- Kamera di browser hanya boleh di `localhost` / `127.0.0.1` atau HTTPS.
- Model lain bisa dipakai lewat variabel lingkungan `MODEL_PATH`.
- Setelah `cd frontend` lalu `npm run build`, frontend dapat dipasang sebagai PWA melalui tombol **Pasang aplikasi** atau menu browser. Instalasi memerlukan HTTPS atau localhost; saat browser tidak menyediakan prompt instalasi, tombol menampilkan petunjuk pemasangan manual. Mode `npm run dev` tidak mengaktifkan service worker.
- PWA menyimpan antarmuka agar dapat dibuka kembali, tetapi deteksi kamera dan pemrosesan gambar tetap memerlukan backend yang berjalan. Hasil deteksi/grafik tetap dapat diunduh dari tombol ekspor.
- Mode **Kamera Live** mendeteksi frame secara otomatis tanpa perlu mengambil foto. Jika model YOLO tidak tersedia, aplikasi memakai deteksi Hough Circle.
- Antarmuka saat ini hanya menampilkan mode Kamera Live; implementasi upload gambar tetap disimpan di kode.
- Deteksi YOLO menjalankan satu inferensi pada seluruh gambar dan menyaring kotak yang sangat tumpang tindih agar satu koin tidak dihitung dua kali.
- Model mendeteksi enam kelas: Rp 50, Rp 100, Rp 200, Rp 500, Rp 1.000, dan sisi balik koin.
