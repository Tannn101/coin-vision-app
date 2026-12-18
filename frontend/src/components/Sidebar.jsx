export default function Sidebar({
  theme,
  onTheme,
  installed,
  installAvailable,
  onInstall,
  mode,
  onMode,
  fileName,
}) {
  return (
    <aside className="side">
      <div className="brand">
        <div>
          <h1 className="text-base sm:text-lg font-bold tracking-tight">Coin Vision</h1>
          <p className="text-xs muted">Hitung keping koin dari foto atau kamera.</p>
        </div>
        <div className="brand-actions">
          {!installed && (
            <button
              type="button"
              className="icon-btn"
              onClick={onInstall}
              title={installAvailable ? 'Pasang PWA' : 'Unduh aplikasi'}
              aria-label={installAvailable ? 'Pasang PWA' : 'Unduh aplikasi'}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3v12" />
                <path d="m7 10 5 5 5-5" />
                <path d="M5 21h14" />
              </svg>
            </button>
          )}
          <button
            className="theme-toggle"
            type="button"
            aria-pressed={theme === 'dark'}
            onClick={onTheme}
          >
            {theme === 'light' ? 'Mode gelap' : 'Mode terang'}
          </button>
        </div>
      </div>

      <div className="tabs" role="tablist" aria-label="Sumber input">
        <button className="tab" role="tab" aria-selected={mode === 'upload'} onClick={() => onMode('upload')}>
          Upload Gambar
        </button>
        <button className="tab" role="tab" aria-selected={mode === 'live'} onClick={() => onMode('live')}>
          Kamera Live
        </button>
      </div>

      {mode === 'upload' && fileName && (
        <p className="mono text-[11px] truncate" style={{ color: 'var(--teal)' }}>
          {fileName}
        </p>
      )}
    </aside>
  )
}
