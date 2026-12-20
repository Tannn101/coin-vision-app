export const API_BASE = import.meta.env.VITE_API_URL || '';

export async function getStatus() {
  const res = await fetch(`${API_BASE}/api/status`)
  if (!res.ok) throw new Error('Status model tidak bisa dibaca.')
  return res.json()
}

export async function processImage({ image, params, report = false, signal }) {
  const res = await fetch(`${API_BASE}/api/process`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      image,
      kernel: params.kernel,
      sensitivity: params.sensitivity,
      use_yolo: params.useYolo,
      report,
    }),
    signal,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(typeof data.detail === 'string' ? data.detail : `Server menjawab dengan kode ${res.status}.`)
  }
  return data
}

export async function detectFrame(frame, { imgsz = 640, conf = 0.35, signal } = {}) {
  const query = new URLSearchParams({ imgsz: String(imgsz), conf: String(conf) })
  const res = await fetch(`${API_BASE}/api/detect?${query}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg' },
    body: frame,
    signal,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(typeof data.detail === 'string' ? data.detail : `Server menjawab dengan kode ${res.status}.`)
  }
  return data.detections || []
}
