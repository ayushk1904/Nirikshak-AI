import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from track_classes import TrackClasses


class TrackClassesTest(unittest.TestCase):
    def test_one_low_confidence_truck_prediction_does_not_override_car_evidence(self):
        classes = TrackClasses()
        for _ in range(7):
            classes.observe(26, 3, 0.7)
        self.assertEqual(classes.observe(26, 5, 0.32), 3)
        self.assertEqual(classes.label(26, 5), 3)

    def test_an_initial_mistake_can_be_corrected_by_later_evidence(self):
        classes = TrackClasses()
        classes.observe(1, 3, 0.3)
        self.assertEqual(classes.observe(1, 5, 0.9), 5)

    def test_independent_objects_keep_independent_classes(self):
        classes = TrackClasses()
        classes.observe(1, 3, 0.8)
        classes.observe(2, 5, 0.9)
        self.assertEqual(classes.label(1, 5), 3)
        self.assertEqual(classes.label(2, 3), 5)
        self.assertEqual(classes.label(99, 7), 7)


if __name__ == '__main__':
    unittest.main()
