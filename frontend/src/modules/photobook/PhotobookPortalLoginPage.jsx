import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Eye, EyeOff, LockKeyhole, ArrowRight } from 'lucide-react';
import './PhotobookPortal.css';

export default function PhotobookPortalLoginPage() {
  const [password, setPassword] = useState('');
  const [cover, setCover] = useState(null);
  const [sessionTitle, setSessionTitle] = useState('Tu Photobook');
  const [sessionDate, setSessionDate] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { publicSlug } = useParams();
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    fetch(`/api/photobook/public/${publicSlug}/cover`)
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || 'Galería no disponible.');
        if (active) {
          setCover(body.coverPhoto || null);
          setSessionTitle(body.title || 'Tu Photobook');
          setSessionDate(body.sessionDate || body.date || body.createdAt || '');
        }
      })
      .catch(() => { if (active) setCover(null); });
    return () => { active = false; };
  }, [publicSlug]);

  const submit = async (event) => {
    event.preventDefault();
    if (password.length !== 10 || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/photobook/public/${publicSlug}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'No fue posible abrir la galería.');
      navigate(`/${publicSlug}/gallery`, { replace: true });
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  };

  const formattedDate = sessionDate
    ? new Intl.DateTimeFormat('es', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(sessionDate))
    : '';

  return (
    <main className="photobook-portal-screen photobook-welcome-screen">
      {cover?.url ? (
        <img className="photobook-welcome-background" src={cover.url} alt="" aria-hidden="true" />
      ) : (
        <div className="photobook-welcome-background photobook-welcome-fallback" aria-hidden="true" />
      )}
      <div className="photobook-welcome-overlay" />
      <div className="container photobook-welcome-content">
        <section className="photobook-welcome-copy">
          <span className="photobook-welcome-kicker">UNA EXPERIENCIA PARA RECORDAR</span>
          <h1>{sessionTitle}</h1>
          {formattedDate && <p className="photobook-welcome-date">{formattedDate}</p>}
          <p className="photobook-welcome-description">Los momentos especiales merecen volver a vivirse.</p>

          <form className="photobook-welcome-form" onSubmit={submit}>
            <label className="visually-hidden" htmlFor="photobook-access-password">Contraseña de acceso</label>
            <div className="photobook-welcome-password">
              <LockKeyhole size={18} aria-hidden="true" />
              <input
                id="photobook-access-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="off"
                inputMode="text"
                placeholder="Ingresa tu contraseña"
                value={password}
                onChange={(event) => setPassword(event.target.value.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10))}
                required
                minLength={10}
                maxLength={10}
                pattern="[a-z0-9]{10}"
                title="La contraseña debe tener exactamente 10 letras minúsculas o números."
                aria-describedby={error ? 'photobook-login-error' : undefined}
              />
              <button
                className="photobook-welcome-password-toggle"
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {error && <div id="photobook-login-error" className="photobook-welcome-error" role="alert">{error}</div>}
            <button className="photobook-welcome-submit" type="submit" disabled={busy || password.length !== 10}>
              <span>{busy ? 'Abriendo galería…' : 'Ver galería'}</span>
              <ArrowRight size={18} />
            </button>
          </form>
          <span className="photobook-welcome-private"><LockKeyhole size={13} /> Galería privada protegida con contraseña</span>
        </section>
      </div>
    </main>
  );
}
