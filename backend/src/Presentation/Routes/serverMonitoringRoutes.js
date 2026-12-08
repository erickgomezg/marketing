import { Router } from 'express';

export function createServerMonitoringRoutes({ authenticate, requireAdministrator, service }) {
  const router = Router();
  router.use(authenticate, requireAdministrator);
  router.get('/metrics', async (_request, response, next) => {
    try {
      response.set('Cache-Control', 'no-store');
      response.json(await service.getMetrics());
    } catch (error) {
      if (error.status === 503) {
        response.status(503).json({ error: 'El agente de monitoreo no está disponible. Intenta actualizar en unos segundos.' });
        return;
      }
      next(error);
    }
  });
  return router;
}
