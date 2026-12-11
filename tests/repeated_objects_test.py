import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from repeated_objects import AppearanceGallery


def observation(track_id, feature=(1, 0), class_id=3):
    return {'trackId': track_id, 'classId': class_id, 'feature': feature}


class RepeatedObjectsTest(unittest.TestCase):
    def test_continuous_visibility_and_short_detection_flicker_are_one_appearance(self):
        gallery = AppearanceGallery()
        gallery.update([observation(1)], 0)
        gallery.update([observation(1)], 0.1)
        gallery.update([], 0.2)
        found = gallery.update([observation(1)], 0.5)
        self.assertEqual(found[1]['appearanceNumber'], 1)
        self.assertEqual(gallery.repeated_objects(), [])

    def test_returning_track_has_second_appearance_with_timestamps(self):
        gallery = AppearanceGallery()
        gallery.update([observation(1)], 0)
        gallery.update([observation(1)], 0.1)
        found = gallery.update([observation(1)], 2)
        self.assertEqual(found[1]['appearanceNumber'], 2)
        self.assertFalse(found[1]['possibleRepeat'])
        repeat, = gallery.repeated_objects()
        self.assertEqual(repeat['appearances'], [
            {'firstSeconds': 0, 'lastSeconds': 0.1}, {'firstSeconds': 2, 'lastSeconds': 2}])

    def test_appearance_gallery_finds_a_possible_return_after_tracker_id_changes(self):
        gallery = AppearanceGallery()
        gallery.update([observation(1)], 0)
        found = gallery.update([observation(8)], 20)
        self.assertEqual(found[8]['objectId'], 1)
        self.assertTrue(found[8]['possibleRepeat'])
        self.assertEqual(found[8]['appearanceNumber'], 2)
        self.assertEqual(gallery.repeated_objects()[0]['appearanceCount'], 2)

    def test_different_classes_or_features_do_not_merge(self):
        gallery = AppearanceGallery()
        gallery.update([observation(1)], 0)
        found = gallery.update([observation(2, class_id=5), observation(3, feature=(0, 1))], 10)
        self.assertEqual(found[2]['objectId'], 2)
        self.assertEqual(found[3]['objectId'], 3)
        self.assertEqual(gallery.repeated_objects(), [])

    def test_simultaneously_visible_objects_and_ambiguous_candidates_stay_separate(self):
        gallery = AppearanceGallery()
        gallery.update([observation(1)], 0)
        found = gallery.update([observation(1), observation(2)], 10)
        self.assertEqual(found[2]['objectId'], 2)
        found = gallery.update([observation(3)], 20)
        self.assertEqual(found[3]['objectId'], 3)

    def test_competing_new_tracks_cannot_claim_the_same_old_object(self):
        gallery = AppearanceGallery()
        gallery.update([observation(1)], 0)
        found = gallery.update([observation(2), observation(3)], 10)
        self.assertEqual({item['objectId'] for item in found.values()}, {2, 3})

    def test_a_possible_alias_is_split_if_both_objects_later_appear_together(self):
        gallery = AppearanceGallery()
        gallery.update([observation(1)], 0)
        self.assertEqual(gallery.update([observation(2)], 10)[2]['objectId'], 1)
        found = gallery.update([observation(1), observation(2)], 11)
        self.assertEqual({item['objectId'] for item in found.values()}, {1, 2})

    def test_no_feature_or_invalid_feature_cannot_create_a_return_match(self):
        gallery = AppearanceGallery()
        gallery.update([observation(1)], 0)
        found = gallery.update([observation(2, feature=None), observation(3, feature=(float('nan'), 0))], 10)
        self.assertEqual({item['objectId'] for item in found.values()}, {2, 3})


if __name__ == '__main__':
    unittest.main()
