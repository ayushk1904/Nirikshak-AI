"""Keep a per-video appearance gallery after the short-term tracker forgets a track.

Cross-track matches are candidates, not verified real-world identities.
"""
import numpy as np


class AppearanceGallery:
    def __init__(self, absence_seconds=1.0, similarity_threshold=0.97, ambiguity_margin=0.03):
        self.absence_seconds = absence_seconds
        self.similarity_threshold = similarity_threshold
        self.ambiguity_margin = ambiguity_margin
        self.gallery = {}
        self.track_objects = {}

    @staticmethod
    def normalize(feature):
        if feature is None:
            return None
        feature = np.asarray(feature, dtype=float)
        if feature.ndim != 1 or not np.isfinite(feature).all():
            return None
        norm = np.linalg.norm(feature)
        return feature / norm if norm > 0 else None

    def update(self, observations, seconds):
        """Annotate {trackId, classId, feature} observations with object IDs.

        Never merge objects that are visible together. Competing new tracks and
        ambiguous gallery matches are left separate rather than silently merged.
        """
        by_track = {item['trackId']: item for item in observations}
        visible_groups = {}
        for track_id in by_track:
            if track_id in self.track_objects:
                visible_groups.setdefault(self.track_objects[track_id], []).append(track_id)
        for object_id, track_ids in visible_groups.items():
            if len(track_ids) > 1:
                keep = object_id if object_id in track_ids else min(track_ids)
                for track_id in track_ids:
                    if track_id != keep:
                        self.track_objects[track_id] = track_id
        active = {self.track_objects[key] for key in by_track if key in self.track_objects}
        proposals = {}
        for track_id, item in by_track.items():
            if track_id in self.track_objects:
                continue
            feature = self.normalize(item.get('feature'))
            candidates = []
            if feature is not None:
                for object_id, previous in self.gallery.items():
                    if (object_id in active or seconds - previous['lastSeen'] < self.absence_seconds
                            or previous['classId'] != item['classId'] or previous['feature'] is None
                            or previous['feature'].shape != feature.shape):
                        continue
                    candidates.append((float(feature @ previous['feature']), object_id))
            candidates.sort(reverse=True)
            if (candidates and candidates[0][0] >= self.similarity_threshold
                    and (len(candidates) == 1 or candidates[0][0] - candidates[1][0] >= self.ambiguity_margin)):
                proposals[track_id] = candidates[0]

        result = {}
        for track_id, item in by_track.items():
            match = proposals.get(track_id)
            # Two new objects proposing the same identity is not a reliable match.
            if match and sum(other[1] == match[1] for other in proposals.values()) > 1:
                match = None
            if track_id not in self.track_objects:
                self.track_objects[track_id] = match[1] if match else track_id
            object_id = self.track_objects[track_id]
            previous = self.gallery.get(object_id)
            possible = bool(match) or bool(previous and previous['possibleMatch'])
            feature = self.normalize(item.get('feature'))
            if previous and previous['feature'] is not None and feature is not None:
                feature = self.normalize(0.8 * previous['feature'] + 0.2 * feature)
            appearances = list(previous['appearances']) if previous else []
            if not previous or seconds - previous['lastSeen'] >= self.absence_seconds:
                appearances.append({'firstSeconds': seconds, 'lastSeconds': seconds})
            else:
                appearances[-1] = {**appearances[-1], 'lastSeconds': seconds}
            self.gallery[object_id] = {
                'classId': item['classId'], 'lastSeen': seconds,
                'feature': feature if feature is not None else (previous or {}).get('feature'),
                'possibleMatch': possible, 'appearances': appearances,
            }
            result[track_id] = {'objectId': object_id, 'possibleRepeat': possible, 'appearanceNumber': len(appearances)}
            if match:
                result[track_id]['appearanceSimilarity'] = round(match[0], 5)
        return result

    def repeated_objects(self):
        return [
            {'objectId': object_id, 'classId': item['classId'], 'possibleRepeat': item['possibleMatch'],
             'appearanceCount': len(item['appearances']), 'appearances': item['appearances']}
            for object_id, item in self.gallery.items() if len(item['appearances']) >= 2
        ]
