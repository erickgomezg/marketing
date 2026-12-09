import { useMemo, useState } from 'react';
import { Activity, ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import { COLOR_CHANNELS, DEFAULT_COLOR_SETTINGS, normalizeColorSettings } from './photoEditorColor.js';

const CHANNEL_LABELS = { master: 'RGB maestro', red: 'Rojo', green: 'Verde', blue: 'Azul' };
const CURVE_LABELS = ['Sombras', 'Medios bajos', 'Medios', 'Medios altos', 'Luces'];

function Histogram({ histogram }) {
  const maximum = Math.max(1, ...histogram.luminance);
  return <svg className="jl-color-histogram" viewBox="0 0 256 76" role="img" aria-label="Histograma de luminancia">
    {Array.from(histogram.luminance, (value, index) => (
      <rect key={index} x={index} y={76 - (value / maximum) * 72} width="1" height={(value / maximum) * 72} />
    ))}
  </svg>;
}

export default function PhotoEditorColorPanel({ settings, onChange, histogram, disabled }) {
  const [channel, setChannel] = useState('master');
  const [expanded, setExpanded] = useState(true);
  const normalized = useMemo(() => normalizeColorSettings(settings), [settings]);
  const updateLevel = (key, value) => onChange(normalizeColorSettings({
    ...normalized, levels: { ...normalized.levels, [key]: Number(value) },
  }));
  const updateCurve = (index, value) => {
    const points = [...normalized.curves[channel]];
    points[index] = Number(value);
    onChange(normalizeColorSettings({
      ...normalized, curves: { ...normalized.curves, [channel]: points },
    }));
  };

  return <section className="jl-color-panel">
    <button className="jl-color-panel-heading" type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded}>
      <span><Activity size={15} /> Revelado profesional</span>
      {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
    </button>
    {expanded && <>
      <div className="jl-color-histogram-wrap">
        <div className="jl-color-subheading"><span>Histograma</span><small>Distribución tonal</small></div>
        {histogram ? <Histogram histogram={histogram} /> : <div className="jl-color-histogram-empty">Abre una imagen para analizar sus tonos</div>}
      </div>
      <div className="jl-color-subheading"><span>Niveles</span><small>Entrada y salida</small></div>
      <label className="jl-color-slider"><span>Punto negro <output>{normalized.levels.inputBlack}</output></span>
        <input type="range" min="0" max="254" value={normalized.levels.inputBlack} disabled={disabled} onChange={(event) => updateLevel('inputBlack', event.target.value)} />
      </label>
      <label className="jl-color-slider"><span>Gamma <output>{normalized.levels.gamma.toFixed(2)}</output></span>
        <input type="range" min="0.1" max="4" step="0.01" value={normalized.levels.gamma} disabled={disabled} onChange={(event) => updateLevel('gamma', event.target.value)} />
      </label>
      <label className="jl-color-slider"><span>Punto blanco <output>{normalized.levels.inputWhite}</output></span>
        <input type="range" min="1" max="255" value={normalized.levels.inputWhite} disabled={disabled} onChange={(event) => updateLevel('inputWhite', event.target.value)} />
      </label>
      <div className="jl-color-output-levels">
        <label className="jl-color-slider"><span>Salida negra</span><input type="range" min="0" max="254" value={normalized.levels.outputBlack} disabled={disabled} onChange={(event) => updateLevel('outputBlack', event.target.value)} /></label>
        <label className="jl-color-slider"><span>Salida blanca</span><input type="range" min="1" max="255" value={normalized.levels.outputWhite} disabled={disabled} onChange={(event) => updateLevel('outputWhite', event.target.value)} /></label>
      </div>
      <div className="jl-color-subheading"><span>Curvas RGB</span><small>5 puntos de control</small></div>
      <div className="jl-color-channel-tabs" role="group" aria-label="Canal de curva">
        {COLOR_CHANNELS.map((item) => <button key={item} type="button" className={channel === item ? 'is-active' : ''} disabled={disabled} onClick={() => setChannel(item)}>{CHANNEL_LABELS[item]}</button>)}
      </div>
      <div className="jl-color-curve-grid">
        {normalized.curves[channel].map((value, index) => <label className="jl-color-slider" key={index}>
          <span>{CURVE_LABELS[index]} <output>{value}</output></span>
          <input type="range" min="0" max="255" value={value} disabled={disabled} onChange={(event) => updateCurve(index, event.target.value)} />
        </label>)}
      </div>
      <button type="button" className="jl-color-reset" disabled={disabled} onClick={() => onChange(DEFAULT_COLOR_SETTINGS)}><RotateCcw size={13} /> Restablecer niveles y curvas</button>
    </>}
  </section>;
}
