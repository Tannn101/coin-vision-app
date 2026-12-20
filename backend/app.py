import base64
import io
import logging
import os
import re
import threading
from pathlib import Path

import cv2
import numpy as np
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from matplotlib.figure import Figure
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

BASE = Path(__file__).resolve().parent
MAX_SIDE = 1280
TEAL_BGR = (110, 118, 15)
BRASS_BGR = (9, 83, 180)
AMBER_BGR = (11, 158, 245)

# Model dilatih pada imgsz=960, jadi inferensi juga sebaiknya 960 (bukan default 640).
YOLO_IMGSZ = 960
YOLO_MAX_DET = 300

app = FastAPI(title="Coin Vision")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

log = logging.getLogger("coin-vision")

_model = None
_model_error = None
_model_path = None
_model_lock = threading.Lock()
_plot_lock = threading.Lock()
_infer_lock = threading.Lock()   # model YOLO tidak aman dipakai bersamaan oleh banyak thread

EXACT_LABEL_MAP = {
    "50": (50, "50 Rupiah"),
    "50 rupiah": (50, "50 Rupiah"),
    "lima puluh": (50, "50 Rupiah"),
    "lima puluh rupiah": (50, "50 Rupiah"),
    "100": (100, "100 Rupiah"),
    "100 rupiah": (100, "100 Rupiah"),
    "seratus": (100, "100 Rupiah"),
    "seratus rupiah": (100, "100 Rupiah"),
    "200": (200, "200 Rupiah"),
    "200 rupiah": (200, "200 Rupiah"),
    "dua ratus": (200, "200 Rupiah"),
    "dua ratus rupiah": (200, "200 Rupiah"),
    "500": (500, "500 Rupiah"),
    "500 rupiah": (500, "500 Rupiah"),
    "lima ratus": (500, "500 Rupiah"),
    "lima ratus rupiah": (500, "500 Rupiah"),
    "1000": (1000, "1000 Rupiah"),
    "1000 rupiah": (1000, "1000 Rupiah"),
    "seribu": (1000, "1000 Rupiah"),
    "seribu rupiah": (1000, "1000 Rupiah"),
    "balik koin": (0, "Balik Koin"),
}

TEXT_NOMINAL_MAP = {
    "lima puluh": 50,
    "seratus": 100,
    "dua ratus": 200,
    "lima ratus": 500,
    "seribu": 1000,
}

VALID_NOMINALS = {50, 100, 200, 500, 1000}


def find_model_path():
    candidates = []
    if os.environ.get("MODEL_PATH"):
        candidates.append(Path(os.environ["MODEL_PATH"]))
    for name in ("best.pt", "weights.pt"):
        candidates += [BASE / name, BASE / "models" / name]
    return next((c for c in candidates if c.is_file()), None)


def get_model():
    global _model, _model_error, _model_path
    with _model_lock:
        if _model is not None:
            return _model
        if _model_error is not None:
            return None

        path = find_model_path()
        if path is None:
            _model_error = "File model (best.pt / weights.pt) tidak ditemukan."
            return None

        try:
            from ultralytics import YOLO

            _model = YOLO(str(path))
            _model_path = path
            _model_error = None
        except ImportError:
            _model_error = "Paket ultralytics belum terpasang."
        except OSError as exc:
            _model_error = (
                f"Gagal memuat pustaka native/PyTorch ({exc}). "
                "Periksa kebijakan Windows Application Control atau instal ulang PyTorch."
            )
        except Exception as exc:
            _model_error = f"Model gagal dimuat: {exc}"
        return _model


def parse_nominal_and_label(raw_label: str) -> tuple[int, str]:
    text = str(raw_label).strip()
    lower = " ".join(text.lower().replace("_", " ").split())

    if lower in EXACT_LABEL_MAP:
        return EXACT_LABEL_MAP[lower]

    if "balik" in lower or "back" in lower:
        return 0, "Balik Koin"

    for phrase, val in TEXT_NOMINAL_MAP.items():
        if phrase in lower:
            return val, f"{val} Rupiah"

    cleaned = lower.replace(".", "").replace(",", "")
    match = re.search(r"\b\d+\b", cleaned)
    if match:
        val = int(match.group())
        if val in VALID_NOMINALS:
            return val, f"{val} Rupiah"
        return 0, text or "Tidak dikenal"

    return 0, text or "Tidak dikenal"


