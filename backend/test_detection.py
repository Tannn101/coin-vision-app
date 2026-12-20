import unittest
from types import SimpleNamespace

import numpy as np

from backend.app import _inference_regions, _predict_detections, dedup_overlapping_detections


class FakeBox:
    def __init__(self, coordinates, confidence):
        self.xyxy = [np.array(coordinates, dtype=float)]
        self.cls = [0]
        self.conf = [confidence]


class FakeModel:
    names = {0: "100 Rupiah"}

    def __init__(self):
        self.calls = 0

    def predict(self, image, **kwargs):
        if self.calls == 2:
            coordinates = [113, 220, 213, 320]
        else:
            coordinates = [600, 200, 700, 300]
        self.calls += 1
        result = SimpleNamespace(boxes=[FakeBox(coordinates, 0.8)])
        return [result]


class DetectionTests(unittest.TestCase):
    def test_large_image_uses_overlapping_tiles(self):
        image = np.zeros((720, 1280, 3), dtype=np.uint8)
        regions = list(_inference_regions(image, 960))

        self.assertEqual(len(regions), 3)
        self.assertEqual([(x, y) for _, x, y in regions], [(0, 0), (0, 0), (512, 0)])

    def test_tile_detections_are_mapped_and_deduplicated(self):
        image = np.zeros((720, 1280, 3), dtype=np.uint8)
        model = FakeModel()

        detections = _predict_detections(image, model, 0.25, 0.6, 960)

        self.assertEqual(model.calls, 3)
        self.assertEqual(len(detections), 1)
        self.assertEqual(detections[0]["box"], [600, 200, 700, 300])
        self.assertNotIn("_region", detections[0])

    def test_dedup_removes_nested_duplicate_but_keeps_adjacent_coin(self):
        items = [
            {"box": [0, 0, 100, 100], "conf": 0.9},
            {"box": [15, 15, 85, 85], "conf": 0.8},
            {"box": [70, 0, 170, 100], "conf": 0.7},
        ]

        kept = dedup_overlapping_detections(items, iou_threshold=0.6)

        self.assertEqual(len(kept), 2)


if __name__ == "__main__":
    unittest.main()
