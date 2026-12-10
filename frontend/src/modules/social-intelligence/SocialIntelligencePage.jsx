import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, ExternalLink, LoaderCircle, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { Card, CardHeading, PageTitle } from '../../components/common/UI.jsx';

const INTERVALS = [
  { value: 60, label: 'Cada hora' },
  { value: 360, label: 'Cada 6 horas' },
  { value: 720, label: 'Cada 12 horas' },
  { value: 1440, label: 'Diaria' },
  { value: 2880, label: 'Cada 2 días' },
  { value: 10080, label: 'Semanal' },
];

const STATUS_LABELS = {
  PendingValidation: 'Pendiente de validación',
  Active: 'Activa',
  Paused: 'Pausada',
  Unavailable: 'No disponible',
  AccessRequired: 'Requiere acceso',
};

function businessIdOf(item) { return item.BusinessId || item.businessId; }
function platformName(page) {
  return page.platformName || ({ facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok' }[page.platform] || page.platform);
}

export default function SocialIntelligencePage({ user }) {
  const isAdministrator = user?.role === 'Administrador';
  const [businesses, setBusinesses] = useState([]);
  const [businessId, setBusinessId] = useState('');
  const [pages, setPages] = useState([]);
  const [urls, setUrls] = useState('');
  const [pageType, setPageType] = useState('client');
  const [interval, setInterval] = useState(1440);
  const [loadingBusinesses, setLoadingBusinesses] = useState(true);
  const [loadingPages, setLoadingPages] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState(null);

  const selectedBusiness = useMemo(
    () => businesses.find((item) => businessIdOf(item) === businessId),
    [businesses, businessId],
  );

  const loadPages = useCallback(async (id) => {
    if (!id) { setPages([]); return; }
    setLoadingPages(true);
    try {
      const response = await fetch(`/api/social-intelligence/pages?businessId=${encodeURIComponent(id)}`, { credentials: 'same-origin' });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'No fue posible cargar las páginas.');
      setPages(payload);
    } catch (error) {
      setNotice({ kind: 'error', text: error.message });
    } finally {
      setLoadingPages(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/access/businesses', { credentials: 'same-origin' })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'No fue posible cargar los negocios.');
        return payload;
      })
      .then((items) => {
        if (!active) return;
        setBusinesses(items);
        if (items.length) setBusinessId(businessIdOf(items[0]));
      })
      .catch((error) => { if (active) setNotice({ kind: 'error', text: error.message }); })
      .finally(() => { if (active) setLoadingBusinesses(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => { loadPages(businessId); }, [businessId, loadPages]);

  const submit = async (event) => {
    event.preventDefault();
    const inputUrls = urls.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
    if (!businessId || !inputUrls.length) {
      setNotice({ kind: 'error', text: 'Selecciona un negocio e ingresa al menos una URL.' });
      return;
    }
    setSubmitting(true);
    setNotice(null);
    try {
      const response = await fetch('/api/social-intelligence/pages/bulk', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessId,
          urls: inputUrls,
          pageType,
          captureIntervalMinutes: Number(interval),
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'No fue posible registrar las páginas.');
      setNotice({
        kind: payload.rejected ? 'warning' : 'success',
        text: `Procesadas: ${payload.total}. Registradas: ${payload.registered}. Duplicadas: ${payload.duplicates}. Rechazadas: ${payload.rejected}.`,
        details: payload.results,
      });
      setUrls('');
      await loadPages(businessId);
    } catch (error) {
      setNotice({ kind: 'error', text: error.message });
    } finally {
      setSubmitting(false);
    }
  };

  return <div className="page social-intelligence-page">
    <PageTitle
      eyebrow="Análisis competitivo"
      title="Social Intelligence"
      description="Centraliza páginas de clientes y competidores para preparar su validación y seguimiento histórico."
      action={<button className="icon-button" type="button" onClick={() => loadPages(businessId)} disabled={loadingPages} aria-label="Actualizar páginas"><RefreshCw size={17} /></button>}
    />

    <div className="si-toolbar">
      <label className="si-business-field">Negocio
        <select value={businessId} onChange={(event) => setBusinessId(event.target.value)} disabled={loadingBusinesses || !businesses.length}>
          {loadingBusinesses && <option value="">Cargando negocios…</option>}
          {!loadingBusinesses && !businesses.length && <option value="">No hay negocios autorizados</option>}
          {businesses.map((item) => <option key={businessIdOf(item)} value={businessIdOf(item)}>{item.Name || item.name}</option>)}
        </select>
      </label>
      <span className="si-form-help">{selectedBusiness ? `Páginas asociadas a ${selectedBusiness.Name || selectedBusiness.name}` : 'Selecciona un negocio para consultar sus páginas.'}</span>
    </div>

    {isAdministrator && <Card className="si-form-card">
      <CardHeading title="Registrar páginas" subtitle="Pega una URL por línea. Puedes combinar Facebook, Instagram y TikTok." />
      <form onSubmit={submit}>
        <div className="si-form-grid">
          <label className="si-form-field">URLs de páginas
            <textarea value={urls} onChange={(event) => setUrls(event.target.value)} placeholder={'https://www.facebook.com/miempresa\nhttps://www.instagram.com/miempresa/\nhttps://www.tiktok.com/@miempresa'} maxLength={100 * 2048} />
            <span className="si-form-help">Hasta 100 URLs por envío. Los enlaces de publicaciones o videos no se registran como páginas.</span>
          </label>
          <div className="si-form-options">
            <label className="si-form-field">Tipo de página
              <select value={pageType} onChange={(event) => setPageType(event.target.value)}>
                <option value="client">Cliente</option>
                <option value="competitor">Competidor</option>
              </select>
            </label>
            <label className="si-form-field">Frecuencia deseada
              <select value={interval} onChange={(event) => setInterval(Number(event.target.value))}>
                {INTERVALS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
              <span className="si-form-help">La frecuencia se guarda como configuración. La captura automática se habilitará al completar la validación y el proveedor de cada plataforma.</span>
            </label>
            <div className="si-form-footer">
              <span className="si-form-help">Las páginas se guardan inicialmente como pendientes de validación.</span>
              <button className="si-primary-button" type="submit" disabled={submitting || !businessId}>
                {submitting ? <LoaderCircle size={15} className="spin" /> : <Plus size={15} />}
                {submitting ? 'Registrando…' : 'Registrar páginas'}
              </button>
            </div>
          </div>
        </div>
      </form>
      {notice && <div className={`si-notice ${notice.kind === 'error' ? 'si-error' : ''}`} role="status">
        {notice.text}
        {notice.details?.length > 0 && <ul>{notice.details.filter((item) => item.status === 'rejected').map((item, index) => <li key={index}>{item.input}: {item.code}</li>)}</ul>}
      </div>}
    </Card>}

    {!isAdministrator && notice && <div className="si-notice si-error" role="alert">{notice.text}</div>}

    <Card>
      <CardHeading title="Páginas registradas" subtitle="El estado refleja lo que el sistema ha verificado; no se inventan métricas ni conexiones." action={<span className="si-form-help">{pages.length} páginas</span>} />
      {loadingPages ? <div className="si-empty"><LoaderCircle size={20} className="spin" />Cargando páginas…</div>
        : pages.length === 0 ? <div className="si-empty"><Activity size={22} /><strong>Aún no hay páginas registradas</strong>Registra las URLs de tus clientes y competidores para iniciar el seguimiento.</div>
          : <div className="si-table-wrap"><table className="si-table">
            <thead><tr><th>PÁGINA</th><th>PLATAFORMA</th><th>TIPO</th><th>ESTADO</th><th>FRECUENCIA</th></tr></thead>
            <tbody>{pages.map((page) => <tr key={page.pageId}>
              <td><div className="si-page-name"><strong>{page.displayName || page.handle}</strong><a href={page.canonicalUrl} target="_blank" rel="noreferrer">{page.canonicalUrl} <ExternalLink size={10} /></a></div></td>
              <td>{platformName(page)}</td>
              <td>{page.pageType === 'competitor' ? 'Competidor' : 'Cliente'}</td>
              <td><span className={`si-status ${page.status === 'Active' ? 'si-status-active' : page.status === 'Paused' ? 'si-status-paused' : ''}`}>{STATUS_LABELS[page.status] || page.status}</span></td>
              <td>{INTERVALS.find((item) => item.value === page.captureIntervalMinutes)?.label || `${page.captureIntervalMinutes} min`}</td>
            </tr>)}</tbody>
          </table></div>}
    </Card>

    <div className="si-security-note"><ShieldCheck size={17} /><div><strong>Acceso y datos verificados</strong>El registro de una URL no concede acceso a información privada. Los datos de publicaciones, seguidores, comentarios e interacciones se incorporarán únicamente cuando el proveedor oficial y los permisos de la plataforma lo permitan.</div></div>
  </div>;
}
