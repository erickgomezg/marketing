import { Router } from 'express';

const COOKIE_NAME = 'photobook_access';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createPhotobookPortalRoutes({ service, tokenService }) {
  const router = Router();

  router.post('/login', async (request, response) => {
    try {
      const result = await service.login(request.body?.username, request.body?.password);
      response.set('Cache-Control', 'no-store');
      response.cookie(COOKIE_NAME, result.token, {
        httpOnly: true, secure: true, sameSite: 'strict',
        path: '/api/photobook/public', maxAge: result.expiresIn * 1000,
      });
      return response.json({ authenticated: true, expiresIn: result.expiresIn });
    } catch (error) {
      if (error.code === 'PHOTOBOOK_INVALID_CREDENTIALS') return response.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
      return response.status(error.status || 503).json({ error: 'No fue posible iniciar sesión en la galería.' });
    }
  });

  router.post('/logout', (request, response) => {
    response.clearCookie(COOKIE_NAME, {
      httpOnly: true, secure: request.secure, sameSite: 'strict',
      path: '/api/photobook/public',
    });
    response.status(204).end();
  });

  router.use((request, response, next) => {
    const token = request.cookies?.[COOKIE_NAME];
    let claims = null;
    try { claims = tokenService.verify(token); } catch (error) { return next(error); }
    if (!claims) return response.status(401).json({ error: 'La sesión de galería expiró. Inicia sesión nuevamente.' });
    request.photobookClaims = claims;
    return next();
  });

  router.get('/gallery/photos', async (request, response) => {
    try { response.set('Cache-Control', 'no-store'); response.json(await service.listGallery(request.photobookClaims)); }
    catch (error) {
      const status = error.code === '42501' ? 401 : error.status || 503;
      response.status(status).json({ error: status === 401 ? 'Acceso a la galería revocado o expirado.' : 'No fue posible cargar la galería.' });
    }
  });

  router.get('/gallery/photos/:photoId', async (request, response) => {
    if (!uuidPattern.test(request.params.photoId)) return response.status(404).json({ error: 'Fotografía no encontrada.' });
    try {
      response.set('Cache-Control', 'no-store');
      response.json(await service.getGalleryPhoto({ ...request.photobookClaims, photoId: request.params.photoId }));
    } catch (error) {
      const status = error.code === 'PHOTOBOOK_NOT_FOUND' ? 404 : error.code === '42501' ? 401 : error.status || 503;
      response.status(status).json({ error: status === 401 ? 'Acceso a la galería revocado o expirado.' : 'No fue posible cargar la fotografía.' });
    }
  });

  return router;
}
