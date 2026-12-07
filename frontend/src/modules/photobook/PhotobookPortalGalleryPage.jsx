import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookImage, LogOut, Download, Image as ImageIcon } from 'lucide-react';
import './PhotobookPortal.css';

export default function PhotobookPortalGalleryPage() {
  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const load = useCallback(async () => {
    const response = await fetch('/api/photobook/public/gallery/photos');
    const body = await response.json().catch(() => []);
    if (response.status === 401) { navigate('/photobook/login', { replace: true }); return; }
    if (!response.ok) throw new Error(body.error || 'No se pudo cargar tu galería.');
    setPhotos(body);
  }, [navigate]);

  useEffect(() => { load().catch((cause) => setError(cause.message)).finally(() => setLoading(false)); }, [load]);

  const logout = async () => {
    await fetch('/api/photobook/public/logout', { method: 'POST' }).catch(() => {});
    navigate('/photobook/login', { replace: true });
  };

  return <main className="photobook-gallery-screen">
    <header className="photobook-gallery-header"><div><span className="photobook-portal-brand"><BookImage size={20} /></span><div><span className="eyebrow">GALERÍA PRIVADA</span><h1>Tu Photobook</h1></div></div><button className="button-secondary" onClick={logout}><LogOut size={15} />Cerrar sesión</button></header>
    {error && <div className="inline-notice" role="alert">{error}<button onClick={() => setError('')}>Cerrar</button></div>}
    {loading ? <div className="page-loading">Preparando tus fotografías…</div> : photos.length === 0
      ? <section className="photobook-gallery-empty"><ImageIcon size={32} /><h2>Tu galería estará aquí</h2><p>Todavía no hay fotografías disponibles para esta sesión.</p></section>
      : <><div className="photobook-gallery-intro"><h2>Tus fotografías</h2><p>{photos.length} {photos.length === 1 ? 'fotografía' : 'fotografías'}</p></div><div className="photobook-gallery-grid">{photos.map((photo) => <article className="photobook-gallery-photo" key={photo.photoId}>
        <a href={photo.url} target="_blank" rel="noreferrer"><img src={photo.url} alt={photo.filename} loading="lazy" /></a>
        <div><span title={photo.filename}>{photo.filename}</span><a href={photo.url} target="_blank" rel="noreferrer" download><Download size={16} /></a></div>
      </article>)}</div></>}
    <footer className="photobook-gallery-footer">AI Marketing Manager · Photobook privado</footer>
  </main>;
}
