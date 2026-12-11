import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyColorLookupTables,
  buildColorLookupTables,
  calculateRgbHistogram,
  createCurveLut,
  createLevelsLut,
  DEFAULT_COLOR_SETTINGS,
  normalizeColorSettings,
} from './photoEditorColor.js';

test('neutral levels and curves preserve every channel value', () => {
  const tables = buildColorLookupTables(DEFAULT_COLOR_SETTINGS);
  for (let value = 0; value <= 255; value += 1) {
    assert.equal(tables.levels[value], value);
    assert.equal(tables.curves.master[value], value);
  }
});

test('levels clamp black and white points and apply gamma', () => {
  const lut = createLevelsLut({ inputBlack: 10, inputWhite: 210, gamma: 1, outputBlack: 0, outputWhite: 255 });
  assert.equal(lut[0], 0);
  assert.equal(lut[10], 0);
  assert.equal(lut[210], 255);
  assert.equal(lut[255], 255);
  assert.ok(createLevelsLut({ gamma: 2 })[128] > 128);
});

test('curve lookup table interpolates five editable control points', () => {
  const lut = createCurveLut([0, 32, 128, 224, 255]);
  assert.equal(lut[0], 0);
  assert.equal(lut[64], 32);
  assert.equal(lut[128], 129);
  assert.equal(lut[192], 224);
  assert.equal(lut[255], 255);
});

test('RGB channel curves are applied independently after master curve', () => {
  const imageData = { data: new Uint8ClampedArray([100, 100, 100, 255]) };
  const settings = {
    ...DEFAULT_COLOR_SETTINGS,
    curves: { ...DEFAULT_COLOR_SETTINGS.curves, red: [0, 80, 160, 220, 255], green: [0, 40, 100, 180, 255] },
  };
  applyColorLookupTables(imageData, buildColorLookupTables(settings));
  assert.notEqual(imageData.data[0], imageData.data[1]);
  assert.equal(imageData.data[3], 255);
});

test('histogram counts RGB and luminance values and skips transparent pixels', () => {
  const histogram = calculateRgbHistogram({ data: new Uint8ClampedArray([10, 20, 30, 255, 10, 20, 30, 0]) });
  assert.equal(histogram.red[10], 1);
  assert.equal(histogram.green[20], 1);
  assert.equal(histogram.blue[30], 1);
  assert.equal(histogram.luminance[19], 1);
});

test('color settings normalize invalid values and channel point counts', () => {
  const settings = normalizeColorSettings({ levels: { inputBlack: 250, inputWhite: 10, gamma: 99 } });
  assert.equal(settings.levels.inputBlack, 250);
  assert.equal(settings.levels.inputWhite, 251);
  assert.equal(settings.levels.gamma, 4);
  assert.equal(settings.curves.blue.length, 5);
});
