import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendEditHistory,
  HISTORY_LIMIT,
  INITIAL_ADJUSTMENTS,
  normalizeParameters,
} from './photoEditorModel.js';

function state(brightness = 100) {
  return { rotation: 0, flipX: false, adjustments: { ...INITIAL_ADJUSTMENTS, brightness } };
}

test('history appends a new state and advances its index', () => {
  const initial = [state()];
  const result = appendEditHistory(initial, 0, state(125));

  assert.equal(result.history.length, 2);
  assert.equal(result.historyIndex, 1);
  assert.equal(result.history[1].adjustments.brightness, 125);
});

test('history discards redo states when a new edit follows undo', () => {
  const history = [state(), state(110), state(120)];
  const result = appendEditHistory(history, 1, state(130));

  assert.equal(result.history.length, 3);
  assert.deepEqual(result.history.map((item) => item.adjustments.brightness), [100, 110, 130]);
  assert.equal(result.historyIndex, 2);
});

test('history remains bounded and points to its latest retained state', () => {
  let history = [state()];
  let index = 0;

  for (let value = 1; value <= HISTORY_LIMIT + 10; value += 1) {
    const result = appendEditHistory(history, index, state(value));
    history = result.history;
    index = result.historyIndex;
  }

  assert.equal(history.length, HISTORY_LIMIT);
  assert.equal(index, HISTORY_LIMIT - 1);
  assert.equal(history.at(-1).adjustments.brightness, HISTORY_LIMIT + 10);
});

test('history snapshots do not share adjustment objects with the caller', () => {
  const next = state(145);
  const result = appendEditHistory([state()], 0, next);
  next.adjustments.brightness = 10;

  assert.equal(result.history[1].adjustments.brightness, 145);
});

test('preset parameters are normalized to the supported range', () => {
  assert.deepEqual(normalizeParameters({ brightness: -5, contrast: 260, saturation: '75' }), {
    brightness: 0,
    contrast: 200,
    saturation: 75,
  });
});
