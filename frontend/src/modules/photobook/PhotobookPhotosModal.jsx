import { useCallback, useEffect, useState } from 'react';
import { ImagePlus, Trash2, X, ExternalLink, GripVertical, ArrowUp, ArrowDown, LoaderCircle, Star } from 'lucide-react';
import { Card } from '../../components/common/UI.jsx';
import './PhotobookPhotosModal.css';

export default function PhotobookPhotosModal({ session, onClose, onCoverChange, readOnly = false }) {
  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const [draggedPhotoId, setDraggedPhotoId] = useState(null);
  const [notice, setNotice] = useState('');
  const [coverPhotoId, setCoverPhotoId] = useState(session.coverPhotoId || null);
  const [savingCover, setSavingCover] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch(`/api/photobook/sessions/${session.sessionId}/photos`);
    const body = await response.json().catch(() => []);
    if (!response.ok) throw new Error(body.error || 'No se pudieron cargar las fotografías.');
    setPhotos(body);
  }, [session.sessionId]);

  useEffect(() => {
    load().catch((error) => setNotice(error.message)).finally(() => setLoading(false));
  }, [load]);

  const saveOrder = async (orderedPhotos) => {
    const response = await fetch(`/api/photobook/sessions/${session.sessionId}/photos/order`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ photoIds: orderedPhotos.map((photo) => photo.photoId) }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'No se pudo guardar el orden de las fotografías.');
    setPhotos(orderedPhotos.map((photo, index) => ({ ...photo, sortOrder: index })));
  };

  const movePhoto = async (photoId, direction) => {
    if (savingOrder || readOnly) return;
    const currentIndex = photos.findIndex((photo) => photo.photoId === photoId);
    const targetIndex = currentIndex + direction;
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= photos.length) return;
    const next = [...photos];
    [next[currentIndex], next[targetIndex]] = [next[targetIndex], next[currentIndex]];
    setPhotos(next);
    setSavingOrder(true);
    setNotice('');
    try {
      await saveOrder(next);
      setNotice('Orden de fotografías guardado.');
    } catch (error) {
      setNotice(error.message);
      await load().catch(() => {});
    } finally {
      setSavingOrder(false);
    }
  };

  const dropPhoto = async (targetPhotoId) => {
    if (!draggedPhotoId || draggedPhotoId === targetPhotoId || savingOrder || readOnly) return;
    const next = [...photos];
    const fromIndex = next.findIndex((photo) => photo.photoId === draggedPhotoId);
    const toIndex = next.findIndex((photo) => photo.photoId === targetPhotoId);
    if (fromIndex < 0 || toIndex < 0) return;
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    setDraggedPhotoId(null);
    setPhotos(next);
    setSavingOrder(true);
    setNotice('');
    try {
      await saveOrder(next);
      setNotice('Orden de fotografías guardado.');
    } catch (error) {
      setNotice(error.message);
      await load().catch(() => {});
    } finally {
      setSavingOrder(false);
    }
  };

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
      setNotice(`${files.length} fotografía(s) cargada(s). Se agregaron al final de la galería.`);
    } catch (error) { setNotice(error.message); await load().catch(() => {}); }
    finally { setUploading(false); }
  };

  const setCover = async (photoId) => {
    if (savingCover || readOnly) return;
    setSavingCover(true); setNotice('');
    try {
      const response = await fetch(`/api/photobook/sessions/${session.sessionId}/cover`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ photoId }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'No se pudo guardar la portada.');
      setCoverPhotoId(body.coverPhotoId);
      onCoverChange?.(body.coverPhotoId);
      setNotice(photoId ? 'Portada de sesión actualizada.' : 'Portada eliminada.');
    } catch (error) { setNotice(error.message); } finally { setSavingCover(false); }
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
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={uploading || savingOrder} onChange={upload} />
      </label>}
      {!readOnly && photos.length > 1 && <div className="photobook-sort-hint"><GripVertical size={15} /> Arrastra las fotografías para organizarlas. También puedes usar las flechas.</div>}
      {savingOrder && <div className="photobook-order-saving" role="status"><LoaderCircle size={15} /> Guardando nuevo orden…</div>}
      {loading ? <div className="page-loading">Cargando fotografías…</div> : photos.length === 0
        ? <Card className="photobook-photos-empty"><ImagePlus size={24} /><strong>Esta sesión aún no tiene fotografías</strong><span>Agrega archivos para preparar la galería del cliente.</span></Card>
        : <div className="photobook-photo-grid">{photos.map((photo, index) => <article
          className={`photobook-photo-item${draggedPhotoId === photo.photoId ? ' is-dragging' : ''}`}
          key={photo.photoId}
          draggable={!readOnly && !savingOrder}
          onDragStart={(event) => {
            if (readOnly || savingOrder) { event.preventDefault(); return; }
            setDraggedPhotoId(photo.photoId);
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', photo.photoId);
          }}
          onDragOver={(event) => {
            if (!readOnly && draggedPhotoId) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; }
          }}
          onDrop={(event) => { event.preventDefault(); dropPhoto(photo.photoId); }}
          onDragEnd={() => setDraggedPhotoId(null)}
        >
          {!readOnly && <div className="photobook-photo-drag-handle" aria-hidden="true"><GripVertical size={16} /><span>{index + 1}</span></div>}
          {coverPhotoId === photo.photoId && <span className="photobook-cover-badge"><Star size={13} fill="currentColor" /> Portada</span>}
          <img src={photo.url} alt={photo.originalFilename} loading="lazy" draggable="false" />
          <div className="photobook-photo-caption"><span title={photo.originalFilename}>{photo.originalFilename}</span><div>
            <button className="icon-button" onClick={() => movePhoto(photo.photoId, -1)} disabled={readOnly || savingOrder || index === 0} aria-label={`Mover ${photo.originalFilename} hacia arriba`} title="Mover hacia arriba"><ArrowUp size={15} /></button>
            <button className="icon-button" onClick={() => movePhoto(photo.photoId, 1)} disabled={readOnly || savingOrder || index === photos.length - 1} aria-label={`Mover ${photo.originalFilename} hacia abajo`} title="Mover hacia abajo"><ArrowDown size={15} /></button>
            {!readOnly && <button className={`icon-button${coverPhotoId === photo.photoId ? ' is-cover' : ''}`} onClick={() => setCover(coverPhotoId === photo.photoId ? null : photo.photoId)} disabled={savingCover} aria-label={coverPhotoId === photo.photoId ? 'Quitar portada' : 'Elegir como portada'} title={coverPhotoId === photo.photoId ? 'Quitar portada' : 'Elegir como portada'}><Star size={15} fill={coverPhotoId === photo.photoId ? 'currentColor' : 'none'} /></button>}
            <a className="icon-button" href={photo.url} target="_blank" rel="noreferrer" aria-label="Abrir fotografía"><ExternalLink size={15} /></a>
            {!readOnly && <button className="icon-button danger" onClick={() => remove(photo)} aria-label="Eliminar fotografía"><Trash2 size={15} /></button>}
          </div></div>
        </article>)}</div>}
    </section>
  </div>;
}
