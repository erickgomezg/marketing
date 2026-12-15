import { Router } from 'express';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createSocialIntelligenceRoutes({ authenticate, requireAdministrator, service }) {
  const router = Router();
  router.use(authenticate);

  router.get('/commerces', requireAdministrator, async (request, response, next) => {
    try {
      response.set('Cache-Control','no-store');
      response.json(await service.listCommerces({ userId: request.auth.UserId }));
    } catch (error) { next(error); }
  });

  router.post('/commerces', requireAdministrator, async (request, response, next) => {
    const { name, description = '' } = request.body || {};
    if (typeof name !== 'string' || typeof description !== 'string') {
      return response.status(400).json({ error: 'Revisa los datos del comercio.' });
    }
    try {
      response.status(201).json(await service.createCommerce({
        userId: request.auth.UserId, commerce: { name, description },
      }));
    } catch (error) { next(error); }
  });

  router.patch('/commerces/:commerceId', requireAdministrator, async (request, response, next) => {
    if (!UUID_PATTERN.test(request.params.commerceId || '')) return response.status(400).json({ error: 'Comercio inválido.' });
    const { name, description = '' } = request.body || {};
    if (typeof name !== 'string' || typeof description !== 'string') return response.status(400).json({ error: 'Revisa los datos del comercio.' });
    try {
      response.json(await service.updateCommerce({ userId: request.auth.UserId, commerceId: request.params.commerceId, commerce: { name, description } }));
    } catch (error) { next(error); }
  });

  router.post('/commerces/:commerceId/deactivate', requireAdministrator, async (request, response, next) => {
    if (!UUID_PATTERN.test(request.params.commerceId || '')) return response.status(400).json({ error: 'Comercio inválido.' });
    try { response.json(await service.deactivateCommerce({ userId: request.auth.UserId, commerceId: request.params.commerceId })); }
    catch (error) { next(error); }
  });

  router.post('/commerces/:commerceId/pages/:pageId/inspect', requireAdministrator, async (request, response, next) => {
    if (!UUID_PATTERN.test(request.params.commerceId || '') || !UUID_PATTERN.test(request.params.pageId || '')) {
      return response.status(400).json({ error: 'Comercio o URL social inválidos.' });
    }
    try {
      response.set('Cache-Control', 'no-store');
      response.json(await service.inspectCommercePage({
        userId: request.auth.UserId,
        commerceId: request.params.commerceId,
        pageId: request.params.pageId,
      }));
    } catch (error) { next(error); }
  });

  router.get('/commerces/:commerceId/pages', requireAdministrator, async (request, response, next) => {
    if (!UUID_PATTERN.test(request.params.commerceId || '')) return response.status(400).json({ error: 'Comercio inválido.' });
    try {
      response.set('Cache-Control','no-store');
      response.json(await service.listCommercePages({ userId: request.auth.UserId, commerceId: request.params.commerceId }));
    } catch (error) { next(error); }
  });

  router.post('/commerces/:commerceId/pages', requireAdministrator, async (request, response, next) => {
    if (!UUID_PATTERN.test(request.params.commerceId || '')) return response.status(400).json({ error: 'Comercio inválido.' });
    const { name, url, platform } = request.body || {};
    if (typeof name !== 'string' || typeof url !== 'string' || typeof platform !== 'string') {
      return response.status(400).json({ error: 'Ingresa nombre, URL y red social.' });
    }
    try {
      response.status(201).json(await service.registerCommercePage({
        userId: request.auth.UserId,
        commerceId: request.params.commerceId,
        page: { name, url, platform },
      }));
    } catch (error) { next(error); }
  });

  router.get('/pages', requireAdministrator, async (request, response, next) => {
    const businessId = request.query.businessId;
    if (typeof businessId !== 'string' || !UUID_PATTERN.test(businessId)) {
      return response.status(400).json({ error: 'Selecciona un negocio válido.' });
    }
    try {
      response.set('Cache-Control', 'no-store');
      response.json(await service.listPages({ userId: request.auth.UserId, businessId }));
    } catch (error) { next(error); }
  });

  router.get('/pages/:pageId/snapshots', requireAdministrator, async (request, response, next) => {
    if (!UUID_PATTERN.test(request.params.pageId || '')) return response.status(400).json({ error: 'Página inválida.' });
    try { response.set('Cache-Control','no-store'); response.json(await service.getHistory({ userId: request.auth.UserId, pageId: request.params.pageId })); }
    catch (error) { next(error); }
  });

  router.post('/pages/bulk', requireAdministrator, async (request, response, next) => {
    const { businessId, urls, pageType, captureIntervalMinutes } = request.body || {};
    if (!UUID_PATTERN.test(businessId || '')
      || !Array.isArray(urls) || urls.length < 1 || urls.length > 100
      || urls.some((url) => typeof url !== 'string' || url.length > 2048)
      || !['client','competitor'].includes(pageType)
      || !Number.isInteger(captureIntervalMinutes) || captureIntervalMinutes < 60 || captureIntervalMinutes > 10080) {
      return response.status(400).json({ error: 'Revisa el negocio, las URLs, el tipo de página y la frecuencia de captura.' });
    }
    try {
      const result = await service.registerBulk({
        userId: request.auth.UserId,
        businessId,
        urls,
        pageType,
        captureIntervalMinutes,
      });
      response.status(200).json(result);
    } catch (error) { next(error); }
  });

  router.use((error, request, response, _next) => {
    // Log only technical metadata; never log tokens, cookies, passwords or request bodies.
    console.error(JSON.stringify({
      level: 'error',
      event: 'social_intelligence_request_failed',
      method: request.method,
      path: request.path,
      databaseCode: error.code || null,
      constraint: error.constraint || null,
      message: error.message || 'unknown_error',
    }));
    if (error.code === '42501') return response.status(403).json({ error: 'No tienes permisos para consultar este módulo.' });
    if (error.code === '23505') return response.status(409).json({ error: 'Ya existe un comercio activo con ese nombre.' });
    if (error.code === '22023') return response.status(400).json({ error: 'Revisa el nombre y la descripción. El nombre es obligatorio y admite hasta 160 caracteres; la descripción, hasta 500.' });
    return response.status(500).json({ error: 'No fue posible procesar Social Intelligence.' });
  });

  return router;
}
