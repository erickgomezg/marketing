import { useCallback, useEffect, useState } from 'react';
import { Building2, LoaderCircle, Plus, RefreshCw, Store } from 'lucide-react';
import { Card, CardHeading, PageTitle } from '../../components/common/UI.jsx';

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
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  const loadCommerces = useCallback(async (selectedId) => {
    if (!selectedId) { setCommerces([]); return; }
    const list = await api(`/api/social-intelligence/commerces?businessId=${encodeURIComponent(selectedId)}`);
    setCommerces(Array.isArray(list) ? list : []);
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
        if (active) setCommerces(Array.isArray(list) ? list : []);
      }
    }).catch((error) => { if (active) setNotice({ type: 'error', text: error.message }); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!businessId) return;
    let active = true;
    setLoading(true);
    loadCommerces(businessId).catch((error) => { if (active) setNotice({ type: 'error', text: error.message }); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [businessId, loadCommerces]);

  const createCommerce = async (event) => {
    event.preventDefault();
    if (!businessId || !name.trim()) {
      setNotice({ type: 'error', text: 'Selecciona un espacio de trabajo e ingresa el nombre del comercio.' });
      return;
    }
    setSaving(true); setNotice(null);
    try {
      await api('/api/social-intelligence/commerces', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ businessId, name: name.trim(), description: description.trim() }),
      });
      setName(''); setDescription('');
      await loadCommerces(businessId);
      setNotice({ type: 'success', text: 'Comercio creado correctamente. En la siguiente fase agregaremos sus URLs de Facebook, Instagram y TikTok.' });
    } catch (error) { setNotice({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  };

  const deactivateCommerce = async (commerce) => {
    if (!window.confirm(`¿Desactivar "${commerce.name}"? Sus datos se conservarán.`)) return;
    try {
      await api(`/api/social-intelligence/commerces/${commerce.commerceId}/deactivate`, { method: 'POST' });
      await loadCommerces(businessId);
      setNotice({ type: 'success', text: 'Comercio desactivado. Sus datos se conservaron.' });
    } catch (error) { setNotice({ type: 'error', text: error.message }); }
  };

  return <div className="page social-intelligence-page">
    <PageTitle eyebrow="Organización de perfiles sociales" title="Social Intelligence"
      description="Crea comercios para agrupar las páginas y perfiles de Facebook, Instagram y TikTok de cada marca."
      action={<button className="icon-button" type="button" onClick={() => loadCommerces(businessId).catch((error) => setNotice({ type: 'error', text: error.message }))} disabled={loading} aria-label="Actualizar comercios"><RefreshCw size={17} /></button>} />
    <div className="si-toolbar">
      <label className="si-business-field">Espacio de trabajo
        <select value={businessId} onChange={(event) => setBusinessId(event.target.value)} disabled={!businesses.length}>
          {!businesses.length && <option value="">No hay espacios autorizados</option>}
          {businesses.map((item) => <option key={idOf(item)} value={idOf(item)}>{nameOf(item)}</option>)}
        </select>
      </label>
      <span className="si-form-help">Los comercios se organizan dentro del espacio de trabajo seleccionado.</span>
    </div>
    {isAdministrator && <Card className="si-form-card">
      <CardHeading title="Crear comercio" subtitle="Un comercio funciona como un grupo al que después agregaremos múltiples URLs de redes sociales." />
      <form onSubmit={createCommerce}>
        <div className="si-form-grid">
          <label className="si-form-field">Nombre del comercio
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ej. Restaurante La Terraza" maxLength={160} required />
          </label>
          <label className="si-form-field">Descripción (opcional)
            <input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Descripción del comercio" maxLength={500} />
          </label>
        </div>
        <div className="si-form-footer">
          <span className="si-form-help">Después registraremos varias fanpages por comercio, cada una con su plataforma.</span>
          <button className="si-primary-button" type="submit" disabled={saving || !businessId || !name.trim()}>
            {saving ? <LoaderCircle size={15} className="spin" /> : <Plus size={15} />}{saving ? 'Creando…' : 'Crear comercio'}
          </button>
        </div>
      </form>
    </Card>}
    {notice && <div className={`si-notice ${notice.type === 'error' ? 'si-error' : ''}`} role="status">{notice.text}</div>}
    <Card>
      <CardHeading title="Comercios registrados" subtitle="Cada comercio será un contenedor independiente de fanpages." action={<span className="si-form-help">{commerces.length} comercios</span>} />
      {loading ? <div className="si-empty"><LoaderCircle size={20} className="spin" />Cargando comercios…</div>
        : commerces.length === 0 ? <div className="si-empty"><Store size={22} /><strong>Aún no hay comercios</strong>Crea el primer comercio para comenzar a organizar sus redes sociales.</div>
          : <div className="si-table-wrap"><table className="si-table">
            <thead><tr><th>COMERCIO</th><th>FANPAGES</th><th>ESTADO</th>{isAdministrator && <th>ACCIÓN</th>}</tr></thead>
            <tbody>{commerces.map((commerce) => <tr key={commerce.commerceId}>
              <td><div className="si-page-name"><strong>{commerce.name}</strong><span>{commerce.description || 'Sin descripción'}</span></div></td>
              <td>{commerce.pageCount ?? 0}</td>
              <td><span className={`si-status ${commerce.status === 'Active' ? 'si-status-active' : 'si-status-paused'}`}>{commerce.status === 'Active' ? 'Activo' : 'Inactivo'}</span></td>
              {isAdministrator && <td>{commerce.status === 'Active' && <button className="button-secondary button-small" type="button" onClick={() => deactivateCommerce(commerce)}>Desactivar</button>}</td>}
            </tr>)}</tbody>
          </table></div>}
    </Card>
    <div className="si-security-note"><Building2 size={17} /><div><strong>Modelo de organización</strong>Un comercio puede tener muchas fanpages. Cada URL tendrá una única plataforma asociada: Facebook, Instagram o TikTok. No se mezclará con las cuentas de acceso del sistema.</div></div>
  </div>;
}
