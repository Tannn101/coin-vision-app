import unittest
from types import SimpleNamespace

import numpy as np

from backend.app import (
    NON_COIN_LABEL,
    _predict_detections,
    count_coin_detections,
    dedup_overlapping_detections,
    parse_nominal_and_label,
)


class FakeBox:
    def __init__(self, coordinates, confidence, class_index=0):
        self.xyxy = [np.array(coordinates, dtype=float)]
        self.cls = [class_index]
        self.conf = [confidence]


class FakeModel:
    names = {0: "100 Rupiah"}

    def __init__(self):
        self.calls = 0

    def predict(self, image, **kwargs):
        coordinates = [600, 200, 700, 300]
        self.calls += 1
        result = SimpleNamespace(boxes=[FakeBox(coordinates, 0.8)])
        return [result]


class MixedNominalModel:
    names = {0: "50 Rupiah", 1: "100 Rupiah"}

    def predict(self, image, **kwargs):
        boxes = [
            FakeBox([100, 100, 200, 200], 0.9, class_index=0),
            FakeBox([300, 100, 400, 200], 0.8, class_index=1),
        ]
        return [SimpleNamespace(boxes=boxes)]


class DetectionTests(unittest.TestCase):
    def test_non_coin_class_is_labeled_and_excluded_from_coin_count(self):
        nominal, label = parse_nominal_and_label("bukan_koin")
        detections = [
            {"label": "100 Rupiah"},
            {"label": NON_COIN_LABEL},
        ]

        self.assertEqual((nominal, label), (0, NON_COIN_LABEL))
        self.assertEqual(count_coin_detections(detections), 1)

    def test_large_image_uses_one_full_frame_prediction(self):
        image = np.zeros((720, 1280, 3), dtype=np.uint8)
        model = FakeModel()

        detections = _predict_detections(image, model, 0.25, 0.6, 960)

        self.assertEqual(model.calls, 1)
        self.assertEqual(len(detections), 1)
        self.assertEqual(detections[0]["box"], [600, 200, 700, 300])

    def test_50_rupiah_detections_are_omitted(self):
        image = np.zeros((720, 1280, 3), dtype=np.uint8)

        detections = _predict_detections(image, MixedNominalModel(), 0.25, 0.6, 960)

        self.assertEqual(len(detections), 1)
        self.assertEqual(detections[0]["label"], "100 Rupiah")

    def test_hidden_50_class_keeps_existing_overlap_deduplication(self):
        class OverlappingNominalModel:
            names = {0: "50 Rupiah", 1: "100 Rupiah"}

            def predict(self, image, **kwargs):
                boxes = [
                    FakeBox([100, 100, 200, 200], 0.95, class_index=0),
                    FakeBox([102, 102, 198, 198], 0.9, class_index=1),
                ]
                return [SimpleNamespace(boxes=boxes)]

        image = np.zeros((720, 1280, 3), dtype=np.uint8)

        detections = _predict_detections(image, OverlappingNominalModel(), 0.25, 0.6, 960)

        self.assertEqual(detections, [])

    def test_dedup_removes_overlapping_duplicate_but_keeps_other_coin(self):
        items = [
            {"box": [0, 0, 100, 100], "conf": 0.9},
            {"box": [5, 5, 95, 95], "conf": 0.8},
            {"box": [70, 0, 170, 100], "conf": 0.7},
        ]

        kept = dedup_overlapping_detections(items, iou_threshold=0.6)

        self.assertEqual(len(kept), 2)


if __name__ == "__main__":
    unittest.main()
