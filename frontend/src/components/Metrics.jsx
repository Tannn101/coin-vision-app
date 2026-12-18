const rp = (n) => 'Rp ' + Number(n).toLocaleString('id-ID')

export default function Metrics({ data, reporting, onPng, onReport }) {
  return (
    <section className="metrics" aria-live="polite">
      <div className="metric-card">
        <h2 className="metric-label">Keping terdeteksi</h2>
        <p className="metric-value mono">{data ? data.count : 0}</p>
        <p className="metric-caption mono">
          {data?.live
            ? 'Deteksi kamera langsung'
            : data
              ? (data.used_yolo ? `Hough membandingkan: ${data.hough_count}` : 'Metode: Hough Circle')
              : 'Hasil akan muncul setelah gambar diproses.'}
        </p>
      </div>
      <div className="metric-card">
        <h2 className="metric-label">Total nilai</h2>
        <p className="metric-value metric-value-total mono">
          {data?.used_yolo ? rp(data.total_value) : '—'}
        </p>
        <p className="metric-caption">
          {data?.used_yolo ? 'Dijumlah dari nominal tiap kelas.' : 'Nominal dihitung otomatis saat model tersedia.'}
        </p>
      </div>
      <div className="metric-card metric-details">
        <h2 className="metric-label">Rincian per nominal</h2>
        <ul className="metric-breakdown mono">
          {data?.breakdown?.length ? (
            data.breakdown.map((r) => (
              <li key={r.label}>
                <span className="metric-denomination">{r.label} <span className="muted">× {r.jumlah}</span></span>
                <span className="metric-subtotal">{rp(r.subtotal)}</span>
              </li>
            ))
          ) : (
            <li className="metric-empty muted">{data?.used_yolo ? 'Tidak ada nominal terbaca' : 'Belum ada rincian nominal'}</li>
          )}
        </ul>
        <div className="metric-actions">
          <button className="btn" disabled={!data} onClick={onPng}>Unduh gambar</button>
          <button className="btn" disabled={!data || reporting} onClick={onReport}>
            {reporting ? 'Membuat grafik…' : 'Unduh grafik'}
          </button>
        </div>
      </div>
    </section>
  )
}
