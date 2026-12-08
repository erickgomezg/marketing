import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BookImage, LogOut, Download, Image as ImageIcon, ChevronLeft, ChevronRight, X, FileArchive } from 'lucide-react';
import './PhotobookPortal.css';

export default function PhotobookPortalGalleryPage() {
  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activePhotoIndex, setActivePhotoIndex] = useState(null);
  const [zipLoading, setZipLoading] = useState(false);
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
    setActivePhotoIndex((current) => current === null ? null : (current - 1 + photos.length) % photos.length);
  }, [photos.length]);
  const showNextPhoto = useCallback(() => {
    setActivePhotoIndex((current) => current === null ? null : (current + 1) % photos.length);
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


  const downloadGalleryZip = useCallback(async () => {
    if (zipLoading || !photos.length) return;
    setZipLoading(true);
    try {
      const enc = new TextEncoder();
      const table = new Uint32Array(256);
      for (let n=0;n<256;n++){let v=n;for(let k=0;k<8;k++)v=(v&1)?(0xedb88320^(v>>>1)):(v>>>1);table[n]=v>>>0;}
      const crc32 = (b) => {let c=0xffffffff;for(const x of b)c=table[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0;};
      const w16=(v,o,n)=>v.setUint16(o,n,true), w32=(v,o,n)=>v.setUint32(o,n>>>0,true);
      const d=new Date(), tm=(d.getHours()<<11)|(d.getMinutes()<<5)|Math.floor(d.getSeconds()/2), dt=((Math.max(1980,d.getFullYear())-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate();
      const locals=[], centrals=[], names=new Set(); let offset=0;
      for(let i=0;i<photos.length;i++){
        const p=photos[i]; const response=await fetch(p.url,{credentials:'same-origin'});
        if(!response.ok)throw new Error('No se pudo descargar '+(p.filename||('fotografía '+(i+1))));
        const bytes=new Uint8Array(await response.arrayBuffer()), crc=crc32(bytes);
        let filename=String(p.filename||('fotografia-'+(i+1)+'.jpg')).replace(/[\\/:*?"<>|]/g,'_');
        if(names.has(filename)){const dot=filename.lastIndexOf('.');filename=dot>0?filename.slice(0,dot)+'-'+(i+1)+filename.slice(dot):filename+'-'+(i+1);} names.add(filename);
        const name=enc.encode(filename), lh=new Uint8Array(30+name.length), lv=new DataView(lh.buffer);
        w32(lv,0,0x04034b50);w16(lv,4,20);w16(lv,6,0x0800);w16(lv,8,0);w16(lv,10,tm);w16(lv,12,dt);w32(lv,14,crc);w32(lv,18,bytes.length);w32(lv,22,bytes.length);w16(lv,26,name.length);w16(lv,28,0);lh.set(name,30);locals.push(lh,bytes);
        const ch=new Uint8Array(46+name.length),cv=new DataView(ch.buffer);
        w32(cv,0,0x02014b50);w16(cv,4,20);w16(cv,6,20);w16(cv,8,0x0800);w16(cv,10,0);w16(cv,12,tm);w16(cv,14,dt);w32(cv,16,crc);w32(cv,20,bytes.length);w32(cv,24,bytes.length);w16(cv,28,name.length);w16(cv,30,0);w16(cv,32,0);w16(cv,34,0);w16(cv,36,0);w32(cv,38,0);w32(cv,42,offset);ch.set(name,46);centrals.push(ch);
        offset+=lh.length+bytes.length;
      }
      const centralSize=centrals.reduce((s,x)=>s+x.length,0), end=new Uint8Array(22), ev=new DataView(end.buffer);
      w32(ev,0,0x06054b50);w16(ev,4,0);w16(ev,6,0);w16(ev,8,photos.length);w16(ev,10,photos.length);w32(ev,12,centralSize);w32(ev,16,offset);w16(ev,20,0);
      const blob=new Blob([...locals,...centrals,end],{type:'application/zip'}), url=URL.createObjectURL(blob), a=document.createElement('a');
      a.href=url;a.download='photobook-galeria.zip';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    } catch(e){setError(e.message||'No se pudo generar el ZIP.');}
    finally{setZipLoading(false);}
  },[photos,zipLoading]);

  const logout = async () => {
    closeViewer();
    await fetch(`/api/photobook/public/${publicSlug}/logout`, { method: 'POST' }).catch(() => {});
    navigate(`/${publicSlug}/login`, { replace: true });
  };

  const activePhoto = activePhotoIndex === null ? null : photos[activePhotoIndex];

  return <main className="photobook-gallery-screen" onContextMenu={(event)=>{if(event.target.closest("img"))event.preventDefault();}}>
    <div className="container-fluid photobook-gallery-container">
      <header className="photobook-gallery-header">
        <div className="photobook-gallery-brand"><span className="photobook-portal-brand"><BookImage size={20} /></span><div><span className="eyebrow">UN ESPACIO PARA TUS RECUERDOS</span><h1>Tu historia en imágenes</h1></div></div>
        <div className="photobook-gallery-header-actions"><button className="btn btn-outline-secondary photobook-download-all-button" type="button" onClick={downloadGalleryZip} disabled={zipLoading || loading || photos.length===0}><FileArchive size={16}/>{zipLoading ? "Preparando ZIP…" : "Descargar todo"}</button><button className="btn btn-light photobook-logout-button" onClick={logout}><LogOut size={15} />Cerrar sesión</button></div>
      </header>
    {error && <div className="inline-notice" role="alert">{error}<button onClick={() => setError('')}>Cerrar</button></div>}
    {loading ? <div className="page-loading">Preparando tus fotografías…</div> : photos.length === 0
      ? <section className="photobook-gallery-empty"><ImageIcon size={32} /><h2>Tu galería estará aquí</h2><p>Todavía no hay fotografías disponibles para esta sesión.</p></section>
      : <><div className="photobook-gallery-intro"><h2>Tus fotografías</h2><p>{photos.length} {photos.length === 1 ? 'fotografía' : 'fotografías'}</p></div><div className="photobook-gallery-grid photobook-masonry">{photos.map((photo, index) => <article className="photobook-gallery-photo" key={photo.photoId}>
        <button className="photobook-gallery-photo-open" type="button" onClick={() => setActivePhotoIndex(index)} aria-label={`Ver fotografía ${photo.filename}`}>
          <img src={photo.url} alt={photo.filename} loading="lazy" draggable="false" onContextMenu={(event)=>event.preventDefault()} />
        </button>
        <div><span title={photo.filename}>{photo.filename}</span><a href={photo.url} download aria-label={`Descargar ${photo.filename}`} ><Download size={16} /></a></div>
      </article>)}</div></>}
    <footer className="photobook-gallery-footer">Hecho para conservar tus momentos especiales</footer>
    </div>

    {activePhoto && <div className="photobook-lightbox" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeViewer(); }}>
      <section className="photobook-lightbox-dialog" role="dialog" aria-modal="true" aria-label="Visor de fotografías">
        <div className="photobook-lightbox-toolbar">
          <div className="photobook-lightbox-caption"><span>{activePhoto.filename}</span><small>{activePhotoIndex + 1} de {photos.length}</small></div>
          <div className="photobook-lightbox-actions">
            <a href={activePhoto.url} download aria-label={`Descargar ${activePhoto.filename}`}><Download size={18} /></a>
            <button type="button" onClick={closeViewer} aria-label="Cerrar visor"><X size={21} /></button>
          </div>
        </div>
        <div className="photobook-lightbox-stage">
          <button className="photobook-lightbox-nav photobook-lightbox-previous" type="button" onClick={showPreviousPhoto} aria-label="Fotografía anterior"><ChevronLeft size={28} /></button>
          <img key={activePhoto.photoId} src={activePhoto.url} alt={activePhoto.filename} draggable="false" onContextMenu={(event)=>event.preventDefault()} />
          <button className="photobook-lightbox-nav photobook-lightbox-next" type="button" onClick={showNextPhoto} aria-label="Fotografía siguiente"><ChevronRight size={28} /></button>
        </div>
      </section>
    </div>}
  </main>;
}
