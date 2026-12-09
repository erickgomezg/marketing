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
  };
  const nextHistory = [...history.slice(0, historyIndex + 1), snapshot].slice(-HISTORY_LIMIT);
  return { history: nextHistory, historyIndex: nextHistory.length - 1 };
}
