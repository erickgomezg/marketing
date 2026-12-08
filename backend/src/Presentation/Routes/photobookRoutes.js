import express, { Router } from 'express';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createPhotobookRoutes({ service, photoService, authenticate, requireAdministrator }) {
  const router = Router();
  router.use(authenticate, requireAdministrator);

  router.get('/sessions', async (request, response, next) => {
    try { response.json(await service.listSessions(request.auth.UserId)); }
    catch (error) { next(error); }
  });

  router.post('/sessions', async (request, response, next) => {
    try {
      const result = await service.createSession(request.auth.UserId, request.body || {});
      response.set('Cache-Control', 'no-store');
      response.status(201).json(result);
    } catch (error) { next(error); }
  });

  router.patch('/sessions/:sessionId', async (request, response, next) => {
    if (!uuidPattern.test(request.params.sessionId)) return response.status(400).json({ error: 'Identificador inválido.' });
    try {
      response.json(await service.updateSession(request.auth.UserId, request.params.sessionId, request.body || {}));
    } catch (error) { next(error); }
  });

  router.post('/sessions/:sessionId/archive', async (request, response, next) => {
    if (!uuidPattern.test(request.params.sessionId)) return response.status(400).json({ error: 'Identificador inválido.' });
    try { response.json(await service.archiveSession(request.auth.UserId, request.params.sessionId)); }
    catch (error) { next(error); }
  });

  router.post('/sessions/:sessionId/credentials/regenerate', async (request, response, next) => {
    if (!uuidPattern.test(request.params.sessionId)) return response.status(400).json({ error: 'Identificador inválido.' });
    try { response.set('Cache-Control', 'no-store'); response.json(await service.regenerateCredentials(request.auth.UserId, request.params.sessionId)); }
    catch (error) { next(error); }
  });

  router.put('/sessions/:sessionId/cover', async (request, response, next) => {
    if (!uuidPattern.test(request.params.sessionId)) return response.status(400).json({ error: 'Identificador inválido.' });
    const photoId = request.body?.photoId ?? null;
    if (photoId !== null && (typeof photoId !== 'string' || !uuidPattern.test(photoId))) return response.status(400).json({ error: 'Fotografía de portada no válida.' });
    try {
      response.set('Cache-Control', 'no-store');
      response.json(await photoService.setCoverPhoto(request.auth.UserId, request.params.sessionId, photoId));
    } catch (error) { next(error); }
  });
  router.get('/sessions/:sessionId/photos', async (request, response, next) => {
    if (!uuidPattern.test(request.params.sessionId)) return response.status(400).json({ error: 'Identificador inválido.' });
    try { response.set('Cache-Control', 'no-store'); response.json(await photoService.listPhotos(request.auth.UserId, request.params.sessionId)); }
    catch (error) { next(error); }
  });

  router.patch('/sessions/:sessionId/photos/order', async (request, response, next) => {
    if (!uuidPattern.test(request.params.sessionId)) return response.status(400).json({ error: 'Identificador inválido.' });
    try {
      const result = await photoService.reorderPhotos(
        request.auth.UserId, request.params.sessionId, request.body?.photoIds,
      );
      response.set('Cache-Control', 'no-store');
      response.json(result);
    } catch (error) { next(error); }
  });

  router.post('/sessions/:sessionId/photos', express.raw({
    type: ['image/jpeg', 'image/png', 'image/webp'],
    limit: '20mb',
  }), async (request, response, next) => {
    if (!uuidPattern.test(request.params.sessionId)) return response.status(400).json({ error: 'Identificador inválido.' });
    let filename = request.get('x-original-filename') || '';
    try { filename = decodeURIComponent(filename); } catch { return response.status(400).json({ error: 'Nombre de archivo inválido.' }); }
    try {
      const photo = await photoService.uploadPhoto(request.auth.UserId, request.params.sessionId, {
        buffer: request.body, contentType: request.get('content-type')?.split(';')[0].trim(),
        filename,
      });
      response.status(201).json(photo);
    } catch (error) { next(error); }
  });

  router.delete('/photos/:photoId', async (request, response, next) => {
    if (!uuidPattern.test(request.params.photoId)) return response.status(400).json({ error: 'Identificador inválido.' });
    try { response.json(await photoService.deletePhoto(request.auth.UserId, request.params.photoId)); }
    catch (error) { next(error); }
  });

  router.use((error, _request, response, _next) => {
    if (error.code === 'INVALID_PHOTOBOOK_SESSION' || error.code === '22P02' || error.code === '22023') {
      return response.status(400).json({ error: 'Revisa los datos de la sesión.' });
    }
    if (error.code === 'INVALID_PHOTO_ORDER') return response.status(400).json({ error: 'El orden de fotografías no es válido. Actualiza la galería e inténtalo de nuevo.' });
    if (error.status === 413 || error.type === 'entity.too.large') return response.status(413).json({ error: 'La fotografía supera el máximo de 20 MB.' });
    if (error.code === 'PHOTOBOOK_NOT_FOUND') return response.status(404).json({ error: 'Sesión, acceso o fotografía no encontrados.' });
    if (['INVALID_PHOTO_SIZE', 'INVALID_PHOTO_TYPE'].includes(error.code)) return response.status(400).json({ error: error.code === 'INVALID_PHOTO_SIZE' ? 'La fotografía supera el máximo de 20 MB o está vacía.' : 'Formato no permitido. Usa JPG, PNG o WebP.' });
    if (error.code === '42501') return response.status(403).json({ error: 'Acceso denegado.' });
    if (error.code === '23503') return response.status(409).json({ error: 'Selecciona otra fotografía como portada o quita la portada antes de eliminar esta imagen.' });
    if (error.status === 503 || error.code?.startsWith('PHOTOBOOK_STORAGE_')) return response.status(503).json({ error: 'El almacenamiento privado Photobook no está disponible.' });
    return response.status(500).json({ error: 'No fue posible procesar la solicitud Photobook.' });
  });

  return router;
}
