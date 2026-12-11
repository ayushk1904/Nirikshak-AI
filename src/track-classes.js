// One label per tracker identity, using all available observations of that track.
// Raw per-frame predictions remain available for inspection and training review.
export function stabilizeTrackClasses(frames) {
  const tracks = new Map();
  for (const frame of frames) for (const detection of frame.detections || []) {
    const label = detection.rawLabel ?? detection.label;
    const confidence = detection.rawConfidence ?? detection.confidence;
    if (typeof label !== 'string' || !/^[a-zA-Z0-9 _-]+$/.test(label) || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new Error('Invalid object detection.');
    if (detection.trackId === undefined) continue;
    if (!Number.isSafeInteger(detection.trackId) || detection.trackId <= 0) throw new Error('Invalid object track ID.');
    if (!tracks.has(detection.trackId)) tracks.set(detection.trackId, new Map());
    const votes = tracks.get(detection.trackId);
    const vote = votes.get(label) || { label, classId: detection.rawClassId ?? detection.classId, weight: 0, count: 0 };
    vote.weight += confidence;
    vote.count++;
    votes.set(label, vote);
  }
  const winners = new Map();
  for (const [trackId, votes] of tracks) {
    const choices = [...votes.values()];
    const winner = choices.reduce((best, vote) => vote.weight > best.weight ? vote : best);
    const total = choices.reduce((sum, vote) => sum + vote.weight, 0);
    winners.set(trackId, { ...winner, support: total ? winner.weight / total : 0 });
  }
  return frames.map(frame => ({ ...frame, detections: frame.detections.map(detection => {
    const winner = winners.get(detection.trackId);
    if (!winner) return detection;
    return { ...detection,
      rawLabel: detection.rawLabel ?? detection.label,
      rawClassId: detection.rawClassId ?? detection.classId,
      rawConfidence: detection.rawConfidence ?? detection.confidence,
      label: winner.label, classId: winner.classId, confidence: winner.weight / winner.count,
      classification: { method: 'track-consensus', support: winner.support, observations: winner.count },
    };
  }) }));
}
