import { answerDetectionQuestion } from './detections.js';

// The screens consume this data through selectors. Replace this module with an
// API adapter later; sightings and entries deliberately remain separate events.
const frame = (id, date, time, zone, object, caption, battery, altitude, extra = {}) => ({ id, date, time, zone, object, caption, battery, altitude, ...extra });
export const patrols = {
  daily: {
    id: 'daily', name: 'Daily patrol', description: '10 frames · Vehicle activity and a gate alert',
    timeRanges: ['All times', '12:00–16:30', '20:00–00:30'],
    frames: [
      frame(1, '14 JUN', '12:00', 'Main gate', 'Blue Ford F150', 'Vehicle entered through the main gate.', 96, 30, { event: 'entry' }),
      frame(2, '14 JUN', '12:04', 'Courtyard', 'Blue Ford F150', 'Same truck parked in the courtyard.', 93, 32),
      frame(3, '14 JUN', '13:12', 'Garage', 'Blue Ford F150', 'Same truck remains parked beside garage.', 88, 29),
      frame(4, '14 JUN', '14:25', 'Main gate', 'Blue Ford F150', 'Vehicle exited through the main gate.', 82, 30, { event: 'exit' }),
      frame(5, '14 JUN', '16:10', 'Main gate', 'Blue Ford F150', 'Same truck entered the property again.', 77, 31, { event: 'entry' }),
      frame(6, '14 JUN', '16:16', 'Courtyard', 'Blue Ford F150', 'Truck seen again; no new entry.', 75, 32),
      frame(7, '14 JUN', '20:30', 'Courtyard', 'None', 'Courtyard clear on evening sweep.', 68, 30),
      frame(8, '14 JUN', '23:59:30', 'Main gate', 'Person', 'Person first seen at the main gate.', 63, 28),
      frame(9, '15 JUN', '00:00:00', 'Main gate', 'Person', 'Same person still present after 30 s.', 61, 28),
      frame(10, '15 JUN', '00:00:30', 'Main gate', 'Person', 'Same person remains at the main gate for 60 seconds.', 59, 28, { event: 'review', tableCaption: 'Loitering alert triggered after 60 s.' }),
    ],
    alerts: [{ id: 'loitering', severity: 'Review', type: 'Loitering', title: 'Loitering at main gate', zone: 'Main gate', frameId: 10, evidence: [8, 9, 10], summary: 'Same person seen in three frames over 60 seconds.', description: 'Same person appears at the main gate in three frames over 60 seconds. The third frame met the loitering threshold.', action: 'Review all three frames to verify whether access was expected.', evidenceLabels: ['First sighting', 'Still present · +30 s', 'Alert triggered · +60 s'] }],
    activity: [
      { frameId: 1, type: 'Entry', text: 'Blue Ford F150 enters through the main gate' },
      { frameId: 2, type: 'Sighting', text: 'Same truck parked in the courtyard' },
      { frameId: 4, type: 'Exit', text: 'Blue Ford F150 leaves through the main gate' },
      { frameId: 5, type: 'Entry', text: 'Same blue Ford F150 re-enters the property' },
      { frameId: 8, type: 'Sighting', text: 'Person first seen at the main gate' },
      { frameId: 10, type: 'Review', text: 'Third sighting triggers loitering alert' },
    ],
    questions: ['How many times did the truck enter?', 'Why did the gate alert fire?'],
    assistantSummary: 'One truck entered twice; one gate alert needs review.',
  },
  safety: {
    id: 'safety', name: 'Safety incident', description: '5 frames · Possible smoke and low battery',
    timeRanges: ['All times', '08:40–08:43', '08:44–08:45'],
    frames: [
      frame(1, '15 JUN', '08:40', 'Main gate', 'None', 'Main gate clear at the start of the safety sweep.', 36, 30),
      frame(2, '15 JUN', '08:42', 'Garage', 'Smoke', 'A faint plume is visible near the garage.', 31, 29),
      frame(3, '15 JUN', '08:43', 'Garage', 'Smoke', 'Possible smoke persists near the garage. Operator review required.', 27, 28, { event: 'review' }),
      frame(4, '15 JUN', '08:44', 'Courtyard', 'None', 'Drone continues its sweep toward the courtyard.', 24, 29),
      frame(5, '15 JUN', '08:45', 'Courtyard', 'None', 'Battery reaches 20%. Return to the landing area.', 20, 26, { event: 'urgent' }),
    ],
    alerts: [
      { id: 'smoke', severity: 'Review', type: 'Smoke', title: 'Possible smoke near garage', zone: 'Garage', frameId: 3, evidence: [2, 3], summary: 'A possible smoke plume appears in two frames near the garage.', description: 'Possible smoke is visible near the garage in two consecutive frames. Review the evidence to confirm the source.', action: 'Inspect both frames and ask the on-site team to check the garage area.', evidenceLabels: ['Possible smoke first seen', 'Smoke persists · review required'] },
      { id: 'battery', severity: 'Urgent', type: 'Battery', title: 'Low battery at 20%', zone: 'Courtyard', frameId: 5, evidence: [4, 5], summary: 'Drone battery has reached the 20% return threshold.', description: 'Drone battery fell from 24% to 20% during the courtyard sweep. The low battery threshold was reached at 08:45.', action: 'End the patrol and return the drone to the landing area for charging.', evidenceLabels: ['Battery at 24%', 'Return threshold reached · 20%'] },
    ],
    activity: [
      { frameId: 1, type: 'Sighting', text: 'Safety sweep begins at the main gate' },
      { frameId: 2, type: 'Sighting', text: 'Possible smoke first visible near garage' },
      { frameId: 3, type: 'Review', text: 'Possible smoke alert needs operator review' },
      { frameId: 5, type: 'Urgent', text: 'Battery reaches the 20% return threshold' },
    ],
    questions: ['What happened near the garage?', 'Why did the battery alert fire?'],
    assistantSummary: 'Possible smoke near the garage; battery reached 20%.',
  },
};
export function filterFrames(frames, object = 'Any object', range = 'All times') {
  const seconds = time => {
    const [h, m, s = 0] = time.split(':').map(Number);
    return h * 3600 + m * 60 + s;
  };
  const bounds = range === 'All times' ? null : range.split('–').map(seconds);
  return frames.filter(f => {
    if (object !== 'Any object' && !(f.objects ? (object === 'No object' ? f.objects.length === 0 : f.objects.includes(object)) : f.object === (object === 'No object' ? 'None' : object))) return false;
    if (!bounds) return true;
    const [start, end] = bounds, time = seconds(f.time);
    return start <= end ? time >= start && time <= end : time >= start || time <= end;
  });
}
export function filterAlerts(alerts, severity = 'Any severity', type = 'Any type') {
  return alerts.filter(a => (severity === 'Any severity' || severity === a.severity) && (type === 'Any type' || type === a.type));
}
export function answerQuestion(patrol, question) {
  if (patrol.kind === 'detections') return answerDetectionQuestion(patrol, question);
  const text = question.toLowerCase();
  if (patrol.id === 'daily' && /truck|f150|entr|times/.test(text)) return { text: 'The blue Ford F150 entered twice, at 12:00 and 16:10.', frames: [1, 5] };
  if (patrol.id === 'daily' && /gate|alert|loiter|person/.test(text)) return { text: 'The same person appeared at the main gate at 23:59:30, 00:00:00, and 00:00:30. The third sighting reached the 60-second loitering threshold.', frames: [8, 9, 10] };
  if (patrol.id === 'safety' && /smoke|garage/.test(text)) return { text: 'Possible smoke appeared near the garage at 08:42 and persisted at 08:43. Review both frames and ask the on-site team to check the area.', frames: [2, 3] };
  if (patrol.id === 'safety' && /battery|alert|power/.test(text)) return { text: 'The battery reached 20% at 08:45, triggering the return threshold. End the patrol and return the drone for charging.', frames: [4, 5] };
  return { text: 'I can answer the suggested questions using this simulated patrol. Choose a question below to inspect the linked evidence.', frames: [] };
}
