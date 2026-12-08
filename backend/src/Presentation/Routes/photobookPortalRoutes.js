import { Router } from 'express';

const COOKIE_NAME = 'photobook_access_v2';
const publicSlugPattern = /^\d{13}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const cookiePath = (publicSlug) => `/api/photobook/public/${publicSlug}`;

export function createPhotobookPortalRoutes({ service, tokenService }) {
  const router = Router();

  router.get('/:publicSlug/cover', async (request, response) => {
    const { publicSlug } = request.params;
    if (!publicSlugPattern.test(publicSlug)) return response.status(404).json({ error: 'Enlace de galería no válido.' });
    try { response.set('Cache-Control', 'no-store'); return response.json(await service.getPublicCover(publicSlug)); }
    catch (error) { const status = error.code === 'PHOTOBOOK_NOT_FOUND' ? 404 : error.status || 503; return response.status(status).json({ error: status === 404 ? 'La galería no está disponible.' : 'No fue posible cargar la portada.' }); }
  });
  router.post('/:publicSlug/login', async (request, response) => {
    const { publicSlug } = request.params;
    if (!publicSlugPattern.test(publicSlug)) return response.status(404).json({ error: 'Enlace de galería no válido.' });
    try {
      const result = await service.login(publicSlug, request.body?.password);
      response.set('Cache-Control', 'no-store');
      response.cookie(COOKIE_NAME, result.token, {
        httpOnly: true, secure: true, sameSite: 'strict',
        path: cookiePath(publicSlug), maxAge: result.expiresIn * 1000,
      });
      return response.json({ authenticated: true, expiresIn: result.expiresIn });
    } catch (error) {
      if (error.code === 'PHOTOBOOK_INVALID_CREDENTIALS') return response.status(401).json({ error: 'La contraseña no es correcta o el enlace no está disponible.' });
      return response.status(error.status || 503).json({ error: 'No fue posible abrir la galería. Inténtalo nuevamente.' });
    }
  });

  router.post('/:publicSlug/logout', (request, response) => {
    const { publicSlug } = request.params;
    response.clearCookie(COOKIE_NAME, {
      httpOnly: true, secure: true, sameSite: 'strict',
      path: cookiePath(publicSlug),
    });
    response.status(204).end();
  });

  router.use('/:publicSlug', (request, response, next) => {
    const { publicSlug } = request.params;
    if (!publicSlugPattern.test(publicSlug)) return response.status(404).json({ error: 'Enlace de galería no válido.' });
    const token = request.cookies?.[COOKIE_NAME];
    let claims = null;
    try { claims = tokenService.verify(token); } catch (error) { return next(error); }
    if (!claims || claims.publicSlug !== publicSlug) {
      return response.status(401).json({ error: 'La sesión de galería expiró. Ingresa nuevamente tu contraseña.' });
    }
    request.photobookClaims = claims;
    return next();
  });

  router.get('/:publicSlug/gallery/photos', async (request, response) => {
    try {
      response.set('Cache-Control', 'no-store');
      response.json(await service.listGallery(request.photobookClaims));
    } catch (error) {
      const status = error.code === '42501' ? 401 : error.status || 503;
      response.status(status).json({ error: status === 401 ? 'Acceso a la galería revocado o expirado.' : 'No fue posible cargar la galería.' });
    }
  });

  router.get('/:publicSlug/gallery/photos/:photoId', async (request, response) => {
    if (!uuidPattern.test(request.params.photoId)) return response.status(404).json({ error: 'Fotografía no encontrada.' });
    try {
      response.set('Cache-Control', 'no-store');
      response.json(await service.getGalleryPhoto(request.photobookClaims, request.params.photoId));
    } catch (error) {
      const status = error.code === 'PHOTOBOOK_NOT_FOUND' ? 404 : error.code === '42501' ? 401 : error.status || 503;
      response.status(status).json({ error: status === 401 ? 'Acceso a la galería revocado o expirado.' : 'No fue posible cargar la fotografía.' });
    }
  });

  return router;
}
