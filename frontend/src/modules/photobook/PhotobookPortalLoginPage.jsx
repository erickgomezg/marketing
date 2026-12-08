import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BookImage, Eye, EyeOff } from 'lucide-react';
import './PhotobookPortal.css';

export default function PhotobookPortalLoginPage() {
  const [password, setPassword] = useState('');
  const [cover, setCover] = useState(null);
  const [sessionTitle, setSessionTitle] = useState('Tu Photobook');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { publicSlug } = useParams();
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;
    fetch(`/api/photobook/public/${publicSlug}/cover`).then(async (response) => {
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'Galería no disponible.');
      if (active) { setCover(body.coverPhoto || null); setSessionTitle(body.title || 'Tu Photobook'); }
    }).catch(() => { if (active) setCover(null); });
    return () => { active = false; };
  }, [publicSlug]);

  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const response = await fetch(`/api/photobook/public/${publicSlug}/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'No fue posible abrir la galería.');
      navigate(`/${publicSlug}/gallery`, { replace: true });
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  };

  return <main className="photobook-portal-screen">
    <div className="container photobook-login-container">
      <section className="photobook-portal-login card border-0">
      {cover?.url && <div className="photobook-login-cover"><img src={cover.url} alt={`Portada de ${sessionTitle}`} /></div>}
      <span className="photobook-portal-brand"><BookImage size={22} /></span>
      <span className="eyebrow">GALERÍA PRIVADA</span>
      <h1>{sessionTitle}</h1>
      <p>Ingresa la contraseña que te compartió tu fotógrafo para ver tus fotografías.</p>
      {error && <div className="inline-notice" role="alert">{error}</div>}
      <form className="user-form" onSubmit={submit}>
        <label>Contraseña
          <span className="password-input-wrap">
            <input
              type={showPassword ? 'text' : 'password'}
              autoComplete="off"
              inputMode="text"
              value={password}
              onChange={(event) => setPassword(event.target.value.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10))}
              required minLength={10} maxLength={10} pattern="[a-z0-9]{10}"
              title="La contraseña debe tener exactamente 10 letras minúsculas o números."
            />
            <button className="password-visibility" type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button>
          </span>
        </label>
        <button className="button-primary" disabled={busy || password.length !== 10}>{busy ? 'Validando…' : 'Ver mi galería'}</button>
      </form>
      <small><span className="photobook-login-lock">●</span> Acceso privado protegido con contraseña.</small>
      </section>
    </div>
  </main>;
}
