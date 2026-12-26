import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffLines } from './change-view.js';

test('shows changed lines and both original and edited line numbers', () => {
  assert.deepEqual(diffLines('First\nOld\nLast', 'First\nNew\nExtra\nLast'), [
    { type: 'context', text: 'First', old: 1, new: 1 },
    { type: 'removed', text: 'Old', old: 2 },
    { type: 'added', text: 'New', new: 2 },
    { type: 'added', text: 'Extra', new: 3 },
    { type: 'context', text: 'Last', old: 3, new: 4 },
  ]);
  assert.deepEqual(diffLines('Same', 'Same'), []);
});

test('handles empty text and large changes without allocating an unbounded comparison table', () => {
  assert.deepEqual(diffLines('', 'New'), [{ type: 'added', text: 'New', new: 1 }]);
  assert.deepEqual(diffLines('Old', ''), [{ type: 'removed', text: 'Old', old: 1 }]);
  const lines = diffLines(Array(1100).fill('old').join('\n'), Array(1100).fill('new').join('\n'));
  assert.equal(lines.length, 2200);
  assert.equal(lines[0].type, 'removed');
  assert.equal(lines.at(-1).type, 'added');
});
