import tempfile
import time
import unittest
import uuid
from pathlib import Path
from threading import Event
from types import SimpleNamespace
from unittest.mock import patch

import cv2
import numpy as np
import ultralytics


class FakeBox:
    def __init__(self, confidence, track_id):
        self.xyxy = np.array([[100, 160, 300, 300]], dtype=np.float32)
        self.cls = np.array([2], dtype=np.float32)
        self.conf = np.array([confidence], dtype=np.float32)
        self.track_id = track_id


class FakeBoxes(list):
    @property
    def id(self):
        if not self or self[0].track_id is None:
            return None
        return np.array([box.track_id for box in self], dtype=np.float32)


class FakeModel:
    names = {2: "Person"}
    predictor = None

    def __init__(self):
        self.calls = 0

    def track(self, **_kwargs):
        self.calls += 1
        confidence = min(0.5 + self.calls / 10, 0.95)
        boxes = FakeBoxes([FakeBox(confidence, self.track_id)])
        return [SimpleNamespace(boxes=boxes, names=self.names)]

    track_id = 7


with patch.object(ultralytics, "YOLO", return_value=FakeModel()):
    import web


class VideoPipelineTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.job_id = uuid.uuid4().hex
        self.job_dir = self.root / f"job-{self.job_id}"
        self.job_dir.mkdir()
        self.source = self.root / "source.mp4"
        self.output = self.job_dir / "result.mp4"
        self.writer = cv2.VideoWriter(
            str(self.source),
            cv2.VideoWriter_fourcc(*"mp4v"),
            2,
            (320, 180),
        )
        self.assertTrue(self.writer.isOpened(), "OpenCV could not create the synthetic video")
        for value in (30, 50, 70, 90):
            self.writer.write(np.full((180, 320, 3), value, dtype=np.uint8))
        self.writer.release()

        self.model = FakeModel()
        web.model = self.model
        web.jobs[self.job_id] = {
            "status": "processing",
            "progress": 0,
            "dir": self.job_dir,
            "cancel_event": Event(),
            "created_at": time.time(),
        }

    def tearDown(self):
        with web.jobs_lock:
            web.jobs.pop(self.job_id, None)
        self.temp_dir.cleanup()

    def run_pipeline(self):
        return web.process_video(self.job_id, self.source, self.output)

    def test_tracked_instances_keep_identity_and_source_timing(self):
        report = self.run_pipeline()

        self.assertEqual(report["detection_instances"], 4)
        self.assertEqual(report["unique_objects_count"], 1)
        self.assertEqual(report["classes"][0]["detection_instances"], 4)
        self.assertEqual(report["classes"][0]["unique_objects"], 1)
        self.assertEqual(report["classes"][0]["max_at_once"], 1)
        obj = report["objects"][0]
        self.assertEqual(obj["frames_seen"], 4)
        self.assertEqual(obj["timestamps"], [0, 0.5, 1, 1.5])
        self.assertEqual(obj["best_time"], 1.5)
        self.assertEqual(report["source_resolution"], [320, 180])

        output = cv2.VideoCapture(str(self.output))
        try:
            self.assertAlmostEqual(output.get(cv2.CAP_PROP_FPS), 2)
            self.assertEqual(
                (int(output.get(cv2.CAP_PROP_FRAME_WIDTH)), int(output.get(cv2.CAP_PROP_FRAME_HEIGHT))),
                (320, 180),
            )
            self.assertEqual(int(output.get(cv2.CAP_PROP_FRAME_COUNT)), 4)
        finally:
            output.release()

    def test_iou_fallback_does_not_duplicate_untracked_objects(self):
        self.model.track_id = None
        report = self.run_pipeline()

        self.assertEqual(report["detection_instances"], 4)
        self.assertEqual(report["unique_objects_count"], 1)
        self.assertTrue(report["objects"][0]["id"].startswith("untracked-"))

    def test_video_job_can_be_cancelled(self):
        response = web.app.test_client().delete(f"/jobs/{self.job_id}")

        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.get_json()["status"], "cancelling")
        self.assertTrue(web.jobs[self.job_id]["cancel_event"].is_set())

    def test_completed_job_manifest_can_be_restored(self):
        report = self.run_pipeline()
        web.update_job(self.job_id, status="done", result=report, finished=time.time())
        web.jobs.pop(self.job_id)
        previous_root = web.VIDEO_JOB_ROOT
        try:
            web.VIDEO_JOB_ROOT = self.root
            web.restore_jobs()
            restored = web.jobs[self.job_id]
            self.assertEqual(restored["status"], "done")
            self.assertEqual(restored["result"]["detection_instances"], 4)
            self.assertIsInstance(restored["cancel_event"], Event)
        finally:
            web.jobs.pop(self.job_id, None)
            web.VIDEO_JOB_ROOT = previous_root


if __name__ == "__main__":
    unittest.main()
