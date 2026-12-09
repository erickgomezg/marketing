export const INITIAL_ADJUSTMENTS = Object.freeze({
  brightness: 100,
  contrast: 100,
  saturation: 100,
});

export const HISTORY_LIMIT = 51;

export function normalizeParameters(parameters = {}) {
  return {
    brightness: Math.min(200, Math.max(0, Number(parameters.brightness) || 0)),
    contrast: Math.min(200, Math.max(0, Number(parameters.contrast) || 0)),
    saturation: Math.min(200, Math.max(0, Number(parameters.saturation) || 0)),
  };
}

export function appendEditHistory(history, historyIndex, nextState) {
  const snapshot = {
    rotation: nextState.rotation,
    flipX: nextState.flipX,
    adjustments: { ...nextState.adjustments },
    ...(nextState.colorSettings ? { colorSettings: nextState.colorSettings } : {}),
  };
  const nextHistory = [...history.slice(0, historyIndex + 1), snapshot].slice(-HISTORY_LIMIT);
  return { history: nextHistory, historyIndex: nextHistory.length - 1 };
}

export function applyEditOperation(state, operation) {
  switch (operation?.type) {
    case 'set-adjustment': {
      if (!Object.hasOwn(INITIAL_ADJUSTMENTS, operation.key)) return state;
      return {
        ...state,
        adjustments: normalizeParameters({
          ...state.adjustments,
          [operation.key]: operation.value,
        }),
      };
    }
    case 'rotate': {
      const degrees = Number(operation.degrees);
      if (![90, -90, 180, -180, 270, -270].includes(degrees)) return state;
      return { ...state, rotation: ((state.rotation + degrees) % 360 + 360) % 360 };
    }
    case 'flip-horizontal':
      return { ...state, flipX: !state.flipX };
    case 'apply-preset':
      return { ...state, adjustments: normalizeParameters(operation.parameters) };
    case 'color-settings':
      return { ...state, colorSettings: operation.settings };
    case 'reset':
      return { rotation: 0, flipX: false, adjustments: { ...INITIAL_ADJUSTMENTS }, ...(state.colorSettings ? { colorSettings: state.colorSettings } : {}) };
    default:
      return state;
  }
}

export function replayEditOperations(initialState, operations = []) {
  return operations.reduce(applyEditOperation, {
    ...initialState,
    adjustments: { ...initialState.adjustments },
  });
}


export function getOutputDimensions(width, height, rotation = 0) {
  const imageWidth = Number(width);
  const imageHeight = Number(height);
  const normalizedRotation = ((Number(rotation) % 360) + 360) % 360;

  if (!Number.isFinite(imageWidth) || !Number.isFinite(imageHeight)
    || imageWidth <= 0 || imageHeight <= 0
    || !Number.isFinite(normalizedRotation) || normalizedRotation % 90 !== 0) {
    return null;
  }

  const sideways = normalizedRotation === 90 || normalizedRotation === 270;
  return sideways
    ? { width: imageHeight, height: imageWidth }
    : { width: imageWidth, height: imageHeight };
}

export function validateExportBlob(blob, expectedMime = 'image/png') {
  if (!blob) return { valid: false, reason: 'missing' };
  if (!Number.isFinite(blob.size) || blob.size <= 0) return { valid: false, reason: 'empty' };
  if (blob.type !== expectedMime) return { valid: false, reason: 'mime' };
  return { valid: true, reason: null };
}


export function validateImageFile(file) {
  if (!file || typeof file !== 'object') return { valid: false, reason: 'missing' };
  if (!Number.isFinite(file.size) || file.size <= 0) return { valid: false, reason: 'empty' };
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    return { valid: false, reason: 'mime' };
  }
  return { valid: true, reason: null };
}


export function validateDecodedImageDimensions(width, height) {
  const imageWidth = Number(width);
  const imageHeight = Number(height);
  if (!Number.isSafeInteger(imageWidth) || !Number.isSafeInteger(imageHeight)
    || imageWidth <= 0 || imageHeight <= 0) {
    return { valid: false, reason: 'dimensions' };
  }
  return { valid: true, reason: null, width: imageWidth, height: imageHeight };
}
