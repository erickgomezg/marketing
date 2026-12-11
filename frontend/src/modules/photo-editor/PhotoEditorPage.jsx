import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download, FlipHorizontal, ImagePlus, RotateCcw, RotateCw, SlidersHorizontal,
  Sparkles, Save, Search, X, Check, ZoomIn, ZoomOut, Maximize2,
} from 'lucide-react';
import { INITIAL_ADJUSTMENTS, appendEditHistory, applyEditOperation, getOutputDimensions, normalizeParameters, validateExportBlob, validateImageFile, validateDecodedImageDimensions } from './photoEditorModel.js';
import { applyColorLookupTables, buildColorLookupTables, calculateRgbHistogram, DEFAULT_COLOR_SETTINGS, normalizeColorSettings } from './photoEditorColor.js';
import PhotoEditorColorPanel from './PhotoEditorColorPanel.jsx';
import './PhotoEditorPage.css';

const PRESET_STORAGE_KEY = 'jl-photo-editor-presets-v1';
const PRESET_SCHEMA_VERSION = 1;

const BUILT_IN_PRESETS = [
  { id: 'jl-natural', name: 'Natural', category: 'Básicos', description: 'Color equilibrado para uso diario.', parameters: { brightness: 100, contrast: 100, saturation: 100 } },
  { id: 'jl-golden-warm', name: 'Golden Warm', category: 'Cálidos', description: 'Luz cálida y color más intenso.', parameters: { brightness: 108, contrast: 106, saturation: 118 } },
  { id: 'jl-soft-portrait', name: 'Soft Portrait', category: 'Retrato', description: 'Imagen luminosa con contraste suave.', parameters: { brightness: 108, contrast: 92, saturation: 92 } },
  { id: 'jl-cinematic', name: 'Cinematic', category: 'Creativos', description: 'Contraste marcado y color contenido.', parameters: { brightness: 96, contrast: 120, saturation: 86 } },
  { id: 'jl-vivid', name: 'Vivid', category: 'Creativos', description: 'Colores vivos para fotografías de eventos.', parameters: { brightness: 103, contrast: 112, saturation: 145 } },
  { id: 'jl-matte', name: 'Matte', category: 'Creativos', description: 'Contraste reducido y acabado suave.', parameters: { brightness: 104, contrast: 88, saturation: 90 } },
  { id: 'jl-bw', name: 'Black & White', category: 'Monocromáticos', description: 'Conversión monocromática de alto contraste.', parameters: { brightness: 100, contrast: 118, saturation: 0 } },
  { id: 'jl-fade', name: 'Fade', category: 'Creativos', description: 'Apariencia deslavada y tonos suaves.', parameters: { brightness: 106, contrast: 86, saturation: 78 } },
];

function readSavedPresets() {
  try {
    const value = JSON.parse(window.localStorage.getItem(PRESET_STORAGE_KEY) || '[]');
    return Array.isArray(value) ? value.filter((item) => item && item.schemaVersion === PRESET_SCHEMA_VERSION && item.id && item.name && item.parameters) : [];
  } catch {
    return [];
  }
}

