"""Confidence-weighted class evidence for each short-term tracker identity."""


class TrackClasses:
    def __init__(self):
        self.tracks = {}
        self.counts = {}

    def observe(self, track_id, class_id, confidence):
        votes = self.tracks.setdefault(track_id, {})
        votes[class_id] = votes.get(class_id, 0.0) + confidence
        counts = self.counts.setdefault(track_id, {})
        counts[class_id] = counts.get(class_id, 0) + 1
        return max(votes, key=votes.get)

    def label(self, track_id, fallback):
        votes = self.tracks.get(track_id)
        return max(votes, key=votes.get) if votes else fallback

    def classification(self, track_id):
        votes = self.tracks[track_id]
        winner = max(votes, key=votes.get)
        count = self.counts[track_id][winner]
        total = sum(votes.values())
        return winner, votes[winner] / count, {
            'method': 'track-consensus', 'support': votes[winner] / total if total else 0,
            'observations': count,
        }
