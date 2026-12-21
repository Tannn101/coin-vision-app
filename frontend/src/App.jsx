import { useEffect, useRef, useState } from 'react'
import Sidebar from './components/Sidebar.jsx'
import Metrics from './components/Metrics.jsx'
import useCamera from './hooks/useCamera.js'
import { detectFrame, getStatus, processImage } from './api.js'

const STAGES = [
  ['original', 'Original'],
  ['gray', 'Grayscale'],
  ['blur', 'Gaussian Blur'],
  ['result', 'Hasil deteksi'],
]

const DEFAULT_PARAMS = { kernel: 9, sensitivity: 55, useYolo: true }
const LIVE_FRAME_WIDTH = 960
const LIVE_IMGSZ = 960
const LIVE_INTERVAL_MS = 350

function download(url, name) {
  if (!url) return
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
}

function drawDetections(ctx, width, height, detections) {
  ctx.save()
  ctx.font = '600 13px system-ui, sans-serif'
  ctx.textBaseline = 'top'
  for (const detection of detections) {
    const [x1, y1, x2, y2] = detection.box
    const x = x1 * width
    const y = y1 * height
    const boxWidth = (x2 - x1) * width
    const boxHeight = (y2 - y1) * height
    const label = `${detection.label} · ${Math.round(detection.conf * 100)}%`
    const labelWidth = ctx.measureText(label).width + 12
    const labelY = Math.max(0, y - 22)
    const isNonCoin = detection.label === 'Bukan Koin'
    const color = isNonCoin ? '#f59e0b' : '#2BB5A1'
    ctx.strokeStyle = color
    ctx.lineWidth = Math.max(2, width / 400)
    ctx.strokeRect(x, y, boxWidth, boxHeight)
    ctx.fillStyle = isNonCoin ? '#b45309' : '#147D72'
    ctx.fillRect(x, labelY, labelWidth, 20)
    ctx.fillStyle = '#fff'
    ctx.fillText(label, x + 6, labelY + 3)
  }
  ctx.restore()
}

function paintLiveOverlay(canvas, video, detections) {
  const bounds = canvas.getBoundingClientRect()
  const videoBounds = video.getBoundingClientRect()
  if (!bounds.width || !bounds.height || !video.videoWidth) return

  const scale = window.devicePixelRatio || 1
  canvas.width = Math.round(bounds.width * scale)
  canvas.height = Math.round(bounds.height * scale)
  const ctx = canvas.getContext('2d')
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.clearRect(0, 0, bounds.width, bounds.height)
  ctx.save()
  ctx.translate(videoBounds.left - bounds.left, videoBounds.top - bounds.top)
  drawDetections(ctx, videoBounds.width, videoBounds.height, detections)
  ctx.restore()
}

function liveSummary(detections) {
  const groups = new Map()
  for (const detection of detections) {
    const nominal = Number(detection.nominal) || 0
    const label = nominal > 0 ? `${nominal} Rupiah` : detection.label
    const group = groups.get(label) || { label, jumlah: 0, subtotal: 0, nominal }
    group.jumlah += 1
    group.subtotal += nominal
    groups.set(label, group)
  }
  const breakdown = [...groups.values()].sort(
    (a, b) => Number(a.nominal === 0) - Number(b.nominal === 0) || a.nominal - b.nominal
  )
  return {
    count: detections.filter((detection) => detection.label !== 'Bukan Koin').length,
    used_yolo: true,
    live: true,
    total_value: breakdown.reduce((total, item) => total + item.subtotal, 0),
    breakdown,
    warnings: detections.some((detection) => detection.label === 'Bukan Koin')
      ? ['Objek yang terdeteksi sebagai bukan koin tidak dihitung.']
      : [],
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error || new Error('Frame kamera gagal dibaca.'))
    reader.readAsDataURL(blob)
  })
}

function makeLiveSnapshot(blob, detections) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    const objectUrl = URL.createObjectURL(blob)
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = image.naturalWidth
        canvas.height = image.naturalHeight
        const ctx = canvas.getContext('2d')
        ctx.drawImage(image, 0, 0)
        drawDetections(ctx, canvas.width, canvas.height, detections)
        resolve(canvas.toDataURL('image/jpeg', 0.9))
      } catch (error) {
        reject(error)
      } finally {
        URL.revokeObjectURL(objectUrl)
      }
    }
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      reject(new Error('Frame kamera gagal disiapkan untuk diunduh.'))
    }
    image.src = objectUrl
  })
}

