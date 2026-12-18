import { useCallback, useEffect, useRef, useState } from 'react'

function cameraMessage(err) {
  switch (err && err.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Izin kamera ditolak. Izinkan kamera lewat ikon gembok di address bar, lalu nyalakan lagi.'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'Kamera tidak ditemukan di perangkat ini.'
    case 'NotReadableError':
      return 'Kamera sedang dipakai aplikasi lain. Tutup aplikasi itu lalu coba lagi.'
    default:
      return 'Kamera gagal dinyalakan: ' + (err && err.message ? err.message : 'sebab tidak diketahui.')
  }
}

export default function useCamera() {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const canvasRef = useRef(null)
  const [active, setActive] = useState(false)
  const [info, setInfo] = useState(null)   // { width, height, fps } kondisi video yang benar-benar tampil

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setActive(false)
    setInfo(null)
  }, [])

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Peramban ini tidak mendukung akses kamera. Buka lewat localhost atau HTTPS.')
    }
    if (!videoRef.current) throw new Error('Elemen video belum siap.')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'environment',
          // 1280x720 (16:9) biasanya tersedia pada 30 fps. Mode 4:3 beresolusi tinggi (1280x960)
          // pada banyak webcam hanya 5-15 fps, ini penyebab umum video terasa patah-patah.
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      })
      streamRef.current = stream
      videoRef.current.srcObject = stream
      await videoRef.current.play()
      setActive(true)
    } catch (err) {
      stop()
      throw new Error(cameraMessage(err))
    }
  }, [stop])

  // Gambar frame video ke canvas bersama (dipakai grab & grabBlob).
  const draw = useCallback((maxWidth) => {
    const v = videoRef.current
    if (!v || !v.videoWidth) return null
    const c = (canvasRef.current ||= document.createElement('canvas'))
    c.width = Math.min(maxWidth, v.videoWidth)
    c.height = Math.round((c.width * v.videoHeight) / v.videoWidth)
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height)
    return c
  }, [])

  // Versi lama (base64), dipertahankan agar kode lain tidak rusak.
  const grab = useCallback((maxWidth = 640, quality = 0.75) => {
    const c = draw(maxWidth)
    return c ? c.toDataURL('image/jpeg', quality) : null
  }, [draw])

  // Versi baru: Blob biner, lebih cepat dan lebih kecil daripada base64.
  const grabBlob = useCallback(
    (maxWidth = 640, quality = 0.8) =>
      new Promise((resolve) => {
        const c = draw(maxWidth)
        if (!c) return resolve(null)
        c.toBlob(resolve, 'image/jpeg', quality)
      }),
    [draw]
  )

  useEffect(() => stop, [stop])

  // Ukur FPS yang benar-benar tampil (tiap 1 detik) agar tahu lag berasal dari kamera atau dari kode.
  useEffect(() => {
    const v = videoRef.current
    if (!active || !v) return
    if (!('requestVideoFrameCallback' in v)) {
      setInfo({ width: v.videoWidth, height: v.videoHeight, fps: null })
      return
    }
    let stopped = false
    let frames = 0
    let t0 = performance.now()
    let id
    const onFrame = () => {
      if (stopped) return
      frames += 1
      const now = performance.now()
      if (now - t0 >= 1000) {
        setInfo({ width: v.videoWidth, height: v.videoHeight, fps: Math.round((frames * 1000) / (now - t0)) })
        frames = 0
        t0 = now
      }
      id = v.requestVideoFrameCallback(onFrame)
    }
    id = v.requestVideoFrameCallback(onFrame)
    return () => { stopped = true; v.cancelVideoFrameCallback?.(id) }
  }, [active])

  return { videoRef, active, info, start, stop, grab, grabBlob }
}
