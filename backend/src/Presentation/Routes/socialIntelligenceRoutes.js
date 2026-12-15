import { Router } from 'express';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createSocialIntelligenceRoutes({ authenticate, requireAdministrator, service }) {
  const router = Router();
  router.use(authenticate);

  router.get('/commerces', async (request, response, next) => {
    const businessId = request.query.businessId;
    if (typeof businessId !== 'string' || !UUID_PATTERN.test(businessId)) {
      return response.status(400).json({ error: 'Selecciona un espacio de trabajo válido.' });
    }
    try {
      response.set('Cache-Control','no-store');
      response.json(await service.listCommerces({ userId: request.auth.UserId, businessId }));
    } catch (error) { next(error); }
  });

  router.post('/commerces', requireAdministrator, async (request, response, next) => {
    const { businessId, name, description = '' } = request.body || {};
    if (!UUID_PATTERN.test(businessId || '') || typeof name !== 'string' || typeof description !== 'string') {
      return response.status(400).json({ error: 'Revisa el espacio de trabajo y los datos del comercio.' });
    }
    try {
      response.status(201).json(await service.createCommerce({
        userId: request.auth.UserId, businessId, commerce: { name, description },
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

  router.get('/commerces/:commerceId/pages', async (request, response, next) => {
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

  router.get('/pages', async (request, response, next) => {
    const businessId = request.query.businessId;
    if (typeof businessId !== 'string' || !UUID_PATTERN.test(businessId)) {
      return response.status(400).json({ error: 'Selecciona un negocio válido.' });
    }
    try {
      response.set('Cache-Control', 'no-store');
      response.json(await service.listPages({ userId: request.auth.UserId, businessId }));
    } catch (error) { next(error); }
  });

  router.get('/pages/:pageId/snapshots', async (request, response, next) => {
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

  router.use((error, _request, response, _next) => {
    if (error.code === '42501') return response.status(403).json({ error: 'No tienes permisos para consultar estas páginas.' });
    if (error.code === '22023') return response.status(400).json({ error: 'Los datos enviados no son válidos.' });
    return response.status(500).json({ error: 'No fue posible procesar Social Intelligence.' });
  });

  return router;
}
