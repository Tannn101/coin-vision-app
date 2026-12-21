import { useCallback, useEffect, useRef, useState } from 'react'
import { API_BASE } from '../api.js'
import useCamera from '../hooks/useCamera'

const FINAL_SIZE = 1280         // lebar foto yang ditangkap
const FINAL_IMGSZ = 960         // sama dengan ukuran inferensi model
const LIVE = { width: 640, quality: 0.7, imgsz: 640, conf: 0.35 }   // hanya untuk pratinjau opsional
const MIN_INTERVAL_MS = 400
const STABLE_FRAMES = 5
const DOUBT_BELOW = 0.5

const rupiah = (n) => 'Rp ' + n.toLocaleString('id-ID')
const signature = (dets) => dets.map((d) => d.label).sort().join('|')

function paint(canvas, mediaEl, dets) {
  if (!canvas || !mediaEl) return
  const w = mediaEl.clientWidth
  const h = mediaEl.clientHeight
  if (!w || !h) return
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, w, h)
  ctx.font = '12px sans-serif'
  ctx.textBaseline = 'top'
  for (const d of dets) {
    const [x1, y1, x2, y2] = d.box
    const isNonCoin = d.label === 'Bukan Koin'
    const doubt = d.conf < DOUBT_BELOW
    const color = isNonCoin || doubt ? '#f59e0b' : '#16a34a'
    ctx.strokeStyle = color
    ctx.lineWidth = 2
    ctx.strokeRect(x1 * w, y1 * h, (x2 - x1) * w, (y2 - y1) * h)
    const label = `${d.label.replace(' Rupiah', '')} ${Math.round(d.conf * 100)}%`
    const tw = ctx.measureText(label).width + 6
    const labelY = Math.max(0, y1 * h - 16)
    ctx.fillStyle = color
    ctx.fillRect(x1 * w, labelY, tw, 16)
    ctx.fillStyle = '#fff'
    ctx.fillText(label, x1 * w + 3, labelY + 1)
  }
}