def compute_iou(box_a: list[int], box_b: list[int]) -> float:
    ax1, ay1, ax2, ay2 = box_a
    bx1, by1, bx2, by2 = box_b
    ix1 = max(ax1, bx1)
    iy1 = max(ay1, by1)
    ix2 = min(ax2, bx2)
    iy2 = min(ay2, by2)
    iw = max(0, ix2 - ix1)
    ih = max(0, iy2 - iy1)
    inter = iw * ih
    if inter == 0:
        return 0.0
    area_a = max(0, ax2 - ax1) * max(0, ay2 - ay1)
    area_b = max(0, bx2 - bx1) * max(0, by2 - by1)
    union = area_a + area_b - inter
    if union <= 0:
        return 0.0
    return inter / union


def _same_detection(
    box_a: list[int],
    box_b: list[int],
    iou_threshold: float,
    allow_tile_variance: bool = False,
) -> bool:
    if compute_iou(box_a, box_b) >= iou_threshold:
        return True

    ax1, ay1, ax2, ay2 = box_a
    bx1, by1, bx2, by2 = box_b
    intersection = max(0, min(ax2, bx2) - max(ax1, bx1)) * max(
        0, min(ay2, by2) - max(ay1, by1)
    )
    smaller_area = min(
        max(0, ax2 - ax1) * max(0, ay2 - ay1),
        max(0, bx2 - bx1) * max(0, by2 - by1),
    )
    min_overlap = 0.55 if allow_tile_variance else 0.9
    if smaller_area == 0 or intersection / smaller_area < min_overlap:
        return False

    center_a = ((ax1 + ax2) / 2, (ay1 + ay2) / 2)
    center_b = ((bx1 + bx2) / 2, (by1 + by2) / 2)
    center_distance = np.hypot(center_a[0] - center_b[0], center_a[1] - center_b[1])
    center_tolerance = 0.35 if allow_tile_variance else 0.15
    return center_distance <= center_tolerance * np.sqrt(smaller_area)


def dedup_overlapping_detections(items: list[dict], iou_threshold: float = 0.5) -> list[dict]:
    sorted_items = sorted(items, key=lambda d: d["conf"], reverse=True)
    kept = []
    for cand in sorted_items:
        if any(
            _same_detection(
                cand["box"],
                existing["box"],
                iou_threshold,
                allow_tile_variance=(
                    cand.get("_region") is not None
                    and existing.get("_region") is not None
                    and cand["_region"] != existing["_region"]
                ),
            )
            for existing in kept
        ):
            continue
        kept.append(cand)
    return kept


def _tile_starts(length: int, tile_size: int) -> list[int]:
    if length <= tile_size:
        return [0]
    stride = max(1, int(tile_size * 0.75))
    starts = list(range(0, length - tile_size + 1, stride))
    final_start = length - tile_size
    if starts[-1] != final_start:
        starts.append(final_start)
    return starts


def _inference_regions(img, imgsz: int):
    h, w = img.shape[:2]
    yield img, 0, 0
    if max(h, w) <= imgsz:
        return

    tile_size = max(320, int(imgsz * 0.8))
    tile_w = min(w, tile_size)
    tile_h = min(h, tile_size)
    for y in _tile_starts(h, tile_h):
        for x in _tile_starts(w, tile_w):
            yield img[y : y + tile_h, x : x + tile_w], x, y


def _predict_detections(img, model, conf: float, iou: float, imgsz: int) -> list[dict]:
    found = []
    with _infer_lock:
        for region_index, (region, offset_x, offset_y) in enumerate(_inference_regions(img, imgsz)):
            result = model.predict(
                region,
                imgsz=imgsz,
                conf=conf,
                iou=iou,
                max_det=YOLO_MAX_DET,
                verbose=False,
            )[0]
            for box in result.boxes:
                x1, y1, x2, y2 = (int(v) for v in box.xyxy[0].tolist())
                raw_name = str(model.names[int(box.cls[0])])
                nominal, label = parse_nominal_and_label(raw_name)
                found.append({
                    "box": [x1 + offset_x, y1 + offset_y, x2 + offset_x, y2 + offset_y],
                    "raw_label": raw_name,
                    "label": label,
                    "nominal": nominal,
                    "conf": round(float(box.conf[0]), 3),
                    "_region": region_index,
                })
    detections = dedup_overlapping_detections(found, iou_threshold=iou)[:YOLO_MAX_DET]
    for detection in detections:
        detection.pop("_region", None)
    return detections


def run_yolo(img, conf=0.25, iou=0.6, imgsz=YOLO_IMGSZ):
    model = get_model()
    if model is None:
        return []
    return _predict_detections(img, model, conf, iou, imgsz)


def decode_image(data_url: str):
    if not data_url or "," not in data_url:
        raise ValueError("Gambar tidak terkirim. Pilih foto atau nyalakan kamera dulu.")
    try:
        raw = base64.b64decode(data_url.split(",", 1)[1], validate=True)
    except Exception as exc:
        raise ValueError("Format base64 gambar tidak valid.") from exc

    img = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("File tidak bisa dibaca sebagai gambar. Gunakan JPG, PNG, atau WebP.")

    h, w = img.shape[:2]
    scale = MAX_SIDE / max(h, w)
    if scale < 1:
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    return img