export default function PhotoEditorPage() {
  const canvasRef = useRef(null);
  const canvasWrapRef = useRef(null);
  const adjustmentDraftRef = useRef(null);
  const [imageUrl, setImageUrl] = useState('');
  const [image, setImage] = useState(null);
  const [fileName, setFileName] = useState('');
  const [rotation, setRotation] = useState(0);
  const [flipX, setFlipX] = useState(false);
  const [adjustments, setAdjustments] = useState(INITIAL_ADJUSTMENTS);
  const [colorSettings, setColorSettings] = useState(DEFAULT_COLOR_SETTINGS);
  const [histogram, setHistogram] = useState(null);
  const [history, setHistory] = useState([{ rotation: 0, flipX: false, adjustments: INITIAL_ADJUSTMENTS, colorSettings: DEFAULT_COLOR_SETTINGS }]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [showOriginal, setShowOriginal] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [notice, setNotice] = useState('');
  const [canvasReady, setCanvasReady] = useState(false);
  const [savedPresets, setSavedPresets] = useState(readSavedPresets);
  const [selectedPreset, setSelectedPreset] = useState('');
  const [presetSearch, setPresetSearch] = useState('');
  const [presetCategory, setPresetCategory] = useState('Todos');
  const [showSavePreset, setShowSavePreset] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetDescription, setNewPresetDescription] = useState('');

  const allPresets = useMemo(() => [...BUILT_IN_PRESETS, ...savedPresets], [savedPresets]);
  const categories = useMemo(() => ['Todos', ...new Set(allPresets.map((preset) => preset.category))], [allPresets]);
  const visiblePresets = useMemo(() => allPresets.filter((preset) => (
    (presetCategory === 'Todos' || preset.category === presetCategory)
    && `${preset.name} ${preset.description}`.toLocaleLowerCase().includes(presetSearch.toLocaleLowerCase())
  )), [allPresets, presetCategory, presetSearch]);

  useEffect(() => {
    if (!imageUrl) {
      setImage(null);
      return undefined;
    }
    const nextImage = new Image();
    let active = true;
    nextImage.decoding = 'async';
    nextImage.onload = () => {
      if (!active) return;
      const dimensions = validateDecodedImageDimensions(nextImage.naturalWidth, nextImage.naturalHeight);
      if (!dimensions.valid) {
        setImage(null);
        setImageUrl('');
        setFileName('');
        setNotice('La imagen no contiene dimensiones válidas y no se puede editar.');
        return;
      }
      setImage(nextImage);
    };
    nextImage.onerror = () => {
      if (active) {
        setImage(null);
        setImageUrl('');
        setFileName('');
        setNotice('No se pudo decodificar esta imagen. Prueba con otro archivo JPG, PNG o WebP.');
      }
    };
    nextImage.src = imageUrl;
    return () => {
      active = false;
      nextImage.onload = null;
      nextImage.onerror = null;
    };
  }, [imageUrl]);

  const renderImage = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image) {
      setCanvasReady(false);
      return;
    }

    setCanvasReady(false);
    const dimensions = getOutputDimensions(image.naturalWidth, image.naturalHeight, rotation);
    if (!dimensions) {
      setNotice('Las dimensiones de esta imagen no permiten preparar el lienzo de edición.');
      return;
    }

    let context;
    let contextSaved = false;
    try {
      canvas.width = dimensions.width;
      canvas.height = dimensions.height;
      if (canvas.width !== dimensions.width || canvas.height !== dimensions.height) {
        throw new Error('Canvas dimensions were not accepted');
      }

      context = canvas.getContext('2d');
      if (!context) throw new Error('2D context unavailable');

      context.clearRect(0, 0, canvas.width, canvas.height);
      context.save();
      contextSaved = true;
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate((rotation * Math.PI) / 180);
      context.scale(flipX ? -1 : 1, 1);
      context.filter = `brightness(${adjustments.brightness}%) contrast(${adjustments.contrast}%) saturate(${adjustments.saturation}%)`;
      context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
      context.filter = 'none';
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      setHistogram(calculateRgbHistogram(pixels, Math.max(1, Math.floor((canvas.width * canvas.height) / 50000))));
      applyColorLookupTables(pixels, buildColorLookupTables(colorSettings));
      context.putImageData(pixels, 0, 0);
      setCanvasReady(true);
    } catch {
      setNotice('El navegador no pudo procesar esta imagen con la memoria o el lienzo disponibles. Prueba con una imagen más pequeña; el original no se ha modificado.');
    } finally {
      if (contextSaved) {
        try {
          context.restore();
        } catch {
          // A failed restore must not make an incomplete canvas exportable.
        }
      }
    }
  }, [image, rotation, flipX, adjustments, colorSettings]);

  useEffect(() => { renderImage(); }, [renderImage]);

  const fitToWorkspace = useCallback(() => {
    if (!image || !canvasWrapRef.current) return;
    const rotated = rotation % 180 !== 0;
    const imageWidth = rotated ? image.naturalHeight : image.naturalWidth;
    const imageHeight = rotated ? image.naturalWidth : image.naturalHeight;
    const availableWidth = Math.max(1, canvasWrapRef.current.clientWidth - 36);
    const availableHeight = Math.max(1, canvasWrapRef.current.clientHeight - 36);
    const fittedZoom = Math.min(1, availableWidth / imageWidth, availableHeight / imageHeight);
    setZoom(Math.max(0.01, Math.min(3, fittedZoom)));
  }, [image, rotation]);

  useEffect(() => {
    if (!image || !canvasWrapRef.current) return undefined;
    const element = canvasWrapRef.current;
    const observer = new ResizeObserver(() => fitToWorkspace());
    observer.observe(element);
    fitToWorkspace();
    return () => observer.disconnect();
  }, [image, rotation, fitToWorkspace]);

  useEffect(() => () => {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
  }, [imageUrl]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(savedPresets));
    } catch {
      setNotice('No fue posible guardar el preset en este navegador.');
    }
  }, [savedPresets]);

  const openImage = (event) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;

    // Clear immediately so the same file can be selected again after this attempt.
    input.value = '';

    const validation = validateImageFile(file);
    if (!validation.valid) {
      setNotice(validation.reason === 'empty'
        ? 'El archivo está vacío. Selecciona una imagen válida.'
        : 'Formato no compatible. Selecciona JPG, PNG o WebP.');
      return;
    }

    let nextImageUrl;
    try {
      nextImageUrl = URL.createObjectURL(file);
    } catch {
      setNotice('El navegador no pudo preparar esta imagen. Inténtalo de nuevo.');
      return;
    }

    setImage(null);
    setImageUrl(nextImageUrl);
    setFileName(file.name);
    setRotation(0);
    setFlipX(false);
    setAdjustments(INITIAL_ADJUSTMENTS);
    setColorSettings(DEFAULT_COLOR_SETTINGS);
    setHistogram(null);
    setHistory([{ rotation: 0, flipX: false, adjustments: INITIAL_ADJUSTMENTS, colorSettings: DEFAULT_COLOR_SETTINGS }]);
    setHistoryIndex(0);
    setShowOriginal(false);
    setZoom(1);
    setSelectedPreset('');
    setNotice('');
  };

  const commitEdit = (next, presetId = '') => {
    const committed = { ...next, colorSettings: normalizeColorSettings(next.colorSettings || colorSettings) };
    setRotation(committed.rotation);
    setFlipX(committed.flipX);
    setAdjustments(committed.adjustments);
    setColorSettings(committed.colorSettings);
    const nextHistory = appendEditHistory(history, historyIndex, committed);
    setHistory(nextHistory.history);
    setHistoryIndex(nextHistory.historyIndex);
    setSelectedPreset(presetId);
  };

  const undoEdit = () => {
    if (historyIndex <= 0) return;
    const nextIndex = historyIndex - 1;
    const previous = history[nextIndex];
    setHistoryIndex(nextIndex);
    setRotation(previous.rotation);
    setFlipX(previous.flipX);
    setAdjustments(previous.adjustments);
    setColorSettings(previous.colorSettings || DEFAULT_COLOR_SETTINGS);
    setSelectedPreset('');
    setNotice('Se deshizo la última edición.');
  };

  const redoEdit = () => {
    if (historyIndex >= history.length - 1) return;
    const nextIndex = historyIndex + 1;
    const next = history[nextIndex];
    setHistoryIndex(nextIndex);
    setRotation(next.rotation);
    setFlipX(next.flipX);
    setAdjustments(next.adjustments);
    setColorSettings(next.colorSettings || DEFAULT_COLOR_SETTINGS);
    setSelectedPreset('');
    setNotice('Se restauró la edición siguiente.');
  };

  const beginAdjustment = (key) => {
    if (!adjustmentDraftRef.current || adjustmentDraftRef.current.key !== key) {
      adjustmentDraftRef.current = { key, initialValue: adjustments[key], adjustments: { ...adjustments } };
    }
  };

  const updateAdjustment = (key, value) => {
    beginAdjustment(key);
    const nextValue = Number(value);
    adjustmentDraftRef.current = {
      ...adjustmentDraftRef.current,
      adjustments: { ...adjustmentDraftRef.current.adjustments, [key]: nextValue },
    };
    setAdjustments((current) => ({ ...current, [key]: nextValue }));
  };

  const finishAdjustment = () => {
    const draft = adjustmentDraftRef.current;
    if (!draft) return;
    adjustmentDraftRef.current = null;
    if (draft.adjustments[draft.key] === draft.initialValue) return;
    const next = applyEditOperation(
      { rotation, flipX, adjustments: draft.adjustments },
      { type: 'set-adjustment', key: draft.key, value: draft.adjustments[draft.key] },
    );
    commitEdit(next);
  };

  const applyPreset = (preset) => {
    commitEdit(applyEditOperation({ rotation, flipX, adjustments }, { type: 'apply-preset', parameters: preset.parameters }), preset.id);
    setNotice(`Preset “${preset.name}” aplicado. Puedes seguir ajustándolo sin modificar el preset.`);
  };

  const savePreset = (event) => {
    event.preventDefault();
    const name = newPresetName.trim();
    if (!name) return;
    const preset = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      schemaVersion: PRESET_SCHEMA_VERSION,
      name,
      category: 'Mis presets',
      description: newPresetDescription.trim() || 'Preset personalizado.',
      parameters: normalizeParameters(adjustments),
      createdAt: new Date().toISOString(),
    };
    setSavedPresets((current) => [...current, preset]);
    setSelectedPreset(preset.id);
    setNewPresetName('');
    setNewPresetDescription('');
    setShowSavePreset(false);
    setNotice('Preset guardado en este navegador. No se ha compartido con otros usuarios.');
  };

  const deletePreset = (presetId) => {
    setSavedPresets((current) => current.filter((preset) => preset.id !== presetId));
    if (selectedPreset === presetId) setSelectedPreset('');
    setNotice('Preset eliminado de este navegador.');
  };

  const exportImage = () => {
    const canvas = canvasRef.current;
    if (!canvas || !image || !canvasReady) return;

    const dimensions = getOutputDimensions(image.naturalWidth, image.naturalHeight, rotation);
    if (!dimensions || canvas.width !== dimensions.width || canvas.height !== dimensions.height
      || canvas.width <= 0 || canvas.height <= 0) {
      setNotice('No se pudo validar el tamaño de la imagen para exportar. Vuelve a abrirla e inténtalo de nuevo.');
      return;
    }

    if (typeof canvas.toBlob !== 'function') {
      setNotice('Este navegador no permite exportar la imagen en formato PNG.');
      return;
    }

    try {
      canvas.toBlob((blob) => {
        const validation = validateExportBlob(blob, 'image/png');
        if (!validation.valid) {
          const message = validation.reason === 'mime'
            ? 'El navegador devolvió un formato inesperado. No se descargó el archivo.'
            : 'No fue posible generar una imagen PNG válida para exportar.';
          setNotice(message);
          return;
        }

        let downloadUrl;
        try {
          downloadUrl = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = downloadUrl;
          anchor.download = (fileName.replace(/\.[^.]+$/, '') || 'jl-studio-edit') + '-edited.png';
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
          window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
          setNotice('Imagen exportada. El archivo original no fue modificado.');
        } catch {
          if (downloadUrl) URL.revokeObjectURL(downloadUrl);
          setNotice('El navegador no pudo iniciar la descarga de la imagen.');
        }
      }, 'image/png');
    } catch {
      setNotice('Ocurrió un error al preparar la exportación PNG.');
    }
  };

  const reset = () => {
    commitEdit({ ...applyEditOperation({ rotation, flipX, adjustments }, { type: 'reset' }), colorSettings: DEFAULT_COLOR_SETTINGS });
    setNotice('Ajustes restablecidos.');
  };

  return <div className="page jl-editor-page">
    <header className="jl-editor-heading">
      <div>
        <span className="jl-editor-eyebrow">JL CREATIVE STUDIO · LABORATORIO</span>
        <h1>JL Studio Photo Editor</h1>
        <p>Un espacio independiente para editar, ajustar y preparar tus imágenes.</p>
      </div>
      <div className="jl-editor-heading-actions">
        <label className="button-secondary jl-editor-upload">
          <ImagePlus size={16} /> Abrir imagen
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={openImage} />
        </label>
        <button className="button-primary" type="button" onClick={exportImage} disabled={!image || !canvasReady}>
          <Download size={16} /> Exportar PNG
        </button>
      </div>
    </header>

    {notice && <div className="inline-notice" role="status">{notice}<button type="button" onClick={() => setNotice('')}>Cerrar</button></div>}

    <section className="jl-editor-workspace">
      <div className="jl-editor-toolbar">
        <div className="jl-editor-tool-group">
          <span className="jl-editor-section-label">Transformar</span>
          <button type="button" className="jl-editor-tool" onClick={undoEdit} disabled={!image || historyIndex === 0}><RotateCcw size={17} />Deshacer</button>
          <button type="button" className="jl-editor-tool" onClick={redoEdit} disabled={!image || historyIndex >= history.length - 1}><RotateCw size={17} />Rehacer</button>
          <div className="jl-editor-inspector-divider" />
          <button type="button" className="jl-editor-tool" onClick={() => commitEdit(applyEditOperation({ rotation, flipX, adjustments }, { type: 'rotate', degrees: -90 }))} disabled={!image}><RotateCcw size={17} />Girar izquierda</button>
          <button type="button" className="jl-editor-tool" onClick={() => commitEdit(applyEditOperation({ rotation, flipX, adjustments }, { type: 'rotate', degrees: 90 }))} disabled={!image}><RotateCw size={17} />Girar derecha</button>
          <button type="button" className={`jl-editor-tool ${flipX ? 'is-active' : ''}`} onClick={() => commitEdit(applyEditOperation({ rotation, flipX, adjustments }, { type: 'flip-horizontal' }))} disabled={!image}><FlipHorizontal size={17} />Voltear</button>
        </div>
        <div className="jl-editor-tool-group">
          <div className="jl-editor-panel-title"><SlidersHorizontal size={17} /><span>Ajustes de imagen</span></div>
          {[
            ['brightness', 'Brillo'],
            ['contrast', 'Contraste'],
            ['saturation', 'Saturación'],
          ].map(([key, label]) => <label className="jl-editor-slider" key={key}>
            <span>{label}<output>{adjustments[key]}%</output></span>
            <input
              type="range"
              min="0"
              max="200"
              value={adjustments[key]}
              disabled={!image}
              onPointerDown={() => beginAdjustment(key)}
              onPointerUp={finishAdjustment}
              onPointerCancel={finishAdjustment}
              onKeyDown={() => beginAdjustment(key)}
              onKeyUp={finishAdjustment}
              onBlur={finishAdjustment}
              onChange={(event) => updateAdjustment(key, event.target.value)}
            />
          </label>)}
          <PhotoEditorColorPanel settings={colorSettings} histogram={histogram} disabled={!image} onChange={(nextSettings) => commitEdit({ rotation, flipX, adjustments, colorSettings: normalizeColorSettings(nextSettings) })} />
          <button className="jl-editor-reset" type="button" onClick={reset} disabled={!image}>Restablecer ajustes</button>
          <button className="jl-editor-save-preset" type="button" onClick={() => setShowSavePreset(true)} disabled={!image}><Save size={15} /> Guardar como preset</button>
        </div>
      </div>

      <div className="jl-editor-stage">
        {image ? <>
          <div className="jl-editor-stage-meta">
            <span>{fileName}</span>
            <span>{image.naturalWidth} × {image.naturalHeight}px · {showOriginal ? 'Original' : 'Vista editada'}</span>
            <div className="jl-editor-view-controls" aria-label="Controles de vista">
              <button type="button" onClick={() => setZoom((value) => Math.max(0.01, Math.round((value - 0.1) * 100) / 100))} disabled={zoom <= 0.01} aria-label="Alejar"><ZoomOut size={15} /></button>
              <output aria-live="polite">{Math.round(zoom * 100)}%</output>
              <button type="button" onClick={() => setZoom((value) => Math.min(3, Math.round((value + 0.1) * 100) / 100))} disabled={zoom >= 3} aria-label="Acercar"><ZoomIn size={15} /></button>
              <button type="button" onClick={fitToWorkspace} aria-label="Ajustar a espacio de trabajo"><Maximize2 size={15} /> Ajustar</button>
              <button type="button" onClick={() => setZoom(1)} aria-label="Tamaño real">100%</button>
            </div>
            <button type="button" className="jl-editor-compare-toggle" onClick={() => setShowOriginal((value) => !value)} aria-pressed={showOriginal}>{showOriginal ? 'Ver edición' : 'Comparar original'}</button>
          </div>
          <div className="jl-editor-canvas-wrap" ref={canvasWrapRef}>
            <canvas ref={canvasRef} aria-label="Vista previa de la imagen editada" style={{ display: showOriginal ? 'none' : 'block', width: String((rotation % 180 !== 0 ? image.naturalHeight : image.naturalWidth) * zoom) + 'px', height: String((rotation % 180 !== 0 ? image.naturalWidth : image.naturalHeight) * zoom) + 'px' }} />
            <img className="jl-editor-original-compare" src={imageUrl} alt="Comparación con la imagen original" style={{ display: showOriginal ? 'block' : 'none', width: String(image.naturalWidth * zoom) + 'px', height: String(image.naturalHeight * zoom) + 'px' }} />
          </div>
        </> : <div className="jl-editor-empty">
          <span className="jl-editor-empty-icon"><ImagePlus size={28} /></span>
          <h2>Comienza con una fotografía</h2>
          <p>Abre una imagen JPG, PNG o WebP para probar las herramientas de edición.</p>
          <label className="button-primary jl-editor-upload">Seleccionar imagen<input type="file" accept="image/jpeg,image/png,image/webp" onChange={openImage} /></label>
          <small>La prueba funciona localmente en tu navegador. No se suben archivos al servidor.</small>
        </div>}
      </div>

      <aside className="jl-editor-inspector">
        <span className="jl-editor-section-label">Documento</span>
        {image ? <>
          <div className="jl-editor-file-preview"><img src={imageUrl} alt="Original seleccionado" /></div>
          <strong className="jl-editor-file-name">{fileName}</strong>
          <span className="jl-editor-muted">Original conservado</span>
          <div className="jl-editor-inspector-divider" />
          <span className="jl-editor-section-label">Transformaciones</span>
          <dl className="jl-editor-properties">
            <div><dt>Rotación</dt><dd>{rotation}°</dd></div>
            <div><dt>Volteo horizontal</dt><dd>{flipX ? 'Sí' : 'No'}</dd></div>
            <div><dt>Brillo</dt><dd>{adjustments.brightness}%</dd></div>
            <div><dt>Contraste</dt><dd>{adjustments.contrast}%</dd></div>
            <div><dt>Saturación</dt><dd>{adjustments.saturation}%</dd></div>
          </dl>
          <button type="button" className="jl-editor-tool jl-editor-reset-file" onClick={reset}><RotateCcw size={16} />Restablecer todo</button>
        </> : <p className="jl-editor-muted">Los detalles del documento aparecerán aquí cuando abras una imagen.</p>}
      </aside>
    </section>

    <section className="jl-preset-library">
      <div className="jl-preset-heading">
        <div><span className="jl-editor-section-label">Biblioteca creativa</span><h2><Sparkles size={19} /> Presets fotográficos</h2><p>Explora estilos y aplícalos sin alterar el original.</p></div>
        <span className="jl-preset-count">{allPresets.length} presets</span>
      </div>
      <div className="jl-preset-controls">
        <label className="jl-preset-search"><Search size={16} /><input value={presetSearch} onChange={(event) => setPresetSearch(event.target.value)} placeholder="Buscar presets..." /></label>
        <div className="jl-preset-categories">{categories.map((category) => <button type="button" key={category} className={presetCategory === category ? 'is-active' : ''} onClick={() => setPresetCategory(category)}>{category}</button>)}</div>
      </div>
      <div className="jl-preset-grid">
        {visiblePresets.map((preset) => <article className={`jl-preset-card ${selectedPreset === preset.id ? 'is-selected' : ''}`} key={preset.id}>
          <div className={`jl-preset-swatch jl-preset-swatch-${preset.id.replace(/[^a-z0-9-]/gi, '')}`}><span className="jl-preset-swatch-sample">Aa</span>{selectedPreset === preset.id && <span className="jl-preset-applied"><Check size={13} /> Aplicado</span>}</div>
          <div className="jl-preset-card-body"><div><strong>{preset.name}</strong><span>{preset.category}</span></div><p>{preset.description}</p>
            <div className="jl-preset-card-actions"><button type="button" onClick={() => applyPreset(preset)} disabled={!image}>Aplicar</button>{preset.id.startsWith('custom-') && <button type="button" className="jl-preset-delete" onClick={() => deletePreset(preset.id)} aria-label={`Eliminar ${preset.name}`}><X size={15} /></button>}</div>
          </div>
        </article>)}
        {visiblePresets.length === 0 && <p className="jl-editor-muted">No se encontraron presets con esos criterios.</p>}
      </div>
    </section>

    {showSavePreset && <div className="jl-preset-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowSavePreset(false); }}>
      <form className="jl-preset-modal" onSubmit={savePreset}>
        <div className="jl-preset-modal-heading"><div><span className="jl-editor-section-label">Biblioteca personal</span><h2>Guardar preset</h2></div><button type="button" onClick={() => setShowSavePreset(false)} aria-label="Cerrar"><X size={18} /></button></div>
        <label>Nombre<input autoFocus maxLength={60} required value={newPresetName} onChange={(event) => setNewPresetName(event.target.value)} placeholder="Ej. Mi estilo de evento" /></label>
        <label>Descripción<textarea maxLength={180} rows={3} value={newPresetDescription} onChange={(event) => setNewPresetDescription(event.target.value)} placeholder="Describe brevemente el estilo..." /></label>
        <p>Se guardará en el almacenamiento local de este navegador. En esta versión no se sincroniza con otros usuarios ni dispositivos.</p>
        <div className="jl-preset-modal-actions"><button type="button" className="button-secondary" onClick={() => setShowSavePreset(false)}>Cancelar</button><button type="submit" className="button-primary"><Save size={15} /> Guardar preset</button></div>
      </form>
    </div>}
    <footer className="jl-editor-footnote">POC 0.3 · Niveles, curvas RGB e histograma · Guardado local en navegador</footer>
  </div>;
}
