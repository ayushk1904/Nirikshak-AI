import test from 'node:test';
import assert from 'node:assert/strict';
import { updateDetectionOverlay } from '../src/detections.js';

// Only the DOM surface used by the renderer; verifies node reuse during playback.
function svgFixture() {
  let created = 0;
  const ownerDocument = { createElementNS(namespace, name) {
    created++;
    return {
      ownerDocument, dataset: {}, children: [], attributes: {}, textContent: '',
      append(...nodes) { nodes.forEach(node => { node.parent = this; this.children.push(node); }); },
      remove() { this.parent.children = this.parent.children.filter(child => child !== this); },
      getAttribute(name) { return this.attributes[name]; },
      setAttribute(name, value) { this.attributes[name] = String(value); },
    };
  } };
  return { svg: ownerDocument.createElementNS('', 'svg'), created: () => created };
}

test('moving tracked objects reuse their box nodes and removed objects disappear', () => {
  const { svg, created } = svgFixture();
  const frame = { aspectRatio: 2, detections: [{ trackId: 7, label: 'car', confidence: 0.8, box: [0.1, 0.2, 0.3, 0.4] }] };
  updateDetectionOverlay(svg, frame);
  const original = svg.children[0];
  const nodeCount = created();
  assert.equal(original.children[1].getAttribute('x'), '100');
  for (let index = 0; index < 600; index++) {
    frame.detections[0].box[0] = 0.1 + index / 10000;
    updateDetectionOverlay(svg, frame);
  }
  assert.equal(svg.children[0], original);
  assert.equal(created(), nodeCount);
  assert.equal(original.children[3].textContent, 'car #7 80%');
  updateDetectionOverlay(svg, { ...frame, detections: [] });
  assert.equal(svg.children.length, 0);
});
