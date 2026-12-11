import test from 'node:test';
import assert from 'node:assert/strict';
import { patrols, filterFrames, filterAlerts, answerQuestion } from '../src/data.js';

test('repeated truck sightings represent exactly two entries with an intervening exit', () => {
  const frames = patrols.daily.frames;
  assert.equal(frames.filter(f => f.object === 'Blue Ford F150').length, 6);
  assert.deepEqual(frames.filter(f => f.event === 'entry').map(f => f.time), ['12:00', '16:10']);
  const exit = frames.find(f => f.event === 'exit');
  assert.ok(exit.id > 1 && exit.id < 5);
});

test('loitering evidence crosses midnight and covers exactly 60 seconds', () => {
  const p = patrols.daily;
  const frames = p.alerts[0].evidence.map(id => p.frames.find(f => f.id === id));
  const dates = frames.map(f => Date.parse(`2026-06-${f.date.startsWith('14') ? '14' : '15'}T${f.time}Z`));
  assert.deepEqual(dates.map(d => (d - dates[0]) / 1000), [0, 30, 60]);
  assert.ok(frames.every(f => f.object === 'Person'));
  assert.equal(p.alerts[0].frameId, frames.at(-1).id);
});

test('frame filters combine object and time and can produce an empty set', () => {
  const frames = patrols.daily.frames;
  assert.deepEqual(filterFrames(frames, 'Person').map(f => f.id), [8, 9, 10]);
  assert.deepEqual(filterFrames(frames, 'Blue Ford F150', '12:00–16:30').map(f => f.id), [1, 2, 3, 4, 5, 6]);
  assert.equal(filterFrames(frames, 'Person', '12:00–16:30').length, 0);
  assert.deepEqual(filterFrames(frames, 'No object').map(f => f.id), [7]);
  assert.equal(filterFrames(frames).length, 10);
});

test('overnight filtering includes the midnight frames without admitting morning frames', () => {
  assert.deepEqual(filterFrames(patrols.daily.frames, 'Any object', '20:00–00:30').map(f => f.id), [7, 8, 9, 10]);
  assert.equal(filterFrames(patrols.safety.frames, 'Any object', '20:00–00:30').length, 0);
  assert.deepEqual(filterFrames(patrols.safety.frames, 'Smoke', '08:40–08:43').map(f => f.id), [2, 3]);
  assert.deepEqual(filterFrames(patrols.safety.frames, 'Any object', '08:44–08:45').map(f => f.id), [4, 5]);
});

test('alert filters distinguish review smoke from urgent battery', () => {
  const alerts = patrols.safety.alerts;
  assert.deepEqual(filterAlerts(alerts, 'Urgent').map(a => a.id), ['battery']);
  assert.deepEqual(filterAlerts(alerts, 'Review', 'Smoke').map(a => a.id), ['smoke']);
  assert.equal(filterAlerts(alerts, 'Urgent', 'Smoke').length, 0);
  assert.equal(filterAlerts(alerts).length, 2);
  assert.equal(patrols.safety.frames.find(f => f.id === alerts[1].frameId).battery, 20);
});

test('the requested truck answer links entries, not every sighting', () => {
  const answer = answerQuestion(patrols.daily, 'How many times did the truck enter?');
  assert.equal(answer.text, 'The blue Ford F150 entered twice, at 12:00 and 16:10.');
  assert.deepEqual(answer.frames, [1, 5]);
});

test('all alert, activity, and assistant references resolve within their selected patrol', () => {
  for (const p of Object.values(patrols)) {
    const ids = new Set(p.frames.map(f => f.id));
    assert.equal(ids.size, p.frames.length);
    for (const alert of p.alerts) {
      assert.ok(ids.has(alert.frameId));
      assert.equal(alert.evidence.length, alert.evidenceLabels.length);
      assert.ok(alert.evidence.every(id => ids.has(id)));
    }
    assert.ok(p.activity.every(event => ids.has(event.frameId)));
    for (const question of p.questions) {
      const answer = answerQuestion(p, question);
      assert.ok(answer.frames.length >= 2);
      assert.ok(answer.frames.every(id => ids.has(id)));
    }
  }
});
