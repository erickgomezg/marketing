import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, Facebook, Instagram, LoaderCircle, Music2, Plus, RefreshCw, Store, Users } from 'lucide-react';
import { Card, CardHeading, PageTitle } from '../../components/common/UI.jsx';

const PLATFORMS = [
  { value: 'facebook', label: 'Facebook' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'tiktok', label: 'TikTok' },
];
const PLATFORM_ICONS = { facebook: Facebook, instagram: Instagram, tiktok: Music2 };
const DEMO_POSTS = [
  { date: 'Hoy · 10:30', text: 'Conoce nuestras novedades y promociones de esta semana.', likes: '1,248', comments: '86' },
  { date: 'Ayer · 18:15', text: 'Un espacio pensado para compartir buenos momentos.', likes: '986', comments: '54' },
  { date: 'Hace 2 días', text: 'Estamos preparando algo especial para nuestra comunidad.', likes: '1,532', comments: '112' },
  { date: 'Hace 3 días', text: 'Gracias por acompañarnos y ser parte de esta historia.', likes: '764', comments: '39' },
  { date: 'Hace 5 días', text: 'Descubre todo lo que tenemos preparado para ti.', likes: '1,105', comments: '71' },
];

async function api(url, options = {}) {
  const response = await fetch(url, { credentials: 'same-origin', ...options });
  const raw = await response.text();
  let payload;
  try { payload = raw ? JSON.parse(raw) : {}; }
  catch { throw new Error(`Respuesta inesperada del servidor (HTTP ${response.status}).`); }
  if (!response.ok) throw new Error(payload.error || `No se pudo completar la operación (HTTP ${response.status}).`);
  return payload;
}
const idOf = (item) => item.BusinessId || item.businessId;
const nameOf = (item) => item.Name || item.name;

