import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendEditHistory,
  applyEditOperation,
  HISTORY_LIMIT,
  getOutputDimensions,
  INITIAL_ADJUSTMENTS,
  normalizeParameters,
  replayEditOperations,
  validateExportBlob,
  validateImageFile,
  validateDecodedImageDimensions,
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

test('operations can be replayed deterministically in order', () => {
  const initial = state();
  const operations = [
    { type: 'set-adjustment', key: 'brightness', value: 125 },
    { type: 'rotate', degrees: 90 },
    { type: 'flip-horizontal' },
    { type: 'set-adjustment', key: 'saturation', value: 80 },
  ];
  const result = operations.reduce(applyEditOperation, initial);

  assert.equal(result.rotation, 90);
  assert.equal(result.flipX, true);
  assert.equal(result.adjustments.brightness, 125);
  assert.equal(result.adjustments.saturation, 80);
});

test('unsupported operations and invalid transform values are ignored', () => {
  const initial = state();
  assert.equal(applyEditOperation(initial, { type: 'unknown' }), initial);
  assert.equal(applyEditOperation(initial, { type: 'rotate', degrees: 45 }), initial);
  assert.equal(applyEditOperation(initial, { type: 'set-adjustment', key: 'opacity', value: 20 }), initial);
});

test('reset operation restores the neutral editing state', () => {
  const changed = {
    rotation: 180,
    flipX: true,
    adjustments: { brightness: 150, contrast: 80, saturation: 30 },
  };
  const result = applyEditOperation(changed, { type: 'reset' });

  assert.equal(result.rotation, 0);
  assert.equal(result.flipX, false);
  assert.deepEqual(result.adjustments, INITIAL_ADJUSTMENTS);
});

test('operation replay returns the same state for the same sequence', () => {
  const operations = [
    { type: 'set-adjustment', key: 'contrast', value: 135 },
    { type: 'rotate', degrees: -90 },
    { type: 'apply-preset', parameters: { brightness: 115, contrast: 105, saturation: 90 } },
    { type: 'flip-horizontal' },
  ];
  const first = replayEditOperations(state(), operations);
  const second = replayEditOperations(state(), operations);

  assert.deepEqual(first, second);
  assert.equal(first.rotation, 270);
  assert.equal(first.flipX, true);
  assert.deepEqual(first.adjustments, { brightness: 115, contrast: 105, saturation: 90 });
});


test('output dimensions account for quarter-turn rotations', () => {
  assert.deepEqual(getOutputDimensions(4000, 3000, 0), { width: 4000, height: 3000 });
  assert.deepEqual(getOutputDimensions(4000, 3000, 90), { width: 3000, height: 4000 });
  assert.deepEqual(getOutputDimensions(4000, 3000, 180), { width: 4000, height: 3000 });
  assert.deepEqual(getOutputDimensions(4000, 3000, 270), { width: 3000, height: 4000 });
  assert.deepEqual(getOutputDimensions(4000, 3000, -90), { width: 3000, height: 4000 });
});

test('output dimensions reject invalid dimensions and unsupported angles', () => {
  assert.equal(getOutputDimensions(0, 3000, 0), null);
  assert.equal(getOutputDimensions(4000, Number.NaN, 0), null);
  assert.equal(getOutputDimensions(4000, 3000, 45), null);
});

test('export validation accepts a non-empty PNG blob', () => {
  assert.deepEqual(validateExportBlob({ size: 128, type: 'image/png' }), { valid: true, reason: null });
});

test('export validation rejects missing, empty and unexpected MIME blobs', () => {
  assert.deepEqual(validateExportBlob(null), { valid: false, reason: 'missing' });
  assert.deepEqual(validateExportBlob({ size: 0, type: 'image/png' }), { valid: false, reason: 'empty' });
  assert.deepEqual(validateExportBlob({ size: 128, type: 'image/jpeg' }), { valid: false, reason: 'mime' });
});


test('image file validation accepts supported non-empty image files', () => {
  for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
    assert.deepEqual(validateImageFile({ size: 1024, type }), { valid: true, reason: null });
  }
});

test('image file validation rejects missing, empty and unsupported files', () => {
  assert.deepEqual(validateImageFile(null), { valid: false, reason: 'missing' });
  assert.deepEqual(validateImageFile({ size: 0, type: 'image/png' }), { valid: false, reason: 'empty' });
  assert.deepEqual(validateImageFile({ size: 10, type: 'image/gif' }), { valid: false, reason: 'mime' });
});


test('decoded image dimensions accept positive safe integer dimensions', () => {
  assert.deepEqual(validateDecodedImageDimensions(6000, 4000), {
    valid: true, reason: null, width: 6000, height: 4000,
  });
});

test('decoded image dimensions reject zero, negative and invalid dimensions', () => {
  for (const [width, height] of [[0, 100], [100, -1], [Number.NaN, 100], [1.5, 100], [Number.MAX_SAFE_INTEGER + 1, 100]]) {
    assert.deepEqual(validateDecodedImageDimensions(width, height), { valid: false, reason: 'dimensions' });
  }
});

test('history snapshots preserve advanced color settings for undo and redo', () => {
  const colorSettings = { levels: { inputBlack: 12, gamma: 1.2, inputWhite: 240, outputBlack: 0, outputWhite: 255 } };
  const result = appendEditHistory([state()], 0, { ...state(), colorSettings });
  assert.deepEqual(result.history[1].colorSettings, colorSettings);
});
