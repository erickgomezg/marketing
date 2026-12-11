export const COLOR_CHANNELS = Object.freeze(['master', 'red', 'green', 'blue']);

export const DEFAULT_COLOR_SETTINGS = Object.freeze({
  levels: Object.freeze({ inputBlack: 0, gamma: 1, inputWhite: 255, outputBlack: 0, outputWhite: 255 }),
  curves: Object.freeze({
    master: Object.freeze([0, 64, 128, 192, 255]),
    red: Object.freeze([0, 64, 128, 192, 255]),
    green: Object.freeze([0, 64, 128, 192, 255]),
    blue: Object.freeze([0, 64, 128, 192, 255]),
  }),
});

export function normalizeColorSettings(settings = {}) {
  const levels = settings.levels || {};
  const inputBlack = clampByte(levels.inputBlack ?? 0);
  const inputWhite = Math.max(inputBlack + 1, clampByte(levels.inputWhite ?? 255));
  const gamma = Math.min(4, Math.max(0.1, finiteNumber(levels.gamma, 1)));
  const outputBlack = clampByte(levels.outputBlack ?? 0);
  const outputWhite = Math.max(outputBlack, clampByte(levels.outputWhite ?? 255));
  const curves = {};
  for (const channel of COLOR_CHANNELS) {
    const points = settings.curves?.[channel];
    curves[channel] = Array.from({ length: 5 }, (_, index) => clampByte(points?.[index] ?? DEFAULT_COLOR_SETTINGS.curves[channel][index]));
  }
  return { levels: { inputBlack, gamma, inputWhite, outputBlack, outputWhite }, curves };
}

function finiteNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clampByte(value) {
  return Math.round(Math.min(255, Math.max(0, finiteNumber(value, 0))));
}

export function createCurveLut(points) {
  const normalized = Array.from({ length: 5 }, (_, index) => clampByte(points?.[index] ?? index * 255 / 4));
  const lut = new Uint8ClampedArray(256);
  for (let input = 0; input <= 255; input += 1) {
    const position = input / 255 * 4;
    const segment = Math.min(3, Math.floor(position));
    const amount = position - segment;
    lut[input] = clampByte(normalized[segment] * (1 - amount) + normalized[segment + 1] * amount);
  }
  return lut;
}

export function createLevelsLut(levels = DEFAULT_COLOR_SETTINGS.levels) {
  const normalized = normalizeColorSettings({ levels }).levels;
  const { inputBlack, inputWhite, gamma, outputBlack, outputWhite } = normalized;
  const lut = new Uint8ClampedArray(256);
  for (let input = 0; input <= 255; input += 1) {
    const linear = Math.min(1, Math.max(0, (input - inputBlack) / (inputWhite - inputBlack)));
    const corrected = Math.pow(linear, 1 / gamma);
    lut[input] = clampByte(outputBlack + corrected * (outputWhite - outputBlack));
  }
  return lut;
}

export function buildColorLookupTables(settings = DEFAULT_COLOR_SETTINGS) {
  const normalized = normalizeColorSettings(settings);
  const levels = createLevelsLut(normalized.levels);
  const curves = Object.fromEntries(COLOR_CHANNELS.map((channel) => [channel, createCurveLut(normalized.curves[channel])]));
  return { levels, curves };
}

export function applyColorLookupTables(imageData, tables) {
  if (!imageData?.data || !tables?.levels || !tables?.curves) {
    throw new TypeError('ImageData and color lookup tables are required');
  }
  const pixels = imageData.data;
  const { levels, curves } = tables;
  for (let index = 0; index < pixels.length; index += 4) {
    const masterR = curves.master[levels[pixels[index]]];
    const masterG = curves.master[levels[pixels[index + 1]]];
    const masterB = curves.master[levels[pixels[index + 2]]];
    pixels[index] = curves.red[masterR];
    pixels[index + 1] = curves.green[masterG];
    pixels[index + 2] = curves.blue[masterB];
  }
  return imageData;
}

export function calculateRgbHistogram(imageData, sampleStep = 1) {
  if (!imageData?.data) throw new TypeError('ImageData is required');
  const histogram = {
    red: new Uint32Array(256),
    green: new Uint32Array(256),
    blue: new Uint32Array(256),
    luminance: new Uint32Array(256),
  };
  const step = Math.max(1, Math.floor(finiteNumber(sampleStep, 1)));
  const pixels = imageData.data;
  for (let pixel = 0, index = 0; index < pixels.length; index += 4 * step, pixel += step) {
    if (pixels[index + 3] === 0) continue;
    const red = pixels[index];
    const green = pixels[index + 1];
    const blue = pixels[index + 2];
    histogram.red[red] += 1;
    histogram.green[green] += 1;
    histogram.blue[blue] += 1;
    histogram.luminance[clampByte(0.2126 * red + 0.7152 * green + 0.0722 * blue)] += 1;
  }
  return histogram;
}