def detect_circles(blur, sensitivity: int):
    h, w = blur.shape[:2]
    m = min(h, w)
    param2 = int(np.clip(105 - sensitivity, 10, 100))
    min_dist = max(12.0, m / 10.0)
    min_radius = max(4, int(m * 0.02))
    max_radius = max(min_radius + 4, int(m * 0.18))

    found = cv2.HoughCircles(
        blur,
        cv2.HOUGH_GRADIENT,
        dp=1.2,
        minDist=min_dist,
        param1=100,
        param2=param2,
        minRadius=min_radius,
        maxRadius=max_radius,
    )
    if found is None:
        return []
    return [(int(x), int(y), int(r)) for x, y, r in np.round(found[0])]


def draw_result(img, circles, boxes):
    out = img.copy()
    if boxes:
        for b in boxes:
            x1, y1, x2, y2 = b["box"]
            is_back = b["label"] == "Balik Koin"
            color = AMBER_BGR if is_back else BRASS_BGR
            center = ((x1 + x2) // 2, (y1 + y2) // 2)
            radius = max(1, min(x2 - x1, y2 - y1) // 2)
            cv2.circle(out, center, radius, color, 2, cv2.LINE_AA)
            text = f'{b["label"]} {b["conf"]:.2f}'
            (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
            top = max(0, y1 - th - 8)
            label_x = max(0, min(out.shape[1] - tw - 8, center[0] - (tw + 8) // 2))
            cv2.rectangle(out, (label_x, top), (label_x + tw + 8, top + th + 6), color, -1)
            cv2.putText(
                out,
                text,
                (label_x + 4, top + th + 1),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.5,
                (255, 255, 255),
                1,
                cv2.LINE_AA,
            )
    else:
        for idx, (x, y, r) in enumerate(circles, 1):
            cv2.circle(out, (x, y), r, TEAL_BGR, 3, cv2.LINE_AA)
            cv2.circle(out, (x, y), 3, TEAL_BGR, -1, cv2.LINE_AA)
            cv2.putText(
                out,
                str(idx),
                (x - 8, max(16, y - r - 6)),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.6,
                TEAL_BGR,
                2,
                cv2.LINE_AA,
            )
    return out


def to_data_url(img, quality=85) -> str:
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, quality])
    if not ok:
        raise RuntimeError("Gagal meng-encode gambar.")
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode()


def make_report(orig, gray, blur, result, kernel: int, total: int, mode_label: str) -> str:
    with _plot_lock:
        fig = Figure(figsize=(16, 4.8), dpi=110, facecolor="#F8F7F4")
        try:
            axes = fig.subplots(1, 4)
            panels = [
                ("Original", cv2.cvtColor(orig, cv2.COLOR_BGR2RGB), None),
                ("Grayscale", gray, "gray"),
                (f"Gaussian Blur {kernel}×{kernel}", blur, "gray"),
                (
                    f"Hasil: {total} keping ({mode_label})",
                    cv2.cvtColor(result, cv2.COLOR_BGR2RGB),
                    None,
                ),
            ]
            for ax, (title, data, cmap) in zip(axes, panels):
                ax.imshow(data, cmap=cmap)
                ax.set_title(title, fontsize=11, color="#18181B")
                ax.axis("off")
            fig.tight_layout()
            buf = io.BytesIO()
            fig.savefig(buf, format="png", facecolor=fig.get_facecolor())
            return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
        finally:
            fig.clear()


class ProcessIn(BaseModel):
    image: str
    kernel: int = Field(9, ge=3, le=31)
    sensitivity: int = Field(55, ge=1, le=100)
    use_yolo: bool = False
    report: bool = False


@app.get("/api/status")
def status():
    model = get_model()
    return {
        "model_available": model is not None,
        "model_file": _model_path.name if _model_path else None,
        "classes": list(model.names.values()) if model is not None else [],
        "error": None if model is not None else _model_error,
    }


def _detect_light(model, img, imgsz: int, conf: float, iou: float) -> dict:
    """Deteksi YOLO saja (tanpa Hough, tanpa 4 gambar base64) untuk kamera live."""
    found = _predict_detections(img, model, conf, iou, imgsz)
    h, w = img.shape[:2]
    for detection in found:
        detection["name"] = detection.pop("raw_label")
        x1, y1, x2, y2 = detection["box"]
        detection["box"] = [
            round(x1 / w, 4),
            round(y1 / h, 4),
            round(x2 / w, 4),
            round(y2 / h, 4),
        ]
    return {"detections": found}


@app.post("/api/detect")
async def detect_light(
    request: Request,
    imgsz: int = Query(YOLO_IMGSZ, ge=320, le=1280),
    conf: float = Query(0.25, ge=0.05, le=0.95),
    iou: float = Query(0.6, ge=0.1, le=0.95),
):
    """Body = berkas JPEG mentah (bukan base64). Dipakai oleh komponen LiveCamera."""
    data = await request.body()
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(status_code=400, detail="Gambar tidak terbaca.")
    h, w = img.shape[:2]
    scale = MAX_SIDE / max(h, w)
    if scale < 1:
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    model = get_model()
    if model is None:
        raise HTTPException(status_code=503, detail=f"Model tidak tersedia: {_model_error}")
    try:
        return await run_in_threadpool(_detect_light, model, img, imgsz, conf, iou)
    except Exception as exc:
        log.exception("Deteksi gagal")
        raise HTTPException(status_code=500, detail=f"Deteksi gagal: {exc}") from exc


@app.post("/api/process")
def process(p: ProcessIn):
    try:
        img = decode_image(p.image)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    kernel = p.kernel if p.kernel % 2 == 1 else p.kernel + 1
    kernel = min(kernel, 31)
    sensitivity = p.sensitivity

    try:
        warnings = []
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        blur = cv2.GaussianBlur(gray, (kernel, kernel), 0)

        circles = detect_circles(blur, sensitivity)
        detections = []
        used_yolo = False

        if p.use_yolo:
            model = get_model()
            if model is None:
                warnings.append(
                    f"Model YOLO tidak tersedia ({_model_error}). Menampilkan hasil Hough Circle."
                )
            else:
                # Dulu: 0.85 - s*0.5 (sensitivitas 55 => ambang 0.575, banyak koin berskor rendah hilang).
                # Sekarang: sensitivitas 55 => ~0.33; sensitivitas 100 => 0.15.
                conf = float(np.clip(0.55 - (sensitivity / 100.0) * 0.40, 0.15, 0.60))
                detections = run_yolo(img, conf=conf, iou=0.6)
                used_yolo = True

        result = draw_result(img, circles, detections if used_yolo else [])
        total = len(detections) if used_yolo else len(circles)

        breakdown = []
        total_value = None
        if used_yolo:
            groups = {}
            for d in detections:
                nom = d["nominal"]
                lbl = "Balik Koin" if nom == 0 and d["label"] == "Balik Koin" else (
                    f"{nom} Rupiah" if nom > 0 else d["label"]
                )
                key = ("balik_koin" if lbl == "Balik Koin" else f"nom_{nom}_{lbl}")
                if key not in groups:
                    groups[key] = {"label": lbl, "nominal": nom, "jumlah": 0, "subtotal": 0}
                groups[key]["jumlah"] += 1
                groups[key]["subtotal"] += nom

            breakdown = sorted(
                groups.values(),
                key=lambda r: (r["nominal"] == 0, r["nominal"], r["label"]),
            )
            total_value = sum(r["subtotal"] for r in breakdown)
            if any(r["label"] == "Balik Koin" for r in breakdown):
                warnings.append("Kelas sisi belakang koin (Balik Koin) dihitung Rp 0.")

        report_url = None
        if p.report:
            report_url = make_report(
                img,
                gray,
                blur,
                result,
                kernel,
                total,
                "YOLO" if used_yolo else "Hough",
            )

        return {
            "count": total,
            "hough_count": len(circles),
            "used_yolo": used_yolo,
            "detections": detections if used_yolo else [],
            "breakdown": breakdown,
            "total_value": total_value,
            "kernel": kernel,
            "size": [img.shape[1], img.shape[0]],
            "warnings": warnings,
            "report": report_url,
            "images": {
                "original": to_data_url(img),
                "gray": to_data_url(gray),
                "blur": to_data_url(blur),
                "result": to_data_url(result),
            },
        }
    except HTTPException:
        raise
    except Exception as exc:
        log.exception("Pemrosesan gagal")
        raise HTTPException(status_code=500, detail=f"Pemrosesan gagal: {exc}") from exc


DIST = BASE.parent / "frontend" / "dist"
if DIST.is_dir():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="web")
else:
    @app.get("/", response_class=HTMLResponse)
    def no_build():
        return (
            "<p style='font-family:sans-serif;padding:2rem'>Frontend belum dibangun. "
            "Jalankan <code>cd frontend && npm install && npm run build</code>, "
            "atau <code>npm run dev</code> untuk mode pengembangan.</p>"
        )


if __name__ == "__main__":
    import uvicorn

    get_model()
    uvicorn.run(app, host="127.0.0.1", port=8000)