export default function SocialIntelligencePage({ user }) {
  const isAdministrator = user?.role === 'Administrador';
  const [businesses, setBusinesses] = useState([]);
  const [businessId, setBusinessId] = useState('');
  const [commerces, setCommerces] = useState([]);
  const [selectedCommerceId, setSelectedCommerceId] = useState('');
  const [pages, setPages] = useState([]);
  const [commerceName, setCommerceName] = useState('');
  const [commerceDescription, setCommerceDescription] = useState('');
  const [pageName, setPageName] = useState('');
  const [pageUrl, setPageUrl] = useState('');
  const [platform, setPlatform] = useState('facebook');
  const [loading, setLoading] = useState(true);
  const [loadingPages, setLoadingPages] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  const selectedCommerce = useMemo(
    () => commerces.find((item) => item.commerceId === selectedCommerceId) || null,
    [commerces, selectedCommerceId],
  );
  const loadCommerces = useCallback(async (selectedId) => {
    if (!selectedId) { setCommerces([]); setSelectedCommerceId(''); return; }
    const list = await api(`/api/social-intelligence/commerces?businessId=${encodeURIComponent(selectedId)}`);
    const items = Array.isArray(list) ? list : [];
    setCommerces(items);
    setSelectedCommerceId((current) => items.some((item) => item.commerceId === current) ? current : (items[0]?.commerceId || ''));
  }, []);
  const loadPages = useCallback(async (commerceId) => {
    if (!commerceId) { setPages([]); return; }
    setLoadingPages(true);
    try {
      const list = await api(`/api/social-intelligence/commerces/${commerceId}/pages`);
      setPages(Array.isArray(list) ? list : []);
    } catch (error) { setNotice({ type: 'error', text: error.message }); }
    finally { setLoadingPages(false); }
  }, []);

  useEffect(() => {
    let active = true;
    api('/api/access/businesses').then(async (items) => {
      if (!Array.isArray(items)) throw new Error('La API no devolvió una lista válida de espacios de trabajo.');
      if (!active) return;
      setBusinesses(items);
      if (items.length) {
        const selectedId = idOf(items[0]);
        setBusinessId(selectedId);
        const list = await api(`/api/social-intelligence/commerces?businessId=${encodeURIComponent(selectedId)}`);
        if (active) {
          const rows = Array.isArray(list) ? list : [];
          setCommerces(rows);
          setSelectedCommerceId(rows[0]?.commerceId || '');
        }
      }
    }).catch((error) => { if (active) setNotice({ type: 'error', text: error.message }); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!businessId) return;
    let active = true;
    loadCommerces(businessId).catch((error) => { if (active) setNotice({ type: 'error', text: error.message }); });
    return () => { active = false; };
  }, [businessId, loadCommerces]);

  useEffect(() => { loadPages(selectedCommerceId); }, [selectedCommerceId, loadPages]);

  const createCommerce = async (event) => {
    event.preventDefault();
    if (!commerceName.trim()) {
      setNotice({ type: 'error', text: 'Escribe el nombre del comercio para continuar.' });
      return;
    }
    if (!businessId) {
      setNotice({ type: 'error', text: 'Selecciona un espacio de trabajo antes de crear el comercio.' });
      return;
    }
    if (saving) return;
    setSaving(true); setNotice(null);
    try {
      const created = await api('/api/social-intelligence/commerces', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ businessId, name: commerceName.trim(), description: commerceDescription.trim() }),
      });
      setCommerceName(''); setCommerceDescription('');
      await loadCommerces(businessId);
      if (created?.commerceId) setSelectedCommerceId(created.commerceId);
      setNotice({ type: 'success', text: 'Comercio creado correctamente.' });
    } catch (error) { setNotice({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  };

  const registerPage = async (event) => {
    event.preventDefault();
    if (!selectedCommerceId || !pageName.trim() || !pageUrl.trim()) {
      setNotice({ type: 'error', text: 'Completa el nombre, la URL y la red social.' });
      return;
    }
    setSaving(true); setNotice(null);
    try {
      await api(`/api/social-intelligence/commerces/${selectedCommerceId}/pages`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: pageName.trim(), url: pageUrl.trim(), platform }),
      });
      setPageName(''); setPageUrl('');
      await loadPages(selectedCommerceId);
      await loadCommerces(businessId);
      setNotice({ type: 'success', text: 'URL registrada. No se ha validado ni consultado la red social.' });
    } catch (error) { setNotice({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  };

  const selectedPage = pages[0] || null;
  const platformLabel = (value) => PLATFORMS.find((item) => item.value === value)?.label || value;

  return <div className="page social-intelligence-page">
    <PageTitle eyebrow="Organización de perfiles sociales" title="Social Intelligence"
      description="Agrupa comercios y registra sus páginas sociales para preparar su análisis."
      action={<button className="icon-button" type="button" onClick={() => { loadCommerces(businessId); loadPages(selectedCommerceId); }} disabled={loading} aria-label="Actualizar"><RefreshCw size={17} /></button>} />
    <div className="si-toolbar">
      <label className="si-business-field">Espacio de trabajo
        <select value={businessId} onChange={(event) => setBusinessId(event.target.value)} disabled={!businesses.length}>
          {!businesses.length && <option value="">No hay espacios autorizados</option>}
          {businesses.map((item) => <option key={idOf(item)} value={idOf(item)}>{nameOf(item)}</option>)}
        </select>
      </label>
      <span className="si-form-help">Selecciona un comercio para administrar sus URLs.</span>
    </div>

    {isAdministrator && <Card className="si-form-card">
      <CardHeading title="Crear comercio" subtitle="Cada comercio agrupa las páginas sociales de una marca." />
      <form onSubmit={createCommerce}>
        <div className="si-form-grid">
          <label className="si-form-field">Nombre del comercio
            <input value={commerceName} onChange={(event) => setCommerceName(event.target.value)} placeholder="Ej. Restaurante La Terraza" maxLength={160} required />
          </label>
          <label className="si-form-field">Descripción (opcional)
            <input value={commerceDescription} onChange={(event) => setCommerceDescription(event.target.value)} placeholder="Descripción del comercio" maxLength={500} />
          </label>
        </div>
        <div className="si-form-footer"><span className="si-form-help">Puedes agrupar varias redes sociales dentro del mismo comercio.</span>
          <button className="si-primary-button" type="submit" aria-busy={saving}>{saving ? <LoaderCircle size={15} className="spin" /> : <Plus size={15} />}{saving ? 'Guardando…' : 'Crear comercio'}</button>
        </div>
      </form>
    </Card>}

    <Card>
      <CardHeading title="Comercios" subtitle="Selecciona un comercio para ver y registrar sus fanpages." action={<span className="si-form-help">{commerces.length} comercios</span>} />
      {loading ? <div className="si-empty"><LoaderCircle size={20} className="spin" />Cargando comercios…</div>
        : commerces.length === 0 ? <div className="si-empty"><Store size={22} /><strong>Aún no hay comercios</strong>Crea un comercio para comenzar.</div>
          : <div className="si-commerce-list">{commerces.map((commerce) => <button type="button" key={commerce.commerceId} onClick={() => setSelectedCommerceId(commerce.commerceId)} className={`si-commerce-choice ${selectedCommerceId === commerce.commerceId ? 'active' : ''}`}>
            <span><strong>{commerce.name}</strong><small>{commerce.description || 'Comercio'}</small></span>
            <span className="si-commerce-count">{commerce.pageCount ?? 0} URLs</span>
          </button>)}</div>}
    </Card>

    {selectedCommerce && <>
      {isAdministrator && <Card className="si-form-card">
        <CardHeading title={`Agregar URL · ${selectedCommerce.name}`} subtitle="Registra el nombre visible, la URL y la red social a la que pertenece. No se realiza ninguna validación externa." />
        <form onSubmit={registerPage}>
          <div className="si-form-grid">
            <label className="si-form-field">Nombre de la página
              <input value={pageName} onChange={(event) => setPageName(event.target.value)} placeholder="Ej. Restaurante La Terraza" maxLength={160} required />
            </label>
            <label className="si-form-field">URL
              <input type="text" inputMode="url" value={pageUrl} onChange={(event) => setPageUrl(event.target.value)} placeholder="https://www.facebook.com/..." maxLength={2048} required />
            </label>
            <label className="si-form-field">Red social
              <select value={platform} onChange={(event) => setPlatform(event.target.value)}>
                {PLATFORMS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
          </div>
          <div className="si-form-footer"><span className="si-form-help">La URL se guarda tal como la ingresas. No se consulta la plataforma todavía.</span>
            <button className="si-primary-button" type="submit" disabled={saving || !pageName.trim() || !pageUrl.trim()}>{saving ? <LoaderCircle size={15} className="spin" /> : <Plus size={15} />}{saving ? 'Registrando…' : 'Registrar URL'}</button>
          </div>
        </form>
      </Card>}

      <Card>
        <CardHeading title={`Fanpages de ${selectedCommerce.name}`} subtitle="URLs asociadas a este comercio." action={<span className="si-form-help">{pages.length} páginas</span>} />
        {loadingPages ? <div className="si-empty"><LoaderCircle size={20} className="spin" />Cargando URLs…</div>
          : pages.length === 0 ? <div className="si-empty"><Activity size={22} /><strong>Aún no hay URLs</strong>Agrega la primera fanpage de este comercio.</div>
            : <div className="si-table-wrap"><table className="si-table">
              <thead><tr><th>NOMBRE</th><th>RED SOCIAL</th><th>URL REGISTRADA</th><th>ESTADO</th></tr></thead>
              <tbody>{pages.map((page) => { const Icon = PLATFORM_ICONS[page.platform] || Activity; return <tr key={page.pageId}>
                <td><strong>{page.name}</strong></td><td><span className="si-platform-label"><Icon size={15} />{platformLabel(page.platform)}</span></td>
                <td><span className="si-url-text">{page.url}</span></td>
                <td><span className="si-status">Registrada · sin validar</span></td>
              </tr>; })}</tbody>
            </table></div>}
      </Card>

      <div className="si-demo-banner">MAQUETA · Datos ilustrativos, no consultados de la red social</div>
      <div className="si-metrics-grid">
        <Card><div className="si-demo-metric"><Users size={18} /><span>Seguidores</span><strong>{selectedPage ? '12,480' : '—'}</strong><small>{selectedPage ? 'Valor de demostración' : 'Registra una URL para ver la maqueta'}</small></div></Card>
        <Card><div className="si-demo-metric"><Activity size={18} /><span>Últimas publicaciones</span><strong>{selectedPage ? '5' : '—'}</strong><small>Vista previa ilustrativa</small></div></Card>
      </div>
      <Card>
        <CardHeading title="Últimas 5 publicaciones" subtitle={selectedPage ? `Vista de ejemplo para ${selectedPage.name}` : 'Registra una URL para activar esta vista de ejemplo.'} />
        {selectedPage ? <div className="si-demo-posts">{DEMO_POSTS.map((post, index) => <article className="si-demo-post" key={index}>
          <div className="si-demo-post-top"><span>Publicación de ejemplo {index + 1}</span><small>{post.date}</small></div>
          <p>{post.text}</p><div className="si-demo-post-stats"><span>♥ {post.likes} me gusta</span><span>◯ {post.comments} comentarios</span></div>
        </article>)}</div> : <div className="si-empty">Sin publicaciones para mostrar.</div>}
      </Card>
    </>}

    {notice && <div className={`si-notice ${notice.type === 'error' ? 'si-error' : ''}`} role="status">{notice.text}</div>}
    <div className="si-security-note"><Store size={17} /><div><strong>Registro sin validación</strong>El alta únicamente almacena el nombre, la URL y la plataforma seleccionada. Los seguidores y publicaciones que aparecen en esta pantalla son datos de muestra para diseñar la experiencia; todavía no representan información real.</div></div>
  </div>;
}