function getSavedTheme() {
  try {
    return window.localStorage.getItem('coin-vision-theme') === 'dark' ? 'dark' : 'light'
  } catch (error) {
    console.warn('Preferensi tema tidak dapat dibaca.', error)
    return 'light'
  }
}

export default function App() {
  const cam = useCamera()
  const { active: cameraActive, grab, grabBlob, videoRef, start, stop, info: cameraInfo } = cam
  const [theme, setTheme] = useState(getSavedTheme)
  const [mode, setMode] = useState('upload')
  const [stage, setStage] = useState('result')
  const [params, setParams] = useState(DEFAULT_PARAMS)
  const [tuningOpen, setTuningOpen] = useState(false)
  const [draftParams, setDraftParams] = useState(DEFAULT_PARAMS)
  const [source, setSource] = useState(null)
  const [fileName, setFileName] = useState('')
  const [dropOver, setDropOver] = useState(false)
  const [last, setLast] = useState(null)
  const [busy, setBusy] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [liveDetection, setLiveDetection] = useState(true)
  const [liveDetecting, setLiveDetecting] = useState(false)
  const [liveDetections, setLiveDetections] = useState([])
  const [installAvailable, setInstallAvailable] = useState(false)
  const [installed, setInstalled] = useState(() =>
    window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
  )
  const [installMessage, setInstallMessage] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState(null)
  const [runTick, setRunTick] = useState(0)

  const fileInputRef = useRef(null)
  const reqId = useRef(0)
  const startingRef = useRef(false)
  const overlayRef = useRef(null)
  const liveFrameRef = useRef(null)
  const liveSourceRef = useRef(null)
  const liveDetectionsRef = useRef([])
  const installPromptRef = useRef(null)
  const showVideo = cameraActive && mode === 'live'

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      window.localStorage.setItem('coin-vision-theme', theme)
    } catch (error) {
      console.warn('Preferensi tema tidak dapat disimpan.', error)
    }
  }, [theme])

  useEffect(() => {
    getStatus()
      .then(setStatus)
      .catch(() =>
        setStatus({
          model_available: false,
          error: 'Status model tidak bisa dibaca. Pastikan server berjalan.',
        })
      )
  }, [])

  useEffect(() => {
    const handleInstallPrompt = (event) => {
      event.preventDefault()
      installPromptRef.current = event
      setInstallAvailable(true)
    }
    const handleInstalled = () => {
      installPromptRef.current = null
      setInstallAvailable(false)
      setInstalled(true)
      setInstallMessage('Coin Vision berhasil dipasang di perangkat ini.')
    }

    window.addEventListener('beforeinstallprompt', handleInstallPrompt)
    window.addEventListener('appinstalled', handleInstalled)

    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((registrationError) => {
        console.error('Service worker Coin Vision gagal didaftarkan.', registrationError)
        setInstallMessage('Fitur pemasangan aplikasi belum tersedia. Muat ulang halaman atau gunakan HTTPS.')
      })
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt)
      window.removeEventListener('appinstalled', handleInstalled)
    }
  }, [])

  useEffect(() => {
    if (!source || cameraActive) return
    const id = ++reqId.current
    setBusy(true)
    const t = setTimeout(async () => {
      try {
        const d = await processImage({ image: source, params })
        if (id === reqId.current) {
          setLast(d)
          setError('')
        }
      } catch (e) {
        if (id === reqId.current) setError(e.message || 'Gagal memproses gambar.')
      } finally {
        if (id === reqId.current) setBusy(false)
      }
    }, 250)
    return () => clearTimeout(t)
  }, [source, params, runTick, cameraActive])

  const openTuning = () => {
    setDraftParams(params)
    setTuningOpen(true)
  }

  const saveTuning = (e) => {
    e.preventDefault()
    setParams(draftParams)
    setTuningOpen(false)
  }

  const changeMode = (m) => {
    if (m === 'upload' && cameraActive) {
      stop()
      setLiveDetecting(false)
    }
    if (m === 'upload') {
      liveFrameRef.current = null
      liveSourceRef.current = null
    }
    setDropOver(false)
    setLiveDetections([])
    liveDetectionsRef.current = []
    setError('')
    setMode(m)
  }

  const startCam = async () => {
    if (startingRef.current || cameraActive) return
    startingRef.current = true
    setError('')
    setLast(null)
    setSource(null)
    setFileName('')
    setLiveDetecting(false)
    setLiveDetections([])
    liveDetectionsRef.current = []
    liveFrameRef.current = null
    liveSourceRef.current = null
    try {
      await start()
    } catch (e) {
      setError(e.message || 'Kamera tidak dapat dinyalakan.')
    } finally {
      startingRef.current = false
    }
  }

  const toggleCam = () => {
    if (cameraActive) {
      stop()
      setLiveDetecting(false)
    } else {
      startCam()
    }
  }

  useEffect(() => {
    if (mode === 'live') startCam()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  useEffect(() => {
    if (!showVideo || !liveDetection || !status) return

    let cancelled = false
    let timeoutId
    let controller
    const scan = async () => {
      if (cancelled) return
      setLiveDetecting(true)
      controller = new AbortController()
      let delay = status.model_available ? LIVE_INTERVAL_MS : 1400
      try {
        if (status.model_available) {
          const frame = await grabBlob(LIVE_FRAME_WIDTH, 0.82)
          if (!frame) {
            delay = 200
            return
          }
          const conf = Math.max(0.15, Math.min(0.6, 0.55 - (params.sensitivity / 100) * 0.4))
          const detections = await detectFrame(frame, { imgsz: LIVE_IMGSZ, conf, signal: controller.signal })
          if (cancelled) return
          liveFrameRef.current = frame
          liveSourceRef.current = null
          liveDetectionsRef.current = detections
          setLiveDetections(detections)
          setLast(liveSummary(detections))
        } else {
          const frame = grab(640, 0.72)
          if (!frame) {
            delay = 200
            return
          }
          const result = await processImage({
            image: frame,
            params: { ...params, useYolo: false },
            signal: controller.signal,
          })
          if (cancelled) return
          liveFrameRef.current = null
          liveSourceRef.current = frame
          liveDetectionsRef.current = []
          setLiveDetections([])
          setLast(result)
        }
        if (!cancelled) setError('')
      } catch (scanError) {
        if (scanError.name !== 'AbortError' && !cancelled) {
          setError(scanError.message || 'Deteksi kamera langsung gagal.')
          delay = 1800
        }
      } finally {
        if (!cancelled) {
          setLiveDetecting(false)
          timeoutId = setTimeout(scan, delay)
        }
      }
    }

    scan()
    return () => {
      cancelled = true
      clearTimeout(timeoutId)
      controller?.abort()
    }
  }, [showVideo, liveDetection, status, params, grab, grabBlob])

  useEffect(() => {
    if (!showVideo) return
    const canvas = overlayRef.current
    const video = videoRef.current
    if (!canvas || !video) return

    const paint = () => paintLiveOverlay(canvas, video, liveDetections)
    paint()
    const observer = new ResizeObserver(paint)
    observer.observe(canvas)
    observer.observe(video)
    return () => observer.disconnect()
  }, [showVideo, liveDetections, videoRef])

  const capture = () => {
    const frame = grab(1280, 0.92)
    if (!frame) {
      setError('Kamera belum siap. Tunggu sebentar lalu tekan "Tangkap gambar" lagi.')
      return
    }
    stop()
    setError('')
    setLast(null)
    setFileName('')
    setLiveDetecting(false)
    setLiveDetections([])
    liveDetectionsRef.current = []
    liveFrameRef.current = null
    liveSourceRef.current = null
    setSource(frame)
  }

  const loadFile = (file) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      return setError('Berkas bukan gambar. Pilih JPG, PNG, atau WebP.')
    }
    if (file.size > 20 * 1024 * 1024) {
      return setError('Ukuran berkas melebihi 20 MB. Perkecil fotonya dulu.')
    }
    const fr = new FileReader()
    fr.onerror = () => setError('Berkas gagal dibaca. Coba pilih ulang.')
    fr.onload = () => {
      setError('')
      setFileName(file.name)
      setSource(fr.result)
    }
    fr.readAsDataURL(file)
  }

  const exportReport = async () => {
    setReporting(true)
    try {
      const image = source || liveSourceRef.current || (
        liveFrameRef.current ? await blobToDataUrl(liveFrameRef.current) : null
      )
      if (!image) return
      const reportParams = source ? params : { ...params, useYolo: !!status?.model_available }
      const d = await processImage({ image, params: reportParams, report: true })
      if (d?.report) {
        download(d.report, 'coin-vision-grafik.png')
      }
    } catch (e) {
      setError(e.message || 'Gagal membuat grafik laporan.')
    } finally {
      setReporting(false)
    }
  }

  const downloadResult = async () => {
    if (last?.images?.result) {
      download(last.images.result, 'coin-vision-hasil.jpg')
      return
    }
    if (!liveFrameRef.current) return
    try {
      const snapshot = await makeLiveSnapshot(liveFrameRef.current, liveDetectionsRef.current)
      download(snapshot, 'coin-vision-hasil.jpg')
    } catch (downloadError) {
      setError(downloadError.message || 'Gagal menyiapkan gambar untuk diunduh.')
    }
  }

  const installApp = async () => {
    const prompt = installPromptRef.current
    if (!prompt) {
      setInstallMessage(import.meta.env.PROD
        ? 'Buka menu browser, lalu pilih “Install aplikasi” atau “Tambahkan ke layar utama”.'
        : 'Versi development hanya untuk uji coba. Jalankan npm run build, lalu buka versi produksi untuk memasang PWA.')
      return
    }
    try {
      await prompt.prompt()
      const choice = await prompt.userChoice
      installPromptRef.current = null
      setInstallAvailable(false)
      setInstallMessage(choice.outcome === 'accepted'
        ? 'Pemasangan Coin Vision dimulai.'
        : 'Pemasangan dibatalkan. Anda dapat memasangnya lewat menu browser kapan saja.')
    } catch (installError) {
      setInstallMessage(installError.message || 'Browser gagal memulai pemasangan aplikasi.')
    }
  }

  const notes = []
  if (last && (source || showVideo)) {
    notes.push(...(last.warnings || []))
    if (last.count === 0) {
      notes.unshift(
        'Tidak ada koin terdeteksi. Naikkan sensitivitas, kecilkan kernel, atau pakai latar polos dengan cahaya merata.'
      )
    }
  }

  const previewUrl = last?.images?.[stage] || last?.images?.result || source
  const canPickFile = mode === 'upload' && !showVideo

  return (
    <div className="shell">
      <Sidebar
        theme={theme}
        onTheme={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}
        installed={installed}
        installAvailable={installAvailable}
        onInstall={installApp}
        mode={mode}
        onMode={changeMode}
        fileName={fileName}
      />

      <main className="p-3 sm:p-5 md:p-7 flex flex-col gap-3 min-w-0">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            loadFile(e.target.files[0])
            e.target.value = ''
          }}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="seg" role="group" aria-label="Tahap pemrosesan">
            {STAGES.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={stage === key}
                onClick={() => setStage(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-xs sm:text-sm muted min-w-0">
            {(busy || liveDetecting) && <span className="spin" />}
            {showVideo && liveDetection
              ? <span className="truncate">{liveDetecting ? 'Mendeteksi langsung…' : 'Deteksi otomatis aktif'}</span>
              : last?.size && (
                <span className="mono truncate">
                  {last.size[0]} × {last.size[1]} px · kernel {last.kernel}×{last.kernel}
                </span>
              )}
          </div>
        </div>
        {installMessage && <p className="install-message muted" role="status">{installMessage}</p>}

        {error && <div className="note err break-words">{error}</div>}
        {!error && notes.length > 0 && (
          <div className="note break-words">{notes.join(' ')}</div>
        )}

        <div
          className={`viewport${canPickFile ? ' drop-ready' : ''}${dropOver ? ' over' : ''}`}
          role={canPickFile ? 'button' : undefined}
          tabIndex={canPickFile ? 0 : undefined}
          aria-label={canPickFile ? 'Unggah atau tarik foto koin' : undefined}
          onClick={() => {
            if (canPickFile) fileInputRef.current?.click()
          }}
          onKeyDown={(e) => {
            if (canPickFile && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault()
              fileInputRef.current?.click()
            }
          }}
          onDragOver={(e) => {
            if (!canPickFile) return
            e.preventDefault()
            setDropOver(true)
          }}
          onDragLeave={() => setDropOver(false)}
          onDrop={(e) => {
            if (!canPickFile) return
            e.preventDefault()
            setDropOver(false)
            loadFile(e.dataTransfer.files[0])
          }}
        >
          <video ref={videoRef} autoPlay playsInline muted hidden={!showVideo} />
          <canvas ref={overlayRef} className="live-overlay" hidden={!showVideo} aria-hidden="true" />
          {!showVideo && previewUrl && (
            <img src={previewUrl} alt={`Pratinjau tahap ${stage}`} />
          )}
          {!showVideo && !previewUrl && (
            <div className="text-center px-4 max-w-sm">
              <p className="font-semibold text-sm">Belum ada gambar</p>
              <p className="text-xs mt-1 muted">
                {mode === 'upload'
                  ? 'Ketuk atau tarik foto koin (JPG, PNG, WebP) ke kotak ini.'
                  : 'Kamera sedang disiapkan atau belum aktif.'}
              </p>
            </div>
          )}
        </div>

        {mode === 'upload' ? (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className="btn primary"
              disabled={!source || busy}
              onClick={() => setRunTick((n) => n + 1)}
            >
              Hitung ulang
            </button>
            <button type="button" className="btn" onClick={openTuning}>
              Tools
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {cameraActive ? (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="btn primary" onClick={capture}>
                  Tangkap gambar
                </button>
                <button type="button" className="btn stop" onClick={toggleCam}>
                  Matikan kamera
                </button>
              </div>
            ) : (
              <button type="button" className="btn primary" disabled={busy} onClick={toggleCam}>
                {source ? 'Foto ulang' : 'Nyalakan kamera'}
              </button>
            )}
            <div className="grid grid-cols-[1fr_auto] gap-2 items-center">
              <label className="live-detection-setting">
                <input
                  type="checkbox"
                  checked={liveDetection}
                  onChange={(event) => {
                    const enabled = event.target.checked
                    setLiveDetection(enabled)
                    if (!enabled) setLiveDetecting(false)
                  }}
                />
                <span className="text-xs font-semibold">Pratinjau deteksi otomatis</span>
              </label>
              <button type="button" className="btn !w-auto" onClick={openTuning}>
                Tools
              </button>
            </div>
            {cameraInfo && (
              <small className="mono muted text-center">
                Kamera {cameraInfo.width}×{cameraInfo.height}
                {cameraInfo.fps != null && ` · ${cameraInfo.fps} fps`}
                {cameraInfo.fps != null && cameraInfo.fps < 15 && ' (rendah: tambah cahaya atau cek kamera)'}
              </small>
            )}
            {showVideo && liveDetection && (
              <small className="text-xs muted text-center">
                Pratinjau live lebih ringan; “Tangkap gambar” menjalankan deteksi akhir pada resolusi tinggi.
              </small>
            )}
            {showVideo && !liveDetection && (
              <p className="text-xs muted text-center">Deteksi otomatis dijeda. Kamera tetap menyala.</p>
            )}
          </div>
        )}

        <Metrics
          data={last}
          reporting={reporting}
          onPng={downloadResult}
          onReport={exportReport}
        />
      </main>

      {tuningOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tuning-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTuningOpen(false)
          }}
        >
          <form className="modal-card" onSubmit={saveTuning}>
            <div className="flex items-center justify-between gap-2">
              <h2 id="tuning-title" className="text-base font-bold">Pengaturan deteksi</h2>
              <button
                type="button"
                className="btn !w-auto !py-1 !px-2.5 text-xs"
                onClick={() => setDraftParams((prev) => ({ ...prev, kernel: 9, sensitivity: 55 }))}
              >
                Reset
              </button>
            </div>

            <div>
              <div className="flex justify-between text-xs font-semibold">
                <label htmlFor="modal-kernel">Ukuran kernel blur</label>
                <span className="mono">{draftParams.kernel} × {draftParams.kernel}</span>
              </div>
              <input
                id="modal-kernel"
                type="range"
                min="5"
                max="15"
                step="2"
                value={draftParams.kernel}
                className="mt-2"
                onChange={(e) => setDraftParams((prev) => ({ ...prev, kernel: +e.target.value }))}
              />
              <p className="text-[11px] mt-1 muted">Lebih besar = noise berkurang, tepi koin lebih lunak.</p>
            </div>

            <div>
              <div className="flex justify-between text-xs font-semibold">
                <label htmlFor="modal-sens">Sensitivitas deteksi</label>
                <span className="mono">{draftParams.sensitivity}</span>
              </div>
              <input
                id="modal-sens"
                type="range"
                min="10"
                max="95"
                step="1"
                value={draftParams.sensitivity}
                className="mt-2"
                onChange={(e) => setDraftParams((prev) => ({ ...prev, sensitivity: +e.target.value }))}
              />
              <p className="text-[11px] mt-1 muted">
                Naikkan jika ada koin terlewat, turunkan jika ada lingkaran palsu.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button type="button" className="btn" onClick={() => setTuningOpen(false)}>Batal</button>
              <button type="submit" className="btn primary">Simpan</button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
