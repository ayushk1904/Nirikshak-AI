import math
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'scripts'))
from cloud_duration import estimate_gpu_seconds


class CloudDurationTests(unittest.TestCase):
    def test_short_copies_request_less_time_than_full_recordings(self):
        self.assertEqual(estimate_gpu_seconds(10), 20)
        self.assertEqual(estimate_gpu_seconds(405), 42)
        self.assertEqual(estimate_gpu_seconds(1280), 101)
        self.assertEqual(estimate_gpu_seconds(100000), 120)

    def test_unknown_or_invalid_frame_counts_keep_existing_limit(self):
        for count in (None, 0, -1, math.nan, math.inf):
            self.assertEqual(estimate_gpu_seconds(count), 120)


if __name__ == '__main__':
    unittest.main()