async function detect(blob, { imgsz, conf }, signal) {
  const res = await fetch(`${API_BASE}/api/detect?imgsz=${imgsz}&conf=${conf}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg' },
    body: blob,
    signal,
  })
  if (!res.ok) {
    let msg = 'Server menjawab ' + res.status
    try { msg = (await res.json()).detail || msg } catch { /* abaikan */ }
    throw new Error(msg)
  }
  return (await res.json()).detections || []
}

export default function LiveCamera() {
  const { videoRef, active, start, stop, grabBlob } = useCamera()
  const overlayRef = useRef(null)
  const imgRef = useRef(null)
  const abortRef = useRef(null)
  const blobRef = useRef(null)      // foto terakhir (untuk deteksi ulang)
  const urlRef = useRef(null)
  const liveOnRef = useRef(false)
  const autoRef = useRef(false)

  const [phase, setPhase] = useState('idle')   // idle | live | busy | final
  const [photo, setPhoto] = useState(null)     // URL foto yang ditangkap
  const [dets, setDets] = useState([])         // hasil deteksi foto
  const [live, setLive] = useState([])         // hasil pratinjau (opsional)
  const [conf, setConf] = useState(0.25)       // ambang skor untuk foto
  const [liveOn, setLiveOn] = useState(false)  // pratinjau deteksi, default MATI agar kamera mulus
  const [auto, setAuto] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { liveOnRef.current = liveOn }, [liveOn])
  useEffect(() => { autoRef.current = auto }, [auto])

  const runDetect = useCallback(async (c) => {
    if (!blobRef.current) return
    setPhase('busy'); setError('')
    abortRef.current?.abort()
    const ctl = new AbortController()
    abortRef.current = ctl
    try {
      setDets(await detect(blobRef.current, { imgsz: FINAL_IMGSZ, conf: c }, ctl.signal))
    } catch (e) {
      if (e.name !== 'AbortError') setError('Deteksi gagal: ' + e.message)
    }
    setPhase('final')
  }, [])

  // Seperti kamera foto: ambil 1 gambar, bekukan, lalu deteksi sekali.
  const takePhoto = useCallback(async () => {
    const blob = await grabBlob(FINAL_SIZE, 0.92)   // ambil SEBELUM kamera dimatikan
    if (!blob) { setError('Kamera belum siap, tunggu sebentar.'); return }
    abortRef.current?.abort()
    stop()
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    blobRef.current = blob
    urlRef.current = URL.createObjectURL(blob)
    setPhoto(urlRef.current); setDets([]); setLive([])
    await runDetect(conf)
  }, [grabBlob, stop, runDetect, conf])

  // Pratinjau deteksi (OPSIONAL). Frame berikutnya dikirim hanya setelah hasil sebelumnya kembali.
  useEffect(() => {
    if (phase !== 'live' || !active || !liveOn) return
    let cancelled = false
    const ctl = new AbortController()
    const history = []
    ;(async () => {
      while (!cancelled) {
        const t0 = performance.now()
        const blob = await grabBlob(LIVE.width, LIVE.quality)
        if (blob) {
          try {
            const d = await detect(blob, LIVE, ctl.signal)
            if (cancelled) break
            setLive(d)
            history.push(signature(d))
            if (history.length > STABLE_FRAMES) history.shift()
            const stable = history.length === STABLE_FRAMES && d.length > 0 && history.every((s) => s === history[0])
            if (stable && autoRef.current) { await takePhoto(); break }
          } catch (e) {
            if (e.name === 'AbortError') break
          }
        }
        await new Promise((r) => setTimeout(r, Math.max(0, MIN_INTERVAL_MS - (performance.now() - t0))))
      }
    })()
    return () => { cancelled = true; ctl.abort() }
  }, [phase, active, liveOn, grabBlob, takePhoto])

  // Gambar kotak
  useEffect(() => {
    if (phase === 'live') paint(overlayRef.current, videoRef.current, liveOn ? live : [])
  }, [phase, live, liveOn, videoRef])

  useEffect(() => {
    if (!photo || phase === 'live') return
    const img = imgRef.current
    const go = () => paint(overlayRef.current, img, dets)
    if (img?.complete) go()
    img?.addEventListener('load', go)
    window.addEventListener('resize', go)
    return () => { img?.removeEventListener('load', go); window.removeEventListener('resize', go) }
  }, [phase, photo, dets])

  useEffect(() => () => {
    abortRef.current?.abort()
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
  }, [])

  const onStart = async () => {
    setError(''); setLive([]); setDets([]); setPhoto(null)
    try { await start(); setPhase('live') } catch (e) { setError(e.message); setPhase('idle') }
  }
  const onStop = () => { abortRef.current?.abort(); stop(); setLive([]); setPhase('idle') }

  // Ringkasan
  const groups = {}
  for (const d of dets) {
    groups[d.label] ||= { n: 0, nominal: d.nominal }
    groups[d.label].n += 1
  }
  const total = dets.reduce((s, d) => s + d.nominal, 0)
  const doubtful = dets.filter((d) => d.label !== 'Bukan Koin' && d.conf < DOUBT_BELOW).length
  const nonCoinCount = dets.filter((d) => d.label === 'Bukan Koin').length
  const coinCount = dets.length - nonCoinCount
  const garuda = groups['Balik Koin']?.n || 0
  const showPhoto = photo && phase !== 'live'

  return (
    <div style={{ maxWidth: 720, margin: '0 auto' }}>
      <div style={{ position: 'relative', background: '#111', borderRadius: 8, overflow: 'hidden', minHeight: 200 }}>
        <video ref={videoRef} playsInline muted style={{ width: '100%', display: phase === 'live' ? 'block' : 'none' }} />
        {showPhoto && <img ref={imgRef} src={photo} alt="Foto koin" style={{ width: '100%', display: 'block' }} />}
        <canvas ref={overlayRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
        {phase === 'busy' && (
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#fff', background: '#0007' }}>
            Mendeteksi…
          </div>
        )}
        {phase === 'idle' && !photo && (
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#aaa' }}>
            Kamera belum menyala
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        {(phase === 'idle' || phase === 'final') && (
          <button onClick={onStart}>{photo ? 'Foto ulang' : 'Nyalakan kamera'}</button>
        )}
        {phase === 'live' && (
          <>
            <button onClick={takePhoto} style={{ fontWeight: 700 }}>Ambil foto</button>
            <button onClick={onStop}>Matikan kamera</button>
            <label>
              <input type="checkbox" checked={liveOn} onChange={(e) => setLiveOn(e.target.checked)} /> Pratinjau deteksi (lebih berat)
            </label>
            {liveOn && (
              <label>
                <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Ambil otomatis saat stabil
              </label>
            )}
            {liveOn && <span>{live.length} koin terlihat</span>}
          </>
        )}
      </div>

      {error && <p style={{ color: '#b91c1c' }}>{error}</p>}

      {phase === 'final' && (
        <div style={{ marginTop: 16 }}>
          <h3>{coinCount} koin · {rupiah(total)}</h3>
          {Object.entries(groups)
            .sort((a, b) => a[1].nominal - b[1].nominal)
            .map(([label, g]) => (
              <div key={label}>{label} × {g.n} = {rupiah(g.n * g.nominal)}</div>
            ))}
          {garuda > 0 && <p>{garuda} sisi Garuda/tokoh tidak dihitung nilainya (nominal belum pasti).</p>}
          {nonCoinCount > 0 && <p>{nonCoinCount} objek terdeteksi sebagai bukan koin dan tidak dihitung.</p>}
          {doubtful > 0 && (
            <p style={{ color: '#b45309' }}>
              {doubtful} tebakan berskor rendah (kotak oranye). Periksa manual: model bisa salah walau skornya tinggi.
            </p>
          )}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <label>
              Ambang skor {conf.toFixed(2)}{' '}
              <input type="range" min="0.1" max="0.6" step="0.05" value={conf} onChange={(e) => setConf(Number(e.target.value))} />
            </label>
            <button onClick={() => runDetect(conf)}>Deteksi ulang foto ini</button>
          </div>
          <small>Turunkan ambang jika ada koin terlewat, naikkan jika ada kotak palsu (misalnya tutup botol).</small>
        </div>
      )}
    </div>
  )
}