import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download, FlipHorizontal, ImagePlus, RotateCcw, RotateCw, SlidersHorizontal,
} from 'lucide-react';
import './PhotoEditorPage.css';

const INITIAL_ADJUSTMENTS = { brightness: 100, contrast: 100, saturation: 100 };

export default function PhotoEditorPage() {
  const canvasRef = useRef(null);
  const [imageUrl, setImageUrl] = useState('');
  const [image, setImage] = useState(null);
  const [fileName, setFileName] = useState('');
  const [rotation, setRotation] = useState(0);
  const [flipX, setFlipX] = useState(false);
  const [adjustments, setAdjustments] = useState(INITIAL_ADJUSTMENTS);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!imageUrl) {
      setImage(null);
      return undefined;
    }
    const nextImage = new Image();
    nextImage.onload = () => setImage(nextImage);
    nextImage.onerror = () => setNotice('No se pudo abrir esta imagen. Prueba con JPG, PNG o WebP.');
    nextImage.src = imageUrl;
    return () => { nextImage.onload = null; };
  }, [imageUrl]);

  const renderImage = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;
    const normalizedRotation = ((rotation % 360) + 360) % 360;
    const sideways = normalizedRotation === 90 || normalizedRotation === 270;
    canvas.width = sideways ? image.naturalHeight : image.naturalWidth;
    canvas.height = sideways ? image.naturalWidth : image.naturalHeight;
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.save();
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate((normalizedRotation * Math.PI) / 180);
    context.scale(flipX ? -1 : 1, 1);
    context.filter = `brightness(${adjustments.brightness}%) contrast(${adjustments.contrast}%) saturate(${adjustments.saturation}%)`;
    context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
    context.restore();
  }, [image, rotation, flipX, adjustments]);

  useEffect(() => { renderImage(); }, [renderImage]);

  useEffect(() => () => {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
  }, [imageUrl]);

  const openImage = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setNotice('Formato no compatible. Selecciona JPG, PNG o WebP.');
      event.target.value = '';
      return;
    }
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    setImage(null);
    setImageUrl(URL.createObjectURL(file));
    setFileName(file.name);
    setRotation(0);
    setFlipX(false);
    setAdjustments(INITIAL_ADJUSTMENTS);
    setNotice('');
  };

  const updateAdjustment = (key, value) => {
    setAdjustments((current) => ({ ...current, [key]: Number(value) }));
  };

  const exportImage = () => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;
    canvas.toBlob((blob) => {
      if (!blob) {
        setNotice('No fue posible exportar la imagen.');
        return;
      }
      const downloadUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = downloadUrl;
      anchor.download = `${fileName.replace(/\.[^.]+$/, '') || 'jl-studio-edit'}-edited.png`;
      anchor.click();
      URL.revokeObjectURL(downloadUrl);
      setNotice('Imagen exportada. El archivo original no fue modificado.');
    }, 'image/png');
  };

  const reset = () => {
    setRotation(0);
    setFlipX(false);
    setAdjustments(INITIAL_ADJUSTMENTS);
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
        <button className="button-primary" type="button" onClick={exportImage} disabled={!image}>
          <Download size={16} /> Exportar PNG
        </button>
      </div>
    </header>

    {notice && <div className="inline-notice" role="status">{notice}<button type="button" onClick={() => setNotice('')}>Cerrar</button></div>}

    <section className="jl-editor-workspace">
      <div className="jl-editor-toolbar">
        <div className="jl-editor-tool-group">
          <span className="jl-editor-section-label">Transformar</span>
          <button type="button" className="jl-editor-tool" onClick={() => setRotation((value) => (value + 270) % 360)} disabled={!image}><RotateCcw size={17} />Girar izquierda</button>
          <button type="button" className="jl-editor-tool" onClick={() => setRotation((value) => (value + 90) % 360)} disabled={!image}><RotateCw size={17} />Girar derecha</button>
          <button type="button" className={`jl-editor-tool ${flipX ? 'is-active' : ''}`} onClick={() => setFlipX((value) => !value)} disabled={!image}><FlipHorizontal size={17} />Voltear</button>
        </div>
        <div className="jl-editor-tool-group">
          <div className="jl-editor-panel-title"><SlidersHorizontal size={17} /><span>Ajustes de imagen</span></div>
          {[
            ['brightness', 'Brillo'],
            ['contrast', 'Contraste'],
            ['saturation', 'Saturación'],
          ].map(([key, label]) => <label className="jl-editor-slider" key={key}>
            <span>{label}<output>{adjustments[key]}%</output></span>
            <input type="range" min="0" max="200" value={adjustments[key]} disabled={!image} onChange={(event) => updateAdjustment(key, event.target.value)} />
          </label>)}
          <button className="jl-editor-reset" type="button" onClick={reset} disabled={!image}>Restablecer ajustes</button>
        </div>
      </div>

      <div className="jl-editor-stage">
        {image ? <>
          <div className="jl-editor-stage-meta"><span>{fileName}</span><span>{image.naturalWidth} × {image.naturalHeight}px · Vista previa</span></div>
          <div className="jl-editor-canvas-wrap"><canvas ref={canvasRef} aria-label="Vista previa de la imagen editada" /></div>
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
    <footer className="jl-editor-footnote">POC 0.1 · Motor Canvas local · Sin persistencia ni conexión con Photobook</footer>
  </div>;
}
