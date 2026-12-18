import { useRef, useState } from 'react'

export default function Sidebar({ theme, onTheme, mode, onMode, fileName, onFile, canRun, onRun, busy, params, onParams, cam, onToggleCam, onCapture, liveDetection, onLiveDetection }) {
  const input = useRef(null)
  const [over, setOver] = useState(false)
  const set = (k, v) => onParams({ ...params, [k]: v })

  return (
    <aside className="side">
      <div className="brand">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Coin Vision</h1>
          <p className="text-sm mt-1 muted">Hitung keping koin dari foto atau kamera.</p>
        </div>
        <button
          className="theme-toggle"
          type="button"
          aria-label={`Aktifkan mode ${theme === 'light' ? 'gelap' : 'terang'}`}
          aria-pressed={theme === 'dark'}
          onClick={onTheme}
        >
          {theme === 'light' ? 'Mode gelap' : 'Mode terang'}
        </button>
      </div>

      <div className="tabs" role="tablist" aria-label="Sumber input">
        <button className="tab" role="tab" aria-selected={mode === 'upload'} onClick={() => onMode('upload')}>Upload Gambar</button>
        <button className="tab" role="tab" aria-selected={mode === 'live'} onClick={() => onMode('live')}>Kamera Live</button>
      </div>

      {mode === 'upload' ? (
        <section className="flex flex-col gap-3">
          <label
            className={`drop${over ? ' over' : ''}`}
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current.click() } }}
            onDragOver={(e) => { e.preventDefault(); setOver(true) }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); onFile(e.dataTransfer.files[0]) }}
          >
            <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { onFile(e.target.files[0]); e.target.value = '' }} />
            <span className="block text-sm font-semibold">Tarik &amp; lepas foto koin di sini</span>
            <span className="block text-xs mt-1 muted">atau klik untuk memilih berkas (JPG, PNG, WebP)</span>
            {fileName && <span className="block mono text-xs mt-3" style={{ color: 'var(--teal)' }}>{fileName}</span>}
          </label>
          <button className="btn primary" disabled={!canRun || busy} onClick={onRun}>Hitung ulang</button>
        </section>
      ) : (
        <section className="flex flex-col gap-3">
          <p className="text-xs muted">
            Letakkan koin di permukaan polos dengan cahaya merata. Deteksi berjalan otomatis saat kamera aktif; foto hanya perlu diambil jika ingin menyimpan hasil tertentu.
          </p>
          {cam.active ? (
            <>
              <button className="btn primary" onClick={onCapture}>Tangkap gambar</button>
              <button className="btn stop" onClick={onToggleCam}>Matikan kamera</button>
            </>
          ) : (
            <button className="btn primary" disabled={busy} onClick={onToggleCam}>
              {canRun ? 'Foto ulang' : 'Nyalakan kamera'}
            </button>
          )}
          <label className="live-detection-setting">
            <input
              type="checkbox"
              checked={liveDetection}
              onChange={(event) => onLiveDetection(event.target.checked)}
            />
            <span>
              <span className="block text-sm font-semibold">Deteksi langsung otomatis</span>
              <span className="block text-xs mt-1 muted">
                Menganalisis frame kamera otomatis tanpa perlu mengambil foto.
              </span>
            </span>
          </label>
        </section>
      )}

      <div className="rule" />

      <section className="flex flex-col gap-5">
        <div>
          <div className="flex items-baseline justify-between">
            <label htmlFor="kernel" className="text-sm font-semibold">Ukuran kernel blur</label>
            <span className="mono text-sm">{params.kernel} × {params.kernel}</span>
          </div>
          <input id="kernel" type="range" min="5" max="15" step="2" value={params.kernel} className="mt-2"
            onChange={(e) => set('kernel', +e.target.value)} />
          <p className="text-xs mt-1 muted">Lebih besar = noise berkurang, tepi koin lebih lunak.</p>
        </div>
        <div>
          <div className="flex items-baseline justify-between">
            <label htmlFor="sens" className="text-sm font-semibold">Sensitivitas deteksi</label>
            <span className="mono text-sm">{params.sensitivity}</span>
          </div>
          <input id="sens" type="range" min="10" max="95" step="1" value={params.sensitivity} className="mt-2"
            onChange={(e) => set('sensitivity', +e.target.value)} />
          <p className="text-xs mt-1 muted">Naikkan jika ada koin terlewat, turunkan jika ada lingkaran palsu.</p>
        </div>
      </section>

      <div className="rule" />
    </aside>
  )
}