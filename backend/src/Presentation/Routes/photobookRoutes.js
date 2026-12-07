import { Router } from 'express';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createPhotobookRoutes({ service, authenticate, requireAdministrator }) {
  const router = Router();
  router.use(authenticate, requireAdministrator);

  router.get('/sessions', async (request, response, next) => {
    try { response.json(await service.listSessions(request.auth.UserId)); }
    catch (error) { next(error); }
  });

  router.post('/sessions', async (request, response, next) => {
    try {
      const result = await service.createSession(request.auth.UserId, request.body || {});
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
    try { response.json(await service.regenerateCredentials(request.auth.UserId, request.params.sessionId)); }
    catch (error) { next(error); }
  });

  router.use((error, _request, response, _next) => {
    if (error.code === 'INVALID_PHOTOBOOK_SESSION' || error.code === '22P02' || error.code === '22023') {
      return response.status(400).json({ error: 'Revisa los datos de la sesión.' });
    }
    if (error.code === 'PHOTOBOOK_NOT_FOUND') return response.status(404).json({ error: 'Sesión o acceso no encontrado.' });
    if (error.code === '42501') return response.status(403).json({ error: 'Acceso denegado.' });
    return response.status(500).json({ error: 'No fue posible procesar la solicitud Photobook.' });
  });

  return router;
}
