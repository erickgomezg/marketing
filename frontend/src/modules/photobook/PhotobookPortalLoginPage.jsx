import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookImage, Eye, EyeOff } from 'lucide-react';
import './PhotobookPortal.css';

export default function PhotobookPortalLoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const response = await fetch('/api/photobook/public/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'No fue posible iniciar sesión.');
      navigate('/photobook/gallery', { replace: true });
    } catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  };

  return <main className="photobook-portal-screen">
    <section className="photobook-portal-login">
      <span className="photobook-portal-brand"><BookImage size={22} /></span>
      <span className="eyebrow">GALERÍA PRIVADA</span>
      <h1>Tu Photobook</h1>
      <p>Ingresa las credenciales que te compartió tu fotógrafo para ver tus fotografías.</p>
      {error && <div className="inline-notice" role="alert">{error}</div>}
      <form className="user-form" onSubmit={submit}>
        <label>Usuario<input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required maxLength={80} /></label>
        <label>Contraseña<span className="password-input-wrap"><input type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required maxLength={256} /><button className="password-visibility" type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>
        <button className="button-primary" disabled={busy}>{busy ? 'Validando…' : 'Entrar a mi galería'}</button>
      </form>
      <small>El acceso es privado y corresponde a una sola sesión fotográfica.</small>
    </section>
  </main>;
}
