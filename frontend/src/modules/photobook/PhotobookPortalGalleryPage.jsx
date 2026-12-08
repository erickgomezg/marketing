import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BookImage, LogOut, Download, Image as ImageIcon, ChevronLeft, ChevronRight, X } from 'lucide-react';
import './PhotobookPortal.css';

export default function PhotobookPortalGalleryPage() {
  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activePhotoIndex, setActivePhotoIndex] = useState(null);
  const navigate = useNavigate();
  const { publicSlug } = useParams();

  const load = useCallback(async () => {
    const response = await fetch(`/api/photobook/public/${publicSlug}/gallery/photos`);
    const body = await response.json().catch(() => []);
    if (response.status === 401) { navigate(`/${publicSlug}/login`, { replace: true }); return; }
    if (!response.ok) throw new Error(body.error || 'No se pudo cargar tu galería.');
    setPhotos(body);
  }, [navigate, publicSlug]);

  useEffect(() => { load().catch((cause) => setError(cause.message)).finally(() => setLoading(false)); }, [load]);

  const closeViewer = useCallback(() => setActivePhotoIndex(null), []);
  const showPreviousPhoto = useCallback(() => {
    setActivePhotoIndex((current) => current === null ? null : (current - 2 + photos.length) % photos.length);
  }, [photos.length]);
  const showNextPhoto = useCallback(() => {
    setActivePhotoIndex((current) => current === null ? null : (current + 2) % photos.length);
  }, [photos.length]);

  useEffect(() => {
    if (activePhotoIndex === null) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') closeViewer();
      if (event.key === 'ArrowLeft') showPreviousPhoto();
      if (event.key === 'ArrowRight') showNextPhoto();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activePhotoIndex, closeViewer, showNextPhoto, showPreviousPhoto]);

  const logout = async () => {
    closeViewer();
    await fetch(`/api/photobook/public/${publicSlug}/logout`, { method: 'POST' }).catch(() => {});
    navigate(`/${publicSlug}/login`, { replace: true });
  };

  const activePhoto = activePhotoIndex === null ? null : photos[activePhotoIndex];
  const spreadStart = activePhotoIndex === null ? 0 : Math.floor(activePhotoIndex / 2) * 2;
  const leftPage = photos[spreadStart];
  const rightPage = photos[spreadStart + 1];

  return <main className="photobook-gallery-screen">
    <div className="container-fluid photobook-gallery-container">
      <header className="photobook-gallery-header">
        <div className="photobook-gallery-brand"><span className="photobook-portal-brand"><BookImage size={20} /></span><div><span className="eyebrow">UN ESPACIO PARA TUS RECUERDOS</span><h1>Tu historia en imágenes</h1></div></div>
        <button className="btn btn-light photobook-logout-button" onClick={logout}><LogOut size={15} />Cerrar sesión</button>
      </header>
    {error && <div className="inline-notice" role="alert">{error}<button onClick={() => setError('')}>Cerrar</button></div>}
    {loading ? <div className="page-loading">Preparando tus fotografías…</div> : photos.length === 0
      ? <section className="photobook-gallery-empty"><ImageIcon size={32} /><h2>Tu galería estará aquí</h2><p>Todavía no hay fotografías disponibles para esta sesión.</p></section>
      : <><div className="photobook-gallery-intro"><h2>Tus fotografías</h2><p>{photos.length} {photos.length === 1 ? 'fotografía' : 'fotografías'}</p></div><div className="photobook-gallery-grid photobook-masonry">{photos.map((photo, index) => <article className="photobook-gallery-photo" key={photo.photoId}>
        <button className="photobook-gallery-photo-open" type="button" onClick={() => setActivePhotoIndex(index)} aria-label={`Ver fotografía ${photo.filename}`}>
          <img src={photo.url} alt={photo.filename} loading="lazy" />
        </button>
        <div><span title={photo.filename}>{photo.filename}</span><a href={photo.url} download aria-label={`Descargar ${photo.filename}`} ><Download size={16} /></a></div>
      </article>)}</div></>}
    <footer className="photobook-gallery-footer">Hecho para conservar tus momentos especiales</footer>
    </div>

    {activePhoto && <div className="photobook-lightbox" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeViewer(); }}>
      <section className="photobook-lightbox-dialog" role="dialog" aria-modal="true" aria-label="Visor de fotografías">
        <div className="photobook-lightbox-toolbar">
          <div className="photobook-lightbox-caption"><span>{activePhoto.filename}</span><small>Álbum · {spreadStart + 1}–{Math.min(spreadStart + 2, photos.length)} de {photos.length}</small></div>
          <div className="photobook-lightbox-actions">
            <a href={activePhoto.url} download aria-label={`Descargar ${activePhoto.filename}`}><Download size={18} /></a>
            <button type="button" onClick={closeViewer} aria-label="Cerrar visor"><X size={21} /></button>
          </div>
        </div>
        <div className="photobook-lightbox-stage photobook-album-stage">
          <button className="photobook-lightbox-nav photobook-lightbox-previous" type="button" onClick={showPreviousPhoto} aria-label="Pliego anterior"><ChevronLeft size={28} /></button>
          <div className="photobook-album-spread">
            <div className="photobook-album-page photobook-album-page-left"><img key={leftPage.photoId} src={leftPage.url} alt={leftPage.filename} /></div>
            {rightPage ? <div className="photobook-album-page photobook-album-page-right"><img key={rightPage.photoId} src={rightPage.url} alt={rightPage.filename} /></div> : <div className="photobook-album-page photobook-album-page-right photobook-album-page-empty" aria-hidden="true" />}
          </div>
          <button className="photobook-lightbox-nav photobook-lightbox-next" type="button" onClick={showNextPhoto} aria-label="Pliego siguiente"><ChevronRight size={28} /></button>
        </div>
      </section>
    </div>}
  </main>;
}
