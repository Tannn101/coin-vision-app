const rp = (n) => 'Rp ' + Number(n).toLocaleString('id-ID')

export default function Metrics({ data, reporting, onPng, onReport }) {
  return (
    <section className="metrics" aria-live="polite">
      <div className="metric-card">
        <h2 className="metric-label">Keping</h2>
        <p className="metric-value mono">{data ? data.count : 0}</p>
        <p className="metric-caption">
          {data?.live ? 'Live' : data ? (data.used_yolo ? `Hough: ${data.hough_count}` : 'Hough') : 'Menunggu proses'}
        </p>
      </div>

      <div className="metric-card">
        <h2 className="metric-label">Total nilai</h2>
        <p className="metric-value metric-value-total mono">
          {data?.used_yolo ? rp(data.total_value) : '—'}
        </p>
        <p className="metric-caption">
          {data?.used_yolo ? 'Total nominal' : 'Otomatis saat model aktif'}
        </p>
      </div>

      <div className="metric-card metric-details">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="metric-label">Rincian nominal</h2>
          {!data?.breakdown?.length && (
            <span className="text-[11px] muted">
              {data?.used_yolo ? 'Kosong' : 'Belum ada'}
            </span>
          )}
        </div>
        {data?.breakdown?.length > 0 && (
          <ul className="metric-breakdown mono">
            {data.breakdown.map((r) => (
              <li key={r.label}>
                <span>{r.label} × {r.jumlah}</span>
                <span className="font-semibold">{rp(r.subtotal)}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="metric-actions">
          <button className="btn" disabled={!data} onClick={onPng}>Unduh gambar</button>
          <button className="btn" disabled={!data || reporting} onClick={onReport}>
            {reporting ? 'Membuat…' : 'Unduh grafik'}
          </button>
        </div>
      </div>
    </section>
  )
}
