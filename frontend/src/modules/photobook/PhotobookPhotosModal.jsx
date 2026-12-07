import { useCallback, useEffect, useState } from 'react';
import { ImagePlus, Trash2, X, ExternalLink } from 'lucide-react';
import { Card } from '../../components/common/UI.jsx';
import './PhotobookPhotosModal.css';

export default function PhotobookPhotosModal({ session, onClose, readOnly = false }) {
  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const response = await fetch(`/api/photobook/sessions/${session.sessionId}/photos`);
    const body = await response.json().catch(() => []);
    if (!response.ok) throw new Error(body.error || 'No se pudieron cargar las fotografías.');
    setPhotos(body);
  }, [session.sessionId]);

  useEffect(() => {
    load().catch((error) => setNotice(error.message)).finally(() => setLoading(false));
  }, [load]);

  const upload = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    setUploading(true); setNotice('');
    try {
      for (const file of files) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) {
          throw new Error(`${file.name}: usa JPG, PNG o WebP de máximo 20 MB.`);
        }
        const response = await fetch(`/api/photobook/sessions/${session.sessionId}/photos`, {
          method: 'POST',
          headers: { 'Content-Type': file.type, 'X-Original-Filename': encodeURIComponent(file.name) },
          body: file,
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || `No se pudo cargar ${file.name}.`);
      }
      await load();
      setNotice(`${files.length} fotografía(s) cargada(s).`);
    } catch (error) { setNotice(error.message); await load().catch(() => {}); }
    finally { setUploading(false); }
  };

  const remove = async (photo) => {
    if (!window.confirm(`¿Eliminar la fotografía "${photo.originalFilename}"?`)) return;
    try {
      const response = await fetch(`/api/photobook/photos/${photo.photoId}`, { method: 'DELETE' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'No se pudo eliminar la fotografía.');
      await load();
    } catch (error) { setNotice(error.message); }
  };

  return <div className="modal-backdrop photobook-photos-backdrop">
    <section className="photobook-photos-modal" role="dialog" aria-modal="true" aria-labelledby="photobook-photos-title">
      <div className="photobook-photos-heading">
        <div><span className="eyebrow">GESTIÓN DE FOTOGRAFÍAS</span><h2 id="photobook-photos-title">{session.title}</h2><p>Originales privados · JPG, PNG o WebP · máximo 20 MB por archivo</p></div>
        <button className="icon-button" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
      </div>
      {notice && <div className="inline-notice" role="status">{notice}<button onClick={() => setNotice('')}>Cerrar</button></div>}
      {!readOnly && <label className="photobook-upload-button">
        <ImagePlus size={17} />{uploading ? 'Cargando fotografías…' : 'Agregar fotografías'}
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={uploading} onChange={upload} />
      </label>}
      {loading ? <div className="page-loading">Cargando fotografías…</div> : photos.length === 0
        ? <Card className="photobook-photos-empty"><ImagePlus size={24} /><strong>Esta sesión aún no tiene fotografías</strong><span>Agrega archivos para preparar la galería del cliente.</span></Card>
        : <div className="photobook-photo-grid">{photos.map((photo) => <article className="photobook-photo-item" key={photo.photoId}>
          <img src={photo.url} alt={photo.originalFilename} loading="lazy" />
          <div className="photobook-photo-caption"><span title={photo.originalFilename}>{photo.originalFilename}</span><div>
            <a className="icon-button" href={photo.url} target="_blank" rel="noreferrer" aria-label="Abrir fotografía"><ExternalLink size={15} /></a>
            <button className="icon-button danger" onClick={() => remove(photo)} aria-label="Eliminar fotografía"><Trash2 size={15} /></button>
          </div></div>
        </article>)}</div>}
    </section>
  </div>;
}
