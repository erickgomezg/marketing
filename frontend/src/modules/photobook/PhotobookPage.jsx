import { useCallback, useEffect, useState } from 'react';
import { BookImage, CalendarDays, Copy, KeyRound, Plus, RefreshCw, Archive, Pencil, Images, X } from 'lucide-react';
import { Card, PageTitle } from '../../components/common/UI.jsx';
import './PhotobookPage.css';
import PhotobookPhotosModal from './PhotobookPhotosModal.jsx';

const emptyForm = { title: '', description: '', eventDate: '' };
const publicGalleryUrl = (slug) => `https://pb.jlcreativestudio.agency/${slug}/gallery`;

export default function PhotobookPage() {
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [photoSession, setPhotoSession] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [credentials, setCredentials] = useState(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const response = await fetch('/api/photobook/sessions');
    if (!response.ok) throw new Error('No se pudieron cargar las sesiones Photobook.');
    setSessions(await response.json());
  }, []);

  useEffect(() => {
    load().catch((error) => setNotice(error.message)).finally(() => setLoading(false));
  }, [load]);

  const create = async (event) => {
    event.preventDefault();
    setBusy(true); setNotice('');
    try {
      const response = await fetch('/api/photobook/sessions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, eventDate: form.eventDate || null }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'No se pudo crear la sesión.');
      setModal(false); setForm(emptyForm); setCredentials({ ...body.credentials, title: body.session.title });
      await load();
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };

  const update = async (session, changes) => {
    setBusy(true);
    try {
      const response = await fetch(`/api/photobook/sessions/${session.sessionId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'No se pudo actualizar la sesión.');
      await load();
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };


  const editSession = (session) => {
    setEditing(session);
    setForm({
      title: session.title,
      description: session.description || '',
      eventDate: session.eventDate ? String(session.eventDate).slice(0, 10) : '',
    });
    setModal(true);
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    if (!editing) return;
    setBusy(true); setNotice('');
    try {
      const response = await fetch(`/api/photobook/sessions/${editing.sessionId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: form.title,
          description: form.description,
          eventDate: form.eventDate || null,
          clearDescription: !form.description.trim(),
          clearEventDate: !form.eventDate,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'No se pudo actualizar la sesión.');
      setModal(false); setEditing(null); setForm(emptyForm); await load();
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };

  const archive = async (session) => {
    if (!window.confirm(`¿Archivar "${session.title}"? El acceso del cliente quedará revocado permanentemente.`)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/photobook/sessions/${session.sessionId}/archive`, { method: 'POST' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'No se pudo archivar la sesión.');
      await load();
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };

  const regenerate = async (session) => {
    if (!window.confirm(`¿Regenerar la contraseña de "${session.title}"? La contraseña anterior dejará de funcionar.`)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/photobook/sessions/${session.sessionId}/credentials/regenerate`, { method: 'POST' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'No se pudo regenerar la contraseña.');
      setCredentials({ ...body, title: session.title });
      await load();
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };

  const copy = async (value) => {
    try { await navigator.clipboard.writeText(value); setNotice('Copiado al portapapeles.'); }
    catch { setNotice('No fue posible copiar automáticamente. Selecciona el texto y cópialo.'); }
  };

  return <div className="page photobook-page">
    <PageTitle eyebrow="Galerías privadas" title="Photobook" description="Administra sesiones y comparte un enlace privado con contraseña para cada cliente." action={<button className="button-primary" onClick={() => { setEditing(null); setForm(emptyForm); setModal(true); }}><Plus size={16} />Nueva sesión</button>} />
    {notice && <div className="inline-notice" role="status">{notice}<button onClick={() => setNotice('')}>Cerrar</button></div>}
    {credentials && <div className="photobook-credentials" role="alert">
      <div><strong>Acceso privado · {credentials.title}</strong><p>Comparte el enlace y esta contraseña. La contraseña sólo se muestra ahora.</p><a href={publicGalleryUrl(credentials.publicSlug)} target="_blank" rel="noreferrer">Abrir galería del cliente</a></div>
      <label>Enlace privado<input readOnly value={publicGalleryUrl(credentials.publicSlug)} onFocus={(event) => event.target.select()} /></label>
      <label>Contraseña · 10 caracteres<input readOnly value={credentials.password} onFocus={(event) => event.target.select()} /></label>
      <div className="photobook-credential-actions"><button className="button-secondary" onClick={() => copy(`Galería: ${publicGalleryUrl(credentials.publicSlug)}\nContraseña: ${credentials.password}`)}><Copy size={15} />Copiar enlace y contraseña</button><button className="icon-button" onClick={() => setCredentials(null)} aria-label="Cerrar"><X size={17} /></button></div>
    </div>}
    {loading ? <div className="page-loading">Cargando sesiones…</div> : sessions.length === 0 ? <Card className="photobook-empty"><BookImage size={28} /><h2>Aún no hay sesiones</h2><p>Crea la primera sesión para preparar una galería privada.</p><button className="button-primary" onClick={() => { setEditing(null); setForm(emptyForm); setModal(true); }}><Plus size={16} />Crear sesión</button></Card> :
      <div className="photobook-grid">{sessions.map((session) => <Card className="photobook-session-card" key={session.sessionId}>
        <div className="photobook-session-top"><span className="photobook-session-icon"><BookImage size={19} /></span><span className={`photobook-status status-${session.status.toLowerCase()}`}>{session.status === 'Draft' ? 'Borrador' : session.status === 'Active' ? 'Activa' : 'Archivada'}</span></div>
        <h2>{session.title}</h2>{session.description && <p>{session.description}</p>}
        <div className="photobook-session-meta"><span><CalendarDays size={14} />{session.eventDate ? new Date(`${session.eventDate}T00:00:00`).toLocaleDateString('es-GT') : 'Sin fecha'}</span><span><KeyRound size={14} />{session.access?.publicSlug ? 'Enlace privado listo' : 'Sin enlace'}</span></div>
        <div className="photobook-session-actions">
          <button className="button-secondary" disabled={busy} onClick={() => setPhotoSession(session)}><Images size={15} />Fotografías</button>
          {session.status !== 'Archived' && <button className="button-secondary" disabled={busy} onClick={() => update(session, { status: session.status === 'Active' ? 'Draft' : 'Active' })}>{session.status === 'Active' ? 'Pasar a borrador' : 'Activar'}</button>}
          {session.status !== 'Archived' && <button className="icon-button" disabled={busy} title="Editar sesión" aria-label="Editar sesión" onClick={() => editSession(session)}><Pencil size={16} /></button>}
          {session.access?.publicSlug && <button className="icon-button" disabled={busy} title="Copiar enlace del cliente" aria-label="Copiar enlace del cliente" onClick={() => copy(publicGalleryUrl(session.access.publicSlug))}><Copy size={16} /></button>}
          {session.status !== 'Archived' && <button className="icon-button" disabled={busy} title="Regenerar contraseña" aria-label="Regenerar contraseña" onClick={() => regenerate(session)}><RefreshCw size={16} /></button>}
          {session.status !== 'Archived' && <button className="icon-button danger" disabled={busy} title="Archivar sesión" aria-label="Archivar sesión" onClick={() => archive(session)}><Archive size={16} /></button>}
        </div>
      </Card>)}</div>}
    {photoSession && <PhotobookPhotosModal session={photoSession} readOnly={photoSession.status === 'Archived'} onCoverChange={(coverPhotoId) => setSessions((current) => current.map((item) => item.sessionId === photoSession.sessionId ? { ...item, coverPhotoId } : item))} onClose={() => setPhotoSession(null)} />}
    {modal && <div className="modal-backdrop"><section className="user-modal" role="dialog" aria-modal="true" aria-labelledby="photobook-create-title">
      <div className="modal-heading"><span className="modal-icon"><BookImage size={18} /></span><button className="icon-button" onClick={() => setModal(false)} aria-label="Cerrar"><X size={18} /></button></div>
      <h2 id="photobook-create-title">{editing ? 'Editar sesión' : 'Nueva sesión'}</h2><p>{editing ? 'Actualiza los datos descriptivos de esta sesión.' : 'Se generará un enlace privado y una contraseña de 10 caracteres para el cliente.'}</p>
      <form className="user-form" onSubmit={editing ? saveEdit : create}>
        <label>Nombre de la sesión<input autoFocus required maxLength={180} value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} /></label>
        <label>Descripción (opcional)<textarea rows={3} maxLength={2000} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} /></label>
        <label>Fecha del evento (opcional)<input type="date" value={form.eventDate} onChange={(event) => setForm((current) => ({ ...current, eventDate: event.target.value }))} /></label>
        <div className="modal-actions"><button type="button" className="button-secondary" onClick={() => { setModal(false); setEditing(null); }}>Cancelar</button><button type="submit" className="button-primary" disabled={busy}>{busy ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear sesión'}</button></div>
      </form>
    </section></div>}
  </div>;
}
